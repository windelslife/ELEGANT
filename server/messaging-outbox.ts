import { EmailDirection, EmailFolder, EmailSendState, type Prisma } from '@prisma/client';
import { getPrisma } from './db.js';
import {
  accountFromAddress,
  sendMailWithAccount,
  smtpErrorText,
  type MailAccountConfig,
} from './messaging-transport.js';
import { domainOf, escapeHtml, generateMessageIdHeader, htmlToText } from './messaging-rules.js';
import { notifyStaff, resolveAttachmentFile } from './messaging-store.js';
import { readFile } from 'node:fs/promises';

// ---------------------------------------------------------------------------
// Outgoing delivery worker. Messages are queued in the database (sendState =
// QUEUED) and claimed atomically so a restart or double-tick can never send the
// same email twice. Failures retry with exponential backoff and stay visible in
// the dashboard after the final attempt.
// ---------------------------------------------------------------------------

const MAX_ATTEMPTS = 4;
const BACKOFF_MS = [60_000, 5 * 60_000, 30 * 60_000]; // after attempt 1, 2, 3
const CLAIM_WINDOW_MS = 5 * 60_000; // reclaim messages stuck in SENDING after a crash

let pumping = false;

export async function pumpOutboundOnce(): Promise<{ sent: number; failed: number; terminal: number }> {
  if (pumping) return { sent: 0, failed: 0, terminal: 0 };
  const database = getPrisma();
  if (!database) return { sent: 0, failed: 0, terminal: 0 };
  pumping = true;
  const summary = { sent: 0, failed: 0, terminal: 0 };
  try {
    const now = new Date();
    const stuckCutoff = new Date(now.getTime() - CLAIM_WINDOW_MS);
    // Reclaim rows a crashed process left in SENDING.
    await database.emailMessage.updateMany({
      where: { direction: EmailDirection.OUTBOUND, sendState: EmailSendState.SENDING, updatedAt: { lt: stuckCutoff } },
      data: { sendState: EmailSendState.QUEUED },
    });

    const due = await database.emailMessage.findMany({
      where: {
        direction: { in: [EmailDirection.OUTBOUND, EmailDirection.DRAFT] },
        sendState: { in: [EmailSendState.QUEUED, EmailSendState.FAILED] },
        attempts: { lt: MAX_ATTEMPTS },
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: now } }],
      },
      orderBy: { receivedAt: 'asc' },
      take: 10,
      include: { attachments: true, thread: { select: { id: true, status: true } } },
    });

    for (const message of due) {
      // Atomic claim: only one worker run can move QUEUED/FAILED → SENDING.
      const claimed = await database.emailMessage.updateMany({
        where: { id: message.id, sendState: { in: [EmailSendState.QUEUED, EmailSendState.FAILED] } },
        data: { sendState: EmailSendState.SENDING },
      });
      if (claimed.count === 0) continue;

      const started = Date.now();
      try {
        const account = message.accountId
          ? await database.emailAccount.findUnique({ where: { id: message.accountId } })
          : null;
        const attachments = await Promise.all(
          message.attachments.map(async (attachment) => {
            const file = await resolveAttachmentFile(attachment.storagePath);
            if (!file) throw new Error(`ATTACHMENT_MISSING:${attachment.filename}`);
            return {
              filename: attachment.filename,
              contentType: attachment.contentType,
              content: await readFile(file.absolute),
            };
          }),
        );
        const to = toStringArray(message.toJson);
        const cc = toStringArray(message.ccJson);
        const bcc = toStringArray(message.bccJson);
        if (to.length === 0 && cc.length === 0 && bcc.length === 0) throw new Error('NO_RECIPIENTS');

        const from = account
          ? accountFromAddress(account as unknown as MailAccountConfig)
          : process.env.EMAIL_FROM?.trim() || message.fromEmail;
        const html = message.bodyHtml || autoHtmlFromText(message.bodyText);
        await sendMailWithAccount(account as unknown as MailAccountConfig, {
          from,
          replyTo: account?.replyTo ?? null,
          to,
          cc,
          bcc,
          subject: message.subject,
          text: message.bodyText || htmlToText(html),
          html,
          messageId: message.messageIdHeader ?? undefined,
          inReplyTo: message.inReplyTo,
          references: message.referencesHeader,
          attachments,
        });

        const attempt = message.attempts + 1;
        const sentAt = new Date();
        await database.$transaction([
          database.emailMessage.update({
            where: { id: message.id },
            data: {
              sendState: EmailSendState.SENT,
              attempts: attempt,
              sentAt,
              nextAttemptAt: null,
              lastSendError: null,
              folder: EmailFolder.SENT,
              readAt: sentAt,
            },
          }),
          database.emailDeliveryLog.create({
            data: { messageId: message.id, attempt, state: 'SENT', durationMs: Date.now() - started },
          }),
          database.emailThread.update({
            where: { id: message.threadId },
            data: {
              lastMessageAt: sentAt,
              ...(message.thread.status !== 'RESOLVED' ? { status: 'REPLIED' as const } : {}),
            },
          }),
        ]);
        summary.sent += 1;
        if (message.thread.status === 'OPEN' || message.thread.status === 'PENDING_RESPONSE') {
          void notifyStaff('replied', {
            subject: `Dashboard reply sent — ${message.subject}`.slice(0, 500),
            bodyText: `A reply was sent from the EVFC Messages & Email Center.\n\nTo: ${to.join(', ')}\nSubject: ${message.subject}`,
          }).catch(() => undefined);
        }
      } catch (error) {
        const attempt = message.attempts + 1;
        const errorText = smtpErrorText(error);
        const terminal = attempt >= MAX_ATTEMPTS;
        const nextAttemptAt = terminal ? null : new Date(Date.now() + (BACKOFF_MS[attempt - 1] ?? BACKOFF_MS[BACKOFF_MS.length - 1]!));
        await database.$transaction([
          database.emailMessage.update({
            where: { id: message.id },
            data: {
              sendState: EmailSendState.FAILED,
              attempts: attempt,
              nextAttemptAt,
              lastSendError: errorText,
            },
          }),
          database.emailDeliveryLog.create({
            data: { messageId: message.id, attempt, state: terminal ? 'FAILED' : 'RETRY_SCHEDULED', error: errorText, durationMs: Date.now() - started },
          }),
        ]);
        if (terminal) summary.terminal += 1;
        else summary.failed += 1;
      }
    }
  } finally {
    pumping = false;
  }
  return summary;
}

export function enqueueOutboundDelivery() {
  // Kick the worker immediately; the interval timer is the safety net.
  setTimeout(() => { void pumpOutboundOnce().catch(() => undefined); }, 50).unref?.();
}

function toStringArray(value: Prisma.JsonValue | null | undefined): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === 'string') return item;
      if (typeof item === 'object' && item !== null && typeof (item as { email?: unknown }).email === 'string') {
        return (item as { email: string }).email;
      }
      return null;
    })
    .filter((item): item is string => Boolean(item && item.includes('@')))
    .slice(0, 50);
}

export function autoHtmlFromText(text: string) {
  const escaped = escapeHtml(text).slice(0, 200_000);
  const paragraphs = escaped.split(/\n{2,}/).map((part) => `<p>${part.replaceAll('\n', '<br />')}</p>`).join('');
  return `<div style="font-family:Georgia,serif;color:#22302a">${paragraphs || '<p></p>'}</div>`;
}

export function newOutboundMessageIdHeader(address: string) {
  return generateMessageIdHeader(domainOf(address));
}
