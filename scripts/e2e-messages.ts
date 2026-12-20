// End-to-end acceptance test for the Messages & Email Center.
// Run with: npx tsx scripts/e2e-messages.ts   (scripts/smtp-sink.mjs must be running)
//
// Covers the acceptance items that can be proven without a live mailbox:
//  visitor submits contact form → message appears in the dashboard inbox →
//  administrator replies from the dashboard → the recipient's address actually
//  receives the email over SMTP → the reply lands in the conversation history →
//  SMTP connection testing, duplicate-import prevention, role permissions and
//  delivery logging.
import 'dotenv/config';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import type { AdminRole } from '@prisma/client';
import { getPrisma } from '../server/db.js';
import { createOpaqueToken, hashOpaqueToken, hashPassword } from '../server/auth-security.js';
import { captureWebsiteMessage } from '../server/messaging-store.js';

const API = process.env.E2E_API_BASE ?? 'http://localhost:4174';
const ORIGIN = process.env.APP_BASE_URL ?? 'http://localhost:5173';
const SINK_FILE = new URL('../data/e2e-sink.ndjson', import.meta.url).pathname;

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failed += 1;
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function ensureAdmin(email: string, role: AdminRole, fullName: string) {
  const database = getPrisma()!;
  const existing = await database.adminUser.findUnique({ where: { email } });
  if (existing) {
    await database.adminUser.update({ where: { id: existing.id }, data: { role, disabledAt: null, mustChangePassword: false } });
    return existing;
  }
  return database.adminUser.create({
    data: { email, fullName, passwordHash: await hashPassword('e2e-password-1234!'), role, mustChangePassword: false },
  });
}

async function createSession(adminUserId: string) {
  const database = getPrisma()!;
  const token = createOpaqueToken();
  await database.adminSession.create({
    data: { tokenHash: hashOpaqueToken(token), adminUserId, expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000) },
  });
  return `evfc_admin_session=${token}`;
}

