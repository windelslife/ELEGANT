/**
 * Client-side event timing helpers. Everything is derived from the stored
 * start/end instants returned by the API on every render, so countdowns stay
 * accurate after a page refresh and never rely on hardcoded values or
 * extra server requests.
 */

export type EventTimeFields = {
  startsAt: string;
  endsAt: string | null;
  timezone?: string | null;
};

export type EventDisplayStatus = 'UPCOMING' | 'STARTING_SOON' | 'LIVE_NOW' | 'ENDED';

export const DEFAULT_EVENT_TIMEZONE = 'Africa/Lagos';

/** An event is highlighted as "Starting Soon" once 24 hours or less remain. */
export const STARTING_SOON_WINDOW_MS = 24 * 60 * 60 * 1000;

export const EVENT_STATUS_LABELS: Record<EventDisplayStatus, string> = {
  UPCOMING: 'Upcoming',
  STARTING_SOON: 'Starting Soon',
  LIVE_NOW: 'Live Now',
  ENDED: 'Event Ended',
};

export function isValidTimeZone(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch { return false; }
}

/** The event's official timezone, falling back to EVFC's local zone. */
export function eventTimeZone(event: Pick<EventTimeFields, 'timezone'>): string {
  return event.timezone && isValidTimeZone(event.timezone) ? event.timezone : DEFAULT_EVENT_TIMEZONE;
}

export function getVisitorTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch { return 'UTC'; }
}

function toTimeMs(value: string | Date | null | undefined): number {
  if (value === null || value === undefined) return Number.NaN;
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

/** The instant an event stops being current: its end time, or its start when no end is set. */
export function eventEffectiveEndMs(event: EventTimeFields): number {
  const endMs = toTimeMs(event.endsAt);
  return Number.isNaN(endMs) ? toTimeMs(event.startsAt) : endMs;
}

export function getEventDisplayStatus(event: EventTimeFields, nowMs: number = Date.now()): EventDisplayStatus {
  const startMs = toTimeMs(event.startsAt);
  if (Number.isNaN(startMs)) return 'ENDED';
  const endMs = eventEffectiveEndMs(event);
  if (nowMs >= endMs && endMs <= startMs) return 'ENDED';
  if (nowMs < startMs) return startMs - nowMs <= STARTING_SOON_WINDOW_MS ? 'STARTING_SOON' : 'UPCOMING';
  return nowMs < endMs ? 'LIVE_NOW' : 'ENDED';
}

export type EventCountdownParts = { days: number; hours: number; minutes: number; seconds: number; totalSeconds: number };

/** Whole days/hours/minutes/seconds remaining until the event starts (all zero once it has). */
export function getEventCountdownParts(event: Pick<EventTimeFields, 'startsAt'>, nowMs: number = Date.now()): EventCountdownParts {
  const remainingMs = toTimeMs(event.startsAt) - nowMs;
  const totalSeconds = Number.isFinite(remainingMs) && remainingMs > 0 ? Math.floor(remainingMs / 1000) : 0;
  return {
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    totalSeconds,
  };
}

const unit = (value: number, singular: string) => `${value} ${value === 1 ? singular : `${singular}s`}`;

/** Human-readable remaining time for screen readers, e.g. "2 days, 8 hours, 45 minutes and 30 seconds". */
export function countdownAnnouncement(event: Pick<EventTimeFields, 'startsAt'>, nowMs: number = Date.now()): string {
  const parts = getEventCountdownParts(event, nowMs);
  if (parts.totalSeconds <= 0) return 'The event has started.';
  return `${unit(parts.days, 'day')}, ${unit(parts.hours, 'hour')}, ${unit(parts.minutes, 'minute')} and ${unit(parts.seconds, 'second')} until this event starts`;
}

function formatInTimeZone(iso: string, timeZone: string, options: Intl.DateTimeFormatOptions): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('en-NG', { ...options, timeZone }).format(date);
  } catch { return '—'; }
}

export function formatEventDate(iso: string, timeZone: string): string {
  return formatInTimeZone(iso, timeZone, { dateStyle: 'medium' });
}

export function formatEventTime(iso: string, timeZone: string): string {
  return formatInTimeZone(iso, timeZone, { hour: '2-digit', minute: '2-digit' });
}

/** Short zone label for a date in a zone, e.g. "WAT" for Africa/Lagos; falls back to the IANA name. */
export function timeZoneAbbreviation(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return timeZone;
  try {
    const part = new Intl.DateTimeFormat('en-NG', { timeZone, timeZoneName: 'short' })
      .formatToParts(date).find((entry) => entry.type === 'timeZoneName');
    return part?.value || timeZone;
  } catch { return timeZone; }
}

export function eventDayBadge(iso: string, timeZone: string): string {
  return formatInTimeZone(iso, timeZone, { day: '2-digit' });
}

export function eventMonthBadge(iso: string, timeZone: string): string {
  return formatInTimeZone(iso, timeZone, { month: 'short' });
}

/** "15 Mar 2027, 09:00 WAT" — or a date range for multi-day events — in the event's official timezone. */
export function formatEventWhen(event: EventTimeFields): string {
  const timeZone = eventTimeZone(event);
  const abbreviation = timeZoneAbbreviation(event.startsAt, timeZone);
  const startDate = formatEventDate(event.startsAt, timeZone);
  if (event.endsAt && formatEventDate(event.endsAt, timeZone) !== startDate) {
    return `${startDate} – ${formatEventDate(event.endsAt, timeZone)}, ${formatEventTime(event.startsAt, timeZone)} ${abbreviation}`;
  }
  const endSuffix = event.endsAt ? ` – ${formatEventTime(event.endsAt, timeZone)}` : '';
  return `${startDate}, ${formatEventTime(event.startsAt, timeZone)}${endSuffix} ${abbreviation}`;
}

/** The visitor's local rendering of the event start, only meaningful when their zone differs. */
export function formatEventStartInZone(iso: string, timeZone: string): string {
  return `${formatEventDate(iso, timeZone)}, ${formatEventTime(iso, timeZone)} ${timeZoneAbbreviation(iso, timeZone)}`;
}

const wallTimePattern = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function zoneParts(utcMs: number, timeZone: string): Record<string, number> {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const values: Record<string, number> = {};
  for (const part of parts) values[part.type] = Number(part.value);
  return values;
}

/** Wall-clock `YYYY-MM-DDTHH:mm` value of an instant inside a timezone, for `<input type="datetime-local">`. */
export function wallTimeValueInTimeZone(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const zone = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  const parts = zoneParts(date.getTime(), zone);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour % 24)}:${pad(parts.minute)}`;
}

/**
 * Converts an admin-entered wall-clock date/time in the given timezone into
 * the absolute instant to store. Mirrors the server conversion in
 * `server/event-rules.ts` so the CMS can validate before saving; the server
 * remains authoritative.
 */
export function wallTimeToDate(value: string, timeZone: string): Date {
  const trimmed = value.trim();
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) return new Date(trimmed);
  const match = wallTimePattern.exec(trimmed);
  if (!match) return new Date(Number.NaN);
  const zone = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  const wallUtcMs = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), match[6] ? Number(match[6]) : 0);
  let utcMs = wallUtcMs;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const parts = zoneParts(utcMs, zone);
    const asUtcMs = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second);
    const offsetMs = asUtcMs - Math.floor(utcMs / 1000) * 1000;
    const nextUtcMs = wallUtcMs - offsetMs;
    if (nextUtcMs === utcMs) break;
    utcMs = nextUtcMs;
  }
  return new Date(utcMs);
}

export const padUnit = (value: number) => String(value).padStart(2, '0');
