import { z } from 'zod';

/** EVFC is Nigeria-based; events default to the official local timezone. */
export const DEFAULT_EVENT_TIMEZONE = 'Africa/Lagos';

const dateTimePattern = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i;

/** True for an IANA timezone name the runtime can format dates in (for example `Africa/Lagos`). */
export function isValidTimeZone(value: string | null | undefined): boolean {
  if (!value || value.length > 64 || /[\u0000-\u001f\u007f]/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch { return false; }
}

/**
 * Strict `YYYY-MM-DDTHH:mm[:ss[.fff]][Z|±hh:mm]` validation, including real
 * calendar ranges (rejects values such as `2027-02-30T09:00` or `15/03/2027`).
 */
export function isValidEventDateTimeString(value: string): boolean {
  const match = dateTimePattern.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return day >= 1 && day <= daysInMonth;
}

const dateTimeString = z.string().refine(isValidEventDateTimeString, 'Enter a valid date and time.');

export const eventInputSchema = z.object({
  slug: z.string().trim().min(2).max(120).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use a lowercase slug such as community-health-day.'),
  title: z.string().trim().min(3).max(180),
  summary: z.string().trim().max(400).nullable().optional(),
  description: z.string().trim().max(6000).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  startsAt: dateTimeString,
  endsAt: dateTimeString.nullable().optional(),
  timezone: z.string().trim().min(1).max(64).refine((value) => isValidTimeZone(value), 'Choose a valid event timezone.').optional(),
  meetingUrl: z.string().trim().max(1000).nullable().optional(),
  registrationUrl: z.string().trim().max(1000).nullable().optional(),
  imageUrl: z.string().trim().max(1000).nullable().optional(),
  featuredOnHomepage: z.boolean().optional(),
}).strict();

export type EventInput = z.infer<typeof eventInputSchema>;

function toTimeMs(value: string | Date | null | undefined): number {
  if (value === null || value === undefined) return Number.NaN;
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

/** Offset (zone wall clock minus UTC) of an IANA timezone at a given instant. */
function timeZoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value ?? Number.NaN);
  const asUtcMs = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour') % 24, part('minute'), part('second'));
  return asUtcMs - Math.floor(utcMs / 1000) * 1000;
}

/**
 * Converts an admin-entered wall-clock date/time in the event's official
 * timezone into the absolute instant stored in the database. Values that
 * already carry an offset (`Z` or `±hh:mm`) are unambiguous and used as-is.
 * This is what keeps countdowns correct for every visitor timezone and
 * across daylight-saving changes.
 */
export function eventWallTimeToDate(value: string | Date, timeZone?: string | null): Date {
  if (value instanceof Date) return new Date(value.getTime());
  const trimmed = value.trim();
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) return new Date(trimmed);
  const match = dateTimePattern.exec(trimmed);
  if (!match) return new Date(Number.NaN);
  const zone = timeZone && isValidTimeZone(timeZone) ? timeZone : 'UTC';
  const wallUtcMs = Date.UTC(
    Number(match[1]), Number(match[2]) - 1, Number(match[3]),
    Number(match[4]), Number(match[5]), match[6] ? Number(match[6]) : 0,
  );
  let utcMs = wallUtcMs;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const nextUtcMs = wallUtcMs - timeZoneOffsetMs(utcMs, zone);
    if (nextUtcMs === utcMs) break;
    utcMs = nextUtcMs;
  }
  return new Date(utcMs);
}

/** True when an event's end time precedes its start time (checked against merged values). */
export function eventTimesConflict(startsAt: string | Date, endsAt: string | Date | null | undefined) {
  if (!endsAt) return false;
  return toTimeMs(endsAt) < toTimeMs(startsAt);
}

/** The instant an event stops being current: its end time, or its start when no end is set. */
export function eventEffectiveEndMs(startsAt: string | Date, endsAt?: string | Date | null): number {
  const endMs = toTimeMs(endsAt ?? null);
  return Number.isNaN(endMs) ? toTimeMs(startsAt) : endMs;
}

export type EventDisplayStatus = 'UPCOMING' | 'STARTING_SOON' | 'LIVE_NOW' | 'ENDED';

/** An event is highlighted as "Starting Soon" once 24 hours or less remain. */
export const STARTING_SOON_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Live display status derived purely from the stored instants, so it is
 * identical on the server and in the browser and stays correct after a
 * page refresh. Live Now covers start until the scheduled end; with no
 * end time an event is live only at its start instant.
 */
export function getEventDisplayStatus(
  startsAt: string | Date,
  endsAt?: string | Date | null,
  nowMs: number = Date.now(),
): EventDisplayStatus {
  const startMs = toTimeMs(startsAt);
  if (Number.isNaN(startMs)) return 'ENDED';
  const endMs = eventEffectiveEndMs(startsAt, endsAt);
  if (nowMs >= endMs && endMs <= startMs) return 'ENDED';
  if (nowMs < startMs) return startMs - nowMs <= STARTING_SOON_WINDOW_MS ? 'STARTING_SOON' : 'UPCOMING';
  return nowMs < endMs ? 'LIVE_NOW' : 'ENDED';
}

/** True once the scheduled end (or start, when no end is set) has passed. */
export function eventHasEnded(startsAt: string | Date, endsAt?: string | Date | null, nowMs: number = Date.now()): boolean {
  return getEventDisplayStatus(startsAt, endsAt, nowMs) === 'ENDED';
}

export type EventCountdownParts = { days: number; hours: number; minutes: number; seconds: number; totalSeconds: number };

/** Whole days/hours/minutes/seconds remaining until the event starts (all zero once it has). */
export function getEventCountdown(startsAt: string | Date, nowMs: number = Date.now()): EventCountdownParts {
  const remainingMs = toTimeMs(startsAt) - nowMs;
  const totalSeconds = Number.isFinite(remainingMs) && remainingMs > 0 ? Math.floor(remainingMs / 1000) : 0;
  return {
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    totalSeconds,
  };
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
  timezone?: string | null;
  meetingUrl?: string | null;
  registrationUrl: string | null;
  imageUrl: string | null;
  featuredOnHomepage?: boolean | null;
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
  timezone: string;
  meetingUrl: string | null;
  registrationUrl: string | null;
  imageUrl: string | null;
  featuredOnHomepage: boolean;
  publishedAt: string | null;
};

/** Only confirmed, published events are public, soonest first. */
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
      timezone: record.timezone && isValidTimeZone(record.timezone) ? record.timezone : DEFAULT_EVENT_TIMEZONE,
      meetingUrl: record.meetingUrl ?? null,
      registrationUrl: record.registrationUrl,
      imageUrl: record.imageUrl,
      featuredOnHomepage: record.featuredOnHomepage ?? false,
      publishedAt: record.publishedAt ? record.publishedAt.toISOString() : null,
    }))
    .sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt) || left.slug.localeCompare(right.slug));
}
