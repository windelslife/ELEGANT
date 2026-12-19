import assert from 'node:assert/strict';
import test from 'node:test';
import { ContentStatus } from '@prisma/client';
import { isSafeProjectImageUrl, nextPublishState, projectInputSchema, projectUpdateSchema, publicProjects } from './project-rules.js';

const validProject = {
  slug: 'community-learning-hub',
  title: 'Community learning hub',
  summary: 'A neighbourhood learning space for children and young people.',
  description: 'Detailed project description with enough characters to pass validation.',
};

test('accepts a complete project and rejects unsafe slugs or oversized fields', () => {
  assert.equal(projectInputSchema.safeParse(validProject).success, true);
  assert.equal(projectInputSchema.safeParse({ ...validProject, slug: 'Bad Slug!' }).success, false);
  assert.equal(projectInputSchema.safeParse({ ...validProject, title: 'No' }).success, false);
  assert.equal(projectInputSchema.safeParse({ ...validProject, extra: true }).success, false, 'unknown fields rejected');
});

test('requires images to use HTTPS or an EVFC media path', () => {
  assert.equal(isSafeProjectImageUrl(null), true);
  assert.equal(isSafeProjectImageUrl('https://images.example.com/photo.jpg'), true);
  assert.equal(isSafeProjectImageUrl('/api/content/media/cmabcdefghijklmn012345'), true);
  assert.equal(isSafeProjectImageUrl('http://insecure.example.com/x.jpg'), false);
  assert.equal(isSafeProjectImageUrl('javascript:alert(1)'), false);
  assert.equal(projectInputSchema.safeParse({ ...validProject, imageUrl: 'http://x.example/a.png' }).success, false);
});

test('project updates accept partial fields and a status change', () => {
  assert.equal(projectUpdateSchema.safeParse({ title: 'Renamed project' }).success, true);
  assert.equal(projectUpdateSchema.safeParse({ status: ContentStatus.PUBLISHED }).success, true);
  assert.equal(projectUpdateSchema.safeParse({}).success, false, 'empty updates rejected');
  assert.equal(projectUpdateSchema.safeParse({ status: 'NOT_A_STATUS' }).success, false);
});

test('the first publish stamps publishedAt and later transitions keep it', () => {
  const now = new Date('2026-12-21T10:00:00.000Z');
  const first = nextPublishState({ status: ContentStatus.DRAFT, publishedAt: null }, ContentStatus.PUBLISHED, now);
  assert.equal(first.status, ContentStatus.PUBLISHED);
  assert.equal(first.publishedAt, now);
  const unpublished = nextPublishState(first, ContentStatus.DRAFT, new Date('2026-12-22T10:00:00.000Z'));
  assert.equal(unpublished.status, ContentStatus.DRAFT);
  assert.equal(unpublished.publishedAt, now, 'unpublish keeps the original stamp');
  const republished = nextPublishState(unpublished, ContentStatus.PUBLISHED, new Date('2026-12-23T10:00:00.000Z'));
  assert.equal(republished.publishedAt, now, 'republish does not restamp');
});

test('public projection exposes only approved fields with ISO dates', () => {
  const [project] = publicProjects([{
    ...validProject,
    location: 'Abuja',
    participants: 'Children aged 8-16',
    timeframe: '2026 - 2027',
    partners: null,
    measurement: 'Attendance records reviewed termly.',
    imageUrl: null,
    publishedAt: new Date('2026-12-21T09:30:00.000Z'),
    status: ContentStatus.PUBLISHED,
  }]);
  assert.equal(project.publishedAt, '2026-12-21T09:30:00.000Z');
  assert.equal(project.location, 'Abuja');
  assert.ok(!('status' in project), 'workflow status never reaches the public payload');
});
