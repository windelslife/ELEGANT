import { DonationStatus, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { normalizeCurrencySettings } from './currency-rules.js';
import { getPrisma } from './db.js';
import { loadExchangeRateSnapshot, rateBetween, type RateSnapshot } from './exchange-rates.js';

const IMPACT_SETTINGS_KEY = 'impact.settings';

export const impactSettingsSchema = z.object({
  showDonors: z.boolean(),
  showFunds: z.boolean(),
  showCount: z.boolean(),
  showProjects: z.boolean(),
  kicker: z.string().trim().min(1).max(80),
  headline: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(400),
}).strict();

export type ImpactSettings = z.infer<typeof impactSettingsSchema>;

export const fallbackImpactSettings: ImpactSettings = {
  showDonors: true,
  showFunds: true,
  showCount: true,
  showProjects: true,
  kicker: 'OUR COLLECTIVE IMPACT',
  headline: 'Together, We Are Making a Difference.',
  description: 'Every act of generosity brings us closer to a world filled with hope, compassion, and opportunity. See the difference our community of supporters is making.',
};

/** Stored settings survive partial/garbage input by falling back field-by-field. */
export function normalizeImpactSettings(value: unknown): ImpactSettings {
  const parsed = impactSettingsSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const partial = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
  const pick = <K extends keyof ImpactSettings>(key: K) => typeof partial[key] === typeof fallbackImpactSettings[key] ? partial[key] as ImpactSettings[K] : fallbackImpactSettings[key];
  return {
    showDonors: pick('showDonors'),
    showFunds: pick('showFunds'),
    showCount: pick('showCount'),
    showProjects: pick('showProjects'),
    kicker: typeof partial.kicker === 'string' && partial.kicker.trim() ? partial.kicker.trim().slice(0, 80) : fallbackImpactSettings.kicker,
    headline: typeof partial.headline === 'string' && partial.headline.trim() ? partial.headline.trim().slice(0, 160) : fallbackImpactSettings.headline,
    description: typeof partial.description === 'string' && partial.description.trim() ? partial.description.trim().slice(0, 400) : fallbackImpactSettings.description,
  };
}

/** Statuses whose money counts as received (a later full refund nets out to zero). */
export const receivedStatuses = [DonationStatus.SUCCEEDED, DonationStatus.PARTIALLY_REFUNDED, DonationStatus.REFUNDED] as const;
/** Statuses counted as active successful donations (fully refunded gifts are not "received"). */
export const activeSuccessStatuses = [DonationStatus.SUCCEEDED, DonationStatus.PARTIALLY_REFUNDED] as const;

export type CurrencyGroupRow = {
  currency: string;
  exchangeRate: Prisma.Decimal | null;
  reportingCurrency: string | null;
  sumAmountMinor: bigint | null;
  sumRefundedAmountMinor: bigint | null;
};

/** Net received per currency: confirmed money minus confirmed refunds (full refunds net to zero). */
export function netByCurrency(groups: CurrencyGroupRow[]): Map<string, bigint> {
  const net = new Map<string, bigint>();
  for (const group of groups) {
    const amount = group.sumAmountMinor ?? 0n;
    const refunded = group.sumRefundedAmountMinor ?? 0n;
    const value = amount - refunded;
    if (value <= 0n) continue;
    net.set(group.currency, (net.get(group.currency) ?? 0n) + value);
  }
  return net;
}

export type ReportingTotal = {
  totalMinor: bigint;
  /** Currencies whose totals could not be converted because no rate was recorded or cached. */
  unconverted: string[];
  usedSnapshot: boolean;
  usedRecorded: boolean;
};

/**
 * Converts per-currency net totals into the reporting currency. Recorded per-donation
 * rates are preferred; the cached snapshot covers groups without one; currencies with
 * no usable rate at all are excluded and reported — never guessed.
 */
export function buildReportingTotal(groups: CurrencyGroupRow[], reporting: string, snapshot: RateSnapshot | null): ReportingTotal {
  let totalMinor = 0n;
  const unconverted = new Set<string>();
  let usedSnapshot = false;
  let usedRecorded = false;
  for (const group of groups) {
    const amount = group.sumAmountMinor ?? 0n;
    const refunded = group.sumRefundedAmountMinor ?? 0n;
    const net = amount - refunded;
    if (net <= 0n) continue;
    if (group.currency === reporting) { totalMinor += net; continue; }
    let rate: number | null = null;
    const recorded = group.exchangeRate != null && group.reportingCurrency === reporting ? Number(group.exchangeRate) : null;
    if (recorded !== null && Number.isFinite(recorded) && recorded > 0) { rate = recorded; usedRecorded = true; }
    else if (snapshot) {
      rate = rateBetween(group.currency, reporting, snapshot);
      if (rate !== null) usedSnapshot = true;
    }
    if (rate === null) { unconverted.add(group.currency); continue; }
    totalMinor += BigInt(Math.round(Number(net) * rate));
  }
  return { totalMinor, unconverted: [...unconverted].sort(), usedSnapshot, usedRecorded };
}

/** Visitor-facing approximate conversions of the native totals into every enabled currency. */
export function buildConvertedMap(native: Map<string, bigint>, snapshot: RateSnapshot | null, enabled: string[]): Record<string, string> | null {
  if (!snapshot) return null;
  const converted: Record<string, string> = {};
  for (const target of enabled) {
    let total = 0n;
    let usable = true;
    for (const [currency, net] of native) {
      if (currency === target) { total += net; continue; }
      const rate = rateBetween(currency, target, snapshot);
      if (rate === null) { usable = false; break; }
      total += BigInt(Math.round(Number(net) * rate));
    }
    if (usable) converted[target] = total.toString();
  }
  return Object.keys(converted).length ? converted : null;
}

export type ImpactStats = {
  donors: number;
  donationsCount: number;
  projectsCompleted: number;
  fundsRaised: {
    totalMinor: string;
    currency: string;
    asOf: string;
    native: { currency: string; netMinor: string }[];
    unconverted: string[];
    rateSource: 'recorded' | 'snapshot' | 'native';
  };
  converted: Record<string, string> | null;
};

/** Runs the aggregate queries. Four small indexed queries — never a full ledger scan in the response path. */
export async function computeImpactStats(): Promise<ImpactStats> {
  const database = getPrisma();
  const now = new Date().toISOString();
  if (!database) {
    return { donors: 0, donationsCount: 0, projectsCompleted: 0, fundsRaised: { totalMinor: '0', currency: 'USD', asOf: now, native: [], unconverted: [], rateSource: 'native' }, converted: null };
  }
  const settingsRecord = await database.siteSetting.findUnique({ where: { key: 'currency.settings' } });
  const currencySettings = normalizeCurrencySettings(settingsRecord ? (typeof settingsRecord.value === 'string' ? JSON.parse(settingsRecord.value) : settingsRecord.value) : null);
  const reporting = currencySettings.reporting;

  const [donors, donationsCount, projectsCompleted, groups, rateSnapshot] = await Promise.all([
    database.donor.count({ where: { donations: { some: { status: { in: [...activeSuccessStatuses] } } } } }),
    database.donation.count({ where: { status: { in: [...activeSuccessStatuses] } } }),
    database.project.count({ where: { completedAt: { not: null } } }),
    database.donation.groupBy({
      by: ['currency', 'exchangeRate', 'reportingCurrency'],
      where: { status: { in: [...receivedStatuses] } },
      _sum: { amountMinor: true, refundedAmountMinor: true },
    }),
    loadExchangeRateSnapshot({ refreshIfStale: false }),
  ]);

  const grouped: CurrencyGroupRow[] = groups.map((group) => ({
    currency: group.currency,
    exchangeRate: group.exchangeRate,
    reportingCurrency: group.reportingCurrency,
    sumAmountMinor: group._sum.amountMinor,
    sumRefundedAmountMinor: group._sum.refundedAmountMinor,
  }));
  const native = netByCurrency(grouped);
  const reportingTotal = buildReportingTotal(grouped, reporting, rateSnapshot.snapshot);

  return {
    donors,
    donationsCount,
    projectsCompleted,
    fundsRaised: {
      totalMinor: reportingTotal.totalMinor.toString(),
      currency: reporting,
      asOf: now,
      native: [...native.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([currency, netMinor]) => ({ currency, netMinor: netMinor.toString() })),
      unconverted: reportingTotal.unconverted,
      rateSource: reportingTotal.usedSnapshot ? 'snapshot' : reportingTotal.usedRecorded ? 'recorded' : 'native',
    },
    converted: buildConvertedMap(native, rateSnapshot.snapshot, currencySettings.enabled),
  };
}

/** Reads the homepage section configuration (heading, description, card toggles). */
export async function getImpactSettings(): Promise<ImpactSettings> {
  const database = getPrisma();
  if (!database) return fallbackImpactSettings;
  try {
    const record = await database.siteSetting.findUnique({ where: { key: IMPACT_SETTINGS_KEY } });
    if (!record) return fallbackImpactSettings;
    return normalizeImpactSettings(typeof record.value === 'string' ? JSON.parse(record.value) : record.value);
  } catch {
    return fallbackImpactSettings;
  }
}

const CACHE_TTL_MS = 60_000;
let cache: { value: ImpactStats; fetchedAt: number } | null = null;

/** Cached stats with a 60s backstop; every verified money/project change invalidates explicitly. */
export async function getImpactStats(): Promise<ImpactStats> {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache.value;
  const value = await computeImpactStats();
  cache = { value, fetchedAt: Date.now() };
  return value;
}

export function invalidateImpactStats() {
  cache = null;
}
