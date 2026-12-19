import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { normalizeCurrencySettings } from './currency-rules.js';
import { getPrisma } from './db.js';
import { supportedCurrencyCodes } from './env.js';

const RATE_SETTING_KEY = 'currency.rates';
const DEFAULT_MAX_AGE_MS = 60 * 60 * 1000; // rates refresh hourly when read
const DEFAULT_PROVIDER_URL = 'https://open.er-api.com/v6/latest/USD';

export class ExchangeRateError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.name = 'ExchangeRateError';
    this.code = code;
  }
}

/** Tolerates the two common free-provider shapes: er-api (time_last_update_unix) and frankfurter (date). */
const ratesResponseSchema = z.object({
  base_code: z.string().length(3).optional(),
  base: z.string().length(3).optional(),
  rates: z.record(z.string(), z.number().positive().finite()),
  time_last_update_unix: z.number().optional(),
  date: z.string().optional(),
}).passthrough();

export type RateSnapshot = {
  base: string;
  rates: Record<string, number>;
  /** When EVFC's server retrieved this snapshot (ISO 8601). */
  fetchedAt: string;
  /** Provider's own timestamp when it published the rates, if supplied. */
  providerTime: string | null;
  provider: string;
};

function providerUrl() {
  return process.env.EXCHANGE_RATE_API_URL?.trim() || DEFAULT_PROVIDER_URL;
}

/** Fetches live rates from the configured HTTPS provider. Never accepts rates from the client. */
export async function fetchExchangeRates(): Promise<RateSnapshot> {
  const url = providerUrl();
  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== 'https:' && !(parsedUrl.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsedUrl.hostname))) {
      throw new ExchangeRateError('RATE_PROVIDER_NOT_CONFIGURED');
    }
  } catch (error) {
    if (error instanceof ExchangeRateError) throw error;
    throw new ExchangeRateError('RATE_PROVIDER_NOT_CONFIGURED');
  }
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { Accept: 'application/json' } });
  } catch {
    throw new ExchangeRateError('RATE_PROVIDER_UNAVAILABLE');
  }
  if (!response.ok) throw new ExchangeRateError('RATE_PROVIDER_UNAVAILABLE');
  let body: unknown;
  try { body = await response.json(); } catch { throw new ExchangeRateError('RATE_PROVIDER_INVALID_RESPONSE'); }
  const parsed = ratesResponseSchema.safeParse(body);
  if (!parsed.success) throw new ExchangeRateError('RATE_PROVIDER_INVALID_RESPONSE');
  const base = (parsed.data.base_code ?? parsed.data.base ?? 'USD').toUpperCase();
  const supported = new Set<string>(supportedCurrencyCodes);
  const rates: Record<string, number> = {};
  for (const [code, value] of Object.entries(parsed.data.rates)) {
    const upper = code.toUpperCase();
    if (upper !== base && supported.has(upper)) rates[upper] = value;
  }
  if (!supported.has(base)) throw new ExchangeRateError('RATE_PROVIDER_INVALID_RESPONSE');
  const providerTime = parsed.data.time_last_update_unix
    ? new Date(parsed.data.time_last_update_unix * 1000).toISOString()
    : parsed.data.date ?? null;
  return { base, rates, fetchedAt: new Date().toISOString(), providerTime, provider: new URL(url).hostname };
}

async function readStoredSnapshot(): Promise<RateSnapshot | null> {
  const database = getPrisma();
  if (!database) return null;
  try {
    const record = await database.siteSetting.findUnique({ where: { key: RATE_SETTING_KEY } });
    if (!record) return null;
    const value = typeof record.value === 'string' ? JSON.parse(record.value) : record.value;
    const snapshot = ratesSnapshotSchema.safeParse(value);
    return snapshot.success ? { ...snapshot.data, providerTime: snapshot.data.providerTime ?? null } : null;
  } catch {
    return null;
  }
}

const ratesSnapshotSchema = z.object({
  base: z.string().length(3),
  rates: z.record(z.string(), z.number().positive().finite()),
  fetchedAt: z.string(),
  providerTime: z.string().nullable().optional(),
  provider: z.string(),
});

