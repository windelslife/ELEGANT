import { z } from 'zod';
import { checkoutUrlAllowed, majorNumberToMinor } from './gateway-rules.js';

const initializeResponseSchema = z.object({
  status: z.string(),
  message: z.string().optional(),
  data: z.object({
    link: z.string().min(1),
    tx_ref: z.string().min(1),
    id: z.union([z.string(), z.number()]).optional(),
  }).passthrough(),
}).passthrough();

const verifyResponseSchema = z.object({
  status: z.string(),
  data: z.object({
    id: z.union([z.string(), z.number()]),
    tx_ref: z.string(),
    flw_ref: z.string().optional(),
    amount: z.number(),
    currency: z.string().length(3),
    status: z.string(),
  }).passthrough(),
}).passthrough();

export class FlutterwaveError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'FlutterwaveError';
    this.code = code;
  }
}

async function requestFlutterwave(url: string, secret: string, init?: RequestInit) {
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
    throw new FlutterwaveError('PROVIDER_UNAVAILABLE');
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new FlutterwaveError('PROVIDER_INVALID_RESPONSE');
  }
  if (!response.ok) throw new FlutterwaveError('PROVIDER_REQUEST_FAILED');
  return body;
}

export async function initializeFlutterwaveCheckout(input: {
  secretKey: string;
  email: string;
  name?: string | null;
  amountMinor: bigint;
  currency: string;
  txRef: string;
  callbackUrl: string;
  metadata: Record<string, string>;
}) {
  const result = await requestFlutterwave('https://api.flutterwave.com/v3/transactions/initialize', input.secretKey, {
    method: 'POST',
    body: JSON.stringify({
      tx_ref: input.txRef,
      amount: Number(input.amountMinor) / 100,
      currency: input.currency,
      email: input.email,
      name: input.name || undefined,
      redirect_url: input.callbackUrl,
      meta: input.metadata,
      customizations: { title: 'EVFC donation', logo: undefined },
    }),
  });
  const parsed = initializeResponseSchema.safeParse(result);
  if (!parsed.success || parsed.data.status !== 'success') throw new FlutterwaveError('PROVIDER_REJECTED_INITIALIZATION');
  if (parsed.data.data.tx_ref !== input.txRef) throw new FlutterwaveError('PROVIDER_REFERENCE_MISMATCH');
  if (!checkoutUrlAllowed(parsed.data.data.link, 'FLUTTERWAVE')) throw new FlutterwaveError('PROVIDER_RETURNED_UNSAFE_CHECKOUT_URL');
  return { checkoutUrl: parsed.data.data.link, providerReference: parsed.data.data.tx_ref };
}

export async function verifyFlutterwaveTransaction(secretKey: string, txRef: string) {
  const result = await requestFlutterwave(`https://api.flutterwave.com/v3/transactions/verify_by_reference?reference=${encodeURIComponent(txRef)}`, secretKey);
  const parsed = verifyResponseSchema.safeParse(result);
  if (!parsed.success || parsed.data.status !== 'success') throw new FlutterwaveError('PROVIDER_VERIFICATION_FAILED');
  const data = parsed.data.data;
  if (data.tx_ref !== txRef) throw new FlutterwaveError('PROVIDER_REFERENCE_MISMATCH');
  return {
    id: String(data.id),
    reference: data.tx_ref,
    status: data.status,
    amountMinor: majorNumberToMinor(data.amount),
    currency: data.currency.toUpperCase(),
  };
}

/** Flutterwave signs webhooks with the plain `verif-hash` header set to the account's secret hash. */
export function verifyFlutterwaveSignature(signature: string | undefined, secretHash: string): boolean {
  if (!signature || !secretHash) return false;
  const expected = Buffer.from(secretHash);
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqualBuffer(expected, received);
}

function timingSafeEqualBuffer(a: Buffer, b: Buffer) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length && i < b.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

const refundResponseSchema = z.object({
  status: z.string(),
  data: z.object({ id: z.union([z.string(), z.number()]) }).passthrough(),
}).passthrough();

/** Requests a full refund against the charge ID recorded at confirmation time. */
export async function refundFlutterwaveTransaction(input: { secretKey: string; txid: string }) {
  const result = await requestFlutterwave('https://api.flutterwave.com/v2/refunds', input.secretKey, {
    method: 'POST',
    body: JSON.stringify({ txid: input.txid }),
  });
  const parsed = refundResponseSchema.safeParse(result);
  if (!parsed.success || parsed.data.status !== 'success') throw new FlutterwaveError('PROVIDER_REQUEST_FAILED');
  return { providerRefundId: String(parsed.data.data.id) };
}
