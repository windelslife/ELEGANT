import { CmsArea, ContentStatus } from '@prisma/client';

export type CmsPermissionGrant = { area: CmsArea; canEdit: boolean; canPublish: boolean };
export type CmsPermissionActor = { role: string; cmsPermissions?: readonly CmsPermissionGrant[] };
export type CmsAccess = 'edit' | 'publish';

export function cmsPermissionAllows(actor: CmsPermissionActor | undefined, area: CmsArea, access: CmsAccess) {
  if (!actor) return false;
  if (actor.role === 'SUPER_ADMIN') return true;
  const grant = actor.cmsPermissions?.find((item) => item.area === area);
  return access === 'publish' ? grant?.canPublish === true : grant?.canEdit === true || grant?.canPublish === true;
}

export function storyIsReviewed(factsVerifiedAt: Date | null | undefined, consentVerifiedAt: Date | null | undefined) {
  return factsVerifiedAt instanceof Date && consentVerifiedAt instanceof Date;
}

export type StoryRevisionSource = {
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  imageUrl: string | null;
  imageAlt: string | null;
  status: ContentStatus;
  factsVerifiedAt: Date | null;
  consentVerifiedAt: Date | null;
  metaTitle: string | null;
  metaDescription: string | null;
  scheduledAt: Date | null;
  publishedAt: Date | null;
};

export function storyRevisionSnapshot(story: StoryRevisionSource) {
  return {
    slug: story.slug,
    title: story.title,
    excerpt: story.excerpt,
    body: story.body,
    imageUrl: story.imageUrl,
    imageAlt: story.imageAlt,
    status: story.status,
    factsVerifiedAt: story.factsVerifiedAt?.toISOString() ?? null,
    consentVerifiedAt: story.consentVerifiedAt?.toISOString() ?? null,
    metaTitle: story.metaTitle,
    metaDescription: story.metaDescription,
    scheduledAt: story.scheduledAt?.toISOString() ?? null,
    wasPublished: story.status === ContentStatus.PUBLISHED && story.publishedAt !== null,
  };
}

export function storyRevisionWasPublished(snapshot: Record<string, unknown>) {
  return snapshot.wasPublished === true || (snapshot.wasPublished === undefined && snapshot.status === ContentStatus.PUBLISHED);
}
