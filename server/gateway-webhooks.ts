import express from 'express';
import { DonationFrequency, DonationStatus, PaymentProvider, type Prisma } from '@prisma/client';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { getPrisma } from './db.js';
import { getFlutterwaveSettings, getPayPalSettings, getStripeSettings } from './env.js';
import { majorDecimalToMinor, majorNumberToMinor } from './gateway-rules.js';
import { verifyFlutterwaveSignature, verifyFlutterwaveTransaction } from './flutterwave.js';
import { verifyPayPalWebhookSignature } from './paypal.js';
import { retrieveStripeSubscription, verifyStripeWebhookSignature } from './stripe.js';
import { isInitialSubscriptionPayment, sha256Hex } from './payment-helpers.js';
import { applyDonationRefund, confirmDonationSuccess, markDonationFailed, recordRecurringRenewal } from './payment-gateways.js';

export const gatewayWebhookRouter = express.Router();
const webhookLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false });

function isUniqueConstraintError(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

class WebhookDonationNotFoundError extends Error {}
class WebhookPaymentMismatchError extends Error {}

async function recordWebhook(database: Prisma.TransactionClient, provider: PaymentProvider, eventId: string, eventType: string, payloadSha256: string) {
  await database.webhookEvent.create({ data: { provider, eventId, eventType, payloadSha256 } });
}

// ---------- Flutterwave ----------
const flutterwaveEventSchema = z.object({
  event: z.string().min(1).max(100),
  data: z.object({
    id: z.union([z.string(), z.number()]).optional(),
    tx_ref: z.string().min(1).max(80).optional(),
    amount: z.number().optional(),
    amount_refunded: z.number().optional(),
    currency: z.string().length(3).optional(),
    status: z.string().optional(),
  }).passthrough(),
}).passthrough();

gatewayWebhookRouter.post('/flutterwave/webhook', webhookLimiter, express.raw({ type: 'application/json', limit: '256kb' }), async (request, response) => {
  const settings = getFlutterwaveSettings();
  const database = getPrisma();
  if (!settings.webhookSecretHash || !settings.secretKey || !database) {
    response.status(503).json({ error: 'WEBHOOK_NOT_CONFIGURED' });
    return;
  }
  const rawBody = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
  if (!verifyFlutterwaveSignature(request.header('verif-hash'), settings.webhookSecretHash)) {
    response.status(401).json({ error: 'INVALID_SIGNATURE' });
    return;
  }
  let parsedBody: unknown;
  try { parsedBody = JSON.parse(rawBody.toString('utf8')); } catch { response.status(400).json({ error: 'INVALID_JSON' }); return; }
  const parsed = flutterwaveEventSchema.safeParse(parsedBody);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_EVENT' }); return; }
  const event = parsed.data;
  const eventId = `${event.event}:${event.data.id ?? event.data.tx_ref ?? 'unknown'}`.slice(0, 160);
  const payloadSha256 = sha256Hex(rawBody);
  const handled = ['charge.completed', 'charge.failed', 'charge.refunded'].includes(event.event) && Boolean(event.data.tx_ref);
  if (!handled) {
    try {
      await recordWebhook(database, PaymentProvider.FLUTTERWAVE, eventId, event.event, payloadSha256);
    } catch (error) {
      if (isUniqueConstraintError(error)) { response.status(200).json({ received: true, duplicate: true }); return; }
      response.status(500).json({ error: 'WEBHOOK_PROCESSING_FAILED' });
      return;
    }
    response.status(200).json({ received: true });
    return;
  }

  try {
    if (event.event === 'charge.refunded') {
      await database.$transaction(async (transaction) => {
        const donation = await transaction.donation.findUnique({ where: { reference: event.data.tx_ref } });
        if (!donation || donation.provider !== PaymentProvider.FLUTTERWAVE) throw new WebhookDonationNotFoundError();
        if (donation.currency !== (event.data.currency ?? '').toUpperCase()) throw new WebhookPaymentMismatchError();
        if (donation.status !== DonationStatus.SUCCEEDED && donation.status !== DonationStatus.PARTIALLY_REFUNDED) return;
        await recordWebhook(transaction, PaymentProvider.FLUTTERWAVE, eventId, event.event, payloadSha256);
        const refunded = event.data.amount_refunded !== undefined ? majorNumberToMinor(event.data.amount_refunded) : null;
        await applyDonationRefund(transaction, donation, refunded);
      });
      response.status(200).json({ received: true, verified: true });
      return;
    }

    const verification = await verifyFlutterwaveTransaction(settings.secretKey, event.data.tx_ref!);
    const shouldSucceed = event.event === 'charge.completed' && verification.status === 'successful';
    const shouldFail = event.event === 'charge.failed' && ['failed', 'cancelled'].includes(verification.status);
    if (!shouldSucceed && !shouldFail) { response.status(202).json({ received: true, verified: false }); return; }

    await database.$transaction(async (transaction) => {
      const donation = await transaction.donation.findUnique({ where: { reference: verification.reference } });
      if (!donation || donation.provider !== PaymentProvider.FLUTTERWAVE) throw new WebhookDonationNotFoundError();
      if (donation.amountMinor !== verification.amountMinor || donation.currency !== verification.currency) throw new WebhookPaymentMismatchError();
      await recordWebhook(transaction, PaymentProvider.FLUTTERWAVE, eventId, event.event, payloadSha256);
      if (shouldSucceed) await confirmDonationSuccess(transaction, donation, { providerTransactionId: verification.id });
      else await markDonationFailed(transaction, donation, 'provider_payment_failed');
    });
    response.status(200).json({ received: true, verified: true });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(200).json({ received: true, duplicate: true }); return; }
    if (error instanceof WebhookDonationNotFoundError) { response.status(404).json({ error: 'DONATION_NOT_FOUND' }); return; }
    if (error instanceof WebhookPaymentMismatchError) { response.status(409).json({ error: 'PAYMENT_DETAILS_MISMATCH' }); return; }
    response.status(502).json({ error: 'WEBHOOK_VERIFICATION_FAILED' });
  }
});

