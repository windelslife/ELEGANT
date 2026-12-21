import assert from 'node:assert/strict';
import test from 'node:test';
import {
  countdownAnnouncement,
  eventTimeZone,
  formatEventWhen,
  getEventCountdownParts,
  getEventDisplayStatus,
  wallTimeToDate,
  wallTimeValueInTimeZone,
} from './eventCountdown.js';

const start = '2027-03-15T08:00:00.000Z';
const end = '2027-03-15T15:00:00.000Z';

test('status moves Upcoming → Starting Soon → Live Now → Event Ended', () => {
  const event = { startsAt: start, endsAt: end, timezone: 'Africa/Lagos' };
  assert.equal(getEventDisplayStatus(event, Date.parse('2027-03-13T08:00:00.000Z')), 'UPCOMING');
  assert.equal(getEventDisplayStatus(event, Date.parse('2027-03-14T08:00:00.000Z')), 'STARTING_SOON');
  assert.equal(getEventDisplayStatus(event, Date.parse('2027-03-15T07:59:59.000Z')), 'STARTING_SOON');
  assert.equal(getEventDisplayStatus(event, Date.parse(start)), 'LIVE_NOW');
  assert.equal(getEventDisplayStatus(event, Date.parse('2027-03-15T14:59:59.000Z')), 'LIVE_NOW');
  assert.equal(getEventDisplayStatus(event, Date.parse(end)), 'ENDED');
});

test('countdown derives from the stored instant, flooring whole seconds to zero', () => {
  const startMs = Date.parse(start);
  const parts = getEventCountdownParts({ startsAt: start }, startMs - ((12 * 86400 + 8 * 3600 + 45 * 60 + 30) * 1000 + 500));
  assert.deepEqual(parts, { days: 12, hours: 8, minutes: 45, seconds: 30, totalSeconds: 12 * 86400 + 8 * 3600 + 45 * 60 + 30 });
  assert.equal(countdownAnnouncement({ startsAt: start }, startMs - ((12 * 86400 + 8 * 3600 + 45 * 60 + 30) * 1000)), '12 days, 8 hours, 45 minutes and 30 seconds until this event starts');
  assert.equal(getEventCountdownParts({ startsAt: start }, startMs).totalSeconds, 0);
  assert.equal(getEventCountdownParts({ startsAt: start }, startMs + 60_000).totalSeconds, 0);
});

test('event times format in the official timezone with its abbreviation', () => {
  // 08:00 UTC is 09:00 in Lagos (WAT, UTC+1).
  assert.match(formatEventWhen({ startsAt: start, endsAt: end, timezone: 'Africa/Lagos' }), /09:00/);
  assert.equal(eventTimeZone({ timezone: 'Africa/Lagos' }), 'Africa/Lagos');
  assert.equal(eventTimeZone({ timezone: 'Not/AZone' }), 'Africa/Lagos');
  assert.equal(eventTimeZone({}), 'Africa/Lagos');
});

test('wall-clock editor values round-trip through the event timezone', () => {
  assert.equal(wallTimeToDate('2027-03-15T09:00', 'Africa/Lagos').toISOString(), '2027-03-15T08:00:00.000Z');
  assert.equal(wallTimeToDate('2027-07-15T09:00', 'America/New_York').toISOString(), '2027-07-15T13:00:00.000Z');
  assert.equal(wallTimeValueInTimeZone('2027-03-15T08:00:00.000Z', 'Africa/Lagos'), '2027-03-15T09:00');
  assert.equal(wallTimeValueInTimeZone('2027-03-15T08:00:00.000Z', 'UTC'), '2027-03-15T08:00');
});
