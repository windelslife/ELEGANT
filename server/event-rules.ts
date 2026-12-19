import { z } from 'zod';

const dateTimeString = z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'Enter a valid date and time.');

export const eventInputSchema = z.object({
  slug: z.string().trim().min(2).max(120).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use a lowercase slug such as community-health-day.'),
  title: z.string().trim().min(3).max(180),
  summary: z.string().trim().max(400).nullable().optional(),
  description: z.string().trim().max(6000).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  startsAt: dateTimeString,
  endsAt: dateTimeString.nullable().optional(),
  registrationUrl: z.string().trim().max(1000).nullable().optional(),
  imageUrl: z.string().trim().max(1000).nullable().optional(),
}).strict();

export type EventInput = z.infer<typeof eventInputSchema>;

/** True when an event's end time precedes its start time (checked against merged values). */
export function eventTimesConflict(startsAt: string | Date, endsAt: string | Date | null | undefined) {
  if (!endsAt) return false;
  return Date.parse(String(endsAt)) < Date.parse(String(startsAt));
}

/** Registration and image links must be https (or a CMS media path for images). */
export function isSafeEventUrl(value: string | null | undefined) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

export function isSafeEventImageUrl(value: string | null | undefined) {
  if (!value) return true;
  if (/^\/api\/content\/media\/[a-z0-9]{20,32}$/i.test(value)) return true;
  return isSafeEventUrl(value);
}

export type PublicEventRecord = {
  slug: string;
  title: string;
  summary: string | null;
  description: string | null;
  location: string | null;
  address: string | null;
  startsAt: Date;
  endsAt: Date | null;
  registrationUrl: string | null;
  imageUrl: string | null;
  publishedAt: Date | null;
  status: string;
};

export type PublicEvent = {
  slug: string;
  title: string;
  summary: string | null;
  description: string | null;
  location: string | null;
  address: string | null;
  startsAt: string;
  endsAt: string | null;
  registrationUrl: string | null;
  imageUrl: string | null;
  publishedAt: string | null;
};

/** Only confirmed, published events are public. */
export function publicEvents(records: PublicEventRecord[]) {
  return records
    .filter((record) => record.status === 'PUBLISHED')
    .map((record) => ({
      slug: record.slug,
      title: record.title,
      summary: record.summary,
      description: record.description,
      location: record.location,
      address: record.address,
      startsAt: record.startsAt.toISOString(),
      endsAt: record.endsAt ? record.endsAt.toISOString() : null,
      registrationUrl: record.registrationUrl,
      imageUrl: record.imageUrl,
      publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
    }))
    .sort((left, right) => Date.parse(right.startsAt) - Date.parse(left.startsAt));
}