// ---------- Stripe ----------
const stripeEventSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  data: z.object({ object: z.record(z.string(), z.unknown()) }).passthrough(),
}).passthrough();

gatewayWebhookRouter.post('/stripe/webhook', webhookLimiter, express.raw({ type: 'application/json', limit: '256kb' }), async (request, response) => {
  const settings = getStripeSettings();
  const database = getPrisma();
  if (!settings.webhookSecret || !database) {
    response.status(503).json({ error: 'WEBHOOK_NOT_CONFIGURED' });
    return;
  }
  const rawBody = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
  if (!verifyStripeWebhookSignature(rawBody, request.header('stripe-signature'), settings.webhookSecret)) {
    response.status(401).json({ error: 'INVALID_SIGNATURE' });
    return;
  }
  let parsedBody: unknown;
  try { parsedBody = JSON.parse(rawBody.toString('utf8')); } catch { response.status(400).json({ error: 'INVALID_JSON' }); return; }
  const parsed = stripeEventSchema.safeParse(parsedBody);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_EVENT' }); return; }
  const event = parsed.data;
  const payloadSha256 = sha256Hex(rawBody);
  const object = event.data.object as Record<string, unknown>;
  const reference = typeof object.metadata === 'object' && object.metadata !== null ? (object.metadata as Record<string, unknown>).reference : undefined;

  try {
    if (event.type === 'checkout.session.completed') {
      const sessionId = String(object.id ?? '');
      const paymentStatus = String(object.payment_status ?? '');
      const amountTotal = typeof object.amount_total === 'number' ? object.amount_total : null;
      const currency = typeof object.currency === 'string' ? object.currency.toUpperCase() : '';
      const providerTransactionId = [object.payment_intent, object.subscription].map((value) => (typeof value === 'string' ? value : null)).find(Boolean) ?? sessionId;
      if (paymentStatus !== 'paid' || amountTotal === null || typeof reference !== 'string') {
        response.status(202).json({ received: true, verified: false });
        return;
      }
      await database.$transaction(async (transaction) => {
        const donation = await transaction.donation.findUnique({ where: { reference } });
        if (!donation || donation.provider !== PaymentProvider.STRIPE) throw new WebhookDonationNotFoundError();
        if (donation.amountMinor !== BigInt(amountTotal) || donation.currency !== currency) throw new WebhookPaymentMismatchError();
        await recordWebhook(transaction, PaymentProvider.STRIPE, event.id, event.type, payloadSha256);
        await confirmDonationSuccess(transaction, donation, { providerTransactionId });
      });
      response.status(200).json({ received: true, verified: true });
      return;
    }
    if (event.type === 'checkout.session.expired' && typeof reference === 'string') {
      await database.$transaction(async (transaction) => {
        const donation = await transaction.donation.findUnique({ where: { reference } });
        if (!donation || donation.provider !== PaymentProvider.STRIPE || donation.status !== DonationStatus.PENDING) return;
        await recordWebhook(transaction, PaymentProvider.STRIPE, event.id, event.type, payloadSha256);
        await transaction.donation.update({ where: { id: donation.id }, data: { status: DonationStatus.CANCELLED, failureCode: 'checkout_expired' } });
      });
      response.status(200).json({ received: true });
      return;
    }
    if (event.type === 'invoice.paid') {
      const billingReason = typeof object.billing_reason === 'string' ? object.billing_reason : null;
      const subscriptionId = typeof object.subscription === 'string' ? object.subscription : null;
      const invoiceId = typeof object.id === 'string' ? object.id : null;
      const amountPaid = typeof object.amount_paid === 'number' && object.amount_paid > 0 ? object.amount_paid : null;
      const currency = typeof object.currency === 'string' ? object.currency.toUpperCase() : '';
      if (billingReason === 'subscription_cycle' && subscriptionId && invoiceId && amountPaid !== null && currency) {
        const stripeSettings = getStripeSettings();
        if (!stripeSettings.secretKey) { response.status(503).json({ error: 'WEBHOOK_NOT_CONFIGURED' }); return; }
        try {
          const subscription = await retrieveStripeSubscription(stripeSettings.secretKey, subscriptionId);
          const originalReference = subscription.metadata?.reference;
          if (!originalReference) { response.status(202).json({ received: true, verified: false }); return; }
          let recorded = false;
          await database.$transaction(async (transaction) => {
            const original = await transaction.donation.findUnique({
              where: { reference: originalReference },
              select: { id: true, reference: true, provider: true, status: true, frequency: true, donorId: true, designation: true, anonymous: true, currency: true },
            });
            if (!original || original.provider !== PaymentProvider.STRIPE || original.frequency !== DonationFrequency.MONTHLY) throw new WebhookDonationNotFoundError();
            // The opening gift is confirmed by checkout.session.completed; only later cycles are renewals.
            if (original.status !== DonationStatus.SUCCEEDED) return;
            const existing = await transaction.donation.findUnique({ where: { providerReference: invoiceId }, select: { id: true } });
            if (existing) return;
            await recordWebhook(transaction, PaymentProvider.STRIPE, event.id, event.type, payloadSha256);
            await recordRecurringRenewal(transaction, {
              original,
              amountMinor: BigInt(amountPaid),
              currency,
              providerReference: invoiceId,
              providerTransactionId: subscriptionId,
            });
            recorded = true;
          });
          response.status(recorded ? 200 : 202).json({ received: true, verified: recorded });
          return;
        } catch (error) {
          if (isUniqueConstraintError(error)) { response.status(200).json({ received: true, duplicate: true }); return; }
          if (error instanceof WebhookDonationNotFoundError) { response.status(404).json({ error: 'DONATION_NOT_FOUND' }); return; }
          if (error instanceof Error && (error.message === 'RENEWAL_CURRENCY_MISMATCH' || error.message === 'RENEWAL_AMOUNT_INVALID')) {
            response.status(409).json({ error: 'PAYMENT_DETAILS_MISMATCH' });
            return;
          }
          response.status(500).json({ error: 'WEBHOOK_PROCESSING_FAILED' });
          return;
        }
      }
      // First-cycle invoices, voids and zero-value invoices are acknowledged by the generic path below.
    }
    if (event.type === 'charge.refunded') {
      const paymentIntent = typeof object.payment_intent === 'string' ? object.payment_intent : null;
      const amountRefunded = typeof object.amount_refunded === 'number' ? BigInt(object.amount_refunded) : null;
      if (!paymentIntent) { response.status(202).json({ received: true, verified: false }); return; }
      await database.$transaction(async (transaction) => {
        const donation = await transaction.donation.findFirst({ where: { provider: PaymentProvider.STRIPE, providerTransactionId: paymentIntent } });
        if (!donation) throw new WebhookDonationNotFoundError();
        if (donation.status !== DonationStatus.SUCCEEDED && donation.status !== DonationStatus.PARTIALLY_REFUNDED) return;
        await recordWebhook(transaction, PaymentProvider.STRIPE, event.id, event.type, payloadSha256);
        await applyDonationRefund(transaction, donation, amountRefunded);
      });
      response.status(200).json({ received: true, verified: true });
      return;
    }
    // Acknowledge every other signed event (renewal bookkeeping is provider-side for now).
    try {
      await recordWebhook(database, PaymentProvider.STRIPE, event.id, event.type, payloadSha256);
    } catch (error) {
      if (isUniqueConstraintError(error)) { response.status(200).json({ received: true, duplicate: true }); return; }
      throw error;
    }
    response.status(200).json({ received: true });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(200).json({ received: true, duplicate: true }); return; }
    if (error instanceof WebhookDonationNotFoundError) { response.status(404).json({ error: 'DONATION_NOT_FOUND' }); return; }
    if (error instanceof WebhookPaymentMismatchError) { response.status(409).json({ error: 'PAYMENT_DETAILS_MISMATCH' }); return; }
    response.status(500).json({ error: 'WEBHOOK_PROCESSING_FAILED' });
  }
});

