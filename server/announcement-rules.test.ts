import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { announcementBarEffectiveEnabled, announcementBarSchema, defaultAnnouncementBar, defaultAnnouncementMessages, resolveAnnouncementBar } from './announcement-rules.js';

describe('announcement bar rules', () => {
  it('ships the humanity, compassion and hope message set by default', () => {
    const config = defaultAnnouncementBar();
    assert.equal(config.enabled, true);
    assert.equal(config.label, 'HUMANITY • COMPASSION • HOPE');
    assert.equal(config.messages.length, 9);
    assert.deepEqual(config.messages, defaultAnnouncementMessages);
    assert.equal(config.ctaLink, '/donate');
    assert.equal(announcementBarSchema.safeParse(config).success, true);
  });

  it('enforces brand colors, message limits and animation bounds', () => {
    const base = defaultAnnouncementBar();
    assert.equal(announcementBarSchema.safeParse({ ...base, textColor: 'forest', backgroundColor: 'forest' }).success, false, 'text must differ from background');
    assert.equal(announcementBarSchema.safeParse({ ...base, durationSeconds: 5 }).success, false, 'too fast');
    assert.equal(announcementBarSchema.safeParse({ ...base, durationSeconds: 400 }).success, false, 'too slow');
    assert.equal(announcementBarSchema.safeParse({ ...base, heightPx: 20 }).success, false, 'too slim');
    assert.equal(announcementBarSchema.safeParse({ ...base, heightPx: 90 }).success, false, 'too tall');
    assert.equal(announcementBarSchema.safeParse({ ...base, messages: [] }).success, false);
    assert.equal(announcementBarSchema.safeParse({ ...base, messages: Array.from({ length: 41 }, (_, i) => `Message ${i}`) }).success, false);
    assert.equal(announcementBarSchema.safeParse({ ...base, direction: 'up' }).success, false);
  });

  it('validates the optional donation CTA link', () => {
    const base = defaultAnnouncementBar();
    assert.equal(announcementBarSchema.safeParse({ ...base, ctaLink: '/donate' }).success, true);
    assert.equal(announcementBarSchema.safeParse({ ...base, ctaLink: 'https://evfc.example/give' }).success, true);
    assert.equal(announcementBarSchema.safeParse({ ...base, ctaLink: 'javascript:alert(1)' }).success, false);
    assert.equal(announcementBarSchema.safeParse({ ...base, ctaLink: '//evil.example' }).success, false);
    assert.equal(announcementBarSchema.safeParse({ ...base, ctaEnabled: true, ctaText: '' }).success, false);
  });

  it('honours the publication schedule window', () => {
    const base = defaultAnnouncementBar();
    const now = new Date('2026-06-15T12:00:00Z');
    assert.equal(announcementBarEffectiveEnabled(base, now), true);
    assert.equal(announcementBarEffectiveEnabled({ ...base, enabled: false }, now), false);
    assert.equal(announcementBarEffectiveEnabled({ ...base, startsAt: '2026-06-01T00:00:00.000Z', endsAt: '2026-07-01T00:00:00.000Z' }, now), true);
    assert.equal(announcementBarEffectiveEnabled({ ...base, startsAt: '2026-07-01T00:00:00.000Z', endsAt: null }, now), false, 'not started yet');
    assert.equal(announcementBarEffectiveEnabled({ ...base, startsAt: null, endsAt: '2026-06-01T00:00:00.000Z' }, now), false, 'already ended');
    assert.equal(announcementBarSchema.safeParse({ ...base, startsAt: '2026-07-01T00:00:00.000Z', endsAt: '2026-06-01T00:00:00.000Z' }).success, false, 'inverted window rejected');
  });

  it('falls back to the shipped default when a stored value is missing or corrupt', () => {
    const fallback = resolveAnnouncementBar(null);
    assert.equal(fallback.config.label, 'HUMANITY • COMPASSION • HOPE');
    assert.equal(fallback.effectiveEnabled, true);
    const corrupt = resolveAnnouncementBar({ enabled: 'yes', messages: 'not-an-array' });
    assert.equal(corrupt.config.messages.length, 9);
    const disabled = resolveAnnouncementBar({ ...defaultAnnouncementBar(), enabled: false });
    assert.equal(disabled.effectiveEnabled, false);
  });
});
