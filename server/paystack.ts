import { z } from 'zod';

const initializeResponseSchema = z.object({
  status: z.boolean(),
  data: z.object({
    authorization_url: z.string().url(),
    access_code: z.string().min(1),
    reference: z.string().min(1),
  }),
});

const verifyResponseSchema = z.object({
  status: z.boolean(),
  data: z.object({
    id: z.union([z.string(), z.number()]),
    reference: z.string(),
    status: z.string(),
    amount: z.number().int().nonnegative(),
    currency: z.string().length(3),
  }),
});

export class PaystackError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'PaystackError';
    this.code = code;
  }
}

async function requestPaystack(url: string, secret: string, init?: RequestInit) {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(12_000),
      headers: {
        Authorization: `Bearer ${secret}`,
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new PaystackError('PROVIDER_UNAVAILABLE');
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new PaystackError('PROVIDER_INVALID_RESPONSE');
  }
  if (!response.ok) throw new PaystackError('PROVIDER_REQUEST_FAILED');
  return body;
}

export async function initializePaystackTransaction(input: {
  secret: string;
  email: string;
  amountMinor: bigint;
  currency: string;
  reference: string;
  callbackUrl: string;
  metadata: Record<string, string | boolean>;
}) {
  const result = await requestPaystack('https://api.paystack.co/transaction/initialize', input.secret, {
    method: 'POST',
    body: JSON.stringify({
      email: input.email,
      amount: input.amountMinor.toString(),
      currency: input.currency,
      reference: input.reference,
      callback_url: input.callbackUrl,
      metadata: input.metadata,
    }),
  });
  const parsed = initializeResponseSchema.safeParse(result);
  if (!parsed.success || !parsed.data.status) throw new PaystackError('PROVIDER_REJECTED_INITIALIZATION');
  const authorizationUrl = new URL(parsed.data.data.authorization_url);
  if (authorizationUrl.protocol !== 'https:' || authorizationUrl.hostname !== 'checkout.paystack.com') {
    throw new PaystackError('PROVIDER_RETURNED_UNSAFE_CHECKOUT_URL');
  }
  if (parsed.data.data.reference !== input.reference) throw new PaystackError('PROVIDER_REFERENCE_MISMATCH');
  return { authorizationUrl: authorizationUrl.toString(), providerReference: parsed.data.data.reference };
}

export async function verifyPaystackTransaction(secret: string, reference: string) {
  const safeReference = encodeURIComponent(reference);
  const result = await requestPaystack(`https://api.paystack.co/transaction/verify/${safeReference}`, secret);
  const parsed = verifyResponseSchema.safeParse(result);
  if (!parsed.success || !parsed.data.status) throw new PaystackError('PROVIDER_VERIFICATION_FAILED');
  const transaction = parsed.data.data;
  return {
    id: String(transaction.id),
    reference: transaction.reference,
    status: transaction.status,
    amountMinor: BigInt(transaction.amount),
    currency: transaction.currency.toUpperCase(),
  };
}

const refundResponseSchema = z.object({
  status: z.boolean(),
  data: z.object({ refund_id: z.union([z.string(), z.number()]) }).passthrough(),
}).passthrough();

/** Requests a full refund of a verified transaction. Refund IDs feed the audit trail. */
export async function refundPaystackTransaction(input: { secret: string; transaction: string }) {
  const result = await requestPaystack('https://api.paystack.co/refund', input.secret, {
    method: 'POST',
    body: JSON.stringify({ transaction: input.transaction }),
  });
  const parsed = refundResponseSchema.safeParse(result);
  if (!parsed.success || !parsed.data.status) throw new PaystackError('PROVIDER_REQUEST_FAILED');
  return { providerRefundId: String(parsed.data.data.refund_id) };
}
