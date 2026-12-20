import path from 'node:path';
import { mkdir, writeFile, unlink, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { EmailFolder, MessageSource, type AdminRole } from '@prisma/client';
import { getPrisma } from './db.js';
import {
  DEFAULT_LABEL_SEEDS,
  DEFAULT_SIGNATURE,
  DEFAULT_TEMPLATES,
  classifyThreadCategory,
  matchingLabelRuleIds,
  sourceScopeForRole,
  type CategoryRule,
  type LabelRule,
  type NormalizedAttachment,
} from './messaging-rules.js';
import { sendEnvironmentMail } from './messaging-transport.js';

// ---------------------------------------------------------------------------
// Storage helpers: all mail attachments live under ./data/email-attachments
// (git-ignored, outside the public web root) and are only served through the
// authenticated messages API.
// ---------------------------------------------------------------------------

export const EMAIL_ATTACHMENTS_DIR = path.resolve('data', 'email-attachments');

export function attachmentStorageKey(messageId: string, filename: string) {
  const safeName = filename.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'attachment';
  return path.join(messageId, `${randomBytes(8).toString('hex')}-${safeName}`);
}

export async function persistAttachment(messageId: string, attachment: NormalizedAttachment) {
  const storagePath = attachmentStorageKey(messageId, attachment.filename);
  const absolute = path.resolve(EMAIL_ATTACHMENTS_DIR, storagePath);
  if (!absolute.startsWith(EMAIL_ATTACHMENTS_DIR + path.sep)) throw new Error('ATTACHMENT_PATH_INVALID');
  await mkdir(path.dirname(absolute), { recursive: true });
  await writeFile(absolute, attachment.buffer);
  return storagePath;
}

export async function deleteAttachmentFile(storagePath: string) {
  const absolute = path.resolve(EMAIL_ATTACHMENTS_DIR, storagePath);
  if (!absolute.startsWith(EMAIL_ATTACHMENTS_DIR + path.sep)) return;
  await unlink(absolute).catch(() => undefined);
}

export async function resolveAttachmentFile(storagePath: string) {
  const absolute = path.resolve(EMAIL_ATTACHMENTS_DIR, storagePath);
  if (!absolute.startsWith(EMAIL_ATTACHMENTS_DIR + path.sep)) return null;
  try {
    const info = await stat(absolute);
    if (!info.isFile()) return null;
    return { absolute, sizeBytes: info.size };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Website form capture: every public form submission becomes a thread in the
// centralized inbox. externalKey makes the capture idempotent — replaying the
// same form record can never create a duplicate conversation.
// ---------------------------------------------------------------------------

export type CaptureInput = {
  source: MessageSource;
  externalKey: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  bodyText: string;
  contactEmail?: string;
  receivedAt?: Date;
};

export async function captureWebsiteMessage(input: CaptureInput): Promise<{ threadId: string; messageId: string } | null> {
  const database = getPrisma();
  if (!database) return null;
  try {
    const classification = await classifyNewThread({
      from: `${input.fromName} <${input.fromEmail}>`,
      subject: input.subject,
      body: input.bodyText,
      source: input.source,
    });
    const result = await database.$transaction(async (transaction) => {
      const thread = await transaction.emailThread.create({
        data: {
          subject: input.subject.slice(0, 500),
          source: input.source,
          externalKey: input.externalKey,
          contactEmail: (input.contactEmail ?? input.fromEmail).slice(0, 254).toLowerCase(),
          category: classification.category,
        },
      });
      if (classification.labelIds.length > 0) {
        await transaction.emailThreadLabel.createMany({
          data: classification.labelIds.map((labelId) => ({ threadId: thread.id, labelId })),
          skipDuplicates: true,
        });
      }
      const message = await transaction.emailMessage.create({
        data: {
          threadId: thread.id,
          direction: 'INBOUND',
          folder: 'INBOX',
          // Deterministic Message-ID derived from the capture key so dashboard
          // replies can carry valid In-Reply-To / References threading headers.
          messageIdHeader: `<${input.externalKey.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase()}@evfc.local>`,
          fromName: input.fromName.slice(0, 160),
          fromEmail: input.fromEmail.slice(0, 254).toLowerCase(),
          toJson: [{ name: 'EVFC', email: 'inbox@evfc.local' }],
          subject: input.subject.slice(0, 500),
          bodyText: input.bodyText.slice(0, 200_000),
          receivedAt: input.receivedAt ?? new Date(),
          externalAt: input.receivedAt ?? new Date(),
        },
        select: { id: true },
      });
      await transaction.emailThread.update({
        where: { id: thread.id },
        data: { lastMessageAt: input.receivedAt ?? new Date() },
      });
      return { threadId: thread.id, messageId: message.id };
    });
    void notifyStaff('inbound', {
      subject: `New ${labelForSource(input.source).toLowerCase()} message — ${input.subject}`.slice(0, 500),
      bodyText: `A new message arrived in the EVFC Messages inbox.\n\nFrom: ${input.fromName} <${input.fromEmail}>\nSource: ${labelForSource(input.source)}\nSubject: ${input.subject}\n\n${input.bodyText.slice(0, 4000)}`,
    }).catch(() => undefined);
    return result;
  } catch (error) {
    if (isUniqueViolation(error)) return null;
    throw error;
  }
}

export function labelForSource(source: MessageSource | string) {
  const labels: Record<string, string> = {
    CONTACT: 'Contact form',
    PARTNERSHIP: 'Partnership form',
    VOLUNTEER: 'Volunteer form',
    REVIEW: 'Website review',
    DONATION: 'Donation',
    NEWSLETTER: 'Newsletter',
    WEBSITE: 'Website',
    IMAP: 'Incoming email',
    MANUAL: 'Composed',
  };
  return labels[source] ?? 'Website';
}

// ---------------------------------------------------------------------------
// Staff notification settings live in SiteSetting (key: email.notifications).
// ---------------------------------------------------------------------------

export type NotificationSettings = {
  enabled: boolean;
  recipients: string[];
  events: { inbound: boolean; assigned: boolean; replied: boolean; donation: boolean };
};

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  enabled: false,
  recipients: [],
  events: { inbound: true, assigned: true, replied: false, donation: true },
};

export async function loadNotificationSettings(): Promise<NotificationSettings> {
  const database = getPrisma();
  if (!database) return { ...DEFAULT_NOTIFICATION_SETTINGS, recipients: [] };
  try {
    const record = await database.siteSetting.findUnique({ where: { key: 'email.notifications' } });
    if (!record) return { ...DEFAULT_NOTIFICATION_SETTINGS, recipients: [] };
    const raw = typeof record.value === 'string' ? JSON.parse(record.value) : record.value;
    const parsed = raw as Partial<NotificationSettings>;
    return {
      enabled: parsed.enabled === true,
      recipients: Array.isArray(parsed.recipients) ? parsed.recipients.filter((item) => typeof item === 'string').slice(0, 10) : [],
      events: {
        inbound: parsed.events?.inbound ?? true,
        assigned: parsed.events?.assigned ?? true,
        replied: parsed.events?.replied ?? false,
        donation: parsed.events?.donation ?? true,
      },
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_SETTINGS, recipients: [] };
  }
}

export async function saveNotificationSettings(settings: NotificationSettings) {
  const database = getPrisma();
  if (!database) throw new Error('SERVICE_UNAVAILABLE');
  await database.siteSetting.upsert({
    where: { key: 'email.notifications' },
    create: { key: 'email.notifications', value: JSON.stringify(settings), description: 'Messages & Email Center staff notification settings.' },
    update: { value: JSON.stringify(settings) },
  });
}

export async function loadSignature(): Promise<string> {
  const database = getPrisma();
  if (!database) return DEFAULT_SIGNATURE;
  try {
    const record = await database.siteSetting.findUnique({ where: { key: 'email.signature' } });
    if (!record) return DEFAULT_SIGNATURE;
    const value = typeof record.value === 'string' ? record.value : '';
    return value.trim() || DEFAULT_SIGNATURE;
  } catch {
    return DEFAULT_SIGNATURE;
  }
}

export async function saveSignature(value: string) {
  const database = getPrisma();
  if (!database) throw new Error('SERVICE_UNAVAILABLE');
  await database.siteSetting.upsert({
    where: { key: 'email.signature' },
    create: { key: 'email.signature', value, description: 'Default outgoing signature for the Messages & Email Center.' },
    update: { value },
  });
}

export async function notifyStaff(
  event: 'inbound' | 'assigned' | 'replied' | 'donation',
  mail: { subject: string; bodyText: string },
) {
  const settings = await loadNotificationSettings();
  if (!settings.enabled || settings.recipients.length === 0) return false;
  if (!settings.events[event]) return false;
  return sendEnvironmentMail({
    to: settings.recipients,
    subject: mail.subject.slice(0, 500),
    text: mail.bodyText,
  });
}

// ---------------------------------------------------------------------------
// Default templates: created once on first boot, never overwritten afterwards
// so Super Admin edits are preserved.
// ---------------------------------------------------------------------------

export async function ensureDefaultTemplates() {
  const database = getPrisma();
  if (!database) return;
  let removedKeys: string[] = [];
  try {
    const record = await database.siteSetting.findUnique({ where: { key: 'email.templates.removed' } });
    if (record && Array.isArray(record.value)) removedKeys = record.value as string[];
  } catch {
    /* ignore */
  }
  for (const seed of DEFAULT_TEMPLATES) {
    if (removedKeys.includes(seed.key)) continue;
    try {
      await database.emailTemplate.upsert({
        where: { key: seed.key },
        create: {
          key: seed.key,
          name: seed.name,
          category: seed.category,
          subject: seed.subject,
          bodyText: seed.bodyText,
          bodyHtml: seed.bodyHtml,
          description: seed.description,
        },
        update: {},
      });
    } catch {
      /* seeding must never block startup */
    }
  }
}

// ---------------------------------------------------------------------------
// Safe projections: SMTP/IMAP secrets and internal fields never cross the API.
// ---------------------------------------------------------------------------

export type AdminScope = { role: AdminRole; id: string };

export function scopeWhere(scope: AdminScope): Prisma.EmailThreadWhereInput | undefined {
  const sources = sourceScopeForRole(scope.role);
  if (sources === null) return undefined;
  if (sources.length === 0) return { assignedToId: scope.id };
  return { OR: [{ source: { in: sources } }, { assignedToId: scope.id }] };
}

export function isUniqueViolation(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

export function snippet(text: string, length = 240) {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > length ? `${flat.slice(0, length)}…` : flat;
}

// ---------------------------------------------------------------------------
// Inbox organization: labels, classification rules, retention, snooze.
// Rules live in SiteSetting so Super Admin edits survive restarts without
// extra tables; labels themselves are first-class rows.
// ---------------------------------------------------------------------------

function parseJsonSetting<T>(value: Prisma.JsonValue | string | null | undefined, fallback: T): T {
  try {
    const raw = typeof value === 'string' ? JSON.parse(value) : value;
    return (raw ?? fallback) as T;
  } catch {
    return fallback;
  }
}

export async function loadCategoryRules(): Promise<CategoryRule[]> {
  const database = getPrisma();
  if (!database) return [];
  try {
    const record = await database.siteSetting.findUnique({ where: { key: 'email.categoryRules' } });
    const parsed = parseJsonSetting<{ rules?: CategoryRule[] }>(record?.value ?? null, {});
    return Array.isArray(parsed.rules) ? parsed.rules.slice(0, 50) : [];
  } catch {
    return [];
  }
}

export async function saveCategoryRules(rules: CategoryRule[]) {
  const database = getPrisma();
  if (!database) throw new Error('SERVICE_UNAVAILABLE');
  await database.siteSetting.upsert({
    where: { key: 'email.categoryRules' },
    create: { key: 'email.categoryRules', value: JSON.stringify({ rules }), description: 'Administrator category classification rules for the Messages inbox.' },
    update: { value: JSON.stringify({ rules }) },
  });
}

export async function loadLabelRules(): Promise<LabelRule[]> {
  const database = getPrisma();
  if (!database) return [];
  try {
    const record = await database.siteSetting.findUnique({ where: { key: 'email.labelRules' } });
    const parsed = parseJsonSetting<{ rules?: LabelRule[] }>(record?.value ?? null, {});
    if (!Array.isArray(parsed.rules)) return [];
    // Drop rules that reference labels deleted after the rule was written.
    const rules = parsed.rules.slice(0, 50);
    const labelIds = await database.emailLabel.findMany({ select: { id: true } });
    const existing = new Set(labelIds.map((label) => label.id));
    return rules.filter((rule) => existing.has(rule.labelId));
  } catch {
    return [];
  }
}

export async function saveLabelRules(rules: LabelRule[]) {
  const database = getPrisma();
  if (!database) throw new Error('SERVICE_UNAVAILABLE');
  await database.siteSetting.upsert({
    where: { key: 'email.labelRules' },
    create: { key: 'email.labelRules', value: JSON.stringify({ rules }), description: 'Automatic label rules for the Messages inbox.' },
    update: { value: JSON.stringify({ rules }) },
  });
}

export type RetentionPolicy = { trashDays: number };
export const DEFAULT_RETENTION: RetentionPolicy = { trashDays: 30 };

export async function loadRetention(): Promise<RetentionPolicy> {
  const database = getPrisma();
  if (!database) return { ...DEFAULT_RETENTION };
  try {
    const record = await database.siteSetting.findUnique({ where: { key: 'email.retention' } });
    const parsed = parseJsonSetting<{ trashDays?: number }>(record?.value ?? null, {});
    const days = typeof parsed.trashDays === 'number' && parsed.trashDays >= 1 && parsed.trashDays <= 365 ? parsed.trashDays : DEFAULT_RETENTION.trashDays;
    return { trashDays: days };
  } catch {
    return { ...DEFAULT_RETENTION };
  }
}

export async function saveRetention(policy: RetentionPolicy) {
  const database = getPrisma();
  if (!database) throw new Error('SERVICE_UNAVAILABLE');
  await database.siteSetting.upsert({
    where: { key: 'email.retention' },
    create: { key: 'email.retention', value: JSON.stringify(policy), description: 'Trash retention period for the Messages & Email Center.' },
    update: { value: JSON.stringify(policy) },
  });
}

// Runs the configured classification assistance for a brand-new conversation.
export async function classifyNewThread(input: { from: string; subject: string; body: string; source: string }) {
  const [categoryRules, labelRules] = await Promise.all([loadCategoryRules(), loadLabelRules()]);
  return {
    category: classifyThreadCategory(categoryRules, input),
    labelIds: matchingLabelRuleIds(labelRules, input),
  };
}

// Seeds the example EVFC label set once. Super Admin edits/deletes are
// preserved: removed names are remembered and never resurrected.
export async function ensureDefaultLabels() {
  const database = getPrisma();
  if (!database) return;
  let removed: string[] = [];
  try {
    const record = await database.siteSetting.findUnique({ where: { key: 'email.labels.removed' } });
    if (record) removed = parseJsonSetting<string[]>(record.value, []);
  } catch {
    /* ignore */
  }
  for (const seed of DEFAULT_LABEL_SEEDS) {
    if (removed.includes(seed.name)) continue;
    try {
      await database.emailLabel.upsert({
        where: { name: seed.name },
        create: { name: seed.name, color: seed.color },
        update: {},
      });
    } catch {
      /* seeding must never block startup */
    }
  }
}

// Background job: release snoozed conversations once their wake-up time has
// passed so they reappear in the inbox without anyone opening the dashboard.
export async function releaseSnoozedThreads(now = new Date()): Promise<number> {
  const database = getPrisma();
  if (!database) return 0;
  try {
    const result = await database.emailThread.updateMany({
      where: { snoozedUntil: { not: null, lte: now } },
      data: { snoozedUntil: null },
    });
    return result.count;
  } catch {
    return 0;
  }
}

// Background job: permanently purge trash older than the retention policy
// (attachment files first, then rows). Only messages already in TRASH qualify.
export async function purgeExpiredTrash(now = new Date()): Promise<number> {
  const database = getPrisma();
  if (!database) return 0;
  try {
    const { trashDays } = await loadRetention();
    const cutoff = new Date(now.getTime() - trashDays * 24 * 60 * 60 * 1000);
    const expired = await database.emailMessage.findMany({
      where: { folder: EmailFolder.TRASH, updatedAt: { lt: cutoff } },
      select: { id: true, threadId: true, attachments: { select: { storagePath: true } } },
      take: 200,
    });
    if (expired.length === 0) return 0;
    const threadIds = [...new Set(expired.map((message) => message.threadId))];
    for (const message of expired) {
      for (const attachment of message.attachments) await deleteAttachmentFile(attachment.storagePath);
    }
    await database.emailMessage.deleteMany({ where: { id: { in: expired.map((message) => message.id) } } });
    // Conversations whose messages are all gone disappear with them.
    for (const threadId of threadIds) {
      const remaining = await database.emailMessage.count({ where: { threadId } });
      if (remaining === 0) await database.emailThread.delete({ where: { id: threadId } }).catch(() => undefined);
    }
    return expired.length;
  } catch {
    return 0;
  }
}
