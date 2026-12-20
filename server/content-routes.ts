import express, { type NextFunction, type Request, type Response } from 'express';
import { CampaignStatus, CmsArea, ContentStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { getPrisma } from './db.js';
import { requireAdmin, requirePasswordChangeComplete } from './auth-routes.js';
import { hasTrustedOrigin } from './auth-security.js';
import { cmsPermissionAllows, storyIsReviewed, storyRevisionSnapshot, storyRevisionWasPublished, type StoryRevisionSource } from './cms-rules.js';
import { getImpactSettings, getImpactStats } from './impact-stats.js';
import { currencyMeta } from './currency-rules.js';
import { supportedCurrencyCodes } from './env.js';
import { publicReviewSelect } from './review-rules.js';

export const adminContentRouter = express.Router();
export const publicContentRouter = express.Router();

const sectionSchema = z.object({
  heading: z.string().trim().max(180).default(''),
  body: z.string().trim().min(1).max(8000),
}).strict();
const pageContentSchema = z.object({
  introduction: z.string().trim().max(4000).default(''),
  sections: z.array(sectionSchema).max(24).default([]),
}).strict();
const pageCreateSchema = z.object({
  slug: z.string().trim().min(1).max(180).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: z.string().trim().min(3).max(180),
  content: pageContentSchema,
  metaTitle: z.string().trim().max(180).nullable().optional(),
  metaDescription: z.string().trim().max(320).nullable().optional(),
}).strict();
const pageUpdateSchema = pageCreateSchema.omit({ slug: true }).partial().extend({ status: z.nativeEnum(ContentStatus).optional() }).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one content field.');
const storyCreateSchema = z.object({
  slug: z.string().trim().min(1).max(180).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: z.string().trim().min(3).max(180),
  excerpt: z.string().trim().min(1).max(400),
  body: z.string().trim().min(1).max(24_000),
  imageUrl: z.string().trim().url().max(1000).nullable().optional(),
  imageAlt: z.string().trim().max(300).nullable().optional(),
  verifyFacts: z.boolean().optional(),
  verifyConsent: z.boolean().optional(),
}).strict();
const storyUpdateSchema = storyCreateSchema.omit({ slug: true }).partial().extend({
  status: z.nativeEnum(ContentStatus).optional(),
  verifyFacts: z.boolean().optional(),
  verifyConsent: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one story field.');
const storyRevisionSchema = z.object({
  slug: z.string().trim().min(1).max(180).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  title: z.string().trim().min(3).max(180),
  excerpt: z.string().trim().min(1).max(400),
  body: z.string().trim().min(1).max(24_000),
  imageUrl: z.string().url().max(1000).nullable(),
  imageAlt: z.string().max(300).nullable(),
  status: z.nativeEnum(ContentStatus),
  factsVerifiedAt: z.string().datetime({ offset: true }).nullable().optional(),
  consentVerifiedAt: z.string().datetime({ offset: true }).nullable().optional(),
  metaTitle: z.string().max(180).nullable().optional(),
  metaDescription: z.string().max(320).nullable().optional(),
  scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
  wasPublished: z.boolean().optional(),
}).strict();

function requireCmsPermission(area: CmsArea, access: 'edit' | 'publish' = 'edit') {
  return (_request: Request, response: Response, next: NextFunction) => {
    const admin = response.locals.adminUser as { role: string; cmsPermissions?: { area: CmsArea; canEdit: boolean; canPublish: boolean }[] } | undefined;
    if (!admin) { response.status(401).json({ error: 'AUTH_REQUIRED' }); return; }
    if (!cmsPermissionAllows(admin, area, access)) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area, access }); return; }
    next();
  };
}

function requireTrustedMutation(request: Request, response: Response, next: NextFunction) {
  if (!hasTrustedOrigin(request)) { response.status(403).json({ error: 'UNTRUSTED_ORIGIN' }); return; }
  next();
}

function singleRouteParam(value: string | string[]) {
  return Array.isArray(value) ? value[0] ?? '' : value;
}

