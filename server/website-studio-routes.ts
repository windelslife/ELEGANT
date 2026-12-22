import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { basename, extname, join, resolve } from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { CmsArea, ContentStatus, Prisma, type AdminRole } from '@prisma/client';
import { z } from 'zod';
import { getPrisma } from './db.js';
import { requireAdmin, requirePasswordChangeComplete } from './auth-routes.js';
import { hasTrustedOrigin } from './auth-security.js';
import { cmsPermissionAllows } from './cms-rules.js';
import { isSafePartnerLogoUrl, isSafePartnerWebsiteUrl, partnerContentSchema, partnerPublicContent, publicPartnerRecords, publicPartnerReferencesMedia, samePublishedPartner, samePublishedShowcase, showcaseContentSchema, showcasePublicContent, type PartnerContent } from './partner-rules.js';
import { isSafeLinkedInUrl, isSafeSocialLink, isSafeTeamPortraitUrl, leadershipShowcaseContentSchema, leadershipShowcasePublicContent, publicTeamMembers, publicTeamMemberReferencesMedia, samePublishedLeadershipShowcase, samePublishedTeamMember, teamMemberContentSchema, teamMemberPublicContent, type LeadershipShowcaseContent, type LeadershipShowcaseFields, type TeamMemberContent } from './team-rules.js';
import { impactMetricInputSchema, impactReportInputSchema, isSafeReportFileUrl, publicImpactMetrics, publicImpactReports, todayIsoDate } from './impact-rules.js';
import { DEFAULT_EVENT_TIMEZONE, eventHasEnded, eventInputSchema, eventWallTimeToDate, eventTimesConflict, isSafeEventImageUrl, isSafeEventUrl, isValidTimeZone, publicEvents } from './event-rules.js';
import { galleryImageInputSchema, isSafeGalleryImageUrl, publicGalleryImages } from './gallery-rules.js';
import { publicProjects } from './project-rules.js';
import { announcementBarSchema, resolveAnnouncementBar } from './announcement-rules.js';

export const adminStudioRouter = express.Router();
export const publicStudioRouter = express.Router();

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const reservedSlugs = new Set(['api', 'admin', 'donor', 'donation']);
const slugSchema = z.string().trim().min(1).max(180).regex(slugPattern).refine((slug) => !reservedSlugs.has(slug), 'This address is reserved.');
const safeUrlSchema = z.string().trim().url().max(1000).nullable().optional();
const sectionSchema = z.object({
  type: z.enum(['text', 'image', 'video', 'cta', 'columns']).default('text'),
  heading: z.string().trim().max(180).default(''),
  body: z.string().trim().max(8000).default(''),
  imageUrl: safeUrlSchema,
  imageAlt: z.string().trim().max(300).nullable().optional(),
  videoUrl: safeUrlSchema,
  linkLabel: z.string().trim().max(100).nullable().optional(),
  href: z.string().trim().max(1000).nullable().optional(),
  items: z.array(z.object({ heading: z.string().trim().min(1).max(120), body: z.string().trim().min(1).max(1200) }).strict()).max(4).optional(),
}).strict().superRefine((section, context) => {
  if (section.type === 'image' && !section.imageUrl) context.addIssue({ code: 'custom', message: 'Image sections need an image.', path: ['imageUrl'] });
  if (section.type === 'video' && !section.videoUrl) context.addIssue({ code: 'custom', message: 'Video sections need an approved video link.', path: ['videoUrl'] });
  if (section.type === 'cta' && (!section.href || !section.linkLabel)) context.addIssue({ code: 'custom', message: 'Call-to-action sections need a label and destination.', path: ['href'] });
  if (section.type === 'columns' && (!section.items || section.items.length < 2)) context.addIssue({ code: 'custom', message: 'Column layouts need at least two items.', path: ['items'] });
});
const pageContentSchema = z.object({
  introduction: z.string().trim().max(4000).default(''),
  sections: z.array(sectionSchema).max(24).default([]),
}).strict();
const pageFieldsSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(3).max(180),
  content: pageContentSchema,
  metaTitle: z.string().trim().max(180).nullable().optional(),
  metaDescription: z.string().trim().max(320).nullable().optional(),
}).strict();
const pageUpdateSchema = pageFieldsSchema.partial().extend({
  status: z.nativeEnum(ContentStatus).optional(),
  scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
}).strict().refine((body) => Object.keys(body).length > 0, 'Provide at least one change.');
const postFieldsSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(3).max(180),
  excerpt: z.string().trim().min(1).max(400),
  body: z.string().trim().min(1).max(30_000),
  imageUrl: safeUrlSchema,
  imageAlt: z.string().trim().max(300).nullable().optional(),
  videoUrl: safeUrlSchema,
  sortOrder: z.number().int().min(0).max(10000).optional(),
  showOnHomepage: z.boolean().optional(),
  categoryId: z.string().trim().min(20).max(32).nullable().optional(),
  metaTitle: z.string().trim().max(180).nullable().optional(),
  metaDescription: z.string().trim().max(320).nullable().optional(),
}).strict();
const postUpdateSchema = postFieldsSchema.partial().extend({
  status: z.nativeEnum(ContentStatus).optional(),
  scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
}).strict().refine((body) => Object.keys(body).length > 0, 'Provide at least one change.');
const categorySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(120).regex(slugPattern),
}).strict();
const categoryUpdateSchema = categorySchema.partial().strict().refine((body) => Object.keys(body).length > 0, 'Provide a category name or address.');
const settingsSchema = z.object({
  announcement: z.string().trim().max(180),
  contactEmail: z.string().trim().max(254).refine((value) => value === '' || z.string().email().max(254).safeParse(value).success, 'Enter a valid email address or leave it blank.'),
  newsletterKicker: z.string().trim().max(80).optional(),
  newsletterTitle: z.string().trim().max(120).optional(),
  newsletterDescription: z.string().trim().max(400).optional(),
  newsletterConsent: z.string().trim().max(400).optional(),
}).strict();
const brandSchema = z.object({
  palette: z.enum(['forest', 'ocean', 'copper', 'sand']),
  tagline: z.string().trim().max(180),
}).strict();
const navigationGroupSchema = z.object({
  title: z.string().trim().min(2).max(60),
  links: z.array(z.object({ label: z.string().trim().min(1).max(80), href: z.string().trim().min(1).max(240) }).strict()).min(1).max(10),
}).strict();
const navigationSchema = z.object({
  main: z.array(navigationGroupSchema).max(8),
  footer: z.array(navigationGroupSchema).max(8),
}).strict();
const partnerCreateSchema = z.object({
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).nullable().optional(),
  websiteUrl: z.string().trim().url().max(1000).nullable().optional(),
  logoUrl: z.string().trim().max(1000).nullable().optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
  isEnabled: z.boolean().optional(),
  showOnHomepage: z.boolean().optional(),
}).strict();
const partnerUpdateSchema = partnerCreateSchema.partial().extend({ status: z.nativeEnum(ContentStatus).refine((status) => status !== ContentStatus.SCHEDULED, 'Partners do not support scheduled publication.').optional() }).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one partner change.');
const partnerOrderSchema = z.object({ ids: z.array(z.string().trim().min(20).max(32)).max(500) }).strict().superRefine((value, context) => {
  if (new Set(value.ids).size !== value.ids.length) context.addIssue({ code: 'custom', message: 'Partner order cannot contain duplicate identifiers.', path: ['ids'] });
});
const showcaseUpdateSchema = showcaseContentSchema.partial().extend({ status: z.nativeEnum(ContentStatus).refine((status) => status !== ContentStatus.SCHEDULED, 'Showcase settings do not support scheduled publication.').optional() }).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one showcase change.');
const leadershipCategoryCreateSchema = z.object({
  slug: z.string().trim().min(2).max(80).regex(slugPattern),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
}).strict();
const leadershipCategoryUpdateSchema = leadershipCategoryCreateSchema.partial().strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one category change.');
const teamMemberCreateSchema = teamMemberContentSchema.omit({ categoryName: true, categoryOrder: true, sortOrder: true, isEnabled: true, featuredOnHomepage: true }).extend({
  sortOrder: z.number().int().min(0).max(10000).optional(),
  isEnabled: z.boolean().optional(),
  featuredOnHomepage: z.boolean().optional(),
});
const teamMemberUpdateSchema = teamMemberCreateSchema.partial().extend({ status: z.nativeEnum(ContentStatus).refine((status) => status !== ContentStatus.SCHEDULED, 'Team profiles do not support scheduled publication.').optional() }).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one profile change.');
const teamMemberOrderSchema = z.object({ ids: z.array(z.string().trim().min(20).max(32)).max(500) }).strict().superRefine((value, context) => {
  if (new Set(value.ids).size !== value.ids.length) context.addIssue({ code: 'custom', message: 'Team order cannot contain duplicate identifiers.', path: ['ids'] });
});
const leadershipShowcaseUpdateSchema = leadershipShowcaseContentSchema.partial().extend({ status: z.nativeEnum(ContentStatus).refine((status) => status !== ContentStatus.SCHEDULED, 'Leadership showcase settings do not support scheduled publication.').optional() }).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one leadership showcase change.');
const permissionSchema = z.object({
  grants: z.array(z.object({ area: z.nativeEnum(CmsArea), canEdit: z.boolean(), canPublish: z.boolean() }).strict()).max(9),
}).strict().superRefine((value, context) => {
  const seen = new Set<CmsArea>();
  value.grants.forEach((grant, index) => {
    if (seen.has(grant.area)) context.addIssue({ code: 'custom', message: 'Each website area may appear only once.', path: ['grants', index, 'area'] });
    seen.add(grant.area);
    if (grant.canPublish && !grant.canEdit) context.addIssue({ code: 'custom', message: 'Publishing access also requires edit access.', path: ['grants', index, 'canEdit'] });
  });
});

const cmsMediaDirectory = resolve(process.env.CMS_MEDIA_DIR || join(process.cwd(), 'data', 'cms-media'));
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const imageMimeToExtension = new Map([['image/jpeg', '.jpg'], ['image/png', '.png'], ['image/webp', '.webp']]);
const defaultShowcaseContent: z.infer<typeof showcaseContentSchema> = {
  eyebrow: 'PARTNERS IN PURPOSE',
  headline: 'Together, We Create a Greater Impact.',
  description: 'EVFC works alongside organizations, institutions, businesses, and individuals who share our commitment to transforming lives, empowering communities, and building a brighter future.',
  direction: 'LEFT',
  speedSeconds: 32,
  layout: 'CAROUSEL',
};
const defaultLeadershipShowcaseContent: LeadershipShowcaseContent = {
  eyebrow: 'MEET THE PEOPLE BEHIND THE VISION',
  headline: 'Leadership Driven by Purpose. People United by Impact.',
  description: 'Behind every meaningful change is a team of passionate individuals committed to making a difference. Meet the leadership and dedicated people driving the mission of Elegant Vision Foundation & Charity.',
  direction: 'LEFT',
  speedSeconds: 32,
};
const defaultLeadershipCategories = [
  { id: 'category-founders-executive', slug: 'founders-executive', name: 'Founder & Executive Leadership', description: 'Founders and appointed executive leaders.', sortOrder: 0 },
  { id: 'category-board-trustees', slug: 'board-trustees', name: 'Board of Trustees / Directors', description: 'Governance and board appointments.', sortOrder: 10 },
  { id: 'category-advisory-board', slug: 'advisory-board', name: 'Advisory Board', description: 'Approved advisors and subject-matter leaders.', sortOrder: 20 },
  { id: 'category-executive-management', slug: 'executive-management', name: 'Executive Management', description: 'Appointed executive and senior management.', sortOrder: 30 },
  { id: 'category-department-heads', slug: 'department-heads', name: 'Department Heads', description: 'Leaders of approved departments.', sortOrder: 40 },
  { id: 'category-regional-leadership', slug: 'regional-leadership', name: 'Regional Leadership', description: 'Appointed regional leaders.', sortOrder: 50 },
  { id: 'category-programme-leadership', slug: 'programme-leadership', name: 'Programme Leadership', description: 'Appointed programme leaders.', sortOrder: 60 },
  { id: 'category-volunteers', slug: 'volunteers', name: 'Volunteers', description: 'Verified volunteer roles and profiles.', sortOrder: 70 },
  { id: 'category-team-members', slug: 'team-members', name: 'Our Dedicated Team', description: 'Staff and other team members.', sortOrder: 80 },
  { id: 'category-other', slug: 'other', name: 'Other Approved Team Members', description: 'Other formally appointed or approved team profiles.', sortOrder: 90 },
];

type CmsGrant = { area: CmsArea; canEdit: boolean; canPublish: boolean };
type CurrentAdmin = { id: string; role: AdminRole | string; cmsPermissions?: CmsGrant[] };
type CmsAccess = 'edit' | 'publish';

function currentAdmin(response: Response) {
  return response.locals.adminUser as CurrentAdmin | undefined;
}

function canAccessCms(admin: CurrentAdmin | undefined, area: CmsArea, access: CmsAccess) {
  return cmsPermissionAllows(admin, area, access);
}

function requireCmsAccess(area: CmsArea, access: CmsAccess = 'edit') {
  return (_request: Request, response: Response, next: NextFunction) => {
    const admin = currentAdmin(response);
    if (!admin) { response.status(401).json({ error: 'AUTH_REQUIRED' }); return; }
    if (!canAccessCms(admin, area, access)) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area, access }); return; }
    next();
  };
}

function requireAnyCmsAccess(areas: CmsArea[], access: CmsAccess = 'edit') {
  return (_request: Request, response: Response, next: NextFunction) => {
    const admin = currentAdmin(response);
    if (!admin) { response.status(401).json({ error: 'AUTH_REQUIRED' }); return; }
    if (!areas.some((area) => canAccessCms(admin, area, access))) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', areas, access }); return; }
    next();
  };
}

function requireSuperAdmin(_request: Request, response: Response, next: NextFunction) {
  const admin = currentAdmin(response);
  if (!admin) { response.status(401).json({ error: 'AUTH_REQUIRED' }); return; }
  if (admin.role !== 'SUPER_ADMIN') { response.status(403).json({ error: 'SUPER_ADMIN_REQUIRED' }); return; }
  next();
}

function requireTrustedMutation(request: Request, response: Response, next: NextFunction) {
  if (!hasTrustedOrigin(request)) { response.status(403).json({ error: 'UNTRUSTED_ORIGIN' }); return; }
  next();
}

function routeId(value: string | string[]) { return Array.isArray(value) ? value[0] ?? '' : value; }
function validId(value: string) { return /^[a-z0-9]{20,32}$/i.test(value); }
function isUniqueConstraintError(error: unknown) { return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'; }
function toInputJson(value: unknown) { return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue; }

function pageSnapshot(page: { slug: string; title: string; content: Prisma.JsonValue; metaTitle: string | null; metaDescription: string | null; status: ContentStatus; scheduledAt: Date | null; publishedSlug?: string | null; publishedSnapshot?: Prisma.JsonValue | null }) {
  const publishedPage = { ...page, publishedSlug: page.publishedSlug ?? null, publishedSnapshot: page.publishedSnapshot ?? null };
  return { slug: page.slug, title: page.title, content: page.content, metaTitle: page.metaTitle, metaDescription: page.metaDescription, status: page.status, scheduledAt: page.scheduledAt?.toISOString() ?? null, wasPublished: page.status === ContentStatus.PUBLISHED && samePublishedPage(publishedPage) };
}

function postSnapshot(post: { slug: string; title: string; excerpt: string; body: string; imageUrl: string | null; imageAlt: string | null; videoUrl: string | null; sortOrder: number; showOnHomepage: boolean; categoryId: string | null; categoryName?: string | null; metaTitle: string | null; metaDescription: string | null; status: ContentStatus; scheduledAt: Date | null; publishedSlug?: string | null; publishedSnapshot?: Prisma.JsonValue | null }) {
  const publishedPost = { ...post, publishedSlug: post.publishedSlug ?? null, publishedSnapshot: post.publishedSnapshot ?? null };
  return { slug: post.slug, title: post.title, excerpt: post.excerpt, body: post.body, imageUrl: post.imageUrl, imageAlt: post.imageAlt, videoUrl: post.videoUrl, sortOrder: post.sortOrder, showOnHomepage: post.showOnHomepage, categoryId: post.categoryId, categoryName: post.categoryName ?? null, metaTitle: post.metaTitle, metaDescription: post.metaDescription, status: post.status, scheduledAt: post.scheduledAt?.toISOString() ?? null, wasPublished: post.status === ContentStatus.PUBLISHED && samePublishedPost(publishedPost) };
}

async function saveRevision(transaction: Prisma.TransactionClient, entityType: string, entityId: string, snapshot: unknown, actorId: string | null) {
  const latest = await transaction.contentRevision.findFirst({ where: { entityType, entityId }, orderBy: { version: 'desc' }, select: { version: true } });
  await transaction.contentRevision.create({ data: { entityType, entityId, version: (latest?.version ?? 0) + 1, snapshot: toInputJson(snapshot), createdById: actorId } });
}

async function recordAudit(transaction: Prisma.TransactionClient, actorId: string | null, action: string, entityType: string, entityId: string | null, details?: unknown) {
  await transaction.auditLog.create({ data: { actorId, action, entityType, entityId, requestId: randomUUID(), ...(details === undefined ? {} : { details: toInputJson(details) }) } });
}

function samePublishedPage(page: { slug: string; title: string; content: Prisma.JsonValue; metaTitle: string | null; metaDescription: string | null; publishedSlug: string | null; publishedSnapshot: Prisma.JsonValue | null }) {
  if (!page.publishedSlug || !page.publishedSnapshot || typeof page.publishedSnapshot !== 'object' || Array.isArray(page.publishedSnapshot)) return false;
  const live = page.publishedSnapshot as Record<string, unknown>;
  const working = { slug: page.slug, title: page.title, content: page.content, metaTitle: page.metaTitle, metaDescription: page.metaDescription };
  return JSON.stringify({ slug: live.slug, title: live.title, content: live.content, metaTitle: live.metaTitle ?? null, metaDescription: live.metaDescription ?? null }) === JSON.stringify(working);
}

function samePublishedPost(post: { slug: string; title: string; excerpt: string; body: string; imageUrl: string | null; imageAlt: string | null; videoUrl: string | null; sortOrder: number; showOnHomepage: boolean; categoryId: string | null; metaTitle: string | null; metaDescription: string | null; publishedSlug: string | null; publishedSnapshot: Prisma.JsonValue | null }) {
  if (!post.publishedSlug || !post.publishedSnapshot || typeof post.publishedSnapshot !== 'object' || Array.isArray(post.publishedSnapshot)) return false;
  const live = post.publishedSnapshot as Record<string, unknown>;
  const working = { slug: post.slug, title: post.title, excerpt: post.excerpt, body: post.body, imageUrl: post.imageUrl, imageAlt: post.imageAlt, videoUrl: post.videoUrl, sortOrder: post.sortOrder, showOnHomepage: post.showOnHomepage, categoryId: post.categoryId, metaTitle: post.metaTitle, metaDescription: post.metaDescription };
  return JSON.stringify({ slug: live.slug, title: live.title, excerpt: live.excerpt, body: live.body, imageUrl: live.imageUrl ?? null, imageAlt: live.imageAlt ?? null, videoUrl: live.videoUrl ?? null, sortOrder: live.sortOrder ?? 0, showOnHomepage: live.showOnHomepage ?? false, categoryId: live.categoryId ?? null, metaTitle: live.metaTitle ?? null, metaDescription: live.metaDescription ?? null }) === JSON.stringify(working);
}

type PartnerRecord = PartnerContent & { id: string; status: ContentStatus; publishedSnapshot: Prisma.JsonValue | null; publishedAt: Date | null };

function partnerRevisionSnapshot(partner: PartnerRecord) {
  return { ...partnerPublicContent(partner), status: partner.status, wasPublished: partner.status === ContentStatus.PUBLISHED && samePublishedPartner(partner) };
}

function showcaseRevisionSnapshot(showcase: { eyebrow: string; headline: string; description: string; direction: string; speedSeconds: number; layout: string; status: ContentStatus; publishedSnapshot: Prisma.JsonValue | null }) {
  return { ...showcasePublicContent(showcase), status: showcase.status, wasPublished: showcase.status === ContentStatus.PUBLISHED && samePublishedShowcase(showcase) };
}

type TeamMemberRecord = Omit<TeamMemberContent, 'socialLinks'> & { socialLinks: Prisma.JsonValue; id: string; status: ContentStatus; publishedSnapshot: Prisma.JsonValue | null; publishedAt: Date | null };

type LeadershipShowcaseRecord = LeadershipShowcaseFields & { status: ContentStatus; publishedSnapshot: Prisma.JsonValue | null; publishedAt: Date | null };

function teamMemberContentFromRecord(member: TeamMemberRecord): TeamMemberContent {
  const parsed = teamMemberContentSchema.safeParse({
    slug: member.slug, fullName: member.fullName, title: member.title, category: member.category,
    categoryName: member.categoryName, categoryOrder: member.categoryOrder, department: member.department,
    summary: member.summary, biography: member.biography, portraitUrl: member.portraitUrl, qualifications: member.qualifications,
    experience: member.experience, responsibilities: member.responsibilities, expertise: member.expertise,
    achievements: member.achievements, linkedinUrl: member.linkedinUrl, publicEmail: member.publicEmail,
    socialLinks: member.socialLinks ?? [], sortOrder: member.sortOrder, isEnabled: member.isEnabled,
    featuredOnHomepage: member.featuredOnHomepage,
  });
  if (!parsed.success) throw new CmsValidationError('CMS_TEAM_MEMBER_INVALID');
  return parsed.data;
}

function teamMemberRevisionSnapshot(member: TeamMemberRecord) {
  const content = teamMemberContentFromRecord(member);
  return { ...teamMemberPublicContent(content), status: member.status, wasPublished: member.status === ContentStatus.PUBLISHED && samePublishedTeamMember(member) };
}

function leadershipShowcaseRevisionSnapshot(showcase: LeadershipShowcaseRecord) {
  return { ...leadershipShowcasePublicContent(showcase), status: showcase.status, wasPublished: showcase.status === ContentStatus.PUBLISHED && samePublishedLeadershipShowcase(showcase) };
}

function teamMemberReferencesMedia(member: { portraitUrl: string | null; publishedSnapshot: Prisma.JsonValue | null }, url: string) {
  if (member.portraitUrl === url) return true;
  return Boolean(member.publishedSnapshot && typeof member.publishedSnapshot === 'object' && !Array.isArray(member.publishedSnapshot)
    && (member.publishedSnapshot as Record<string, unknown>).portraitUrl === url);
}

function validateTeamMemberLinks(member: TeamMemberContent) {
  if (member.portraitUrl && !isSafeTeamPortraitUrl(member.portraitUrl)) return 'CMS_TEAM_PORTRAIT_URL_NOT_ALLOWED';
  if (member.linkedinUrl && !isSafeLinkedInUrl(member.linkedinUrl)) return 'CMS_TEAM_LINKEDIN_URL_NOT_ALLOWED';
  if (member.socialLinks.some((link) => !isSafeSocialLink(link.url))) return 'CMS_TEAM_SOCIAL_URL_NOT_ALLOWED';
  return null;
}

function toPublicTeamProfile(member: ReturnType<typeof publicTeamMembers>[number]) {
  return {
    slug: member.slug,
    fullName: member.fullName,
    title: member.title,
    category: member.category,
    categoryName: member.categoryName,
    categoryOrder: member.categoryOrder,
    department: member.department,
    summary: member.summary,
    biography: member.biography,
    portraitUrl: member.portraitUrl,
    qualifications: member.qualifications,
    experience: member.experience,
    responsibilities: member.responsibilities,
    expertise: member.expertise,
    achievements: member.achievements,
    linkedinUrl: member.linkedinUrl,
    publicEmail: member.publicEmail,
    socialLinks: member.socialLinks,
    featuredOnHomepage: member.featuredOnHomepage,
  };
}

function getMediaIds(value: unknown): string[] {
  const serialized = JSON.stringify(value);
  return [...new Set(Array.from(serialized.matchAll(/\/api\/content\/media\/([a-z0-9]{20,32})/gi), (match) => match[1]))];
}

function partnerReferencesMedia(partner: { logoUrl: string | null; publishedSnapshot: Prisma.JsonValue | null }, url: string) {
  if (partner.logoUrl === url) return true;
  return Boolean(partner.publishedSnapshot && typeof partner.publishedSnapshot === 'object' && !Array.isArray(partner.publishedSnapshot)
    && (partner.publishedSnapshot as Record<string, unknown>).logoUrl === url);
}

function isSafeAssetUrl(value: string | null | undefined) {
  if (!value) return true;
  if (/^\/api\/content\/media\/[a-z0-9]{20,32}$/i.test(value)) return true;
  if (/^\/(?:media|images)\/[a-z0-9][a-z0-9._-]{0,120}\.(?:jpg|jpeg|png|webp|svg|mp4|webm)$/i.test(value)) return true;
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; } catch { return false; }
}

