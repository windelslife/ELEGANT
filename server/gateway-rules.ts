import { z } from 'zod';

export type ProviderId = 'PAYSTACK' | 'FLUTTERWAVE' | 'PAYPAL' | 'STRIPE';

export const providerIds = ['PAYSTACK', 'FLUTTERWAVE', 'PAYPAL', 'STRIPE'] as const;

export type GatewayState = 'NOT_CONFIGURED' | 'DISABLED' | 'SANDBOX' | 'LIVE' | 'ERROR';

export const providerMeta: Record<ProviderId, {
  label: string;
  blurb: string;
  recurring: boolean;
  checkoutHosts: string[];
  defaultCurrencies: string[];
}> = {
  PAYSTACK: {
    label: 'Paystack',
    blurb: 'Pay with card, bank transfer or USSD.',
    recurring: false,
    checkoutHosts: ['checkout.paystack.com'],
    defaultCurrencies: ['NGN', 'GHS', 'KES', 'ZAR'],
  },
  FLUTTERWAVE: {
    label: 'Flutterwave',
    blurb: 'Pay with card, bank transfer or mobile money.',
    recurring: false,
    checkoutHosts: ['checkout.flutterwave.com'],
    defaultCurrencies: ['NGN', 'USD', 'GBP', 'EUR', 'KES', 'GHS', 'ZAR'],
  },
  PAYPAL: {
    label: 'PayPal',
    blurb: 'Pay securely with your PayPal balance or card.',
    recurring: true,
    checkoutHosts: ['www.paypal.com', 'sandbox.paypal.com'],
    defaultCurrencies: ['USD', 'GBP', 'EUR', 'CAD', 'ZAR'],
  },
  STRIPE: {
    label: 'Stripe',
    blurb: 'Pay with card, Apple Pay or Google Pay.',
    recurring: true,
    checkoutHosts: ['checkout.stripe.com', 'buy.stripe.com', 'payments.stripe.com'],
    defaultCurrencies: ['NGN', 'USD', 'GBP', 'EUR', 'CAD', 'KES', 'GHS', 'ZAR'],
  },
};

/** Providers in suggestion priority order, most appropriate first per currency region. */
const suggestionPriority: Record<string, ProviderId[]> = {
  NGN: ['FLUTTERWAVE', 'PAYSTACK', 'STRIPE', 'PAYPAL'],
  KES: ['FLUTTERWAVE', 'PAYSTACK', 'STRIPE', 'PAYPAL'],
  GHS: ['FLUTTERWAVE', 'PAYSTACK', 'STRIPE', 'PAYPAL'],
  ZAR: ['FLUTTERWAVE', 'PAYSTACK', 'STRIPE', 'PAYPAL'],
  USD: ['STRIPE', 'PAYPAL', 'FLUTTERWAVE', 'PAYSTACK'],
  GBP: ['STRIPE', 'PAYPAL', 'FLUTTERWAVE', 'PAYSTACK'],
  EUR: ['STRIPE', 'PAYPAL', 'FLUTTERWAVE', 'PAYSTACK'],
  CAD: ['STRIPE', 'PAYPAL', 'PAYSTACK', 'FLUTTERWAVE'],
};

export function chooseDefaultProvider(available: ProviderId[], currency: string): ProviderId | null {
  const priority = suggestionPriority[currency] ?? suggestionPriority.USD;
  for (const provider of priority) if (available.includes(provider)) return provider;
  return available[0] ?? null;
}

/** Checkout return/redirect URLs must be https and hosted by the provider. */
export function checkoutUrlAllowed(value: string, provider: ProviderId): boolean {
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return providerMeta[provider].checkoutHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}

export function deriveGatewayState(input: { configured: boolean; enabled: boolean; mode: 'sandbox' | 'live' | null }): GatewayState {
  if (!input.configured) return 'NOT_CONFIGURED';
  if (!input.enabled) return 'DISABLED';
  return input.mode === 'live' ? 'LIVE' : 'SANDBOX';
}

/** Exact decimal-string → minor units (PayPal reports amounts like "12.34"). */
export function majorDecimalToMinor(value: string): bigint {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) throw new RangeError('Amount is not a valid decimal.');
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

/** Major numeric amount (Flutterwave) → minor units. */
export function majorNumberToMinor(value: number): bigint {
  if (!Number.isFinite(value) || value < 0) throw new RangeError('Amount must be a non-negative number.');
  return majorDecimalToMinor(value.toFixed(2));
}

export function receiptNumberFor(now = new Date()): string {
  const year = now.getUTCFullYear();
  const randomPart = `${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  const token = randomPart.toUpperCase().replace(/[^A-Z0-9]/g, '').padEnd(8, '0').slice(0, 8);
  return `EVFC-${year}-${token}`;
}

export const donationProviderSchema = z.object({
  provider: z.enum(providerIds).optional(),
}).strict();

export type DonationProviderSelection = z.infer<typeof donationProviderSchema>;

export function providerCurrenciesFor(envCurrencies: string[], allowedCurrencies: string | null | undefined): string[] {
  const base = envCurrencies.map((value) => value.toUpperCase());
  if (!allowedCurrencies) return base;
  const override = allowedCurrencies.split(',').map((value) => value.trim().toUpperCase()).filter(Boolean);
  return base.filter((value) => override.includes(value));
}
