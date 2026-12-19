import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { consentTextDefault, csvEscape, doubleOptInEnabled, newToken, newsletterCampaignSchema, newsletterSourceSchema, sendableSubscriberWhere, subscriberQuerySchema, unsubscribeUrl } from './newsletter-rules.js';
import { honeypotTripped, newsletterSubscriptionSchema } from './inquiry-rules.js';

describe('newsletter subscription rules', () => {
  it('requires a valid email and explicit consent', () => {
    const good = newsletterSubscriptionSchema.safeParse({ email: 'reader@example.com', consent: true, website: '' });
    assert.equal(good.success, true);
    assert.equal(newsletterSubscriptionSchema.safeParse({ email: 'reader@example.com', consent: false, website: '' }).success, false);
    assert.equal(newsletterSubscriptionSchema.safeParse({ email: 'not-an-email', consent: true, website: '' }).success, false);
    assert.equal(honeypotTripped('bot.example'), true);
    assert.equal(honeypotTripped(''), false);
  });

  it('accepts only known subscription sources and validates campaign content', () => {
    assert.equal(newsletterSourceSchema.safeParse('footer_form').success, true);
    assert.equal(newsletterSourceSchema.safeParse('evil_source').success, false);
    assert.equal(newsletterCampaignSchema.safeParse({ subject: 'Hello friends', body: 'A long enough newsletter body for validation.' }).success, false === false);
    assert.equal(newsletterCampaignSchema.safeParse({ subject: 'Hi', body: 'Short body that is long enough though.' }).success, false);
    assert.equal(newsletterCampaignSchema.safeParse({ subject: 'Hello friends', body: 'Short' }).success, false);
  });

  it('only marks SUBSCRIBED records as campaign recipients', () => {
    assert.deepEqual(sendableSubscriberWhere, { status: 'SUBSCRIBED' });
    assert.notEqual(sendableSubscriberWhere.status, 'UNSUBSCRIBED');
    assert.notEqual(sendableSubscriberWhere.status, 'PENDING');
  });

  it('escapes CSV cells and generates unlinkable tokens', () => {
    assert.equal(csvEscape('plain'), 'plain');
    assert.equal(csvEscape('with,comma'), '"with,comma"');
    assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
    assert.equal(csvEscape('line\nbreak'), '"line\nbreak"');
    assert.equal(csvEscape(null), '');
    const token = newToken();
    assert.match(token, /^[0-9a-f]{48}$/);
    assert.notEqual(newToken(), token);
    assert.equal(consentTextDefault.includes('unsubscribe at any time'), true);
  });

  it('builds unsubscribe links only from a configured base URL and honours the opt-in flag', () => {
    const previous = process.env.APP_BASE_URL;
    delete process.env.APP_BASE_URL;
    assert.equal(unsubscribeUrl('abc'), null);
    process.env.APP_BASE_URL = 'https://evfc.example';
    assert.equal(unsubscribeUrl('abc'), 'https://evfc.example/newsletter/unsubscribe?token=abc');
    const previousOptIn = process.env.NEWSLETTER_DOUBLE_OPT_IN;
    delete process.env.NEWSLETTER_DOUBLE_OPT_IN;
    assert.equal(doubleOptInEnabled(), false);
    process.env.NEWSLETTER_DOUBLE_OPT_IN = 'true';
    assert.equal(doubleOptInEnabled(), true);
    if (previousOptIn === undefined) delete process.env.NEWSLETTER_DOUBLE_OPT_IN; else process.env.NEWSLETTER_DOUBLE_OPT_IN = previousOptIn;
    if (previous === undefined) delete process.env.APP_BASE_URL; else process.env.APP_BASE_URL = previous;
  });

  it('validates subscriber list queries', () => {
    assert.equal(subscriberQuerySchema.safeParse({ status: 'SUBSCRIBED', search: 'a@b.co', limit: 50 }).success, true);
    assert.equal(subscriberQuerySchema.safeParse({ status: 'NOPE' }).success, false);
    assert.equal(subscriberQuerySchema.safeParse({ limit: 9999 }).success, false);
  });
});
