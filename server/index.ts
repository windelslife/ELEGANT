import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import express, { type ErrorRequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { z } from 'zod';
import { DonationFrequency, DonationStatus, PaymentProvider } from '@prisma/client';
import { getPrisma } from './db.js';
import { getPaystackSettings } from './env.js';
import { PaystackError, initializePaystackTransaction, verifyPaystackTransaction } from './paystack.js';
import { sha256Hex, toMinorUnits, verifyPaystackSignature } from './payment-helpers.js';
import { donationRequestSchema } from './validation.js';
import { authRouter } from './auth-routes.js';
import { inquiryRouter } from './inquiry-routes.js';
import { adminRouter } from './admin-routes.js';
import { donorRouter } from './donor-routes.js';
import { adminContentRouter, publicContentRouter } from './content-routes.js';
import { adminStudioRouter, publicStudioRouter, publishDueWebsiteContent } from './website-studio-routes.js';

const app = express();
const port = Number(process.env.API_PORT || 4174);
const isProduction = process.env.NODE_ENV === 'production';
const donationLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 12, standardHeaders: true, legacyHeaders: false });
const verifyLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
const webhookLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false });
const referencePattern = /^EVFC-[0-9a-f-]{36}$/i;

app.disable('x-powered-by');
const trustedProxyHops = Number.parseInt(process.env.TRUST_PROXY_HOPS || '0', 10);
if (Number.isInteger(trustedProxyHops) && trustedProxyHops > 0) app.set('trust proxy', trustedProxyHops);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'img-src': ["'self'", 'data:', 'https:'],
      'frame-src': ["'self'", 'https://www.youtube-nocookie.com', 'https://player.vimeo.com'],
    },
  },
}));

app.get('/api/health', async (_request, response) => {
  const database = getPrisma();
  if (!database) {
    response.status(503).json({ status: 'degraded', database: 'unconfigured' });
    return;
  }
  try {
    await database.$queryRaw`SELECT 1`;
    response.json({ status: 'ok', database: 'connected' });
  } catch {
    response.status(503).json({ status: 'degraded', database: 'unavailable' });
  }
});

app.get('/api/payments/config', async (_request, response) => {
  const settings = getPaystackSettings();
  const database = getPrisma();
  let databaseReachable = false;
  if (settings.paymentsEnabled && database) {
    try { await database.$queryRaw`SELECT 1`; databaseReachable = true; } catch { databaseReachable = false; }
  }
  const enabled = settings.paymentsEnabled && databaseReachable;
  response.json({
    paymentsEnabled: enabled,
    provider: enabled ? 'PAYSTACK' : null,
    supportedCurrencies: enabled ? settings.currencies : [],
    recurringEnabled: enabled && settings.recurringEnabled,
  });
});

app.post('/api/payments/paystack/webhook', webhookLimiter, express.raw({ type: 'application/json', limit: '256kb' }), async (request, response) => {
  const settings = getPaystackSettings();
  const database = getPrisma();
  if (!settings.secretKey || !database) {
    response.status(503).json({ error: 'WEBHOOK_NOT_CONFIGURED' });
    return;
  }

  const rawBody = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
  const signature = request.header('x-paystack-signature');
  if (!verifyPaystackSignature(rawBody, signature, settings.secretKey)) {
    response.status(401).json({ error: 'INVALID_SIGNATURE' });
    return;
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody.toString('utf8'));
  } catch {
    response.status(400).json({ error: 'INVALID_JSON' });
    return;
  }

  const eventSchema = z.object({
    event: z.string().min(1).max(100),
    data: z.object({
      reference: z.string().min(1).max(80),
      id: z.union([z.string(), z.number()]).optional(),
    }).passthrough(),
  }).passthrough();
  const eventResult = eventSchema.safeParse(parsedBody);
  if (!eventResult.success) {
    response.status(400).json({ error: 'INVALID_EVENT' });
    return;
  }

  const event = eventResult.data;
  const eventId = `${event.event}:${event.data.id ?? event.data.reference}`.slice(0, 160);
  const payloadSha256 = sha256Hex(rawBody);
  if (event.event !== 'charge.success' && event.event !== 'charge.failed') {
    try {
      await database.webhookEvent.create({ data: { provider: PaymentProvider.PAYSTACK, eventId, eventType: event.event, payloadSha256 } });
    } catch (error) {
      if (isUniqueConstraintError(error)) { response.status(200).json({ received: true, duplicate: true }); return; }
      response.status(500).json({ error: 'WEBHOOK_PROCESSING_FAILED' });
      return;
    }
    response.status(200).json({ received: true });
    return;
  }

  try {
    const verification = await verifyPaystackTransaction(settings.secretKey, event.data.reference);
    if (verification.reference !== event.data.reference) {
      response.status(409).json({ error: 'REFERENCE_MISMATCH' });
      return;
    }
    const shouldSucceed = event.event === 'charge.success' && verification.status === 'success';
    const shouldFail = event.event === 'charge.failed' && ['failed', 'abandoned'].includes(verification.status);
    if (!shouldSucceed && !shouldFail) {
      response.status(202).json({ received: true, verified: false });
      return;
    }

    await database.$transaction(async (transaction) => {
      const donation = await transaction.donation.findUnique({ where: { reference: event.data.reference } });
      if (!donation || donation.provider !== PaymentProvider.PAYSTACK) throw new WebhookDonationNotFoundError();
      if (donation.amountMinor !== verification.amountMinor || donation.currency !== verification.currency) throw new WebhookPaymentMismatchError();
      await transaction.webhookEvent.create({ data: { provider: PaymentProvider.PAYSTACK, eventId, eventType: event.event, payloadSha256 } });
      await transaction.donation.update({
        where: { id: donation.id },
        data: shouldSucceed
          ? { status: DonationStatus.SUCCEEDED, providerTransactionId: verification.id, confirmedAt: new Date(), failureCode: null }
          : { status: DonationStatus.FAILED, providerTransactionId: verification.id, failureCode: 'provider_payment_failed' },
      });
    });
    response.status(200).json({ received: true, verified: true });
  } catch (error) {
    if (isUniqueConstraintError(error)) { response.status(200).json({ received: true, duplicate: true }); return; }
    if (error instanceof WebhookDonationNotFoundError) { response.status(404).json({ error: 'DONATION_NOT_FOUND' }); return; }
    if (error instanceof WebhookPaymentMismatchError) { response.status(409).json({ error: 'PAYMENT_DETAILS_MISMATCH' }); return; }
    response.status(502).json({ error: 'WEBHOOK_VERIFICATION_FAILED' });
  }
});

