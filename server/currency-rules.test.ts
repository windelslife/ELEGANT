import assert from 'node:assert/strict';
import test from 'node:test';
import { supportedCurrencyCodes } from './env.js';
import { applyEnabledCurrencies, currencyMeta, currencySettingsSchema, defaultCountryMap, fallbackCurrencySettings, normalizeCurrencySettings, resolveCountryCode, resolveCountryCurrency } from './currency-rules.js';
import { convertMinorUnits, rateBetween, type RateSnapshot } from './exchange-rates.js';
import { chooseDefaultProvider, providerCurrenciesFor, providerMeta } from './gateway-rules.js';
import { donationRequestSchema } from './validation.js';

test('Kenya, Ghana and South Africa are supported alongside the existing currencies', () => {
  for (const code of ['NGN', 'KES', 'GHS', 'ZAR', 'USD', 'GBP', 'EUR', 'CAD']) {
    assert.ok((supportedCurrencyCodes as readonly string[]).includes(code), `${code} missing`);
    assert.ok(currencyMeta[code], `${code} has no display metadata`);
  }
  assert.equal(currencyMeta.KES.symbol, 'KSh');
  assert.equal(currencyMeta.GHS.symbol, 'GH₵');
  assert.equal(currencyMeta.ZAR.symbol, 'R');
  assert.equal(currencyMeta.NGN.symbol, '₦');
});

test('donations accept the new currencies and reject unsupported ones', () => {
  for (const currency of ['KES', 'GHS', 'ZAR'] as const) {
    const parsed = donationRequestSchema.safeParse({
      amount: 100, currency, frequency: 'once', designation: 'general',
      donor: { email: 'donor@example.com', anonymous: true },
    });
    assert.equal(parsed.success, true, `${currency} should be accepted`);
  }
  const unknown = donationRequestSchema.safeParse({
    amount: 100, currency: 'XAF', frequency: 'once', designation: 'general',
    donor: { email: 'donor@example.com', anonymous: true },
  });
  assert.equal(unknown.success, false, 'unsupported currencies rejected');
});

test('provider defaults and suggestion order cover the African currencies', () => {
  assert.ok(providerMeta.FLUTTERWAVE.defaultCurrencies.includes('KES'));
  assert.ok(providerMeta.FLUTTERWAVE.defaultCurrencies.includes('GHS'));
  assert.ok(providerMeta.FLUTTERWAVE.defaultCurrencies.includes('ZAR'));
  assert.ok(providerMeta.STRIPE.defaultCurrencies.includes('ZAR'));
  assert.ok(providerMeta.PAYPAL.defaultCurrencies.includes('ZAR'), 'PayPal offers ZAR on eligible accounts');
  assert.ok(!providerMeta.PAYPAL.defaultCurrencies.includes('KES'), 'PayPal does not claim KES by default');
  const chosen = chooseDefaultProvider(['STRIPE', 'FLUTTERWAVE', 'PAYSTACK'], 'KES');
  assert.equal(chosen, 'FLUTTERWAVE');
  const intersection = providerCurrenciesFor(['NGN', 'KES', 'GHS'], 'KES,ZAR');
  assert.deepEqual(intersection, ['KES']);
});

test('the enabled-currency gate narrows provider offers without inventing currencies', () => {
  assert.deepEqual(applyEnabledCurrencies(['NGN', 'KES', 'USD'], ['KES', 'ZAR']), ['KES']);
  assert.deepEqual(applyEnabledCurrencies(['NGN'], ['KES']), []);
  assert.deepEqual(applyEnabledCurrencies(['KES'], ['KES']), ['KES']);
});

test('currency settings validate defaults and mappings against enabled currencies', () => {
  const good = {
    enabled: ['NGN', 'KES', 'GHS', 'ZAR', 'USD'],
    default: 'NGN',
    reporting: 'USD',
    countryMap: { NG: 'NGN', KE: 'KES', GH: 'GHS', ZA: 'ZAR' },
    regions: { 'West Africa': ['NGN', 'GHS'] },
  };
  assert.equal(currencySettingsSchema.safeParse(good).success, true);
  assert.equal(currencySettingsSchema.safeParse({ ...good, default: 'GBP' }).success, false, 'default must be enabled');
  assert.equal(currencySettingsSchema.safeParse({ ...good, countryMap: { KE: 'GBP' } }).success, false, 'country mapping must be enabled');
  assert.equal(currencySettingsSchema.safeParse({ ...good, enabled: ['NGN'] }).success, false, 'mappings referencing disabled currencies rejected');
  assert.equal(currencySettingsSchema.safeParse({ ...good, enabled: [] }).success, false, 'at least one currency stays enabled');
});

