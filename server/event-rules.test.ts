import assert from 'node:assert/strict';
import test from 'node:test';
import {
  eventHasEnded,
  eventInputSchema,
  eventTimesConflict,
  eventWallTimeToDate,
  getEventCountdown,
  getEventDisplayStatus,
  isSafeEventImageUrl,
  isSafeEventUrl,
  isValidEventDateTimeString,
  isValidTimeZone,
  publicEvents,
} from './event-rules.js';

const validEvent = {
  slug: 'community-health-day',
  title: 'Community health day',
  summary: 'Free screening and health education for all ages.',
  description: 'Join EVFC clinicians and volunteers for a day of free checks and practical guidance.',
  location: 'EVFC Community Hall',
  address: '12 Independence Road, Kano',
  startsAt: '2027-03-15T09:00',
  endsAt: '2027-03-15T15:00',
  registrationUrl: 'https://forms.example.org/health-day',
  imageUrl: 'https://cdn.example.org/events/health-day.jpg',
};

test('accepts a complete confirmed event', () => {
  const parsed = eventInputSchema.safeParse(validEvent);
  assert.equal(parsed.success, true);
});

test('rejects invalid slugs, missing titles and unknown fields', () => {
  assert.equal(eventInputSchema.safeParse({ ...validEvent, slug: 'Community Health Day!' }).success, false);
  assert.equal(eventInputSchema.safeParse({ ...validEvent, title: 'Go' }).success, false);
  assert.equal(eventInputSchema.safeParse({ ...validEvent, capacity: 50 }).success, false);
});

test('rejects unparseable dates', () => {
  assert.equal(eventInputSchema.safeParse({ ...validEvent, startsAt: 'next tuesday' }).success, false);
  assert.equal(eventInputSchema.safeParse({ ...validEvent, endsAt: '15/03/2027' }).success, false);
});

test('eventTimesConflict detects an end before the start', () => {
  assert.equal(eventTimesConflict('2027-03-15T09:00', '2027-03-15T15:00'), false);
  assert.equal(eventTimesConflict('2027-03-15T15:00', '2027-03-15T09:00'), true);
  assert.equal(eventTimesConflict('2027-03-15T09:00', null), false);
  assert.equal(eventTimesConflict('2027-03-15T09:00', undefined), false);
});

test('registration URLs must be https without credentials', () => {
  assert.equal(isSafeEventUrl('https://forms.example.org/register'), true);
  assert.equal(isSafeEventUrl('http://forms.example.org/register'), false);
  assert.equal(isSafeEventUrl('javascript:alert(1)'), false);
  assert.equal(isSafeEventUrl('https://user:pass@example.org/x'), false);
  assert.equal(isSafeEventUrl(null), false);
});

test('event images allow https links and CMS media paths only', () => {
  assert.equal(isSafeEventImageUrl('https://cdn.example.org/e.jpg'), true);
  assert.equal(isSafeEventImageUrl('/api/content/media/abc123def456ghi789jkl0'), true);
  assert.equal(isSafeEventImageUrl('http://cdn.example.org/e.jpg'), false);
  assert.equal(isSafeEventImageUrl(null), true);
  assert.equal(isSafeEventImageUrl(undefined), true);
});

test('only published events are public, soonest first', () => {
  const base = { summary: null, description: null, location: null, address: null, endsAt: null, registrationUrl: null, imageUrl: null, publishedAt: new Date('2027-01-01T00:00:00.000Z') };
  const records = [
    { ...base, slug: 'later-event', title: 'Later', startsAt: new Date('2027-06-01T10:00:00.000Z'), status: 'PUBLISHED' },
    { ...base, slug: 'sooner-event', title: 'Sooner', startsAt: new Date('2027-03-15T09:00:00.000Z'), status: 'PUBLISHED' },
    { ...base, slug: 'draft-event', title: 'Draft', startsAt: new Date('2027-04-01T09:00:00.000Z'), status: 'DRAFT' },
  ];
  const publicRows = publicEvents(records);
  assert.deepEqual(publicRows.map((row) => row.slug), ['sooner-event', 'later-event']);
  assert.equal(publicRows[0].startsAt, '2027-03-15T09:00:00.000Z');
  assert.equal(publicRows[1].startsAt, '2027-06-01T10:00:00.000Z');
  assert.ok(publicRows.every((row) => row.publishedAt));
});

test('public event serialization keeps nullable fields and drops status', () => {
  const records = [{
    slug: 'health-day', title: 'Community health day', summary: 'Summary here', description: 'Full details',
    location: 'EVFC Community Hall', address: null,
    startsAt: new Date('2027-03-15T09:00:00.000Z'), endsAt: null,
    registrationUrl: null, imageUrl: null, publishedAt: new Date('2027-01-01T00:00:00.000Z'), status: 'PUBLISHED',
  }];
  const [row] = publicEvents(records);
  assert.equal(row.address, null);
  assert.equal(row.endsAt, null);
  assert.equal('status' in row, false);
  assert.equal(row.startsAt, '2027-03-15T09:00:00.000Z');
  // Records created before the countdown fields existed fall back to safe defaults.
  assert.equal(row.timezone, 'Africa/Lagos');
  assert.equal(row.meetingUrl, null);
  assert.equal(row.featuredOnHomepage, false);
});

test('public events expose timezone, online link and homepage featuring', () => {
  const records = [{
    slug: 'online-session', title: 'Online session', summary: null, description: null,
    location: 'Online', address: null,
    startsAt: new Date('2027-03-15T14:00:00.000Z'), endsAt: new Date('2027-03-15T15:00:00.000Z'),
    timezone: 'Europe/London', meetingUrl: 'https://meet.example.org/session',
    registrationUrl: null, imageUrl: null, featuredOnHomepage: true,
    publishedAt: new Date('2027-01-01T00:00:00.000Z'), status: 'PUBLISHED',
  }];
  const [row] = publicEvents(records);
  assert.equal(row.timezone, 'Europe/London');
  assert.equal(row.meetingUrl, 'https://meet.example.org/session');
  assert.equal(row.featuredOnHomepage, true);
});

