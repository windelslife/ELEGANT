import { simpleParser, type ParsedMail } from 'mailparser';
import { EmailDirection, EmailFolder, MessageSource, type EmailAccount, type Prisma } from '@prisma/client';
import { getPrisma } from './db.js';
import { buildImapClient, imapErrorText, type MailAccountConfig } from './messaging-transport.js';
import { normalizeSubjectForMatch, sanitizeEmailHtml } from './messaging-rules.js';
import { classifyNewThread, notifyStaff, persistAttachment, snippet } from './messaging-store.js';

// ---------------------------------------------------------------------------
// Incoming mail synchronization. Runs on a background timer and on demand from
// the dashboard. Imports are idempotent: the database enforces a unique
// (account, folder, UID) key and Message-ID is checked before insertion, so a
// message can never be imported twice.
// ---------------------------------------------------------------------------

const activeSyncs = new Set<string>();

export async function syncAccount(account: EmailAccount): Promise<{ imported: number; skipped: number; error?: string }> {
  if (!account.enabled || !account.imapEnabled || !account.imapHost || !account.imapPort) {
    return { imported: 0, skipped: 0 };
  }
  if (activeSyncs.has(account.id)) return { imported: 0, skipped: 0 };
  activeSyncs.add(account.id);
  const database = getPrisma();
  if (!database) {
    activeSyncs.delete(account.id);
    return { imported: 0, skipped: 0, error: 'DATABASE_UNAVAILABLE' };
  }

  let imported = 0;
  let skipped = 0;
  try {
    const client = buildImapClient(account as unknown as MailAccountConfig);
    try {
      await client.connect();
      const mailbox = await client.mailboxOpen(account.imapFolder || 'INBOX');
      if (!mailbox) throw new Error('MAILBOX_UNAVAILABLE');
      const lastUid = Math.max(0, account.imapLastUid);
      let maxUid = lastUid;

      for await (const fetched of client.fetch(
        { uid: `${lastUid + 1}:*` },
        { uid: true, envelope: true, internalDate: true, source: true, flags: true },
      )) {
        if (fetched.uid <= lastUid || !fetched.source) continue;
        maxUid = Math.max(maxUid, Number(fetched.uid));
        const internalDate = fetched.internalDate ? new Date(fetched.internalDate) : undefined;
        const outcome = await importFetchedMessage(account, Number(fetched.uid), fetched.source, internalDate, fetched.envelope);
        if (outcome === 'imported') imported += 1;
        else skipped += 1;
      }

      await database.emailAccount.update({
        where: { id: account.id },
        data: { imapLastUid: maxUid, lastSyncAt: new Date(), lastSyncError: null },
      });
      if (imported > 0) {
        void notifyStaff('inbound', {
          subject: `Incoming email synced — ${imported} new message${imported === 1 ? '' : 's'} (${account.address})`,
          bodyText: `The Messages & Email Center imported ${imported} new incoming message(s) from ${account.address} during background synchronization.`,
        }).catch(() => undefined);
      }
      return { imported, skipped };
    } finally {
      client.logout().catch(() => undefined);
    }
  } catch (error) {
    const errorText = imapErrorText(error);
    await database.emailAccount
      .update({ where: { id: account.id }, data: { lastSyncAt: new Date(), lastSyncError: errorText } })
      .catch(() => undefined);
    return { imported, skipped, error: errorText };
  } finally {
    activeSyncs.delete(account.id);
  }
}

type FetchedEnvelope = {
  from?: { name?: string; address?: string }[] | null;
  to?: { name?: string; address?: string }[] | null;
  cc?: { name?: string; address?: string }[] | null;
  subject?: string | null;
  messageId?: string | null;
} | null;

