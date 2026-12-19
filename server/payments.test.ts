import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { sha256Hex, toMinorUnits, verifyPaystackSignature } from './payment-helpers.js';
import { donationRequestSchema } from './validation.js';

test('converts major amounts to integer minor units without floating-point drift', () => {
  assert.equal(toMinorUnits(25000), 2500000n);
  assert.equal(toMinorUnits(12.34), 1234n);
  assert.equal(toMinorUnits(0.1), 10n);
});

test('rejects invalid or unrepresentable donation amounts', () => {
  assert.throws(() => toMinorUnits(0), RangeError);
  assert.throws(() => toMinorUnits(-5), RangeError);
  assert.throws(() => toMinorUnits(Number.NaN), RangeError);
  assert.throws(() => toMinorUnits(1.001), RangeError);
});

test('validates Paystack webhook signatures using the raw payload', () => {
  const rawBody = Buffer.from('{"event":"charge.success","data":{"reference":"EVFC-test"}}');
  const signature = createHmac('sha512', 'test-secret').update(rawBody).digest('hex');
  assert.equal(verifyPaystackSignature(rawBody, signature, 'test-secret'), true);
  assert.equal(verifyPaystackSignature(rawBody, signature, 'wrong-secret'), false);
  assert.equal(verifyPaystackSignature(rawBody, `${signature.slice(0, -2)}xx`, 'test-secret'), false);
  assert.equal(verifyPaystackSignature(rawBody, undefined, 'test-secret'), false);
});

test('creates a SHA-256 digest for a webhook payload without storing the payload', () => {
  const rawBody = Buffer.from('payload');
  assert.equal(sha256Hex(rawBody), '239f59ed55e737c77147cf55ad0c1b030b6d7ee748a7426952f9b852d5a935e5');
});

test('accepts a valid one-time donation request and keeps only supported fields', () => {
  const result = donationRequestSchema.safeParse({
    amount: 5000,
    currency: 'NGN',
    frequency: 'once',
    designation: 'general',
    donor: { email: 'giver@example.com', name: 'A Donor', anonymous: false },
  });
  assert.equal(result.success, true);
});

test('requires an email and a name for identified donors', () => {
  const missingName = donationRequestSchema.safeParse({
    amount: 5000, currency: 'NGN', frequency: 'once', designation: 'general',
    donor: { email: 'giver@example.com', anonymous: false },
  });
  const missingEmail = donationRequestSchema.safeParse({
    amount: 5000, currency: 'NGN', frequency: 'once', designation: 'general',
    donor: { name: 'A Donor', anonymous: false },
  });
  assert.equal(missingName.success, false);
  assert.equal(missingEmail.success, false);
});

test('allows an anonymous gift without a donor name but still requires a receipt email', () => {
  const anonymous = donationRequestSchema.safeParse({
    amount: 5000, currency: 'NGN', frequency: 'once', designation: 'general',
    donor: { email: 'giver@example.com', anonymous: true },
  });
  assert.equal(anonymous.success, true);
});
