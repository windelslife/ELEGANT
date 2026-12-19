import { randomUUID } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { AdminRole } from '@prisma/client';
import { z } from 'zod';
import { getPrisma } from './db.js';
import { isEmailDeliveryConfigured, sendDonorSignInLink } from './email.js';
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_TTL_MS,
  DONOR_LOGIN_TTL_MS,
  DONOR_SESSION_COOKIE,
  DONOR_SESSION_TTL_MS,
  clearSessionCookie,
  createOpaqueToken,
  getPublicAppOrigin,
  hashOpaqueToken,
  hashPassword,
  hasTrustedOrigin,
  normalizeEmail,
  readCookie,
  setSessionCookie,
  verifyPassword,
} from './auth-security.js';

const adminLoginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false });
const adminAccountLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false, keyGenerator: (request) => {
  const parsed = loginSchema.safeParse(request.body);
  return parsed.success ? hashOpaqueToken(normalizeEmail(parsed.data.email)) : 'invalid-admin-login';
} });
const donorLinkLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 4, standardHeaders: true, legacyHeaders: false });
const donorEmailLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 4, standardHeaders: true, legacyHeaders: false, keyGenerator: (request) => {
  const parsed = donorEmailSchema.safeParse(request.body);
  return parsed.success ? hashOpaqueToken(normalizeEmail(parsed.data.email)) : 'invalid-donor-email';
} });
const donorVerifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: true, legacyHeaders: false });
const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(256),
}).strict();
const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(14).max(256),
}).strict();
const donorEmailSchema = z.object({ email: z.string().trim().email().max(254) }).strict();
const donorTokenSchema = z.object({ token: z.string().min(40).max(64).regex(/^[A-Za-z0-9_-]+$/) }).strict();
const dummyPasswordHash = `scrypt$16384$8$1$${'a'.repeat(32)}$${'0'.repeat(128)}`;

export const authRouter = express.Router();

export async function requireAdmin(request: Request, response: Response, next: NextFunction) {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'AUTH_SERVICE_UNAVAILABLE' }); return; }
  const token = readCookie(request, ADMIN_SESSION_COOKIE);
  if (!token || token.length !== 43) { response.status(401).json({ error: 'AUTH_REQUIRED' }); return; }
  try {
    const tokenHash = hashOpaqueToken(token);
    const session = await database.adminSession.findUnique({
      where: { tokenHash },
      include: { adminUser: { select: { id: true, email: true, fullName: true, role: true, mustChangePassword: true, mfaEnabled: true, disabledAt: true, cmsPermissions: { select: { area: true, canEdit: true, canPublish: true } } } } },
    });
    const now = new Date();
    if (!session || session.revokedAt || session.expiresAt <= now || session.adminUser.disabledAt) {
      if (session && !session.revokedAt) await database.adminSession.update({ where: { id: session.id }, data: { revokedAt: now } }).catch(() => undefined);
      clearSessionCookie(response, ADMIN_SESSION_COOKIE);
      response.status(401).json({ error: 'AUTH_REQUIRED' });
      return;
    }
    response.locals.adminUser = session.adminUser;
    response.locals.adminSessionId = session.id;
    response.locals.adminTokenHash = tokenHash;
    if (!session.lastUsedAt || now.getTime() - session.lastUsedAt.getTime() > 5 * 60 * 1000) {
      void database.adminSession.update({ where: { id: session.id }, data: { lastUsedAt: now } }).catch(() => undefined);
    }
    next();
  } catch {
    response.status(503).json({ error: 'AUTH_SERVICE_UNAVAILABLE' });
  }
}

export function requirePasswordChangeComplete(_request: Request, response: Response, next: NextFunction) {
  const admin = response.locals.adminUser as { mustChangePassword?: boolean } | undefined;
  if (admin?.mustChangePassword) { response.status(403).json({ error: 'PASSWORD_CHANGE_REQUIRED' }); return; }
  next();
}

