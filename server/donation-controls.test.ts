import assert from 'node:assert/strict';
import test from 'node:test';
import { DonationStatus } from '@prisma/client';
import { allowedNextStatuses, canManuallySetStatus, isRefundEligible, refundRequestSchema, refundableStripeTarget, statusChangeSchema } from './donation-controls.js';

test('manual corrections can only move reconciliation states, never confirmed money', () => {
  assert.deepEqual(allowedNextStatuses(DonationStatus.PENDING), ['SUCCEEDED', 'FAILED', 'CANCELLED']);
  assert.deepEqual(allowedNextStatuses(DonationStatus.FAILED), ['PENDING', 'SUCCEEDED', 'CANCELLED']);
  assert.deepEqual(allowedNextStatuses(DonationStatus.CANCELLED), ['PENDING', 'SUCCEEDED']);
  assert.deepEqual(allowedNextStatuses(DonationStatus.SUCCEEDED), []);
  assert.deepEqual(allowedNextStatuses(DonationStatus.REFUNDED), []);
  assert.deepEqual(allowedNextStatuses(DonationStatus.PARTIALLY_REFUNDED), []);
  assert.equal(canManuallySetStatus(DonationStatus.PENDING, DonationStatus.SUCCEEDED), true);
  assert.equal(canManuallySetStatus(DonationStatus.SUCCEEDED, DonationStatus.REFUNDED), false, 'refunds must go through the refund flow');
  assert.equal(canManuallySetStatus(DonationStatus.SUCCEEDED, DonationStatus.FAILED), false);
  assert.equal(canManuallySetStatus(DonationStatus.REFUNDED, DonationStatus.SUCCEEDED), false);
  assert.equal(canManuallySetStatus(DonationStatus.PENDING, DonationStatus.PENDING), false, 'no-op transitions rejected');
});

test('a status change demands an audit reason of at least ten characters', () => {
  assert.equal(statusChangeSchema.safeParse({ status: DonationStatus.FAILED, reason: 'Bank transfer never arrived.' }).success, true);
  assert.equal(statusChangeSchema.safeParse({ status: DonationStatus.FAILED, reason: 'no' }).success, false);
  assert.equal(statusChangeSchema.safeParse({ status: DonationStatus.FAILED }).success, false);
  assert.equal(statusChangeSchema.safeParse({ status: 'NOT_A_STATUS', reason: 'Long enough reason text.' }).success, false);
  assert.equal(statusChangeSchema.safeParse({ status: DonationStatus.REFUNDED, reason: 'Trying to skip the refund flow.' }).success, true, 'schema allows any enum; the transition matrix blocks it later');
});

test('refunds are limited to completed or partially refunded gifts and carry an optional reason', () => {
  assert.equal(isRefundEligible(DonationStatus.SUCCEEDED), true);
  assert.equal(isRefundEligible(DonationStatus.PARTIALLY_REFUNDED), true);
  assert.equal(isRefundEligible(DonationStatus.PENDING), false);
  assert.equal(isRefundEligible(DonationStatus.REFUNDED), false, 'never refund the same gift twice');
  assert.equal(refundRequestSchema.safeParse({}).success, true);
  assert.equal(refundRequestSchema.safeParse({ reason: 'Donor requested cancellation.' }).success, true);
  assert.equal(refundRequestSchema.safeParse({ reason: 'x'.repeat(501) }).success, false);
});

test('Stripe refunds target charges or PaymentIntents only', () => {
  assert.deepEqual(refundableStripeTarget('pi_3abc'), { payment_intent: 'pi_3abc' });
  assert.deepEqual(refundableStripeTarget('ch_1abc'), { charge: 'ch_1abc' });
  assert.equal(refundableStripeTarget('sub_1abc'), null, 'subscription IDs cannot be refunded directly');
  assert.equal(refundableStripeTarget('cs_1abc'), null, 'checkout session IDs cannot be refunded directly');
  assert.equal(refundableStripeTarget(null), null);
});
