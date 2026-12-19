import { DonationStatus, PaymentProvider, type Donation, type Prisma } from '@prisma/client';
import { getFlutterwaveSettings, getPayPalSettings, getPaystackSettings, getStripeSettings, type ProviderMode } from './env.js';
import { chooseDefaultProvider, deriveGatewayState, providerCurrenciesFor, providerMeta, receiptNumberFor, type GatewayState, type ProviderId } from './gateway-rules.js';
import { FlutterwaveError, initializeFlutterwaveCheckout, verifyFlutterwaveTransaction } from './flutterwave.js';
import { PayPalError, capturePayPalOrder, createPayPalOrder, getPayPalOrder } from './paypal.js';
import { PaystackError, initializePaystackTransaction, verifyPaystackTransaction } from './paystack.js';
import { StripeError, createStripeCheckoutSession, retrieveStripeCheckoutSession } from './stripe.js';
import { sendDonationReceipt } from './email.js';

type Database = Prisma.TransactionClient;

export type ProviderAvailability = {
  id: ProviderId;
  label: string;
  blurb: string;
  state: GatewayState;
  mode: ProviderMode | null;
  configured: boolean;
  enabled: boolean;
  currencies: string[];
  recurring: boolean;
  checkoutHosts: string[];
};

const providerOrder: ProviderId[] = ['FLUTTERWAVE', 'PAYPAL', 'STRIPE', 'PAYSTACK'];

function paystackMode(secretKey: string | null): ProviderMode {
  return secretKey?.startsWith('sk_live_') ? 'live' : 'sandbox';
}

export async function getProviderAvailability(database: Database): Promise<ProviderAvailability[]> {
  const configs = await database.paymentGatewayConfig.findMany();
  const configByProvider = new Map(configs.map((config) => [config.provider as PaymentProvider, config]));

  const flw = getFlutterwaveSettings();
  const paypal = getPayPalSettings();
  const stripe = getStripeSettings();
  const paystack = getPaystackSettings();

  const definitions: Array<{
    id: ProviderId;
    configured: boolean;
    mode: ProviderMode | null;
    envCurrencies: string[];
    enabledByDefault: boolean;
    recurring: boolean;
  }> = [
    { id: 'FLUTTERWAVE', configured: flw.configured, mode: flw.configured ? flw.mode : null, envCurrencies: flw.currencies, enabledByDefault: false, recurring: providerMeta.FLUTTERWAVE.recurring },
    { id: 'PAYPAL', configured: paypal.configured, mode: paypal.configured ? paypal.mode : null, envCurrencies: paypal.currencies, enabledByDefault: false, recurring: providerMeta.PAYPAL.recurring },
    { id: 'STRIPE', configured: stripe.configured, mode: stripe.configured ? stripe.mode : null, envCurrencies: stripe.currencies, enabledByDefault: false, recurring: providerMeta.STRIPE.recurring },
    { id: 'PAYSTACK', configured: Boolean(paystack.secretKey && paystack.callbackUrl), mode: paystack.secretKey ? paystackMode(paystack.secretKey) : null, envCurrencies: paystack.currencies, enabledByDefault: true, recurring: providerMeta.PAYSTACK.recurring },
  ];

  return definitions.map((definition) => {
    const config = configByProvider.get(definition.id as PaymentProvider);
    const enabled = config ? config.isEnabled : definition.enabledByDefault;
    return {
      id: definition.id,
      label: providerMeta[definition.id].label,
      blurb: providerMeta[definition.id].blurb,
      state: deriveGatewayState({ configured: definition.configured, enabled, mode: definition.mode }),
      mode: definition.configured ? definition.mode : null,
      configured: definition.configured,
      enabled,
      currencies: providerCurrenciesFor(definition.envCurrencies, config?.allowedCurrencies),
      recurring: definition.recurring,
      checkoutHosts: providerMeta[definition.id].checkoutHosts,
    };
  }).sort((left, right) => providerOrder.indexOf(left.id) - providerOrder.indexOf(right.id));
}

