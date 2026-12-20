import { z } from 'zod';
import { AdminRole, EmailCategory, EmailFolder, MessageSource, MessageWorkflow } from '@prisma/client';
import { randomUUID } from 'node:crypto';

// ---------------------------------------------------------------------------
// Messages & Email Center — validation, sanitization and pure policy helpers.
// Nothing in this module touches the database or the network.
// ---------------------------------------------------------------------------

const emailSchema = z.string().trim().toLowerCase().max(254).refine(
  (value) => z.string().email().safeParse(value).success && !/[\r\n<>]/.test(value),
  'Enter a valid email address.',
);

export function recipientListSchema(max = 30) {
  return z.array(emailSchema).min(1).max(max);
}

export function optionalRecipientsSchema(max = 30) {
  return z.array(emailSchema).max(max).optional();
}

export function subjectSchema() {
  return z.string().trim().min(1).max(500).refine((value) => !/[\r\n]/.test(value), 'Subject cannot contain line breaks.');
}

export const attachmentInputSchema = z.object({
  filename: z.string().min(1).max(200),
  contentType: z.string().min(3).max(150),
  data: z.string().min(1).max(14_000_000),
}).strict();

// Attachment allowlist: documents, spreadsheets, plain text and raster images.
// Executables, archives, HTML and SVG (which can carry script) are rejected.
const ALLOWED_CONTENT_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/rtf',
  'application/vnd.oasis.opendocument.text',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);
