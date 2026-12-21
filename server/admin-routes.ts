import express, { type Request, type Response, type NextFunction } from 'express';
import { AdminRole, CampaignStatus, CmsArea, ContentStatus, DonationStatus, InquiryStatus, PaymentProvider, type Donation, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { nextPublishedAt } from './review-rules.js';
import { randomUUID } from 'node:crypto';
import { getPrisma } from './db.js';
import { requireAdmin, requirePasswordChangeComplete } from './auth-routes.js';
import { hashPassword, hasTrustedOrigin, normalizeEmail } from './auth-security.js';
import { roleCan, type AdminPermission } from './permissions.js';
import { getProviderAvailability } from './payment-gateways.js';
import { providerIds } from './gateway-rules.js';
import { csvEscape, newsletterCampaignSchema, subscriberQuerySchema, unsubscribeUrl } from './newsletter-rules.js';
import { nextPublishState, projectInputSchema, projectUpdateSchema } from './project-rules.js';
import { canManuallySetStatus, isRefundEligible, refundRequestSchema, statusChangeSchema } from './donation-controls.js';
import { currencyMeta, currencySettingsSchema, normalizeCurrencySettings } from './currency-rules.js';
import { ExchangeRateError, loadExchangeRateSnapshot, rateBetween, refreshExchangeRates, snapshotDonationReporting } from './exchange-rates.js';
import { getImpactSettings, getImpactStats, invalidateImpactStats, impactSettingsSchema } from './impact-stats.js';
import { supportedCurrencyCodes } from './env.js';
import { RefundOperationError, applyDonationRefund, paymentErrorCode, requestProviderRefund } from './payment-gateways.js';
import { isEmailDeliveryConfigured, sendNewsletterCampaignEmail } from './email.js';

export const adminRouter = express.Router();

const createUserSchema = z.object({
  email: z.string().trim().email().max(254),
  fullName: z.string().trim().min(2).max(160),
  role: z.nativeEnum(AdminRole),
  temporaryPassword: z.string().min(14).max(256),
}).strict();
const updateUserSchema = z.object({
  role: z.nativeEnum(AdminRole).optional(),
  disabled: z.boolean().optional(),
}).strict().refine((value) => value.role !== undefined || value.disabled !== undefined, 'Provide a role or account status change.');
const resetPasswordSchema = z.object({ temporaryPassword: z.string().min(14).max(256) }).strict();
const campaignCreateSchema = z.object({
  slug: z.string().trim().min(2).max(140).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: z.string().trim().min(3).max(180),
  summary: z.string().trim().min(1).max(320),
  description: z.string().trim().min(1).max(20_000),
  targetAmountMinor: z.string().regex(/^\d{1,18}$/).refine((value) => /[1-9]/.test(value), 'Target amount must be positive.').optional(),
  targetCurrency: z.string().length(3).regex(/^[A-Z]{3}$/).optional(),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
}).strict();
const campaignUpdateSchema = campaignCreateSchema.partial().extend({
  status: z.nativeEnum(CampaignStatus).optional(),
  targetAmountMinor: z.string().regex(/^\d{1,18}$/).refine((value) => /[1-9]/.test(value), 'Target amount must be positive.').nullable().optional(),
  targetCurrency: z.string().length(3).regex(/^[A-Z]{3}$/).nullable().optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one campaign field.');
const volunteerStatusSchema = z.object({ status: z.nativeEnum(InquiryStatus) }).strict();
const settingValueSchema = z.object({ value: z.string().max(320) }).strict();
const settingDefinitions = {
  'site.announcement': { description: 'Optional public announcement text shown above the website navigation.', maxLength: 180 },
  'site.contactEmail': { description: 'Public EVFC contact email address.', maxLength: 254 },
} as const;

function hasCampaignCmsAccess(admin: { role: AdminRole; cmsPermissions?: { area: CmsArea; canEdit: boolean; canPublish: boolean }[] }, access: 'edit' | 'publish' = 'edit') {
  if (admin.role === AdminRole.SUPER_ADMIN) return true;
  const grant = admin.cmsPermissions?.find((item) => item.area === CmsArea.CAMPAIGNS);
  return access === 'publish' ? grant?.canPublish === true : grant?.canEdit === true || grant?.canPublish === true;
}

function requirePermission(permission: AdminPermission) {
  return (_request: Request, response: Response, next: NextFunction) => {
    const admin = response.locals.adminUser as { role: AdminRole; cmsPermissions?: { area: CmsArea; canEdit: boolean; canPublish: boolean }[] } | undefined;
    if (!admin) { response.status(401).json({ error: 'AUTH_REQUIRED' }); return; }
    const allowed = permission === 'campaigns:manage' ? roleCan(admin.role, permission) || hasCampaignCmsAccess(admin) : roleCan(admin.role, permission);
    if (!allowed) { response.status(403).json({ error: 'INSUFFICIENT_PERMISSION' }); return; }
    next();
  };
}

function requireSuperAdmin(_request: Request, response: Response, next: NextFunction) {
  const admin = response.locals.adminUser as { role: AdminRole } | undefined;
  if (!admin) { response.status(401).json({ error: 'AUTH_REQUIRED' }); return; }
  if (admin.role !== AdminRole.SUPER_ADMIN) { response.status(403).json({ error: 'SUPER_ADMIN_REQUIRED' }); return; }
  next();
}

function requireTrustedMutation(request: Request, response: Response, next: NextFunction) {
  if (!hasTrustedOrigin(request)) { response.status(403).json({ error: 'UNTRUSTED_ORIGIN' }); return; }
  next();
}

adminRouter.use(requireAdmin, requirePasswordChangeComplete);

adminRouter.get('/settings', requirePermission('team:manage'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    const records = await database.siteSetting.findMany({ where: { key: { in: Object.keys(settingDefinitions) } }, orderBy: { key: 'asc' } });
    response.json({ settings: Object.fromEntries(records.map((setting) => [setting.key, typeof setting.value === 'string' ? setting.value : ''])), definitions: settingDefinitions });
  } catch {
    response.status(503).json({ error: 'SETTINGS_UNAVAILABLE' });
  }
});

adminRouter.patch('/settings/:key', requireTrustedMutation, requirePermission('team:manage'), async (request, response) => {
  const parsed = settingValueSchema.safeParse(request.body);
  const key = request.params.key as keyof typeof settingDefinitions;
  if (!parsed.success || !Object.prototype.hasOwnProperty.call(settingDefinitions, key)) { response.status(400).json({ error: 'INVALID_SETTING' }); return; }
  const definition = settingDefinitions[key];
  const value = parsed.data.value.trim();
  if (value.length > definition.maxLength || key === 'site.contactEmail' && value !== '' && !z.string().email().max(254).safeParse(value).success) {
    response.status(400).json({ error: 'INVALID_SETTING_VALUE' });
    return;
  }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    await database.$transaction(async (transaction) => {
      if (value === '') {
        await transaction.siteSetting.deleteMany({ where: { key } });
      } else {
        await transaction.siteSetting.upsert({
          where: { key },
          create: { key, value, description: settingDefinitions[key].description, updatedById: actor.id },
          update: { value, description: settingDefinitions[key].description, updatedById: actor.id },
        });
      }
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'settings.updated', entityType: 'SiteSetting', entityId: key, requestId: randomUUID(), details: { key, cleared: value === '' } } });
    });
    response.json({ key, value });
  } catch {
    response.status(503).json({ error: 'SETTING_UPDATE_FAILED' });
  }
});

