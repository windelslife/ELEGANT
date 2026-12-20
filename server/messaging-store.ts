import path from 'node:path';
import { mkdir, writeFile, unlink, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { MessageSource, type AdminRole } from '@prisma/client';
import { getPrisma } from './db.js';
import {
  DEFAULT_SIGNATURE,
  DEFAULT_TEMPLATES,
  sourceScopeForRole,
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
    const result = await database.$transaction(async (transaction) => {
      const thread = await transaction.emailThread.create({
        data: {
          subject: input.subject.slice(0, 500),
          source: input.source,
          externalKey: input.externalKey,
          contactEmail: (input.contactEmail ?? input.fromEmail).slice(0, 254).toLowerCase(),
        },
      });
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
