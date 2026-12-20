import { z } from 'zod';

export const reviewTopics = [
  'Website & information',
  'Donations & giving',
  'Events & community activities',
  'General feedback',
] as const;

export type ReviewTopic = (typeof reviewTopics)[number];

const consentSchema = z.boolean().refine((value) => value === true, { message: 'Consent to review and publish is required.' });

export const reviewSubmissionSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  rating: z.number().int().min(1).max(5),
  topic: z.enum(reviewTopics),
  message: z.string().trim().min(20).max(1200),
  consent: consentSchema,
  website: z.string().trim().max(200).optional(),
}).strict();

export type ReviewSubmissionInput = z.infer<typeof reviewSubmissionSchema>;

/** Public list projection: never include email, consent timestamps or staff identifiers. */
export const publicReviewSelect = {
  id: true,
  name: true,
  rating: true,
  topic: true,
  message: true,
  publishedAt: true,
} as const;

/** Reviews are publicly visible only when explicitly approved by staff. */
export function isReviewPubliclyVisible(status: string) {
  return status === 'APPROVED';
}

/** Preserve the first publication date on repeat approval; clear it whenever a review is not approved. */
export function nextPublishedAt(status: string, now: Date, previousPublishedAt: Date | null) {
  if (!isReviewPubliclyVisible(status)) return null;
  return previousPublishedAt ?? now;
}