export async function requireDonor(request: Request, response: Response, next: NextFunction) {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'DONOR_SERVICE_UNAVAILABLE' }); return; }
  const token = readCookie(request, DONOR_SESSION_COOKIE);
  if (!token || token.length !== 43) { response.status(401).json({ error: 'DONOR_AUTH_REQUIRED' }); return; }
  try {
    const tokenHash = hashOpaqueToken(token);
    const session = await database.donorSession.findUnique({
      where: { tokenHash },
      include: { donor: { select: { id: true, email: true, fullName: true, emailConsent: true } } },
    });
    const now = new Date();
    if (!session || session.revokedAt || session.expiresAt <= now) {
      if (session && !session.revokedAt) await database.donorSession.update({ where: { id: session.id }, data: { revokedAt: now } }).catch(() => undefined);
      clearSessionCookie(response, DONOR_SESSION_COOKIE);
      response.status(401).json({ error: 'DONOR_AUTH_REQUIRED' });
      return;
    }
    response.locals.donor = session.donor;
    response.locals.donorSessionId = session.id;
    if (!session.lastUsedAt || now.getTime() - session.lastUsedAt.getTime() > 10 * 60 * 1000) {
      void database.donorSession.update({ where: { id: session.id }, data: { lastUsedAt: now } }).catch(() => undefined);
    }
    next();
  } catch {
    response.status(503).json({ error: 'DONOR_SERVICE_UNAVAILABLE' });
  }
}

authRouter.get('/status', async (_request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  const database = getPrisma();
  const appOriginReady = Boolean(getPublicAppOrigin());
  const emailReady = isEmailDeliveryConfigured();
  if (!database || !appOriginReady) {
    response.json({ staffLoginEnabled: false, donorLoginEnabled: false, reason: 'DATABASE_OR_APP_ORIGIN_NOT_CONFIGURED' });
    return;
  }
  if (!emailReady) {
    response.json({ staffLoginEnabled: false, donorLoginEnabled: false, reason: 'EMAIL_PROVIDER_NOT_CONFIGURED' });
    return;
  }
  try {
    await Promise.all([
      database.adminUser.count(), database.adminSession.count(), database.auditLog.count(),
      database.donor.count(), database.donorLoginToken.count(), database.donorSession.count(),
      database.siteSetting.count(), database.campaign.count(), database.contentPage.count(), database.story.count(),
      database.cmsPost.count(), database.postCategory.count(), database.contentRevision.count(), database.mediaAsset.count(), database.cmsPermissionGrant.count(),
    ]);
    response.json({ staffLoginEnabled: true, donorLoginEnabled: true, reason: null });
  } catch {
    response.json({ staffLoginEnabled: false, donorLoginEnabled: false, reason: 'DATABASE_SCHEMA_NOT_READY' });
  }
});

authRouter.post('/admin/login', adminLoginLimiter, adminAccountLimiter, async (request, response) => {
  if (!hasTrustedOrigin(request)) { response.status(403).json({ error: 'UNTRUSTED_ORIGIN' }); return; }
  const parsed = loginSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_LOGIN' }); return; }
  const database = getPrisma();
  const appOrigin = getPublicAppOrigin();
  if (!database || !appOrigin || !isEmailDeliveryConfigured()) {
    response.status(503).json({ error: 'ADMIN_AUTH_NOT_CONFIGURED', message: 'Staff sign-in requires the database, migrations, public app origin and email provider to be configured.' });
    return;
  }

  const email = normalizeEmail(parsed.data.email);
  let admin;
  try {
    admin = await database.adminUser.findUnique({
      where: { email },
      select: { id: true, email: true, fullName: true, passwordHash: true, role: true, disabledAt: true, mfaEnabled: true, mustChangePassword: true, cmsPermissions: { select: { area: true, canEdit: true, canPublish: true } } },
    });
    const passwordMatches = await verifyPassword(parsed.data.password, admin?.passwordHash || dummyPasswordHash);
    if (!admin || !passwordMatches || admin.disabledAt) {
      response.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' });
      return;
    }
    if (admin.mfaEnabled) {
      response.status(403).json({ error: 'MFA_REQUIRED', message: 'This account requires multi-factor authentication, which is not enabled in this deployment.' });
      return;
    }

    const token = createOpaqueToken();
    const expiresAt = new Date(Date.now() + ADMIN_SESSION_TTL_MS);
    const tokenHash = hashOpaqueToken(token);
    await database.$transaction([
      database.adminSession.deleteMany({ where: { adminUserId: admin.id, OR: [{ expiresAt: { lte: new Date() } }, { revokedAt: { not: null } }] } }),
      database.adminSession.create({ data: { tokenHash, adminUserId: admin.id, expiresAt } }),
      database.adminUser.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } }),
      database.auditLog.create({ data: { actorId: admin.id, action: 'auth.admin.login', entityType: 'AdminUser', entityId: admin.id, requestId: randomUUID() } }),
    ]);
    setSessionCookie(response, ADMIN_SESSION_COOKIE, token, expiresAt);
    response.json({ user: { id: admin.id, email: admin.email, fullName: admin.fullName, role: admin.role, mustChangePassword: admin.mustChangePassword, cmsPermissions: admin.cmsPermissions } });
  } catch {
    response.status(503).json({ error: 'ADMIN_AUTH_UNAVAILABLE' });
  }
});

