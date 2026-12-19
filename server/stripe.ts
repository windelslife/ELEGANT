import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { checkoutUrlAllowed } from './gateway-rules.js';

export class StripeError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'StripeError';
    this.code = code;
  }
}

async function stripeRequest<T>(secretKey: string, path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`https://api.stripe.com${path}`, {
      ...init,
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${secretKey}`,
        ...(init?.body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new StripeError('PROVIDER_UNAVAILABLE');
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new StripeError('PROVIDER_INVALID_RESPONSE');
  }
  if (!response.ok) throw new StripeError('PROVIDER_REQUEST_FAILED');
  return body as T;
}

function formEncode(value: Record<string, unknown>, prefix = ''): string {
  const parts: string[] = [];
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined || entry === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(entry)) {
      entry.forEach((item, index) => {
        if (typeof item === 'object' && item !== null) parts.push(formEncode(item as Record<string, unknown>, `${name}[${index}]`));
        else parts.push(`${encodeURIComponent(`${name}[${index}]`)}=${encodeURIComponent(String(item))}`);
      });
    } else if (typeof entry === 'object') {
      parts.push(formEncode(entry as Record<string, unknown>, name));
    } else {
      parts.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(entry))}`);
    }
  }
  return parts.join('&');
}

const sessionSchema = z.object({
  id: z.string(),
  status: z.string(),
  payment_status: z.string(),
  amount_total: z.number().nullable(),
  currency: z.string(),
  payment_intent: z.union([z.string(), z.null()]).optional(),
  subscription: z.union([z.string(), z.null()]).optional(),
  metadata: z.record(z.string(), z.string()).optional(),
}).passthrough();

export type StripeCheckoutSession = z.infer<typeof sessionSchema>;

export async function createStripeCheckoutSession(input: {
  secretKey: string;
  amountMinor: bigint;
  currency: string;
  reference: string;
  email: string;
  mode: 'payment' | 'subscription';
  successUrl: string;
  cancelUrl: string;
}) {
  const amount = Number(input.amountMinor);
  const body: Record<string, unknown> = {
    mode: input.mode,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    customer_email: input.email,
    'metadata[reference]': input.reference,
    line_items: [{
      quantity: 1,
      price_data: {
        currency: input.currency.toLowerCase(),
        unit_amount: amount,
        product_data: { name: 'EVFC donation', description: `Donation ${input.reference}` },
        ...(input.mode === 'subscription' ? { recurring: { interval: 'month' } } : {}),
      },
    }],
    ...(input.mode === 'subscription' ? { 'subscription_data[metadata][reference]': input.reference } : {}),
  };
  const session = await stripeRequest<{ id: string; url: string }>(input.secretKey, '/v1/checkout/sessions', {
    method: 'POST',
    body: formEncode(body),
  });
  if (!session.id || !session.url || !checkoutUrlAllowed(session.url, 'STRIPE')) throw new StripeError('PROVIDER_RETURNED_UNSAFE_CHECKOUT_URL');
  return { checkoutUrl: session.url, providerReference: session.id };
}

export async function retrieveStripeCheckoutSession(secretKey: string, sessionId: string) {
  const session = await stripeRequest<StripeCheckoutSession>(secretKey, `/v1/checkout/sessions/${encodeURIComponent(sessionId)}`);
  const parsed = sessionSchema.safeParse(session);
  if (!parsed.success) throw new StripeError('PROVIDER_INVALID_RESPONSE');
  return parsed.data;
}

const subscriptionSchema = z.object({
  id: z.string(),
  status: z.string(),
  metadata: z.record(z.string(), z.string()).optional(),
}).passthrough();

/**
 * Reads a Stripe subscription. Recurring renewal invoices carry only the subscription id,
 * so the original donation reference is recovered from the metadata we set at checkout.
 */
export async function retrieveStripeSubscription(secretKey: string, subscriptionId: string) {
  const subscription = await stripeRequest<unknown>(secretKey, `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`);
  const parsed = subscriptionSchema.safeParse(subscription);
  if (!parsed.success) throw new StripeError('PROVIDER_INVALID_RESPONSE');
  return parsed.data;
}

/**
 * Stripe signs webhooks as `t=<unix>,v1=<hex>` where v1 = HMAC-SHA256 of `${t}.${payload}`.
 * The timestamp must be within the tolerance window to prevent replay.
 */
export function verifyStripeWebhookSignature(rawBody: Buffer, header: string | undefined, secret: string, toleranceSeconds = 300, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  if (!header || !secret) return false;
  const parts = header.split(',').map((part) => part.trim());
  const timestamp = parts.find((part) => part.startsWith('t='))?.slice(2);
  const signatures = parts.filter((part) => part.startsWith('v1=')).map((part) => part.slice(3));
  if (!timestamp || !/^\d+$/.test(timestamp) || !signatures.length) return false;
  const age = nowSeconds - Number(timestamp);
  if (!Number.isFinite(age) || Math.abs(age) > toleranceSeconds) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody.toString('utf8')}`).digest('hex');
  return signatures.some((signature) => {
    try {
      const received = Buffer.from(signature, 'hex');
      const expectedBuffer = Buffer.from(expected, 'hex');
      return received.length === expectedBuffer.length && timingSafeEqual(received, expectedBuffer);
    } catch {
      return false;
    }
  });
}

/** Refunds a charge or PaymentIntent in full. Returns the Stripe refund ID. */
export async function createStripeRefund(input: { secretKey: string; target: { charge?: string; payment_intent?: string } }) {
  if (!input.target.charge && !input.target.payment_intent) throw new StripeError('PROVIDER_REQUEST_FAILED');
  const refund = await stripeRequest<{ id: string }>(input.secretKey, '/v1/refunds', {
    method: 'POST',
    body: formEncode({ ...(input.target.charge ? { charge: input.target.charge } : {}), ...(input.target.payment_intent ? { payment_intent: input.target.payment_intent } : {}) }),
  });
  if (!refund.id || !refund.id.startsWith('re_')) throw new StripeError('PROVIDER_INVALID_RESPONSE');
  return { providerRefundId: refund.id };
}
