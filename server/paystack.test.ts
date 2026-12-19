import assert from 'node:assert/strict';
import test from 'node:test';
import { initializePaystackTransaction, PaystackError, verifyPaystackTransaction } from './paystack.js';

const reference = 'EVFC-00000000-0000-4000-8000-000000000001';

function mockResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

test('initializes a Paystack checkout with server-calculated minor units and a fixed callback', async () => {
  const originalFetch = globalThis.fetch;
  const captured: { requestBody?: Record<string, unknown>; authorization?: string } = {};
  globalThis.fetch = async (_input, init) => {
    captured.requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    captured.authorization = new Headers(init?.headers).get('Authorization') || '';
    return mockResponse({ status: true, data: { authorization_url: 'https://checkout.paystack.com/access-code', access_code: 'access-code', reference } });
  };
  try {
    const result = await initializePaystackTransaction({
      secret: 'sk_test_private', email: 'giver@example.com', amountMinor: 2500000n,
      currency: 'NGN', reference, callbackUrl: 'https://evfc.example/donation/thank-you',
      metadata: { designation: 'general' },
    });
    assert.equal(result.authorizationUrl, 'https://checkout.paystack.com/access-code');
    assert.equal(result.providerReference, reference);
    assert.equal(captured.requestBody?.amount, '2500000');
    assert.equal(captured.requestBody?.callback_url, 'https://evfc.example/donation/thank-you');
    assert.equal(captured.authorization, 'Bearer sk_test_private');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('rejects checkout URLs outside Paystack hosted checkout', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => mockResponse({ status: true, data: { authorization_url: 'https://evil.example/checkout', access_code: 'access-code', reference } });
  try {
    await assert.rejects(() => initializePaystackTransaction({
      secret: 'sk_test_private', email: 'giver@example.com', amountMinor: 10000n,
      currency: 'NGN', reference, callbackUrl: 'https://evfc.example/donation/thank-you', metadata: {},
    }), (error: unknown) => error instanceof PaystackError && error.code === 'PROVIDER_RETURNED_UNSAFE_CHECKOUT_URL');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('verifies a payment with the provider and returns normalized values', async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl = '';
  globalThis.fetch = async (input) => {
    requestUrl = String(input);
    return mockResponse({ status: true, data: { id: 98, reference, status: 'success', amount: 2500000, currency: 'NGN' } });
  };
  try {
    const result = await verifyPaystackTransaction('sk_test_private', reference);
    assert.match(requestUrl, /\/transaction\/verify\/EVFC-/);
    assert.equal(result.id, '98');
    assert.equal(result.status, 'success');
    assert.equal(result.amountMinor, 2500000n);
    assert.equal(result.currency, 'NGN');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
