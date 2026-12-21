import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSafeLinkedInUrl,
  isSafeSocialLink,
  isSafeTeamPortraitUrl,
  leadershipShowcaseContentSchema,
  publicTeamMemberReferencesMedia,
  publicTeamMembers,
  samePublishedLeadershipShowcase,
  samePublishedTeamMember,
  teamMemberContentSchema,
  teamMemberPublicContent,
  type TeamMemberContent,
} from './team-rules.js';

const portrait = '/api/content/media/abcdefghijklmnopqrst';
const publishedAt = new Date('2026-12-18T12:00:00.000Z');
const now = new Date('2026-12-19T12:00:00.000Z');
const validMember: TeamMemberContent = {
  slug: 'verified-profile',
  fullName: 'Verified Profile Name',
  title: 'Approved Programme Officer',
  category: 'team-members',
  categoryName: 'Our Dedicated Team',
  categoryOrder: 80,
  department: null,
  summary: 'A verified public summary with no invented appointments.',
  biography: 'A verified public biography supplied and approved by EVFC.',
  portraitUrl: portrait,
  qualifications: null,
  experience: null,
  responsibilities: null,
  expertise: null,
  achievements: null,
  linkedinUrl: null,
  publicEmail: null,
  socialLinks: [],
  sortOrder: 0,
  isEnabled: true,
  featuredOnHomepage: true,
};

function record(id: string, patch: Record<string, unknown> = {}, snapshot: unknown = teamMemberPublicContent(validMember)) {
  return { id, status: 'PUBLISHED', publishedAt, publishedSnapshot: snapshot, ...patch };
}

test('team profile schema supports configurable categories and does not require a roster', () => {
  assert.equal(teamMemberContentSchema.safeParse(validMember).success, true);
  assert.equal(teamMemberContentSchema.safeParse({ ...validMember, publicEmail: 'not-an-email' }).success, false);
  assert.equal(teamMemberContentSchema.safeParse({ ...validMember, category: 'UPPER_CASE_ROLE' }).success, false);
  assert.equal(teamMemberContentSchema.safeParse({ ...validMember, slug: 'invalid slug' }).success, false);
});

test('portrait, LinkedIn and social URLs reject unsafe schemes and credential-bearing URLs', () => {
  assert.equal(isSafeTeamPortraitUrl(portrait), true);
  assert.equal(isSafeTeamPortraitUrl('https://images.example.org/person.jpg'), true);
  assert.equal(isSafeTeamPortraitUrl('/images/founder-ceo.jpg'), true);
  assert.equal(isSafeTeamPortraitUrl('//images.example.org/person.jpg'), false);
  assert.equal(isSafeTeamPortraitUrl('/api/content/media/not-a-valid-id'), false);
  assert.equal(isSafeTeamPortraitUrl('http://images.example.org/person.jpg'), false);
  assert.equal(isSafeTeamPortraitUrl('https://name:password@images.example.org/person.jpg'), false);
  assert.equal(isSafeLinkedInUrl('https://www.linkedin.com/in/verified-person'), true);
  assert.equal(isSafeLinkedInUrl('https://linkedin.com.evil.example/in/person'), false);
  assert.equal(isSafeLinkedInUrl('javascript:alert(1)'), false);
  assert.equal(isSafeLinkedInUrl('https://name:password@linkedin.com/in/person'), false);
  assert.equal(isSafeSocialLink('https://social.example.org/approved-profile'), true);
  assert.equal(isSafeSocialLink('http://social.example.org/profile'), false);
  assert.equal(isSafeSocialLink('https://name:password@social.example.org/profile'), false);
});

test('public profiles require publication and visibility, then sort by configured category and profile order', () => {
  const board = { ...validMember, slug: 'board-member', fullName: 'Verified Board Member', category: 'board-trustees', categoryName: 'Board of Trustees / Directors', categoryOrder: 10, sortOrder: 0 };
  const founder = { ...validMember, slug: 'founder-profile', fullName: 'Verified Founder', category: 'founders-executive', categoryName: 'Founder & Executive Leadership', categoryOrder: 0, sortOrder: 8 };
  const records = [
    record('board', {}, board),
    record('founder', {}, founder),
    record('draft', { status: 'DRAFT' }),
    record('future', { publishedAt: new Date('2026-12-20T00:00:00.000Z') }),
    record('disabled', {}, { ...validMember, isEnabled: false }),
    record('no-portrait', {}, { ...validMember, portraitUrl: null }),
    record('unsafe-link', {}, { ...validMember, linkedinUrl: 'https://bad.example.org/profile' }),
    record('malformed', {}, { fullName: 'Missing required fields' }),
  ];
  const profiles = publicTeamMembers(records, now);
  assert.deepEqual(profiles.map((member) => member.id), ['founder', 'board']);
  assert.equal(profiles[0].fullName, 'Verified Founder');
});

test('published snapshots stay public while draft changes remain private', () => {
  const publicSnapshot = teamMemberPublicContent(validMember);
  assert.equal(samePublishedTeamMember({ ...validMember, publishedSnapshot: publicSnapshot }), true);
  assert.equal(samePublishedTeamMember({ ...validMember, fullName: 'Unpublished name edit', publishedSnapshot: publicSnapshot }), false);
  assert.equal(samePublishedTeamMember({ ...validMember, publishedSnapshot: null }), false);

  const showcase = {
    eyebrow: 'MEET THE PEOPLE BEHIND THE VISION',
    headline: 'Leadership Driven by Purpose. People United by Impact.',
    description: 'The approved public leadership showcase copy.',
    direction: 'LEFT' as const,
    speedSeconds: 32,
  };
  assert.equal(leadershipShowcaseContentSchema.safeParse(showcase).success, true);
  assert.equal(samePublishedLeadershipShowcase({ ...showcase, publishedSnapshot: { ...showcase } }), true);
  assert.equal(samePublishedLeadershipShowcase({ ...showcase, headline: 'Draft headline', publishedSnapshot: { ...showcase } }), false);
  assert.equal(leadershipShowcaseContentSchema.safeParse({ ...showcase, speedSeconds: 1 }).success, false);
});

test('private-media preview fallback only accepts portraits in public published snapshots', () => {
  const publishedSnapshot = teamMemberPublicContent(validMember);
  assert.equal(publicTeamMemberReferencesMedia(record('live-member'), portrait, now), true);
  assert.equal(publicTeamMemberReferencesMedia(record('draft-member', { status: 'DRAFT' }), portrait, now), false);
  assert.equal(publicTeamMemberReferencesMedia(record('future-member', { publishedAt: new Date('2026-12-20T00:00:00.000Z') }), portrait, now), false);
  assert.equal(publicTeamMemberReferencesMedia(record('disabled-member', {}, { ...publishedSnapshot, isEnabled: false }), portrait, now), false);

  const edited = { ...validMember, portraitUrl: '/api/content/media/zyxwvutsrqponmlkjihgfe' };
  assert.equal(publicTeamMemberReferencesMedia(record('working-edit', {}, publishedSnapshot), edited.portraitUrl!, now), false);
  assert.equal(publicTeamMemberReferencesMedia(record('working-edit', {}, publishedSnapshot), portrait, now), true);
});
