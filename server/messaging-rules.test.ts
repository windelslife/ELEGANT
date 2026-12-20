import assert from 'node:assert/strict';
import test from 'node:test';
import { AdminRole, EmailCategory, MessageSource, MessageWorkflow } from '@prisma/client';
import {
  DEFAULT_TEMPLATES,
  bulkActionSchema,
  categoryRulesSchema,
  classifyThreadCategory,
  emailAccountSchema,
  folderMoveSchema,
  generateMessageIdHeader,
  htmlToText,
  labelRulesSchema,
  labelSchema,
  matchingLabelRuleIds,
  messageFlagSchema,
  normalizeAttachment,
  normalizeSubjectForMatch,
  noteSchema,
  notificationSettingsSchema,
  parseSearchQuery,
  renderTemplate,
  retentionSchema,
  sanitizeEmailHtml,
  sanitizeFilename,
  searchFiltersActive,
  sendEmailSchema,
  signatureSchema,
  snoozeUntilFrom,
  sourceScopeForRole,
  templateSchema,
  threadUpdateSchema,
  threadVisibleTo,
  totalAttachmentBytes,
} from './messaging-rules.js';
import { decryptMailSecret, encryptMailSecret } from './messaging-secrets.js';

const validSend = {
  clientToken: 'tok_abcdef1234567890',
  mode: 'new',
  to: ['friend@example.org'],
  subject: 'Partnership follow-up',
  bodyText: 'Thank you for reaching out to EVFC.',
};

test('accepts a valid compose payload', () => {
  assert.equal(sendEmailSchema.safeParse(validSend).success, true);
});

test('rejects header injection through subject and recipients', () => {
  assert.equal(sendEmailSchema.safeParse({ ...validSend, subject: 'Hello\r\nBcc: victim@example.org' }).success, false);
  assert.equal(sendEmailSchema.safeParse({ ...validSend, to: ['a@example.org\r\nBcc: victim@example.org'] }).success, false);
  assert.equal(sendEmailSchema.safeParse({ ...validSend, to: ['not-an-email'] }).success, false);
});

test('rejects a bodyless send unless it is a draft', () => {
  assert.equal(sendEmailSchema.safeParse({ ...validSend, bodyText: '' }).success, false);
  assert.equal(sendEmailSchema.safeParse({ ...validSend, bodyText: '', saveAsDraft: true }).success, true);
});

test('rejects unknown fields on send payloads', () => {
  assert.equal(sendEmailSchema.safeParse({ ...validSend, injected: true }).success, false);
});

test('attachment normalization allows documents and blocks executables and html', () => {
  const png = normalizeAttachment({ filename: 'photo.png', contentType: 'image/png', data: Buffer.from('png-bytes').toString('base64') });
  assert.ok(!('error' in png));
  assert.equal(png.filename, 'photo.png');

  const exe = normalizeAttachment({ filename: 'payload.exe', contentType: 'application/octet-stream', data: Buffer.from('MZ').toString('base64') });
  assert.ok('error' in exe);

  const svg = normalizeAttachment({ filename: 'logo.svg', contentType: 'image/svg+xml', data: Buffer.from('<svg/>').toString('base64') });
  assert.ok('error' in svg);

  const html = normalizeAttachment({ filename: 'page.html', contentType: 'text/html', data: Buffer.from('<script>x</script>').toString('base64') });
  assert.ok('error' in html);
});

test('attachment filenames cannot escape the storage directory', () => {
  assert.equal(sanitizeFilename('../../etc/passwd'), '_.._etc_passwd');
  assert.equal(sanitizeFilename('....//evil.exe'), '__evil.exe');
  assert.ok(!sanitizeFilename('/absolute/path.pdf').includes('/'));
  assert.ok(sanitizeFilename('.hidden').length > 0);
});

test('total attachment payload size is estimated from base64 length', () => {
  const one = [{ filename: 'a.txt', contentType: 'text/plain', data: 'A'.repeat(4000) }];
  assert.ok(totalAttachmentBytes(one) > 2900);
});

test('email HTML sanitizer removes scripts, handlers and javascript urls', () => {
  const dirty = '<p onclick="steal()">Hi</p><script>alert(1)</script><a href="javascript:alert(2)">x</a><img src="https://cdn.example.org/a.png" onerror="alert(3)" />';
  const clean = sanitizeEmailHtml(dirty);
  assert.ok(!clean.includes('<script'));
  assert.ok(!clean.includes('onclick'));
  assert.ok(!clean.includes('onerror'));
  assert.ok(!clean.toLowerCase().includes('javascript:'));
  assert.ok(clean.includes('https://cdn.example.org/a.png'));
});

