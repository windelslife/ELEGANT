export const supportedCurrencyCodes = ['NGN', 'KES', 'GHS', 'ZAR', 'USD', 'GBP', 'EUR', 'CAD'] as const;
export type SupportedCurrency = (typeof supportedCurrencyCodes)[number];

const supportedCurrencySet = new Set<string>(supportedCurrencyCodes);

export function getDatabaseUrl() {
  const value = process.env.DATABASE_URL?.trim();
  return value ? value : null;
}

function parseCurrencyList(value: string | undefined, fallback: string): SupportedCurrency[] {
  const configured = (value || fallback)
    .split(',')
    .map((entry) => entry.trim().toUpperCase())
    .filter((entry): entry is SupportedCurrency => supportedCurrencySet.has(entry));
  return [...new Set(configured)];
}

function safeHttpsUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export type ProviderMode = 'sandbox' | 'live';

export function getFlutterwaveSettings() {
  const secretKey = process.env.FLW_SECRET_KEY?.trim() || null;
  const publicKey = process.env.FLW_PUBLIC_KEY?.trim() || null;
  const webhookSecretHash = process.env.FLW_WEBHOOK_SECRET_HASH?.trim() || null;
  const callbackUrl = safeHttpsUrl(process.env.FLW_CALLBACK_URL?.trim());
  const mode: ProviderMode = process.env.FLW_ENV === 'live' ? 'live' : 'sandbox';
  return {
    secretKey,
    publicKey,
    webhookSecretHash,
    callbackUrl,
    mode,
    currencies: parseCurrencyList(process.env.FLW_SUPPORTED_CURRENCIES, 'NGN,USD,GBP,EUR,KES,GHS,ZAR'),
    configured: Boolean(secretKey && callbackUrl),
  };
}

export function getPayPalSettings() {
  const clientId = process.env.PAYPAL_CLIENT_ID?.trim() || null;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET?.trim() || null;
  const webhookId = process.env.PAYPAL_WEBHOOK_ID?.trim() || null;
  const mode: ProviderMode = process.env.PAYPAL_MODE === 'live' ? 'live' : 'sandbox';
  return {
    clientId,
    clientSecret,
    webhookId,
    mode,
    currencies: parseCurrencyList(process.env.PAYPAL_SUPPORTED_CURRENCIES, 'USD,GBP,EUR,CAD,ZAR'),
    configured: Boolean(clientId && clientSecret),
  };
}

export function getStripeSettings() {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim() || null;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim() || null;
  const mode: ProviderMode = secretKey?.startsWith('sk_live_') ? 'live' : 'sandbox';
  return {
    secretKey,
    webhookSecret,
    mode,
    currencies: parseCurrencyList(process.env.STRIPE_SUPPORTED_CURRENCIES, 'NGN,USD,GBP,EUR,CAD,KES,GHS,ZAR'),
    configured: Boolean(secretKey),
  };
}

export function getPaystackSettings() {
  const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim() || null;
  const callback = process.env.PAYSTACK_CALLBACK_URL?.trim() || null;
  const callbackUrl = callback ? safeCallbackUrl(callback) : null;
  const configured = (process.env.PAYSTACK_SUPPORTED_CURRENCIES || 'NGN,GHS,KES,ZAR')
    .split(',')
    .map((value) => value.trim().toUpperCase())
    .filter((value): value is SupportedCurrency => supportedCurrencySet.has(value));
  const currencies = [...new Set(configured)];
  const databaseReady = Boolean(getDatabaseUrl());
  const providerReady = Boolean(secretKey && callbackUrl);

  return {
    secretKey,
    callbackUrl,
    currencies,
    databaseReady,
    providerReady,
    paymentsEnabled: databaseReady && providerReady && currencies.length > 0,
    recurringEnabled: false,
  };
}

function safeCallbackUrl(value: string): string | null {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
