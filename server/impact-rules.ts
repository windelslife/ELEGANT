import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a YYYY-MM-DD date.');

export const impactMetricInputSchema = z.object({
  key: z.string().trim().min(2).max(100).regex(/^[a-z0-9][a-z0-9-]*$/, 'Use a lowercase key such as people-supported.'),
  label: z.string().trim().min(2).max(160),
  value: z.number().finite(),
  unit: z.string().trim().max(40).nullable().optional(),
  periodStart: isoDate.nullable().optional(),
  periodEnd: isoDate.nullable().optional(),
  sourceReference: z.string().trim().min(3).max(500),
  verifiedAt: isoDate.nullable().optional(),
}).strict();

export const impactReportInputSchema = z.object({
  title: z.string().trim().min(3).max(180),
  reportingYear: z.number().int().min(2000).max(2100),
  fileUrl: z.string().trim().max(1000),
  reviewedAt: isoDate.nullable().optional(),
}).strict();

export type ImpactMetricInput = z.infer<typeof impactMetricInputSchema>;
export type ImpactReportInput = z.infer<typeof impactReportInputSchema>;

export function isSafeReportFileUrl(value: string | null | undefined) {
  if (!value) return false;
  if (/^\/api\/content\/media\/[a-z0-9]{20,32}$/i.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

export function todayIsoDate(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export type PublicImpactMetricRecord = {
  key: string;
  label: string;
  value: unknown;
  unit: string | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  sourceReference: string;
  verifiedAt: Date | null;
  status: string;
};

export type PublicImpactReportRecord = {
  id: string;
  title: string;
  reportingYear: number;
  fileUrl: string;
  reviewedAt: Date | null;
  publishedAt: Date | null;
  status: string;
};

const iso = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);

/** Only verified, published figures are public; values serialize as clean numeric strings. */
export function publicImpactMetrics(records: PublicImpactMetricRecord[]) {
  return records
    .filter((record) => record.status === 'PUBLISHED' && record.verifiedAt)
    .map((record) => ({
      key: record.key,
      label: record.label,
      value: String(Number(String(record.value))),
      unit: record.unit,
      periodStart: iso(record.periodStart),
      periodEnd: iso(record.periodEnd),
      sourceReference: record.sourceReference,
      verifiedAt: iso(record.verifiedAt),
    }))
    .sort((left, right) => left.label.localeCompare(right.label));
}

/** Only reviewed, published reports are public. */
export function publicImpactReports(records: PublicImpactReportRecord[]) {
  return records
    .filter((record) => record.status === 'PUBLISHED' && record.reviewedAt && record.publishedAt)
    .map((record) => ({
      id: record.id,
      title: record.title,
      reportingYear: record.reportingYear,
      fileUrl: record.fileUrl,
      reviewedAt: iso(record.reviewedAt),
      publishedAt: iso(record.publishedAt),
    }))
    .sort((left, right) => right.reportingYear - left.reportingYear || left.title.localeCompare(right.title));
}