test('accepts timezone, online meeting link and homepage featuring fields', () => {
  const parsed = eventInputSchema.safeParse({
    ...validEvent,
    timezone: 'Africa/Lagos',
    meetingUrl: 'https://meet.example.org/health-day',
    featuredOnHomepage: true,
  });
  assert.equal(parsed.success, true);
});

test('rejects invalid timezones and impossible calendar dates', () => {
  assert.equal(isValidTimeZone('Africa/Lagos'), true);
  assert.equal(isValidTimeZone('UTC'), true);
  assert.equal(isValidTimeZone('Mars/Olympus'), false);
  assert.equal(isValidTimeZone(''), false);
  assert.equal(eventInputSchema.safeParse({ ...validEvent, timezone: 'Mars/Olympus' }).success, false);
  assert.equal(isValidEventDateTimeString('2027-02-30T09:00'), false);
  assert.equal(isValidEventDateTimeString('2027-13-01T09:00'), false);
  assert.equal(isValidEventDateTimeString('2027-03-15T24:00'), false);
  assert.equal(isValidEventDateTimeString('2028-02-29T09:00'), true);
  assert.equal(eventInputSchema.safeParse({ ...validEvent, startsAt: '2027-02-30T09:00' }).success, false);
});

test('wall-clock times convert to absolute instants in the event timezone', () => {
  // Lagos is UTC+1 year-round: 09:00 local is 08:00 UTC.
  assert.equal(eventWallTimeToDate('2027-03-15T09:00', 'Africa/Lagos').toISOString(), '2027-03-15T08:00:00.000Z');
  assert.equal(eventWallTimeToDate('2027-03-15T09:00', 'UTC').toISOString(), '2027-03-15T09:00:00.000Z');
  // New York observes DST: EST (UTC-5) in winter, EDT (UTC-4) in summer.
  assert.equal(eventWallTimeToDate('2027-01-15T09:00', 'America/New_York').toISOString(), '2027-01-15T14:00:00.000Z');
  assert.equal(eventWallTimeToDate('2027-07-15T09:00', 'America/New_York').toISOString(), '2027-07-15T13:00:00.000Z');
  // Values that already carry an offset are unambiguous and pass through unchanged.
  assert.equal(eventWallTimeToDate('2027-03-15T09:00:00Z', 'Africa/Lagos').toISOString(), '2027-03-15T09:00:00.000Z');
  assert.equal(eventWallTimeToDate('2027-03-15T09:00:00+01:00', 'UTC').toISOString(), '2027-03-15T08:00:00.000Z');
});

const statusStart = '2027-03-15T08:00:00.000Z';
const statusEnd = '2027-03-15T15:00:00.000Z';

test('display status moves Upcoming → Starting Soon → Live Now → Event Ended', () => {
  const at = (iso: string) => Date.parse(iso);
  assert.equal(getEventDisplayStatus(statusStart, statusEnd, at('2027-03-13T08:00:00.000Z')), 'UPCOMING');
  assert.equal(getEventDisplayStatus(statusStart, statusEnd, at('2027-03-14T07:59:59.000Z')), 'UPCOMING');
  // Exactly 24 hours remaining is inside the Starting Soon window.
  assert.equal(getEventDisplayStatus(statusStart, statusEnd, at('2027-03-14T08:00:00.000Z')), 'STARTING_SOON');
  assert.equal(getEventDisplayStatus(statusStart, statusEnd, at('2027-03-15T07:59:59.000Z')), 'STARTING_SOON');
  assert.equal(getEventDisplayStatus(statusStart, statusEnd, at(statusStart)), 'LIVE_NOW');
  assert.equal(getEventDisplayStatus(statusStart, statusEnd, at('2027-03-15T14:59:59.000Z')), 'LIVE_NOW');
  assert.equal(getEventDisplayStatus(statusStart, statusEnd, at(statusEnd)), 'ENDED');
  assert.equal(getEventDisplayStatus(statusStart, statusEnd, at('2027-03-16T08:00:00.000Z')), 'ENDED');
  assert.equal(eventHasEnded(statusStart, statusEnd, at(statusEnd)), true);
  assert.equal(eventHasEnded(statusStart, statusEnd, at(statusStart)), false);
});

test('events without an end time end at their start instant', () => {
  const at = (iso: string) => Date.parse(iso);
  assert.equal(getEventDisplayStatus(statusStart, null, at('2027-03-15T07:00:00.000Z')), 'STARTING_SOON');
  assert.equal(getEventDisplayStatus(statusStart, null, at(statusStart)), 'ENDED');
  assert.equal(getEventDisplayStatus('not-a-date', null, at(statusStart)), 'ENDED');
});

test('countdown parts floor to whole seconds and stop at zero', () => {
  const start = Date.parse(statusStart);
  assert.deepEqual(getEventCountdown(statusStart, start - ((2 * 86400 + 8 * 3600 + 45 * 60 + 30) * 1000 + 999)), {
    days: 2, hours: 8, minutes: 45, seconds: 30, totalSeconds: 2 * 86400 + 8 * 3600 + 45 * 60 + 30,
  });
  assert.deepEqual(getEventCountdown(statusStart, start), {
    days: 0, hours: 0, minutes: 0, seconds: 0, totalSeconds: 0,
  });
  assert.equal(getEventCountdown(statusStart, start + 5000).totalSeconds, 0);
  assert.equal(getEventCountdown('not-a-date', start).totalSeconds, 0);
});
