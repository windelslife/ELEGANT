import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { describe, it } from 'node:test';
import { checkoutUrlAllowed, chooseDefaultProvider, deriveGatewayState, majorDecimalToMinor, majorNumberToMinor, providerCurrenciesFor, providerMeta, receiptNumberFor } from './gateway-rules.js';
import { verifyFlutterwaveSignature } from './flutterwave.js';
import { verifyStripeWebhookSignature } from './stripe.js';

describe('gateway provider matrix', () => {
  it('keeps every configured checkout URL on the provider host', () => {
    assert.equal(checkoutUrlAllowed('https://checkout.paystack.com/x', 'PAYSTACK'), true);
    assert.equal(checkoutUrlAllowed('http://checkout.paystack.com/x', 'PAYSTACK'), false);
    assert.equal(checkoutUrlAllowed('https://checkout.flutterwave.com/v3/hosted/pay/abc', 'FLUTTERWAVE'), true);
    assert.equal(checkoutUrlAllowed('https://evil-flutterwave.com/pay', 'FLUTTERWAVE'), false);
    assert.equal(checkoutUrlAllowed('https://checkout.stripe.com/c/pay/cs_test_abc', 'STRIPE'), true);
    assert.equal(checkoutUrlAllowed('https://sandbox.paypal.com/checkoutnow?token=abc', 'PAYPAL'), true);
    assert.equal(checkoutUrlAllowed('https://www.paypal.com/checkoutnow?token=abc', 'PAYPAL'), true);
    assert.equal(checkoutUrlAllowed('https://evil.com/pay', 'PAYPAL'), false);
    assert.equal(checkoutUrlAllowed('https://user:pass@checkout.stripe.com/x', 'STRIPE'), false);
  });

  it('does not advertise PayPal for NGN and keeps Nigeria-first priority for naira gifts', () => {
    assert.equal(providerMeta.PAYPAL.defaultCurrencies.includes('NGN'), false);
    assert.equal(providerMeta.FLUTTERWAVE.defaultCurrencies.includes('NGN'), true);
    assert.equal(chooseDefaultProvider(['PAYPAL', 'STRIPE', 'FLUTTERWAVE', 'PAYSTACK'], 'NGN'), 'FLUTTERWAVE');
    assert.equal(chooseDefaultProvider(['PAYPAL', 'STRIPE'], 'USD'), 'STRIPE');
    assert.equal(chooseDefaultProvider(['PAYPAL'], 'CAD'), 'PAYPAL');
    assert.equal(chooseDefaultProvider([], 'NGN'), null);
  });

  it('derives dashboard states from configuration and enablement', () => {
    assert.equal(deriveGatewayState({ configured: false, enabled: false, mode: null }), 'NOT_CONFIGURED');
    assert.equal(deriveGatewayState({ configured: true, enabled: false, mode: 'sandbox' }), 'DISABLED');
    assert.equal(deriveGatewayState({ configured: true, enabled: true, mode: 'sandbox' }), 'SANDBOX');
    assert.equal(deriveGatewayState({ configured: true, enabled: true, mode: 'live' }), 'LIVE');
  });

  it('intersects environment currencies with admin overrides', () => {
    assert.deepEqual(providerCurrenciesFor(['NGN', 'USD', 'GBP'], null), ['NGN', 'USD', 'GBP']);
    assert.deepEqual(providerCurrenciesFor(['NGN', 'USD', 'GBP'], 'usd,eur'), ['USD']);
    assert.deepEqual(providerCurrenciesFor(['NGN'], 'NGN,USD'), ['NGN']);
  });

  it('converts provider amount formats exactly and issues receipt numbers', () => {
    assert.equal(majorDecimalToMinor('12.34'), 1234n);
    assert.equal(majorDecimalToMinor('50'), 5000n);
    assert.equal(majorNumberToMinor(50), 5000n);
    assert.equal(majorNumberToMinor(0.1) + majorNumberToMinor(0.2), 30n);
    assert.throws(() => majorDecimalToMinor('12.345'), RangeError);
    assert.throws(() => majorNumberToMinor(Number.NaN), RangeError);
    const receipt = receiptNumberFor(new Date('2026-12-19T10:00:00Z'));
    assert.match(receipt, /^EVFC-2026-[A-Z0-9]{8}$/);
    assert.notEqual(receiptNumberFor(), receiptNumberFor());
  });
});

describe('webhook signature verification', () => {
  it('accepts only the exact Flutterwave verif-hash', () => {
    const secret = 'super-secret-hash';
    assert.equal(verifyFlutterwaveSignature('super-secret-hash', secret), true);
    assert.equal(verifyFlutterwaveSignature('super-secret-hash ', secret), false);
    assert.equal(verifyFlutterwaveSignature('other', secret), false);
    assert.equal(verifyFlutterwaveSignature(undefined, secret), false);
    assert.equal(verifyFlutterwaveSignature('super-secret-hash', ''), false);
  });

  it('validates Stripe signatures with timestamp tolerance and payload binding', () => {
    const secret = 'whsec_test_secret';
    const payload = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' });
    const now = 1_700_000_000;
    const signed = (timestamp: number, body: string) => {
      const hmac = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
      return `t=${timestamp},v1=${hmac}`;
    };
    assert.equal(verifyStripeWebhookSignature(Buffer.from(payload), signed(now, payload), secret, 300, now), true);
    assert.equal(verifyStripeWebhookSignature(Buffer.from(payload), signed(now - 3600, payload), secret, 300, now), false, 'stale timestamp must be rejected');
    assert.equal(verifyStripeWebhookSignature(Buffer.from(payload), signed(now, payload), 'whsec_other', 300, now), false, 'wrong secret must be rejected');
    assert.equal(verifyStripeWebhookSignature(Buffer.from(`${payload} `), signed(now, payload), secret, 300, now), false, 'tampered body must be rejected');
    assert.equal(verifyStripeWebhookSignature(Buffer.from(payload), undefined, secret, 300, now), false);
    assert.equal(verifyStripeWebhookSignature(Buffer.from(payload), signed(now, payload).replace('v1=', 'v1=zz'), secret, 300, now), false);
  });
});