function validId(id: string) {
  return /^[a-z0-9]{20,32}$/i.test(id);
}

async function createStoryRevision(transaction: Prisma.TransactionClient, story: StoryRevisionSource & { id: string }, actorId: string | null) {
  const latest = await transaction.contentRevision.findFirst({ where: { entityType: 'STORY', entityId: story.id }, orderBy: { version: 'desc' }, select: { version: true } });
  const snapshot = JSON.parse(JSON.stringify(storyRevisionSnapshot(story))) as Prisma.InputJsonValue;
  await transaction.contentRevision.create({ data: { entityType: 'STORY', entityId: story.id, version: (latest?.version ?? 0) + 1, snapshot, createdById: actorId } });
}

adminContentRouter.use(requireAdmin, requirePasswordChangeComplete);

adminContentRouter.get('/pages', requireCmsPermission(CmsArea.PAGES), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CONTENT_SERVICE_UNAVAILABLE' }); return; }
  try {
    const pages = await database.contentPage.findMany({ orderBy: { updatedAt: 'desc' } });
    response.json({ pages });
  } catch {
    response.status(503).json({ error: 'CONTENT_DATA_UNAVAILABLE' });
  }
});

adminContentRouter.post('/pages', requireTrustedMutation, requireCmsPermission(CmsArea.PAGES), async (request, response) => {
  const parsed = pageCreateSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_CONTENT_PAGE' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CONTENT_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    const page = await database.$transaction(async (transaction) => {
      const created = await transaction.contentPage.create({ data: { ...parsed.data, status: ContentStatus.DRAFT } });
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'content.page.created', entityType: 'ContentPage', entityId: created.id, requestId: randomUUID(), details: { slug: created.slug } } });
      return created;
    });
    response.status(201).json({ page });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CONTENT_SLUG_ALREADY_EXISTS' }); return; }
    response.status(503).json({ error: 'CONTENT_CREATE_FAILED' });
  }
});

adminContentRouter.patch('/pages/:id', requireTrustedMutation, requireCmsPermission(CmsArea.PAGES), async (request, response) => {
  const parsed = pageUpdateSchema.safeParse(request.body);
  const pageId = singleRouteParam(request.params.id);
  if (!parsed.success || !validId(pageId)) { response.status(400).json({ error: 'INVALID_CONTENT_UPDATE' }); return; }
  const actor = response.locals.adminUser as { id: string; role: string; cmsPermissions?: { area: CmsArea; canPublish: boolean }[] };
  if (parsed.data.status !== undefined && actor.role !== 'SUPER_ADMIN' && !actor.cmsPermissions?.some((grant) => grant.area === CmsArea.PAGES && grant.canPublish)) {
    response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.PAGES, access: 'publish' }); return;
  }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CONTENT_SERVICE_UNAVAILABLE' }); return; }
  try {
    const page = await database.$transaction(async (transaction) => {
      const existing = await transaction.contentPage.findUnique({ where: { id: pageId } });
      if (!existing) return null;
      const data = parsed.data;
      const changedContent = data.title !== undefined || data.content !== undefined || data.metaTitle !== undefined || data.metaDescription !== undefined;
      const nextStatus = data.status ?? (changedContent && existing.status === ContentStatus.PUBLISHED ? ContentStatus.IN_REVIEW : undefined);
      if (nextStatus === ContentStatus.PUBLISHED) {
        const candidate = data.content ?? existing.content;
        if (!isPublishablePage(candidate)) throw new PublishValidationError('CONTENT_PAGE_REQUIRES_CONTENT');
      }
      const updated = await transaction.contentPage.update({
        where: { id: existing.id },
        data: {
          ...(data.title !== undefined ? { title: data.title } : {}),
          ...(data.content !== undefined ? { content: data.content } : {}),
          ...(data.metaTitle !== undefined ? { metaTitle: data.metaTitle } : {}),
          ...(data.metaDescription !== undefined ? { metaDescription: data.metaDescription } : {}),
          ...(nextStatus !== undefined ? {
            status: nextStatus,
            ...(nextStatus === ContentStatus.PUBLISHED ? { publishedAt: new Date() } : { publishedAt: null }),
          } : {}),
        },
      });
      await transaction.auditLog.create({ data: { actorId: actor.id, action: nextStatus === ContentStatus.PUBLISHED ? 'content.page.published' : 'content.page.updated', entityType: 'ContentPage', entityId: updated.id, requestId: randomUUID(), details: { slug: updated.slug, status: updated.status } } });
      return updated;
    });
    if (!page) { response.status(404).json({ error: 'CONTENT_PAGE_NOT_FOUND' }); return; }
    response.json({ page });
  } catch (error) {
    if (error instanceof PublishValidationError) { response.status(422).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CONTENT_UPDATE_FAILED' });
  }
});