const ALLOWED_EXTENSIONS = new Set([
  '.pdf', '.txt', '.csv', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.rtf', '.odt',
  '.png', '.jpg', '.jpeg', '.gif', '.webp',
]);
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export function sanitizeFilename(input: string) {
  const cleaned = input
    .replace(/[\\/\u0000-\u001f\u007f]/g, '_')
    .replace(/^\.+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  return cleaned || 'attachment';
}

export type NormalizedAttachment = {
  filename: string;
  contentType: string;
  sizeBytes: number;
  buffer: Buffer;
};

export function normalizeAttachment(input: z.infer<typeof attachmentInputSchema>): NormalizedAttachment | { error: string } {
  const filename = sanitizeFilename(input.filename);
  const extension = filename.toLowerCase().match(/\.[a-z0-9]{1,8}$/)?.[0] ?? '';
  const contentType = input.contentType.split(';')[0]!.trim().toLowerCase();
  if (!ALLOWED_CONTENT_TYPES.has(contentType) || !ALLOWED_EXTENSIONS.has(extension)) {
    return { error: `ATTACHMENT_TYPE_NOT_ALLOWED:${filename}` };
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(input.data.replace(/\s+/g, ''))) {
    return { error: 'ATTACHMENT_DATA_INVALID' };
  }
  const buffer = Buffer.from(input.data, 'base64');
  if (buffer.length === 0) return { error: 'ATTACHMENT_DATA_INVALID' };
  if (buffer.length > MAX_ATTACHMENT_BYTES) return { error: `ATTACHMENT_TOO_LARGE:${filename}` };
  return { filename, contentType, sizeBytes: buffer.length, buffer };
}

export function totalAttachmentBytes(inputs: z.infer<typeof attachmentInputSchema>[]) {
  let total = 0;
  for (const input of inputs) {
    total += Math.floor((input.data.replace(/\s+/g, '').length * 3) / 4);
  }
  return total;
}

// Removes active content from inbound HTML email before it is stored or rendered
// in the dashboard. Attribute and tag filtering, not a full HTML parser: good
// enough as defence-in-depth behind an authenticated staff-only viewer.
export function sanitizeEmailHtml(input: string) {
  let html = input.slice(0, 500_000);
  html = html.replace(/<(script|style|iframe|object|embed|link|meta|form|base|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  html = html.replace(/<(script|style|iframe|object|embed|link|meta|form|base|svg)\b[^>]*\/?>/gi, '');
  html = html.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  html = html.replace(/(href|src|action)\s*=\s*(?:"|')\s*(?:javascript|vbscript|data)\s*:/gi, '$1="#blocked:');
  html = html.replace(/(href|src|action)\s*=\s*(?:javascript|vbscript|data)\s*:/gi, '$1="#blocked:');
  return html;
}

export function htmlToText(html: string, limit = 200_000) {
  return html
    .replace(/<(br|\/p|\/div|\/tr|\/h[1-6])\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, limit);
}

export function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// ---------------------------------------------------------------------------
// Roles & scope: FINANCE_OFFICER and VOLUNTEER_COORDINATOR only ever see their
// own source scope plus threads explicitly assigned to them. Everyone else with
// messages:read sees the whole inbox.
// ---------------------------------------------------------------------------

const roleSourceScope: Partial<Record<AdminRole, MessageSource[]>> = {
  FINANCE_OFFICER: [MessageSource.DONATION],
  VOLUNTEER_COORDINATOR: [MessageSource.VOLUNTEER],
};

export function sourceScopeForRole(role: AdminRole): MessageSource[] | null {
  if (role === AdminRole.SUPER_ADMIN || role === AdminRole.ADMINISTRATOR) return null;
  return roleSourceScope[role] ?? [];
}

export function threadVisibleTo(
  role: AdminRole,
  adminId: string,
  thread: { source: MessageSource; assignedToId: string | null },
) {
  const scope = sourceScopeForRole(role);
  if (scope === null) return true;
  if (thread.assignedToId === adminId) return true;
  return scope.includes(thread.source);
}

// ---------------------------------------------------------------------------
// Message-ID generation & subject helpers (header injection impossible: these
// only ever emit RFC-safe values).
// ---------------------------------------------------------------------------

export function generateMessageIdHeader(domain: string) {
  const safeDomain = domain.replace(/[^a-z0-9.-]/gi, '').slice(0, 100) || 'evfc.local';
  return `<${randomUUID()}@${safeDomain}>`;
}

export function domainOf(address: string) {
  return address.split('@')[1]?.toLowerCase() || 'evfc.local';
}

export function normalizeSubjectForMatch(subject: string) {
  return subject
    .replace(/^((re|fwd?|aw)\s*:\s*)+/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, 500);
}

export function mailboxDisplayName(name: string | null | undefined, email: string) {
  const trimmed = name?.trim();
  if (!trimmed || /[\r\n<>]/.test(trimmed)) return email;
  return trimmed.slice(0, 160);
}

// ---------------------------------------------------------------------------
// Email templates
// ---------------------------------------------------------------------------

export type TemplateVariableMap = Record<string, string | number | null | undefined>;

export function renderTemplateString(template: string, variables: TemplateVariableMap, html: boolean) {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_match, key: string) => {
    const value = variables[key];
    if (value === null || value === undefined) return '';
    const text = String(value).slice(0, 4000);
    return html ? escapeHtml(text) : text;
  });
}

export function renderTemplate(
  template: { subject: string; bodyText: string; bodyHtml: string | null },
  variables: TemplateVariableMap,
) {
  const subject = renderTemplateString(template.subject, variables, false).slice(0, 500);
  const bodyText = renderTemplateString(template.bodyText, variables, false);
  const bodyHtml = template.bodyHtml ? sanitizeEmailHtml(renderTemplateString(template.bodyHtml, variables, true)) : null;
  return { subject, bodyText, bodyHtml };
}

export const DEFAULT_SIGNATURE =
  'Elegant Vision Foundation & Charity (EVFC)\nHumanity. Compassion. Hope.';

export type DefaultTemplateSeed = {
  key: string;
  name: string;
  category: string;
  subject: string;
  bodyText: string;
  bodyHtml: string | null;
  description: string;
};

export const DEFAULT_TEMPLATES: DefaultTemplateSeed[] = [
  {
    key: 'contact_acknowledgement',
    name: 'Contact enquiry acknowledgement',
    category: 'ACKNOWLEDGEMENT',
    subject: 'We received your message — EVFC',
    bodyText: 'Hello {{senderName}},\n\nThank you for contacting Elegant Vision Foundation & Charity. We have received your message about "{{subject}}" and a member of our team will respond shortly.\n\nWarm regards,\n{{signature}}',
    bodyHtml: '<p>Hello {{senderName}},</p><p>Thank you for contacting <strong>Elegant Vision Foundation &amp; Charity</strong>. We have received your message about &ldquo;{{subject}}&rdquo; and a member of our team will respond shortly.</p><p>Warm regards,<br />{{signature}}</p>',
    description: 'Automatic acknowledgement for website contact form submissions.',
  },
  {
    key: 'volunteer_acknowledgement',
    name: 'Volunteer application acknowledgement',
    category: 'ACKNOWLEDGEMENT',
    subject: 'Your EVFC volunteer application',
    bodyText: 'Hello {{senderName}},\n\nThank you for your interest in volunteering with Elegant Vision Foundation & Charity. We have received your application ({{subject}}) and our volunteer team will be in touch.\n\nWith gratitude,\n{{signature}}',
    bodyHtml: '<p>Hello {{senderName}},</p><p>Thank you for your interest in volunteering with <strong>Elegant Vision Foundation &amp; Charity</strong>. We have received your application and our volunteer team will be in touch.</p><p>With gratitude,<br />{{signature}}</p>',
    description: 'Automatic acknowledgement for volunteer applications.',
  },
  {
    key: 'partnership_acknowledgement',
    name: 'Partnership enquiry acknowledgement',
    category: 'ACKNOWLEDGEMENT',
    subject: 'Your partnership enquiry — EVFC',
    bodyText: 'Hello {{senderName}},\n\nThank you for reaching out about partnering with Elegant Vision Foundation & Charity. Our partnerships team will review your enquiry and respond soon.\n\nKind regards,\n{{signature}}',
    bodyHtml: '<p>Hello {{senderName}},</p><p>Thank you for reaching out about partnering with <strong>Elegant Vision Foundation &amp; Charity</strong>. Our partnerships team will review your enquiry and respond soon.</p><p>Kind regards,<br />{{signature}}</p>',
    description: 'Automatic acknowledgement for partnership enquiries.',
  },
  {
    key: 'donor_thank_you',
    name: 'Donor thank-you message',
    category: 'TRANSACTIONAL',
    subject: 'Thank you for your generosity — EVFC',
    bodyText: 'Hello {{donorName}},\n\nYour gift of {{amount}} has been received with gratitude. Your support helps EVFC serve communities with humanity, compassion and hope.\n\nReceipt reference: {{reference}}\n\nWith sincere thanks,\n{{signature}}',
    bodyHtml: '<p>Hello {{donorName}},</p><p>Your gift of <strong>{{amount}}</strong> has been received with gratitude. Your support helps EVFC serve communities with humanity, compassion and hope.</p><p>Receipt reference: {{reference}}</p><p>With sincere thanks,<br />{{signature}}</p>',
    description: 'Thank-you note for confirmed donations.',
  },
  {
    key: 'donation_receipt',
    name: 'Donation receipt',
    category: 'TRANSACTIONAL',
    subject: 'EVFC donation receipt {{receiptNumber}}',
    bodyText: 'Hello {{donorName}},\n\nThis is your receipt for a confirmed donation.\n\nReceipt: {{receiptNumber}}\nReference: {{reference}}\nAmount: {{amount}}\nProvider: {{provider}}\nConfirmed: {{confirmedAt}}\n\nPlease keep this for your records.\n\n{{signature}}',
    bodyHtml: '<p>Hello {{donorName}},</p><p>This is your receipt for a confirmed donation.</p><table cellpadding="6"><tr><td>Receipt</td><td><strong>{{receiptNumber}}</strong></td></tr><tr><td>Reference</td><td>{{reference}}</td></tr><tr><td>Amount</td><td>{{amount}}</td></tr><tr><td>Provider</td><td>{{provider}}</td></tr><tr><td>Confirmed</td><td>{{confirmedAt}}</td></tr></table><p>Please keep this for your records.</p><p>{{signature}}</p>',
    description: 'Receipt details for a verified, server-confirmed donation.',
  },
  {
    key: 'general_response',
    name: 'General enquiry response',
    category: 'ACKNOWLEDGEMENT',
    subject: 'Re: {{subject}}',
    bodyText: 'Hello {{senderName}},\n\nThank you for your message. Here is our response:\n\n{{responseBody}}\n\nKind regards,\n{{signature}}',
    bodyHtml: '<p>Hello {{senderName}},</p><p>Thank you for your message. Here is our response:</p><p>{{responseBody}}</p><p>Kind regards,<br />{{signature}}</p>',
    description: 'Reusable reply body for general enquiries.',
  },
  {
    key: 'newsletter_welcome',
    name: 'Newsletter welcome',
    category: 'MARKETING',
    subject: 'Welcome to EVFC updates',
    bodyText: 'Hello,\n\nThank you for subscribing to Elegant Vision Foundation & Charity updates. You will receive verified news about our programmes and giving opportunities.\n\nYou can unsubscribe at any time using the link in any email.\n\n{{signature}}',
    bodyHtml: '<p>Hello,</p><p>Thank you for subscribing to <strong>Elegant Vision Foundation &amp; Charity</strong> updates. You will receive verified news about our programmes and giving opportunities.</p><p>You can unsubscribe at any time using the link in any email.</p><p>{{signature}}</p>',
    description: 'Welcome note for new newsletter subscribers.',
  },
  {
    key: 'account_verification',
    name: 'Email verification',
    category: 'TRANSACTIONAL',
    subject: 'Verify your email address — EVFC',
    bodyText: 'Hello {{senderName}},\n\nPlease confirm your email address by opening the link below:\n\n{{verificationUrl}}\n\nIf you did not request this, you can ignore this email.\n\n{{signature}}',
    bodyHtml: '<p>Hello {{senderName}},</p><p>Please confirm your email address:</p><p><a href="{{verificationUrl}}">Verify my email address</a></p><p>If you did not request this, you can ignore this email.</p><p>{{signature}}</p>',
    description: 'Double-opt-in style verification email.',
  },
];

// ---------------------------------------------------------------------------
// Schemas for dashboard mutations
// ---------------------------------------------------------------------------

const encryptionEnum = z.enum(['SSL', 'STARTTLS', 'NONE']);

export const smtpConfigSchema = z.object({
  host: z.string().trim().min(1).max(255),
  port: z.number().int().min(1).max(65535),
  encryption: encryptionEnum,
  username: z.string().trim().max(254).nullable().optional(),
  password: z.string().max(512).nullable().optional(),
  timeoutSec: z.number().int().min(5).max(120).optional(),
}).strict();

export const imapConfigSchema = z.object({
  enabled: z.boolean(),
  host: z.string().trim().max(255).nullable().optional(),
  port: z.number().int().min(1).max(65535).nullable().optional(),
  encryption: encryptionEnum.optional(),
  username: z.string().trim().max(254).nullable().optional(),
  password: z.string().max(512).nullable().optional(),
  folder: z.string().trim().min(1).max(200).optional(),
}).strict();

export const emailAccountSchema = z.object({
  address: emailSchema,
  displayName: z.string().trim().min(1).max(160),
  department: z.string().trim().max(120).nullable().optional(),
  enabled: z.boolean().optional(),
  isDefault: z.boolean().optional(),
  fromName: z.string().trim().max(160).nullable().optional(),
  replyTo: z.string().trim().max(254).nullable().optional()
    .refine((value) => !value || z.string().email().safeParse(value).success, 'Enter a valid reply-to address.'),
  smtp: smtpConfigSchema,
  imap: imapConfigSchema.optional(),
}).strict().refine(
  (value) => !value.imap?.enabled || Boolean(value.imap.host && value.imap.port),
  { message: 'IMAP host and port are required when IMAP is enabled.', path: ['imap'] },
);

export const sendEmailSchema = z.object({
  clientToken: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, 'Invalid client token.'),
  mode: z.enum(['new', 'reply', 'replyAll', 'forward']),
  threadId: z.string().min(1).max(64).optional(),
  draftId: z.string().min(1).max(64).optional(),
  accountId: z.string().min(1).max(64).nullable().optional(),
  to: recipientListSchema(),
  cc: optionalRecipientsSchema(),
  bcc: optionalRecipientsSchema(),
  subject: subjectSchema(),
  bodyText: z.string().max(200_000).optional().default(''),
  bodyHtml: z.string().max(500_000).optional(),
  attachments: z.array(attachmentInputSchema).max(10).optional(),
  saveAsDraft: z.boolean().optional(),
  scheduledFor: z.string().datetime({ offset: true }).optional(),
}).strict().refine(
  (value) => value.bodyText.trim().length > 0 || (value.bodyHtml?.trim().length ?? 0) > 0 || value.saveAsDraft === true,
  { message: 'A message body is required.', path: ['bodyText'] },
).refine(
  (value) => {
    if (!value.scheduledFor || value.saveAsDraft) return true;
    const when = new Date(value.scheduledFor).getTime();
    return when > Date.now() + 30_000 && when <= Date.now() + 30 * 24 * 60 * 60 * 1000;
  },
  { message: 'Schedule send between 30 seconds and 30 days from now.', path: ['scheduledFor'] },
);

export const threadUpdateSchema = z.object({
  status: z.nativeEnum(MessageWorkflow).optional(),
  assignedToId: z.string().min(1).max(64).nullable().optional(),
  category: z.nativeEnum(EmailCategory).optional(),
  important: z.boolean().optional(),
}).strict().refine(
  (value) => value.status !== undefined || value.assignedToId !== undefined || value.category !== undefined || value.important !== undefined,
  'Provide a status, assignee, category or importance change.',
);

export const folderMoveSchema = z.object({
  folder: z.enum(['INBOX', 'ARCHIVED', 'SPAM', 'TRASH']),
}).strict();

export const messageFlagSchema = z.object({
  starred: z.boolean().optional(),
  read: z.boolean().optional(),
}).strict().refine((value) => value.starred !== undefined || value.read !== undefined, 'Provide a star or read change.');

export const noteSchema = z.object({
  body: z.string().trim().min(1).max(10_000),
}).strict();

export const templateSchema = z.object({
  key: z.string().trim().regex(/^[a-z0-9][a-z0-9_.-]{1,99}$/, 'Use lowercase letters, numbers, dots, dashes and underscores.'),
  name: z.string().trim().min(2).max(160),
  category: z.enum(['TRANSACTIONAL', 'ACKNOWLEDGEMENT', 'MARKETING']).optional(),
  subject: subjectSchema(),
  bodyText: z.string().min(1).max(200_000),
  bodyHtml: z.string().max(500_000).nullable().optional(),
  description: z.string().trim().max(320).nullable().optional(),
  enabled: z.boolean().optional(),
}).strict();

export const notificationSettingsSchema = z.object({
  enabled: z.boolean(),
  recipients: z.array(emailSchema).max(10),
  events: z.object({
    inbound: z.boolean(),
    assigned: z.boolean(),
    replied: z.boolean(),
    donation: z.boolean(),
  }),
}).strict();

export const signatureSchema = z.object({
  value: z.string().max(4000),
}).strict();

// ---------------------------------------------------------------------------
// Gmail-style search DSL. Supports free text plus operators:
//   from:me@x.org  to:you@x.org  subject:"quarterly report"  has:attachment
//   before:2026-01-01  after:2025-12-01  is:unread  is:starred  is:important
//   label:Urgent  category:donations  status:open
// Values may be quoted. Unknown operators fall through as free text.
// ---------------------------------------------------------------------------

export type SearchFilters = {
  terms: string[];
  from?: string;
  to?: string;
  subject?: string;
  hasAttachment?: boolean;
  before?: Date;
  after?: Date;
  unread?: boolean;
  starred?: boolean;
  important?: boolean;
  label?: string;
  category?: string;
  status?: string;
};

const CATEGORY_ALIASES: Record<string, EmailCategory> = {
  primary: EmailCategory.PRIMARY,
  promotions: EmailCategory.PROMOTIONS,
  promotion: EmailCategory.PROMOTIONS,
  social: EmailCategory.SOCIAL,
  updates: EmailCategory.UPDATES,
  donations: EmailCategory.DONATION,
  donation: EmailCategory.DONATION,
  partnerships: EmailCategory.PARTNERSHIP,
  partnership: EmailCategory.PARTNERSHIP,
  volunteers: EmailCategory.VOLUNTEER,
  volunteer: EmailCategory.VOLUNTEER,
  'volunteer enquiries': EmailCategory.VOLUNTEER,
};

export function normalizeCategoryKey(value: string): EmailCategory | null {
  return CATEGORY_ALIASES[value.trim().toLowerCase()] ?? null;
}

export function parseSearchQuery(query: string): SearchFilters {
  const filters: SearchFilters = { terms: [] };
  const tokenPattern = /(\w+):("(?:[^"\\]|\\.)*"|'[^\']*'|\S+)|"([^"]*)"|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenPattern.exec(query)) !== null) {
    const operator = match[1]?.toLowerCase();
    const rawValue = (match[2] ?? match[3] ?? match[4] ?? '').replace(/^["']|["']$/g, '').trim();
    if (!rawValue) continue;
    switch (operator) {
      case 'from': filters.from = rawValue.toLowerCase(); break;
      case 'to': filters.to = rawValue.toLowerCase(); break;
      case 'subject': filters.subject = rawValue; break;
      case 'label': filters.label = rawValue; break;
      case 'category': {
        const category = normalizeCategoryKey(rawValue);
        if (category) filters.category = category;
        else filters.terms.push(`category:${rawValue}`);
        break;
      }
      case 'status': filters.status = rawValue.toLowerCase(); break;
      case 'has':
        if (rawValue.toLowerCase() === 'attachment') filters.hasAttachment = true;
        else filters.terms.push(`has:${rawValue}`);
        break;
      case 'is':
        if (rawValue.toLowerCase() === 'unread') filters.unread = true;
        else if (rawValue.toLowerCase() === 'starred') filters.starred = true;
        else if (rawValue.toLowerCase() === 'important') filters.important = true;
        else filters.terms.push(`is:${rawValue}`);
        break;
      case 'before': {
        const date = parseFilterDate(rawValue);
        if (date) filters.before = date;
        else filters.terms.push(`before:${rawValue}`);
        break;
      }
      case 'after': {
        const date = parseFilterDate(rawValue);
        if (date) filters.after = date;
        else filters.terms.push(`after:${rawValue}`);
        break;
      }
      default:
        if (match[1]) filters.terms.push(`${match[1]}:${rawValue}`);
        else filters.terms.push(rawValue);
    }
  }
  return filters;
}

function parseFilterDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function searchFiltersActive(filters: SearchFilters) {
  return Boolean(
    filters.terms.length
    || filters.from || filters.to || filters.subject
    || filters.hasAttachment || filters.before || filters.after
    || filters.unread || filters.starred || filters.important
    || filters.label || filters.category || filters.status,
  );
}

// ---------------------------------------------------------------------------
// Category & label classification assistance. Administrators own the rules
// (stored server-side); nothing here hardcodes who lands where. First enabled
// matching rule wins; unmatched mail falls back to a conservative heuristic
// based on the message source and sender pattern — never a random bucket.
// ---------------------------------------------------------------------------

export type RuleField = 'FROM' | 'SUBJECT' | 'BODY' | 'SOURCE';

export type CategoryRule = { category: EmailCategory; field: RuleField; contains: string; enabled: boolean };
export type LabelRule = { labelId: string; field: RuleField; contains: string; enabled: boolean };

export type ClassificationInput = { from: string; subject: string; body: string; source: string };

const NOTIFICATION_SENDER = /(?:^|[.@_-])(?:no-?reply|donotreply|notifications?|mailer|postmaster)(?:[.@_-]|$)/i;

export function ruleMatches(rule: { field: RuleField; contains: string }, input: ClassificationInput): boolean {
  const needle = rule.contains.trim().toLowerCase();
  if (!needle) return false;
  switch (rule.field) {
    case 'FROM':
      return input.from.toLowerCase().includes(needle);
    case 'SUBJECT':
      return input.subject.toLowerCase().includes(needle);
    case 'BODY':
      return input.body.toLowerCase().includes(needle);
    case 'SOURCE':
      return input.source.toLowerCase() === needle || input.source.toLowerCase().includes(needle);
    default:
      return false;
  }
}

export function classifyThreadCategory(rules: CategoryRule[], input: ClassificationInput): EmailCategory {
  for (const rule of rules) {
    if (rule.enabled !== false && ruleMatches(rule, input)) return rule.category;
  }
  // Source-based EVFC categories: donation/partnership/volunteer conversations
  // land in their dedicated tabs without needing a manually written rule.
  if (input.source === MessageSource.DONATION) return EmailCategory.DONATION;
  if (input.source === MessageSource.PARTNERSHIP) return EmailCategory.PARTNERSHIP;
  if (input.source === MessageSource.VOLUNTEER) return EmailCategory.VOLUNTEER;
  if (input.source === MessageSource.NEWSLETTER) return EmailCategory.PROMOTIONS;
  // Automated senders (receipts, system notices) go to Updates, people to Primary.
  if (NOTIFICATION_SENDER.test(input.from)) return EmailCategory.UPDATES;
  return EmailCategory.PRIMARY;
}

export function matchingLabelRuleIds(rules: LabelRule[], input: ClassificationInput): string[] {
  const matched: string[] = [];
  for (const rule of rules) {
    if (rule.enabled === false) continue;
    if (ruleMatches(rule, input) && !matched.includes(rule.labelId)) matched.push(rule.labelId);
  }
  return matched;
}

// ---------------------------------------------------------------------------
// Bulk organization actions (list toolbar + row toolbar). All of these are
// real database operations — nothing is cosmetic.
// ---------------------------------------------------------------------------

const bulkBase = z.object({
  threadIds: z.array(z.string().min(1).max(64)).min(1).max(100),
}).strict();

export const bulkActionSchema = z.discriminatedUnion('action', [
  bulkBase.extend({ action: z.enum(['archive', 'trash', 'deleteForever', 'markRead', 'markUnread', 'star', 'unstar', 'markImportant', 'unmarkImportant', 'spam', 'unspam', 'unsnooze']) }),
  bulkBase.extend({ action: z.enum(['move']), folder: z.enum(['INBOX', 'ARCHIVED', 'SPAM', 'TRASH']) }),
  bulkBase.extend({ action: z.enum(['snooze']), until: z.string().min(20).max(40) }),
  bulkBase.extend({ action: z.enum(['addLabel', 'removeLabel']), labelId: z.string().min(1).max(64) }),
  bulkBase.extend({ action: z.enum(['setCategory']), category: z.nativeEnum(EmailCategory) }),
]);

export type BulkAction = z.infer<typeof bulkActionSchema>;

export function snoozeUntilFrom(value: string, now = new Date()): Date | null {
  const until = new Date(value);
  if (Number.isNaN(until.getTime())) return null;
  // Snooze must be in the future (any moment ahead of "now") and within the
  // 60-day bounded worker horizon.
  if (until.getTime() <= now.getTime() + 1_000) return null;
  if (until.getTime() > now.getTime() + 60 * 24 * 60 * 60 * 1000) return null;
  return until;
}

// ---------------------------------------------------------------------------
// Labels, category/label rules and retention policy (Super Admin config).
// ---------------------------------------------------------------------------

export const labelSchema = z.object({
  name: z.string().trim().min(1).max(80).refine((value) => !/[\r\n<>]/.test(value), 'Label name cannot contain line breaks or angle brackets.'),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex color like #123C2E.'),
}).strict();

const ruleFieldSchema = z.enum(['FROM', 'SUBJECT', 'BODY', 'SOURCE']);
const ruleContainsSchema = z.string().trim().min(1).max(200);

export const categoryRulesSchema = z.object({
  rules: z.array(z.object({
    category: z.nativeEnum(EmailCategory),
    field: ruleFieldSchema,
    contains: ruleContainsSchema,
    enabled: z.boolean(),
  }).strict()).max(50),
}).strict();

export const labelRulesSchema = z.object({
  rules: z.array(z.object({
    labelId: z.string().min(1).max(64),
    field: ruleFieldSchema,
    contains: ruleContainsSchema,
    enabled: z.boolean(),
  }).strict()).max(50),
}).strict();

export const retentionSchema = z.object({
  trashDays: z.number().int().min(1).max(365),
}).strict();

export const DEFAULT_LABEL_SEEDS: { name: string; color: string }[] = [
  { name: 'Donor Enquiry', color: '#1F6B4F' },
  { name: 'Donation Receipt', color: '#8A6D1F' },
  { name: 'Urgent', color: '#A63A2B' },
  { name: 'Partnership', color: '#2C5578' },
  { name: 'Volunteer', color: '#4A7C2E' },
  { name: 'Finance', color: '#5B4B8A' },
  { name: 'General Enquiry', color: '#123C2E' },
  { name: 'Requires Response', color: '#B0761F' },
  { name: 'Resolved', color: '#3E7A64' },
];

export const LABEL_PALETTE = [
  '#123C2E', '#1F6B4F', '#3E7A64', '#4A7C2E', '#8A6D1F', '#D6B56D',
  '#B0761F', '#A63A2B', '#7A2E4E', '#5B4B8A', '#2C5578', '#3E5C6E',
];