test('normalizeCurrencySettings survives garbage and returns working defaults', () => {
  assert.deepEqual(normalizeCurrencySettings(null).enabled, [...supportedCurrencyCodes]);
  const broken = normalizeCurrencySettings({ enabled: ['NOPE'], default: 42, countryMap: 'x' });
  assert.deepEqual(broken.enabled, [...supportedCurrencyCodes]);
  assert.equal(broken.default, 'USD');
  assert.equal(broken.fallback, 'USD');
  const partial = normalizeCurrencySettings({ enabled: ['NGN', 'KES'], default: 'KES', reporting: 'USD', countryMap: { KE: 'KES' }, regions: {} });
  assert.deepEqual(partial.enabled, ['NGN', 'KES']);
  assert.equal(partial.default, 'KES');
});

test('country resolution uses the editable map and covers supported local currencies and Eurozone', () => {
  const settings = { countryMap: defaultCountryMap };
  assert.equal(resolveCountryCurrency('ng', settings), 'NGN');
  assert.equal(resolveCountryCurrency('ke', settings), 'KES');
  assert.equal(resolveCountryCurrency('GH', settings), 'GHS');
  assert.equal(resolveCountryCurrency('ZA', settings), 'ZAR');
  assert.equal(resolveCountryCurrency('GB', settings), 'GBP');
  assert.equal(resolveCountryCurrency('FR', settings), 'EUR');
  assert.equal(resolveCountryCurrency('HR', settings), 'EUR');
  assert.equal(resolveCountryCurrency('JP', settings), null);
  assert.equal(resolveCountryCurrency(null, settings), null);
});

test('country detection only accepts normalized two-letter country codes from trusted proxy headers', () => {
  assert.equal(resolveCountryCode({ 'cf-ipcountry': 'ng' }), 'NG');
  assert.equal(resolveCountryCode({ 'x-vercel-ip-country': 'GB' }), 'GB');
  assert.equal(resolveCountryCode({ 'cloudfront-viewer-country': 'FR' }), 'FR');
  assert.equal(resolveCountryCode({ 'cf-ipcountry': 'NG', 'x-vercel-ip-country': 'GB' }, 'VERCEL'), 'GB');
  assert.equal(resolveCountryCode({ 'cf-ipcountry': 'NG' }, 'VERCEL'), null);
  assert.equal(resolveCountryCode({ 'cf-ipcountry': 'XX' }), null);
  assert.equal(resolveCountryCode({ 'cf-ipcountry': 'NG,US' }), null);
  assert.equal(resolveCountryCode({ 'x-country-code': 'NG' }), null);
  assert.equal(resolveCountryCode({}), null);
});

const snapshot: RateSnapshot = {
  base: 'USD',
  rates: { NGN: 1550, KES: 129, GHS: 15.4, ZAR: 18.2, GBP: 0.79 },
  fetchedAt: '2026-12-21T10:00:00.000Z',
  providerTime: '2026-12-21T09:00:00.000Z',
  provider: 'rates.example',
};

test('cross rates derive from the snapshot base without hardcoded values', () => {
  assert.equal(rateBetween('USD', 'USD', snapshot), 1);
  assert.equal(rateBetween('USD', 'NGN', snapshot), 1550);
  assert.ok(Math.abs((rateBetween('NGN', 'KES', snapshot) ?? 0) - (129 / 1550)) < 1e-12);
  assert.equal(rateBetween('NGN', 'CAD', snapshot), null, 'missing CAD rate returns null instead of guessing');
});

test('server-side conversion rounds minor units and refuses missing rates', () => {
  assert.equal(convertMinorUnits(100_00n, 'USD', 'USD', snapshot), 100_00n, 'identity conversion');
  // $100.00 → NGN at 1550 = 155,000.00 → 15,500,000 kobo
  assert.equal(convertMinorUnits(100_00n, 'USD', 'NGN', snapshot), 15_500_000n);
  // 15,500,000 kobo → USD at 1/1550 rounds back to 10000
  assert.equal(convertMinorUnits(15_500_000n, 'NGN', 'USD', snapshot), 100_00n);
  assert.equal(convertMinorUnits(100_00n, 'USD', 'CAD', snapshot), null);
});