function isSafeLink(value: string | null | undefined) {
  if (!value) return false;
  if (value.startsWith('/') && !value.startsWith('//') && !/[\u0000-\u0020\\]/.test(value)) return true;
  try { const url = new URL(value); return url.protocol === 'https:'; } catch { return false; }
}

function isSupportedVideo(value: string | null | undefined) {
  if (!value) return false;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const id = host === 'youtube-nocookie.com' ? url.pathname.match(/^\/embed\/([\w-]{11})$/)?.[1] : url.searchParams.get('v') || url.pathname.match(/^\/(?:embed|shorts)\/([\w-]{11})$/)?.[1];
      return Boolean(id && /^[\w-]{11}$/.test(id));
    }
    if (host === 'youtu.be') return /^\/[\w-]{11}\/?$/.test(url.pathname);
    if (host === 'vimeo.com') return /^\/(?:video\/)?\d{6,12}\/?$/.test(url.pathname);
    if (host === 'player.vimeo.com') return /^\/video\/\d{6,12}\/?$/.test(url.pathname);
    return false;
  } catch { return false; }
}

function validatePageContent(content: z.infer<typeof pageContentSchema>) {
  for (const section of content.sections) {
    if (!isSafeAssetUrl(section.imageUrl) || !isSafeAssetUrl(section.videoUrl)) return 'CMS_ASSET_URL_NOT_ALLOWED';
    if (section.type === 'video' && !isSupportedVideo(section.videoUrl)) return 'CMS_VIDEO_PROVIDER_NOT_ALLOWED';
    if (section.type === 'cta' && !isSafeLink(section.href)) return 'CMS_LINK_NOT_ALLOWED';
  }
  return null;
}

async function verifyMediaReferences(transaction: Prisma.TransactionClient, value: unknown) {
  const ids = getMediaIds(value);
  if (!ids.length) return ids;
  const found = await transaction.mediaAsset.findMany({ where: { id: { in: ids } }, select: { id: true } });
  if (found.length !== ids.length) throw new CmsValidationError('CMS_MEDIA_NOT_FOUND');
  return ids;
}

async function publishMediaReferences(transaction: Prisma.TransactionClient, value: unknown) {
  const ids = await verifyMediaReferences(transaction, value);
  if (ids.length) await transaction.mediaAsset.updateMany({ where: { id: { in: ids } }, data: { isPublic: true } });
}

function mapPost<T extends Parameters<typeof samePublishedPost>[0] & { status: ContentStatus }>(post: T) {
  return { ...post, hasUnpublishedChanges: post.status === ContentStatus.PUBLISHED && !samePublishedPost(post) };
}

adminStudioRouter.use(requireAdmin, requirePasswordChangeComplete);

adminStudioRouter.get('/permissions', requireSuperAdmin, async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const users = await database.adminUser.findMany({
      orderBy: [{ disabledAt: 'asc' }, { fullName: 'asc' }],
      select: { id: true, email: true, fullName: true, role: true, disabledAt: true, cmsPermissions: { select: { area: true, canEdit: true, canPublish: true } } },
    });
    response.json({ users });
  } catch { response.status(503).json({ error: 'CMS_PERMISSION_DATA_UNAVAILABLE' }); }
});

adminStudioRouter.patch('/permissions/:userId', requireTrustedMutation, requireSuperAdmin, async (request, response) => {
  const userId = routeId(request.params.userId);
  const parsed = permissionSchema.safeParse(request.body);
  if (!validId(userId) || !parsed.success) { response.status(400).json({ error: 'INVALID_CMS_PERMISSIONS' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    await database.$transaction(async (transaction) => {
      const target = await transaction.adminUser.findUnique({ where: { id: userId }, select: { id: true } });
      if (!target) throw new CmsValidationError('CMS_USER_NOT_FOUND');
      await transaction.cmsPermissionGrant.deleteMany({ where: { adminUserId: userId } });
      const grants = parsed.data.grants.filter((grant) => grant.canEdit || grant.canPublish);
      if (grants.length) await transaction.cmsPermissionGrant.createMany({ data: grants.map((grant) => ({ adminUserId: userId, ...grant })) });
      await recordAudit(transaction, actor.id, 'website.permissions.updated', 'AdminUser', userId, { areas: grants.map((grant) => ({ area: grant.area, canEdit: grant.canEdit, canPublish: grant.canPublish })) });
    });
    response.json({ saved: true });
  } catch (error) {
    if (error instanceof CmsValidationError) { response.status(404).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CMS_PERMISSION_UPDATE_FAILED' });
  }
});

adminStudioRouter.get('/partners', requireCmsAccess(CmsArea.PARTNERS), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const partners = await database.cmsPartner.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
    response.json({ partners: partners.map((partner) => ({ ...partner, hasUnpublishedChanges: partner.status === ContentStatus.PUBLISHED && !samePublishedPartner(partner) })) });
  } catch { response.status(503).json({ error: 'CMS_PARTNER_DATA_UNAVAILABLE' }); }
});

adminStudioRouter.get('/partners/showcase', requireCmsAccess(CmsArea.PARTNERS), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const showcase = await database.cmsPartnerShowcase.findUnique({ where: { id: 'homepage' } });
    response.json({ showcase: showcase
      ? { ...showcase, hasUnpublishedChanges: showcase.status === ContentStatus.PUBLISHED && !samePublishedShowcase(showcase) }
      : { id: 'homepage', ...defaultShowcaseContent, status: ContentStatus.DRAFT, publishedSnapshot: null, publishedAt: null, hasUnpublishedChanges: false } });
  } catch { response.status(503).json({ error: 'CMS_PARTNER_SHOWCASE_UNAVAILABLE' }); }
});