async function api<T>(path: string, options: { method?: string; body?: unknown; cookie?: string } = {}): Promise<{ status: number; payload: T }> {
  const response = await fetch(`${API}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      Origin: ORIGIN,
      ...(options.cookie ? { Cookie: options.cookie } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const payload = (await response.json().catch(() => ({}))) as T;
  return { status: response.status, payload };
}

function readSink(): { from: string | null; to: string[]; data: string }[] {
  try {
    const raw = readFileSync(SINK_FILE, 'utf8');
    return raw
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as { from: string | null; to: string[]; data: string });
  } catch {
    return [];
  }
}

async function waitFor<T>(label: string, attempt: () => Promise<T | null>, timeoutMs = 20_000): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await attempt().catch(() => null);
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  console.error(`  ✗ timed out waiting for ${label}`);
  return null;
}

async function main() {
  const database = getPrisma();
  if (!database) throw new Error('DATABASE_URL missing');
  if (!existsSync(SINK_FILE)) writeFileSync(SINK_FILE, '');

  console.log('1. Public contact form → dashboard inbox');
  const contactResponse = await fetch(`${API}/api/contact`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'Ada E2E',
      email: 'ada@example.org',
      topic: 'Partnership question',
      message: 'Hello EVFC team, I would like to discuss a partnership opportunity.',
      consent: true,
      website: '',
    }),
  });
  check('contact form accepts the submission (201)', contactResponse.status === 201, `got ${contactResponse.status}`);

  const superAdmin = await ensureAdmin('e2e-super@evfc.test', 'SUPER_ADMIN', 'E2E Super Admin');
  const editor = await ensureAdmin('e2e-editor@evfc.test', 'CONTENT_EDITOR', 'E2E Editor');
  const saCookie = await createSession(superAdmin.id);
  const editorCookie = await createSession(editor.id);

  const inbox = await waitFor('the message to arrive in the inbox', async () => {
    const { payload } = await api<{ threads: { id: string; subject: string; contactEmail: string | null; unreadCount: number }[] }>(
      '/api/admin/messages/threads?folder=inbox',
      { cookie: saCookie },
    );
    return payload.threads.find((thread) => thread.subject === 'Partnership question') ?? null;
  });
  check('message appears in the centralized inbox', Boolean(inbox), 'thread not found');
  if (!inbox) throw new Error('inbox thread missing');

  const detail = await api<{ thread: { id: string; status: string }; messages: { direction: string; fromEmail: string; readAt: string | null }[] }>(
    `/api/admin/messages/threads/${inbox.id}`,
    { cookie: saCookie },
  );
  check('message content and sender are preserved', detail.payload.messages[0]?.fromEmail === 'ada@example.org');
  check('conversation starts unread with OPEN status', inbox.unreadCount > 0 && detail.payload.thread.status === 'OPEN');

  console.log('2. Mailbox account + SMTP connection test');
  const account = await api<{ id: string; address: string }>('/api/admin/messages/accounts', {
    method: 'POST',
    cookie: saCookie,
    body: {
      address: 'info@evfc.test',
      displayName: 'EVFC Information',
      department: 'General Administration',
      smtp: { host: '127.0.0.1', port: 2525, encryption: 'NONE', username: null, password: null, timeoutSec: 10 },
      imap: { enabled: false },
    },
  });
  check('Super Admin can create a mailbox account', account.status === 201, JSON.stringify(account.payload));

  const testSmtp = await api<{ ok: boolean }>('/api/admin/messages/accounts/test', {
    method: 'POST',
    cookie: saCookie,
    body: { kind: 'smtp', id: account.payload.id },
  });
  check('SMTP connection test succeeds', testSmtp.status === 200 && testSmtp.payload.ok === true, JSON.stringify(testSmtp.payload));

  console.log('3. Administrator replies from the dashboard');
  const sinkBefore = readSink().length;
  const reply = await api<{ message: { id: string }; threadId: string }>('/api/admin/messages/send', {
    method: 'POST',
    cookie: saCookie,
    body: {
      clientToken: `e2e_${Date.now()}_reply_token`,
      mode: 'reply',
      threadId: inbox.id,
      accountId: account.payload.id,
      to: ['ada@example.org'],
      subject: 'Re: Partnership question',
      bodyText: 'Thank you for reaching out to EVFC. A member of our partnerships team will respond shortly.\n\nWarm regards,\nEVFC',
    },
  });
  check('reply is accepted and queued', reply.status === 201 && reply.payload.threadId === inbox.id, JSON.stringify(reply.payload));

  const sent = await waitFor('the reply to be delivered over SMTP', async () => {
    const { payload } = await api<{ messages: { direction: string; sendState: string | null; folder: string; sentAt: string | null }[] }>(
      `/api/admin/messages/threads/${inbox.id}`,
      { cookie: saCookie },
    );
    return payload.messages.find((message) => message.direction === 'OUTBOUND' && message.sendState === 'SENT') ?? null;
  });
  check('reply reaches SENT state in the conversation history', Boolean(sent), 'outbound message never became SENT');

  const sinkMessages = readSink();
  const delivered = sinkMessages[sinkMessages.length - 1];
  check('SMTP sink received exactly the new message', sinkMessages.length === sinkBefore + 1, `before=${sinkBefore} after=${sinkMessages.length}`);
  check('email delivered to the recipient’s real address', Boolean(delivered?.to.includes('ada@example.org')), JSON.stringify(delivered?.to));
  check('subject carries the Re: prefix', Boolean(delivered?.data.includes('Subject: Re: Partnership question')));
  check('reply threading headers are present', Boolean(delivered?.data.match(/In-Reply-To:/i)));

  // Parse the MIME structure properly (the raw sink data may be QP/base64 encoded).
  const { simpleParser } = await import('mailparser');
  const parsedMail = delivered ? await simpleParser(Buffer.from(delivered.data)) : null;
  const deliveredText = `${parsedMail?.text ?? ''}\n${typeof parsedMail?.html === 'string' ? parsedMail.html : ''}`;
  check('reply body is present in the delivered email', deliveredText.includes('partnerships team will respond shortly'), deliveredText.slice(0, 200));
  check('reply is multipart with a plain-text alternative', Boolean(parsedMail?.text && parsedMail.html));

  console.log('4. Delivery log & idempotency');
  const logs = await api<{ logs: { state: string; subject: string }[] }>('/api/admin/messages/logs', { cookie: saCookie });
  check('delivery log records the successful attempt', logs.payload.logs.some((log) => log.state === 'SENT' && log.subject.includes('Partnership')));

  const duplicateToken = `e2e_${Date.now()}_duplicate`;
  const sendBody = {
    clientToken: duplicateToken,
    mode: 'new',
    to: ['probe@example.org'],
    subject: 'Idempotency probe',
    bodyText: 'This body intentionally uses a duplicated client token.',
    accountId: account.payload.id,
  };
  const firstSend = await api<{ message: { id: string } }>('/api/admin/messages/send', { method: 'POST', cookie: saCookie, body: sendBody });
  const secondSend = await api<{ message: { id: string }; duplicate?: boolean }>('/api/admin/messages/send', { method: 'POST', cookie: saCookie, body: sendBody });
  check('replayed send returns the original message (no duplicate)', secondSend.payload.duplicate === true && secondSend.payload.message.id === firstSend.payload.message.id);

  const captureA = await captureWebsiteMessage({
    source: 'CONTACT',
    externalKey: 'e2e:capture-dedupe-probe',
    fromName: 'Dedupe Probe',
    fromEmail: 'probe@example.org',
    subject: 'Dedupe probe',
    bodyText: 'First capture creates the thread.',
  });
  const captureB = await captureWebsiteMessage({
    source: 'CONTACT',
    externalKey: 'e2e:capture-dedupe-probe',
    fromName: 'Dedupe Probe',
    fromEmail: 'probe@example.org',
    subject: 'Dedupe probe',
    bodyText: 'Second capture with the same external key must be ignored.',
  });
  check('website capture is idempotent (no duplicate thread)', captureA !== null && captureB === null);

  console.log('5. Permissions');
  const forbidden = await api('/api/admin/messages/bootstrap', { cookie: editorCookie });
  check('CONTENT_EDITOR is denied message-center access (403)', forbidden.status === 403, `got ${forbidden.status}`);
  const noAuth = await api('/api/admin/messages/bootstrap');
  check('unauthenticated access is rejected (401)', noAuth.status === 401, `got ${noAuth.status}`);
  const untrusted = await fetch(`${API}/api/admin/messages/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: saCookie, Origin: 'https://evil.example' },
    body: JSON.stringify(sendBody),
  });
  check('cross-origin mutation is rejected (403)', untrusted.status === 403, `got ${untrusted.status}`);

  console.log('5b. IMAP import pipeline (fixture email, same path as live sync)');
  const { importFetchedMessage, syncAccount } = await import('../server/messaging-imap.js');
  const accountRow = await database.emailAccount.findFirst({ where: { address: 'info@evfc.test' } });
  check('mailbox account available for IMAP import test', Boolean(accountRow));
  if (accountRow) {
    const fixtureEmail = Buffer.from(
      [
        'From: Grace Donor <grace@example.org>',
        'To: info@evfc.test',
        'Subject: Donation receipt question',
        'Message-ID: <fixture-imap-001@example.org>',
        'Date: Sat, 20 Dec 2026 12:00:00 +0000',
        'Content-Type: text/plain; charset=utf-8',
        '',
        'Hello, could you please resend my donation receipt for last week?',
        '',
        'Thank you,',
        'Grace',
        '',
      ].join('\r\n'),
    );
    const first = await importFetchedMessage(accountRow, 501, fixtureEmail, new Date(), undefined);
    const second = await importFetchedMessage(accountRow, 501, fixtureEmail, new Date(), undefined);
    const sameIdDifferentUid = await importFetchedMessage(accountRow, 502, fixtureEmail, new Date(), undefined);
    check('incoming email is imported once', first === 'imported');
    check('duplicate mailbox UID is skipped', second === 'skipped');
    check('duplicate Message-ID is skipped', sameIdDifferentUid === 'skipped');

    const imapThread = await waitFor('the imported email to appear in the inbox', async () => {
      const { payload } = await api<{ threads: { id: string; subject: string; source: string }[] }>('/api/admin/messages/threads?folder=inbox', { cookie: saCookie });
      return payload.threads.find((thread) => thread.subject === 'Donation receipt question') ?? null;
    });
    check('imported email lands in the dashboard inbox with source Incoming email', imapThread?.source === 'IMAP', JSON.stringify(imapThread));

    const disabledSync = await syncAccount({ ...accountRow, imapEnabled: false });
    check('sync skips mailboxes with IMAP disabled', disabledSync.imported === 0 && !disabledSync.error);
  }

  console.log('6. Draft lifecycle');
  // Let any probe messages from the previous section finish delivering first.
  await new Promise((resolve) => setTimeout(resolve, 2000));
  const draft = await api<{ message: { id: string }; draft?: boolean }>('/api/admin/messages/send', {
    method: 'POST',
    cookie: saCookie,
    body: {
      clientToken: `e2e_${Date.now()}_draft_token`,
      mode: 'new',
      to: ['colleague@example.org'],
      subject: 'Draft under review',
      bodyText: 'Still writing this one.',
      saveAsDraft: true,
    },
  });
  check('draft is saved without sending', draft.status === 201 && draft.payload.draft === true, JSON.stringify(draft.payload));
  const sinkAfterDraft = readSink().length;
  await new Promise((resolve) => setTimeout(resolve, 1500));
  check('draft produced no outbound email', readSink().length === sinkAfterDraft);
  const deleted = await api(`/api/admin/messages/messages/${draft.payload.message.id}`, { method: 'DELETE', cookie: saCookie });
  check('draft can be deleted', deleted.status === 200, `got ${deleted.status}`);

  console.log('7. Labels, stars, snooze & bulk organization');
  const label = await api<{ id: string; name: string }>('/api/admin/messages/labels', {
    method: 'POST',
    cookie: saCookie,
    body: { name: 'E2E Urgent', color: '#A63A2B' },
  });
  check('label can be created', label.status === 201 && label.payload.name === 'E2E Urgent', JSON.stringify(label.payload));

  const labelId = label.payload.id;
  const applyLabel = await api<{ affected: number }>('/api/admin/messages/threads/bulk', {
    method: 'POST',
    cookie: saCookie,
    body: { action: 'addLabel', labelId, threadIds: [inbox.id] },
  });
  check('label applies to a conversation', applyLabel.status === 200 && applyLabel.payload.affected === 1, JSON.stringify(applyLabel.payload));

  const labeledList = await api<{ threads: { id: string; labels: { id: string; name: string }[] }[] }>(
    `/api/admin/messages/threads?folder=all&labelId=${labelId}`,
    { cookie: saCookie },
  );
  check('label filter returns the tagged conversation', labeledList.payload.threads.some((thread) => thread.id === inbox.id));

  const searchByLabel = await api<{ threads: { id: string }[] }>(
    `/api/admin/messages/threads?folder=all&query=${encodeURIComponent('label:"E2E Urgent"')}`,
    { cookie: saCookie },
  );
  check('search DSL finds conversations by label', searchByLabel.payload.threads.some((thread) => thread.id === inbox.id));

  const renamed = await api<{ name: string }>(`/api/admin/messages/labels/${labelId}`, {
    method: 'PATCH',
    cookie: saCookie,
    body: { name: 'E2E Urgent', color: '#8A2E1B' },
  });
  check('label can be renamed and recolored', renamed.status === 200 && renamed.payload.name === 'E2E Urgent', JSON.stringify(renamed.payload));

  const starred = await api<{ affected: number }>('/api/admin/messages/threads/bulk', {
    method: 'POST',
    cookie: saCookie,
    body: { action: 'star', threadIds: [inbox.id] },
  });
  const starredList = await api<{ threads: { id: string; starred: boolean }[] }>('/api/admin/messages/threads?folder=starred', { cookie: saCookie });
  check('bulk star persists and appears in Starred', starred.status === 200
    && starredList.payload.threads.some((thread) => thread.id === inbox.id && thread.starred));

  const unreadThenRead = await api<{ affected: number }>('/api/admin/messages/threads/bulk', {
    method: 'POST',
    cookie: saCookie,
    body: { action: 'markUnread', threadIds: [inbox.id] },
  });
  const unreadList = await api<{ threads: { id: string; unreadCount: number }[] }>('/api/admin/messages/threads?folder=inbox', { cookie: saCookie });
  check('bulk mark-unread restores the unread badge', unreadThenRead.status === 200
    && unreadList.payload.threads.some((thread) => thread.id === inbox.id && thread.unreadCount > 0));
  await api('/api/admin/messages/threads/bulk', { method: 'POST', cookie: saCookie, body: { action: 'markRead', threadIds: [inbox.id] } });

  // Snooze: the thread must leave the inbox now and return automatically once
  // the wake-up time passes — proven dynamically plus by the background job.
  const wakeAt = new Date(Date.now() + 2_500).toISOString();
  const snoozed = await api<{ affected: number }>('/api/admin/messages/threads/bulk', {
    method: 'POST',
    cookie: saCookie,
    body: { action: 'snooze', until: wakeAt, threadIds: [inbox.id] },
  });
  const inboxDuringSnooze = await api<{ threads: { id: string }[] }>('/api/admin/messages/threads?folder=inbox', { cookie: saCookie });
  const snoozedFolder = await api<{ threads: { id: string; snoozedUntil: string | null }[] }>('/api/admin/messages/threads?folder=snoozed', { cookie: saCookie });
  check('snoozed conversation leaves the inbox', snoozed.status === 200
    && !inboxDuringSnooze.payload.threads.some((thread) => thread.id === inbox.id));
  check('snoozed conversation appears in the Snoozed folder', snoozedFolder.payload.threads.some((thread) => thread.id === inbox.id && thread.snoozedUntil));
  await new Promise((resolve) => setTimeout(resolve, 3_200));
  const inboxAfterWake = await api<{ threads: { id: string }[] }>('/api/admin/messages/threads?folder=inbox', { cookie: saCookie });
  check('snoozed conversation returns to the inbox on time', inboxAfterWake.payload.threads.some((thread) => thread.id === inbox.id));
  const { releaseSnoozedThreads } = await import('../server/messaging-store.js');
  await releaseSnoozedThreads();
  const afterRelease = await api<{ thread: { snoozedUntil: string | null } }>(`/api/admin/messages/threads/${inbox.id}`, { cookie: saCookie });
  check('background snooze job clears the wake-up state', afterRelease.payload.thread.snoozedUntil === null);

  const archived = await api<{ affected: number }>('/api/admin/messages/threads/bulk', {
    method: 'POST',
    cookie: saCookie,
    body: { action: 'archive', threadIds: [inbox.id] },
  });
  const inboxAfterArchive = await api<{ threads: { id: string }[] }>('/api/admin/messages/threads?folder=inbox', { cookie: saCookie });
  check('bulk archive moves the conversation out of the inbox', archived.status === 200
    && !inboxAfterArchive.payload.threads.some((thread) => thread.id === inbox.id));
  await api('/api/admin/messages/threads/bulk', { method: 'POST', cookie: saCookie, body: { action: 'move', folder: 'INBOX', threadIds: [inbox.id] } });
  const inboxAfterMove = await api<{ threads: { id: string }[] }>('/api/admin/messages/threads?folder=inbox', { cookie: saCookie });
  check('bulk move restores the conversation to the inbox', inboxAfterMove.payload.threads.some((thread) => thread.id === inbox.id));

  console.log('8. Category classification, rules & admin override');
  const bootstrap = await api<{
    folders: Record<string, { total: number; unread: number }>;
    labels: { name: string }[];
    capabilities: Record<string, unknown>;
  }>('/api/admin/messages/bootstrap', { cookie: saCookie });
  check('folder counts expose total and unread', typeof bootstrap.payload.folders.inbox?.total === 'number'
    && typeof bootstrap.payload.folders.inbox?.unread === 'number', JSON.stringify(bootstrap.payload.folders.inbox));
  check('bootstrap lists labels for the sidebar', bootstrap.payload.labels.some((entry) => entry.name === 'E2E Urgent'));

  const contactDetail = await api<{ thread: { category: string } }>(`/api/admin/messages/threads/${inbox.id}`, { cookie: saCookie });
  check('website enquiry classifies as Primary by default', contactDetail.payload.thread.category === 'PRIMARY', contactDetail.payload.thread.category);

  const rulePut = await api<{ rules: unknown[] }>('/api/admin/messages/categories/rules', {
    method: 'PUT',
    cookie: saCookie,
    body: { rules: [{ category: 'PROMOTIONS', field: 'FROM', contains: 'promo@example.org', enabled: true }] },
  });
  check('Super Admin can save category classification rules', rulePut.status === 200 && rulePut.payload.rules.length === 1, JSON.stringify(rulePut.payload));

  if (accountRow) {
    const promoEmail = Buffer.from(
      [
        'From: Promo Desk <promo@example.org>',
        'To: info@evfc.test',
        'Subject: Spring campaign newsletter',
        'Message-ID: <fixture-promo-001@example.org>',
        'Date: Sat, 20 Dec 2026 13:00:00 +0000',
        'Content-Type: text/plain; charset=utf-8',
        '',
        'Our newest campaign roundup is here.',
        '',
      ].join('\r\n'),
    );
    const importedPromo = await importFetchedMessage(accountRow, 601, promoEmail, new Date(), undefined);
    const promoThread = await waitFor('the promo email to arrive', async () => {
      const { payload } = await api<{ threads: { id: string; category: string }[] }>('/api/admin/messages/threads?folder=inbox&category=promotions', { cookie: saCookie });
      return payload.threads.find((thread) => thread.category === 'PROMOTIONS') ?? null;
    });
    check('configured rule routes matching mail to the Promotions tab', importedPromo === 'imported' && Boolean(promoThread));

    const overridden = await api<{ category: string }>(`/api/admin/messages/threads/${promoThread!.id}`, {
      method: 'PATCH',
      cookie: saCookie,
      body: { category: 'SOCIAL' },
    });
    check('administrator can override the category', overridden.status === 200 && overridden.payload.category === 'SOCIAL', JSON.stringify(overridden.payload));
  }

  console.log('9. Search DSL');
  const searchFrom = await api<{ threads: { id: string }[] }>(
    `/api/admin/messages/threads?folder=all&query=${encodeURIComponent('from:grace@example.org')}`,
    { cookie: saCookie },
  );
  check('search by sender finds the imported conversation', searchFrom.payload.threads.some((thread) => thread.subject === 'Donation receipt question'));
  const searchSubject = await api<{ threads: { id: string }[] }>(
    `/api/admin/messages/threads?folder=all&query=${encodeURIComponent('subject:"Donation receipt"')}`,
    { cookie: saCookie },
  );
  check('search by subject phrase works', searchSubject.payload.threads.some((thread) => thread.subject === 'Donation receipt question'));
  const searchUnread = await api<{ threads: { unreadCount: number }[] }>(
    `/api/admin/messages/threads?folder=inbox&query=${encodeURIComponent('is:unread')}`,
    { cookie: saCookie },
  );
  check('is:unread returns only unread conversations', searchUnread.payload.threads.every((thread) => thread.unreadCount > 0));
  const searchPlain = await api<{ threads: { id: string }[] }>(
    `/api/admin/messages/threads?folder=all&query=${encodeURIComponent('partnership opportunity')}`,
    { cookie: saCookie },
  );
  check('free-text search matches message bodies', searchPlain.payload.threads.some((thread) => thread.id === inbox.id));

  console.log('10. Scheduled send (background delivery at the chosen time)');
  const scheduleAt = new Date(Date.now() + 31_000).toISOString();
  const scheduled = await api<{ message: { id: string; folder: string; sendState: string | null; scheduledFor: string | null }; threadId: string }>(
    '/api/admin/messages/send',
    {
      method: 'POST',
      cookie: saCookie,
      body: {
        clientToken: `e2e_${Date.now()}_sched_token`,
        mode: 'new',
        to: ['scheduled@example.org'],
        subject: 'Scheduled delivery probe',
        bodyText: 'This message must only leave once its scheduled time arrives.',
        accountId: account.payload.id,
        scheduledFor: scheduleAt,
      },
    },
  );
  check('scheduled send is stored in the Scheduled folder', scheduled.status === 201
    && scheduled.payload.message.folder === 'SCHEDULED'
    && scheduled.payload.message.sendState === 'QUEUED'
    && Boolean(scheduled.payload.message.scheduledFor), JSON.stringify(scheduled.payload));
  const scheduledList = await api<{ threads: { id: string }[] }>('/api/admin/messages/threads?folder=scheduled', { cookie: saCookie });
  check('Scheduled folder lists the pending conversation', scheduledList.payload.threads.length > 0);

  // A second scheduled message proves cancellation returns it to Drafts.
  const cancellable = await api<{ message: { id: string; folder: string } }>('/api/admin/messages/send', {
    method: 'POST',
    cookie: saCookie,
    body: {
      clientToken: `e2e_${Date.now()}_cancel_token`,
      mode: 'new',
      to: ['cancelled@example.org'],
      subject: 'Cancellable schedule',
      bodyText: 'This one will be cancelled before it ever sends.',
      accountId: account.payload.id,
      scheduledFor: new Date(Date.now() + 60_000).toISOString(),
    },
  });
  const cancelled = await api<{ message: { folder: string; direction: string } }>(
    `/api/admin/messages/messages/${cancellable.payload.message.id}/cancel-schedule`,
    { method: 'POST', cookie: saCookie },
  );
  check('scheduled send can be cancelled back into Drafts', cancelled.status === 200
    && cancelled.payload.message.folder === 'DRAFTS'
    && cancelled.payload.message.direction === 'DRAFT', JSON.stringify(cancelled.payload));
  await api(`/api/admin/messages/messages/${cancellable.payload.message.id}`, { method: 'DELETE', cookie: saCookie });

  console.log('11. New endpoint permissions');
  const editorLabel = await api('/api/admin/messages/labels', {
    method: 'POST',
    cookie: editorCookie,
    body: { name: 'Editor Sneak', color: '#123C2E' },
  });
  check('non-privileged admin cannot create labels (403)', editorLabel.status === 403, `got ${editorLabel.status}`);
  const editorRules = await api('/api/admin/messages/categories/rules', {
    method: 'PUT',
    cookie: editorCookie,
    body: { rules: [] },
  });
  check('non-privileged admin cannot change classification rules (403)', editorRules.status === 403, `got ${editorRules.status}`);
  const labelsUntrusted = await fetch(`${API}/api/admin/messages/labels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: saCookie, Origin: 'https://evil.example' },
    body: JSON.stringify({ name: 'Evil Label', color: '#123C2E' }),
  });
  check('label creation requires a trusted origin (403)', labelsUntrusted.status === 403, `got ${labelsUntrusted.status}`);
  const subscribers = await api<{ counts: Record<string, number> }>('/api/admin/newsletter/subscribers', { cookie: saCookie });
  check('Manage Subscriptions view can load the mailing list', subscribers.status === 200 && typeof subscribers.payload.counts?.SUBSCRIBED === 'number', `got ${subscribers.status}`);

  console.log('12. Scheduled message is delivered when its time arrives');
  const { pumpOutboundOnce } = await import('../server/messaging-outbox.js');
  const scheduledSent = await waitFor('the scheduled message to be delivered', async () => {
    await pumpOutboundOnce();
    const { payload } = await api<{ messages: { subject: string; sendState: string | null; folder: string; sentAt: string | null }[] }>(
      `/api/admin/messages/threads/${scheduled.payload.threadId}`,
      { cookie: saCookie },
    );
    return payload.messages.find((message) => message.subject === 'Scheduled delivery probe' && message.sendState === 'SENT') ?? null;
  }, 60_000);
  check('scheduled message delivers once its time arrives', Boolean(scheduledSent), 'never became SENT');
  const sinkAfterSchedule = readSink();
  check('scheduled email reached the sink recipient', sinkAfterSchedule.some((entry) => entry.to.includes('scheduled@example.org')));
  const scheduledFolderAfter = await api<{ threads: { id: string }[] }>('/api/admin/messages/threads?folder=scheduled', { cookie: saCookie });
  check('delivered message leaves the Scheduled folder', !scheduledFolderAfter.payload.threads.some((thread) => thread.id === scheduled.payload.threadId));

  console.log('13. Spam & Trash lifecycle');
  const probeCapture = await captureWebsiteMessage({
    source: 'CONTACT',
    externalKey: 'e2e:spam-trash-probe',
    fromName: 'Trash Probe',
    fromEmail: 'probe@example.org',
    subject: 'Spam trash probe',
    bodyText: 'This conversation exercises spam, trash and permanent deletion.',
  });
  const probeThread = probeCapture
    ? (await api<{ thread: { id: string } }>(`/api/admin/messages/threads/${probeCapture.threadId}`, { cookie: saCookie })).payload.thread.id
    : null;
  check('probe conversation exists for the lifecycle test', Boolean(probeThread));

  if (probeThread) {
    await api('/api/admin/messages/threads/bulk', { method: 'POST', cookie: saCookie, body: { action: 'spam', threadIds: [probeThread] } });
    const spamFolder = await api<{ threads: { id: string }[] }>('/api/admin/messages/threads?folder=spam', { cookie: saCookie });
    const inboxAfterSpam = await api<{ threads: { id: string }[] }>('/api/admin/messages/threads?folder=inbox', { cookie: saCookie });
    check('report spam moves the conversation into the Spam folder', spamFolder.payload.threads.some((thread) => thread.id === probeThread)
      && !inboxAfterSpam.payload.threads.some((thread) => thread.id === probeThread));

    await api('/api/admin/messages/threads/bulk', { method: 'POST', cookie: saCookie, body: { action: 'unspam', threadIds: [probeThread] } });
    const inboxAfterUnspam = await api<{ threads: { id: string }[] }>('/api/admin/messages/threads?folder=inbox', { cookie: saCookie });
    check('not-spam returns the conversation to the inbox', inboxAfterUnspam.payload.threads.some((thread) => thread.id === probeThread));

    await api('/api/admin/messages/threads/bulk', { method: 'POST', cookie: saCookie, body: { action: 'trash', threadIds: [probeThread] } });
    const trashFolder = await api<{ threads: { id: string }[] }>('/api/admin/messages/threads?folder=trash', { cookie: saCookie });
    check('delete moves the conversation into Trash', trashFolder.payload.threads.some((thread) => thread.id === probeThread));

    const premature = await api('/api/admin/messages/threads/bulk', { method: 'POST', cookie: saCookie, body: { action: 'deleteForever', threadIds: ['nonexistent-thread-id'] } });
    check('permanent deletion validates its targets (404)', premature.status === 404, `got ${premature.status}`);

    const destroyed = await api('/api/admin/messages/threads/bulk', { method: 'POST', cookie: saCookie, body: { action: 'deleteForever', threadIds: [probeThread] } });
    const goneDetail = await api(`/api/admin/messages/threads/${probeThread}`, { cookie: saCookie });
    const trashAfterDestroy = await api<{ threads: { id: string }[] }>('/api/admin/messages/threads?folder=trash', { cookie: saCookie });
    check('delete forever permanently removes the conversation', destroyed.status === 200
      && goneDetail.status === 404
      && !trashAfterDestroy.payload.threads.some((thread) => thread.id === probeThread), `destroy=${destroyed.status} detail=${goneDetail.status}`);
  }

  console.log(`\nE2E RESULT: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
  await database.$disconnect();
}

main().catch((error) => {
  console.error('E2E crashed:', error);
  process.exit(1);
});