test('htmlToText strips tags into readable text', () => {
  const text = htmlToText('<p>Hello <strong>world</strong></p><p>Second line</p>');
  assert.ok(text.includes('Hello world'));
  assert.ok(text.includes('Second line'));
  assert.ok(!text.includes('<p>'));
});

test('role source scopes limit finance and volunteer coordinators', () => {
  assert.equal(sourceScopeForRole(AdminRole.SUPER_ADMIN), null);
  assert.equal(sourceScopeForRole(AdminRole.ADMINISTRATOR), null);
  assert.deepEqual(sourceScopeForRole(AdminRole.FINANCE_OFFICER), [MessageSource.DONATION]);
  assert.deepEqual(sourceScopeForRole(AdminRole.VOLUNTEER_COORDINATOR), [MessageSource.VOLUNTEER]);
  assert.deepEqual(sourceScopeForRole(AdminRole.CONTENT_EDITOR), []);
});

test('scoped roles only see their own sources or threads assigned to them', () => {
  const finance = AdminRole.FINANCE_OFFICER;
  const me = 'admin-1';
  assert.equal(threadVisibleTo(finance, me, { source: MessageSource.DONATION, assignedToId: null }), true);
  assert.equal(threadVisibleTo(finance, me, { source: MessageSource.CONTACT, assignedToId: null }), false);
  assert.equal(threadVisibleTo(finance, me, { source: MessageSource.CONTACT, assignedToId: me }), true);
  assert.equal(threadVisibleTo(finance, me, { source: MessageSource.CONTACT, assignedToId: 'someone-else' }), false);
  assert.equal(threadVisibleTo(AdminRole.SUPER_ADMIN, me, { source: MessageSource.CONTACT, assignedToId: null }), true);
});

test('thread updates validate status and assignee shapes', () => {
  assert.equal(threadUpdateSchema.safeParse({ status: MessageWorkflow.REPLIED }).success, true);
  assert.equal(threadUpdateSchema.safeParse({ status: 'NOT_A_STATUS' }).success, false);
  assert.equal(threadUpdateSchema.safeParse({}).success, false);
  assert.equal(threadUpdateSchema.safeParse({ assignedToId: null }).success, true);
});

test('folder moves only allow safe destinations', () => {
  assert.equal(folderMoveSchema.safeParse({ folder: 'ARCHIVED' }).success, true);
  assert.equal(folderMoveSchema.safeParse({ folder: 'SENT' }).success, false);
  assert.equal(folderMoveSchema.safeParse({ folder: '../../etc' }).success, false);
});

test('message flag changes require at least one field', () => {
  assert.equal(messageFlagSchema.safeParse({ starred: true }).success, true);
  assert.equal(messageFlagSchema.safeParse({ read: false }).success, true);
  assert.equal(messageFlagSchema.safeParse({}).success, false);
});

test('internal notes are length-limited and required', () => {
  assert.equal(noteSchema.safeParse({ body: 'Call the donor back tomorrow.' }).success, true);
  assert.equal(noteSchema.safeParse({ body: '   ' }).success, false);
  assert.equal(noteSchema.safeParse({ body: 'x'.repeat(10_001) }).success, false);
});

test('account schema requires IMAP host when IMAP is enabled', () => {
  const base = {
    address: 'info@example.org',
    displayName: 'EVFC Info',
    smtp: { host: 'mail.example.org', port: 465, encryption: 'SSL' as const, username: 'info@example.org', password: 'secret' },
  };
  assert.equal(emailAccountSchema.safeParse(base).success, true);
  assert.equal(emailAccountSchema.safeParse({ ...base, imap: { enabled: true } }).success, false);
  assert.equal(emailAccountSchema.safeParse({
    ...base,
    imap: { enabled: true, host: 'mail.example.org', port: 993, encryption: 'SSL' as const, username: 'info@example.org' },
  }).success, true);
});

test('account schema rejects plaintext credential fields outside the write-only password slots', () => {
  const base = {
    address: 'info@example.org',
    displayName: 'EVFC Info',
    smtp: { host: 'mail.example.org', port: 465, encryption: 'SSL' as const },
  };
  assert.equal(emailAccountSchema.safeParse({ ...base, smtpPassword: 'leak' }).success, false);
});