adminStudioRouter.patch('/partners/showcase', requireTrustedMutation, requireCmsAccess(CmsArea.PARTNERS), async (request, response) => {
  const parsed = showcaseUpdateSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_PARTNER_SHOWCASE' }); return; }
  const actor = currentAdmin(response)!;
  if (parsed.data.status !== undefined && !canAccessCms(actor, CmsArea.PARTNERS, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.PARTNERS, access: 'publish' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const showcase = await database.$transaction(async (transaction) => {
      const existing = await transaction.cmsPartnerShowcase.findUnique({ where: { id: 'homepage' } });
      const fields = {
        eyebrow: parsed.data.eyebrow ?? existing?.eyebrow ?? defaultShowcaseContent.eyebrow,
        headline: parsed.data.headline ?? existing?.headline ?? defaultShowcaseContent.headline,
        description: parsed.data.description ?? existing?.description ?? defaultShowcaseContent.description,
        direction: parsed.data.direction ?? existing?.direction ?? defaultShowcaseContent.direction,
        speedSeconds: parsed.data.speedSeconds ?? existing?.speedSeconds ?? defaultShowcaseContent.speedSeconds,
        layout: parsed.data.layout ?? existing?.layout ?? defaultShowcaseContent.layout,
      };
      const status = parsed.data.status ?? existing?.status ?? ContentStatus.DRAFT;
      const publishedAt = status === ContentStatus.PUBLISHED && parsed.data.status === ContentStatus.PUBLISHED ? new Date() : existing?.publishedAt ?? null;
      const publishedSnapshot = status === ContentStatus.PUBLISHED && parsed.data.status === ContentStatus.PUBLISHED
        ? toInputJson(showcasePublicContent(fields))
        : existing?.publishedSnapshot ?? undefined;
      const updated = existing
        ? await transaction.cmsPartnerShowcase.update({ where: { id: 'homepage' }, data: { ...fields, status, publishedAt, ...(publishedSnapshot !== undefined ? { publishedSnapshot } : {}) } })
        : await transaction.cmsPartnerShowcase.create({ data: { id: 'homepage', ...fields, status, publishedAt, ...(publishedSnapshot !== undefined ? { publishedSnapshot } : {}) } });
      await saveRevision(transaction, 'PARTNER_SHOWCASE', 'homepage', showcaseRevisionSnapshot(updated), actor.id);
      await recordAudit(transaction, actor.id, status === ContentStatus.PUBLISHED && parsed.data.status === ContentStatus.PUBLISHED ? 'website.partner_showcase.published' : parsed.data.status === ContentStatus.DRAFT ? 'website.partner_showcase.unpublished' : 'website.partner_showcase.updated', 'CmsPartnerShowcase', 'homepage', { status: updated.status, layout: updated.layout, direction: updated.direction });
      return updated;
    });
    response.json({ showcase: { ...showcase, hasUnpublishedChanges: showcase.status === ContentStatus.PUBLISHED && !samePublishedShowcase(showcase) } });
  } catch { response.status(503).json({ error: 'CMS_PARTNER_SHOWCASE_UPDATE_FAILED' }); }
});

adminStudioRouter.post('/partners', requireTrustedMutation, requireCmsAccess(CmsArea.PARTNERS), async (request, response) => {
  const parsed = partnerCreateSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_CMS_PARTNER' }); return; }
  if (parsed.data.logoUrl && !isSafePartnerLogoUrl(parsed.data.logoUrl)) { response.status(400).json({ error: 'CMS_PARTNER_LOGO_URL_NOT_ALLOWED' }); return; }
  if (parsed.data.websiteUrl && !isSafePartnerWebsiteUrl(parsed.data.websiteUrl)) { response.status(400).json({ error: 'CMS_PARTNER_WEBSITE_MUST_USE_HTTPS' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const partner = await database.$transaction(async (transaction) => {
      const created = await transaction.cmsPartner.create({ data: {
        name: parsed.data.name, description: parsed.data.description ?? null, websiteUrl: parsed.data.websiteUrl ?? null, logoUrl: parsed.data.logoUrl ?? null,
        sortOrder: parsed.data.sortOrder ?? 0, isEnabled: parsed.data.isEnabled ?? true, showOnHomepage: parsed.data.showOnHomepage ?? true,
        status: ContentStatus.DRAFT,
      } });
      await saveRevision(transaction, 'PARTNER', created.id, partnerRevisionSnapshot(created), actor.id);
      await recordAudit(transaction, actor.id, 'website.partner.created', 'CmsPartner', created.id, { name: created.name });
      return created;
    });
    response.status(201).json({ partner: { ...partner, hasUnpublishedChanges: false } });
  } catch { response.status(503).json({ error: 'CMS_PARTNER_CREATE_FAILED' }); }
});

adminStudioRouter.patch('/partners/order', requireTrustedMutation, requireCmsAccess(CmsArea.PARTNERS), async (request, response) => {
  const parsed = partnerOrderSchema.safeParse(request.body);
  if (!parsed.success || parsed.data.ids.some((id) => !validId(id))) { response.status(400).json({ error: 'INVALID_CMS_PARTNER_ORDER' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    await database.$transaction(async (transaction) => {
      const existing = await transaction.cmsPartner.findMany({ select: { id: true } });
      const desiredIds = new Set(parsed.data.ids);
      if (existing.length !== desiredIds.size || existing.some((partner) => !desiredIds.has(partner.id))) throw new CmsValidationError('CMS_PARTNER_ORDER_STALE');
      for (const [sortOrder, id] of parsed.data.ids.entries()) {
        const updated = await transaction.cmsPartner.update({ where: { id }, data: { sortOrder } });
        await saveRevision(transaction, 'PARTNER', updated.id, partnerRevisionSnapshot(updated), actor.id);
      }
      await recordAudit(transaction, actor.id, 'website.partner.order_updated', 'CmsPartner', null, { count: parsed.data.ids.length });
    });
    response.json({ saved: true });
  } catch (error) {
    if (error instanceof CmsValidationError) { response.status(409).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CMS_PARTNER_ORDER_UPDATE_FAILED' });
  }
});

adminStudioRouter.post('/partners/publish-pending', requireTrustedMutation, requireCmsAccess(CmsArea.PARTNERS, 'publish'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const publishedCount = await database.$transaction(async (transaction) => {
      const partners = await transaction.cmsPartner.findMany({ where: { status: ContentStatus.PUBLISHED }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
      const pending = partners.filter((partner) => !samePublishedPartner(partner));
      for (const partner of pending) {
        if (partner.isEnabled && partner.showOnHomepage && !partner.logoUrl) throw new CmsValidationError('CMS_PARTNER_LOGO_REQUIRED');
        await publishMediaReferences(transaction, partner.logoUrl);
        const updated = await transaction.cmsPartner.update({ where: { id: partner.id }, data: { publishedAt: new Date(), publishedSnapshot: toInputJson(partnerPublicContent(partner)) } });
        await saveRevision(transaction, 'PARTNER', updated.id, partnerRevisionSnapshot(updated), actor.id);
      }
      await recordAudit(transaction, actor.id, 'website.partner.updates_published', 'CmsPartner', null, { count: pending.length });
      return pending.length;
    });
    response.json({ publishedCount });
  } catch (error) {
    if (error instanceof CmsValidationError) { response.status(422).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CMS_PARTNER_PUBLISH_FAILED' });
  }
});

adminStudioRouter.patch('/partners/:id', requireTrustedMutation, requireCmsAccess(CmsArea.PARTNERS), async (request, response) => {
  const id = routeId(request.params.id);
  const parsed = partnerUpdateSchema.safeParse(request.body);
  if (!validId(id) || !parsed.success) { response.status(400).json({ error: 'INVALID_CMS_PARTNER_UPDATE' }); return; }
  if (parsed.data.logoUrl && !isSafePartnerLogoUrl(parsed.data.logoUrl)) { response.status(400).json({ error: 'CMS_PARTNER_LOGO_URL_NOT_ALLOWED' }); return; }
  if (parsed.data.websiteUrl && !isSafePartnerWebsiteUrl(parsed.data.websiteUrl)) { response.status(400).json({ error: 'CMS_PARTNER_WEBSITE_MUST_USE_HTTPS' }); return; }
  const actor = currentAdmin(response)!;
  if (parsed.data.status !== undefined && !canAccessCms(actor, CmsArea.PARTNERS, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.PARTNERS, access: 'publish' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const partner = await database.$transaction(async (transaction) => {
      const existing = await transaction.cmsPartner.findUnique({ where: { id } });
      if (!existing) return null;
      const fields = {
        name: parsed.data.name ?? existing.name,
        description: parsed.data.description === undefined ? existing.description : parsed.data.description,
        websiteUrl: parsed.data.websiteUrl === undefined ? existing.websiteUrl : parsed.data.websiteUrl,
        logoUrl: parsed.data.logoUrl === undefined ? existing.logoUrl : parsed.data.logoUrl,
        sortOrder: parsed.data.sortOrder ?? existing.sortOrder,
        isEnabled: parsed.data.isEnabled ?? existing.isEnabled,
        showOnHomepage: parsed.data.showOnHomepage ?? existing.showOnHomepage,
      };
      const status = parsed.data.status ?? existing.status;
      if (status === ContentStatus.PUBLISHED && fields.isEnabled && fields.showOnHomepage && !fields.logoUrl) throw new CmsValidationError('CMS_PARTNER_LOGO_REQUIRED');
      if (parsed.data.status === ContentStatus.PUBLISHED) await publishMediaReferences(transaction, fields.logoUrl);
      const updated = await transaction.cmsPartner.update({ where: { id }, data: {
        ...fields, status,
        ...(parsed.data.status === ContentStatus.PUBLISHED ? { publishedAt: new Date(), publishedSnapshot: toInputJson(partnerPublicContent(fields)) } : {}),
        ...(parsed.data.status === ContentStatus.DRAFT || parsed.data.status === ContentStatus.ARCHIVED ? { publishedAt: null } : {}),
      } });
      await saveRevision(transaction, 'PARTNER', updated.id, partnerRevisionSnapshot(updated), actor.id);
      await recordAudit(transaction, actor.id, parsed.data.status === ContentStatus.PUBLISHED ? 'website.partner.published' : parsed.data.status === ContentStatus.DRAFT ? 'website.partner.unpublished' : 'website.partner.updated', 'CmsPartner', updated.id, { name: updated.name, status: updated.status });
      return updated;
    });
    if (!partner) { response.status(404).json({ error: 'CMS_PARTNER_NOT_FOUND' }); return; }
    response.json({ partner: { ...partner, hasUnpublishedChanges: partner.status === ContentStatus.PUBLISHED && !samePublishedPartner(partner) } });
  } catch (error) {
    if (error instanceof CmsValidationError) { response.status(422).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CMS_PARTNER_UPDATE_FAILED' });
  }
});

adminStudioRouter.delete('/partners/:id', requireTrustedMutation, requireCmsAccess(CmsArea.PARTNERS), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(400).json({ error: 'INVALID_CMS_PARTNER' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const partner = await database.cmsPartner.findUnique({ where: { id }, select: { name: true, status: true } });
    if (!partner) { response.status(404).json({ error: 'CMS_PARTNER_NOT_FOUND' }); return; }
    if ((partner.status === ContentStatus.PUBLISHED || partner.status === ContentStatus.SCHEDULED) && !canAccessCms(actor, CmsArea.PARTNERS, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.PARTNERS, access: 'publish' }); return; }
    await database.$transaction(async (transaction) => {
      await transaction.cmsPartner.delete({ where: { id } });
      await recordAudit(transaction, actor.id, 'website.partner.deleted', 'CmsPartner', id, { name: partner.name, priorStatus: partner.status });
    });
    response.status(204).end();
  } catch { response.status(503).json({ error: 'CMS_PARTNER_DELETE_FAILED' }); }
});

const impactMetricCreateSchema = impactMetricInputSchema;
const impactMetricUpdateSchema = impactMetricInputSchema.partial().extend({ status: z.nativeEnum(ContentStatus).optional() }).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one metric change.');
const impactReportCreateSchema = impactReportInputSchema;
const impactReportUpdateSchema = impactReportInputSchema.partial().extend({ status: z.nativeEnum(ContentStatus).optional() }).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one report change.');
const impactDateOrNull = (value: string | null | undefined) => (value ? new Date(value) : null);
const impactIso = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);

function impactUniqueViolation(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

adminStudioRouter.get('/impact', requireCmsAccess(CmsArea.IMPACT), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const [metrics, reports] = await Promise.all([
      database.impactMetric.findMany({ orderBy: [{ status: 'asc' }, { label: 'asc' }] }),
      database.financialReport.findMany({ orderBy: [{ reportingYear: 'desc' }, { title: 'asc' }] }),
    ]);
    response.json({ metrics, reports });
  } catch { response.status(503).json({ error: 'IMPACT_DATA_UNAVAILABLE' }); }
});

adminStudioRouter.post('/impact/metrics', requireTrustedMutation, requireCmsAccess(CmsArea.IMPACT), async (request, response) => {
  const parsed = impactMetricCreateSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_IMPACT_METRIC' }); return; }
  const actor = currentAdmin(response)!;
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const metric = await database.$transaction(async (transaction) => {
      const created = await transaction.impactMetric.create({
        data: {
          key: parsed.data.key,
          label: parsed.data.label,
          value: parsed.data.value,
          unit: parsed.data.unit ?? null,
          periodStart: impactDateOrNull(parsed.data.periodStart),
          periodEnd: impactDateOrNull(parsed.data.periodEnd),
          sourceReference: parsed.data.sourceReference,
          verifiedAt: impactDateOrNull(parsed.data.verifiedAt),
          status: ContentStatus.DRAFT,
        },
      });
      await saveRevision(transaction, 'IMPACT_METRIC', created.id, { key: created.key, label: created.label, value: String(created.value), unit: created.unit, periodStart: impactIso(created.periodStart), periodEnd: impactIso(created.periodEnd), sourceReference: created.sourceReference, verifiedAt: impactIso(created.verifiedAt), status: created.status }, actor.id);
      await recordAudit(transaction, actor.id, 'website.impact_metric.created', 'ImpactMetric', created.id, { key: created.key });
      return created;
    });
    response.status(201).json({ metric });
  } catch (error) {
    if (impactUniqueViolation(error)) { response.status(409).json({ error: 'IMPACT_METRIC_KEY_EXISTS' }); return; }
    response.status(503).json({ error: 'IMPACT_METRIC_CREATE_FAILED' });
  }
});

adminStudioRouter.patch('/impact/metrics/:id', requireTrustedMutation, requireCmsAccess(CmsArea.IMPACT), async (request, response) => {
  const id = routeId(request.params.id);
  const parsed = impactMetricUpdateSchema.safeParse(request.body);
  if (!validId(id) || !parsed.success) { response.status(400).json({ error: 'INVALID_IMPACT_METRIC_UPDATE' }); return; }
  const actor = currentAdmin(response)!;
  if (parsed.data.status !== undefined && !canAccessCms(actor, CmsArea.IMPACT, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.IMPACT, access: 'publish' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const metric = await database.$transaction(async (transaction) => {
      const existing = await transaction.impactMetric.findUnique({ where: { id } });
      if (!existing) return null;
      const nextKey = parsed.data.key ?? existing.key;
      const nextLabel = parsed.data.label ?? existing.label;
      const nextValue = parsed.data.value ?? Number(String(existing.value));
      const nextUnit = parsed.data.unit === undefined ? existing.unit : parsed.data.unit;
      const nextPeriodStart = parsed.data.periodStart === undefined ? existing.periodStart : impactDateOrNull(parsed.data.periodStart);
      const nextPeriodEnd = parsed.data.periodEnd === undefined ? existing.periodEnd : impactDateOrNull(parsed.data.periodEnd);
      const nextSource = parsed.data.sourceReference ?? existing.sourceReference;
      const nextVerifiedAt = parsed.data.verifiedAt === undefined ? existing.verifiedAt : impactDateOrNull(parsed.data.verifiedAt);
      const status = parsed.data.status ?? existing.status;
      const figureChanged = nextKey !== existing.key
        || nextLabel !== existing.label
        || Number(String(existing.value)) !== nextValue
        || (nextUnit ?? null) !== (existing.unit ?? null)
        || (nextPeriodStart?.toISOString() ?? null) !== (existing.periodStart?.toISOString() ?? null)
        || (nextPeriodEnd?.toISOString() ?? null) !== (existing.periodEnd?.toISOString() ?? null)
        || nextSource !== existing.sourceReference;
      if (status === ContentStatus.PUBLISHED && !nextVerifiedAt) throw new CmsValidationError('IMPACT_METRIC_VERIFICATION_REQUIRED');
      if (status === ContentStatus.PUBLISHED && figureChanged && (!nextVerifiedAt || impactIso(nextVerifiedAt)! < todayIsoDate())) throw new CmsValidationError('IMPACT_REVERIFICATION_REQUIRED');
      const updated = await transaction.impactMetric.update({
        where: { id },
        data: { key: nextKey, label: nextLabel, value: nextValue, unit: nextUnit, periodStart: nextPeriodStart, periodEnd: nextPeriodEnd, sourceReference: nextSource, verifiedAt: nextVerifiedAt, status },
      });
      await saveRevision(transaction, 'IMPACT_METRIC', id, { key: updated.key, label: updated.label, value: String(updated.value), unit: updated.unit, periodStart: impactIso(updated.periodStart), periodEnd: impactIso(updated.periodEnd), sourceReference: updated.sourceReference, verifiedAt: impactIso(updated.verifiedAt), status: updated.status }, actor.id);
      await recordAudit(transaction, actor.id, parsed.data.status === ContentStatus.PUBLISHED ? 'website.impact_metric.published' : parsed.data.status === ContentStatus.DRAFT ? 'website.impact_metric.unpublished' : 'website.impact_metric.updated', 'ImpactMetric', id, { key: updated.key, status: updated.status });
      return updated;
    });
    if (!metric) { response.status(404).json({ error: 'IMPACT_METRIC_NOT_FOUND' }); return; }
    response.json({ metric });
  } catch (error) {
    if (error instanceof CmsValidationError) { response.status(400).json({ error: error.message }); return; }
    if (impactUniqueViolation(error)) { response.status(409).json({ error: 'IMPACT_METRIC_KEY_EXISTS' }); return; }
    response.status(503).json({ error: 'IMPACT_METRIC_UPDATE_FAILED' });
  }
});

adminStudioRouter.delete('/impact/metrics/:id', requireTrustedMutation, requireCmsAccess(CmsArea.IMPACT), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(400).json({ error: 'INVALID_IMPACT_METRIC' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const metric = await database.impactMetric.findUnique({ where: { id }, select: { key: true, status: true } });
    if (!metric) { response.status(404).json({ error: 'IMPACT_METRIC_NOT_FOUND' }); return; }
    if (metric.status === ContentStatus.PUBLISHED && !canAccessCms(actor, CmsArea.IMPACT, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.IMPACT, access: 'publish' }); return; }
    await database.$transaction(async (transaction) => {
      await transaction.impactMetric.delete({ where: { id } });
      await recordAudit(transaction, actor.id, 'website.impact_metric.deleted', 'ImpactMetric', id, { key: metric.key, priorStatus: metric.status });
    });
    response.status(204).end();
  } catch { response.status(503).json({ error: 'IMPACT_METRIC_DELETE_FAILED' }); }
});

adminStudioRouter.post('/impact/reports', requireTrustedMutation, requireCmsAccess(CmsArea.IMPACT), async (request, response) => {
  const parsed = impactReportCreateSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_IMPACT_REPORT' }); return; }
  if (!isSafeReportFileUrl(parsed.data.fileUrl)) { response.status(400).json({ error: 'IMPACT_REPORT_FILE_URL_NOT_ALLOWED' }); return; }
  const actor = currentAdmin(response)!;
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const report = await database.$transaction(async (transaction) => {
      const created = await transaction.financialReport.create({
        data: {
          title: parsed.data.title,
          reportingYear: parsed.data.reportingYear,
          fileUrl: parsed.data.fileUrl,
          reviewedAt: impactDateOrNull(parsed.data.reviewedAt),
          status: ContentStatus.DRAFT,
        },
      });
      await saveRevision(transaction, 'IMPACT_REPORT', created.id, { title: created.title, reportingYear: created.reportingYear, fileUrl: created.fileUrl, reviewedAt: impactIso(created.reviewedAt), status: created.status }, actor.id);
      await recordAudit(transaction, actor.id, 'website.impact_report.created', 'FinancialReport', created.id, { title: created.title, reportingYear: created.reportingYear });
      return created;
    });
    response.status(201).json({ report });
  } catch (error) {
    if (impactUniqueViolation(error)) { response.status(409).json({ error: 'IMPACT_REPORT_EXISTS_FOR_YEAR' }); return; }
    response.status(503).json({ error: 'IMPACT_REPORT_CREATE_FAILED' });
  }
});

adminStudioRouter.patch('/impact/reports/:id', requireTrustedMutation, requireCmsAccess(CmsArea.IMPACT), async (request, response) => {
  const id = routeId(request.params.id);
  const parsed = impactReportUpdateSchema.safeParse(request.body);
  if (!validId(id) || !parsed.success) { response.status(400).json({ error: 'INVALID_IMPACT_REPORT_UPDATE' }); return; }
  if (parsed.data.fileUrl !== undefined && !isSafeReportFileUrl(parsed.data.fileUrl)) { response.status(400).json({ error: 'IMPACT_REPORT_FILE_URL_NOT_ALLOWED' }); return; }
  const actor = currentAdmin(response)!;
  if (parsed.data.status !== undefined && !canAccessCms(actor, CmsArea.IMPACT, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.IMPACT, access: 'publish' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const report = await database.$transaction(async (transaction) => {
      const existing = await transaction.financialReport.findUnique({ where: { id } });
      if (!existing) return null;
      const nextTitle = parsed.data.title ?? existing.title;
      const nextYear = parsed.data.reportingYear ?? existing.reportingYear;
      const nextFileUrl = parsed.data.fileUrl ?? existing.fileUrl;
      const nextReviewedAt = parsed.data.reviewedAt === undefined ? existing.reviewedAt : impactDateOrNull(parsed.data.reviewedAt);
      const status = parsed.data.status ?? existing.status;
      const figureChanged = nextTitle !== existing.title || nextYear !== existing.reportingYear || nextFileUrl !== existing.fileUrl;
      if (status === ContentStatus.PUBLISHED && !nextReviewedAt) throw new CmsValidationError('IMPACT_REPORT_REVIEW_REQUIRED');
      if (status === ContentStatus.PUBLISHED && figureChanged && (!nextReviewedAt || impactIso(nextReviewedAt)! < todayIsoDate())) throw new CmsValidationError('IMPACT_REVERIFICATION_REQUIRED');
      const publishedAt = status === ContentStatus.PUBLISHED ? existing.publishedAt ?? new Date() : null;
      const updated = await transaction.financialReport.update({
        where: { id },
        data: { title: nextTitle, reportingYear: nextYear, fileUrl: nextFileUrl, reviewedAt: nextReviewedAt, status, publishedAt },
      });
      await saveRevision(transaction, 'IMPACT_REPORT', id, { title: updated.title, reportingYear: updated.reportingYear, fileUrl: updated.fileUrl, reviewedAt: impactIso(updated.reviewedAt), status: updated.status }, actor.id);
      await recordAudit(transaction, actor.id, parsed.data.status === ContentStatus.PUBLISHED ? 'website.impact_report.published' : parsed.data.status === ContentStatus.DRAFT ? 'website.impact_report.unpublished' : 'website.impact_report.updated', 'FinancialReport', id, { title: updated.title, status: updated.status });
      return updated;
    });
    if (!report) { response.status(404).json({ error: 'IMPACT_REPORT_NOT_FOUND' }); return; }
    response.json({ report });
  } catch (error) {
    if (error instanceof CmsValidationError) { response.status(400).json({ error: error.message }); return; }
    if (impactUniqueViolation(error)) { response.status(409).json({ error: 'IMPACT_REPORT_EXISTS_FOR_YEAR' }); return; }
    response.status(503).json({ error: 'IMPACT_REPORT_UPDATE_FAILED' });
  }
});

adminStudioRouter.delete('/impact/reports/:id', requireTrustedMutation, requireCmsAccess(CmsArea.IMPACT), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(400).json({ error: 'INVALID_IMPACT_REPORT' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const report = await database.financialReport.findUnique({ where: { id }, select: { title: true, status: true } });
    if (!report) { response.status(404).json({ error: 'IMPACT_REPORT_NOT_FOUND' }); return; }
    if (report.status === ContentStatus.PUBLISHED && !canAccessCms(actor, CmsArea.IMPACT, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.IMPACT, access: 'publish' }); return; }
    await database.$transaction(async (transaction) => {
      await transaction.financialReport.delete({ where: { id } });
      await recordAudit(transaction, actor.id, 'website.impact_report.deleted', 'FinancialReport', id, { title: report.title, priorStatus: report.status });
    });
    response.status(204).end();
  } catch { response.status(503).json({ error: 'IMPACT_REPORT_DELETE_FAILED' }); }
});

const eventCreateSchema = eventInputSchema.extend({
  status: z.union([z.literal(ContentStatus.DRAFT), z.literal(ContentStatus.PUBLISHED)]).optional(),
});
const eventUpdateSchema = eventInputSchema.partial().extend({
  status: z.nativeEnum(ContentStatus).optional(),
  scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one event change.');
const eventDateOrNull = (value: string | null | undefined) => (value ? new Date(value) : null);
/** Admin-entered wall-clock times are stored as absolute instants in the event's official timezone. */
const eventInstant = (value: string, timeZone: string) => eventWallTimeToDate(value, timeZone);

adminStudioRouter.get('/events', requireCmsAccess(CmsArea.EVENTS), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const events = await database.event.findMany({ orderBy: { startsAt: 'desc' } });
    response.json({ events });
  } catch { response.status(503).json({ error: 'EVENTS_DATA_UNAVAILABLE' }); }
});

adminStudioRouter.post('/events', requireTrustedMutation, requireCmsAccess(CmsArea.EVENTS), async (request, response) => {
  const parsed = eventCreateSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_EVENT' }); return; }
  if (parsed.data.timezone && !isValidTimeZone(parsed.data.timezone)) { response.status(400).json({ error: 'EVENT_TIMEZONE_INVALID' }); return; }
  const timeZone = parsed.data.timezone ?? DEFAULT_EVENT_TIMEZONE;
  const startsAt = eventInstant(parsed.data.startsAt, timeZone);
  const endsAt = parsed.data.endsAt ? eventInstant(parsed.data.endsAt, timeZone) : null;
  if (Number.isNaN(startsAt.getTime()) || (endsAt && Number.isNaN(endsAt.getTime()))) { response.status(400).json({ error: 'INVALID_EVENT' }); return; }
  if (eventTimesConflict(startsAt, endsAt)) { response.status(400).json({ error: 'EVENT_TIMES_CONFLICT' }); return; }
  if (parsed.data.registrationUrl && !isSafeEventUrl(parsed.data.registrationUrl)) { response.status(400).json({ error: 'EVENT_REGISTRATION_URL_NOT_ALLOWED' }); return; }
  if (parsed.data.meetingUrl && !isSafeEventUrl(parsed.data.meetingUrl)) { response.status(400).json({ error: 'EVENT_MEETING_URL_NOT_ALLOWED' }); return; }
  if (!isSafeEventImageUrl(parsed.data.imageUrl)) { response.status(400).json({ error: 'EVENT_IMAGE_URL_NOT_ALLOWED' }); return; }
  const publishRequested = parsed.data.status === ContentStatus.PUBLISHED;
  if (publishRequested && !parsed.data.location?.trim()) { response.status(400).json({ error: 'EVENT_LOCATION_REQUIRED' }); return; }
  if (publishRequested && eventHasEnded(startsAt, endsAt)) { response.status(400).json({ error: 'EVENT_ALREADY_ENDED' }); return; }
  const actor = currentAdmin(response)!;
  if (publishRequested && !canAccessCms(actor, CmsArea.EVENTS, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.EVENTS, access: 'publish' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const event = await database.$transaction(async (transaction) => {
      const created = await transaction.event.create({
        data: {
          slug: parsed.data.slug,
          title: parsed.data.title,
          summary: parsed.data.summary ?? null,
          description: parsed.data.description ?? null,
          location: parsed.data.location ?? null,
          address: parsed.data.address ?? null,
          startsAt,
          endsAt,
          timezone: timeZone,
          meetingUrl: parsed.data.meetingUrl ?? null,
          registrationUrl: parsed.data.registrationUrl ?? null,
          imageUrl: parsed.data.imageUrl ?? null,
          featuredOnHomepage: parsed.data.featuredOnHomepage ?? false,
          status: publishRequested ? ContentStatus.PUBLISHED : ContentStatus.DRAFT,
          publishedAt: publishRequested ? new Date() : null,
        },
      });
      await saveRevision(transaction, 'EVENT', created.id, { slug: created.slug, title: created.title, startsAt: created.startsAt.toISOString(), timezone: created.timezone, featuredOnHomepage: created.featuredOnHomepage, status: created.status }, actor.id);
      await recordAudit(transaction, actor.id, publishRequested ? 'website.event.published' : 'website.event.created', 'Event', created.id, { slug: created.slug, status: created.status });
      return created;
    });
    response.status(201).json({ event });
  } catch (error) {
    if (impactUniqueViolation(error)) { response.status(409).json({ error: 'EVENT_SLUG_EXISTS' }); return; }
    response.status(503).json({ error: 'EVENT_CREATE_FAILED' });
  }
});

adminStudioRouter.patch('/events/:id', requireTrustedMutation, requireCmsAccess(CmsArea.EVENTS), async (request, response) => {
  const id = routeId(request.params.id);
  const parsed = eventUpdateSchema.safeParse(request.body);
  if (!validId(id) || !parsed.success) { response.status(400).json({ error: 'INVALID_EVENT_UPDATE' }); return; }
  if (parsed.data.timezone !== undefined && !isValidTimeZone(parsed.data.timezone)) { response.status(400).json({ error: 'EVENT_TIMEZONE_INVALID' }); return; }
  if (parsed.data.registrationUrl !== undefined && parsed.data.registrationUrl !== null && !isSafeEventUrl(parsed.data.registrationUrl)) { response.status(400).json({ error: 'EVENT_REGISTRATION_URL_NOT_ALLOWED' }); return; }
  if (parsed.data.meetingUrl !== undefined && parsed.data.meetingUrl !== null && !isSafeEventUrl(parsed.data.meetingUrl)) { response.status(400).json({ error: 'EVENT_MEETING_URL_NOT_ALLOWED' }); return; }
  if (parsed.data.imageUrl !== undefined && !isSafeEventImageUrl(parsed.data.imageUrl)) { response.status(400).json({ error: 'EVENT_IMAGE_URL_NOT_ALLOWED' }); return; }
  const actor = currentAdmin(response)!;
  if (parsed.data.status !== undefined && !canAccessCms(actor, CmsArea.EVENTS, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.EVENTS, access: 'publish' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const event = await database.$transaction(async (transaction) => {
      const existing = await transaction.event.findUnique({ where: { id } });
      if (!existing) return null;
      const nextSlug = parsed.data.slug ?? existing.slug;
      const nextTitle = parsed.data.title ?? existing.title;
      const nextSummary = parsed.data.summary === undefined ? existing.summary : parsed.data.summary;
      const nextDescription = parsed.data.description === undefined ? existing.description : parsed.data.description;
      const nextLocation = parsed.data.location === undefined ? existing.location : parsed.data.location;
      const nextAddress = parsed.data.address === undefined ? existing.address : parsed.data.address;
      const nextTimeZone = parsed.data.timezone ?? existing.timezone ?? DEFAULT_EVENT_TIMEZONE;
      const nextStartsAt = parsed.data.startsAt ? eventInstant(parsed.data.startsAt, nextTimeZone) : existing.startsAt;
      const nextEndsAt = parsed.data.endsAt === undefined ? existing.endsAt : (parsed.data.endsAt ? eventInstant(parsed.data.endsAt, nextTimeZone) : null);
      const nextMeetingUrl = parsed.data.meetingUrl === undefined ? existing.meetingUrl : parsed.data.meetingUrl;
      const nextRegistrationUrl = parsed.data.registrationUrl === undefined ? existing.registrationUrl : parsed.data.registrationUrl;
      const nextImageUrl = parsed.data.imageUrl === undefined ? existing.imageUrl : parsed.data.imageUrl;
      const nextFeaturedOnHomepage = parsed.data.featuredOnHomepage === undefined ? existing.featuredOnHomepage : parsed.data.featuredOnHomepage;
      const status = parsed.data.status ?? existing.status;
      if (eventTimesConflict(nextStartsAt, nextEndsAt)) throw new CmsValidationError('EVENT_TIMES_CONFLICT');
      if (status === ContentStatus.PUBLISHED && !nextLocation?.trim()) throw new CmsValidationError('EVENT_LOCATION_REQUIRED');
      // A finished event must not be (re)published as upcoming; editing an
      // already-published event's details stays possible and it moves to
      // the website's Past events list once its end time has passed.
      if (status === ContentStatus.PUBLISHED && existing.status !== ContentStatus.PUBLISHED && eventHasEnded(nextStartsAt, nextEndsAt)) {
        throw new CmsValidationError('EVENT_ALREADY_ENDED');
      }
      const nextScheduledAt = parsed.data.scheduledAt === undefined ? existing.scheduledAt : eventDateOrNull(parsed.data.scheduledAt);
      if (status === ContentStatus.SCHEDULED) {
        if (existing.status === ContentStatus.PUBLISHED) throw new CmsValidationError('EVENT_ALREADY_PUBLISHED');
        if (!nextScheduledAt || nextScheduledAt <= new Date()) throw new CmsValidationError('CMS_SCHEDULE_TIME_MUST_BE_FUTURE');
        // Publication must happen while the event is still upcoming or live.
        if (eventHasEnded(nextStartsAt, nextEndsAt, nextScheduledAt.getTime())) throw new CmsValidationError('EVENT_SCHEDULE_AFTER_END');
      }
      const publishedAt = status === ContentStatus.PUBLISHED ? existing.publishedAt ?? new Date() : null;
      const scheduledAt = status === ContentStatus.SCHEDULED ? nextScheduledAt : null;
      const updated = await transaction.event.update({
        where: { id },
        data: {
          slug: nextSlug, title: nextTitle, summary: nextSummary, description: nextDescription,
          location: nextLocation, address: nextAddress, startsAt: nextStartsAt, endsAt: nextEndsAt,
          timezone: nextTimeZone, meetingUrl: nextMeetingUrl,
          registrationUrl: nextRegistrationUrl, imageUrl: nextImageUrl,
          featuredOnHomepage: nextFeaturedOnHomepage, status, scheduledAt, publishedAt,
        },
      });
      await saveRevision(transaction, 'EVENT', id, { slug: updated.slug, title: updated.title, startsAt: updated.startsAt.toISOString(), timezone: updated.timezone, featuredOnHomepage: updated.featuredOnHomepage, status: updated.status, scheduledAt: updated.scheduledAt?.toISOString() ?? null }, actor.id);
      await recordAudit(transaction, actor.id, parsed.data.status === ContentStatus.PUBLISHED ? 'website.event.published' : parsed.data.status === ContentStatus.SCHEDULED ? 'website.event.scheduled' : parsed.data.status === ContentStatus.DRAFT ? 'website.event.unpublished' : parsed.data.status === ContentStatus.ARCHIVED ? 'website.event.ended' : 'website.event.updated', 'Event', id, { slug: updated.slug, status: updated.status, scheduledAt: updated.scheduledAt?.toISOString() ?? null });
      return updated;
    });
    if (!event) { response.status(404).json({ error: 'EVENT_NOT_FOUND' }); return; }
    response.json({ event });
  } catch (error) {
    if (error instanceof CmsValidationError) { response.status(400).json({ error: error.message }); return; }
    if (impactUniqueViolation(error)) { response.status(409).json({ error: 'EVENT_SLUG_EXISTS' }); return; }
    response.status(503).json({ error: 'EVENT_UPDATE_FAILED' });
  }
});

adminStudioRouter.delete('/events/:id', requireTrustedMutation, requireCmsAccess(CmsArea.EVENTS), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(400).json({ error: 'INVALID_EVENT' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const event = await database.event.findUnique({ where: { id }, select: { slug: true, status: true } });
    if (!event) { response.status(404).json({ error: 'EVENT_NOT_FOUND' }); return; }
    if (event.status === ContentStatus.PUBLISHED && !canAccessCms(actor, CmsArea.EVENTS, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.EVENTS, access: 'publish' }); return; }
    await database.$transaction(async (transaction) => {
      await transaction.event.delete({ where: { id } });
      await recordAudit(transaction, actor.id, 'website.event.deleted', 'Event', id, { slug: event.slug, priorStatus: event.status });
    });
    response.status(204).end();
  } catch { response.status(503).json({ error: 'EVENT_DELETE_FAILED' }); }
});

const galleryImageCreateSchema = galleryImageInputSchema;
const galleryImageUpdateSchema = galleryImageInputSchema.partial().extend({ status: z.nativeEnum(ContentStatus).optional() }).strict().refine((value) => Object.keys(value).length > 0, 'Provide at least one gallery change.');
const galleryDateOrNull = (value: string | null | undefined) => (value ? new Date(value) : null);

adminStudioRouter.get('/gallery', requireCmsAccess(CmsArea.GALLERY), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const images = await database.galleryImage.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
    response.json({ images });
  } catch { response.status(503).json({ error: 'GALLERY_DATA_UNAVAILABLE' }); }
});

adminStudioRouter.post('/gallery', requireTrustedMutation, requireCmsAccess(CmsArea.GALLERY), async (request, response) => {
  const parsed = galleryImageCreateSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_GALLERY_IMAGE' }); return; }
  if (!isSafeGalleryImageUrl(parsed.data.imageUrl)) { response.status(400).json({ error: 'GALLERY_IMAGE_URL_NOT_ALLOWED' }); return; }
  const actor = currentAdmin(response)!;
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const image = await database.$transaction(async (transaction) => {
      const created = await transaction.galleryImage.create({
        data: {
          imageUrl: parsed.data.imageUrl,
          altText: parsed.data.altText,
          caption: parsed.data.caption ?? null,
          sortOrder: parsed.data.sortOrder ?? 0,
          consentVerifiedAt: galleryDateOrNull(parsed.data.consentVerifiedAt),
          status: ContentStatus.DRAFT,
        },
      });
      await saveRevision(transaction, 'GALLERY_IMAGE', created.id, { imageUrl: created.imageUrl, altText: created.altText, caption: created.caption, sortOrder: created.sortOrder, status: created.status }, actor.id);
      await recordAudit(transaction, actor.id, 'website.gallery_image.created', 'GalleryImage', created.id, { altText: created.altText });
      return created;
    });
    response.status(201).json({ image });
  } catch { response.status(503).json({ error: 'GALLERY_IMAGE_CREATE_FAILED' }); }
});

adminStudioRouter.patch('/gallery/:id', requireTrustedMutation, requireCmsAccess(CmsArea.GALLERY), async (request, response) => {
  const id = routeId(request.params.id);
  const parsed = galleryImageUpdateSchema.safeParse(request.body);
  if (!validId(id) || !parsed.success) { response.status(400).json({ error: 'INVALID_GALLERY_IMAGE_UPDATE' }); return; }
  if (parsed.data.imageUrl !== undefined && !isSafeGalleryImageUrl(parsed.data.imageUrl)) { response.status(400).json({ error: 'GALLERY_IMAGE_URL_NOT_ALLOWED' }); return; }
  const actor = currentAdmin(response)!;
  if (parsed.data.status !== undefined && !canAccessCms(actor, CmsArea.GALLERY, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.GALLERY, access: 'publish' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const image = await database.$transaction(async (transaction) => {
      const existing = await transaction.galleryImage.findUnique({ where: { id } });
      if (!existing) return null;
      const nextImageUrl = parsed.data.imageUrl ?? existing.imageUrl;
      const nextAltText = parsed.data.altText ?? existing.altText;
      const nextCaption = parsed.data.caption === undefined ? existing.caption : parsed.data.caption;
      const nextSortOrder = parsed.data.sortOrder ?? existing.sortOrder;
      const nextConsent = parsed.data.consentVerifiedAt === undefined ? existing.consentVerifiedAt : galleryDateOrNull(parsed.data.consentVerifiedAt);
      const status = parsed.data.status ?? existing.status;
      if (status === ContentStatus.PUBLISHED && !nextConsent) throw new CmsValidationError('GALLERY_CONSENT_REQUIRED');
      const publishedAt = status === ContentStatus.PUBLISHED ? existing.publishedAt ?? new Date() : null;
      const updated = await transaction.galleryImage.update({
        where: { id },
        data: { imageUrl: nextImageUrl, altText: nextAltText, caption: nextCaption, sortOrder: nextSortOrder, consentVerifiedAt: nextConsent, status, publishedAt },
      });
      if (status === ContentStatus.PUBLISHED) await publishMediaReferences(transaction, nextImageUrl);
      await saveRevision(transaction, 'GALLERY_IMAGE', id, { imageUrl: updated.imageUrl, altText: updated.altText, caption: updated.caption, sortOrder: updated.sortOrder, status: updated.status }, actor.id);
      await recordAudit(transaction, actor.id, parsed.data.status === ContentStatus.PUBLISHED ? 'website.gallery_image.published' : parsed.data.status === ContentStatus.DRAFT ? 'website.gallery_image.unpublished' : 'website.gallery_image.updated', 'GalleryImage', id, { altText: updated.altText, status: updated.status });
      return updated;
    });
    if (!image) { response.status(404).json({ error: 'GALLERY_IMAGE_NOT_FOUND' }); return; }
    response.json({ image });
  } catch (error) {
    if (error instanceof CmsValidationError) { response.status(400).json({ error: error.message }); return; }
    response.status(503).json({ error: 'GALLERY_IMAGE_UPDATE_FAILED' });
  }
});

adminStudioRouter.delete('/gallery/:id', requireTrustedMutation, requireCmsAccess(CmsArea.GALLERY), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(400).json({ error: 'INVALID_GALLERY_IMAGE' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const image = await database.galleryImage.findUnique({ where: { id }, select: { altText: true, status: true } });
    if (!image) { response.status(404).json({ error: 'GALLERY_IMAGE_NOT_FOUND' }); return; }
    if (image.status === ContentStatus.PUBLISHED && !canAccessCms(actor, CmsArea.GALLERY, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.GALLERY, access: 'publish' }); return; }
    await database.$transaction(async (transaction) => {
      await transaction.galleryImage.delete({ where: { id } });
      await recordAudit(transaction, actor.id, 'website.gallery_image.deleted', 'GalleryImage', id, { altText: image.altText, priorStatus: image.status });
    });
    response.status(204).end();
  } catch { response.status(503).json({ error: 'GALLERY_IMAGE_DELETE_FAILED' }); }
});

adminStudioRouter.get('/leadership/categories', requireCmsAccess(CmsArea.LEADERSHIP), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const categories = await database.cmsLeadershipCategory.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], include: { _count: { select: { teamMembers: true } } } });
    response.json({ categories });
  } catch { response.status(503).json({ error: 'CMS_LEADERSHIP_CATEGORY_DATA_UNAVAILABLE' }); }
});