adminContentRouter.get('/stories', requireCmsPermission(CmsArea.POSTS), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CONTENT_SERVICE_UNAVAILABLE' }); return; }
  try {
    const stories = await database.story.findMany({ orderBy: { updatedAt: 'desc' } });
    response.json({ stories });
  } catch {
    response.status(503).json({ error: 'CONTENT_DATA_UNAVAILABLE' });
  }
});

adminContentRouter.post('/stories', requireTrustedMutation, requireCmsPermission(CmsArea.POSTS), async (request, response) => {
  const parsed = storyCreateSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_STORY' }); return; }
  if (parsed.data.imageUrl && !isSafePublicImageUrl(parsed.data.imageUrl)) { response.status(400).json({ error: 'IMAGE_URL_MUST_USE_HTTPS' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CONTENT_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string; role: string };
  if ((parsed.data.verifyFacts !== undefined || parsed.data.verifyConsent !== undefined) && actor.role !== 'SUPER_ADMIN') { response.status(403).json({ error: 'SUPER_ADMIN_VERIFICATION_REQUIRED' }); return; }
  try {
    const story = await database.$transaction(async (transaction) => {
      const created = await transaction.story.create({ data: {
        slug: parsed.data.slug, title: parsed.data.title, excerpt: parsed.data.excerpt, body: parsed.data.body,
        imageUrl: parsed.data.imageUrl ?? null, imageAlt: parsed.data.imageAlt ?? null,
        status: ContentStatus.DRAFT,
        ...(parsed.data.verifyFacts ? { factsVerifiedAt: new Date() } : {}),
        ...(parsed.data.verifyConsent ? { consentVerifiedAt: new Date() } : {}),
      } });
      await createStoryRevision(transaction, created, actor.id);
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'content.story.created', entityType: 'Story', entityId: created.id, requestId: randomUUID(), details: { slug: created.slug, factsVerified: Boolean(created.factsVerifiedAt), consentVerified: Boolean(created.consentVerifiedAt) } } });
      return created;
    });
    response.status(201).json({ story });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CONTENT_SLUG_ALREADY_EXISTS' }); return; }
    response.status(503).json({ error: 'STORY_CREATE_FAILED' });
  }
});