app.use(express.json({ limit: '128kb', strict: true }));

app.use('/api/auth', (_request, response, next) => { response.setHeader('Cache-Control', 'no-store'); next(); }, authRouter);
app.use('/api', inquiryRouter);
app.use('/api/admin/content/studio', (_request, response, next) => { response.setHeader('Cache-Control', 'no-store'); next(); }, adminStudioRouter);
app.use('/api/admin/content', (_request, response, next) => { response.setHeader('Cache-Control', 'no-store'); next(); }, adminContentRouter);
app.use('/api/admin', (_request, response, next) => { response.setHeader('Cache-Control', 'no-store'); next(); }, adminRouter);
app.use('/api/donor', (_request, response, next) => { response.setHeader('Cache-Control', 'no-store'); next(); }, donorRouter);
app.use('/api/content', publicStudioRouter);
app.use('/api/content', publicContentRouter);

const websitePublicationTimer = setInterval(() => { void publishDueWebsiteContent().catch(() => undefined); }, 30_000);
websitePublicationTimer.unref();
void publishDueWebsiteContent().catch(() => undefined);

app.post('/api/donations', donationLimiter, async (request, response) => {
  const validation = donationRequestSchema.safeParse(request.body);
  if (!validation.success) {
    response.status(400).json({ error: 'INVALID_DONATION', fields: validation.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
    return;
  }

  const input = validation.data;
  const settings = getPaystackSettings();
  const database = getPrisma();
  if (!settings.paymentsEnabled || !settings.secretKey || !settings.callbackUrl || !database) {
    response.status(503).json({ error: 'PAYMENTS_NOT_CONFIGURED', message: 'Payment processing is not available yet.' });
    return;
  }
  if (input.frequency === 'monthly') {
    response.status(422).json({ error: 'RECURRING_NOT_CONFIGURED', message: 'Recurring gifts are not enabled for this payment setup yet.' });
    return;
  }
  if (!settings.currencies.includes(input.currency)) {
    response.status(422).json({ error: 'CURRENCY_NOT_ENABLED', message: 'This currency is not enabled for the configured payment account.' });
    return;
  }

  let amountMinor: bigint;
  try {
    amountMinor = toMinorUnits(input.amount);
  } catch {
    response.status(400).json({ error: 'INVALID_AMOUNT' });
    return;
  }
  const donorEmail = input.donor.email.trim().toLowerCase();
  const donorName = input.donor.anonymous ? null : input.donor.name?.trim() || null;
  const reference = `EVFC-${randomUUID()}`;

  try {
    const donation = await database.$transaction(async (transaction) => {
      const donor = await transaction.donor.upsert({
        where: { email: donorEmail },
        create: { email: donorEmail, fullName: donorName, phone: input.donor.phone?.trim() || null },
        update: input.donor.anonymous ? {} : { fullName: donorName, ...(input.donor.phone?.trim() ? { phone: input.donor.phone.trim() } : {}) },
      });
      return transaction.donation.create({
        data: {
          reference,
          providerReference: reference,
          donorId: donor.id,
          provider: PaymentProvider.PAYSTACK,
          status: DonationStatus.PENDING,
          frequency: DonationFrequency.ONCE,
          currency: input.currency,
          amountMinor,
          designation: input.designation,
          anonymous: input.donor.anonymous,
        },
        select: { id: true, reference: true },
      });
    });

    try {
      const checkout = await initializePaystackTransaction({
        secret: settings.secretKey,
        email: donorEmail,
        amountMinor,
        currency: input.currency,
        reference,
        callbackUrl: settings.callbackUrl,
        metadata: { donationId: donation.id, designation: input.designation },
      });
      response.status(201).json({ reference: checkout.providerReference, checkoutUrl: checkout.authorizationUrl, status: 'PENDING' });
    } catch (error) {
      await database.donation.update({ where: { id: donation.id }, data: { status: DonationStatus.FAILED, failureCode: safePaymentErrorCode(error) } });
      response.status(502).json({ error: 'CHECKOUT_INITIALIZATION_FAILED', message: 'The payment provider could not start checkout. No payment has been confirmed.' });
    }
  } catch {
    response.status(503).json({ error: 'DONATION_UNAVAILABLE', message: 'Donation processing is temporarily unavailable.' });
  }
});

app.get('/api/donations/verify', verifyLimiter, async (request, response) => {
  const reference = typeof request.query.reference === 'string' ? request.query.reference.trim() : '';
  if (!referencePattern.test(reference)) {
    response.status(400).json({ error: 'INVALID_REFERENCE' });
    return;
  }
  const settings = getPaystackSettings();
  const database = getPrisma();
  if (!settings.secretKey || !database) {
    response.status(503).json({ error: 'PAYMENT_VERIFICATION_NOT_CONFIGURED' });
    return;
  }

  try {
    const donation = await database.donation.findUnique({ where: { reference } });
    if (!donation) { response.status(404).json({ error: 'DONATION_NOT_FOUND' }); return; }
    if (donation.provider !== PaymentProvider.PAYSTACK) { response.status(409).json({ error: 'PROVIDER_MISMATCH' }); return; }
    if (donation.status === DonationStatus.SUCCEEDED || donation.status === DonationStatus.REFUNDED) {
      response.json(publicDonationStatus(donation));
      return;
    }

    const verification = await verifyPaystackTransaction(settings.secretKey, reference);
    if (verification.reference !== reference || verification.amountMinor !== donation.amountMinor || verification.currency !== donation.currency) {
      response.status(409).json({ error: 'PAYMENT_DETAILS_MISMATCH' });
      return;
    }
    if (verification.status === 'success') {
      await database.donation.updateMany({
        where: { id: donation.id, status: DonationStatus.PENDING },
        data: { status: DonationStatus.SUCCEEDED, providerTransactionId: verification.id, confirmedAt: new Date(), failureCode: null },
      });
    } else if (verification.status === 'failed' || verification.status === 'abandoned') {
      await database.donation.updateMany({
        where: { id: donation.id, status: DonationStatus.PENDING },
        data: { status: DonationStatus.FAILED, providerTransactionId: verification.id, failureCode: `provider_${verification.status}` },
      });
    }
    const updated = await database.donation.findUnique({ where: { id: donation.id } });
    if (!updated) { response.status(404).json({ error: 'DONATION_NOT_FOUND' }); return; }
    response.json(publicDonationStatus(updated));
  } catch {
    response.status(502).json({ error: 'PAYMENT_VERIFICATION_FAILED', message: 'The payment status could not be verified. Please try again shortly.' });
  }
});

const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (!isProduction) console.error('EVFC API request failed:', error instanceof Error ? error.name : 'UnknownError');
  if (response.headersSent) return;
  response.status(500).json({ error: 'INTERNAL_SERVER_ERROR' });
};
app.use(errorHandler);

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`EVFC API listening on 0.0.0.0:${port}`);
});

const shutdown = async () => {
  server.close(async () => {
    const database = getPrisma();
    if (database) await database.$disconnect().catch(() => undefined);
    process.exit(0);
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

function publicDonationStatus(donation: {
  reference: string;
  status: DonationStatus;
  currency: string;
  amountMinor: bigint;
  designation: string;
  confirmedAt: Date | null;
}) {
  return {
    reference: donation.reference,
    status: donation.status,
    currency: donation.currency,
    amountMinor: donation.amountMinor.toString(),
    designation: donation.designation,
    confirmedAt: donation.confirmedAt?.toISOString() ?? null,
  };
}

function isUniqueConstraintError(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

function safePaymentErrorCode(error: unknown) {
  return error instanceof PaystackError ? error.code.slice(0, 80) : 'provider_initialization_failed';
}

class WebhookDonationNotFoundError extends Error {}
class WebhookPaymentMismatchError extends Error {}
