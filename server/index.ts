import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type ErrorRequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { z } from 'zod';
import { DonationFrequency, DonationStatus, PaymentProvider } from '@prisma/client';
import { getPrisma } from './db.js';
import { getPaystackSettings, supportedCurrencyCodes } from './env.js';
import { currencyMeta, normalizeCurrencySettings, resolveCountryCode } from './currency-rules.js';
import { loadExchangeRateSnapshot, refreshExchangeRates, snapshotDonationReporting } from './exchange-rates.js';
import { verifyPaystackTransaction } from './paystack.js';
import { sha256Hex, toMinorUnits, verifyPaystackSignature } from './payment-helpers.js';
import { donationRequestSchema } from './validation.js';
import { getProviderAvailability, confirmDonationSuccess, initializeDonationCheckout, isProviderAvailable, paymentErrorCode, resolveDonationProvider, verifyDonationWithProvider } from './payment-gateways.js';
import { gatewayWebhookRouter } from './gateway-webhooks.js';
import { authRouter } from './auth-routes.js';
import { inquiryRouter } from './inquiry-routes.js';
import { adminRouter } from './admin-routes.js';
import { donorRouter } from './donor-routes.js';
import { adminContentRouter, publicContentRouter } from './content-routes.js';
import { adminStudioRouter, publicStudioRouter, publishDueWebsiteContent } from './website-studio-routes.js';
import { messagesRouter } from './messaging-routes.js';
import { startMessagingWorkers } from './messaging-workers.js';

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
      'media-src': ["'self'", 'https:'],
      'frame-src': ["'self'", 'https://www.youtube-nocookie.com', 'https://player.vimeo.com', 'https://www.google.com', 'https://maps.google.com', 'https://www.instagram.com'],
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

app.get('/api/payments/location', async (request, response) => {
  const database = getPrisma();
  let currencySettings = normalizeCurrencySettings(null);
  if (database) {
    try {
      const record = await database.siteSetting.findUnique({ where: { key: 'currency.settings' } });
      if (record) currencySettings = normalizeCurrencySettings(typeof record.value === 'string' ? JSON.parse(record.value) : record.value);
    } catch { /* use privacy-safe defaults */ }
  }
  // Country-only headers should be set/overwritten by the trusted ingress proxy; no IP or location is stored.
  const country = resolveCountryCode({
    'cf-ipcountry': request.get('cf-ipcountry'),
    'x-vercel-ip-country': request.get('x-vercel-ip-country'),
    'cloudfront-viewer-country': request.get('cloudfront-viewer-country'),
  }, currencySettings.geoProvider);
  response.setHeader('Cache-Control', 'private, no-store');
  response.json({
    country: currencySettings.autoDetect ? country : null,
    detectionEnabled: currencySettings.autoDetect,
    provider: currencySettings.geoProvider,
    status: !currencySettings.autoDetect ? 'disabled' : country ? 'available' : 'country-header-unavailable',
  });
});

