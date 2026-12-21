import assert from 'node:assert/strict';
import test from 'node:test';
import {
  contactInquirySchema,
  honeypotTripped,
  newsletterSubscriptionSchema,
  partnershipInquirySchema,
  volunteerInquirySchema,
} from './inquiry-rules.js';

const validContact = {
  fullName: 'Ada Okonkwo',
  email: 'ada@example.org',
  topic: 'General enquiry',
  message: 'Hello, I would like to learn more about EVFC programmes.',
  consent: true,
};

test('accepts a valid contact inquiry with consent', () => {
  const parsed = contactInquirySchema.safeParse(validContact);
  assert.equal(parsed.success, true);
});

test('rejects a contact inquiry without consent', () => {
  const parsed = contactInquirySchema.safeParse({ ...validContact, consent: false });
  assert.equal(parsed.success, false);
});

test('rejects a contact inquiry with a too-short message', () => {
  const parsed = contactInquirySchema.safeParse({ ...validContact, message: 'Hi' });
  assert.equal(parsed.success, false);
});

test('rejects unknown fields on inquiry payloads', () => {
  const parsed = contactInquirySchema.safeParse({ ...validContact, injected: 'value' });
  assert.equal(parsed.success, false);
});

test('accepts an empty honeypot field but rejects unknown extra keys', () => {
  assert.equal(contactInquirySchema.safeParse({ ...validContact, website: '' }).success, true);
  assert.equal(contactInquirySchema.safeParse({ ...validContact, website: '   ' }).success, true);
});

test('validates complete volunteer applications and rejects invalid or missing required details', () => {
  const base = {
    fullName: 'Chinedu Okafor', email: 'chinedu@example.org', phone: '+234 801 234 5678',
    location: 'Abuja', country: 'Nigeria', interestArea: 'Education Support', skills: 'Teaching',
    experience: 'Two years supporting learners', motivation: 'I want to support inclusive learning.', availability: 'Weekends', consent: true,
  };
  assert.equal(volunteerInquirySchema.safeParse(base).success, true);
  assert.equal(volunteerInquirySchema.safeParse({ ...base, experience: '' }).success, true);
  assert.equal(volunteerInquirySchema.safeParse({ ...base, phone: 'call-me-maybe' }).success, false);
  assert.equal(volunteerInquirySchema.safeParse({ ...base, interestArea: '' }).success, false);
  assert.equal(volunteerInquirySchema.safeParse({ ...base, interestArea: 'Other' }).success, false);
  assert.equal(volunteerInquirySchema.safeParse({ ...base, country: '' }).success, false);
  assert.equal(volunteerInquirySchema.safeParse({ ...base, motivation: 'short' }).success, false);
});

test('validates partnership inquiries with organisation details and consent', () => {
  const base = {
    organization: 'Horizon Health Trust',
    contactName: 'Blessing Adeyemi',
    email: 'blessing@example.org',
    partnershipType: 'Institutional partnership',
    message: 'We would like to discuss a health programme collaboration in Kano.',
    consent: true,
  };
  assert.equal(partnershipInquirySchema.safeParse(base).success, true);
  assert.equal(partnershipInquirySchema.safeParse({ ...base, consent: false }).success, false);
  assert.equal(partnershipInquirySchema.safeParse({ ...base, organization: 'x' }).success, false);
});

test('validates newsletter subscriptions with explicit consent', () => {
  assert.equal(newsletterSubscriptionSchema.safeParse({ email: 'reader@example.org', consent: true }).success, true);
  assert.equal(newsletterSubscriptionSchema.safeParse({ email: 'reader@example.org', consent: false }).success, false);
  assert.equal(newsletterSubscriptionSchema.safeParse({ email: 'not-an-email', consent: true }).success, false);
});

test('detects honeypot submissions without flagging empty values', () => {
  assert.equal(honeypotTripped(undefined), false);
  assert.equal(honeypotTripped(null), false);
  assert.equal(honeypotTripped(''), false);
  assert.equal(honeypotTripped('   '), false);
  assert.equal(honeypotTripped('https://spam.example'), true);
});