test('SMTP and IMAP secrets round-trip through authenticated encryption', () => {
  process.env.DATABASE_URL ||= 'postgresql://user:pass@localhost:5432/test';
  const stored = encryptMailSecret('super-secret-password');
  assert.notEqual(stored, 'super-secret-password');
  assert.ok(!stored.includes('super-secret-password'));
  assert.equal(decryptMailSecret(stored), 'super-secret-password');
  assert.equal(decryptMailSecret('v1.not.valid.format'), null);
  assert.equal(decryptMailSecret(null), null);
  // Tampering with the ciphertext must fail closed.
  const parts = stored.split('.');
  const tampered = `${parts[0]}.${parts[1]}.${parts[2]}.${Buffer.from('tampered-ciphertext').toString('base64url')}`;
  assert.equal(decryptMailSecret(tampered), null);
});

test('template rendering substitutes variables and escapes HTML', () => {
  const rendered = renderTemplate(
    { subject: 'Re: {{subject}}', bodyText: 'Hello {{senderName}}', bodyHtml: '<p>{{senderName}}</p>' },
    { subject: 'Donation question', senderName: '<img src=x onerror=alert(1)>' },
  );
  assert.equal(rendered.subject, 'Re: Donation question');
  assert.ok(rendered.bodyText.includes('<img src=x onerror=alert(1)>'));
  assert.ok(rendered.bodyHtml?.includes('&lt;img'));
  assert.ok(!rendered.bodyHtml?.includes('<img src=x'));
});

test('default template seeds cover acknowledgement and transactional mail', () => {
  const keys = DEFAULT_TEMPLATES.map((template) => template.key);
  assert.ok(keys.includes('contact_acknowledgement'));
  assert.ok(keys.includes('volunteer_acknowledgement'));
  assert.ok(keys.includes('partnership_acknowledgement'));
  assert.ok(keys.includes('donation_receipt'));
  assert.ok(keys.includes('donor_thank-you'.replace('-', '_')) || keys.includes('donor_thank_you'));
  for (const template of DEFAULT_TEMPLATES) {
    assert.ok(template.subject.length > 0);
    assert.ok(template.bodyText.length > 0);
    assert.ok(!/[\r\n]/.test(template.subject));
  }
});

test('template schema enforces safe keys and categories', () => {
  const base = { key: 'custom_ack', name: 'Custom', subject: 'Hello', bodyText: 'Body' };
  assert.equal(templateSchema.safeParse(base).success, true);
  assert.equal(templateSchema.safeParse({ ...base, key: 'Bad Key!' }).success, false);
  assert.equal(templateSchema.safeParse({ ...base, category: 'SPAM' }).success, false);
});

test('notification settings require valid recipients', () => {
  const base = { enabled: true, recipients: ['team@example.org'], events: { inbound: true, assigned: true, replied: false, donation: true } };
  assert.equal(notificationSettingsSchema.safeParse(base).success, true);
  assert.equal(notificationSettingsSchema.safeParse({ ...base, recipients: ['nope'] }).success, false);
  assert.equal(notificationSettingsSchema.safeParse({ ...base, events: { inbound: true } }).success, false);
});

test('signature payload is bounded plain text', () => {
  assert.equal(signatureSchema.safeParse({ value: 'EVFC\nHumanity. Compassion. Hope.' }).success, true);
  assert.equal(signatureSchema.safeParse({ value: 'x'.repeat(4001) }).success, false);
});

test('message IDs are RFC-safe and domain-scoped', () => {
  const id = generateMessageIdHeader('mail.evfc.org');
  assert.match(id, /^<[0-9a-f-]{36}@mail\.evfc\.org>$/);
  const hostile = generateMessageIdHeader('evil.com>\r\nBcc: victim@example.org');
  assert.ok(hostile.startsWith('<') && hostile.endsWith('>'));
  // Inside the RFC wrapper there must be no CR/LF, spaces or extra angle brackets:
  // that is what stops header injection through the domain.
  const inner = hostile.slice(1, -1);
  assert.ok(!/[\r\n<> ]/.test(inner));
});