adminContentRouter.patch('/stories/:id', requireTrustedMutation, requireCmsPermission(CmsArea.POSTS), async (request, response) => {
  const parsed = storyUpdateSchema.safeParse(request.body);
  const storyId = singleRouteParam(request.params.id);
  if (!parsed.success || !validId(storyId)) { response.status(400).json({ error: 'INVALID_STORY_UPDATE' }); return; }
  if (parsed.data.imageUrl && !isSafePublicImageUrl(parsed.data.imageUrl)) { response.status(400).json({ error: 'IMAGE_URL_MUST_USE_HTTPS' }); return; }
  const actor = response.locals.adminUser as { id: string; role: string; cmsPermissions?: { area: CmsArea; canEdit: boolean; canPublish: boolean }[] };
  if ((parsed.data.verifyFacts !== undefined || parsed.data.verifyConsent !== undefined) && actor.role !== 'SUPER_ADMIN') { response.status(403).json({ error: 'SUPER_ADMIN_VERIFICATION_REQUIRED' }); return; }
  if (parsed.data.status !== undefined && !cmsPermissionAllows(actor, CmsArea.POSTS, 'publish')) {
    response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.POSTS, access: 'publish' }); return;
  }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CONTENT_SERVICE_UNAVAILABLE' }); return; }
  try {
    const story = await database.$transaction(async (transaction) => {
      const existing = await transaction.story.findUnique({ where: { id: storyId } });
      if (!existing) return null;
      const data = parsed.data;
      const changedStory = data.title !== undefined || data.excerpt !== undefined || data.body !== undefined || data.imageUrl !== undefined || data.imageAlt !== undefined;
      if (changedStory && existing.status === ContentStatus.PUBLISHED && !cmsPermissionAllows(actor, CmsArea.POSTS, 'publish')) throw new CmsPermissionError();
      const factsVerifiedAt = data.verifyFacts === true ? new Date() : data.verifyFacts === false || changedStory ? null : existing.factsVerifiedAt;
      const consentVerifiedAt = data.verifyConsent === true ? new Date() : data.verifyConsent === false || changedStory ? null : existing.consentVerifiedAt;
      const nextStatus = data.status ?? (changedStory && existing.status === ContentStatus.PUBLISHED ? ContentStatus.IN_REVIEW : undefined);
      if (nextStatus === ContentStatus.PUBLISHED && !storyIsReviewed(factsVerifiedAt, consentVerifiedAt)) throw new PublishValidationError('STORY_REQUIRES_FACT_AND_CONSENT_REVIEW');
      const updated = await transaction.story.update({
        where: { id: existing.id },
        data: {
          ...(data.title !== undefined ? { title: data.title } : {}),
          ...(data.excerpt !== undefined ? { excerpt: data.excerpt } : {}),
          ...(data.body !== undefined ? { body: data.body } : {}),
          ...(data.imageUrl !== undefined ? { imageUrl: data.imageUrl } : {}),
          ...(data.imageAlt !== undefined ? { imageAlt: data.imageAlt } : {}),
          ...(parsed.data.verifyFacts !== undefined || changedStory ? { factsVerifiedAt } : {}),
          ...(parsed.data.verifyConsent !== undefined || changedStory ? { consentVerifiedAt } : {}),
          ...(nextStatus !== undefined ? { status: nextStatus, ...(nextStatus === ContentStatus.PUBLISHED ? { publishedAt: new Date() } : { publishedAt: null }) } : {}),
        },
      });
      await createStoryRevision(transaction, updated, actor.id);
      await transaction.auditLog.create({ data: { actorId: actor.id, action: nextStatus === ContentStatus.PUBLISHED ? 'content.story.published' : changedStory ? 'content.story.updated' : 'content.story.reviewed', entityType: 'Story', entityId: updated.id, requestId: randomUUID(), details: { slug: updated.slug, status: updated.status, factsVerified: Boolean(updated.factsVerifiedAt), consentVerified: Boolean(updated.consentVerifiedAt) } } });
      return updated;
    });
    if (!story) { response.status(404).json({ error: 'STORY_NOT_FOUND' }); return; }
    response.json({ story });
  } catch (error) {
    if (error instanceof PublishValidationError) { response.status(422).json({ error: error.message }); return; }
    if (error instanceof CmsPermissionError) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.POSTS, access: 'publish' }); return; }
    response.status(503).json({ error: 'STORY_UPDATE_FAILED' });
  }
});