authRouter.post('/admin/logout', async (request, response) => {
  if (!hasTrustedOrigin(request)) { response.status(403).json({ error: 'UNTRUSTED_ORIGIN' }); return; }
  const token = readCookie(request, ADMIN_SESSION_COOKIE);
  const database = getPrisma();
  if (token && database) {
    await database.adminSession.updateMany({ where: { tokenHash: hashOpaqueToken(token), revokedAt: null }, data: { revokedAt: new Date() } }).catch(() => undefined);
  }
  clearSessionCookie(response, ADMIN_SESSION_COOKIE);
  response.status(204).end();
});

authRouter.get('/admin/session', requireAdmin, (_request, response) => {
  const admin = response.locals.adminUser;
  response.json({ user: { id: admin.id, email: admin.email, fullName: admin.fullName, role: admin.role, mustChangePassword: admin.mustChangePassword, cmsPermissions: admin.cmsPermissions } });
});

authRouter.post('/admin/change-password', requireAdmin, async (request, response) => {
  if (!hasTrustedOrigin(request)) { response.status(403).json({ error: 'UNTRUSTED_ORIGIN' }); return; }
  const parsed = passwordChangeSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_PASSWORD', message: 'Use a new password with at least 14 characters.' }); return; }
  const database = getPrisma();
  const admin = response.locals.adminUser;
  const tokenHash = response.locals.adminTokenHash as string | undefined;
  if (!database || !tokenHash) { response.status(503).json({ error: 'AUTH_SERVICE_UNAVAILABLE' }); return; }
  try {
    const fullAdmin = await database.adminUser.findUnique({ where: { id: admin.id }, select: { passwordHash: true } });
    if (!fullAdmin || !(await verifyPassword(parsed.data.currentPassword, fullAdmin.passwordHash))) {
      response.status(401).json({ error: 'CURRENT_PASSWORD_INCORRECT' });
      return;
    }
    const passwordHash = await hashPassword(parsed.data.newPassword);
    await database.$transaction([
      database.adminUser.update({ where: { id: admin.id }, data: { passwordHash, mustChangePassword: false } }),
      database.adminSession.updateMany({ where: { adminUserId: admin.id, tokenHash: { not: tokenHash }, revokedAt: null }, data: { revokedAt: new Date() } }),
      database.auditLog.create({ data: { actorId: admin.id, action: 'auth.admin.password_changed', entityType: 'AdminUser', entityId: admin.id, requestId: randomUUID() } }),
    ]);
    response.json({ changed: true });
  } catch {
    response.status(503).json({ error: 'PASSWORD_UPDATE_FAILED' });
  }
});