test('subject normalization strips reply prefixes for matching', () => {
  assert.equal(normalizeSubjectForMatch('Re: RE: Fwd: Donation question'), 'donation question');
  assert.equal(normalizeSubjectForMatch('  Partnership   call  '), 'partnership call');
});

// ---------------------------------------------------------------------------
// Gmail-style search DSL
// ---------------------------------------------------------------------------

test('search parser extracts operators and free text', () => {
  const filters = parseSearchQuery('from:donor@example.org subject:"monthly report" has:attachment is:unread after:2026-01-01 before:2026-06-01 receipt');
  assert.equal(filters.from, 'donor@example.org');
  assert.equal(filters.subject, 'monthly report');
  assert.equal(filters.hasAttachment, true);
  assert.equal(filters.unread, true);
  assert.ok(filters.after instanceof Date && filters.after.getFullYear() === 2026);
  assert.ok(filters.before instanceof Date && filters.before.getMonth() === 5);
  assert.deepEqual(filters.terms, ['receipt']);
  assert.equal(searchFiltersActive(filters), true);
});

test('search parser handles star, important, label, category, to and status', () => {
  const filters = parseSearchQuery('is:starred is:important label:Urgent category:donations status:open to:team@evfc.test "grant partnership"');
  assert.equal(filters.starred, true);
  assert.equal(filters.important, true);
  assert.equal(filters.label, 'Urgent');
  assert.equal(filters.category, EmailCategory.DONATION);
  assert.equal(filters.status, 'open');
  assert.equal(filters.to, 'team@evfc.test');
  assert.deepEqual(filters.terms, ['grant partnership']);
});

test('search parser degrades unknown operators into plain text', () => {
  const filters = parseSearchQuery('is:mystery before:notadate nonsense');
  assert.equal(filters.unread, undefined);
  assert.ok(filters.before === undefined);
  assert.ok(filters.terms.some((term) => term.includes('nonsense')));
  assert.equal(searchFiltersActive(parseSearchQuery('   ')), false);
});

// ---------------------------------------------------------------------------
// Category & label classification assistance
// ---------------------------------------------------------------------------

test('configured classification rules win over heuristics', () => {
  const rules = [
    { category: EmailCategory.PROMOTIONS, field: 'FROM' as const, contains: 'news@partner.org', enabled: true },
    { category: EmailCategory.UPDATES, field: 'SUBJECT' as const, contains: 'receipt', enabled: false },
  ];
  const category = classifyThreadCategory(rules, {
    from: 'News <news@partner.org>',
    subject: 'Hello',
    body: '',
    source: MessageSource.IMAP,
  });
  assert.equal(category, EmailCategory.PROMOTIONS);
  // Disabled rules never apply — an ordinary sender falls through to Primary.
  const fallback = classifyThreadCategory(rules, {
    from: 'person@example.org',
    subject: 'Your receipt is ready',
    body: '',
    source: MessageSource.IMAP,
  });
  assert.equal(fallback, EmailCategory.PRIMARY);
});

test('source-based EVFC categories and sender heuristics classify unmatched mail', () => {
  assert.equal(classifyThreadCategory([], { from: 'a@b.org', subject: '', body: '', source: MessageSource.DONATION }), EmailCategory.DONATION);
  assert.equal(classifyThreadCategory([], { from: 'a@b.org', subject: '', body: '', source: MessageSource.PARTNERSHIP }), EmailCategory.PARTNERSHIP);
  assert.equal(classifyThreadCategory([], { from: 'a@b.org', subject: '', body: '', source: MessageSource.VOLUNTEER }), EmailCategory.VOLUNTEER);
  assert.equal(classifyThreadCategory([], { from: 'a@b.org', subject: '', body: '', source: MessageSource.NEWSLETTER }), EmailCategory.PROMOTIONS);
  assert.equal(classifyThreadCategory([], { from: 'no-reply@mail.evfc.org', subject: '', body: '', source: MessageSource.IMAP }), EmailCategory.UPDATES);
  assert.equal(classifyThreadCategory([], { from: 'friend@example.org', subject: '', body: '', source: MessageSource.CONTACT }), EmailCategory.PRIMARY);
});

