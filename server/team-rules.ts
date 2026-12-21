import { z } from 'zod';

const slugSchema = z.string().trim().min(1).max(180).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const optionalDetails = z.string().trim().max(5000).nullable();
const socialLinkSchema = z.object({
  label: z.string().trim().min(1).max(40),
  url: z.string().trim().url().max(1000),
}).strict();

export const teamMemberContentSchema = z.object({
  slug: slugSchema,
  fullName: z.string().trim().min(2).max(160),
  title: z.string().trim().min(2).max(180),
  category: z.string().trim().min(2).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  categoryName: z.string().trim().min(2).max(120),
  categoryOrder: z.number().int().min(0).max(10000),
  department: z.string().trim().max(120).nullable(),
  summary: z.string().trim().min(10).max(500),
  biography: z.string().trim().min(20).max(8000),
  portraitUrl: z.string().trim().max(1000).nullable(),
  qualifications: optionalDetails,
  experience: optionalDetails,
  responsibilities: optionalDetails,
  expertise: optionalDetails,
  achievements: optionalDetails,
  linkedinUrl: z.string().trim().url().max(1000).nullable(),
  publicEmail: z.string().trim().email().max(254).nullable(),
  socialLinks: z.array(socialLinkSchema).max(8).default([]),
  sortOrder: z.number().int().min(0).max(10000),
  isEnabled: z.boolean(),
  featuredOnHomepage: z.boolean(),
}).strict();

export const leadershipShowcaseContentSchema = z.object({
  eyebrow: z.string().trim().min(2).max(80),
  headline: z.string().trim().min(3).max(180),
  description: z.string().trim().min(1).max(1200),
  direction: z.enum(['LEFT', 'RIGHT']),
  speedSeconds: z.number().int().min(12).max(80),
}).strict();

export type TeamMemberContent = z.infer<typeof teamMemberContentSchema>;
export type LeadershipShowcaseContent = z.infer<typeof leadershipShowcaseContentSchema>;
export type PublishedTeamRecord = {
  id: string;
  status: string;
  publishedAt: Date | null;
  publishedSnapshot: unknown;
};

export function isSafeTeamPortraitUrl(value: string | null | undefined) {
  if (!value) return true;
  if (/^\/api\/content\/media\/[a-z0-9]{20,32}$/i.test(value)) return true;
  // Same-origin static image shipped with the site (e.g. /images/founder.jpg).
  if (/^\/(?!\/)[a-z0-9\-._~%\/]+\.(jpe?g|png|webp|gif|avif)(\?[a-z0-9\-._~%&=+]*)?$/i.test(value) && !value.includes('..')) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

export function isSafeLinkedInUrl(value: string | null | undefined) {
  if (!value) return true;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    return url.protocol === 'https:' && !url.username && !url.password
      && (host === 'linkedin.com' || host.endsWith('.linkedin.com'));
  } catch { return false; }
}

export function isSafeSocialLink(value: string | null | undefined) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

export function teamMemberPublicContent(member: TeamMemberContent): TeamMemberContent {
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
    sortOrder: member.sortOrder,
    isEnabled: member.isEnabled,
    featuredOnHomepage: member.featuredOnHomepage,
  };
}

export function samePublishedTeamMember(member: unknown) {
  if (!member || typeof member !== 'object' || Array.isArray(member)) return false;
  const candidate = member as Record<string, unknown>;
  const working = teamMemberContentSchema.safeParse({
    slug: candidate.slug,
    fullName: candidate.fullName,
    title: candidate.title,
    category: candidate.category,
    categoryName: candidate.categoryName,
    categoryOrder: candidate.categoryOrder,
    department: candidate.department,
    summary: candidate.summary,
    biography: candidate.biography,
    portraitUrl: candidate.portraitUrl,
    qualifications: candidate.qualifications,
    experience: candidate.experience,
    responsibilities: candidate.responsibilities,
    expertise: candidate.expertise,
    achievements: candidate.achievements,
    linkedinUrl: candidate.linkedinUrl,
    publicEmail: candidate.publicEmail,
    socialLinks: candidate.socialLinks ?? [],
    sortOrder: candidate.sortOrder,
    isEnabled: candidate.isEnabled,
    featuredOnHomepage: candidate.featuredOnHomepage,
  });
  const published = teamMemberContentSchema.safeParse(candidate.publishedSnapshot);
  return working.success && published.success
    && JSON.stringify(published.data) === JSON.stringify(teamMemberPublicContent(working.data));
}

export type LeadershipShowcaseFields = {
  eyebrow: string;
  headline: string;
  description: string;
  direction: string;
  speedSeconds: number;
};

export function leadershipShowcasePublicContent(showcase: LeadershipShowcaseFields): LeadershipShowcaseFields {
  return {
    eyebrow: showcase.eyebrow,
    headline: showcase.headline,
    description: showcase.description,
    direction: showcase.direction,
    speedSeconds: showcase.speedSeconds,
  };
}

export function samePublishedLeadershipShowcase(showcase: LeadershipShowcaseFields & { publishedSnapshot: unknown }) {
  const published = leadershipShowcaseContentSchema.safeParse(showcase.publishedSnapshot);
  return published.success && JSON.stringify(published.data) === JSON.stringify(leadershipShowcasePublicContent(showcase));
}

export function publicTeamMembers(records: PublishedTeamRecord[], now = new Date()) {
  return records.flatMap((record) => {
    if (record.status !== 'PUBLISHED' || !record.publishedAt || record.publishedAt > now) return [];
    const parsed = teamMemberContentSchema.safeParse(record.publishedSnapshot);
    if (!parsed.success || !parsed.data.isEnabled || !parsed.data.portraitUrl) return [];
    if (!isSafeTeamPortraitUrl(parsed.data.portraitUrl) || !isSafeLinkedInUrl(parsed.data.linkedinUrl)
      || parsed.data.socialLinks.some((link) => !isSafeSocialLink(link.url))) return [];
    return [{ id: record.id, ...parsed.data }];
  }).sort((left, right) => left.categoryOrder - right.categoryOrder || left.sortOrder - right.sortOrder || left.id.localeCompare(right.id));
}

export function publicTeamMemberReferencesMedia(record: PublishedTeamRecord, url: string, now = new Date()) {
  return publicTeamMembers([record], now).some((member) => member.portraitUrl === url);
}
