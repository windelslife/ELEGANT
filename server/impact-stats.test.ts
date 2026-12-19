import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Prisma } from '@prisma/client';
import {
  buildConvertedMap,
  buildReportingTotal,
  fallbackImpactSettings,
  netByCurrency,
  normalizeImpactSettings,
  type CurrencyGroupRow,
} from './impact-stats.js';
import type { RateSnapshot } from './exchange-rates.js';

const snapshot = (rates: Record<string, number>, base = 'USD'): RateSnapshot => ({
  base,
  rates,
  fetchedAt: '2026-12-19T00:00:00.000Z',
  providerTime: null,
  provider: 'test',
});

const group = (
  currency: string,
  amount: bigint,
  refunded: bigint | null = null,
  exchangeRate: Prisma.Decimal | null = null,
  reportingCurrency: string | null = null,
): CurrencyGroupRow => ({ currency, exchangeRate, reportingCurrency, sumAmountMinor: amount, sumRefundedAmountMinor: refunded });

describe('normalizeImpactSettings', () => {
  it('falls back field-by-field to the published defaults', () => {
    const normalized = normalizeImpactSettings({ showDonors: false, headline: '   ' });
    assert.strictEqual(normalized.showDonors, false);
    assert.strictEqual(normalized.headline, fallbackImpactSettings.headline);
    assert.strictEqual(normalized.showFunds, fallbackImpactSettings.showFunds);
    assert.strictEqual(normalized.kicker, fallbackImpactSettings.kicker);
    assert.strictEqual(normalized.description, fallbackImpactSettings.description);
  });

  it('keeps valid values', () => {
    const normalized = normalizeImpactSettings({
      showDonors: true, showFunds: false, showCount: true, showProjects: false,
      kicker: 'LIVE FIGURES', headline: 'Real numbers only.', description: 'Ledger-derived.',
    });
    assert.deepEqual(normalized, {
      showDonors: true, showFunds: false, showCount: true, showProjects: false,
      kicker: 'LIVE FIGURES', headline: 'Real numbers only.', description: 'Ledger-derived.',
    });
  });

  it('returns the published defaults for non-object payloads', () => {
    assert.deepEqual(normalizeImpactSettings('nope'), fallbackImpactSettings);
    assert.deepEqual(normalizeImpactSettings(null), fallbackImpactSettings);
    assert.deepEqual(normalizeImpactSettings(42), fallbackImpactSettings);
  });
});

describe('netByCurrency', () => {
  it('nets refunded amounts down within each currency and drops zeroed currencies', () => {
    const net = netByCurrency([
      group('NGN', BigInt(100_000), BigInt(2_500)),
      group('NGN', BigInt(5_000), null),
      group('KES', BigInt(90_000), BigInt(90_000)),
    ]);
    assert.strictEqual(net.get('NGN'), BigInt(102_500)); // 100000 − 2500 + 5000
    assert.strictEqual(net.has('KES'), false); // fully refunded → nothing received
  });
});

describe('buildReportingTotal', () => {
  it('converts with recorded per-donation exchange rates when the reporting currency still matches', () => {
    const result = buildReportingTotal(
      [group('KES', BigInt(250_000), null, new Prisma.Decimal('0.007751938'), 'USD')],
      'USD',
      null,
    );
    assert.strictEqual(result.totalMinor, BigInt(1938)); // 250000 × 0.007751938 = 1937.98… → round
    assert.strictEqual(result.usedRecorded, true);
    assert.strictEqual(result.usedSnapshot, false);
    assert.deepEqual(result.unconverted, []);
  });

  it('ignores a recorded rate whose reporting currency no longer matches and uses the snapshot instead', () => {
    const result = buildReportingTotal(
      [group('KES', BigInt(100_000), null, new Prisma.Decimal('9'), 'NGN')],
      'USD',
      snapshot({ KES: 129 }),
    );
    assert.strictEqual(result.totalMinor, BigInt(775)); // 100000 × (1/129) = 775.19… → round
    assert.strictEqual(result.usedSnapshot, true);
    assert.strictEqual(result.usedRecorded, false);
  });

  it('reports currencies without any rate instead of guessing', () => {
    const result = buildReportingTotal(
      [group('NGN', BigInt(500_00)), group('XAF', BigInt(77_700))],
      'NGN',
      null,
    );
    assert.strictEqual(result.totalMinor, BigInt(500_00));
    assert.deepEqual(result.unconverted, ['XAF']);
    assert.strictEqual(result.usedRecorded, false);
    assert.strictEqual(result.usedSnapshot, false);
  });

  it('nets full and oversized refunds down to zero without going negative', () => {
    const result = buildReportingTotal(
      [group('NGN', BigInt(100_00), BigInt(100_00)), group('NGN', BigInt(10_00), BigInt(40_00))],
      'NGN',
      null,
    );
    assert.strictEqual(result.totalMinor, BigInt(0));
    assert.deepEqual(result.unconverted, []);
  });

  it('returns an empty total when the ledger has no rows', () => {
    const result = buildReportingTotal([], 'USD', null);
    assert.strictEqual(result.totalMinor, BigInt(0));
    assert.deepEqual(result.unconverted, []);
  });
});

describe('buildConvertedMap', () => {
  it('converts each enabled currency from snapshot rates and skips currencies without one', () => {
    const native = new Map([['KES', BigInt(250_000)], ['NGN', BigInt(50_000)]]);
    const converted = buildConvertedMap(native, snapshot({ KES: 129, NGN: 1500 }), ['NGN', 'KES', 'USD', 'GHS']);
    assert.deepEqual(converted, {
      NGN: '2956977', // 250000 × (1500/129) + 50000
      KES: '254300',  // 50000 × (129/1500) + 250000
      USD: '1971',    // 250000 × (1/129) + 50000 × (1/1500)
      // GHS has no snapshot rate → the whole GHS figure would be a guess, so it is omitted.
    });
  });

  it('returns null without a snapshot rather than inventing rates', () => {
    assert.strictEqual(buildConvertedMap(new Map([['NGN', BigInt(100)]]), null, ['NGN', 'USD']), null);
  });
});
