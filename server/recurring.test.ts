import assert from 'node:assert/strict';
import test from 'node:test';
import { paypalPlanPrice, paypalSubscriptionOutcome } from './paypal.js';
import { isInitialSubscriptionPayment } from './payment-helpers.js';

test('formats PayPal plan prices from minor currency units', () => {
  assert.equal(paypalPlanPrice(2599n), '25.99');
  assert.equal(paypalPlanPrice(100n), '1.00');
  assert.equal(paypalPlanPrice(5n), '0.05');
  assert.equal(paypalPlanPrice(0n), '0.00');
});

test('maps PayPal subscription statuses onto donation verification outcomes', () => {
  assert.equal(paypalSubscriptionOutcome('ACTIVE'), 'SUCCEEDED');
  assert.equal(paypalSubscriptionOutcome('APPROVED'), 'PENDING');
  assert.equal(paypalSubscriptionOutcome('CREATED'), 'PENDING');
  assert.equal(paypalSubscriptionOutcome('SUSPENDED'), 'CANCELLED');
  assert.equal(paypalSubscriptionOutcome('CANCELLED'), 'CANCELLED');
  assert.equal(paypalSubscriptionOutcome('EXPIRED'), 'CANCELLED');
});

test('treats a payment inside the activation window as the original gift, not a renewal', () => {
  const confirmedAt = new Date('2026-12-01T10:00:00.000Z');
  const withinWindow = confirmedAt.getTime() + 60_000;
  const nextCycle = confirmedAt.getTime() + 31 * 24 * 60 * 60 * 1000;
  assert.equal(isInitialSubscriptionPayment(confirmedAt, withinWindow), true);
  assert.equal(isInitialSubscriptionPayment(confirmedAt, nextCycle), false);
  assert.equal(isInitialSubscriptionPayment(null, nextCycle), true, 'an unconfirmed original gift always owns its first payment');
  assert.equal(isInitialSubscriptionPayment(confirmedAt, Number.NaN, confirmedAt.getTime() + 60_000), true, 'an unparseable event time falls back to now');
});
