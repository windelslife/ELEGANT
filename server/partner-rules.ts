import { z } from 'zod';

export const partnerContentSchema = z.object({
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).nullable(),
  websiteUrl: z.string().trim().url().max(1000).nullable(),
  logoUrl: z.string().trim().max(1000).nullable(),
  sortOrder: z.number().int().min(0).max(10000),
  isEnabled: z.boolean(),
  showOnHomepage: z.boolean(),
}).strict();

export const showcaseContentSchema = z.object({
  eyebrow: z.string().trim().min(2).max(80),
  headline: z.string().trim().min(3).max(180),
  description: z.string().trim().min(1).max(1200),
  direction: z.enum(['LEFT', 'RIGHT']),
  speedSeconds: z.number().int().min(12).max(80),
  layout: z.enum(['CAROUSEL', 'GRID']),
}).strict();

export type PartnerContent = z.infer<typeof partnerContentSchema>;
export type PartnerShowcaseContent = z.infer<typeof showcaseContentSchema>;
export type PublicPartnerRecord = {
  id: string;
  status: string;
  publishedAt: Date | null;
  publishedSnapshot: unknown;
};

export function isSafePartnerLogoUrl(value: string | null | undefined) {
  if (!value) return true;
  if (/^\/api\/content\/media\/[a-z0-9]{20,32}$/i.test(value)) return true;
  // Same-origin static image shipped with the site (e.g. /images/partner-logo.png).
  if (/^\/(?!\/)[a-z0-9\-._~%\/]+\.(jpe?g|png|webp|gif|avif|svg)(\?[a-z0-9\-._~%&=+]*)?$/i.test(value) && !value.includes('..')) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

export function isSafePartnerWebsiteUrl(value: string | null | undefined) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

export function partnerPublicContent(partner: PartnerContent): PartnerContent {
  return {
    name: partner.name,
    description: partner.description,
    websiteUrl: partner.websiteUrl,
    logoUrl: partner.logoUrl,
    sortOrder: partner.sortOrder,
    isEnabled: partner.isEnabled,
    showOnHomepage: partner.showOnHomepage,
  };
}

export function samePublishedPartner(partner: PartnerContent & { publishedSnapshot: unknown }) {
  const published = partnerContentSchema.safeParse(partner.publishedSnapshot);
  return published.success && JSON.stringify(published.data) === JSON.stringify(partnerPublicContent(partner));
}

export type PartnerShowcaseFields = { eyebrow: string; headline: string; description: string; direction: string; speedSeconds: number; layout: string };

export function showcasePublicContent(showcase: PartnerShowcaseFields): PartnerShowcaseFields {
  return {
    eyebrow: showcase.eyebrow,
    headline: showcase.headline,
    description: showcase.description,
    direction: showcase.direction,
    speedSeconds: showcase.speedSeconds,
    layout: showcase.layout,
  };
}

export function samePublishedShowcase(showcase: PartnerShowcaseFields & { publishedSnapshot: unknown }) {
  const published = showcaseContentSchema.safeParse(showcase.publishedSnapshot);
  return published.success && JSON.stringify(published.data) === JSON.stringify(showcasePublicContent(showcase));
}

export function publicPartnerRecords(records: PublicPartnerRecord[], now = new Date()) {
  return records.flatMap((record) => {
    if (record.status !== 'PUBLISHED' || !record.publishedAt || record.publishedAt > now) return [];
    const parsed = partnerContentSchema.safeParse(record.publishedSnapshot);
    if (!parsed.success || !parsed.data.isEnabled || !parsed.data.showOnHomepage || !parsed.data.logoUrl) return [];
    if (!isSafePartnerLogoUrl(parsed.data.logoUrl) || !isSafePartnerWebsiteUrl(parsed.data.websiteUrl)) return [];
    return [{ id: record.id, ...parsed.data }];
  }).sort((left, right) => left.sortOrder - right.sortOrder || left.id.localeCompare(right.id));
}

export function publicPartnerReferencesMedia(record: PublicPartnerRecord, url: string, now = new Date()) {
  return publicPartnerRecords([record], now).some((partner) => partner.logoUrl === url);
}