/** Persists a snapshot so every later calculation reuses the same timestamped rates. */
export async function persistExchangeRates(snapshot: RateSnapshot): Promise<void> {
  const database = getPrisma();
  if (!database) throw new ExchangeRateError('RATE_STORAGE_UNAVAILABLE');
  await database.siteSetting.upsert({
    where: { key: RATE_SETTING_KEY },
    create: { key: RATE_SETTING_KEY, value: snapshot as unknown as Prisma.InputJsonValue, description: 'Cached exchange-rate snapshot with retrieval timestamp.' },
    update: { value: snapshot as unknown as Prisma.InputJsonValue },
  });
}

export async function refreshExchangeRates(): Promise<RateSnapshot> {
  const snapshot = await fetchExchangeRates();
  await persistExchangeRates(snapshot);
  return snapshot;
}

/**
 * Returns the freshest snapshot. Stale-but-present rates are served with `stale: true`
 * when the provider cannot be reached — never a hardcoded fallback.
 */
export async function loadExchangeRateSnapshot(options: { maxAgeMs?: number; refreshIfStale?: boolean } = {}): Promise<{ snapshot: RateSnapshot | null; stale: boolean }> {
  const maxAgeMs = options.maxAgeMs ?? DEFAULT_MAX_AGE_MS;
  const stored = await readStoredSnapshot();
  const age = stored ? Date.now() - Date.parse(stored.fetchedAt) : Number.POSITIVE_INFINITY;
  if (stored && Number.isFinite(age) && age >= 0 && age < maxAgeMs) return { snapshot: stored, stale: false };
  if (options.refreshIfStale === false) return { snapshot: stored, stale: true };
  try {
    const refreshed = await refreshExchangeRates();
    return { snapshot: refreshed, stale: false };
  } catch {
    return { snapshot: stored, stale: true };
  }
}

/** Cross rate between two currencies from a snapshot (base-relative rates). */
export function rateBetween(from: string, to: string, snapshot: RateSnapshot): number | null {
  if (from === to) return 1;
  const fromRate = from === snapshot.base ? 1 : snapshot.rates[from];
  const toRate = to === snapshot.base ? 1 : snapshot.rates[to];
  if (!fromRate || !toRate) return null;
  const rate = toRate / fromRate;
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

/** Server-side conversion of minor units using a recorded snapshot. Returns null when a rate is missing. */
export function convertMinorUnits(amountMinor: bigint, from: string, to: string, snapshot: RateSnapshot): bigint | null {
  if (from === to) return amountMinor;
  const rate = rateBetween(from, to, snapshot);
  if (rate === null) return null;
  const converted = Number(amountMinor) * rate;
  if (!Number.isFinite(converted) || converted < 0) return null;
  return BigInt(Math.round(converted));
}

/**
 * Records the reporting-currency conversion on a donation exactly once: original amount
 * and currency stay untouched, and the rate plus its timestamp are stamped alongside.
 * With no rate available the fields stay null — never a guessed number.
 */
export async function snapshotDonationReporting(
  database: Prisma.TransactionClient,
  donation: { id: string; currency: string; amountMinor: bigint; reportingCurrency?: string | null },
  options: { allowRefresh?: boolean } = {},
): Promise<void> {
  if (donation.reportingCurrency) return;
  let reporting: string;
  try {
    const record = await database.siteSetting.findUnique({ where: { key: 'currency.settings' } });
    const value = record ? (typeof record.value === 'string' ? JSON.parse(record.value) : record.value) : null;
    reporting = normalizeCurrencySettings(value).reporting;
  } catch {
    reporting = normalizeCurrencySettings(null).reporting;
  }
  if (reporting === donation.currency) return;
  const { snapshot } = await loadExchangeRateSnapshot({ refreshIfStale: options.allowRefresh ?? false, maxAgeMs: options.allowRefresh ? DEFAULT_MAX_AGE_MS : 0 });
  if (!snapshot) return;
  const rate = rateBetween(donation.currency, reporting, snapshot);
  const reportingAmount = convertMinorUnits(donation.amountMinor, donation.currency, reporting, snapshot);
  if (rate === null || reportingAmount === null) return;
  await database.donation.update({
    where: { id: donation.id },
    data: {
      exchangeRate: rate.toFixed(10),
      exchangeRateAt: new Date(snapshot.fetchedAt),
      reportingCurrency: reporting,
      reportingAmountMinor: reportingAmount,
    },
  });
}
