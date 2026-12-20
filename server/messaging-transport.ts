import nodemailer, { type Transporter } from 'nodemailer';
import { ImapFlow } from 'imapflow';
import { decryptMailSecret } from './messaging-secrets.js';
import { domainOf } from './messaging-rules.js';

// ---------------------------------------------------------------------------
// Transport construction for the Messages & Email Center. SMTP/IMAP credentials
// only ever leave the database here, decrypted in memory for one connection.
// ---------------------------------------------------------------------------

export type MailAccountConfig = {
  id: string;
  address: string;
  fromName: string | null;
  replyTo: string | null;
  smtpHost: string;
  smtpPort: number;
  smtpEncryption: 'SSL' | 'STARTTLS' | 'NONE';
  smtpUsername: string | null;
  smtpPasswordEnc: string | null;
  smtpTimeoutSec: number;
  imapEnabled: boolean;
  imapHost: string | null;
  imapPort: number | null;
  imapEncryption: 'SSL' | 'STARTTLS' | 'NONE';
  imapUsername: string | null;
  imapPasswordEnc: string | null;
  imapFolder: string;
};

export function buildSmtpTransport(account: MailAccountConfig): Transporter {
  const secure = account.smtpEncryption === 'SSL';
  const transport = nodemailer.createTransport({
    host: account.smtpHost,
    port: account.smtpPort,
    secure,
    auth: account.smtpUsername
      ? { user: account.smtpUsername, pass: decryptMailSecret(account.smtpPasswordEnc) ?? '' }
      : undefined,
    ignoreTLS: account.smtpEncryption === 'NONE',
    requireTLS: account.smtpEncryption === 'STARTTLS',
    connectionTimeout: Math.max(5, account.smtpTimeoutSec) * 1000,
    greetingTimeout: Math.max(5, account.smtpTimeoutSec) * 1000,
    socketTimeout: Math.max(10, account.smtpTimeoutSec) * 1000,
    tls: account.smtpEncryption === 'NONE' ? { rejectUnauthorized: false } : undefined,
  });
  return transport;
}

// Fallback used for staff notifications when no mailbox account is configured:
// the legacy SMTP_URL / EMAIL_FROM environment integration from server/email.ts.
export function buildEnvironmentTransport(): Transporter | null {
  const smtpUrl = process.env.SMTP_URL?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!smtpUrl || !from) return null;
  try {
    const parsed = new URL(smtpUrl);
    if (parsed.protocol !== 'smtps:' || !parsed.hostname) return null;
  } catch {
    return null;
  }
  return nodemailer.createTransport(smtpUrl);
}

export function accountFromAddress(account: MailAccountConfig) {
  const display = account.fromName?.trim() && !/[\r\n<>]/.test(account.fromName)
    ? account.fromName.trim().slice(0, 160)
    : null;
  return display ? `${display} <${account.address}>` : account.address;
}

export async function testSmtpConnection(account: MailAccountConfig): Promise<{ ok: true } | { ok: false; error: string }> {
  const transport = buildSmtpTransport(account);
  try {
    await transport.verify();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: smtpErrorText(error) };
  } finally {
    transport.close();
  }
}

export async function testImapConnection(account: MailAccountConfig): Promise<{ ok: true; folder?: string; uidValidity?: string } | { ok: false; error: string }> {
  if (!account.imapEnabled || !account.imapHost || !account.imapPort) {
    return { ok: false, error: 'IMAP is not configured for this account.' };
  }
  const client = buildImapClient(account);
  try {
    await client.connect();
    const mailbox = await client.mailboxOpen(account.imapFolder || 'INBOX');
    return { ok: true, folder: mailbox.path || account.imapFolder, uidValidity: mailbox.uidValidity?.toString() };
  } catch (error) {
    return { ok: false, error: imapErrorText(error) };
  } finally {
    client.logout().catch(() => undefined);
  }
}

export function buildImapClient(account: MailAccountConfig) {
  const password = decryptMailSecret(account.imapPasswordEnc) ?? '';
  return new ImapFlow({
    host: account.imapHost ?? '',
    port: account.imapPort ?? 993,
    secure: account.imapEncryption === 'SSL',
    auth: { user: account.imapUsername ?? account.address, pass: password },
    logger: undefined,
    connectionTimeout: 30_000,
    greetingTimeout: 30_000,
    socketTimeout: 60_000,
    tls: account.imapEncryption === 'NONE' ? { rejectUnauthorized: false } : undefined,
    disableAutoIdle: true,
  });
}

export type OutboundMailPayload = {
  from: string;
  replyTo?: string | null;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
  html?: string | null;
  messageId?: string;
  inReplyTo?: string | null;
  references?: string | null;
  attachments?: { filename: string; contentType: string; content: Buffer }[];
};

export async function sendMailWithAccount(account: MailAccountConfig | null, payload: OutboundMailPayload) {
  const transport = account ? buildSmtpTransport(account) : buildEnvironmentTransport();
  if (!transport) throw new Error('EMAIL_DELIVERY_NOT_CONFIGURED');
  try {
    const info = await transport.sendMail({
      from: payload.from,
      replyTo: payload.replyTo || undefined,
      to: payload.to.join(', '),
      cc: payload.cc?.length ? payload.cc.join(', ') : undefined,
      bcc: payload.bcc?.length ? payload.bcc.join(', ') : undefined,
      subject: payload.subject,
      text: payload.text,
      html: payload.html || undefined,
      messageId: payload.messageId,
      inReplyTo: payload.inReplyTo || undefined,
      references: payload.references || undefined,
      attachments: payload.attachments?.map((attachment) => ({
        filename: attachment.filename,
        contentType: attachment.contentType,
        content: attachment.content,
      })),
    });
    return { accepted: (info.accepted ?? []).map(String), rejected: (info.rejected ?? []).map(String) };
  } finally {
    transport.close();
  }
}

export async function sendEnvironmentMail(payload: {
  to: string[];
  subject: string;
  text: string;
  html?: string;
}): Promise<boolean> {
  const transport = buildEnvironmentTransport();
  if (!transport) return false;
  try {
    await transport.sendMail({
      from: process.env.EMAIL_FROM!.trim(),
      to: payload.to.join(', '),
      subject: payload.subject.slice(0, 500),
      text: payload.text,
      html: payload.html,
    });
    return true;
  } catch {
    return false;
  } finally {
    transport.close();
  }
}

export function smtpErrorText(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/\s+/g, ' ').slice(0, 1000);
}

export function imapErrorText(error: unknown) {
  const anyError = error as { text?: string; response?: string; responseText?: string };
  const message = error instanceof Error ? error.message : String(error);
  const detail = anyError?.responseText || anyError?.response || anyError?.text || '';
  return `${message}${detail ? ` — ${detail}` : ''}`.replace(/\s+/g, ' ').slice(0, 1000);
}

export function defaultEnvelopeDomain(address: string) {
  return domainOf(address);
}