adminStudioRouter.post('/leadership/categories', requireTrustedMutation, requireCmsAccess(CmsArea.LEADERSHIP), async (request, response) => {
  const parsed = leadershipCategoryCreateSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_CMS_LEADERSHIP_CATEGORY' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const category = await database.$transaction(async (transaction) => {
      const sortOrder = parsed.data.sortOrder ?? (await transaction.cmsLeadershipCategory.count()) * 10;
      const created = await transaction.cmsLeadershipCategory.create({ data: { ...parsed.data, description: parsed.data.description ?? null, sortOrder } });
      await recordAudit(transaction, actor.id, 'website.leadership_category.created', 'CmsLeadershipCategory', created.id, { slug: created.slug, name: created.name, sortOrder: created.sortOrder });
      return created;
    });
    response.status(201).json({ category });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CMS_LEADERSHIP_CATEGORY_SLUG_ALREADY_EXISTS' }); return; }
    response.status(503).json({ error: 'CMS_LEADERSHIP_CATEGORY_CREATE_FAILED' });
  }
});

adminStudioRouter.patch('/leadership/categories/:slug', requireTrustedMutation, requireCmsAccess(CmsArea.LEADERSHIP), async (request, response) => {
  const slug = routeId(request.params.slug);
  const parsed = leadershipCategoryUpdateSchema.safeParse(request.body);
  if (!slugPattern.test(slug) || !parsed.success) { response.status(400).json({ error: 'INVALID_CMS_LEADERSHIP_CATEGORY_UPDATE' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const category = await database.$transaction(async (transaction) => {
      const existing = await transaction.cmsLeadershipCategory.findUnique({ where: { slug } });
      if (!existing) return null;
      const updated = await transaction.cmsLeadershipCategory.update({ where: { id: existing.id }, data: {
        ...parsed.data,
        ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
      } });
      const members = await transaction.cmsTeamMember.findMany({ where: { category: updated.slug } });
      for (const member of members) {
        let publishedSnapshot: Prisma.InputJsonValue | undefined;
        if (member.status === ContentStatus.PUBLISHED && member.publishedSnapshot) {
          const published = teamMemberContentSchema.safeParse(member.publishedSnapshot);
          if (published.success) publishedSnapshot = toInputJson({ ...published.data, category: updated.slug, categoryName: updated.name, categoryOrder: updated.sortOrder });
        }
        const changed = await transaction.cmsTeamMember.update({ where: { id: member.id }, data: {
          categoryName: updated.name,
          categoryOrder: updated.sortOrder,
          ...(publishedSnapshot !== undefined ? { publishedSnapshot } : {}),
        } });
        await saveRevision(transaction, 'TEAM_MEMBER', changed.id, teamMemberRevisionSnapshot(changed), actor.id);
      }
      await recordAudit(transaction, actor.id, 'website.leadership_category.updated', 'CmsLeadershipCategory', updated.id, { priorSlug: existing.slug, slug: updated.slug, name: updated.name, sortOrder: updated.sortOrder, affectedProfiles: members.length });
      return { ...updated, _count: { teamMembers: members.length } };
    });
    if (!category) { response.status(404).json({ error: 'CMS_LEADERSHIP_CATEGORY_NOT_FOUND' }); return; }
    response.json({ category });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CMS_LEADERSHIP_CATEGORY_SLUG_ALREADY_EXISTS' }); return; }
    response.status(503).json({ error: 'CMS_LEADERSHIP_CATEGORY_UPDATE_FAILED' });
  }
});

adminStudioRouter.delete('/leadership/categories/:slug', requireTrustedMutation, requireCmsAccess(CmsArea.LEADERSHIP), async (request, response) => {
  const slug = routeId(request.params.slug);
  if (!slugPattern.test(slug)) { response.status(400).json({ error: 'INVALID_CMS_LEADERSHIP_CATEGORY' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    await database.$transaction(async (transaction) => {
      const category = await transaction.cmsLeadershipCategory.findUnique({ where: { slug } });
      if (!category) throw new CmsValidationError('CMS_LEADERSHIP_CATEGORY_NOT_FOUND');
      const memberCount = await transaction.cmsTeamMember.count({ where: { category: slug } });
      if (memberCount) throw new CmsValidationError('CMS_LEADERSHIP_CATEGORY_IN_USE');
      await transaction.cmsLeadershipCategory.delete({ where: { id: category.id } });
      await recordAudit(transaction, actor.id, 'website.leadership_category.deleted', 'CmsLeadershipCategory', category.id, { slug: category.slug, name: category.name });
    });
    response.status(204).end();
  } catch (error) {
    if (error instanceof CmsValidationError) { response.status(error.message === 'CMS_LEADERSHIP_CATEGORY_NOT_FOUND' ? 404 : 409).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CMS_LEADERSHIP_CATEGORY_DELETE_FAILED' });
  }
});

adminStudioRouter.get('/leadership/members', requireCmsAccess(CmsArea.LEADERSHIP), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const members = await database.cmsTeamMember.findMany({ orderBy: [{ categoryOrder: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] });
    response.json({ members: members.map((member) => ({ ...member, hasUnpublishedChanges: member.status === ContentStatus.PUBLISHED && !samePublishedTeamMember(member) })) });
  } catch { response.status(503).json({ error: 'CMS_TEAM_DATA_UNAVAILABLE' }); }
});

adminStudioRouter.get('/leadership/showcase', requireCmsAccess(CmsArea.LEADERSHIP), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const showcase = await database.cmsLeadershipShowcase.findUnique({ where: { id: 'homepage' } });
    response.json({ showcase: showcase
      ? { ...showcase, hasUnpublishedChanges: showcase.status === ContentStatus.PUBLISHED && !samePublishedLeadershipShowcase(showcase) }
      : { id: 'homepage', ...defaultLeadershipShowcaseContent, status: ContentStatus.DRAFT, publishedSnapshot: null, publishedAt: null, hasUnpublishedChanges: false } });
  } catch { response.status(503).json({ error: 'CMS_LEADERSHIP_SHOWCASE_UNAVAILABLE' }); }
});

adminStudioRouter.patch('/leadership/showcase', requireTrustedMutation, requireCmsAccess(CmsArea.LEADERSHIP), async (request, response) => {
  const parsed = leadershipShowcaseUpdateSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_LEADERSHIP_SHOWCASE' }); return; }
  const actor = currentAdmin(response)!;
  if (parsed.data.status !== undefined && !canAccessCms(actor, CmsArea.LEADERSHIP, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.LEADERSHIP, access: 'publish' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const showcase = await database.$transaction(async (transaction) => {
      const existing = await transaction.cmsLeadershipShowcase.findUnique({ where: { id: 'homepage' } });
      const fields = {
        eyebrow: parsed.data.eyebrow ?? existing?.eyebrow ?? defaultLeadershipShowcaseContent.eyebrow,
        headline: parsed.data.headline ?? existing?.headline ?? defaultLeadershipShowcaseContent.headline,
        description: parsed.data.description ?? existing?.description ?? defaultLeadershipShowcaseContent.description,
        direction: parsed.data.direction ?? existing?.direction ?? defaultLeadershipShowcaseContent.direction,
        speedSeconds: parsed.data.speedSeconds ?? existing?.speedSeconds ?? defaultLeadershipShowcaseContent.speedSeconds,
      };
      const status = parsed.data.status ?? existing?.status ?? ContentStatus.DRAFT;
      const publishedAt = status === ContentStatus.PUBLISHED && parsed.data.status === ContentStatus.PUBLISHED ? new Date() : status === ContentStatus.DRAFT || status === ContentStatus.ARCHIVED ? null : existing?.publishedAt ?? null;
      const publishedSnapshot = status === ContentStatus.PUBLISHED && parsed.data.status === ContentStatus.PUBLISHED
        ? toInputJson(leadershipShowcasePublicContent(fields))
        : existing?.publishedSnapshot ?? undefined;
      const updated = existing
        ? await transaction.cmsLeadershipShowcase.update({ where: { id: 'homepage' }, data: { ...fields, status, publishedAt, ...(publishedSnapshot !== undefined ? { publishedSnapshot } : {}) } })
        : await transaction.cmsLeadershipShowcase.create({ data: { id: 'homepage', ...fields, status, publishedAt, ...(publishedSnapshot !== undefined ? { publishedSnapshot } : {}) } });
      await saveRevision(transaction, 'LEADERSHIP_SHOWCASE', 'homepage', leadershipShowcaseRevisionSnapshot(updated), actor.id);
      const action = parsed.data.status === ContentStatus.PUBLISHED ? 'website.leadership_showcase.published' : parsed.data.status === ContentStatus.DRAFT ? 'website.leadership_showcase.unpublished' : 'website.leadership_showcase.updated';
      await recordAudit(transaction, actor.id, action, 'CmsLeadershipShowcase', 'homepage', { status: updated.status, direction: updated.direction, speedSeconds: updated.speedSeconds });
      return updated;
    });
    response.json({ showcase: { ...showcase, hasUnpublishedChanges: showcase.status === ContentStatus.PUBLISHED && !samePublishedLeadershipShowcase(showcase) } });
  } catch { response.status(503).json({ error: 'CMS_LEADERSHIP_SHOWCASE_UPDATE_FAILED' }); }
});

adminStudioRouter.post('/leadership/members', requireTrustedMutation, requireCmsAccess(CmsArea.LEADERSHIP), async (request, response) => {
  const parsed = teamMemberCreateSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_CMS_TEAM_MEMBER' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const member = await database.$transaction(async (transaction) => {
      const category = await transaction.cmsLeadershipCategory.findUnique({ where: { slug: parsed.data.category } });
      if (!category) throw new CmsValidationError('CMS_LEADERSHIP_CATEGORY_NOT_FOUND');
      const fields: TeamMemberContent = {
        ...parsed.data,
        categoryName: category.name,
        categoryOrder: category.sortOrder,
        department: parsed.data.department ?? null,
        portraitUrl: parsed.data.portraitUrl ?? null,
        qualifications: parsed.data.qualifications ?? null,
        experience: parsed.data.experience ?? null,
        responsibilities: parsed.data.responsibilities ?? null,
        expertise: parsed.data.expertise ?? null,
        achievements: parsed.data.achievements ?? null,
        linkedinUrl: parsed.data.linkedinUrl ?? null,
        publicEmail: parsed.data.publicEmail ?? null,
        socialLinks: parsed.data.socialLinks ?? [],
        sortOrder: parsed.data.sortOrder ?? 0,
        isEnabled: parsed.data.isEnabled ?? true,
        featuredOnHomepage: parsed.data.featuredOnHomepage ?? false,
      };
      const invalidLinks = validateTeamMemberLinks(fields);
      if (invalidLinks) throw new CmsValidationError(invalidLinks);
      await verifyMediaReferences(transaction, fields.portraitUrl);
      const created = await transaction.cmsTeamMember.create({ data: { ...fields, socialLinks: toInputJson(fields.socialLinks), status: ContentStatus.DRAFT } });
      await saveRevision(transaction, 'TEAM_MEMBER', created.id, teamMemberRevisionSnapshot(created), actor.id);
      await recordAudit(transaction, actor.id, 'website.team_member.created', 'CmsTeamMember', created.id, { category: created.category, title: created.title });
      return created;
    });
    response.status(201).json({ member: { ...member, hasUnpublishedChanges: false } });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CMS_TEAM_MEMBER_SLUG_ALREADY_EXISTS' }); return; }
    if (error instanceof CmsValidationError) { response.status(error.message === 'CMS_LEADERSHIP_CATEGORY_NOT_FOUND' ? 422 : 400).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CMS_TEAM_MEMBER_CREATE_FAILED' });
  }
});

adminStudioRouter.patch('/leadership/order', requireTrustedMutation, requireCmsAccess(CmsArea.LEADERSHIP), async (request, response) => {
  const parsed = teamMemberOrderSchema.safeParse(request.body);
  if (!parsed.success || parsed.data.ids.some((id) => !validId(id))) { response.status(400).json({ error: 'INVALID_CMS_TEAM_ORDER' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    await database.$transaction(async (transaction) => {
      const existing = await transaction.cmsTeamMember.findMany({ select: { id: true } });
      const desiredIds = new Set(parsed.data.ids);
      if (existing.length !== desiredIds.size || existing.some((member) => !desiredIds.has(member.id))) throw new CmsValidationError('CMS_TEAM_ORDER_STALE');
      for (const [sortOrder, id] of parsed.data.ids.entries()) {
        const updated = await transaction.cmsTeamMember.update({ where: { id }, data: { sortOrder } });
        await saveRevision(transaction, 'TEAM_MEMBER', updated.id, teamMemberRevisionSnapshot(updated), actor.id);
      }
      await recordAudit(transaction, actor.id, 'website.team_member.order_updated', 'CmsTeamMember', null, { count: parsed.data.ids.length });
    });
    response.json({ saved: true });
  } catch (error) {
    if (error instanceof CmsValidationError) { response.status(409).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CMS_TEAM_ORDER_UPDATE_FAILED' });
  }
});

adminStudioRouter.post('/leadership/publish-pending', requireTrustedMutation, requireCmsAccess(CmsArea.LEADERSHIP, 'publish'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const publishedCount = await database.$transaction(async (transaction) => {
      const members = await transaction.cmsTeamMember.findMany({ where: { status: ContentStatus.PUBLISHED }, orderBy: [{ categoryOrder: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }] });
      const pending = members.filter((member) => !samePublishedTeamMember(member));
      for (const member of pending) {
        const content = teamMemberContentFromRecord(member);
        if (!content.portraitUrl) throw new CmsValidationError('CMS_TEAM_MEMBER_PORTRAIT_REQUIRED');
        const invalidLinks = validateTeamMemberLinks(content);
        if (invalidLinks) throw new CmsValidationError(invalidLinks);
        await publishMediaReferences(transaction, content.portraitUrl);
        const updated = await transaction.cmsTeamMember.update({ where: { id: member.id }, data: { publishedAt: new Date(), publishedSnapshot: toInputJson(teamMemberPublicContent(content)) } });
        await saveRevision(transaction, 'TEAM_MEMBER', updated.id, teamMemberRevisionSnapshot(updated), actor.id);
      }
      await recordAudit(transaction, actor.id, 'website.team_member.updates_published', 'CmsTeamMember', null, { count: pending.length });
      return pending.length;
    });
    response.json({ publishedCount });
  } catch (error) {
    if (error instanceof CmsValidationError) { response.status(422).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CMS_TEAM_MEMBER_PUBLISH_FAILED' });
  }
});

adminStudioRouter.patch('/leadership/members/:id', requireTrustedMutation, requireCmsAccess(CmsArea.LEADERSHIP), async (request, response) => {
  const id = routeId(request.params.id);
  const parsed = teamMemberUpdateSchema.safeParse(request.body);
  if (!validId(id) || !parsed.success) { response.status(400).json({ error: 'INVALID_CMS_TEAM_MEMBER_UPDATE' }); return; }
  const actor = currentAdmin(response)!;
  if (parsed.data.status !== undefined && !canAccessCms(actor, CmsArea.LEADERSHIP, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.LEADERSHIP, access: 'publish' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const member = await database.$transaction(async (transaction) => {
      const existing = await transaction.cmsTeamMember.findUnique({ where: { id } });
      if (!existing) return null;
      const current = teamMemberContentSchema.safeParse({
        slug: existing.slug, fullName: existing.fullName, title: existing.title, category: existing.category,
        categoryName: existing.categoryName, categoryOrder: existing.categoryOrder,
        department: existing.department, summary: existing.summary, biography: existing.biography, portraitUrl: existing.portraitUrl,
        qualifications: existing.qualifications, experience: existing.experience, responsibilities: existing.responsibilities,
        expertise: existing.expertise, achievements: existing.achievements, linkedinUrl: existing.linkedinUrl,
        publicEmail: existing.publicEmail, socialLinks: existing.socialLinks ?? [], sortOrder: existing.sortOrder,
        isEnabled: existing.isEnabled, featuredOnHomepage: existing.featuredOnHomepage,
      });
      if (!current.success) throw new CmsValidationError('CMS_TEAM_MEMBER_INVALID');
      const data = parsed.data;
      const category = await transaction.cmsLeadershipCategory.findUnique({ where: { slug: data.category ?? current.data.category } });
      if (!category) throw new CmsValidationError('CMS_LEADERSHIP_CATEGORY_NOT_FOUND');
      const fields: TeamMemberContent = {
        slug: data.slug ?? current.data.slug,
        fullName: data.fullName ?? current.data.fullName,
        title: data.title ?? current.data.title,
        category: category.slug,
        categoryName: category.name,
        categoryOrder: category.sortOrder,
        department: data.department === undefined ? current.data.department : data.department,
        summary: data.summary ?? current.data.summary,
        biography: data.biography ?? current.data.biography,
        portraitUrl: data.portraitUrl === undefined ? current.data.portraitUrl : data.portraitUrl,
        qualifications: data.qualifications === undefined ? current.data.qualifications : data.qualifications,
        experience: data.experience === undefined ? current.data.experience : data.experience,
        responsibilities: data.responsibilities === undefined ? current.data.responsibilities : data.responsibilities,
        expertise: data.expertise === undefined ? current.data.expertise : data.expertise,
        achievements: data.achievements === undefined ? current.data.achievements : data.achievements,
        linkedinUrl: data.linkedinUrl === undefined ? current.data.linkedinUrl : data.linkedinUrl,
        publicEmail: data.publicEmail === undefined ? current.data.publicEmail : data.publicEmail,
        socialLinks: data.socialLinks ?? current.data.socialLinks,
        sortOrder: data.sortOrder ?? current.data.sortOrder,
        isEnabled: data.isEnabled ?? current.data.isEnabled,
        featuredOnHomepage: data.featuredOnHomepage ?? current.data.featuredOnHomepage,
      };
      const invalidLinks = validateTeamMemberLinks(fields);
      if (invalidLinks) throw new CmsValidationError(invalidLinks);
      const status = data.status ?? existing.status;
      if (data.status === ContentStatus.PUBLISHED && !fields.portraitUrl) throw new CmsValidationError('CMS_TEAM_MEMBER_PORTRAIT_REQUIRED');
      if (data.portraitUrl !== undefined || data.status === ContentStatus.PUBLISHED) await verifyMediaReferences(transaction, fields.portraitUrl);
      if (data.status === ContentStatus.PUBLISHED) await publishMediaReferences(transaction, fields.portraitUrl);
      const updated = await transaction.cmsTeamMember.update({ where: { id }, data: {
        ...fields, socialLinks: toInputJson(fields.socialLinks), status,
        ...(data.status === ContentStatus.PUBLISHED ? { publishedAt: new Date(), publishedSnapshot: toInputJson(teamMemberPublicContent(fields)) } : {}),
        ...(data.status === ContentStatus.DRAFT || data.status === ContentStatus.ARCHIVED ? { publishedAt: null } : {}),
      } });
      await saveRevision(transaction, 'TEAM_MEMBER', updated.id, teamMemberRevisionSnapshot(updated), actor.id);
      const action = data.status === ContentStatus.PUBLISHED ? 'website.team_member.published' : data.status === ContentStatus.DRAFT ? 'website.team_member.unpublished' : data.status === ContentStatus.ARCHIVED ? 'website.team_member.archived' : 'website.team_member.updated';
      await recordAudit(transaction, actor.id, action, 'CmsTeamMember', updated.id, { category: updated.category, title: updated.title, status: updated.status });
      return updated;
    });
    if (!member) { response.status(404).json({ error: 'CMS_TEAM_MEMBER_NOT_FOUND' }); return; }
    response.json({ member: { ...member, hasUnpublishedChanges: member.status === ContentStatus.PUBLISHED && !samePublishedTeamMember(member) } });
  } catch (error) {
    if (error instanceof CmsValidationError) { response.status(422).json({ error: error.message }); return; }
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CMS_TEAM_MEMBER_SLUG_ALREADY_EXISTS' }); return; }
    response.status(503).json({ error: 'CMS_TEAM_MEMBER_UPDATE_FAILED' });
  }
});

adminStudioRouter.get('/pages', requireCmsAccess(CmsArea.PAGES), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const pages = await database.contentPage.findMany({ orderBy: { updatedAt: 'desc' } });
    response.json({ pages: pages.map((page) => ({ ...page, hasUnpublishedChanges: page.status === ContentStatus.PUBLISHED && !samePublishedPage(page) })) });
  } catch { response.status(503).json({ error: 'CMS_PAGE_DATA_UNAVAILABLE' }); }
});

adminStudioRouter.post('/pages', requireTrustedMutation, requireCmsAccess(CmsArea.PAGES), async (request, response) => {
  const parsed = pageFieldsSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_CONTENT_PAGE' }); return; }
  const invalidContent = validatePageContent(parsed.data.content);
  if (invalidContent) { response.status(400).json({ error: invalidContent }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const page = await database.$transaction(async (transaction) => {
      await verifyMediaReferences(transaction, parsed.data.content);
      const created = await transaction.contentPage.create({ data: { ...parsed.data, content: toInputJson(parsed.data.content), status: ContentStatus.DRAFT } });
      await saveRevision(transaction, 'PAGE', created.id, pageSnapshot(created), actor.id);
      await recordAudit(transaction, actor.id, 'website.page.created', 'ContentPage', created.id, { slug: created.slug });
      return created;
    });
    response.status(201).json({ page: { ...page, hasUnpublishedChanges: false } });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CONTENT_SLUG_ALREADY_EXISTS' }); return; }
    if (error instanceof CmsValidationError) { response.status(400).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CMS_PAGE_CREATE_FAILED' });
  }
});

adminStudioRouter.patch('/pages/:id', requireTrustedMutation, requireCmsAccess(CmsArea.PAGES), async (request, response) => {
  const id = routeId(request.params.id);
  const parsed = pageUpdateSchema.safeParse(request.body);
  if (!validId(id) || !parsed.success) { response.status(400).json({ error: 'INVALID_CONTENT_PAGE_UPDATE' }); return; }
  if (parsed.data.content) {
    const invalidContent = validatePageContent(parsed.data.content);
    if (invalidContent) { response.status(400).json({ error: invalidContent }); return; }
  }
  const actor = currentAdmin(response)!;
  const statusChange = parsed.data.status !== undefined;
  if (statusChange && !canAccessCms(actor, CmsArea.PAGES, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.PAGES, access: 'publish' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const page = await database.$transaction(async (transaction) => {
      const existing = await transaction.contentPage.findUnique({ where: { id } });
      if (!existing) return null;
      const data = parsed.data;
      const nextSlug = data.slug ?? existing.slug;
      const nextTitle = data.title ?? existing.title;
      const nextContent = data.content ?? (existing.content as z.infer<typeof pageContentSchema>);
      const nextMetaTitle = data.metaTitle === undefined ? existing.metaTitle : data.metaTitle;
      const nextMetaDescription = data.metaDescription === undefined ? existing.metaDescription : data.metaDescription;
      const nextStatus = data.status ?? existing.status;
      const nextScheduledAt = data.scheduledAt === undefined ? existing.scheduledAt : data.scheduledAt ? new Date(data.scheduledAt) : null;
      if (data.status === ContentStatus.SCHEDULED && (!nextScheduledAt || nextScheduledAt <= new Date())) throw new CmsValidationError('CMS_SCHEDULE_TIME_MUST_BE_FUTURE');
      if (data.status === ContentStatus.PUBLISHED && !isPublishablePage({ introduction: nextContent.introduction, sections: nextContent.sections })) throw new CmsValidationError('CONTENT_PAGE_REQUIRES_CONTENT');
      if (data.content) await verifyMediaReferences(transaction, data.content);
      const updated = await transaction.contentPage.update({
        where: { id },
        data: {
          ...(data.slug !== undefined ? { slug: data.slug } : {}),
          ...(data.title !== undefined ? { title: data.title } : {}),
          ...(data.content !== undefined ? { content: toInputJson(data.content) } : {}),
          ...(data.metaTitle !== undefined ? { metaTitle: data.metaTitle } : {}),
          ...(data.metaDescription !== undefined ? { metaDescription: data.metaDescription } : {}),
          ...(data.scheduledAt !== undefined ? { scheduledAt: nextScheduledAt } : {}),
          ...(data.status !== undefined ? {
            status: data.status === ContentStatus.SCHEDULED && existing.status === ContentStatus.PUBLISHED ? ContentStatus.PUBLISHED : data.status,
            ...(data.status === ContentStatus.PUBLISHED ? { scheduledAt: null, publishedAt: new Date(), publishedSlug: nextSlug, publishedSnapshot: toInputJson({ slug: nextSlug, title: nextTitle, content: nextContent, metaTitle: nextMetaTitle, metaDescription: nextMetaDescription }) } : {}),
            ...((data.status === ContentStatus.DRAFT || data.status === ContentStatus.ARCHIVED) ? { scheduledAt: null } : {}),
          } : {}),
        },
      });
      if (data.status === ContentStatus.PUBLISHED) await publishMediaReferences(transaction, nextContent);
      await saveRevision(transaction, 'PAGE', updated.id, pageSnapshot(updated), actor.id);
      await recordAudit(transaction, actor.id, data.status === ContentStatus.PUBLISHED ? 'website.page.published' : data.status === ContentStatus.SCHEDULED ? 'website.page.scheduled' : data.status === ContentStatus.ARCHIVED ? 'website.page.archived' : data.status === ContentStatus.DRAFT ? 'website.page.unpublished' : 'website.page.updated', 'ContentPage', updated.id, { slug: updated.slug, status: updated.status, scheduledAt: updated.scheduledAt?.toISOString() ?? null });
      return updated;
    });
    if (!page) { response.status(404).json({ error: 'CONTENT_PAGE_NOT_FOUND' }); return; }
    response.json({ page: { ...page, hasUnpublishedChanges: page.status === ContentStatus.PUBLISHED && !samePublishedPage(page) } });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CONTENT_SLUG_ALREADY_EXISTS' }); return; }
    if (error instanceof CmsValidationError) { response.status(422).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CMS_PAGE_UPDATE_FAILED' });
  }
});

adminStudioRouter.post('/pages/:id/duplicate', requireTrustedMutation, requireCmsAccess(CmsArea.PAGES), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(400).json({ error: 'INVALID_CONTENT_PAGE' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const duplicate = await database.$transaction(async (transaction) => {
      const source = await transaction.contentPage.findUnique({ where: { id } });
      if (!source) return null;
      const base = `${source.slug.slice(0, 165)}-copy`;
      let slug = base;
      let suffix = 2;
      while (await transaction.contentPage.findUnique({ where: { slug }, select: { id: true } })) {
        slug = `${source.slug.slice(0, 165)}-copy-${suffix++}`;
      }
      const created = await transaction.contentPage.create({ data: { slug, title: `${source.title} — Copy`.slice(0, 180), content: toInputJson(source.content), metaTitle: source.metaTitle, metaDescription: source.metaDescription, status: ContentStatus.DRAFT } });
      await saveRevision(transaction, 'PAGE', created.id, pageSnapshot(created), actor.id);
      await recordAudit(transaction, actor.id, 'website.page.duplicated', 'ContentPage', created.id, { sourceId: source.id, slug: created.slug });
      return created;
    });
    if (!duplicate) { response.status(404).json({ error: 'CONTENT_PAGE_NOT_FOUND' }); return; }
    response.status(201).json({ page: { ...duplicate, hasUnpublishedChanges: false } });
  } catch { response.status(503).json({ error: 'CMS_PAGE_DUPLICATE_FAILED' }); }
});

adminStudioRouter.get('/pages/:id/preview', requireCmsAccess(CmsArea.PAGES), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(400).json({ error: 'INVALID_CONTENT_PAGE' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const page = await database.contentPage.findUnique({ where: { id } });
    if (!page) { response.status(404).json({ error: 'CONTENT_PAGE_NOT_FOUND' }); return; }
    response.setHeader('Cache-Control', 'no-store');
    response.json({ page: { ...page, hasUnpublishedChanges: page.status === ContentStatus.PUBLISHED && !samePublishedPage(page) } });
  } catch { response.status(503).json({ error: 'CMS_PAGE_PREVIEW_UNAVAILABLE' }); }
});

adminStudioRouter.get('/pages/:id/revisions', requireCmsAccess(CmsArea.PAGES), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(400).json({ error: 'INVALID_CONTENT_PAGE' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const revisions = await database.contentRevision.findMany({ where: { entityType: 'PAGE', entityId: id }, orderBy: { version: 'desc' }, take: 50, include: { createdBy: { select: { fullName: true, email: true } } } });
    response.json({ revisions });
  } catch { response.status(503).json({ error: 'CMS_REVISION_DATA_UNAVAILABLE' }); }
});

adminStudioRouter.post('/pages/:id/restore/:revisionId', requireTrustedMutation, requireCmsAccess(CmsArea.PAGES, 'publish'), async (request, response) => {
  const id = routeId(request.params.id);
  const revisionId = routeId(request.params.revisionId);
  if (!validId(id) || !validId(revisionId)) { response.status(400).json({ error: 'INVALID_CONTENT_REVISION' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const page = await database.$transaction(async (transaction) => {
      const [existing, revision] = await Promise.all([
        transaction.contentPage.findUnique({ where: { id } }),
        transaction.contentRevision.findFirst({ where: { id: revisionId, entityType: 'PAGE', entityId: id } }),
      ]);
      if (!existing || !revision || typeof revision.snapshot !== 'object' || revision.snapshot === null || Array.isArray(revision.snapshot)) return null;
      const snapshot = revision.snapshot as Record<string, unknown>;
      const parsed = pageFieldsSchema.safeParse({ slug: snapshot.slug, title: snapshot.title, content: snapshot.content, metaTitle: snapshot.metaTitle ?? null, metaDescription: snapshot.metaDescription ?? null });
      if (!parsed.success) throw new CmsValidationError('CMS_REVISION_INVALID');
      const invalidContent = validatePageContent(parsed.data.content);
      if (invalidContent) throw new CmsValidationError(invalidContent);
      const restorePublished = snapshot.wasPublished === true || snapshot.wasPublished === undefined && snapshot.status === ContentStatus.PUBLISHED;
      if (restorePublished) await publishMediaReferences(transaction, parsed.data.content);
      else await verifyMediaReferences(transaction, parsed.data.content);
      const restored = await transaction.contentPage.update({ where: { id }, data: {
        slug: parsed.data.slug, title: parsed.data.title, content: toInputJson(parsed.data.content), metaTitle: parsed.data.metaTitle ?? null, metaDescription: parsed.data.metaDescription ?? null,
        status: restorePublished ? ContentStatus.PUBLISHED : ContentStatus.DRAFT, scheduledAt: null,
        ...(restorePublished ? { publishedSlug: parsed.data.slug, publishedAt: new Date(), publishedSnapshot: toInputJson({ slug: parsed.data.slug, title: parsed.data.title, content: parsed.data.content, metaTitle: parsed.data.metaTitle ?? null, metaDescription: parsed.data.metaDescription ?? null }) } : {}),
      } });
      await saveRevision(transaction, 'PAGE', restored.id, pageSnapshot(restored), actor.id);
      await recordAudit(transaction, actor.id, 'website.page.restored', 'ContentPage', restored.id, { revisionId, version: revision.version, slug: restored.slug, status: restored.status });
      return restored;
    });
    if (!page) { response.status(404).json({ error: 'CMS_REVISION_NOT_FOUND' }); return; }
    response.json({ page: { ...page, hasUnpublishedChanges: false } });
  } catch (error) {
    if (error instanceof CmsValidationError) { response.status(422).json({ error: error.message }); return; }
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CONTENT_SLUG_ALREADY_EXISTS' }); return; }
    response.status(503).json({ error: 'CMS_REVISION_RESTORE_FAILED' });
  }
});

adminStudioRouter.delete('/pages/:id', requireTrustedMutation, requireCmsAccess(CmsArea.PAGES), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(400).json({ error: 'INVALID_CONTENT_PAGE' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const existing = await database.contentPage.findUnique({ where: { id }, select: { id: true, slug: true, status: true } });
    if (!existing) { response.status(404).json({ error: 'CONTENT_PAGE_NOT_FOUND' }); return; }
    if ((existing.status === ContentStatus.PUBLISHED || existing.status === ContentStatus.SCHEDULED) && !canAccessCms(actor, CmsArea.PAGES, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.PAGES, access: 'publish' }); return; }
    await database.$transaction(async (transaction) => {
      await transaction.contentPage.delete({ where: { id } });
      await recordAudit(transaction, actor.id, 'website.page.deleted', 'ContentPage', id, { slug: existing.slug, priorStatus: existing.status });
    });
    response.status(204).end();
  } catch { response.status(503).json({ error: 'CMS_PAGE_DELETE_FAILED' }); }
});

adminStudioRouter.get('/categories', requireCmsAccess(CmsArea.POSTS), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try { response.json({ categories: await database.postCategory.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { posts: true } } } }) }); }
  catch { response.status(503).json({ error: 'CMS_CATEGORY_DATA_UNAVAILABLE' }); }
});

adminStudioRouter.post('/categories', requireTrustedMutation, requireCmsAccess(CmsArea.POSTS), async (request, response) => {
  const parsed = categorySchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_POST_CATEGORY' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const category = await database.$transaction(async (transaction) => {
      const created = await transaction.postCategory.create({ data: parsed.data });
      await recordAudit(transaction, actor.id, 'website.category.created', 'PostCategory', created.id, { slug: created.slug });
      return created;
    });
    response.status(201).json({ category });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'POST_CATEGORY_ALREADY_EXISTS' }); return; }
    response.status(503).json({ error: 'CMS_CATEGORY_CREATE_FAILED' });
  }
});