export function isProviderAvailable(provider: ProviderAvailability): boolean {
  return provider.state === 'SANDBOX' || provider.state === 'LIVE';
}

export function resolveDonationProvider(input: {
  requested: string | undefined;
  currency: string;
  frequency: 'once' | 'monthly';
  providers: ProviderAvailability[];
}): { provider: ProviderId; providers: ProviderAvailability[] } | { error: 'PAYMENTS_NOT_CONFIGURED' | 'PROVIDER_NOT_CONFIGURED' | 'CURRENCY_NOT_ENABLED' | 'RECURRING_NOT_CONFIGURED' } {
  const available = input.providers.filter(isProviderAvailable);
  if (!available.length) return { error: 'PAYMENTS_NOT_CONFIGURED' };
  const forCurrency = available.filter((provider) => provider.currencies.includes(input.currency));
  if (!forCurrency.length) return { error: 'CURRENCY_NOT_ENABLED' };
  const eligible = input.frequency === 'monthly' ? forCurrency.filter((provider) => provider.recurring) : forCurrency;
  if (!eligible.length) return { error: 'RECURRING_NOT_CONFIGURED' };
  if (input.requested) {
    const requested = input.requested.toUpperCase() as ProviderId;
    if (!providerMeta[requested]) return { error: 'PROVIDER_NOT_CONFIGURED' };
    const match = available.find((provider) => provider.id === requested);
    if (!match) return { error: 'PROVIDER_NOT_CONFIGURED' };
    if (!match.currencies.includes(input.currency)) return { error: 'CURRENCY_NOT_ENABLED' };
    if (input.frequency === 'monthly' && !match.recurring) return { error: 'RECURRING_NOT_CONFIGURED' };
    return { provider: match.id, providers: eligible };
  }
  const chosen = chooseDefaultProvider(eligible.map((provider) => provider.id), input.currency);
  if (!chosen) return { error: 'PROVIDER_NOT_CONFIGURED' };
  return { provider: chosen, providers: eligible };
}

function donationReturnUrls(reference: string): { successUrl: string; cancelUrl: string } | null {
  const base = process.env.DONATION_RETURN_URL?.trim()
    || getPaystackSettings().callbackUrl
    || getFlutterwaveSettings().callbackUrl;
  if (!base) return null;
  try {
    const url = new URL(base);
    url.search = '';
    url.hash = '';
    const successUrl = new URL(url.toString());
    successUrl.searchParams.set('reference', reference);
    const cancelUrl = new URL(url.toString());
    cancelUrl.pathname = cancelUrl.pathname.replace(/\/thank-you\/?$/, '/cancelled') || '/donation/cancelled';
    if (cancelUrl.pathname === successUrl.pathname) cancelUrl.pathname = '/donation/cancelled';
    return { successUrl: successUrl.toString(), cancelUrl: cancelUrl.toString() };
  } catch {
    return null;
  }
}