adminRouter.get('/overview', requirePermission('dashboard:view'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const admin = response.locals.adminUser as { id: string; email: string; fullName: string; role: AdminRole; mustChangePassword: boolean };
  try {
    const [donors, campaigns, activeCampaigns, volunteers, pendingVolunteers, donationsByCurrency] = await Promise.all([
      roleCan(admin.role, 'donations:summary') ? database.donor.count() : Promise.resolve(null),
      roleCan(admin.role, 'campaigns:manage') ? database.campaign.count() : Promise.resolve(null),
      roleCan(admin.role, 'campaigns:manage') ? database.campaign.count({ where: { status: CampaignStatus.ACTIVE } }) : Promise.resolve(null),
      roleCan(admin.role, 'volunteers:manage') ? database.volunteerApplication.count() : Promise.resolve(null),
      roleCan(admin.role, 'volunteers:manage') ? database.volunteerApplication.count({ where: { status: InquiryStatus.RECEIVED } }) : Promise.resolve(null),
      roleCan(admin.role, 'donations:summary')
        ? database.donation.groupBy({ by: ['currency', 'status'], _sum: { amountMinor: true }, _count: { _all: true } })
        : Promise.resolve(null),
    ]);
    response.json({
      user: { id: admin.id, email: admin.email, fullName: admin.fullName, role: admin.role, mustChangePassword: admin.mustChangePassword },
      capabilities: {
        canViewDonations: roleCan(admin.role, 'donations:read'),
        canManageCampaigns: roleCan(admin.role, 'campaigns:manage'),
        canManageContent: roleCan(admin.role, 'content:manage'),
        canManageVolunteers: roleCan(admin.role, 'volunteers:manage'),
        canManageTeam: roleCan(admin.role, 'team:manage'),
        canReadAudit: roleCan(admin.role, 'audit:read'),
      },
      counts: { donors, campaigns, activeCampaigns, volunteers, pendingVolunteers },
      donationsByCurrency: donationsByCurrency?.map((item) => ({
        currency: item.currency,
        status: item.status,
        amountMinor: item._sum.amountMinor?.toString() ?? '0',
        count: item._count._all,
      })) ?? null,
    });
  } catch {
    response.status(503).json({ error: 'ADMIN_OVERVIEW_UNAVAILABLE' });
  }
});

adminRouter.get('/users', requirePermission('team:manage'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    const users = await database.adminUser.findMany({
      orderBy: [{ disabledAt: 'asc' }, { createdAt: 'desc' }],
      select: { id: true, email: true, fullName: true, role: true, disabledAt: true, lastLoginAt: true, mustChangePassword: true, mfaEnabled: true, createdAt: true },
    });
    response.json({ users });
  } catch {
    response.status(503).json({ error: 'TEAM_DATA_UNAVAILABLE' });
  }
});

adminRouter.post('/users', requireTrustedMutation, requirePermission('team:manage'), async (request, response) => {
  const parsed = createUserSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_USER', message: 'Use a valid name, email, role, and temporary password of at least 14 characters.' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  const passwordHash = await hashPassword(parsed.data.temporaryPassword);
  try {
    const user = await database.$transaction(async (transaction) => {
      const created = await transaction.adminUser.create({
        data: { email: normalizeEmail(parsed.data.email), fullName: parsed.data.fullName.trim(), role: parsed.data.role, passwordHash, mustChangePassword: true },
        select: { id: true, email: true, fullName: true, role: true, disabledAt: true, lastLoginAt: true, mustChangePassword: true, mfaEnabled: true, createdAt: true },
      });
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'admin.user.created', entityType: 'AdminUser', entityId: created.id, requestId: randomUUID(), details: { role: created.role } } });
      return created;
    });
    response.status(201).json({ user });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'EMAIL_ALREADY_IN_USE' }); return; }
    response.status(503).json({ error: 'USER_CREATE_FAILED' });
  }
});

