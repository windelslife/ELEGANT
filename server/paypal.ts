import { z } from 'zod';
import { checkoutUrlAllowed, majorDecimalToMinor } from './gateway-rules.js';

export class PayPalError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'PayPalError';
    this.code = code;
  }
}

function apiHost(mode: 'sandbox' | 'live') {
  return mode === 'live' ? 'api-m.paypal.com' : 'api-m.sandbox.paypal.com';
}

let cachedToken: { value: string; expiresAt: number; key: string } | null = null;

export async function getPayPalAccessToken(clientId: string, clientSecret: string, mode: 'sandbox' | 'live') {
  const cacheKey = `${mode}:${clientId}`;
  if (cachedToken && cachedToken.key === cacheKey && cachedToken.expiresAt > Date.now() + 30_000) return cachedToken.value;
  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  let response: Response;
  try {
    response = await fetch(`https://${apiHost(mode)}/v1/oauth2/token`, {
      method: 'POST',
      signal: AbortSignal.timeout(12_000),
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: 'grant_type=client_credentials',
    });
  } catch {
    throw new PayPalError('PROVIDER_UNAVAILABLE');
  }
  if (!response.ok) throw new PayPalError('PROVIDER_AUTH_FAILED');
  const body = await response.json() as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new PayPalError('PROVIDER_AUTH_FAILED');
  cachedToken = {
    value: body.access_token,
    expiresAt: Date.now() + (body.expires_in ?? 3200) * 1000,
    key: cacheKey,
  };
  return body.access_token;
}

async function paypalRequest<T>(input: {
  clientId: string;
  clientSecret: string;
  mode: 'sandbox' | 'live';
  path: string;
  method?: 'GET' | 'POST';
  body?: unknown;
}): Promise<T> {
  const token = await getPayPalAccessToken(input.clientId, input.clientSecret, input.mode);
  let response: Response;
  try {
    response = await fetch(`https://${apiHost(input.mode)}${input.path}`, {
      method: input.method ?? 'GET',
      signal: AbortSignal.timeout(15_000),
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: input.body === undefined ? undefined : JSON.stringify(input.body),
    });
  } catch {
    throw new PayPalError('PROVIDER_UNAVAILABLE');
  }
  if (!response.ok) throw new PayPalError('PROVIDER_REQUEST_FAILED');
  try {
    return await response.json() as T;
  } catch {
    throw new PayPalError('PROVIDER_INVALID_RESPONSE');
  }
}

const orderSchema = z.object({
  id: z.string().min(1),
  status: z.string(),
  links: z.array(z.object({ rel: z.string(), href: z.string() }).passthrough()).optional(),
}).passthrough();

export async function createPayPalOrder(input: {
  clientId: string;
  clientSecret: string;
  mode: 'sandbox' | 'live';
  amountMinor: bigint;
  currency: string;
  reference: string;
  returnUrl: string;
  cancelUrl: string;
}) {
  const value = (Number(input.amountMinor) / 100).toFixed(2);
  const order = await paypalRequest<z.infer<typeof orderSchema>>({
    ...input,
    method: 'POST',
    path: '/v2/checkout/orders',
    body: {
      intent: 'CAPTURE',
      purchase_units: [{
        amount: { currency_code: input.currency, value },
        custom_id: input.reference,
        description: `EVFC donation ${input.reference}`,
      }],
      application_context: {
        return_url: input.returnUrl,
        cancel_url: input.cancelUrl,
        user_action: 'PAY_NOW',
      },
    },
  });
  const parsed = orderSchema.safeParse(order);
  if (!parsed.success) throw new PayPalError('PROVIDER_INVALID_RESPONSE');
  const approve = parsed.data.links?.find((link) => link.rel === 'approve');
  if (!approve || !checkoutUrlAllowed(approve.href, 'PAYPAL')) throw new PayPalError('PROVIDER_RETURNED_UNSAFE_CHECKOUT_URL');
  return { checkoutUrl: approve.href, providerReference: parsed.data.id };
}

export async function capturePayPalOrder(input: {
  clientId: string;
  clientSecret: string;
  mode: 'sandbox' | 'live';
  orderId: string;
}) {
  const capture = await paypalRequest<{
    id: string;
    status: string;
    purchase_units?: Array<{ captures?: Array<{ id: string; status: string; amount: { value: string; currency_code: string } }> }>;
  }>({ ...input, method: 'POST', path: `/v2/checkout/orders/${encodeURIComponent(input.orderId)}/capture` });
  if (capture.status !== 'COMPLETED') throw new PayPalError('PROVIDER_CAPTURE_INCOMPLETE');
  const captureResource = capture.purchase_units?.[0]?.captures?.[0];
  if (!captureResource || captureResource.status !== 'COMPLETED') throw new PayPalError('PROVIDER_CAPTURE_INCOMPLETE');
  return {
    id: captureResource.id,
    status: capture.status,
    amountMinor: majorDecimalToMinor(captureResource.amount.value),
    currency: captureResource.amount.currency_code.toUpperCase(),
  };
}

export async function getPayPalOrder(input: {
  clientId: string;
  clientSecret: string;
  mode: 'sandbox' | 'live';
  orderId: string;
}) {
  const order = await paypalRequest<{
    id: string;
    status: string;
    purchase_units?: Array<{ captures?: Array<{ id: string; status: string; amount: { value: string; currency_code: string } }> }>;
  }>({ ...input, path: `/v2/checkout/orders/${encodeURIComponent(input.orderId)}` });
  return order;
}

/** PayPal webhook authenticity is proven through their server-side verification API. */
export async function verifyPayPalWebhookSignature(input: {
  clientId: string;
  clientSecret: string;
  mode: 'sandbox' | 'live';
  transmissionId: string;
  transmissionTime: string;
  signature: string;
  certUrl: string;
  body: string;
  webhookId: string;
}) {
  const result = await paypalRequest<{ verification_status?: string }>({
    clientId: input.clientId,
    clientSecret: input.clientSecret,
    mode: input.mode,
    method: 'POST',
    path: '/v1/notifications/verify-webhook-signature',
    body: {
      auth_algo: 'SHA256withRSA',
      transmission_id: input.transmissionId,
      transmission_time: input.transmissionTime,
      cert_url: input.certUrl,
      webhook_id: input.webhookId,
      webhook_event: JSON.parse(input.body),
    },
  });
  return result.verification_status === 'SUCCESS';
}