adminContentRouter.get('/stories/:id/revisions', requireCmsPermission(CmsArea.POSTS), async (request, response) => {
  const storyId = singleRouteParam(request.params.id);
  if (!validId(storyId)) { response.status(400).json({ error: 'INVALID_STORY' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CONTENT_SERVICE_UNAVAILABLE' }); return; }
  try {
    const revisions = await database.contentRevision.findMany({ where: { entityType: 'STORY', entityId: storyId }, orderBy: { version: 'desc' }, take: 50, include: { createdBy: { select: { fullName: true, email: true } } } });
    response.json({ revisions });
  } catch { response.status(503).json({ error: 'STORY_REVISION_DATA_UNAVAILABLE' }); }
});

adminContentRouter.post('/stories/:id/restore/:revisionId', requireTrustedMutation, requireCmsPermission(CmsArea.POSTS, 'publish'), async (request, response) => {
  const storyId = singleRouteParam(request.params.id);
  const revisionId = singleRouteParam(request.params.revisionId);
  if (!validId(storyId) || !validId(revisionId)) { response.status(400).json({ error: 'INVALID_STORY_REVISION' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CONTENT_SERVICE_UNAVAILABLE' }); return; }
  const actor = response.locals.adminUser as { id: string };
  try {
    const story = await database.$transaction(async (transaction) => {
      const [existing, revision] = await Promise.all([
        transaction.story.findUnique({ where: { id: storyId } }),
        transaction.contentRevision.findFirst({ where: { id: revisionId, entityType: 'STORY', entityId: storyId } }),
      ]);
      if (!existing || !revision || typeof revision.snapshot !== 'object' || revision.snapshot === null || Array.isArray(revision.snapshot)) return null;
      const snapshot = revision.snapshot as Record<string, unknown>;
      const parsed = storyRevisionSchema.safeParse(snapshot);
      if (!parsed.success) throw new PublishValidationError('STORY_REVISION_INVALID');
      if (parsed.data.imageUrl && !isSafePublicImageUrl(parsed.data.imageUrl)) throw new PublishValidationError('IMAGE_URL_MUST_USE_HTTPS');
      const restorePublished = storyRevisionWasPublished(snapshot);
      const factsVerifiedAt = parsed.data.factsVerifiedAt ? new Date(parsed.data.factsVerifiedAt) : null;
      const consentVerifiedAt = parsed.data.consentVerifiedAt ? new Date(parsed.data.consentVerifiedAt) : null;
      if (restorePublished && !storyIsReviewed(factsVerifiedAt, consentVerifiedAt)) throw new PublishValidationError('STORY_REQUIRES_FACT_AND_CONSENT_REVIEW');
      const restored = await transaction.story.update({ where: { id: storyId }, data: {
        slug: parsed.data.slug, title: parsed.data.title, excerpt: parsed.data.excerpt, body: parsed.data.body,
        imageUrl: parsed.data.imageUrl, imageAlt: parsed.data.imageAlt,
        factsVerifiedAt, consentVerifiedAt,
        metaTitle: parsed.data.metaTitle ?? null, metaDescription: parsed.data.metaDescription ?? null,
        status: restorePublished ? ContentStatus.PUBLISHED : ContentStatus.DRAFT,
        scheduledAt: null, publishedAt: restorePublished ? new Date() : null,
      } });
      await createStoryRevision(transaction, restored, actor.id);
      await transaction.auditLog.create({ data: { actorId: actor.id, action: 'content.story.restored', entityType: 'Story', entityId: restored.id, requestId: randomUUID(), details: { revisionId, version: revision.version, slug: restored.slug, status: restored.status } } });
      return restored;
    });
    if (!story) { response.status(404).json({ error: 'STORY_REVISION_NOT_FOUND' }); return; }
    response.json({ story });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CONTENT_SLUG_ALREADY_EXISTS' }); return; }
    if (error instanceof PublishValidationError) { response.status(422).json({ error: error.message }); return; }
    response.status(503).json({ error: 'STORY_REVISION_RESTORE_FAILED' });
  }
});

publicContentRouter.get('/settings', async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.json({ settings: {} }); return; }
  try {
    const records = await database.siteSetting.findMany({ where: { key: { in: ['site.announcement', 'site.contactEmail'] } }, select: { key: true, value: true } });
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ settings: Object.fromEntries(records.flatMap((record) => typeof record.value === 'string' ? [[record.key, record.value]] : [])) });
  } catch {
    response.status(503).json({ error: 'PUBLIC_SETTINGS_UNAVAILABLE' });
  }
});

publicContentRouter.get('/pages/:slug', async (request, response) => {
  const slug = singleRouteParam(request.params.slug);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) { response.status(404).end(); return; }
  const database = getPrisma();
  if (!database) { response.status(404).end(); return; }
  try {
    const page = await database.contentPage.findFirst({
      where: { status: ContentStatus.PUBLISHED, publishedAt: { not: null }, OR: [{ publishedSlug: slug }, { publishedSlug: null, slug }] },
      select: { slug: true, title: true, content: true, metaTitle: true, metaDescription: true, publishedAt: true, publishedSlug: true, publishedSnapshot: true },
    });
    if (!page) { response.status(404).end(); return; }
    const snapshot = page.publishedSnapshot && typeof page.publishedSnapshot === 'object' && !Array.isArray(page.publishedSnapshot) ? page.publishedSnapshot as Record<string, unknown> : null;
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ page: {
      slug: typeof snapshot?.slug === 'string' ? snapshot.slug : page.publishedSlug || page.slug,
      title: typeof snapshot?.title === 'string' ? snapshot.title : page.title,
      content: snapshot?.content ?? page.content,
      metaTitle: typeof snapshot?.metaTitle === 'string' ? snapshot.metaTitle : page.metaTitle,
      metaDescription: typeof snapshot?.metaDescription === 'string' ? snapshot.metaDescription : page.metaDescription,
      publishedAt: page.publishedAt,
    } });
  } catch {
    response.status(503).json({ error: 'PUBLIC_CONTENT_UNAVAILABLE' });
  }
});

