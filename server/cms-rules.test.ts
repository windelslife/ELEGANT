import test from 'node:test';
import assert from 'node:assert/strict';
import { CmsArea, ContentStatus } from '@prisma/client';
import { cmsPermissionAllows, storyIsReviewed, storyRevisionSnapshot, storyRevisionWasPublished, type StoryRevisionSource } from './cms-rules.js';

test('CMS access grants are area-scoped and publish access does not leak across areas', () => {
  const editor = { role: 'CONTENT_EDITOR', cmsPermissions: [{ area: CmsArea.POSTS, canEdit: true, canPublish: false }] };
  assert.equal(cmsPermissionAllows(editor, CmsArea.POSTS, 'edit'), true);
  assert.equal(cmsPermissionAllows(editor, CmsArea.POSTS, 'publish'), false);
  assert.equal(cmsPermissionAllows(editor, CmsArea.PAGES, 'edit'), false);
  const partnerEditor = { role: 'CONTENT_EDITOR', cmsPermissions: [{ area: CmsArea.PARTNERS, canEdit: true, canPublish: false }] };
  assert.equal(cmsPermissionAllows(partnerEditor, CmsArea.PARTNERS, 'edit'), true);
  assert.equal(cmsPermissionAllows(partnerEditor, CmsArea.PARTNERS, 'publish'), false);
  assert.equal(cmsPermissionAllows(editor, CmsArea.PARTNERS, 'edit'), false);
  assert.equal(cmsPermissionAllows({ role: 'CAMPAIGN_MANAGER', cmsPermissions: [{ area: CmsArea.POSTS, canEdit: false, canPublish: true }] }, CmsArea.POSTS, 'edit'), true);
  assert.equal(cmsPermissionAllows({ role: 'SUPER_ADMIN' }, CmsArea.SETTINGS, 'publish'), true);
  assert.equal(cmsPermissionAllows(undefined, CmsArea.POSTS, 'edit'), false);
});

test('story revisions snapshot review evidence and publication state immutably', () => {
  const factsVerifiedAt = new Date('2026-12-18T10:00:00.000Z');
  const consentVerifiedAt = new Date('2026-12-18T10:05:00.000Z');
  const publishedAt = new Date('2026-12-18T11:00:00.000Z');
  const story: StoryRevisionSource = {
    slug: 'community-story', title: 'A community story', excerpt: 'A short summary.', body: 'The verified story.',
    imageUrl: 'https://example.org/story.jpg', imageAlt: 'Community members together', status: ContentStatus.PUBLISHED,
    factsVerifiedAt, consentVerifiedAt, metaTitle: null, metaDescription: null, scheduledAt: null, publishedAt,
  };
  const snapshot = storyRevisionSnapshot(story);
  assert.equal(snapshot.factsVerifiedAt, factsVerifiedAt.toISOString());
  assert.equal(snapshot.consentVerifiedAt, consentVerifiedAt.toISOString());
  assert.equal(snapshot.wasPublished, true);
  assert.equal(storyRevisionWasPublished(snapshot), true);
  factsVerifiedAt.setUTCFullYear(2020);
  assert.equal(snapshot.factsVerifiedAt, '2026-12-18T10:00:00.000Z');
});

test('restoring a story preserves legacy published revisions but respects explicit unpublished snapshots', () => {
  assert.equal(storyRevisionWasPublished({ status: ContentStatus.PUBLISHED }), true);
  assert.equal(storyRevisionWasPublished({ status: ContentStatus.DRAFT, wasPublished: false }), false);
  assert.equal(storyRevisionWasPublished({ status: ContentStatus.PUBLISHED, wasPublished: false }), false);
});

test('stories need both fact and consent timestamps before publication', () => {
  const factsVerifiedAt = new Date();
  const consentVerifiedAt = new Date();
  assert.equal(storyIsReviewed(factsVerifiedAt, consentVerifiedAt), true);
  assert.equal(storyIsReviewed(factsVerifiedAt, null), false);
  assert.equal(storyIsReviewed(null, consentVerifiedAt), false);
});
