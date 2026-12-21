import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSafePartnerLogoUrl,
  isSafePartnerWebsiteUrl,
  partnerContentSchema,
  publicPartnerRecords,
  publicPartnerReferencesMedia,
  samePublishedPartner,
  samePublishedShowcase,
  showcaseContentSchema,
  type PartnerContent,
  type PublicPartnerRecord,
} from './partner-rules.js';

const approvedLogo = '/api/content/media/abcdefghijklmnopqrst';
const validPartner: PartnerContent = {
  name: 'Verified Community Partner',
  description: 'A confirmed collaboration with EVFC.',
  websiteUrl: 'https://partner.example.org',
  logoUrl: approvedLogo,
  sortOrder: 1,
  isEnabled: true,
  showOnHomepage: true,
};
const publishedAt = new Date('2026-12-18T12:00:00.000Z');
const now = new Date('2026-12-19T12:00:00.000Z');

function record(id: string, patch: Partial<PublicPartnerRecord> = {}, content: Partial<PartnerContent> | null = {}): PublicPartnerRecord {
  return {
    id,
    status: 'PUBLISHED',
    publishedAt,
    publishedSnapshot: content === null ? null : { ...validPartner, ...content },
    ...patch,
  };
}

test('public partner records require publication, a live timestamp, visibility, and an authorized safe logo', () => {
  const records = [
    record('visible-later', {}, { sortOrder: 2 }),
    record('visible-first', {}, { name: 'Verified First Partner', sortOrder: 1 }),
    record('draft', { status: 'DRAFT' }),
    record('future', { publishedAt: new Date('2026-12-20T00:00:00.000Z') }),
    record('disabled', {}, { isEnabled: false }),
    record('not-selected', {}, { showOnHomepage: false }),
    record('no-logo', {}, { logoUrl: null }),
    record('unsafe-logo', {}, { logoUrl: 'http://partner.example.org/logo.png' }),
    record('unsafe-website', {}, { websiteUrl: 'https://user:secret@partner.example.org' }),
    record('malformed', { publishedSnapshot: { name: 'Incomplete record' } }),
  ];

  const publicPartners = publicPartnerRecords(records, now);
  assert.deepEqual(publicPartners.map((partner) => partner.id), ['visible-first', 'visible-later']);
  assert.equal(publicPartners[0].name, 'Verified First Partner');
  assert.equal(publicPartners[0].logoUrl, approvedLogo);
});

test('partner URL safeguards permit HTTPS websites, owned CMS media and same-origin static images only', () => {
  assert.equal(isSafePartnerLogoUrl(approvedLogo), true);
  assert.equal(isSafePartnerLogoUrl('https://cdn.example.org/evfc-partner.png'), true);
  assert.equal(isSafePartnerLogoUrl('/images/windels-group-company-logo.png'), true);
  assert.equal(isSafePartnerLogoUrl('//cdn.example.org/evfc-partner.png'), false);
  assert.equal(isSafePartnerLogoUrl('/api/content/media/short-id'), false);
  assert.equal(isSafePartnerLogoUrl('http://cdn.example.org/logo.png'), false);
  assert.equal(isSafePartnerLogoUrl('https://user:secret@cdn.example.org/logo.png'), false);
  assert.equal(isSafePartnerWebsiteUrl('https://partner.example.org/about'), true);
  assert.equal(isSafePartnerWebsiteUrl('http://partner.example.org'), false);
  assert.equal(isSafePartnerWebsiteUrl('javascript:alert(1)'), false);
  assert.equal(isSafePartnerWebsiteUrl('https://user:secret@partner.example.org'), false);
});

test('private-media preview fallback ignores draft, future, disabled, and unselected partner records', () => {
  assert.equal(publicPartnerReferencesMedia(record('live-partner'), approvedLogo, now), true);
  assert.equal(publicPartnerReferencesMedia(record('draft-partner', { status: 'DRAFT' }), approvedLogo, now), false);
  assert.equal(publicPartnerReferencesMedia(record('future-partner', { publishedAt: new Date('2026-12-20T00:00:00.000Z') }), approvedLogo, now), false);
  assert.equal(publicPartnerReferencesMedia(record('disabled-partner', {}, { ...validPartner, isEnabled: false }), approvedLogo, now), false);
  assert.equal(publicPartnerReferencesMedia(record('unselected-partner', {}, { ...validPartner, showOnHomepage: false }), approvedLogo, now), false);
  assert.equal(publicPartnerReferencesMedia(record('missing-snapshot', {}, null), approvedLogo, now), false);
});

test('published snapshots remain the public version until CMS changes are explicitly republished', () => {
  assert.equal(partnerContentSchema.safeParse(validPartner).success, true);
  assert.equal(samePublishedPartner({ ...validPartner, publishedSnapshot: { ...validPartner } }), true);
  assert.equal(samePublishedPartner({ ...validPartner, name: 'Working Draft Name', publishedSnapshot: { ...validPartner } }), false);
  assert.equal(samePublishedPartner({ ...validPartner, publishedSnapshot: null }), false);

  const showcase = {
    eyebrow: 'PARTNERS IN PURPOSE',
    headline: 'Together, We Create a Greater Impact.',
    description: 'A CMS-editable public message.',
    direction: 'LEFT' as const,
    speedSeconds: 32,
    layout: 'CAROUSEL' as const,
  };
  assert.equal(showcaseContentSchema.safeParse(showcase).success, true);
  assert.equal(samePublishedShowcase({ ...showcase, publishedSnapshot: { ...showcase } }), true);
  assert.equal(samePublishedShowcase({ ...showcase, headline: 'Unpublished copy', publishedSnapshot: { ...showcase } }), false);
  assert.equal(showcaseContentSchema.safeParse({ ...showcase, speedSeconds: 2 }).success, false);
});