publicContentRouter.get('/campaigns', async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.json({ campaigns: [] }); return; }
  try {
    const campaigns = await database.campaign.findMany({
      where: { status: CampaignStatus.ACTIVE, publishedAt: { not: null } },
      orderBy: { publishedAt: 'desc' },
      select: { slug: true, title: true, summary: true, description: true, targetAmountMinor: true, targetCurrency: true, startsAt: true, endsAt: true, publishedAt: true },
    });
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ campaigns: campaigns.map((campaign) => ({ ...campaign, targetAmountMinor: campaign.targetAmountMinor?.toString() ?? null })) });
  } catch {
    response.status(503).json({ error: 'PUBLIC_CONTENT_UNAVAILABLE' });
  }
});

publicContentRouter.get('/impact-stats', async (_request, response) => {
  try {
    const [stats, settings] = await Promise.all([getImpactStats(), getImpactSettings()]);
    response.setHeader('Cache-Control', 'public, max-age=30, stale-while-revalidate=120');
    response.json({ stats, settings, currencyMeta: supportedCurrencyCodes.map((code) => currencyMeta[code]) });
  } catch {
    response.status(503).json({ error: 'IMPACT_STATS_UNAVAILABLE' });
  }
});

publicContentRouter.get('/stories', async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.json({ stories: [] }); return; }
  try {
    const stories = await database.story.findMany({
      where: { status: ContentStatus.PUBLISHED, publishedAt: { not: null }, factsVerifiedAt: { not: null }, consentVerifiedAt: { not: null } },
      orderBy: { publishedAt: 'desc' },
      take: 50,
      select: { slug: true, title: true, excerpt: true, body: true, imageUrl: true, imageAlt: true, publishedAt: true },
    });
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ stories });
  } catch {
    response.status(503).json({ error: 'PUBLIC_CONTENT_UNAVAILABLE' });
  }
});

publicContentRouter.get('/reviews', async (_request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'REVIEWS_UNAVAILABLE' }); return; }
  try {
    const reviews = await database.review.findMany({
      where: { status: 'APPROVED' },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
      take: 60,
      select: publicReviewSelect,
    });
    response.json({ reviews });
  } catch {
    response.status(503).json({ error: 'REVIEWS_UNAVAILABLE' });
  }
});

function isPublishablePage(value: unknown) {
  const parsed = pageContentSchema.safeParse(value);
  return parsed.success && (parsed.data.introduction.trim().length > 0 || parsed.data.sections.some((section) => section.body.trim().length > 0));
}

function isSafePublicImageUrl(value: string) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function isUniqueConstraintError(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

class PublishValidationError extends Error {}
class CmsPermissionError extends Error {}
