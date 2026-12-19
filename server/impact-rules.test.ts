import assert from 'node:assert/strict';
import test from 'node:test';
import {
  impactMetricInputSchema,
  impactReportInputSchema,
  isSafeReportFileUrl,
  publicImpactMetrics,
  publicImpactReports,
  todayIsoDate,
} from './impact-rules.js';

const validMetric = {
  key: 'people-supported',
  label: 'People supported',
  value: 1250,
  unit: 'people',
  periodStart: '2026-01-01',
  periodEnd: '2026-06-30',
  sourceReference: 'Quarterly programme records, Q1–Q2 2026',
  verifiedAt: '2026-07-15',
};

const validReport = {
  title: 'Annual report 2025',
  reportingYear: 2025,
  fileUrl: 'https://cdn.example.org/reports/annual-2025.pdf',
  reviewedAt: '2026-03-01',
};

test('accepts a complete verified metric', () => {
  const parsed = impactMetricInputSchema.safeParse(validMetric);
  assert.equal(parsed.success, true);
});

test('rejects an invalid metric key', () => {
  const parsed = impactMetricInputSchema.safeParse({ ...validMetric, key: 'People Supported!' });
  assert.equal(parsed.success, false);
});

test('rejects a non-numeric metric value and unknown fields', () => {
  assert.equal(impactMetricInputSchema.safeParse({ ...validMetric, value: 'lots' }).success, false);
  assert.equal(impactMetricInputSchema.safeParse({ ...validMetric, fabricated: true }).success, false);
});

test('rejects a malformed verification date', () => {
  const parsed = impactMetricInputSchema.safeParse({ ...validMetric, verifiedAt: '15/07/2026' });
  assert.equal(parsed.success, false);
});

test('accepts a report without a review date (review gates publication, not saving)', () => {
  const parsed = impactReportInputSchema.safeParse({ ...validReport, reviewedAt: undefined });
  assert.equal(parsed.success, true);
});

test('rejects an out-of-range reporting year and unknown fields', () => {
  assert.equal(impactReportInputSchema.safeParse({ ...validReport, reportingYear: 1999 }).success, false);
  assert.equal(impactReportInputSchema.safeParse({ ...validReport, notes: 'hi' }).success, false);
});

test('report file URLs allow https links and CMS media paths only', () => {
  assert.equal(isSafeReportFileUrl('https://cdn.example.org/report.pdf'), true);
  assert.equal(isSafeReportFileUrl('/api/content/media/abc123def456ghi789jkl0'), true);
  assert.equal(isSafeReportFileUrl('http://cdn.example.org/report.pdf'), false);
  assert.equal(isSafeReportFileUrl('javascript:alert(1)'), false);
  assert.equal(isSafeReportFileUrl('https://user:pass@example.org/report.pdf'), false);
  assert.equal(isSafeReportFileUrl(''), false);
  assert.equal(isSafeReportFileUrl(null), false);
});

test('only verified published metrics are public and values serialize cleanly', () => {
  const records = [
    { ...validMetric, status: 'PUBLISHED', value: 1250, unit: 'people' },
    { ...validMetric, label: 'Draft metric', status: 'DRAFT', value: 999 },
    { ...validMetric, label: 'Unverified metric', status: 'PUBLISHED', verifiedAt: null, value: 500 },
    { ...validMetric, label: 'Decimal metric', value: 12.5, unit: '%', verifiedAt: '2026-07-15', periodStart: null, periodEnd: null, status: 'PUBLISHED' },
  ];
  const publicRows = publicImpactMetrics(records.map((row) => ({ ...row, periodStart: row.periodStart ? new Date(`${row.periodStart}T00:00:00.000Z`) : null, periodEnd: row.periodEnd ? new Date(`${row.periodEnd}T00:00:00.000Z`) : null, verifiedAt: row.verifiedAt ? new Date(`${row.verifiedAt}T00:00:00.000Z`) : null })));
  assert.deepEqual(publicRows.map((row) => row.label), ['Decimal metric', 'People supported']);
  assert.equal(publicRows[1].value, '1250');
  assert.equal(publicRows[0].value, '12.5');
  assert.equal(publicRows[0].periodStart, null);
  assert.ok(publicRows.every((row) => row.verifiedAt));
});

test('only reviewed published reports are public, newest year first', () => {
  const records = [
    { id: 'rep1', title: 'Annual report 2025', reportingYear: 2025, fileUrl: 'https://cdn.example.org/a-2025.pdf', reviewedAt: new Date('2026-03-01T00:00:00.000Z'), publishedAt: new Date('2026-03-02T00:00:00.000Z'), status: 'PUBLISHED' },
    { id: 'rep2', title: 'Annual report 2024', reportingYear: 2024, fileUrl: 'https://cdn.example.org/a-2024.pdf', reviewedAt: new Date('2025-03-01T00:00:00.000Z'), publishedAt: new Date('2025-03-02T00:00:00.000Z'), status: 'PUBLISHED' },
    { id: 'rep3', title: 'Draft report', reportingYear: 2026, fileUrl: 'https://cdn.example.org/d.pdf', reviewedAt: null, publishedAt: null, status: 'DRAFT' },
    { id: 'rep4', title: 'Unreviewed report', reportingYear: 2026, fileUrl: 'https://cdn.example.org/u.pdf', reviewedAt: null, publishedAt: new Date('2026-01-01T00:00:00.000Z'), status: 'PUBLISHED' },
  ];
  const publicRows = publicImpactReports(records);
  assert.deepEqual(publicRows.map((row) => row.id), ['rep1', 'rep2']);
  assert.equal(publicRows[0].reviewedAt, '2026-03-01');
});

test('todayIsoDate returns a YYYY-MM-DD UTC date', () => {
  assert.match(todayIsoDate(new Date('2026-12-19T23:59:59.999Z')), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(todayIsoDate(new Date('2026-12-19T13:00:00.000Z')), '2026-12-19');
});
