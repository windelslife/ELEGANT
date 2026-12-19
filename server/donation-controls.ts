import { DonationStatus } from '@prisma/client';
import { z } from 'zod';

/**
 * Staff may only move a donation between reconciliation states. The money-confirmed
 * states (SUCCEEDED, PARTIALLY_REFUNDED, REFUNDED) are reachable exclusively through
 * provider verification or the refund flow — never by a manual status pick.
 */
export const manualStatusTransitions: Record<DonationStatus, readonly DonationStatus[]> = {
  PENDING: [DonationStatus.SUCCEEDED, DonationStatus.FAILED, DonationStatus.CANCELLED],
  FAILED: [DonationStatus.PENDING, DonationStatus.SUCCEEDED, DonationStatus.CANCELLED],
  CANCELLED: [DonationStatus.PENDING, DonationStatus.SUCCEEDED],
  SUCCEEDED: [],
  PARTIALLY_REFUNDED: [],
  REFUNDED: [],
};

export function canManuallySetStatus(from: DonationStatus, to: DonationStatus) {
  return from !== to && (manualStatusTransitions[from] ?? []).includes(to);
}

/** The statuses a manual correction may start from, for UI selects and validation. */
export function allowedNextStatuses(from: DonationStatus): DonationStatus[] {
  return [...(manualStatusTransitions[from] ?? [])];
}

export const statusChangeSchema = z.object({
  status: z.nativeEnum(DonationStatus),
  reason: z.string().trim().min(10, 'Give a reason of at least 10 characters for the audit record.').max(500),
}).strict();

export const refundRequestSchema = z.object({
  reason: z.string().trim().max(500).optional(),
}).strict();

/** Only completed money can be refunded, and only for the outstanding balance. */
export function isRefundEligible(status: DonationStatus) {
  return status === DonationStatus.SUCCEEDED || status === DonationStatus.PARTIALLY_REFUNDED;
}

/**
 * Provider transaction IDs the refund APIs can act on directly. Stripe refunds need a
 * charge or PaymentIntent — renewal records store a subscription ID instead, which must
 * be refunded from the provider dashboard against the specific invoice charge.
 */
export function refundableStripeTarget(providerTransactionId: string | null): { charge?: string; payment_intent?: string } | null {
  if (!providerTransactionId) return null;
  if (providerTransactionId.startsWith('pi_')) return { payment_intent: providerTransactionId };
  if (providerTransactionId.startsWith('ch_')) return { charge: providerTransactionId };
  return null;
}