authRouter.post('/donor/request-link', donorLinkLimiter, donorEmailLimiter, async (request, response) => {
  if (!hasTrustedOrigin(request)) { response.status(403).json({ error: 'UNTRUSTED_ORIGIN' }); return; }
  const parsed = donorEmailSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_EMAIL' }); return; }
  const database = getPrisma();
  const appOrigin = getPublicAppOrigin();
  if (!database || !appOrigin || !isEmailDeliveryConfigured()) {
    response.status(503).json({ error: 'DONOR_SIGN_IN_NOT_CONFIGURED', message: 'Secure donor sign-in is not configured yet.' });
    return;
  }

  const email = normalizeEmail(parsed.data.email);
  try {
    const donor = await database.donor.findUnique({ where: { email }, select: { id: true, email: true } });
    let emailTask: { donorId: string; tokenHash: string; email: string; link: string } | null = null;
    if (donor) {
      const token = createOpaqueToken();
      const expiresAt = new Date(Date.now() + DONOR_LOGIN_TTL_MS);
      const loginUrl = new URL('/donor', appOrigin);
      loginUrl.hash = `token=${token}`;
      const tokenHash = hashOpaqueToken(token);
      await database.$transaction(async (transaction) => {
        await transaction.donorLoginToken.deleteMany({ where: { donorId: donor.id, usedAt: null } });
        await transaction.donorLoginToken.create({ data: { tokenHash, donorId: donor.id, expiresAt } });
      });
      emailTask = { donorId: donor.id, tokenHash, email: donor.email, link: loginUrl.toString() };
    }
    response.status(202).json({ message: 'If an EVFC donor account exists for that address, a secure sign-in link has been sent.' });
    if (emailTask) {
      setImmediate(() => {
        void sendDonorSignInLink(emailTask!.email, emailTask!.link).catch(() => {
          void database.donorLoginToken.deleteMany({ where: { donorId: emailTask!.donorId, tokenHash: emailTask!.tokenHash } }).catch(() => undefined);
        });
      });
    }
  } catch {
    response.status(503).json({ error: 'DONOR_SIGN_IN_UNAVAILABLE' });
  }
});

authRouter.post('/donor/verify-link', donorVerifyLimiter, async (request, response) => {
  if (!hasTrustedOrigin(request)) { response.status(403).json({ error: 'UNTRUSTED_ORIGIN' }); return; }
  const parsed = donorTokenSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_OR_EXPIRED_LINK' }); return; }
  const database = getPrisma();
  if (!database || !isEmailDeliveryConfigured()) {
    response.status(503).json({ error: 'DONOR_SIGN_IN_NOT_CONFIGURED', message: 'Secure donor sign-in is not configured yet.' });
    return;
  }

  const tokenHash = hashOpaqueToken(parsed.data.token);
  const now = new Date();
  const sessionToken = createOpaqueToken();
  const sessionExpiresAt = new Date(Date.now() + DONOR_SESSION_TTL_MS);
  try {
    const donor = await database.$transaction(async (transaction) => {
      const login = await transaction.donorLoginToken.findUnique({ where: { tokenHash }, include: { donor: { select: { id: true, email: true, fullName: true, emailConsent: true } } } });
      if (!login || login.usedAt || login.expiresAt <= now) return null;
      const claimed = await transaction.donorLoginToken.updateMany({ where: { id: login.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now } });
      if (claimed.count !== 1) return null;
      await transaction.donorSession.create({ data: { tokenHash: hashOpaqueToken(sessionToken), donorId: login.donorId, expiresAt: sessionExpiresAt } });
      await transaction.auditLog.create({ data: { action: 'auth.donor.login', entityType: 'Donor', entityId: login.donorId, requestId: randomUUID() } });
      return login.donor;
    });
    if (!donor) { response.status(401).json({ error: 'INVALID_OR_EXPIRED_LINK' }); return; }
    setSessionCookie(response, DONOR_SESSION_COOKIE, sessionToken, sessionExpiresAt);
    response.json({ donor });
  } catch {
    response.status(503).json({ error: 'DONOR_SIGN_IN_UNAVAILABLE' });
  }
});

authRouter.post('/donor/logout', async (request, response) => {
  if (!hasTrustedOrigin(request)) { response.status(403).json({ error: 'UNTRUSTED_ORIGIN' }); return; }
  const token = readCookie(request, DONOR_SESSION_COOKIE);
  const database = getPrisma();
  if (token && database) {
    await database.donorSession.updateMany({ where: { tokenHash: hashOpaqueToken(token), revokedAt: null }, data: { revokedAt: new Date() } }).catch(() => undefined);
  }
  clearSessionCookie(response, DONOR_SESSION_COOKIE);
  response.status(204).end();
});