adminStudioRouter.patch('/categories/:id', requireTrustedMutation, requireCmsAccess(CmsArea.POSTS), async (request, response) => {
  const id = routeId(request.params.id);
  const parsed = categoryUpdateSchema.safeParse(request.body);
  if (!validId(id) || !parsed.success) { response.status(400).json({ error: 'INVALID_POST_CATEGORY' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const category = await database.$transaction(async (transaction) => {
      const updated = await transaction.postCategory.update({ where: { id }, data: parsed.data });
      await recordAudit(transaction, actor.id, 'website.category.updated', 'PostCategory', id, { slug: updated.slug });
      return updated;
    });
    response.json({ category });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'POST_CATEGORY_ALREADY_EXISTS' }); return; }
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') { response.status(404).json({ error: 'POST_CATEGORY_NOT_FOUND' }); return; }
    response.status(503).json({ error: 'CMS_CATEGORY_UPDATE_FAILED' });
  }
});

adminStudioRouter.delete('/categories/:id', requireTrustedMutation, requireCmsAccess(CmsArea.POSTS), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(400).json({ error: 'INVALID_POST_CATEGORY' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    await database.$transaction(async (transaction) => {
      const category = await transaction.postCategory.findUnique({ where: { id } });
      if (!category) throw new CmsValidationError('POST_CATEGORY_NOT_FOUND');
      await transaction.postCategory.delete({ where: { id } });
      await recordAudit(transaction, actor.id, 'website.category.deleted', 'PostCategory', id, { slug: category.slug });
    });
    response.status(204).end();
  } catch (error) {
    if (error instanceof CmsValidationError) { response.status(404).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CMS_CATEGORY_DELETE_FAILED' });
  }
});

adminStudioRouter.get('/posts', requireCmsAccess(CmsArea.POSTS), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const posts = await database.cmsPost.findMany({ orderBy: { updatedAt: 'desc' }, include: { category: true } });
    response.json({ posts: posts.map((post) => ({ ...mapPost(post), hasUnpublishedChanges: post.status === ContentStatus.PUBLISHED && !samePublishedPost(post) })) });
  } catch { response.status(503).json({ error: 'CMS_POST_DATA_UNAVAILABLE' }); }
});