adminRouter.post('/users/:id/reset-password', requireTrustedMutation, requirePermission('team:manage'), async (request, response) => {
  const parsed = resetPasswordSchema.safeParse(request.body);
  const userId = singleRouteParam(request.params.id);
  if (!parsed.success || !/^[a-z0-9]{20,32}$/i.test(userId)) { response.status(400).json({ error: 'INVALID_PASSWORD_RESET' }); return; }
  const actor = response.locals.adminUser as { id: string };
  if (actor.id === userId) { response.status(409).json({ error: 'USE_SELF_SERVICE_PASSWORD_CHANGE' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const passwordHash = await hashPassword(parsed.data.temporaryPassword);
  try {
    const updated = await database.$transaction(async (transaction) => {
      const user = await transaction.adminUser.update({ where: { id: userId }, data: { passwordHash, mustChangePassword: true }, select: { id: true, email: true, fullName: true } });
      await transaction.adminSession.updateMany({ where: { adminUserId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'admin.user.password_reset', entityType: 'AdminUser', entityId: user.id, requestId: randomUUID(), details: { mustChangePassword: true } } });
      return user;
    });
    response.json({ user: updated, mustChangePassword: true });
  } catch {
    response.status(404).json({ error: 'USER_NOT_FOUND' });
  }
});

adminRouter.post('/users/:id/reset-mfa', requireTrustedMutation, requirePermission('team:manage'), async (request, response) => {
  const userId = singleRouteParam(request.params.id);
  if (!/^[a-z0-9]{20,32}$/i.test(userId)) { response.status(400).json({ error: 'INVALID_MFA_RESET' }); return; }
  const actor = response.locals.adminUser as { id: string };
  // Self-service reset would bypass the second factor, so an account can only turn its own
  // MFA off by proving possession of the authenticator code.
  if (actor.id === userId) { response.status(409).json({ error: 'CANNOT_RESET_OWN_MFA' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    await database.$transaction(async (transaction) => {
      const user = await transaction.adminUser.update({ where: { id: userId }, data: { mfaEnabled: false, mfaSecret: null }, select: { id: true } });
      await transaction.adminMfaChallenge.deleteMany({ where: { adminUserId: user.id } });
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'admin.user.mfa_reset', entityType: 'AdminUser', entityId: user.id, requestId: randomUUID(), details: { mfaEnabled: false } } });
    });
    response.json({ reset: true });
  } catch {
    response.status(404).json({ error: 'USER_NOT_FOUND' });
  }
});

adminRouter.patch('/users/:id', requireTrustedMutation, requirePermission('team:manage'), async (request, response) => {
  const parsed = updateUserSchema.safeParse(request.body);
  const userId = singleRouteParam(request.params.id);
  if (!parsed.success || !/^[a-z0-9]{20,32}$/i.test(userId)) { response.status(400).json({ error: 'INVALID_USER_UPDATE' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  if (actor.id === userId && (parsed.data.disabled || parsed.data.role !== undefined && parsed.data.role !== AdminRole.SUPER_ADMIN)) {
    response.status(409).json({ error: 'CANNOT_REMOVE_OWN_SUPER_ADMIN_ACCESS' });
    return;
  }
  try {
    const user = await database.$transaction(async (transaction) => {
      const current = await transaction.adminUser.findUnique({ where: { id: userId }, select: { id: true, role: true, disabledAt: true } });
      if (!current) return null;
      const nextRole = parsed.data.role ?? current.role;
      const willBeDisabled = parsed.data.disabled ?? Boolean(current.disabledAt);
      if (current.role === AdminRole.SUPER_ADMIN && (nextRole !== AdminRole.SUPER_ADMIN || willBeDisabled)) {
        const activeSuperAdmins = await transaction.adminUser.count({ where: { role: AdminRole.SUPER_ADMIN, disabledAt: null } });
        if (activeSuperAdmins <= 1) throw new LastSuperAdminError();
      }
      const updated = await transaction.adminUser.update({
        where: { id: current.id },
        data: {
          ...(parsed.data.role ? { role: parsed.data.role } : {}),
          ...(parsed.data.disabled !== undefined ? { disabledAt: parsed.data.disabled ? new Date() : null } : {}),
        },
        select: { id: true, email: true, fullName: true, role: true, disabledAt: true, lastLoginAt: true, mustChangePassword: true, mfaEnabled: true, createdAt: true },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: parsed.data.disabled === undefined ? 'admin.user.role_changed' : parsed.data.disabled ? 'admin.user.disabled' : 'admin.user.enabled',
          entityType: 'AdminUser',
          entityId: updated.id,
          requestId: randomUUID(),
          details: { role: updated.role, disabled: Boolean(updated.disabledAt) },
        },
      });
      if (updated.disabledAt || updated.role !== current.role) {
        await transaction.adminSession.updateMany({ where: { adminUserId: updated.id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      return updated;
    }, { isolationLevel: 'Serializable' });
    if (!user) { response.status(404).json({ error: 'USER_NOT_FOUND' }); return; }
    response.json({ user });
  } catch (error) {
    if (error instanceof LastSuperAdminError) { response.status(409).json({ error: 'LAST_SUPER_ADMIN_REQUIRED' }); return; }
    if (isSerializationConflict(error)) { response.status(409).json({ error: 'CONCURRENT_ROLE_CHANGE_RETRY' }); return; }
    response.status(503).json({ error: 'USER_UPDATE_FAILED' });
  }
});

adminRouter.get('/donations', requirePermission('donations:read'), async (request, response) => {
  const admin = response.locals.adminUser as { role: AdminRole };
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const limit = Math.min(100, Math.max(1, Number.parseInt(String(request.query.limit ?? '50'), 10) || 50));
  try {
    const donations = await database.donation.findMany({
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, reference: true, status: true, provider: true, frequency: true, currency: true, amountMinor: true,
        designation: true, anonymous: true, receiptNumber: true, failureCode: true,
        createdAt: true, confirmedAt: true, refundedAt: true,
        exchangeRate: true, exchangeRateAt: true, reportingCurrency: true, reportingAmountMinor: true,
        donor: { select: { fullName: true, email: true } },
      },
    });
    response.json({
      donations: donations.map((donation) => ({
        ...donation,
        amountMinor: donation.amountMinor.toString(),
        exchangeRate: donation.exchangeRate ? String(donation.exchangeRate) : null,
        reportingAmountMinor: donation.reportingAmountMinor?.toString() ?? null,
        donor: donation.anonymous || admin.role === AdminRole.AUDITOR ? null : donation.donor,
      })),
    });
  } catch {
    response.status(503).json({ error: 'DONATION_DATA_UNAVAILABLE' });
  }
});

adminRouter.get('/payments/gateways', requirePermission('donations:read'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    const availability = await getProviderAvailability(database);
    const statusCounts = await database.donation.groupBy({ by: ['provider', 'status'], _count: { _all: true } });
    const recentEvents = await database.webhookEvent.findMany({
      orderBy: { processedAt: 'desc' },
      take: 15,
      select: { provider: true, eventType: true, eventId: true, processedAt: true },
    });
    response.json({
      gateways: availability.map((gateway) => {
        const counts = { succeeded: 0, pending: 0, failed: 0, refunded: 0 };
        for (const row of statusCounts.filter((entry) => entry.provider === gateway.id)) {
          const total = row._count._all;
          if (row.status === DonationStatus.SUCCEEDED) counts.succeeded += total;
          else if (row.status === DonationStatus.PENDING) counts.pending += total;
          else if (row.status === DonationStatus.FAILED || row.status === DonationStatus.CANCELLED) counts.failed += total;
          else counts.refunded += total;
        }
        return {
          id: gateway.id,
          label: gateway.label,
          blurb: gateway.blurb,
          state: gateway.state,
          mode: gateway.mode,
          configured: gateway.configured,
          enabled: gateway.enabled,
          currencies: gateway.currencies,
          recurring: gateway.recurring,
          checkoutHosts: gateway.checkoutHosts,
          webhookPath: `/api/payments/${gateway.id.toLowerCase()}/webhook`,
          counts,
        };
      }),
      recentEvents,
    });
  } catch {
    response.status(503).json({ error: 'GATEWAY_DATA_UNAVAILABLE' });
  }
});

const gatewayUpdateSchema = z.object({
  isEnabled: z.boolean().optional(),
  allowedCurrencies: z.string().max(120).nullable().optional(),
}).strict().refine((value) => value.isEnabled !== undefined || value.allowedCurrencies !== undefined, 'Provide at least one gateway setting.');

adminRouter.patch('/payments/gateways/:provider', requireTrustedMutation, async (request, response) => {
  const provider = String(request.params.provider ?? '').toUpperCase();
  if (!(providerIds as readonly string[]).includes(provider)) { response.status(400).json({ error: 'INVALID_PROVIDER' }); return; }
  const admin = response.locals.adminUser as { id: string; role: AdminRole };
  if (admin.role !== AdminRole.SUPER_ADMIN) { response.status(403).json({ error: 'SUPER_ADMIN_REQUIRED' }); return; }
  const validation = gatewayUpdateSchema.safeParse(request.body);
  if (!validation.success) { response.status(400).json({ error: 'INVALID_GATEWAY_SETTINGS', fields: validation.error.issues.map((issue) => issue.message) }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    const data: { isEnabled?: boolean; allowedCurrencies?: string | null } = {};
    if (validation.data.isEnabled !== undefined) data.isEnabled = validation.data.isEnabled;
    if (validation.data.allowedCurrencies !== undefined) {
      const normalized = validation.data.allowedCurrencies === null ? null
        : [...new Set(validation.data.allowedCurrencies.split(',').map((entry) => entry.trim().toUpperCase()).filter((entry) => /^[A-Z]{3}$/.test(entry)))].join(',');
      data.allowedCurrencies = normalized && normalized.length ? normalized : null;
    }
    const config = await database.paymentGatewayConfig.upsert({
      where: { provider: provider as PaymentProvider },
      create: { provider: provider as PaymentProvider, ...data },
      update: data,
    });
    await database.auditLog.create({
      data: {
        actorId: admin.id,
        action: 'payments.gateway.updated',
        entityType: 'PaymentGatewayConfig',
        entityId: config.provider,
        requestId: randomUUID(),
        details: { isEnabled: config.isEnabled, allowedCurrencies: config.allowedCurrencies },
      },
    });
    response.json({ gateway: { provider: config.provider, isEnabled: config.isEnabled, allowedCurrencies: config.allowedCurrencies, updatedAt: config.updatedAt } });
  } catch {
    response.status(503).json({ error: 'GATEWAY_UPDATE_FAILED' });
  }
});

adminRouter.get('/payments/events', requirePermission('donations:read'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    const events = await database.webhookEvent.findMany({
      orderBy: { processedAt: 'desc' },
      take: 50,
      select: { provider: true, eventType: true, eventId: true, processedAt: true, payloadSha256: true },
    });
    response.json({ events });
  } catch {
    response.status(503).json({ error: 'WEBHOOK_EVENTS_UNAVAILABLE' });
  }
});

adminRouter.get('/newsletter/subscribers', requirePermission('newsletter:manage'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const query = subscriberQuerySchema.safeParse({
    search: typeof request.query.search === 'string' ? request.query.search : undefined,
    status: typeof request.query.status === 'string' ? request.query.status : undefined,
    limit: request.query.limit,
  });
  if (!query.success) { response.status(400).json({ error: 'INVALID_QUERY' }); return; }
  try {
    const where: { status?: 'PENDING' | 'SUBSCRIBED' | 'UNSUBSCRIBED'; email?: { contains: string; mode: 'insensitive' } } = {};
    if (query.data.status && query.data.status !== 'ALL') where.status = query.data.status;
    if (query.data.search) where.email = { contains: query.data.search, mode: 'insensitive' };
    const [subscribers, statusRows] = await Promise.all([
      database.newsletterSubscriber.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: query.data.limit ?? 100,
        select: {
          id: true, email: true, status: true, source: true, consentAt: true, consentText: true,
          confirmedAt: true, unsubscribedAt: true, createdAt: true,
        },
      }),
      database.newsletterSubscriber.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    const counts = { PENDING: 0, SUBSCRIBED: 0, UNSUBSCRIBED: 0 };
    for (const row of statusRows) counts[row.status] = row._count._all;
    response.json({ subscribers, counts });
  } catch {
    response.status(503).json({ error: 'NEWSLETTER_DATA_UNAVAILABLE' });
  }
});

adminRouter.get('/newsletter/subscribers/export', requirePermission('newsletter:export'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    const subscribers = await database.newsletterSubscriber.findMany({
      orderBy: { createdAt: 'desc' },
      take: 5000,
      select: { email: true, status: true, source: true, consentAt: true, consentText: true, confirmedAt: true, unsubscribedAt: true, createdAt: true },
    });
    const header = ['email', 'status', 'source', 'consent_at', 'consent_text', 'confirmed_at', 'unsubscribed_at', 'created_at'];
    const rows = subscribers.map((subscriber) => [
      subscriber.email, subscriber.status, subscriber.source, subscriber.consentAt.toISOString(),
      subscriber.consentText ?? '', subscriber.confirmedAt?.toISOString() ?? '',
      subscriber.unsubscribedAt?.toISOString() ?? '', subscriber.createdAt.toISOString(),
    ].map(csvEscape).join(','));
    await database.auditLog.create({
      data: {
        actorId: actor.id,
        action: 'newsletter.subscribers.exported',
        entityType: 'NewsletterSubscriber',
        requestId: randomUUID(),
        details: { count: subscribers.length },
      },
    });
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="evfc-newsletter-subscribers-${new Date().toISOString().slice(0, 10)}.csv"`);
    response.setHeader('Cache-Control', 'no-store');
    response.send([header.join(','), ...rows].join('\n'));
  } catch {
    response.status(503).json({ error: 'NEWSLETTER_EXPORT_FAILED' });
  }
});

adminRouter.delete('/newsletter/subscribers/:id', requireTrustedMutation, requirePermission('newsletter:manage'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    const subscriber = await database.newsletterSubscriber.findUnique({ where: { id: String(request.params.id ?? '') }, select: { id: true, email: true } });
    if (!subscriber) { response.status(404).json({ error: 'SUBSCRIBER_NOT_FOUND' }); return; }
    await database.newsletterSubscriber.delete({ where: { id: subscriber.id } });
    await database.auditLog.create({
      data: {
        actorId: actor.id,
        action: 'newsletter.subscriber.deleted',
        entityType: 'NewsletterSubscriber',
        entityId: subscriber.id,
        requestId: randomUUID(),
        details: { email: subscriber.email },
      },
    });
    response.json({ deleted: true });
  } catch {
    response.status(503).json({ error: 'NEWSLETTER_UPDATE_FAILED' });
  }
});

adminRouter.get('/newsletter/campaigns', requirePermission('newsletter:manage'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    const campaigns = await database.newsletterCampaign.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });
    response.json({ campaigns });
  } catch {
    response.status(503).json({ error: 'NEWSLETTER_DATA_UNAVAILABLE' });
  }
});

adminRouter.post('/newsletter/campaigns', requireTrustedMutation, requirePermission('newsletter:manage'), async (request, response) => {
  const parsed = newsletterCampaignSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_CAMPAIGN', fields: parsed.error.issues.map((issue) => issue.message) }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string; fullName: string };
  try {
    const campaign = await database.newsletterCampaign.create({
      data: {
        subject: parsed.data.subject,
        body: parsed.data.body,
        createdById: actor.id,
        createdByName: actor.fullName,
      },
    });
    await database.auditLog.create({
      data: {
        actorId: actor.id,
        action: 'newsletter.campaign.created',
        entityType: 'NewsletterCampaign',
        entityId: campaign.id,
        requestId: randomUUID(),
        details: { subject: campaign.subject },
      },
    });
    response.status(201).json({ campaign });
  } catch {
    response.status(503).json({ error: 'NEWSLETTER_UPDATE_FAILED' });
  }
});

adminRouter.delete('/newsletter/campaigns/:id', requireTrustedMutation, requirePermission('newsletter:manage'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    const campaign = await database.newsletterCampaign.findUnique({ where: { id: String(request.params.id ?? '') }, select: { id: true, subject: true } });
    if (!campaign) { response.status(404).json({ error: 'CAMPAIGN_NOT_FOUND' }); return; }
    await database.newsletterCampaign.delete({ where: { id: campaign.id } });
    await database.auditLog.create({
      data: {
        actorId: actor.id,
        action: 'newsletter.campaign.deleted',
        entityType: 'NewsletterCampaign',
        entityId: campaign.id,
        requestId: randomUUID(),
        details: { subject: campaign.subject },
      },
    });
    response.json({ deleted: true });
  } catch {
    response.status(503).json({ error: 'NEWSLETTER_UPDATE_FAILED' });
  }
});

adminRouter.post('/newsletter/campaigns/:id/send', requireTrustedMutation, requirePermission('newsletter:manage'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  if (!isEmailDeliveryConfigured()) { response.status(503).json({ error: 'EMAIL_DELIVERY_NOT_CONFIGURED', message: 'Configure SMTP_URL and EMAIL_FROM before sending newsletters.' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    const campaign = await database.newsletterCampaign.findUnique({ where: { id: String(request.params.id ?? '') } });
    if (!campaign) { response.status(404).json({ error: 'CAMPAIGN_NOT_FOUND' }); return; }
    if (campaign.status === 'SENT') { response.status(409).json({ error: 'CAMPAIGN_ALREADY_SENT' }); return; }
    // Consent gate: only confirmed SUBSCRIBED addresses may ever be included.
    const recipients = await database.newsletterSubscriber.findMany({
      where: { status: 'SUBSCRIBED' },
      select: { email: true, unsubscribeToken: true },
    });
    if (!recipients.length) { response.status(409).json({ error: 'NO_RECIPIENTS' }); return; }

    let sent = 0;
    let failed = 0;
    for (const recipient of recipients) {
      try {
        await sendNewsletterCampaignEmail({
          email: recipient.email,
          subject: campaign.subject,
          body: campaign.body,
          unsubscribeUrl: recipient.unsubscribeToken ? unsubscribeUrl(recipient.unsubscribeToken) : null,
        });
        sent += 1;
      } catch {
        failed += 1;
      }
    }
    const updated = await database.newsletterCampaign.update({
      where: { id: campaign.id },
      data: { status: 'SENT', sentAt: new Date(), recipientCount: recipients.length, sentCount: sent, failedCount: failed },
    });
    await database.auditLog.create({
      data: {
        actorId: actor.id,
        action: 'newsletter.campaign.sent',
        entityType: 'NewsletterCampaign',
        entityId: campaign.id,
        requestId: randomUUID(),
        details: { recipientCount: recipients.length, sent, failed },
      },
    });
    response.json({ campaign: updated, sent, failed, total: recipients.length });
  } catch {
    response.status(503).json({ error: 'NEWSLETTER_SEND_FAILED' });
  }
});

adminRouter.get('/campaigns', requirePermission('campaigns:manage'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    const campaigns = await database.campaign.findMany({ orderBy: [{ updatedAt: 'desc' }], include: { _count: { select: { donations: { where: { status: DonationStatus.SUCCEEDED } }, updates: true } } } });
    response.json({ campaigns: campaigns.map((campaign) => ({ ...campaign, targetAmountMinor: campaign.targetAmountMinor?.toString() ?? null, donationCount: campaign._count.donations, updateCount: campaign._count.updates, _count: undefined })) });
  } catch {
    response.status(503).json({ error: 'CAMPAIGN_DATA_UNAVAILABLE' });
  }
});

adminRouter.post('/campaigns', requireTrustedMutation, requirePermission('campaigns:manage'), async (request, response) => {
  const parsed = campaignCreateSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_CAMPAIGN' }); return; }
  if (parsed.data.targetAmountMinor && !parsed.data.targetCurrency) { response.status(422).json({ error: 'CAMPAIGN_TARGET_CURRENCY_REQUIRED' }); return; }
  if (parsed.data.startsAt && parsed.data.endsAt && new Date(parsed.data.endsAt) < new Date(parsed.data.startsAt)) { response.status(422).json({ error: 'CAMPAIGN_DATE_RANGE_INVALID' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    const campaign = await database.$transaction(async (transaction) => {
      const created = await transaction.campaign.create({
        data: {
          slug: parsed.data.slug,
          title: parsed.data.title,
          summary: parsed.data.summary,
          description: parsed.data.description,
          status: CampaignStatus.DRAFT,
          targetAmountMinor: parsed.data.targetAmountMinor ? BigInt(parsed.data.targetAmountMinor) : null,
          targetCurrency: parsed.data.targetCurrency ?? null,
          startsAt: parsed.data.startsAt ? new Date(parsed.data.startsAt) : null,
          endsAt: parsed.data.endsAt ? new Date(parsed.data.endsAt) : null,
        },
      });
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'campaign.created', entityType: 'Campaign', entityId: created.id, requestId: randomUUID(), details: { status: created.status } } });
      return created;
    });
    response.status(201).json({ campaign: { ...campaign, targetAmountMinor: campaign.targetAmountMinor?.toString() ?? null } });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CAMPAIGN_SLUG_ALREADY_EXISTS' }); return; }
    response.status(503).json({ error: 'CAMPAIGN_CREATE_FAILED' });
  }
});

adminRouter.patch('/campaigns/:id', requireTrustedMutation, requirePermission('campaigns:manage'), async (request, response) => {
  const parsed = campaignUpdateSchema.safeParse(request.body);
  const campaignId = singleRouteParam(request.params.id);
  if (!parsed.success || !/^[a-z0-9]{20,32}$/i.test(campaignId)) { response.status(400).json({ error: 'INVALID_CAMPAIGN_UPDATE' }); return; }
  const admin = response.locals.adminUser as { id: string; role: AdminRole; cmsPermissions?: { area: CmsArea; canEdit: boolean; canPublish: boolean }[] };
  if (parsed.data.status && parsed.data.status !== CampaignStatus.DRAFT && parsed.data.status !== CampaignStatus.IN_REVIEW && !hasCampaignCmsAccess(admin, 'publish')) {
    response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.CAMPAIGNS, access: 'publish' });
    return;
  }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    const campaign = await database.$transaction(async (transaction) => {
      const current = await transaction.campaign.findUnique({ where: { id: campaignId } });
      if (!current) return null;
      const data = parsed.data;
      const nextTargetAmount = data.targetAmountMinor !== undefined ? data.targetAmountMinor : current.targetAmountMinor?.toString() ?? null;
      const nextTargetCurrency = data.targetCurrency !== undefined ? data.targetCurrency : current.targetCurrency;
      const nextStartsAt = data.startsAt !== undefined ? data.startsAt === null ? null : new Date(data.startsAt) : current.startsAt;
      const nextEndsAt = data.endsAt !== undefined ? data.endsAt === null ? null : new Date(data.endsAt) : current.endsAt;
      if (nextTargetAmount !== null && !nextTargetCurrency) throw new CampaignConfigurationError('CAMPAIGN_TARGET_CURRENCY_REQUIRED');
      if (nextStartsAt && nextEndsAt && nextEndsAt < nextStartsAt) throw new CampaignConfigurationError('CAMPAIGN_DATE_RANGE_INVALID');
      const contentChanged = data.slug !== undefined || data.title !== undefined || data.summary !== undefined || data.description !== undefined || data.targetAmountMinor !== undefined || data.targetCurrency !== undefined || data.startsAt !== undefined || data.endsAt !== undefined;
      const nextStatus = data.status ?? (current.status === CampaignStatus.ACTIVE && contentChanged && !hasCampaignCmsAccess(admin, 'publish') ? CampaignStatus.IN_REVIEW : undefined);
      const updated = await transaction.campaign.update({
        where: { id: current.id },
        data: {
          ...(data.slug !== undefined ? { slug: data.slug } : {}),
          ...(data.title !== undefined ? { title: data.title } : {}),
          ...(data.summary !== undefined ? { summary: data.summary } : {}),
          ...(data.description !== undefined ? { description: data.description } : {}),
          ...(data.targetAmountMinor !== undefined ? { targetAmountMinor: data.targetAmountMinor === null ? null : BigInt(data.targetAmountMinor) } : {}),
          ...(data.targetCurrency !== undefined ? { targetCurrency: data.targetCurrency } : {}),
          ...(data.startsAt !== undefined ? { startsAt: data.startsAt === null ? null : new Date(data.startsAt) } : {}),
          ...(data.endsAt !== undefined ? { endsAt: data.endsAt === null ? null : new Date(data.endsAt) } : {}),
          ...(nextStatus !== undefined ? {
            status: nextStatus,
            ...(nextStatus === CampaignStatus.ACTIVE ? { publishedAt: current.publishedAt ?? new Date() } : {}),
            ...(nextStatus !== CampaignStatus.ACTIVE ? { publishedAt: null } : {}),
          } : {}),
        },
      });
      await transaction.auditLog.create({ data: { actorId: admin.id, action: 'campaign.updated', entityType: 'Campaign', entityId: updated.id, requestId: randomUUID(), details: { status: updated.status } } });
      return updated;
    });
    if (!campaign) { response.status(404).json({ error: 'CAMPAIGN_NOT_FOUND' }); return; }
    response.json({ campaign: { ...campaign, targetAmountMinor: campaign.targetAmountMinor?.toString() ?? null } });
  } catch (error) {
    if (error instanceof CampaignConfigurationError) { response.status(422).json({ error: error.message }); return; }
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CAMPAIGN_SLUG_ALREADY_EXISTS' }); return; }
    response.status(503).json({ error: 'CAMPAIGN_UPDATE_FAILED' });
  }
});

adminRouter.get('/volunteers', requirePermission('volunteers:manage'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    const applications = await database.volunteerApplication.findMany({ orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, fullName: true, email: true, phone: true, location: true, country: true, interestArea: true, skills: true, experience: true, motivation: true, availability: true, status: true, createdAt: true } });
    response.json({ applications });
  } catch {
    response.status(503).json({ error: 'VOLUNTEER_DATA_UNAVAILABLE' });
  }
});

adminRouter.patch('/volunteers/:id/status', requireTrustedMutation, requirePermission('volunteers:manage'), async (request, response) => {
  const parsed = volunteerStatusSchema.safeParse(request.body);
  const applicationId = singleRouteParam(request.params.id);
  if (!parsed.success || !/^[a-z0-9]{20,32}$/i.test(applicationId)) { response.status(400).json({ error: 'INVALID_VOLUNTEER_UPDATE' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    const updated = await database.$transaction(async (transaction) => {
      const application = await transaction.volunteerApplication.update({ where: { id: applicationId }, data: { status: parsed.data.status, reviewedById: actor.id }, select: { id: true, status: true, updatedAt: true } });
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'volunteer.status_changed', entityType: 'VolunteerApplication', entityId: application.id, requestId: randomUUID(), details: { status: application.status } } });
      return application;
    });
    response.json({ application: updated });
  } catch {
    response.status(404).json({ error: 'VOLUNTEER_APPLICATION_NOT_FOUND' });
  }
});

const inquiryStatusUpdateSchema = z.object({ status: z.nativeEnum(InquiryStatus) }).strict();
const inquiryKinds = ['contact', 'partnership', 'review'] as const;

adminRouter.patch('/inquiries/:kind/:id/status', requireTrustedMutation, requirePermission('content:manage'), async (request, response) => {
  const kind = String(request.params.kind ?? '');
  const inquiryId = singleRouteParam(request.params.id);
  const parsed = inquiryStatusUpdateSchema.safeParse(request.body);
  if (!parsed.success || !/^[a-z0-9]{20,32}$/i.test(inquiryId) || !inquiryKinds.includes(kind as (typeof inquiryKinds)[number])) {
    response.status(400).json({ error: 'INVALID_INQUIRY_UPDATE' });
    return;
  }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  const entityType = kind === 'contact' ? 'ContactInquiry' : kind === 'review' ? 'Review' : 'PartnershipInquiry';
  const action = kind === 'contact' ? 'contact.status_changed' : kind === 'review' ? 'review.status_changed' : 'partnership.status_changed';
  try {
    await database.$transaction(async (transaction) => {
      const data = { status: parsed.data.status, reviewedById: actor.id };
      let inquiryIdUpdated: string;
      if (kind === 'contact') {
        const updated = await transaction.contactInquiry.update({ where: { id: inquiryId }, data, select: { id: true } });
        inquiryIdUpdated = updated.id;
      } else if (kind === 'review') {
        const existing = await transaction.review.findUnique({ where: { id: inquiryId }, select: { publishedAt: true } });
        if (!existing) throw new Error('REVIEW_NOT_FOUND');
        const updated = await transaction.review.update({
          where: { id: inquiryId },
          data: { ...data, publishedAt: nextPublishedAt(parsed.data.status, new Date(), existing.publishedAt) },
          select: { id: true },
        });
        inquiryIdUpdated = updated.id;
      } else {
        const updated = await transaction.partnershipInquiry.update({ where: { id: inquiryId }, data, select: { id: true } });
        inquiryIdUpdated = updated.id;
      }
      await transaction.auditLog.create({ data: { actorId: actor.id, action, entityType, entityId: inquiryIdUpdated, requestId: randomUUID(), details: { status: parsed.data.status } } });
    });
    response.json({ updated: true });
  } catch {
    response.status(404).json({ error: 'INQUIRY_NOT_FOUND' });
  }
});

adminRouter.get('/inquiries', requirePermission('content:manage'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    const [contact, partnerships, newsletter, reviews] = await Promise.all([
      database.contactInquiry.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
      database.partnershipInquiry.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
      database.newsletterSubscriber.findMany({ orderBy: { createdAt: 'desc' }, take: 100, select: { email: true, consentAt: true, createdAt: true, unsubscribedAt: true } }),
      database.review.findMany({ orderBy: { createdAt: 'desc' }, take: 100 }),
    ]);
    response.json({ contact, partnerships, newsletter, reviews });
  } catch { response.status(503).json({ error: 'INQUIRY_DATA_UNAVAILABLE' }); }
});

adminRouter.get('/projects', requirePermission('content:manage'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    const projects = await database.project.findMany({
      orderBy: { updatedAt: 'desc' },
      select: { id: true, slug: true, title: true, summary: true, description: true, location: true, participants: true, timeframe: true, partners: true, measurement: true, imageUrl: true, status: true, publishedAt: true, completedAt: true, createdAt: true, updatedAt: true },
    });
    response.json({ projects });
  } catch {
    response.status(503).json({ error: 'PROJECTS_UNAVAILABLE' });
  }
});

adminRouter.post('/projects', requireTrustedMutation, requirePermission('content:manage'), async (request, response) => {
  const parsed = projectInputSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: 'INVALID_PROJECT', fields: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
    return;
  }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    const project = await database.$transaction(async (transaction) => {
      // New projects always start as drafts; publication is an explicit second step.
      const created = await transaction.project.create({ data: { ...parsed.data, status: ContentStatus.DRAFT } });
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'project.created', entityType: 'Project', entityId: created.id, requestId: randomUUID(), details: { slug: created.slug, status: created.status } } });
      return created;
    });
    response.status(201).json({ project });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'PROJECT_SLUG_ALREADY_EXISTS' }); return; }
    response.status(503).json({ error: 'PROJECT_CREATE_FAILED' });
  }
});

adminRouter.patch('/projects/:id', requireTrustedMutation, requirePermission('content:manage'), async (request, response) => {
  const projectId = singleRouteParam(request.params.id);
  const parsed = projectUpdateSchema.safeParse(request.body);
  if (!parsed.success || !/^[a-z0-9]{20,32}$/i.test(projectId)) {
    response.status(400).json({ error: 'INVALID_PROJECT_UPDATE', fields: parsed.success ? [] : parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
    return;
  }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    const project = await database.$transaction(async (transaction) => {
      const current = await transaction.project.findUnique({ where: { id: projectId }, select: { id: true, slug: true, status: true, publishedAt: true, completedAt: true } });
      if (!current) throw new ProjectNotFoundError();
      const transition = parsed.data.status ? nextPublishState(current, parsed.data.status) : null;
      const { completed, ...fields } = parsed.data;
      const completion = completed === undefined ? {} : completed
        ? { completedAt: current.completedAt ?? new Date() }
        : { completedAt: null };
      const updated = await transaction.project.update({
        where: { id: projectId },
        data: {
          ...fields,
          ...(transition ? { status: transition.status, publishedAt: transition.publishedAt } : {}),
          ...completion,
        },
      });
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'project.updated', entityType: 'Project', entityId: updated.id, requestId: randomUUID(), details: { slug: updated.slug, status: updated.status, ...(completed === undefined ? {} : { completed }) } } });
      invalidateImpactStats();
      return updated;
    });
    response.json({ project });
  } catch (error) {
    if (error instanceof ProjectNotFoundError) { response.status(404).json({ error: 'PROJECT_NOT_FOUND' }); return; }
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'PROJECT_SLUG_ALREADY_EXISTS' }); return; }
    response.status(503).json({ error: 'PROJECT_UPDATE_FAILED' });
  }
});

adminRouter.delete('/projects/:id', requireTrustedMutation, requirePermission('content:manage'), async (request, response) => {
  const projectId = singleRouteParam(request.params.id);
  if (!/^[a-z0-9]{20,32}$/i.test(projectId)) { response.status(400).json({ error: 'INVALID_PROJECT_UPDATE' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    await database.$transaction(async (transaction) => {
      const current = await transaction.project.findUnique({ where: { id: projectId }, select: { id: true, slug: true, status: true } });
      if (!current) throw new ProjectNotFoundError();
      // A live project must be explicitly unpublished before it can be removed.
      if (current.status === ContentStatus.PUBLISHED) throw new ProjectPublishedError();
      await transaction.project.delete({ where: { id: projectId } });
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'project.deleted', entityType: 'Project', entityId: projectId, requestId: randomUUID(), details: { slug: current.slug } } });
    });
    response.json({ deleted: true });
  } catch (error) {
    if (error instanceof ProjectNotFoundError) { response.status(404).json({ error: 'PROJECT_NOT_FOUND' }); return; }
    if (error instanceof ProjectPublishedError) { response.status(409).json({ error: 'PROJECT_PUBLISHED_UNPUBLISH_FIRST' }); return; }
    response.status(503).json({ error: 'PROJECT_DELETE_FAILED' });
  }
});

adminRouter.post('/donations/:id/status', requireTrustedMutation, requirePermission('donations:manage'), async (request, response) => {
  const donationId = singleRouteParam(request.params.id);
  const parsed = statusChangeSchema.safeParse(request.body);
  if (!parsed.success || !/^[a-z0-9]{20,32}$/i.test(donationId)) {
    response.status(400).json({ error: 'INVALID_DONATION_STATUS_CHANGE', fields: parsed.success ? [] : parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
    return;
  }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    const donation = await database.$transaction(async (transaction) => {
      const current = await transaction.donation.findUnique({ where: { id: donationId }, select: { id: true, reference: true, status: true, confirmedAt: true } });
      if (!current) throw new DonationNotFoundError();
      // Money-confirmed states are out of reach for manual corrections (see donation-controls).
      if (!canManuallySetStatus(current.status, parsed.data.status)) throw new DonationTransitionError();
      const updated = await transaction.donation.update({
        where: { id: donationId },
        data: {
          status: parsed.data.status,
          ...(parsed.data.status === DonationStatus.SUCCEEDED && !current.confirmedAt ? { confirmedAt: new Date() } : {}),
        },
        select: { id: true, reference: true, status: true, confirmedAt: true, refundedAt: true, currency: true, amountMinor: true, reportingCurrency: true },
      });
      if (parsed.data.status === DonationStatus.SUCCEEDED) {
        await snapshotDonationReporting(transaction, updated, { allowRefresh: false }).catch(() => undefined);
      }
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'donation.status_changed', entityType: 'Donation', entityId: updated.id, requestId: randomUUID(), details: { reference: updated.reference, from: current.status, to: updated.status, reason: parsed.data.reason } } });
      invalidateImpactStats();
      return updated;
    });
    response.json({ donation: { ...donation, amountMinor: donation.amountMinor.toString() } });
  } catch (error) {
    if (error instanceof DonationNotFoundError) { response.status(404).json({ error: 'DONATION_NOT_FOUND' }); return; }
    if (error instanceof DonationTransitionError) { response.status(409).json({ error: 'INVALID_DONATION_STATUS_TRANSITION' }); return; }
    response.status(503).json({ error: 'DONATION_UPDATE_FAILED' });
  }
});

adminRouter.post('/donations/:id/refund', requireTrustedMutation, requirePermission('donations:manage'), async (request, response) => {
  const donationId = singleRouteParam(request.params.id);
  const parsed = refundRequestSchema.safeParse(request.body ?? {});
  if (!parsed.success || !/^[a-z0-9]{20,32}$/i.test(donationId)) { response.status(400).json({ error: 'INVALID_REFUND_REQUEST' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  let donation: (Donation & { donor: { email: string } }) | null = null;
  try {
    donation = await database.donation.findUnique({ where: { id: donationId }, include: { donor: { select: { email: true } } } });
  } catch {
    response.status(503).json({ error: 'DONATION_UPDATE_FAILED' }); return;
  }
  if (!donation) { response.status(404).json({ error: 'DONATION_NOT_FOUND' }); return; }
  if (!isRefundEligible(donation.status)) { response.status(409).json({ error: 'DONATION_NOT_REFUNDABLE' }); return; }
  try {
    // Provider first: the ledger only moves after the provider confirms the refund.
    const { providerRefundId } = await requestProviderRefund(donation);
    await database.$transaction(async (transaction) => {
      await applyDonationRefund(transaction, donation!, null);
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'donation.refunded', entityType: 'Donation', entityId: donation!.id, requestId: randomUUID(), details: { reference: donation!.reference, provider: donation!.provider, providerRefundId, reason: parsed.data.reason ?? null } } });
    });
    response.json({ refunded: true, donation: { id: donation.id, reference: donation.reference, status: DonationStatus.REFUNDED, refundedAt: new Date() } });
  } catch (error) {
    if (error instanceof RefundOperationError && error.code === 'DONATION_MISSING_PROVIDER_TRANSACTION') {
      response.status(409).json({ error: 'DONATION_MISSING_PROVIDER_TRANSACTION' }); return;
    }
    if (error instanceof RefundOperationError) { response.status(502).json({ error: 'REFUND_PROVIDER_FAILED' }); return; }
    const code = paymentErrorCode(error);
    if (code === 'PROVIDER_NOT_CONFIGURED') { response.status(503).json({ error: 'REFUND_PROVIDER_NOT_CONFIGURED' }); return; }
    response.status(502).json({ error: 'REFUND_PROVIDER_FAILED' });
  }
});

adminRouter.get('/currencies', requireSuperAdmin, async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    const [currencyRecord, rates] = await Promise.all([
      database.siteSetting.findUnique({ where: { key: 'currency.settings' } }),
      loadExchangeRateSnapshot({ refreshIfStale: false }),
    ]);
    const settings = normalizeCurrencySettings(currencyRecord ? (typeof currencyRecord.value === 'string' ? JSON.parse(currencyRecord.value) : currencyRecord.value) : null);
    const availability = await getProviderAvailability(database);
    const totals = await database.donation.groupBy({ by: ['currency', 'status'], _sum: { amountMinor: true }, _count: { _all: true } });
    response.json({
      settings,
      supported: supportedCurrencyCodes.map((code) => currencyMeta[code]),
      rates: rates.snapshot
        ? { base: rates.snapshot.base, rates: rates.snapshot.rates, fetchedAt: rates.snapshot.fetchedAt, providerTime: rates.snapshot.providerTime, stale: rates.stale }
        : null,
      providers: availability.map((provider) => ({
        id: provider.id,
        label: provider.label,
        state: provider.state,
        mode: provider.mode,
        configured: provider.configured,
        enabled: provider.enabled,
        currencies: provider.currencies,
        accountCurrencies: provider.accountCurrencies,
        envCurrencies: provider.envCurrencies,
        recurring: provider.recurring,
      })),
      totalsByCurrency: totals.map((item) => ({ currency: item.currency, status: item.status, amountMinor: item._sum.amountMinor?.toString() ?? '0', count: item._count._all })),
    });
  } catch {
    response.status(503).json({ error: 'CURRENCY_DATA_UNAVAILABLE' });
  }
});

adminRouter.put('/currencies/settings', requireTrustedMutation, requireSuperAdmin, async (request, response) => {
  const parsed = currencySettingsSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: 'INVALID_CURRENCY_SETTINGS', fields: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
    return;
  }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    await database.$transaction(async (transaction) => {
      await transaction.siteSetting.upsert({
        where: { key: 'currency.settings' },
        create: { key: 'currency.settings', value: parsed.data as unknown as Prisma.InputJsonValue, description: 'Enabled currencies, defaults, country mapping and regional groups.', updatedById: actor.id },
        update: { value: parsed.data as unknown as Prisma.InputJsonValue, description: 'Enabled currencies, defaults, country mapping and regional groups.', updatedById: actor.id },
      });
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'currency.settings_updated', entityType: 'SiteSetting', entityId: 'currency.settings', requestId: randomUUID(), details: { enabled: parsed.data.enabled, default: parsed.data.default, reporting: parsed.data.reporting } } });
    });
    response.json({ settings: parsed.data });
  } catch {
    response.status(503).json({ error: 'CURRENCY_SETTINGS_UPDATE_FAILED' });
  }
});

adminRouter.post('/currencies/rates/refresh', requireTrustedMutation, requireSuperAdmin, async (_request, response) => {
  try {
    const snapshot = await refreshExchangeRates();
    response.json({ rates: { base: snapshot.base, rates: snapshot.rates, fetchedAt: snapshot.fetchedAt, providerTime: snapshot.providerTime, stale: false } });
  } catch (error) {
    if (error instanceof ExchangeRateError) { response.status(502).json({ error: error.code }); return; }
    response.status(502).json({ error: 'RATE_PROVIDER_UNAVAILABLE' });
  }
});

adminRouter.get('/donations/report', requirePermission('donations:read'), async (request, response) => {
  const currency = String(request.query.currency ?? '').trim().toUpperCase();
  if (!(supportedCurrencyCodes as readonly string[]).includes(currency)) { response.status(400).json({ error: 'CURRENCY_UNSUPPORTED' }); return; }
  const format = request.query.format === 'csv' ? 'csv' : 'json';
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    const [totals, rows, currencyRecord, rates] = await Promise.all([
      database.donation.groupBy({ by: ['status'], where: { currency }, _sum: { amountMinor: true }, _count: { _all: true } }),
      database.donation.findMany({ where: { currency }, orderBy: { createdAt: 'desc' }, take: 500, select: { reference: true, createdAt: true, status: true, amountMinor: true, currency: true, reportingCurrency: true, reportingAmountMinor: true, exchangeRate: true, exchangeRateAt: true, provider: true, receiptNumber: true } }),
      database.siteSetting.findUnique({ where: { key: 'currency.settings' } }),
      loadExchangeRateSnapshot({ refreshIfStale: false }),
    ]);
    const settings = normalizeCurrencySettings(currencyRecord ? (typeof currencyRecord.value === 'string' ? JSON.parse(currencyRecord.value) : currencyRecord.value) : null);
    const rate = rates.snapshot ? rateBetween(currency, settings.reporting, rates.snapshot) : null;
    const serializedRows = rows.map((row) => ({
      reference: row.reference,
      createdAt: row.createdAt.toISOString(),
      status: row.status,
      amountMinor: row.amountMinor.toString(),
      currency: row.currency,
      reportingCurrency: row.reportingCurrency,
      reportingAmountMinor: row.reportingAmountMinor?.toString() ?? null,
      exchangeRate: row.exchangeRate ? String(row.exchangeRate) : null,
      exchangeRateAt: row.exchangeRateAt?.toISOString() ?? null,
      provider: row.provider,
      receiptNumber: row.receiptNumber,
    }));
    if (format === 'csv') {
      const header = ['Reference', 'Created at', 'Status', 'Amount (minor)', 'Currency', 'Reporting currency', 'Reporting amount (minor)', 'Exchange rate', 'Exchange rate at', 'Provider', 'Receipt'];
      const lines = [header.map(csvEscape).join(',')];
      for (const row of serializedRows) {
        lines.push([row.reference, row.createdAt, row.status, row.amountMinor, row.currency, row.reportingCurrency ?? '', row.reportingAmountMinor ?? '', row.exchangeRate ?? '', row.exchangeRateAt ?? '', row.provider, row.receiptNumber ?? ''].map(csvEscape).join(','));
      }
      response.setHeader('Content-Type', 'text/csv; charset=utf-8');
      response.setHeader('Content-Disposition', `attachment; filename="evfc-donations-${currency}.csv"`);
      response.send(`${lines.join('\n')}\n`);
      return;
    }
    response.json({
      currency,
      generatedAt: new Date().toISOString(),
      totals: totals.map((item) => ({ status: item.status, amountMinor: item._sum.amountMinor?.toString() ?? '0', count: item._count._all })),
      reporting: { currency: settings.reporting, rate, rateAt: rates.snapshot?.fetchedAt ?? null },
      rows: serializedRows,
    });
  } catch {
    response.status(503).json({ error: 'DONATION_REPORT_UNAVAILABLE' });
  }
});

adminRouter.get('/impact-stats', requirePermission('donations:summary'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  try {
    const [stats, settings, currencyRecord] = await Promise.all([
      getImpactStats(),
      getImpactSettings(),
      database.siteSetting.findUnique({ where: { key: 'currency.settings' } }),
    ]);
    const currencySettings = normalizeCurrencySettings(currencyRecord ? (typeof currencyRecord.value === 'string' ? JSON.parse(currencyRecord.value) : currencyRecord.value) : null);
    response.json({
      stats,
      settings,
      reportingCurrency: currencySettings.reporting,
      availableReporting: [...supportedCurrencyCodes],
      currencyMeta: supportedCurrencyCodes.map((code) => currencyMeta[code]),
    });
  } catch {
    response.status(503).json({ error: 'IMPACT_STATS_UNAVAILABLE' });
  }
});

adminRouter.put('/impact-settings', requireTrustedMutation, requireSuperAdmin, async (request, response) => {
  const body = typeof request.body === 'object' && request.body !== null ? request.body as { settings?: unknown; reporting?: unknown } : {};
  const parsed = impactSettingsSchema.safeParse(body.settings);
  const reporting = typeof body.reporting === 'string' && body.reporting.trim() ? body.reporting.trim().toUpperCase() : null;
  if (!parsed.success || (reporting !== null && !(supportedCurrencyCodes as readonly string[]).includes(reporting))) {
    response.status(400).json({
      error: 'INVALID_IMPACT_SETTINGS',
      fields: parsed.success ? [{ path: ['reporting'], message: 'Choose a supported reporting currency.' }] : parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    });
    return;
  }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    let savedReporting = reporting;
    await database.$transaction(async (transaction) => {
      await transaction.siteSetting.upsert({
        where: { key: 'impact.settings' },
        create: { key: 'impact.settings', value: parsed.data as unknown as Prisma.InputJsonValue, description: 'Homepage impact section heading, description and card visibility.', updatedById: actor.id },
        update: { value: parsed.data as unknown as Prisma.InputJsonValue, description: 'Homepage impact section heading, description and card visibility.', updatedById: actor.id },
      });
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'impact.settings_updated', entityType: 'SiteSetting', entityId: 'impact.settings', requestId: randomUUID(), details: { kicker: parsed.data.kicker, cards: { donors: parsed.data.showDonors, funds: parsed.data.showFunds, count: parsed.data.showCount, projects: parsed.data.showProjects } } } });
      if (reporting) {
        const currencyRecord = await transaction.siteSetting.findUnique({ where: { key: 'currency.settings' } });
        const currencySettings = normalizeCurrencySettings(currencyRecord ? (typeof currencyRecord.value === 'string' ? JSON.parse(currencyRecord.value) : currencyRecord.value) : null);
        if (currencySettings.reporting !== reporting) {
          const next = { ...currencySettings, reporting };
          await transaction.siteSetting.upsert({
            where: { key: 'currency.settings' },
            create: { key: 'currency.settings', value: next as unknown as Prisma.InputJsonValue, description: 'Enabled currencies, defaults, country mapping and regional groups.', updatedById: actor.id },
            update: { value: next as unknown as Prisma.InputJsonValue, updatedById: actor.id },
          });
          await transaction.auditLog.create({ data: { actorId: actor.id, action: 'currency.settings_updated', entityType: 'SiteSetting', entityId: 'currency.settings', requestId: randomUUID(), details: { reporting } } });
          invalidateImpactStats();
        }
      } else {
        const currencyRecord = await transaction.siteSetting.findUnique({ where: { key: 'currency.settings' } });
        const currencySettings = normalizeCurrencySettings(currencyRecord ? (typeof currencyRecord.value === 'string' ? JSON.parse(currencyRecord.value) : currencyRecord.value) : null);
        savedReporting = currencySettings.reporting;
      }
    });
    response.json({ settings: parsed.data, reporting: savedReporting });
  } catch {
    response.status(503).json({ error: 'IMPACT_SETTINGS_UPDATE_FAILED' });
  }
});

adminRouter.get('/audit', requirePermission('audit:read'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'ADMIN_SERVICE_UNAVAILABLE' }); return; }
  const limit = Math.min(200, Math.max(1, Number.parseInt(String(request.query.limit ?? '100'), 10) || 100));
  try {
    const events = await database.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: { id: true, action: true, entityType: true, entityId: true, createdAt: true, actor: { select: { email: true, fullName: true, role: true } } },
    });
    response.json({ events });
  } catch {
    response.status(503).json({ error: 'AUDIT_DATA_UNAVAILABLE' });
  }
});

function singleRouteParam(value: string | string[]) {
  return Array.isArray(value) ? value[0] ?? '' : value;
}

class LastSuperAdminError extends Error {}
class CampaignConfigurationError extends Error {}
class ProjectNotFoundError extends Error {}
class ProjectPublishedError extends Error {}
class DonationNotFoundError extends Error {}
class DonationTransitionError extends Error {}
class DonationNotRefundableError extends Error {}

function isSerializationConflict(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034';
}

function isUniqueConstraintError(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}