app.get('/api/payments/config', async (_request, response) => {
  const database = getPrisma();
  if (!database) {
    response.json({ paymentsEnabled: false, provider: null, supportedCurrencies: [], recurringEnabled: false, autoDetectCountry: true, fallbackCurrency: 'USD', providers: [] });
    return;
  }
  try {
    const availability = await getProviderAvailability(database);
    const usable = availability.filter(isProviderAvailable);
    const supportedCurrencies = [...new Set(usable.flatMap((provider) => provider.currencies))];
    let currencySettings = normalizeCurrencySettings(null);
    try {
      const record = await database.siteSetting.findUnique({ where: { key: 'currency.settings' } });
      if (record) currencySettings = normalizeCurrencySettings(typeof record.value === 'string' ? JSON.parse(record.value) : record.value);
    } catch { /* fall back to defaults */ }
    const defaultCurrency = supportedCurrencies.includes(currencySettings.default)
      ? currencySettings.default
      : supportedCurrencies[0] ?? currencySettings.default;
    // Cached snapshot only: this public endpoint must never wait on an external rate provider.
    const { snapshot: exchangeRate } = await loadExchangeRateSnapshot({ refreshIfStale: false });
    response.json({
      paymentsEnabled: usable.length > 0,
      provider: usable[0]?.id ?? null,
      supportedCurrencies,
      recurringEnabled: usable.some((provider) => provider.recurring),
      defaultCurrency,
      fallbackCurrency: currencySettings.fallback,
      autoDetectCountry: currencySettings.autoDetect,
      countryMap: currencySettings.countryMap,
      currencyMeta: supportedCurrencyCodes.map((code) => currencyMeta[code]),
      exchangeRate: exchangeRate ? { base: exchangeRate.base, rates: exchangeRate.rates, fetchedAt: exchangeRate.fetchedAt } : null,
      providers: availability.map((provider) => ({
        id: provider.id,
        label: provider.label,
        blurb: provider.blurb,
        state: provider.state,
        mode: provider.mode,
        currencies: provider.currencies,
        recurring: provider.recurring,
        checkoutHosts: provider.checkoutHosts,
      })),
    });
  } catch {
    response.json({ paymentsEnabled: false, provider: null, supportedCurrencies: [], recurringEnabled: false, providers: [] });
  }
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

app.use('/api/payments', gatewayWebhookRouter);
// The Messages & Email Center accepts larger JSON bodies (base64 attachments)
// and parses before the global 128kb limit applies.
app.use('/api/admin/messages', (_request, response, next) => { response.setHeader('Cache-Control', 'no-store'); next(); }, express.json({ limit: '8mb', strict: true }), messagesRouter);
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

// Exchange rates refresh hourly on demand and every 30 minutes in the background.
const exchangeRateTimer = setInterval(() => { void refreshExchangeRates().catch(() => undefined); }, 30 * 60_000);
exchangeRateTimer.unref();
void refreshExchangeRates().catch(() => undefined);

// Messages & Email Center: outbound delivery pump, IMAP synchronization and
// default template seeding (all idempotent, all database-driven).
startMessagingWorkers();

app.post('/api/donations', donationLimiter, async (request, response) => {
  const body = typeof request.body === 'object' && request.body !== null ? request.body as Record<string, unknown> : {};
  const { provider: requestedProvider, ...donationBody } = body;
  const validation = donationRequestSchema.safeParse(donationBody);
  if (!validation.success) {
    response.status(400).json({ error: 'INVALID_DONATION', fields: validation.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
    return;
  }

  const input = validation.data;
  const database = getPrisma();
  if (!database) {
    response.status(503).json({ error: 'PAYMENTS_NOT_CONFIGURED', message: 'Payment processing is not available yet.' });
    return;
  }

  try {
    const availability = await getProviderAvailability(database);
    const selection = resolveDonationProvider({
      requested: typeof requestedProvider === 'string' && requestedProvider.trim() ? requestedProvider.trim().toUpperCase() : undefined,
      currency: input.currency,
      frequency: input.frequency,
      providers: availability,
    });
    if ('error' in selection) {
      const status = selection.error === 'PAYMENTS_NOT_CONFIGURED' ? 503 : 422;
      const message = selection.error === 'PAYMENTS_NOT_CONFIGURED' ? 'Payment processing is not available yet.'
        : selection.error === 'CURRENCY_NOT_ENABLED' ? 'This currency is not enabled for the configured payment accounts.'
        : selection.error === 'RECURRING_NOT_CONFIGURED' ? 'Recurring gifts are not enabled for this payment setup yet.'
        : 'The selected payment provider is not available for this gift.';
      response.status(status).json({ error: selection.error, message });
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
          provider: selection.provider,
          status: DonationStatus.PENDING,
          frequency: input.frequency === 'monthly' ? DonationFrequency.MONTHLY : DonationFrequency.ONCE,
          currency: input.currency,
          amountMinor,
          designation: input.designation,
          anonymous: input.donor.anonymous,
        },
        select: { id: true, reference: true, currency: true, amountMinor: true, reportingCurrency: true },
      });
    });

    // Record the reporting conversion for this gift without delaying checkout.
    void snapshotDonationReporting(database, donation, { allowRefresh: true }).catch(() => undefined);

    try {
      const checkout = await initializeDonationCheckout({
        database,
        donation: { id: donation.id, reference: donation.reference, amountMinor, currency: input.currency, designation: input.designation },
        provider: selection.provider,
        donor: { email: donorEmail, fullName: donorName },
        frequency: input.frequency,
      });
      if (checkout.providerReference !== reference) {
        await database.donation.update({ where: { id: donation.id }, data: { providerReference: checkout.providerReference } });
      }
      response.status(201).json({ reference: donation.reference, checkoutUrl: checkout.checkoutUrl, provider: selection.provider, status: 'PENDING' });
    } catch (error) {
      await database.donation.update({ where: { id: donation.id }, data: { status: DonationStatus.FAILED, failureCode: paymentErrorCode(error) } });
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
  const database = getPrisma();
  if (!database) {
    response.status(503).json({ error: 'PAYMENT_VERIFICATION_NOT_CONFIGURED' });
    return;
  }

  try {
    const donation = await database.donation.findUnique({ where: { reference } });
    if (!donation) { response.status(404).json({ error: 'DONATION_NOT_FOUND' }); return; }
    if (([DonationStatus.SUCCEEDED, DonationStatus.REFUNDED, DonationStatus.PARTIALLY_REFUNDED, DonationStatus.CANCELLED] as DonationStatus[]).includes(donation.status)) {
      response.json(publicDonationStatus(donation));
      return;
    }

    const verification = await verifyDonationWithProvider(donation);
    if (verification.amountMinor !== donation.amountMinor || verification.currency !== donation.currency) {
      response.status(409).json({ error: 'PAYMENT_DETAILS_MISMATCH' });
      return;
    }
    if (verification.outcome === 'SUCCEEDED') {
      const claimed = await database.donation.updateMany({
        where: { id: donation.id, status: DonationStatus.PENDING },
        data: { status: DonationStatus.SUCCEEDED, providerTransactionId: verification.providerTransactionId, confirmedAt: new Date(), failureCode: null },
      });
      if (claimed.count > 0) await confirmDonationSuccess(database, donation, { providerTransactionId: verification.providerTransactionId });
    } else if (verification.outcome === 'FAILED') {
      await database.donation.updateMany({
        where: { id: donation.id, status: DonationStatus.PENDING },
        data: { status: DonationStatus.FAILED, providerTransactionId: verification.providerTransactionId, failureCode: 'provider_payment_failed' },
      });
    } else if (verification.outcome === 'CANCELLED') {
      await database.donation.updateMany({
        where: { id: donation.id, status: DonationStatus.PENDING },
        data: { status: DonationStatus.CANCELLED, providerTransactionId: verification.providerTransactionId, failureCode: 'checkout_expired' },
      });
    }
    const updated = await database.donation.findUnique({ where: { id: donation.id } });
    if (!updated) { response.status(404).json({ error: 'DONATION_NOT_FOUND' }); return; }
    response.json(publicDonationStatus(updated));
  } catch {
    response.status(502).json({ error: 'PAYMENT_VERIFICATION_FAILED', message: 'The payment status could not be verified. Please try again shortly.' });
  }
});

// Serve the built frontend when present. This lets a single Node process host
// both the API and the Vite build; a reverse proxy may still serve dist/ directly.
const distDir = fileURLToPath(new URL('../dist', import.meta.url));
if (existsSync(distDir)) {
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  app.use((request, response, next) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return next();
    if (request.path.startsWith('/api/')) return next();
    // Asset-like paths that did not resolve should 404 instead of returning HTML.
    if (/\.[A-Za-z0-9]+$/.test(request.path)) return next();
    response.sendFile(join(distDir, 'index.html'));
  });
}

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
  provider?: PaymentProvider | null;
  receiptNumber?: string | null;
}) {
  return {
    reference: donation.reference,
    status: donation.status,
    currency: donation.currency,
    amountMinor: donation.amountMinor.toString(),
    designation: donation.designation,
    confirmedAt: donation.confirmedAt?.toISOString() ?? null,
    provider: donation.provider ?? null,
    receiptNumber: donation.receiptNumber ?? null,
  };
}

function isUniqueConstraintError(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

class WebhookDonationNotFoundError extends Error {}
class WebhookPaymentMismatchError extends Error {}