adminStudioRouter.post('/posts', requireTrustedMutation, requireCmsAccess(CmsArea.POSTS), async (request, response) => {
  const parsed = postFieldsSchema.safeParse(request.body);
  if (!parsed.success || (parsed.data.imageUrl && !isSafeAssetUrl(parsed.data.imageUrl)) || (parsed.data.videoUrl && !isSafeAssetUrl(parsed.data.videoUrl))) { response.status(400).json({ error: 'INVALID_CMS_POST' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const post = await database.$transaction(async (transaction) => {
      if (parsed.data.categoryId && !await transaction.postCategory.findUnique({ where: { id: parsed.data.categoryId }, select: { id: true } })) throw new CmsValidationError('POST_CATEGORY_NOT_FOUND');
      await verifyMediaReferences(transaction, parsed.data.imageUrl);
      const created = await transaction.cmsPost.create({ data: { ...parsed.data, status: ContentStatus.DRAFT } });
      const snapshot = postSnapshot({ ...created, categoryName: null });
      await saveRevision(transaction, 'POST', created.id, snapshot, actor.id);
      await recordAudit(transaction, actor.id, 'website.post.created', 'CmsPost', created.id, { slug: created.slug });
      return created;
    });
    response.status(201).json({ post: mapPost(post) });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CONTENT_SLUG_ALREADY_EXISTS' }); return; }
    if (error instanceof CmsValidationError) { response.status(400).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CMS_POST_CREATE_FAILED' });
  }
});

adminStudioRouter.patch('/posts/:id', requireTrustedMutation, requireCmsAccess(CmsArea.POSTS), async (request, response) => {
  const id = routeId(request.params.id);
  const parsed = postUpdateSchema.safeParse(request.body);
  if (!validId(id) || !parsed.success || (parsed.data.imageUrl && !isSafeAssetUrl(parsed.data.imageUrl)) || (parsed.data.videoUrl && !isSafeAssetUrl(parsed.data.videoUrl))) { response.status(400).json({ error: 'INVALID_CMS_POST_UPDATE' }); return; }
  const actor = currentAdmin(response)!;
  if (parsed.data.status !== undefined && !canAccessCms(actor, CmsArea.POSTS, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.POSTS, access: 'publish' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const post = await database.$transaction(async (transaction) => {
      const existing = await transaction.cmsPost.findUnique({ where: { id }, include: { category: true } });
      if (!existing) return null;
      const data = parsed.data;
      const categoryId = data.categoryId === undefined ? existing.categoryId : data.categoryId;
      if (categoryId && !await transaction.postCategory.findUnique({ where: { id: categoryId }, select: { id: true } })) throw new CmsValidationError('POST_CATEGORY_NOT_FOUND');
      const nextFields = {
        slug: data.slug ?? existing.slug, title: data.title ?? existing.title, excerpt: data.excerpt ?? existing.excerpt, body: data.body ?? existing.body,
        imageUrl: data.imageUrl === undefined ? existing.imageUrl : data.imageUrl, imageAlt: data.imageAlt === undefined ? existing.imageAlt : data.imageAlt,
        categoryId, metaTitle: data.metaTitle === undefined ? existing.metaTitle : data.metaTitle, metaDescription: data.metaDescription === undefined ? existing.metaDescription : data.metaDescription,
      };
      const nextStatus = data.status ?? existing.status;
      const scheduledAt = data.scheduledAt === undefined ? existing.scheduledAt : data.scheduledAt ? new Date(data.scheduledAt) : null;
      if (data.status === ContentStatus.SCHEDULED && (!scheduledAt || scheduledAt <= new Date())) throw new CmsValidationError('CMS_SCHEDULE_TIME_MUST_BE_FUTURE');
      if (data.status === ContentStatus.PUBLISHED && !nextFields.body.trim()) throw new CmsValidationError('CMS_POST_REQUIRES_CONTENT');
      if (nextFields.imageUrl) await verifyMediaReferences(transaction, nextFields.imageUrl);
      let snapshot: Prisma.InputJsonValue | undefined;
      if (data.status === ContentStatus.PUBLISHED) {
        const category = categoryId ? await transaction.postCategory.findUnique({ where: { id: categoryId }, select: { name: true } }) : null;
        snapshot = toInputJson({ ...postSnapshot({ ...existing, ...nextFields, categoryName: category?.name ?? null, status: ContentStatus.PUBLISHED, scheduledAt: null }), status: ContentStatus.PUBLISHED, scheduledAt: null });
        await publishMediaReferences(transaction, nextFields.imageUrl);
      }
      const updated = await transaction.cmsPost.update({ where: { id }, data: {
        ...nextFields,
        ...(data.scheduledAt !== undefined ? { scheduledAt } : {}),
        ...(data.status !== undefined ? {
          status: data.status === ContentStatus.SCHEDULED && existing.status === ContentStatus.PUBLISHED ? ContentStatus.PUBLISHED : data.status,
          ...(data.status === ContentStatus.PUBLISHED ? { scheduledAt: null, publishedAt: new Date(), publishedSlug: nextFields.slug, publishedSnapshot: snapshot } : {}),
          ...((data.status === ContentStatus.DRAFT || data.status === ContentStatus.ARCHIVED) ? { scheduledAt: null } : {}),
        } : {}),
      } });
      const category = categoryId ? await transaction.postCategory.findUnique({ where: { id: categoryId }, select: { name: true } }) : null;
      await saveRevision(transaction, 'POST', updated.id, postSnapshot({ ...updated, categoryName: category?.name ?? null }), actor.id);
      await recordAudit(transaction, actor.id, data.status === ContentStatus.PUBLISHED ? 'website.post.published' : data.status === ContentStatus.SCHEDULED ? 'website.post.scheduled' : data.status === ContentStatus.ARCHIVED ? 'website.post.archived' : data.status === ContentStatus.DRAFT ? 'website.post.unpublished' : 'website.post.updated', 'CmsPost', updated.id, { slug: updated.slug, status: updated.status, scheduledAt: updated.scheduledAt?.toISOString() ?? null });
      return { ...updated, category };
    });
    if (!post) { response.status(404).json({ error: 'CMS_POST_NOT_FOUND' }); return; }
    response.json({ post: mapPost(post) });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CONTENT_SLUG_ALREADY_EXISTS' }); return; }
    if (error instanceof CmsValidationError) { response.status(422).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CMS_POST_UPDATE_FAILED' });
  }
});

adminStudioRouter.post('/posts/:id/duplicate', requireTrustedMutation, requireCmsAccess(CmsArea.POSTS), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(400).json({ error: 'INVALID_CMS_POST' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const post = await database.$transaction(async (transaction) => {
      const source = await transaction.cmsPost.findUnique({ where: { id } });
      if (!source) return null;
      const base = `${source.slug.slice(0, 165)}-copy`;
      let slug = base;
      let suffix = 2;
      while (await transaction.cmsPost.findUnique({ where: { slug }, select: { id: true } })) slug = `${source.slug.slice(0, 165)}-copy-${suffix++}`;
      const created = await transaction.cmsPost.create({ data: { slug, title: `${source.title} — Copy`.slice(0, 180), excerpt: source.excerpt, body: source.body, imageUrl: source.imageUrl, imageAlt: source.imageAlt, categoryId: source.categoryId, metaTitle: source.metaTitle, metaDescription: source.metaDescription, status: ContentStatus.DRAFT } });
      await saveRevision(transaction, 'POST', created.id, postSnapshot({ ...created, categoryName: null }), actor.id);
      await recordAudit(transaction, actor.id, 'website.post.duplicated', 'CmsPost', created.id, { sourceId: source.id, slug: created.slug });
      return created;
    });
    if (!post) { response.status(404).json({ error: 'CMS_POST_NOT_FOUND' }); return; }
    response.status(201).json({ post: mapPost(post) });
  } catch { response.status(503).json({ error: 'CMS_POST_DUPLICATE_FAILED' }); }
});

adminStudioRouter.get('/posts/:id/revisions', requireCmsAccess(CmsArea.POSTS), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(400).json({ error: 'INVALID_CMS_POST' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const revisions = await database.contentRevision.findMany({ where: { entityType: 'POST', entityId: id }, orderBy: { version: 'desc' }, take: 50, include: { createdBy: { select: { fullName: true, email: true } } } });
    response.json({ revisions });
  } catch { response.status(503).json({ error: 'CMS_REVISION_DATA_UNAVAILABLE' }); }
});

adminStudioRouter.post('/posts/:id/restore/:revisionId', requireTrustedMutation, requireCmsAccess(CmsArea.POSTS, 'publish'), async (request, response) => {
  const id = routeId(request.params.id);
  const revisionId = routeId(request.params.revisionId);
  if (!validId(id) || !validId(revisionId)) { response.status(400).json({ error: 'INVALID_CONTENT_REVISION' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const post = await database.$transaction(async (transaction) => {
      const [existing, revision] = await Promise.all([
        transaction.cmsPost.findUnique({ where: { id } }),
        transaction.contentRevision.findFirst({ where: { id: revisionId, entityType: 'POST', entityId: id } }),
      ]);
      if (!existing || !revision || typeof revision.snapshot !== 'object' || revision.snapshot === null || Array.isArray(revision.snapshot)) return null;
      const snapshot = revision.snapshot as Record<string, unknown>;
      const parsed = postFieldsSchema.safeParse({ slug: snapshot.slug, title: snapshot.title, excerpt: snapshot.excerpt, body: snapshot.body, imageUrl: snapshot.imageUrl ?? null, imageAlt: snapshot.imageAlt ?? null, categoryId: snapshot.categoryId ?? null, metaTitle: snapshot.metaTitle ?? null, metaDescription: snapshot.metaDescription ?? null });
      if (!parsed.success) throw new CmsValidationError('CMS_REVISION_INVALID');
      if (parsed.data.categoryId && !await transaction.postCategory.findUnique({ where: { id: parsed.data.categoryId }, select: { id: true } })) throw new CmsValidationError('POST_CATEGORY_NOT_FOUND');
      if (parsed.data.imageUrl) {
        if (!isSafeAssetUrl(parsed.data.imageUrl)) throw new CmsValidationError('CMS_ASSET_URL_NOT_ALLOWED');
        await publishMediaReferences(transaction, parsed.data.imageUrl);
      }
      const category = parsed.data.categoryId ? await transaction.postCategory.findUnique({ where: { id: parsed.data.categoryId }, select: { name: true } }) : null;
      const restorePublished = snapshot.wasPublished === true || snapshot.wasPublished === undefined && snapshot.status === ContentStatus.PUBLISHED;
      const restored = await transaction.cmsPost.update({ where: { id }, data: {
        ...parsed.data, status: restorePublished ? ContentStatus.PUBLISHED : ContentStatus.DRAFT, scheduledAt: null,
        ...(restorePublished ? { publishedSlug: parsed.data.slug, publishedAt: new Date(), publishedSnapshot: toInputJson({ ...postSnapshot({ ...existing, ...parsed.data, categoryName: category?.name ?? null, status: ContentStatus.PUBLISHED, scheduledAt: null }), status: ContentStatus.PUBLISHED, scheduledAt: null }) } : {}),
      } });
      await saveRevision(transaction, 'POST', restored.id, postSnapshot({ ...restored, categoryName: category?.name ?? null }), actor.id);
      await recordAudit(transaction, actor.id, 'website.post.restored', 'CmsPost', restored.id, { revisionId, version: revision.version, slug: restored.slug, status: restored.status });
      return { ...restored, category };
    });
    if (!post) { response.status(404).json({ error: 'CMS_REVISION_NOT_FOUND' }); return; }
    response.json({ post: mapPost(post) });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(409).json({ error: 'CONTENT_SLUG_ALREADY_EXISTS' }); return; }
    if (error instanceof CmsValidationError) { response.status(422).json({ error: error.message }); return; }
    response.status(503).json({ error: 'CMS_REVISION_RESTORE_FAILED' });
  }
});

adminStudioRouter.delete('/posts/:id', requireTrustedMutation, requireCmsAccess(CmsArea.POSTS), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(400).json({ error: 'INVALID_CMS_POST' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const existing = await database.cmsPost.findUnique({ where: { id }, select: { slug: true, status: true } });
    if (!existing) { response.status(404).json({ error: 'CMS_POST_NOT_FOUND' }); return; }
    if ((existing.status === ContentStatus.PUBLISHED || existing.status === ContentStatus.SCHEDULED) && !canAccessCms(actor, CmsArea.POSTS, 'publish')) { response.status(403).json({ error: 'INSUFFICIENT_CMS_PERMISSION', area: CmsArea.POSTS, access: 'publish' }); return; }
    await database.$transaction(async (transaction) => {
      await transaction.cmsPost.delete({ where: { id } });
      await recordAudit(transaction, actor.id, 'website.post.deleted', 'CmsPost', id, { slug: existing.slug, priorStatus: existing.status });
    });
    response.status(204).end();
  } catch { response.status(503).json({ error: 'CMS_POST_DELETE_FAILED' }); }
});

adminStudioRouter.get('/media', requireCmsAccess(CmsArea.MEDIA), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const media = await database.mediaAsset.findMany({ orderBy: { createdAt: 'desc' }, take: 200, select: { id: true, originalName: true, mimeType: true, sizeBytes: true, altText: true, isPublic: true, createdAt: true } });
    response.json({ media: media.map((asset) => ({ ...asset, url: `/api/content/media/${asset.id}` })) });
  } catch { response.status(503).json({ error: 'CMS_MEDIA_DATA_UNAVAILABLE' }); }
});

adminStudioRouter.post('/media', requireTrustedMutation, requireAnyCmsAccess([CmsArea.MEDIA, CmsArea.PARTNERS, CmsArea.LEADERSHIP]), async (request, response) => {
  const rawMime = request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase() || '';
  if (!imageMimeToExtension.has(rawMime)) { response.status(415).json({ error: 'CMS_IMAGE_TYPE_NOT_SUPPORTED' }); return; }
  let buffer: Buffer;
  try { buffer = await readBoundedRequest(request, MAX_IMAGE_BYTES); }
  catch (error) { response.status(error instanceof CmsValidationError ? 413 : 400).json({ error: error instanceof CmsValidationError ? error.message : 'CMS_UPLOAD_INVALID' }); return; }
  const detectedMime = detectImageMime(buffer);
  if (!detectedMime || detectedMime !== rawMime) { response.status(400).json({ error: 'CMS_IMAGE_CONTENT_TYPE_MISMATCH' }); return; }
  const nameHeader = request.header('x-file-name') || 'image';
  const originalName = sanitizeFileName(nameHeader);
  const storageKey = `${randomUUID()}${imageMimeToExtension.get(detectedMime)}`;
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  const path = join(cmsMediaDirectory, storageKey);
  try {
    await mkdir(cmsMediaDirectory, { recursive: true, mode: 0o700 });
    await writeFile(path, buffer, { flag: 'wx', mode: 0o600 });
    const media = await database.$transaction(async (transaction) => {
      const created = await transaction.mediaAsset.create({ data: { storageKey, originalName, mimeType: detectedMime, sizeBytes: buffer.byteLength, uploadedById: actor.id } });
      await recordAudit(transaction, actor.id, 'website.media.uploaded', 'MediaAsset', created.id, { mimeType: detectedMime, sizeBytes: buffer.byteLength });
      return created;
    });
    response.status(201).json({ media: { id: media.id, originalName: media.originalName, mimeType: media.mimeType, sizeBytes: media.sizeBytes, altText: media.altText, isPublic: media.isPublic, createdAt: media.createdAt, url: `/api/content/media/${media.id}` } });
  } catch {
    await unlink(path).catch(() => undefined);
    response.status(503).json({ error: 'CMS_UPLOAD_FAILED' });
  }
});

adminStudioRouter.get('/media/:id/preview', requireAnyCmsAccess([CmsArea.MEDIA, CmsArea.PARTNERS, CmsArea.LEADERSHIP]), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(404).end(); return; }
  const database = getPrisma();
  if (!database) { response.status(503).end(); return; }
  try {
    const media = await database.mediaAsset.findUnique({ where: { id } });
    if (!media) { response.status(404).end(); return; }
    const actor = currentAdmin(response);
    if (!media.isPublic && !canAccessCms(actor, CmsArea.MEDIA, 'edit') && media.uploadedById !== actor?.id) {
      const mediaUrl = `/api/content/media/${id}`;
      const [partnerLogos, teamPortraits] = await Promise.all([
        database.cmsPartner.findMany({ select: { id: true, status: true, publishedAt: true, publishedSnapshot: true } }),
        database.cmsTeamMember.findMany({ select: { id: true, status: true, publishedAt: true, publishedSnapshot: true } }),
      ]);
      const referencedByAuthorizedContent = partnerLogos.some((partner) => publicPartnerReferencesMedia(partner, mediaUrl))
        || teamPortraits.some((member) => publicTeamMemberReferencesMedia(member, mediaUrl));
      if (!referencedByAuthorizedContent) { response.status(404).end(); return; }
    }
    const file = await readFile(join(cmsMediaDirectory, media.storageKey));
    sendImage(response, media.mimeType, file, true);
  } catch { response.status(404).end(); }
});

adminStudioRouter.patch('/media/:id', requireTrustedMutation, requireCmsAccess(CmsArea.MEDIA), async (request, response) => {
  const id = routeId(request.params.id);
  const parsed = z.object({ altText: z.string().trim().max(300).nullable() }).strict().safeParse(request.body);
  if (!validId(id) || !parsed.success) { response.status(400).json({ error: 'INVALID_CMS_MEDIA_UPDATE' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const media = await database.$transaction(async (transaction) => {
      const updated = await transaction.mediaAsset.update({ where: { id }, data: parsed.data });
      await recordAudit(transaction, actor.id, 'website.media.updated', 'MediaAsset', id, { altTextUpdated: true });
      return updated;
    });
    response.json({ media: { id: media.id, altText: media.altText, url: `/api/content/media/${media.id}` } });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') { response.status(404).json({ error: 'CMS_MEDIA_NOT_FOUND' }); return; }
    response.status(503).json({ error: 'CMS_MEDIA_UPDATE_FAILED' });
  }
});

adminStudioRouter.delete('/media/:id', requireTrustedMutation, requireCmsAccess(CmsArea.MEDIA), async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(400).json({ error: 'INVALID_CMS_MEDIA' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    const media = await database.mediaAsset.findUnique({ where: { id } });
    if (!media) { response.status(404).json({ error: 'CMS_MEDIA_NOT_FOUND' }); return; }
    const url = `/api/content/media/${id}`;
    const [pages, posts, partners, teamMembers] = await Promise.all([
      database.contentPage.findMany({ select: { content: true } }),
      database.cmsPost.findMany({ select: { imageUrl: true } }),
      database.cmsPartner.findMany({ select: { logoUrl: true, publishedSnapshot: true } }),
      database.cmsTeamMember.findMany({ select: { portraitUrl: true, publishedSnapshot: true } }),
    ]);
    const used = pages.some((page) => JSON.stringify(page.content).includes(url))
      || posts.some((post) => post.imageUrl === url)
      || partners.some((partner) => partnerReferencesMedia(partner, url))
      || teamMembers.some((member) => teamMemberReferencesMedia(member, url));
    if (used) { response.status(409).json({ error: 'CMS_MEDIA_IN_USE' }); return; }
    await database.$transaction(async (transaction) => {
      await transaction.mediaAsset.delete({ where: { id } });
      await recordAudit(transaction, actor.id, 'website.media.deleted', 'MediaAsset', id, { mimeType: media.mimeType, sizeBytes: media.sizeBytes });
    });
    await unlink(join(cmsMediaDirectory, media.storageKey)).catch(() => undefined);
    response.status(204).end();
  } catch { response.status(503).json({ error: 'CMS_MEDIA_DELETE_FAILED' }); }
});

adminStudioRouter.get('/settings', requireCmsAccess(CmsArea.SETTINGS), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const records = await database.siteSetting.findMany({ where: { key: { in: ['site.announcement', 'site.contactEmail', 'site.newsletterKicker', 'site.newsletterTitle', 'site.newsletterDescription', 'site.newsletterConsent', 'cms.brand', 'cms.navigation', 'cms.announcementBar'] } }, select: { key: true, value: true } });
    const values = Object.fromEntries(records.map((record) => [record.key, record.value]));
    response.json({
      settings: {
        announcement: typeof values['site.announcement'] === 'string' ? values['site.announcement'] : '',
        contactEmail: typeof values['site.contactEmail'] === 'string' ? values['site.contactEmail'] : '',
        newsletterKicker: typeof values['site.newsletterKicker'] === 'string' ? values['site.newsletterKicker'] : '',
        newsletterTitle: typeof values['site.newsletterTitle'] === 'string' ? values['site.newsletterTitle'] : '',
        newsletterDescription: typeof values['site.newsletterDescription'] === 'string' ? values['site.newsletterDescription'] : '',
        newsletterConsent: typeof values['site.newsletterConsent'] === 'string' ? values['site.newsletterConsent'] : '',
      },
      brand: values['cms.brand'] || { palette: 'forest', tagline: '' },
      navigation: values['cms.navigation'] || defaultNavigation,
      announcementBar: resolveAnnouncementBar(values['cms.announcementBar'] ?? null).config,
    });
  } catch { response.status(503).json({ error: 'CMS_SETTINGS_UNAVAILABLE' }); }
});

adminStudioRouter.patch('/settings', requireTrustedMutation, requireCmsAccess(CmsArea.SETTINGS), async (request, response) => {
  const parsed = settingsSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_WEBSITE_SETTINGS' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    await database.$transaction(async (transaction) => {
      const settings = {
        announcement: parsed.data.announcement,
        contactEmail: parsed.data.contactEmail,
        newsletterKicker: parsed.data.newsletterKicker ?? '',
        newsletterTitle: parsed.data.newsletterTitle ?? '',
        newsletterDescription: parsed.data.newsletterDescription ?? '',
        newsletterConsent: parsed.data.newsletterConsent ?? '',
      };
      await upsertSetting(transaction, 'site.announcement', parsed.data.announcement, 'Public announcement message', actor.id);
      await upsertSetting(transaction, 'site.contactEmail', parsed.data.contactEmail, 'Public contact email', actor.id);
      await upsertSetting(transaction, 'site.newsletterKicker', settings.newsletterKicker, 'Newsletter section kicker', actor.id);
      await upsertSetting(transaction, 'site.newsletterTitle', settings.newsletterTitle, 'Newsletter section headline', actor.id);
      await upsertSetting(transaction, 'site.newsletterDescription', settings.newsletterDescription, 'Newsletter section description', actor.id);
      await upsertSetting(transaction, 'site.newsletterConsent', settings.newsletterConsent, 'Newsletter consent text', actor.id);
      await saveRevision(transaction, 'SITE_SETTINGS', 'website', settings, actor.id);
      await recordAudit(transaction, actor.id, 'website.settings.updated', 'SiteSetting', 'website', { keys: ['site.announcement', 'site.contactEmail', 'site.newsletterKicker', 'site.newsletterTitle', 'site.newsletterDescription', 'site.newsletterConsent'] });
    });
    response.json({ settings: parsed.data });
  } catch { response.status(503).json({ error: 'CMS_SETTINGS_UPDATE_FAILED' }); }
});

