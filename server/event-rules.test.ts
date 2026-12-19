import assert from 'node:assert/strict';
import test from 'node:test';
import {
  eventInputSchema,
  eventTimesConflict,
  isSafeEventImageUrl,
  isSafeEventUrl,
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
  assert.deepEqual(publicRows.map((row) => row.slug), ['later-event', 'sooner-event']);
  assert.equal(publicRows[0].startsAt, '2027-06-01T10:00:00.000Z');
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
});
