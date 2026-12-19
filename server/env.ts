export const supportedCurrencyCodes = ['NGN', 'USD', 'GBP', 'EUR', 'CAD'] as const;
export type SupportedCurrency = (typeof supportedCurrencyCodes)[number];

const supportedCurrencySet = new Set<string>(supportedCurrencyCodes);

export function getDatabaseUrl() {
  const value = process.env.DATABASE_URL?.trim();
  return value ? value : null;
}

export function getPaystackSettings() {
  const secretKey = process.env.PAYSTACK_SECRET_KEY?.trim() || null;
  const callback = process.env.PAYSTACK_CALLBACK_URL?.trim() || null;
  const callbackUrl = callback ? safeCallbackUrl(callback) : null;
  const configured = (process.env.PAYSTACK_SUPPORTED_CURRENCIES || 'NGN')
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
