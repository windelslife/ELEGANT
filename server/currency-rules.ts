import { z } from 'zod';
import { supportedCurrencyCodes, type SupportedCurrency } from './env.js';

export type CurrencyMeta = {
  code: string;
  name: string;
  symbol: string;
  /** Primary two-letter country served by this currency. */
  country: string;
  region: string;
  minorDigits: number;
};

/** Display metadata for every currency the platform can ever accept. */
export const currencyMeta: Record<string, CurrencyMeta> = {
  NGN: { code: 'NGN', name: 'Nigerian naira', symbol: '₦', country: 'NG', region: 'West Africa', minorDigits: 0 },
  KES: { code: 'KES', name: 'Kenyan shilling', symbol: 'KSh', country: 'KE', region: 'East Africa', minorDigits: 2 },
  GHS: { code: 'GHS', name: 'Ghanaian cedi', symbol: 'GH₵', country: 'GH', region: 'West Africa', minorDigits: 2 },
  ZAR: { code: 'ZAR', name: 'South African rand', symbol: 'R', country: 'ZA', region: 'Southern Africa', minorDigits: 2 },
  USD: { code: 'USD', name: 'US dollar', symbol: '$', country: 'US', region: 'North America', minorDigits: 2 },
  GBP: { code: 'GBP', name: 'British pound', symbol: '£', country: 'GB', region: 'Europe', minorDigits: 2 },
  EUR: { code: 'EUR', name: 'Euro', symbol: '€', country: 'IE', region: 'Europe', minorDigits: 2 },
  CAD: { code: 'CAD', name: 'Canadian dollar', symbol: 'C$', country: 'CA', region: 'North America', minorDigits: 2 },
};

export const defaultCountryMap: Record<string, SupportedCurrency> = {
  NG: 'NGN', KE: 'KES', GH: 'GHS', ZA: 'ZAR', US: 'USD', GB: 'GBP', CA: 'CAD',
  AT: 'EUR', BE: 'EUR', BG: 'EUR', CY: 'EUR', EE: 'EUR', FI: 'EUR', FR: 'EUR', DE: 'EUR', GR: 'EUR', HR: 'EUR',
  IE: 'EUR', IT: 'EUR', LV: 'EUR', LT: 'EUR', LU: 'EUR', MT: 'EUR', NL: 'EUR', PT: 'EUR', SK: 'EUR', SI: 'EUR', ES: 'EUR',
};

export const defaultRegions: Record<string, SupportedCurrency[]> = {
  'West Africa': ['NGN', 'GHS'],
  'East Africa': ['KES'],
  'Southern Africa': ['ZAR'],
  'North America': ['USD', 'CAD'],
  Europe: ['GBP', 'EUR'],
};

const supportedEnum = z.enum(supportedCurrencyCodes);

export const currencySettingsSchema = z.object({
  enabled: z.array(supportedEnum).min(1, 'At least one currency must stay enabled.'),
  default: supportedEnum,
  reporting: supportedEnum,
  autoDetect: z.boolean().default(true),
  geoProvider: z.enum(['AUTO', 'CLOUDFLARE', 'VERCEL', 'CLOUDFRONT']).default('AUTO'),
  fallback: supportedEnum.default('USD'),
  countryMap: z.record(z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Country codes are two letters.'), supportedEnum),
  regions: z.record(z.string().trim().min(1).max(40), z.array(supportedEnum)),
}).strict().superRefine((value, context) => {
  if (!value.enabled.includes(value.default)) {
    context.addIssue({ code: 'custom', path: ['default'], message: 'The default currency must be one of the enabled currencies.' });
  }
  if (!value.enabled.includes(value.fallback)) {
    context.addIssue({ code: 'custom', path: ['fallback'], message: 'The fallback currency must be one of the enabled currencies.' });
  }
  for (const [country, code] of Object.entries(value.countryMap)) {
    if (!value.enabled.includes(code)) {
      context.addIssue({ code: 'custom', path: ['countryMap', country], message: `${country} maps to ${code}, which is not enabled.` });
    }
  }
  for (const [region, codes] of Object.entries(value.regions)) {
    for (const code of codes) {
      if (!value.enabled.includes(code)) {
        context.addIssue({ code: 'custom', path: ['regions', region], message: `${region} includes ${code}, which is not enabled.` });
      }
    }
  }
});

export type CurrencySettings = z.infer<typeof currencySettingsSchema>;

export const fallbackCurrencySettings: CurrencySettings = {
  enabled: [...supportedCurrencyCodes],
  default: 'USD',
  reporting: 'USD',
  autoDetect: true,
  geoProvider: 'AUTO',
  fallback: 'USD',
  countryMap: { ...defaultCountryMap },
  regions: Object.fromEntries(Object.entries(defaultRegions).map(([region, codes]) => [region, [...codes]])),
};

/** Parses stored settings, falling back field-by-field so one bad value cannot brick giving. */
export function normalizeCurrencySettings(value: unknown): CurrencySettings {
  const parsed = currencySettingsSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const partial = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
  const candidate = {
    enabled: Array.isArray(partial.enabled) ? partial.enabled : fallbackCurrencySettings.enabled,
    default: typeof partial.default === 'string' ? partial.default : fallbackCurrencySettings.default,
    reporting: typeof partial.reporting === 'string' ? partial.reporting : fallbackCurrencySettings.reporting,
    autoDetect: typeof partial.autoDetect === 'boolean' ? partial.autoDetect : fallbackCurrencySettings.autoDetect,
    geoProvider: typeof partial.geoProvider === 'string' ? partial.geoProvider : fallbackCurrencySettings.geoProvider,
    fallback: typeof partial.fallback === 'string' ? partial.fallback : Array.isArray(partial.enabled) && partial.enabled.includes('USD') ? 'USD' : typeof partial.default === 'string' ? partial.default : fallbackCurrencySettings.fallback,
    countryMap: typeof partial.countryMap === 'object' && partial.countryMap !== null ? partial.countryMap : fallbackCurrencySettings.countryMap,
    regions: typeof partial.regions === 'object' && partial.regions !== null ? partial.regions : fallbackCurrencySettings.regions,
  };
  const retry = currencySettingsSchema.safeParse(candidate);
  return retry.success ? retry.data : fallbackCurrencySettings;
}

/** Keeps only currencies that are both provider-offered and enabled by Super Admin. */
export function applyEnabledCurrencies(currencies: string[], enabled: string[]): string[] {
  const allowed = new Set(enabled);
  return currencies.filter((code) => allowed.has(code));
}

/** Extracts a privacy-safe ISO country code from trusted ingress headers. */
export function resolveCountryCode(headers: Record<string, string | undefined>, provider: 'AUTO' | 'CLOUDFLARE' | 'VERCEL' | 'CLOUDFRONT' = 'AUTO'): string | null {
  const sources = {
    CLOUDFLARE: ['cf-ipcountry'],
    VERCEL: ['x-vercel-ip-country'],
    CLOUDFRONT: ['cloudfront-viewer-country'],
    AUTO: ['cf-ipcountry', 'x-vercel-ip-country', 'cloudfront-viewer-country'],
  }[provider];
  for (const key of sources) {
    const country = headers[key]?.trim().toUpperCase();
    if (country && /^[A-Z]{2}$/.test(country) && country !== 'XX') return country;
  }
  return null;
}

/** Resolves a donor country code to a currency using the editable country map. */
export function resolveCountryCurrency(country: string | null | undefined, settings: Pick<CurrencySettings, 'countryMap'>): string | null {
  if (!country) return null;
  const mapped = settings.countryMap[country.trim().toUpperCase()];
  return mapped ?? null;
}