// Exported for acceptance testing: exercises the full parse → thread-link →
// store → dedupe pipeline that live IMAP fetches run through.
export async function importFetchedMessage(
  account: EmailAccount,
  uid: number,
  source: Buffer,
  internalDate: Date | undefined,
  rawEnvelope: unknown,
): Promise<'imported' | 'skipped'> {
  const database = getPrisma();
  if (!database) return 'skipped';
  const envelope = rawEnvelope as FetchedEnvelope;
  const imapDedupeKey = `${account.id}|${account.imapFolder}|${uid}`;

  // Fast path: this mailbox UID has already been imported.
  const existingByUid = await database.emailMessage.findUnique({ where: { imapDedupeKey }, select: { id: true } });
  if (existingByUid) return 'skipped';

  let parsed: ParsedMail;
  try {
    parsed = await simpleParser(source);
  } catch {
    return 'skipped';
  }
  const messageIdHeader = (parsed.messageId || envelope?.messageId || '').slice(0, 500) || null;
  if (messageIdHeader) {
    const existingById = await database.emailMessage.findFirst({
      where: { accountId: account.id, messageIdHeader },
      select: { id: true },
    });
    if (existingById) {
      // Advance the UID cursor without duplicating the row.
      await database.emailAccount
        .update({ where: { id: account.id }, data: { imapLastUid: Math.max(account.imapLastUid, uid) } })
        .catch(() => undefined);
      return 'skipped';
    }
  }

  const fromAddress = (parsed.from?.value?.[0]?.address || envelope?.from?.[0]?.address || '').trim().toLowerCase();
  if (!fromAddress || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fromAddress)) return 'skipped';
  const fromName = (parsed.from?.value?.[0]?.name || envelope?.from?.[0]?.name || '').slice(0, 160);
  const subject = (parsed.subject || envelope?.subject || '(no subject)').replace(/[\r\n]/g, ' ').slice(0, 500);
  const bodyText = (parsed.text || '').slice(0, 200_000);
  const bodyHtml = parsed.html ? sanitizeEmailHtml(String(parsed.html)) : null;
  const receivedAt = parsed.date || internalDate || new Date();
  const inReplyTo = (typeof parsed.inReplyTo === 'string' ? parsed.inReplyTo : '').slice(0, 500) || null;
  const references = Array.isArray(parsed.references) ? parsed.references.join(' ') : typeof parsed.references === 'string' ? parsed.references : '';
  const referencesHeader = references.slice(0, 2000) || null;

  const threadId = await resolveInboundThread(account, { fromAddress, subject, inReplyTo, referencesHeader, receivedAt });

  try {
    const created = await database.emailMessage.create({
      data: {
        threadId,
        accountId: account.id,
        direction: EmailDirection.INBOUND,
        folder: EmailFolder.INBOX,
        messageIdHeader,
        imapDedupeKey,
        inReplyTo,
        referencesHeader,
        fromName: fromName || null,
        fromEmail: fromAddress.slice(0, 254),
        toJson: recipientsOf(account.address),
        ...(recipientsOfList(parsed.cc) ? { ccJson: recipientsOfList(parsed.cc) } : {}),
        subject,
        bodyText: bodyText || snippet(bodyHtml ? bodyHtml.replace(/<[^>]*>/g, ' ') : ''),
        bodyHtml,
        receivedAt,
        externalAt: receivedAt,
      },
      select: { id: true },
    });

    // Attachments are copied to private storage; dangerous types are dropped.
    for (const attachment of parsed.attachments || []) {
      if (!attachment.filename || !attachment.content || attachment.content.length === 0) continue;
      if (attachment.content.length > 10 * 1024 * 1024) continue;
      if (!/^[a-z0-9. ()_-]+$/i.test(attachment.filename)) continue;
      const lower = attachment.filename.toLowerCase();
      if (/\.(exe|scr|bat|cmd|com|js|vbs|ps1|jar|msi|dll|svg|html?|zip|rar|7z)$/.test(lower)) continue;
      try {
        const storagePath = await persistAttachment(created.id, {
          filename: attachment.filename.slice(0, 200),
          contentType: (attachment.contentType || 'application/octet-stream').slice(0, 150),
          sizeBytes: attachment.content.length,
          buffer: attachment.content,
        });
        await database.emailAttachment.create({
          data: {
            messageId: created.id,
            filename: attachment.filename.slice(0, 200),
            contentType: (attachment.contentType || 'application/octet-stream').slice(0, 150),
            sizeBytes: attachment.content.length,
            storagePath,
            contentId: typeof attachment.cid === 'string' ? attachment.cid.slice(0, 254) : null,
          },
        });
      } catch {
        /* a failed attachment must not block the message itself */
      }
    }

    await database.emailThread.update({ where: { id: threadId }, data: { lastMessageAt: receivedAt } });
    return 'imported';
  } catch (error) {
    // Unique violation from a concurrent import: treat as duplicate.
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') return 'skipped';
    throw error;
  }
}