adminStudioRouter.patch('/announcement-bar', requireTrustedMutation, requireCmsAccess(CmsArea.SETTINGS), async (request, response) => {
  const parsed = announcementBarSchema.safeParse(request.body);
  if (!parsed.success) {
    response.status(400).json({ error: 'INVALID_ANNOUNCEMENT_BAR', fields: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
    return;
  }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    await database.$transaction(async (transaction) => {
      await upsertSetting(transaction, 'cms.announcementBar', parsed.data, 'Animated announcement bar configuration', actor.id);
      await saveRevision(transaction, 'SITE_SETTINGS', 'announcement-bar', parsed.data, actor.id);
      await recordAudit(transaction, actor.id, 'website.announcement_bar.updated', 'SiteSetting', 'cms.announcementBar', {
        enabled: parsed.data.enabled,
        messageCount: parsed.data.messages.length,
        ctaEnabled: parsed.data.ctaEnabled,
        startsAt: parsed.data.startsAt,
        endsAt: parsed.data.endsAt,
      });
    });
    response.json({ announcementBar: resolveAnnouncementBar(parsed.data).config });
  } catch { response.status(503).json({ error: 'ANNOUNCEMENT_BAR_UPDATE_FAILED' }); }
});

adminStudioRouter.get('/brand', requireCmsAccess(CmsArea.BRAND), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const record = await database.siteSetting.findUnique({ where: { key: 'cms.brand' }, select: { value: true } });
    response.json({ brand: record?.value && typeof record.value === 'object' ? record.value : { palette: 'forest', tagline: '' } });
  } catch { response.status(503).json({ error: 'CMS_BRAND_UNAVAILABLE' }); }
});

adminStudioRouter.patch('/brand', requireTrustedMutation, requireCmsAccess(CmsArea.BRAND), async (request, response) => {
  const parsed = brandSchema.safeParse(request.body);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_BRAND_SETTINGS' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    await database.$transaction(async (transaction) => {
      await upsertSetting(transaction, 'cms.brand', parsed.data, 'Approved website palette and brand tagline', actor.id);
      await saveRevision(transaction, 'BRAND', 'website', parsed.data, actor.id);
      await recordAudit(transaction, actor.id, 'website.brand.updated', 'SiteSetting', 'cms.brand', { palette: parsed.data.palette });
    });
    response.json({ brand: parsed.data });
  } catch { response.status(503).json({ error: 'CMS_BRAND_UPDATE_FAILED' }); }
});

adminStudioRouter.get('/navigation', requireCmsAccess(CmsArea.NAVIGATION), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  try {
    const record = await database.siteSetting.findUnique({ where: { key: 'cms.navigation' }, select: { value: true } });
    response.json({ navigation: record?.value && typeof record.value === 'object' ? record.value : defaultNavigation });
  } catch { response.status(503).json({ error: 'CMS_NAVIGATION_UNAVAILABLE' }); }
});

adminStudioRouter.patch('/navigation', requireTrustedMutation, requireCmsAccess(CmsArea.NAVIGATION), async (request, response) => {
  const parsed = navigationSchema.safeParse(request.body);
  if (!parsed.success || [...parsed.data.main, ...parsed.data.footer].some((group) => group.links.some((link) => !isSafeLink(link.href)))) { response.status(400).json({ error: 'INVALID_WEBSITE_NAVIGATION' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const actor = currentAdmin(response)!;
  try {
    await database.$transaction(async (transaction) => {
      await upsertSetting(transaction, 'cms.navigation', parsed.data, 'Approved public navigation and footer links', actor.id);
      await saveRevision(transaction, 'NAVIGATION', 'website', parsed.data, actor.id);
      await recordAudit(transaction, actor.id, 'website.navigation.updated', 'SiteSetting', 'cms.navigation', { mainGroupCount: parsed.data.main.length, footerGroupCount: parsed.data.footer.length });
    });
    response.json({ navigation: parsed.data });
  } catch { response.status(503).json({ error: 'CMS_NAVIGATION_UPDATE_FAILED' }); }
});

adminStudioRouter.get('/settings/revisions/:type', requireCmsAccess(CmsArea.SETTINGS), async (request, response) => {
  const type = routeId(request.params.type);
  if (!['SITE_SETTINGS', 'BRAND', 'NAVIGATION'].includes(type)) { response.status(400).json({ error: 'INVALID_WEBSITE_REVISION_TYPE' }); return; }
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'CMS_SERVICE_UNAVAILABLE' }); return; }
  const entityType = type;
  try {
    const revisions = await database.contentRevision.findMany({ where: { entityType, entityId: 'website' }, orderBy: { version: 'desc' }, take: 50, include: { createdBy: { select: { fullName: true, email: true } } } });
    response.json({ revisions });
  } catch { response.status(503).json({ error: 'CMS_REVISION_DATA_UNAVAILABLE' }); }
});

publicStudioRouter.get('/partners', async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.json({ showcase: defaultShowcaseContent, partners: [] }); return; }
  try {
    const showcase = await database.cmsPartnerShowcase.findUnique({ where: { id: 'homepage' } });
    if (!showcase || showcase.status !== ContentStatus.PUBLISHED || !showcase.publishedSnapshot || typeof showcase.publishedSnapshot !== 'object' || Array.isArray(showcase.publishedSnapshot)) {
      response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      response.json({ showcase: null, partners: [] });
      return;
    }
    const parsedShowcase = showcaseContentSchema.safeParse(showcase.publishedSnapshot);
    if (!parsedShowcase.success) { response.status(503).json({ error: 'PUBLIC_PARTNER_SHOWCASE_INVALID' }); return; }
    const now = new Date();
    const rows = await database.cmsPartner.findMany({ where: { status: ContentStatus.PUBLISHED, publishedAt: { not: null, lte: now } }, select: { id: true, status: true, publishedAt: true, publishedSnapshot: true } });
    const partners = publicPartnerRecords(rows, now);
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ showcase: parsedShowcase.data, partners });
  } catch { response.status(503).json({ error: 'PUBLIC_PARTNER_SHOWCASE_UNAVAILABLE' }); }
});

publicStudioRouter.get('/impact', async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.json({ metrics: [], reports: [] }); return; }
  try {
    const [metrics, reports] = await Promise.all([
      database.impactMetric.findMany({
        where: { status: ContentStatus.PUBLISHED, verifiedAt: { not: null } },
        select: { key: true, label: true, value: true, unit: true, periodStart: true, periodEnd: true, sourceReference: true, verifiedAt: true, status: true },
      }),
      database.financialReport.findMany({
        where: { status: ContentStatus.PUBLISHED, reviewedAt: { not: null }, publishedAt: { not: null } },
        select: { id: true, title: true, reportingYear: true, fileUrl: true, reviewedAt: true, publishedAt: true, status: true },
      }),
    ]);
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ metrics: publicImpactMetrics(metrics), reports: publicImpactReports(reports) });
  } catch { response.status(503).json({ error: 'PUBLIC_IMPACT_UNAVAILABLE' }); }
});

