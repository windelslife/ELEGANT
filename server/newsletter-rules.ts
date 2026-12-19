import { randomBytes } from 'node:crypto';
import { z } from 'zod';

export const newsletterSources = ['footer_form', 'site_banner', 'admin_manual', 'import'] as const;

export const consentTextDefault = 'I agree to receive email updates from EVFC. I understand that I can unsubscribe at any time.';

export const newsletterSourceSchema = z.enum(newsletterSources);

export function doubleOptInEnabled() {
  return process.env.NEWSLETTER_DOUBLE_OPT_IN === 'true';
}

export function newToken(): string {
  return randomBytes(24).toString('hex');
}

export function csvEscape(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export const newsletterCampaignSchema = z.object({
  subject: z.string().trim().min(3).max(200),
  body: z.string().trim().min(10).max(20_000),
}).strict();

export const subscriberQuerySchema = z.object({
  search: z.string().trim().max(254).optional(),
  status: z.enum(['PENDING', 'SUBSCRIBED', 'UNSUBSCRIBED', 'ALL']).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
}).strict();

export type SubscriberQuery = z.infer<typeof subscriberQuerySchema>;

/** Base URL for unsubscribe/confirmation links inside emails. */
export function siteBaseUrl(): string | null {
  const value = process.env.APP_BASE_URL?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) return null;
    return url.toString().replace(/\/$/, '');
  } catch {
    return null;
  }
}

export function unsubscribeUrl(token: string): string | null {
  const base = siteBaseUrl();
  return base ? `${base}/newsletter/unsubscribe?token=${encodeURIComponent(token)}` : null;
}

export function confirmationUrl(token: string): string | null {
  const base = siteBaseUrl();
  return base ? `${base}/newsletter/confirm?token=${encodeURIComponent(token)}` : null;
}

/** The only status that may ever receive campaigns. PENDING (unconfirmed) and UNSUBSCRIBED are excluded. */
export const sendableSubscriberWhere = { status: 'SUBSCRIBED' as const };