// ---------- PayPal ----------
const paypalEventSchema = z.object({
  id: z.string().min(1),
  event_type: z.string().min(1),
  resource: z.record(z.string(), z.unknown()),
}).passthrough();

gatewayWebhookRouter.post('/paypal/webhook', webhookLimiter, express.raw({ type: 'application/json', limit: '512kb' }), async (request, response) => {
  const settings = getPayPalSettings();
  const database = getPrisma();
  if (!settings.clientId || !settings.clientSecret || !settings.webhookId || !database) {
    response.status(503).json({ error: 'WEBHOOK_NOT_CONFIGURED' });
    return;
  }
  const rawBody = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
  const transmissionId = request.header('paypal-transmission-id');
  const transmissionTime = request.header('paypal-transmission-time');
  const signature = request.header('paypal-transmission-sig');
  const certUrl = request.header('paypal-cert-url');
  if (!transmissionId || !transmissionTime || !signature || !certUrl) {
    response.status(400).json({ error: 'MISSING_WEBHOOK_HEADERS' });
    return;
  }

  let verified = false;
  try {
    verified = await verifyPayPalWebhookSignature({
      clientId: settings.clientId,
      clientSecret: settings.clientSecret,
      mode: settings.mode,
      transmissionId,
      transmissionTime,
      signature,
      certUrl,
      body: rawBody.toString('utf8'),
      webhookId: settings.webhookId,
    });
  } catch {
    response.status(503).json({ error: 'WEBHOOK_VERIFICATION_UNAVAILABLE' });
    return;
  }
  if (!verified) { response.status(401).json({ error: 'INVALID_SIGNATURE' }); return; }

  let parsedBody: unknown;
  try { parsedBody = JSON.parse(rawBody.toString('utf8')); } catch { response.status(400).json({ error: 'INVALID_JSON' }); return; }
  const parsed = paypalEventSchema.safeParse(parsedBody);
  if (!parsed.success) { response.status(400).json({ error: 'INVALID_EVENT' }); return; }
  const event = parsed.data;
  const resource = event.resource;
  const payloadSha256 = sha256Hex(rawBody);
  const customId = typeof resource.custom_id === 'string' ? resource.custom_id : null;

  try {
    if (event.event_type === 'PAYMENT.CAPTURE.COMPLETED' && customId) {
      const amount = resource.amount as { value?: string; currency_code?: string } | undefined;
      if (!amount?.value || !amount.currency_code) { response.status(202).json({ received: true, verified: false }); return; }
      const amountMinor = majorDecimalToMinor(amount.value);
      const currency = amount.currency_code.toUpperCase();
      await database.$transaction(async (transaction) => {
        const donation = await transaction.donation.findUnique({ where: { reference: customId } });
        if (!donation || donation.provider !== PaymentProvider.PAYPAL) throw new WebhookDonationNotFoundError();
        if (donation.amountMinor !== amountMinor || donation.currency !== currency) throw new WebhookPaymentMismatchError();
        await recordWebhook(transaction, PaymentProvider.PAYPAL, event.id, event.event_type, payloadSha256);
        await confirmDonationSuccess(transaction, donation, { providerTransactionId: typeof resource.id === 'string' ? resource.id : null });
      });
      response.status(200).json({ received: true, verified: true });
      return;
    }
    if (event.event_type === 'PAYMENT.CAPTURE.REFUNDED' && customId) {
      const amount = resource.amount as { value?: string } | undefined;
      const refunded = amount?.value ? majorDecimalToMinor(amount.value) : null;
      await database.$transaction(async (transaction) => {
        const donation = await transaction.donation.findUnique({ where: { reference: customId } });
        if (!donation || donation.provider !== PaymentProvider.PAYPAL) throw new WebhookDonationNotFoundError();
        if (donation.status !== DonationStatus.SUCCEEDED && donation.status !== DonationStatus.PARTIALLY_REFUNDED) return;
        await recordWebhook(transaction, PaymentProvider.PAYPAL, event.id, event.event_type, payloadSha256);
        await applyDonationRefund(transaction, donation, refunded);
      });
      response.status(200).json({ received: true, verified: true });
      return;
    }
    if (event.event_type === 'BILLING.SUBSCRIPTION.ACTIVATED' && customId) {
      const plan = resource.plan as {
        price?: { value?: string; currency_code?: string };
        billing_cycles?: Array<{ pricing_scheme?: { fixed_price?: { value?: string; currency_code?: string } } }>;
      } | undefined;
      // The plan price is defence-in-depth: custom_id was set by this server when the
      // subscription was created, so activation still confirms the gift if the price shape
      // differs across PayPal event versions.
      const fixedPrice = plan?.price ?? plan?.billing_cycles?.[0]?.pricing_scheme?.fixed_price;
      const checkedAmount = fixedPrice?.value && fixedPrice.currency_code
        ? { amountMinor: majorDecimalToMinor(fixedPrice.value), currency: fixedPrice.currency_code.toUpperCase() }
        : null;
      await database.$transaction(async (transaction) => {
        const donation = await transaction.donation.findUnique({ where: { reference: customId } });
        if (!donation || donation.provider !== PaymentProvider.PAYPAL) throw new WebhookDonationNotFoundError();
        if (checkedAmount && (donation.amountMinor !== checkedAmount.amountMinor || donation.currency !== checkedAmount.currency)) throw new WebhookPaymentMismatchError();
        await recordWebhook(transaction, PaymentProvider.PAYPAL, event.id, event.event_type, payloadSha256);
        await confirmDonationSuccess(transaction, donation, { providerTransactionId: typeof resource.id === 'string' ? resource.id : null });
      });
      response.status(200).json({ received: true, verified: true });
      return;
    }
    if (event.event_type === 'PAYMENT.SALE.COMPLETED') {
      const agreementId = typeof resource.billing_agreement_id === 'string' ? resource.billing_agreement_id : null;
      const saleId = typeof resource.id === 'string' ? resource.id : null;
      const saleAmount = resource.amount as { value?: string; currency_code?: string } | undefined;
      if (agreementId && saleId && saleAmount?.value && saleAmount.currency_code) {
        const amountMinor = majorDecimalToMinor(saleAmount.value);
        const currency = saleAmount.currency_code.toUpperCase();
        const saleTimeMs = typeof resource.create_time === 'string' ? Date.parse(resource.create_time) : Number.NaN;
        let recorded = false;
        await database.$transaction(async (transaction) => {
          const original = await transaction.donation.findFirst({
            where: {
              provider: PaymentProvider.PAYPAL,
              frequency: DonationFrequency.MONTHLY,
              OR: [{ providerReference: agreementId }, { providerTransactionId: agreementId }],
            },
            select: { id: true, provider: true, status: true, donorId: true, designation: true, anonymous: true, currency: true, amountMinor: true, confirmedAt: true },
          });
          // Not one of our subscriptions, or the activation event still owns the first payment.
          if (!original || original.status !== DonationStatus.SUCCEEDED || !original.confirmedAt) return;
          if (isInitialSubscriptionPayment(original.confirmedAt, saleTimeMs)) return;
          if (currency !== original.currency || amountMinor !== original.amountMinor) throw new WebhookPaymentMismatchError();
          const existing = await transaction.donation.findUnique({ where: { providerReference: saleId }, select: { id: true } });
          if (existing) return;
          await recordWebhook(transaction, PaymentProvider.PAYPAL, event.id, event.event_type, payloadSha256);
          await recordRecurringRenewal(transaction, {
            original,
            amountMinor,
            currency,
            providerReference: saleId,
            providerTransactionId: agreementId,
          });
          recorded = true;
        });
        response.status(recorded ? 200 : 202).json({ received: true, verified: recorded });
        return;
      }
      // Sales from one-time captures fall through to the generic acknowledgement below.
    }
    try {
      await recordWebhook(database, PaymentProvider.PAYPAL, event.id, event.event_type, payloadSha256);
    } catch (error) {
      if (isUniqueConstraintError(error)) { response.status(200).json({ received: true, duplicate: true }); return; }
      throw error;
    }
    response.status(200).json({ received: true });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(200).json({ received: true, duplicate: true }); return; }
    if (error instanceof WebhookDonationNotFoundError) { response.status(404).json({ error: 'DONATION_NOT_FOUND' }); return; }
    if (error instanceof WebhookPaymentMismatchError) { response.status(409).json({ error: 'PAYMENT_DETAILS_MISMATCH' }); return; }
    response.status(500).json({ error: 'WEBHOOK_PROCESSING_FAILED' });
  }
});