publicStudioRouter.get('/events', async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.json({ events: [] }); return; }
  try {
    const events = await database.event.findMany({
      where: { status: ContentStatus.PUBLISHED },
      select: { slug: true, title: true, summary: true, description: true, location: true, address: true, startsAt: true, endsAt: true, timezone: true, meetingUrl: true, featuredOnHomepage: true, registrationUrl: true, imageUrl: true, publishedAt: true, status: true },
    });
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ events: publicEvents(events) });
  } catch { response.status(503).json({ error: 'PUBLIC_EVENTS_UNAVAILABLE' }); }
});

publicStudioRouter.get('/events/:slug', async (request, response) => {
  const slug = routeId(request.params.slug);
  const database = getPrisma();
  if (!database) { response.status(404).json({ error: 'EVENT_NOT_FOUND' }); return; }
  try {
    const event = await database.event.findFirst({ where: { slug, status: ContentStatus.PUBLISHED } });
    if (!event) { response.status(404).json({ error: 'EVENT_NOT_FOUND' }); return; }
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ event: publicEvents([event])[0] ?? null });
  } catch { response.status(503).json({ error: 'PUBLIC_EVENTS_UNAVAILABLE' }); }
});

publicStudioRouter.get('/projects', async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.json({ projects: [] }); return; }
  try {
    const projects = await database.project.findMany({
      where: { status: ContentStatus.PUBLISHED },
      orderBy: { publishedAt: 'desc' },
      select: { slug: true, title: true, summary: true, description: true, location: true, participants: true, timeframe: true, partners: true, measurement: true, imageUrl: true, publishedAt: true, status: true },
    });
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ projects: publicProjects(projects) });
  } catch { response.status(503).json({ error: 'PUBLIC_PROJECTS_UNAVAILABLE' }); }
});

publicStudioRouter.get('/projects/:slug', async (request, response) => {
  const slug = routeId(request.params.slug);
  const database = getPrisma();
  if (!database) { response.status(404).json({ error: 'PROJECT_NOT_FOUND' }); return; }
  try {
    const project = await database.project.findFirst({ where: { slug, status: ContentStatus.PUBLISHED } });
    if (!project) { response.status(404).json({ error: 'PROJECT_NOT_FOUND' }); return; }
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ project: publicProjects([project])[0] ?? null });
  } catch { response.status(503).json({ error: 'PUBLIC_PROJECTS_UNAVAILABLE' }); }
});

publicStudioRouter.get('/gallery', async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.json({ images: [] }); return; }
  try {
    const images = await database.galleryImage.findMany({
      where: { status: ContentStatus.PUBLISHED, consentVerifiedAt: { not: null } },
      select: { id: true, imageUrl: true, altText: true, caption: true, sortOrder: true, consentVerifiedAt: true, status: true },
    });
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ images: publicGalleryImages(images) });
  } catch { response.status(503).json({ error: 'PUBLIC_GALLERY_UNAVAILABLE' }); }
});

publicStudioRouter.get('/leadership', async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.json({ showcase: defaultLeadershipShowcaseContent, categories: defaultLeadershipCategories, members: [] }); return; }
  try {
    const now = new Date();
    const [showcase, rows, categories] = await Promise.all([
      database.cmsLeadershipShowcase.findUnique({ where: { id: 'homepage' } }),
      database.cmsTeamMember.findMany({ where: { status: ContentStatus.PUBLISHED, publishedAt: { not: null, lte: now } }, select: { id: true, status: true, publishedAt: true, publishedSnapshot: true } }),
      database.cmsLeadershipCategory.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { slug: true, name: true, description: true, sortOrder: true } }),
    ]);
    let publishedShowcase: LeadershipShowcaseContent | null = null;
    if (showcase?.status === ContentStatus.PUBLISHED && showcase.publishedSnapshot) {
      const parsed = leadershipShowcaseContentSchema.safeParse(showcase.publishedSnapshot);
      if (!parsed.success) { response.status(503).json({ error: 'PUBLIC_LEADERSHIP_SHOWCASE_INVALID' }); return; }
      publishedShowcase = parsed.data;
    }
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ showcase: publishedShowcase, categories, members: publicTeamMembers(rows, now).map(toPublicTeamProfile) });
  } catch { response.status(503).json({ error: 'PUBLIC_LEADERSHIP_UNAVAILABLE' }); }
});

publicStudioRouter.get('/leadership/:slug', async (request, response) => {
  const slug = routeId(request.params.slug);
  if (!slugPattern.test(slug)) { response.status(404).end(); return; }
  const database = getPrisma();
  if (!database) { response.status(404).end(); return; }
  try {
    const row = await database.cmsTeamMember.findUnique({ where: { slug }, select: { id: true, status: true, publishedAt: true, publishedSnapshot: true } });
    const member = row ? publicTeamMembers([row]).map(toPublicTeamProfile)[0] : null;
    if (!member) { response.status(404).end(); return; }
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ member });
  } catch { response.status(503).json({ error: 'PUBLIC_LEADERSHIP_PROFILE_UNAVAILABLE' }); }
});

publicStudioRouter.get('/posts', async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.json({ posts: [] }); return; }
  try {
    const posts = await database.cmsPost.findMany({ where: { status: ContentStatus.PUBLISHED, publishedAt: { not: null, lte: new Date() }, publishedSlug: { not: null } }, orderBy: { publishedAt: 'desc' }, take: 50, select: { publishedSlug: true, publishedSnapshot: true, publishedAt: true } });
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ posts: posts.flatMap((post) => post.publishedSnapshot && typeof post.publishedSnapshot === 'object' && !Array.isArray(post.publishedSnapshot) ? [{ ...(post.publishedSnapshot as Record<string, unknown>), slug: post.publishedSlug, publishedAt: post.publishedAt }] : []) });
  } catch { response.status(503).json({ error: 'PUBLIC_CONTENT_UNAVAILABLE' }); }
});

publicStudioRouter.get('/posts/:slug', async (request, response) => {
  const slug = routeId(request.params.slug);
  if (!slugPattern.test(slug)) { response.status(404).end(); return; }
  const database = getPrisma();
  if (!database) { response.status(404).end(); return; }
  try {
    const post = await database.cmsPost.findFirst({ where: { status: ContentStatus.PUBLISHED, publishedAt: { not: null, lte: new Date() }, OR: [{ publishedSlug: slug }, { publishedSlug: null, slug }] }, select: { slug: true, publishedSlug: true, publishedSnapshot: true, title: true, excerpt: true, body: true, imageUrl: true, imageAlt: true, videoUrl: true, sortOrder: true, showOnHomepage: true, metaTitle: true, metaDescription: true, publishedAt: true } });
    if (!post) { response.status(404).end(); return; }
    const snapshot = post.publishedSnapshot && typeof post.publishedSnapshot === 'object' && !Array.isArray(post.publishedSnapshot) ? post.publishedSnapshot as Record<string, unknown> : null;
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ post: {
      slug: typeof snapshot?.slug === 'string' ? snapshot.slug : post.publishedSlug || post.slug,
      title: typeof snapshot?.title === 'string' ? snapshot.title : post.title,
      excerpt: typeof snapshot?.excerpt === 'string' ? snapshot.excerpt : post.excerpt,
      body: typeof snapshot?.body === 'string' ? snapshot.body : post.body,
      imageUrl: typeof snapshot?.imageUrl === 'string' ? snapshot.imageUrl : post.imageUrl,
      imageAlt: typeof snapshot?.imageAlt === 'string' ? snapshot.imageAlt : post.imageAlt,
      videoUrl: typeof snapshot?.videoUrl === 'string' ? snapshot.videoUrl : post.videoUrl,
      sortOrder: typeof snapshot?.sortOrder === 'number' ? snapshot.sortOrder : post.sortOrder,
      showOnHomepage: typeof snapshot?.showOnHomepage === 'boolean' ? snapshot.showOnHomepage : post.showOnHomepage,
      categoryName: typeof snapshot?.categoryName === 'string' ? snapshot.categoryName : null,
      metaTitle: typeof snapshot?.metaTitle === 'string' ? snapshot.metaTitle : post.metaTitle,
      metaDescription: typeof snapshot?.metaDescription === 'string' ? snapshot.metaDescription : post.metaDescription,
      publishedAt: post.publishedAt,
    } });
  } catch { response.status(503).json({ error: 'PUBLIC_CONTENT_UNAVAILABLE' }); }
});

publicStudioRouter.get('/media/:id', async (request, response) => {
  const id = routeId(request.params.id);
  if (!validId(id)) { response.status(404).end(); return; }
  const database = getPrisma();
  if (!database) { response.status(404).end(); return; }
  try {
    const media = await database.mediaAsset.findFirst({ where: { id, isPublic: true }, select: { storageKey: true, mimeType: true } });
    if (!media) { response.status(404).end(); return; }
    const file = await readFile(join(cmsMediaDirectory, media.storageKey));
    sendImage(response, media.mimeType, file, false);
  } catch { response.status(404).end(); }
});

export async function publishDueWebsiteContent(now = new Date()) {
  const database = getPrisma();
  if (!database) return;
  const duePages = await database.contentPage.findMany({ where: { scheduledAt: { lte: now }, status: { in: [ContentStatus.SCHEDULED, ContentStatus.PUBLISHED] } }, select: { id: true } }).catch(() => []);
  for (const item of duePages) {
    await database.$transaction(async (transaction) => {
      const current = await transaction.contentPage.findUnique({ where: { id: item.id } });
      if (!current || !current.scheduledAt || current.scheduledAt > now || (current.status !== ContentStatus.SCHEDULED && current.status !== ContentStatus.PUBLISHED)) return;
      const publishedSnapshot = { slug: current.slug, title: current.title, content: current.content, metaTitle: current.metaTitle, metaDescription: current.metaDescription };
      const claimed = await transaction.contentPage.updateMany({ where: { id: item.id, scheduledAt: { lte: now }, status: current.status }, data: { scheduledAt: null, status: ContentStatus.PUBLISHED, publishedAt: now, publishedSlug: current.slug, publishedSnapshot: toInputJson(publishedSnapshot) } });
      if (claimed.count !== 1) return;
      await publishMediaReferences(transaction, current.content);
      await saveRevision(transaction, 'PAGE', current.id, pageSnapshot({ ...current, status: ContentStatus.PUBLISHED, scheduledAt: null, publishedSlug: current.slug, publishedSnapshot }), null);
      await recordAudit(transaction, null, 'website.page.scheduled_published', 'ContentPage', current.id, { slug: current.slug });
    }).catch(() => undefined);
  }
  const duePosts = await database.cmsPost.findMany({ where: { scheduledAt: { lte: now }, status: { in: [ContentStatus.SCHEDULED, ContentStatus.PUBLISHED] } }, select: { id: true } }).catch(() => []);
  for (const item of duePosts) {
    await database.$transaction(async (transaction) => {
      const current = await transaction.cmsPost.findUnique({ where: { id: item.id }, include: { category: true } });
      if (!current || !current.scheduledAt || current.scheduledAt > now || (current.status !== ContentStatus.SCHEDULED && current.status !== ContentStatus.PUBLISHED)) return;
      const publishedSnapshot = { ...postSnapshot({ ...current, categoryName: current.category?.name ?? null, status: ContentStatus.PUBLISHED, scheduledAt: null }), status: ContentStatus.PUBLISHED, scheduledAt: null, wasPublished: true };
      const claimed = await transaction.cmsPost.updateMany({ where: { id: item.id, scheduledAt: { lte: now }, status: current.status }, data: { scheduledAt: null, status: ContentStatus.PUBLISHED, publishedAt: now, publishedSlug: current.slug, publishedSnapshot: toInputJson(publishedSnapshot) } });
      if (claimed.count !== 1) return;
      await publishMediaReferences(transaction, current.imageUrl);
      await saveRevision(transaction, 'POST', current.id, postSnapshot({ ...current, categoryName: current.category?.name ?? null, status: ContentStatus.PUBLISHED, scheduledAt: null, publishedSlug: current.slug, publishedSnapshot: publishedSnapshot as Prisma.JsonValue }), null);
      await recordAudit(transaction, null, 'website.post.scheduled_published', 'CmsPost', current.id, { slug: current.slug });
    }).catch(() => undefined);
  }
  const dueEvents = await database.event.findMany({ where: { scheduledAt: { lte: now }, status: ContentStatus.SCHEDULED }, select: { id: true } }).catch(() => []);
  for (const item of dueEvents) {
    await database.$transaction(async (transaction) => {
      const current = await transaction.event.findUnique({ where: { id: item.id } });
      if (!current || !current.scheduledAt || current.scheduledAt > now || current.status !== ContentStatus.SCHEDULED) return;
      // Never publish a notice whose event has already ended; return it to drafts instead.
      const expired = eventHasEnded(current.startsAt, current.endsAt, now.getTime());
      const claimed = await transaction.event.updateMany({
        where: { id: item.id, scheduledAt: { lte: now }, status: ContentStatus.SCHEDULED },
        data: expired
          ? { scheduledAt: null, status: ContentStatus.DRAFT }
          : { scheduledAt: null, status: ContentStatus.PUBLISHED, publishedAt: now },
      });
      if (claimed.count !== 1) return;
      await saveRevision(transaction, 'EVENT', current.id, { slug: current.slug, title: current.title, startsAt: current.startsAt.toISOString(), timezone: current.timezone, featuredOnHomepage: current.featuredOnHomepage, status: expired ? ContentStatus.DRAFT : ContentStatus.PUBLISHED, scheduledAt: null }, null);
      await recordAudit(transaction, null, expired ? 'website.event.schedule_missed' : 'website.event.scheduled_published', 'Event', current.id, { slug: current.slug });
    }).catch(() => undefined);
  }
}

async function upsertSetting(transaction: Prisma.TransactionClient, key: string, value: unknown, description: string, actorId: string) {
  await transaction.siteSetting.upsert({ where: { key }, create: { key, value: toInputJson(value), description, updatedById: actorId }, update: { value: toInputJson(value), description, updatedById: actorId } });
}

async function readBoundedRequest(request: Request, limit: number) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const part of request) {
    const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part);
    size += chunk.byteLength;
    if (size > limit) throw new CmsValidationError('CMS_IMAGE_TOO_LARGE');
    chunks.push(chunk);
  }
  if (!size) throw new CmsValidationError('CMS_IMAGE_EMPTY');
  return Buffer.concat(chunks, size);
}

function detectImageMime(buffer: Buffer) {
  if (buffer.byteLength >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.byteLength >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (buffer.byteLength >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function sanitizeFileName(value: string) {
  const raw = basename(value.replaceAll('\\', '/')).normalize('NFKC').replace(/[\r\n\u0000-\u001f\u007f]/g, '').replace(/[^\p{L}\p{N} ._()-]/gu, '').trim();
  const ext = extname(raw).toLowerCase();
  const validExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '';
  const stem = raw.slice(0, Math.max(1, raw.length - ext.length)).slice(0, 150).trim() || 'image';
  return `${stem}${validExt}`.slice(0, 180);
}

function sendImage(response: Response, mimeType: string, file: Buffer, privatePreview: boolean) {
  if (!imageMimeToExtension.has(mimeType)) { response.status(404).end(); return; }
  response.setHeader('Content-Type', mimeType);
  response.setHeader('Content-Length', file.byteLength);
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  response.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  response.setHeader('Cache-Control', privatePreview ? 'private, no-store' : 'public, max-age=31536000, immutable');
  response.setHeader('Content-Disposition', 'inline; filename="evfc-media"');
  response.status(200).end(file);
}

function isPublishablePage(content: { introduction?: string; sections?: { heading?: string; body?: string }[] }) {
  return Boolean(content.introduction?.trim() || content.sections?.some((section) => section.heading?.trim() || section.body?.trim()));
}

function decodeSetting(value: Prisma.JsonValue | undefined) { return value && typeof value === 'object' ? value : null; }

const defaultNavigation = {
  main: [
    { title: 'About', links: [{ label: 'About EVFC', href: '/about' }, { label: 'Mission & vision', href: '/mission' }, { label: 'Leadership & team', href: '/leadership' }, { label: 'Contact', href: '/contact' }, { label: 'FAQ', href: '/faq' }] },
    { title: 'Our work', links: [{ label: 'What we do', href: '/what-we-do' }, { label: 'Projects', href: '/projects' }, { label: 'Campaigns', href: '/campaigns' }, { label: 'Our impact', href: '/impact' }, { label: 'Gallery', href: '/gallery' }] },
    { title: 'Stories', links: [{ label: 'Stories of hope', href: '/stories' }, { label: 'Reviews', href: '/reviews' }, { label: 'News & articles', href: '/news' }, { label: 'Events', href: '/events' }] },
    { title: 'Get involved', links: [{ label: 'Volunteer', href: '/volunteer' }, { label: 'Become a partner', href: '/partners' }, { label: 'Fundraise for EVFC', href: '/fundraise' }] },
  ],
  footer: [
    { title: 'ABOUT & ACCOUNTABILITY', links: [{ label: 'About EVFC', href: '/about' }, { label: 'Mission & vision', href: '/mission' }, { label: 'Leadership & team', href: '/leadership' }, { label: 'Our impact', href: '/impact' }, { label: 'Contact us', href: '/contact' }, { label: 'FAQ', href: '/faq' }, { label: 'Safeguarding', href: '/safeguarding' }, { label: 'Privacy policy', href: '/privacy' }] },
    { title: 'OUR WORK', links: [{ label: 'What we do', href: '/what-we-do' }, { label: 'Projects', href: '/projects' }, { label: 'Campaigns', href: '/campaigns' }, { label: 'Stories', href: '/stories' }, { label: 'Reviews', href: '/reviews' }, { label: 'News & articles', href: '/news' }, { label: 'Gallery', href: '/gallery' }] },
    { title: 'TAKE PART', links: [{ label: 'Donate', href: '/donate' }, { label: 'Volunteer', href: '/volunteer' }, { label: 'Become a partner', href: '/partners' }, { label: 'Fundraise for EVFC', href: '/fundraise' }] },
  ],
};

publicStudioRouter.get('/settings', async (_request, response) => {
  const database = getPrisma();
  if (!database) {
    const announcement = resolveAnnouncementBar(null);
    response.json({
      settings: {
        contactEmail: 'ngo@elegantcharity.org',
        announcementBar: { ...announcement.config, effectiveEnabled: announcement.effectiveEnabled },
      },
    });
    return;
  }
  try {
    const records = await database.siteSetting.findMany({ where: { key: { in: ['site.announcement', 'site.contactEmail', 'site.newsletterKicker', 'site.newsletterTitle', 'site.newsletterDescription', 'site.newsletterConsent', 'cms.brand', 'cms.navigation', 'cms.announcementBar'] } }, select: { key: true, value: true } });
    const values = Object.fromEntries(records.map((record) => [record.key, record.value]));
    const navigation = decodeSetting(values['cms.navigation'] as Prisma.JsonValue | undefined) || defaultNavigation;
    const brand = decodeSetting(values['cms.brand'] as Prisma.JsonValue | undefined) || { palette: 'forest', tagline: '' };
    const announcement = resolveAnnouncementBar(values['cms.announcementBar'] ?? null);
    response.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    response.json({ settings: {
      announcement: typeof values['site.announcement'] === 'string' ? values['site.announcement'] : '',
      contactEmail: typeof values['site.contactEmail'] === 'string' && values['site.contactEmail'].trim() ? values['site.contactEmail'] : 'ngo@elegantcharity.org',
      newsletterKicker: typeof values['site.newsletterKicker'] === 'string' ? values['site.newsletterKicker'] : '',
      newsletterTitle: typeof values['site.newsletterTitle'] === 'string' ? values['site.newsletterTitle'] : '',
      newsletterDescription: typeof values['site.newsletterDescription'] === 'string' ? values['site.newsletterDescription'] : '',
      newsletterConsent: typeof values['site.newsletterConsent'] === 'string' ? values['site.newsletterConsent'] : '',
      brand,
      navigation,
      announcementBar: { ...announcement.config, effectiveEnabled: announcement.effectiveEnabled },
    } });
  } catch { response.status(503).json({ error: 'PUBLIC_SETTINGS_UNAVAILABLE' }); }
});

class CmsValidationError extends Error {}
