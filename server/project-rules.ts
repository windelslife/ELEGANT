import { ContentStatus } from '@prisma/client';
import { z } from 'zod';

/** Image links must be https, or a constrained EVFC media path (same rule as events). */
export function isSafeProjectImageUrl(value: string | null | undefined) {
  if (!value) return true;
  if (/^\/api\/content\/media\/[a-z0-9]{20,32}$/i.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

const projectFields = {
  slug: z.string().trim().min(2).max(140).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use a lowercase slug such as community-learning-hub.'),
  title: z.string().trim().min(3).max(180),
  summary: z.string().trim().min(1).max(320),
  description: z.string().trim().min(1).max(20_000),
  location: optionalText(200),
  participants: optionalText(400),
  timeframe: optionalText(160),
  partners: optionalText(400),
  measurement: optionalText(6000),
  imageUrl: optionalText(1000),
};

function checkProjectImage(value: { imageUrl?: string | null }, context: z.RefinementCtx) {
  if (!isSafeProjectImageUrl(value.imageUrl)) {
    context.addIssue({ code: 'custom', path: ['imageUrl'], message: 'Images must use HTTPS or an EVFC Media Library URL.' });
  }
}

export const projectInputSchema = z.object(projectFields).strict().superRefine(checkProjectImage);

export const projectUpdateSchema = z.object(projectFields).partial().extend({
  status: z.nativeEnum(ContentStatus).optional(),
  completed: z.boolean().optional(),
}).strict().superRefine((value, context) => {
  if (Object.keys(value).length === 0) {
    context.addIssue({ code: 'custom', path: [], message: 'Provide at least one project field.' });
  }
  checkProjectImage(value, context);
});

export type ProjectInput = z.infer<typeof projectInputSchema>;

export type PublicProjectRecord = {
  slug: string;
  title: string;
  summary: string;
  description: string;
  location: string | null;
  participants: string | null;
  timeframe: string | null;
  partners: string | null;
  measurement: string | null;
  imageUrl: string | null;
  publishedAt: Date | null;
  status: string;
};

export type PublicProject = Omit<PublicProjectRecord, 'publishedAt' | 'status'> & { publishedAt: string | null };

/** Only published projects are ever exposed on the public site. */
export function publicProjects(records: PublicProjectRecord[]): PublicProject[] {
  return records.map((record) => ({
    slug: record.slug,
    title: record.title,
    summary: record.summary,
    description: record.description,
    location: record.location,
    participants: record.participants,
    timeframe: record.timeframe,
    partners: record.partners,
    measurement: record.measurement,
    imageUrl: record.imageUrl,
    publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
  }));
}

/**
 * Publishing for the first time stamps publishedAt; unpublishing or re-publishing keeps the
 * original publication date so readers never see a project flap between "new" and "old".
 */
export function nextPublishState(
  current: { status: ContentStatus; publishedAt: Date | null },
  next: ContentStatus,
  now = new Date(),
): { status: ContentStatus; publishedAt: Date | null } {
  if (next === ContentStatus.PUBLISHED && !current.publishedAt) return { status: next, publishedAt: now };
  return { status: next, publishedAt: current.publishedAt };
}