async function resolveInboundThread(
  account: EmailAccount,
  input: { fromAddress: string; subject: string; inReplyTo: string | null; referencesHeader: string | null; receivedAt: Date },
): Promise<string> {
  const database = getPrisma();
  if (!database) throw new Error('DATABASE_UNAVAILABLE');

  // 1. Follow In-Reply-To / References into an existing conversation.
  const candidateIds = [input.inReplyTo, ...(input.referencesHeader?.split(/\s+/).slice(-5) ?? [])]
    .filter((value): value is string => Boolean(value && value.includes('@')))
    .slice(0, 6);
  if (candidateIds.length > 0) {
    const parent = await database.emailMessage.findFirst({
      where: { messageIdHeader: { in: candidateIds } },
      select: { threadId: true },
      orderBy: { receivedAt: 'desc' },
    });
    if (parent) return parent.threadId;
  }

  // 2. Match an active conversation with the same normalized subject and sender.
  const normalized = normalizeSubjectForMatch(input.subject);
  if (normalized) {
    const cutoff = new Date(input.receivedAt.getTime() - 30 * 24 * 60 * 60 * 1000);
    const recent = await database.emailThread.findFirst({
      where: {
        contactEmail: input.fromAddress,
        lastMessageAt: { gte: cutoff },
        messages: { some: { subject: { equals: input.subject, mode: 'insensitive' } } },
      },
      select: { id: true },
      orderBy: { lastMessageAt: 'desc' },
    });
    if (recent) return recent.id;
  }

  const classification = await classifyNewThread({
    from: input.fromAddress,
    subject: input.subject,
    body: '',
    source: MessageSource.IMAP,
  });
  const thread = await database.emailThread.create({
    data: {
      subject: input.subject.slice(0, 500),
      source: MessageSource.IMAP,
      contactEmail: input.fromAddress.slice(0, 254),
      accountId: account.id,
      lastMessageAt: input.receivedAt,
      category: classification.category,
    },
    select: { id: true },
  });
  if (classification.labelIds.length > 0) {
    await database.emailThreadLabel.createMany({
      data: classification.labelIds.map((labelId) => ({ threadId: thread.id, labelId })),
      skipDuplicates: true,
    });
  }
  return thread.id;
}

function recipientsOf(address: string): Prisma.InputJsonValue {
  return [{ email: address }];
}

function recipientsOfList(value: unknown): Prisma.InputJsonValue | undefined {
  const groups = Array.isArray(value) ? value : value ? [value] : [];
  const entries = groups.flatMap((group) => {
    const addressObject = group as { value?: { name?: string; address?: string }[] } | null | undefined;
    return Array.isArray(addressObject?.value) ? addressObject.value : [];
  });
  const list = entries
    .filter((entry) => entry && typeof entry.address === 'string' && entry.address.includes('@'))
    .map((entry) => ({ name: entry.name || null, email: entry.address!.toLowerCase() }));
  return list.length > 0 ? list : undefined;
}

export async function syncAllAccounts(): Promise<{ accountId: string; address: string; imported: number; skipped: number; error?: string }[]> {
  const database = getPrisma();
  if (!database) return [];
  const accounts = await database.emailAccount.findMany({
    where: { enabled: true, imapEnabled: true, imapHost: { not: null } },
    orderBy: { createdAt: 'asc' },
  });
  const results = [];
  for (const account of accounts) {
    const result = await syncAccount(account);
    results.push({ accountId: account.id, address: account.address, ...result });
  }
  return results;
}

// Best-effort: persist a dashboard read/unread change back to the IMAP server
// so Webmail and the dashboard stay consistent. Failures are ignored — the
// dashboard remains the source of truth for the local record.
export async function markImapSeen(message: { accountId: string | null; imapDedupeKey: string | null; readAt: Date | null }) {
  if (!message.accountId || !message.imapDedupeKey || !message.readAt) return;
  const database = getPrisma();
  if (!database) return;
  const account = await database.emailAccount.findUnique({ where: { id: message.accountId } });
  if (!account?.imapEnabled || !account.imapHost) return;
  const uidPart = message.imapDedupeKey.split('|')[2];
  const uid = Number(uidPart);
  if (!Number.isInteger(uid) || uid <= 0) return;
  try {
    const client = buildImapClient(account as unknown as MailAccountConfig);
    try {
      await client.connect();
      await client.mailboxOpen(account.imapFolder || 'INBOX');
      await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true });
    } finally {
      client.logout().catch(() => undefined);
    }
  } catch {
    /* read-status sync is best-effort */
  }
}