export async function initializeDonationCheckout(input: {
  database: Database;
  donation: { id: string; reference: string; amountMinor: bigint; currency: string; designation: string };
  provider: ProviderId;
  donor: { email: string; fullName: string | null };
}): Promise<{ checkoutUrl: string; providerReference: string }> {
  const { provider } = input;
  if (provider === 'PAYSTACK') {
    const settings = getPaystackSettings();
    if (!settings.secretKey || !settings.callbackUrl) throw new PaystackError('PROVIDER_NOT_CONFIGURED');
    const checkout = await initializePaystackTransaction({
      secret: settings.secretKey,
      email: input.donor.email,
      amountMinor: input.donation.amountMinor,
      currency: input.donation.currency,
      reference: input.donation.reference,
      callbackUrl: settings.callbackUrl,
      metadata: { donationId: input.donation.id, designation: input.donation.designation },
    });
    return { checkoutUrl: checkout.authorizationUrl, providerReference: checkout.providerReference };
  }
  if (provider === 'FLUTTERWAVE') {
    const settings = getFlutterwaveSettings();
    if (!settings.secretKey || !settings.callbackUrl) throw new FlutterwaveError('PROVIDER_NOT_CONFIGURED');
    return initializeFlutterwaveCheckout({
      secretKey: settings.secretKey,
      email: input.donor.email,
      name: input.donor.fullName,
      amountMinor: input.donation.amountMinor,
      currency: input.donation.currency,
      txRef: input.donation.reference,
      callbackUrl: settings.callbackUrl,
      metadata: { donationId: input.donation.id, designation: input.donation.designation },
    });
  }
  const urls = donationReturnUrls(input.donation.reference);
  if (!urls) throw provider === 'STRIPE' ? new StripeError('RETURN_URL_NOT_CONFIGURED') : new PayPalError('RETURN_URL_NOT_CONFIGURED');
  if (provider === 'STRIPE') {
    const settings = getStripeSettings();
    if (!settings.secretKey) throw new StripeError('PROVIDER_NOT_CONFIGURED');
    return createStripeCheckoutSession({
      secretKey: settings.secretKey,
      amountMinor: input.donation.amountMinor,
      currency: input.donation.currency,
      reference: input.donation.reference,
      email: input.donor.email,
      mode: 'payment',
      successUrl: urls.successUrl,
      cancelUrl: urls.cancelUrl,
    });
  }
  const settings = getPayPalSettings();
  if (!settings.clientId || !settings.clientSecret) throw new PayPalError('PROVIDER_NOT_CONFIGURED');
  return createPayPalOrder({
    clientId: settings.clientId,
    clientSecret: settings.clientSecret,
    mode: settings.mode,
    amountMinor: input.donation.amountMinor,
    currency: input.donation.currency,
    reference: input.donation.reference,
    returnUrl: urls.successUrl,
    cancelUrl: urls.cancelUrl,
  });
}

export type ProviderVerification = {
  outcome: 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'PENDING';
  providerTransactionId: string;
  amountMinor: bigint;
  currency: string;
};

export async function verifyDonationWithProvider(donation: Donation): Promise<ProviderVerification> {
  if (donation.provider === PaymentProvider.PAYSTACK) {
    const settings = getPaystackSettings();
    if (!settings.secretKey) throw new PaystackError('PROVIDER_NOT_CONFIGURED');
    const verification = await verifyPaystackTransaction(settings.secretKey, donation.reference);
    const outcome = verification.status === 'success' ? 'SUCCEEDED' : ['failed', 'abandoned'].includes(verification.status) ? 'FAILED' : 'PENDING';
    return { outcome, providerTransactionId: verification.id, amountMinor: verification.amountMinor, currency: verification.currency };
  }
  if (donation.provider === PaymentProvider.FLUTTERWAVE) {
    const settings = getFlutterwaveSettings();
    if (!settings.secretKey) throw new FlutterwaveError('PROVIDER_NOT_CONFIGURED');
    const verification = await verifyFlutterwaveTransaction(settings.secretKey, donation.reference);
    const outcome = verification.status === 'successful' ? 'SUCCEEDED' : ['failed', 'cancelled'].includes(verification.status) ? 'FAILED' : 'PENDING';
    return { outcome, providerTransactionId: verification.id, amountMinor: verification.amountMinor, currency: verification.currency };
  }
  if (donation.provider === PaymentProvider.STRIPE) {
    const settings = getStripeSettings();
    if (!settings.secretKey || !donation.providerReference) throw new StripeError('PROVIDER_NOT_CONFIGURED');
    const session = await retrieveStripeCheckoutSession(settings.secretKey, donation.providerReference);
    const reference = session.metadata?.reference;
    if (reference !== donation.reference) throw new StripeError('PROVIDER_REFERENCE_MISMATCH');
    const amountMinor = session.amount_total === null ? null : BigInt(session.amount_total);
    const outcome = session.payment_status === 'paid' ? 'SUCCEEDED' : session.status === 'expired' ? 'CANCELLED' : 'PENDING';
    return {
      outcome,
      providerTransactionId: session.payment_intent ?? session.subscription ?? session.id,
      amountMinor: amountMinor ?? donation.amountMinor,
      currency: session.currency.toUpperCase(),
    };
  }
  const settings = getPayPalSettings();
  if (!settings.clientId || !settings.clientSecret || !donation.providerReference) throw new PayPalError('PROVIDER_NOT_CONFIGURED');
  const order = await getPayPalOrder({ clientId: settings.clientId, clientSecret: settings.clientSecret, mode: settings.mode, orderId: donation.providerReference });
  const capture = order.purchase_units?.[0]?.captures?.[0];
  if (order.status === 'COMPLETED' && capture?.status === 'COMPLETED') {
    const value = Number(capture.amount.value);
    const amountMinor = BigInt(Math.round(value * 100));
    const outcome = capture.amount.currency_code.toUpperCase() === donation.currency ? 'SUCCEEDED' : 'PENDING';
    return { outcome, providerTransactionId: capture.id, amountMinor, currency: capture.amount.currency_code.toUpperCase() };
  }
  if (order.status === 'APPROVED') {
    const captureResult = await capturePayPalOrder({ clientId: settings.clientId, clientSecret: settings.clientSecret, mode: settings.mode, orderId: order.id });
    const amountMinor = captureResult.currency === donation.currency ? captureResult.amountMinor : donation.amountMinor;
    return { outcome: 'SUCCEEDED', providerTransactionId: captureResult.id, amountMinor, currency: captureResult.currency };
  }
  if (order.status === 'CREATED' || order.status === 'APPROVED') return { outcome: 'PENDING', providerTransactionId: order.id, amountMinor: donation.amountMinor, currency: donation.currency };
  if (order.status === 'VOIDED') return { outcome: 'FAILED', providerTransactionId: order.id, amountMinor: donation.amountMinor, currency: donation.currency };
  return { outcome: 'PENDING', providerTransactionId: order.id, amountMinor: donation.amountMinor, currency: donation.currency };
}