test('label rules match by field and deduplicate', () => {
  const rules = [
    { labelId: 'lbl-urgent', field: 'SUBJECT' as const, contains: 'URGENT', enabled: true },
    { labelId: 'lbl-urgent', field: 'BODY' as const, contains: 'asap', enabled: true },
    { labelId: 'lbl-finance', field: 'FROM' as const, contains: 'accounts@', enabled: false },
  ];
  const matched = matchingLabelRuleIds(rules, { from: 'x@y.org', subject: 'URGENT: need help', body: 'please respond asap', source: MessageSource.IMAP });
  assert.deepEqual(matched, ['lbl-urgent']);
  assert.deepEqual(matchingLabelRuleIds(rules, { from: 'accounts@bank.org', subject: '', body: '', source: MessageSource.IMAP }), []);
});

// ---------------------------------------------------------------------------
// Bulk actions, snooze, labels, retention & scheduled send validation
// ---------------------------------------------------------------------------

test('bulk action schema validates per-action payloads', () => {
  const ids = ['thread-a', 'thread-b'];
  assert.equal(bulkActionSchema.safeParse({ action: 'archive', threadIds: ids }).success, true);
  assert.equal(bulkActionSchema.safeParse({ action: 'move', threadIds: ids, folder: 'ARCHIVED' }).success, true);
  assert.equal(bulkActionSchema.safeParse({ action: 'move', threadIds: ids, folder: 'SENT' }).success, false);
  assert.equal(bulkActionSchema.safeParse({ action: 'snooze', threadIds: ids, until: '2026-12-30T08:00:00.000Z' }).success, true);
  assert.equal(bulkActionSchema.safeParse({ action: 'addLabel', threadIds: ids, labelId: 'lbl-1' }).success, true);
  assert.equal(bulkActionSchema.safeParse({ action: 'addLabel', threadIds: [] }).success, false);
  assert.equal(bulkActionSchema.safeParse({ action: 'setCategory', threadIds: ids, category: 'BANANA' }).success, false);
  assert.equal(bulkActionSchema.safeParse({ action: 'deleteForever', threadIds: ids, folder: 'TRASH' }).success, false);
});

test('snooze times must be future and within the worker horizon', () => {
  const now = new Date('2026-12-20T12:00:00.000Z');
  assert.equal(snoozeUntilFrom('2026-12-20T11:00:00.000Z', now), null);
  assert.equal(snoozeUntilFrom('not-a-date', now), null);
  assert.equal(snoozeUntilFrom(new Date(now.getTime() + 700 * 24 * 60 * 60 * 1000).toISOString(), now), null);
  const ok = snoozeUntilFrom('2026-12-21T08:00:00.000Z', now);
  assert.ok(ok instanceof Date && ok.toISOString() === '2026-12-21T08:00:00.000Z');
});

test('label and rule schemas bound names, colors and rule counts', () => {
  assert.equal(labelSchema.safeParse({ name: 'Urgent', color: '#A63A2B' }).success, true);
  assert.equal(labelSchema.safeParse({ name: 'Urgent', color: 'red' }).success, false);
  assert.equal(labelSchema.safeParse({ name: '<script>', color: '#123C2E' }).success, false);
  assert.equal(labelSchema.safeParse({ name: '', color: '#123C2E' }).success, false);
  const rule = { category: EmailCategory.SOCIAL, field: 'FROM', contains: 'linkedin.com', enabled: true };
  assert.equal(categoryRulesSchema.safeParse({ rules: [rule] }).success, true);
  assert.equal(categoryRulesSchema.safeParse({ rules: [{ ...rule, field: 'URL' }] }).success, false);
  assert.equal(labelRulesSchema.safeParse({ rules: [{ labelId: 'lbl-1', field: 'FROM', contains: 'x@y.org', enabled: true }] }).success, true);
  assert.equal(retentionSchema.safeParse({ trashDays: 30 }).success, true);
  assert.equal(retentionSchema.safeParse({ trashDays: 0 }).success, false);
  assert.equal(retentionSchema.safeParse({ trashDays: 9999 }).success, false);
});

test('scheduled send requires a future window and is ignored for drafts', () => {
  const soon = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const past = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  assert.equal(sendEmailSchema.safeParse({ ...validSend, scheduledFor: soon }).success, true);
  assert.equal(sendEmailSchema.safeParse({ ...validSend, scheduledFor: past }).success, false);
  // Drafts may carry a scheduledFor value without validation failing? No — refine
  // only skips the window check when saveAsDraft, but the value must still parse.
  assert.equal(sendEmailSchema.safeParse({ ...validSend, saveAsDraft: true, scheduledFor: past }).success, true);
});