function amountLabel(amountMinor: bigint, currency: string) {
  const major = Number(amountMinor) / 100;
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency, maximumFractionDigits: 2 }).format(major);
  } catch {
    return `${currency} ${major.toFixed(2)}`;
  }
}

export async function confirmDonationSuccess(
  database: Database,
  donation: Donation,
  data: { providerTransactionId: string | null },
) {
  const receiptNumber = donation.receiptNumber ?? receiptNumberFor();
  const confirmedAt = new Date();
  const updated = await database.donation.update({
    where: { id: donation.id },
    data: {
      status: DonationStatus.SUCCEEDED,
      confirmedAt,
      providerTransactionId: data.providerTransactionId ?? donation.providerTransactionId,
      receiptNumber,
      failureCode: null,
    },
    include: { donor: { select: { email: true } } },
  });
  void sendDonationReceipt({
    email: updated.donor.email,
    receiptNumber,
    amountLabel: amountLabel(updated.amountMinor, updated.currency),
    reference: updated.reference,
    provider: providerMeta[donation.provider as ProviderId]?.label ?? donation.provider,
    confirmedAt,
  }).catch(() => undefined);
  return updated;
}

export async function markDonationFailed(database: Database, donation: Donation, failureCode: string) {
  return database.donation.update({
    where: { id: donation.id },
    data: { status: DonationStatus.FAILED, failureCode: failureCode.slice(0, 80) },
  });
}

export async function applyDonationRefund(database: Database, donation: Donation, refundedAmountMinor: bigint | null) {
  const fullRefund = refundedAmountMinor === null || refundedAmountMinor >= donation.amountMinor;
  return database.donation.update({
    where: { id: donation.id },
    data: fullRefund
      ? { status: DonationStatus.REFUNDED, refundedAt: new Date(), refundedAmountMinor: donation.amountMinor }
      : { status: DonationStatus.PARTIALLY_REFUNDED, refundedAmountMinor },
  });
}

export function paymentErrorCode(error: unknown): string {
  if (error instanceof PaystackError || error instanceof FlutterwaveError || error instanceof PayPalError || error instanceof StripeError) {
    return error.code.slice(0, 80);
  }
  return 'provider_initialization_failed';
}
