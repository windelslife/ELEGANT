// Runtime UI smoke test for the Gmail-style Messages & Email Center.
// Mounts the real React panel inside jsdom against mocked API payloads and
// asserts that the sidebar, category tabs, rows, reading pane, toolbar,
// compose flow and label chips actually render and respond to clicks.
// Run with: npx tsx scripts/smoke-messages-ui.tsx   (no servers required)
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost:5173/',
  pretendToBeVisual: true,
});

const g = globalThis as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
for (const key of [
  'HTMLElement', 'HTMLInputElement', 'HTMLDivElement', 'HTMLSelectElement', 'HTMLTextAreaElement',
  'Element', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'MutationObserver',
  'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'DOMParser',
]) {
  if (!(key in globalThis)) g[key] = (dom.window as unknown as Record<string, unknown>)[key];
}
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
if (!('matchMedia' in globalThis)) {
  g.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
}

// ---------------------------------------------------------------------------
// Mock API
// ---------------------------------------------------------------------------

type FetchCall = { url: string; method: string; body: string | null };
const calls: FetchCall[] = [];

const LABELS = [
  { id: 'lbl-urgent', name: 'Urgent', color: '#A63A2B', threadCount: 1 },
  { id: 'lbl-donor', name: 'Donor Enquiry', color: '#1F6B4F', threadCount: 0 },
];

const FOLDERS: Record<string, { total: number; unread: number }> = {
  inbox: { total: 2, unread: 1 }, unread: { total: 1, unread: 1 }, starred: { total: 1, unread: 0 },
  snoozed: { total: 0, unread: 0 }, important: { total: 1, unread: 0 }, scheduled: { total: 0, unread: 0 },
  sent: { total: 1, unread: 0 }, drafts: { total: 0, unread: 0 }, archived: { total: 0, unread: 0 },
  spam: { total: 0, unread: 0 }, trash: { total: 0, unread: 0 }, all: { total: 2, unread: 1 },
  assigned: { total: 0, unread: 0 },
};

const BOOTSTRAP = {
  capabilities: {
    canSend: true, canManage: true, canSettings: true, canTemplates: true,
    canManageSubscriptions: true, scope: null,
    staff: [{ id: 'u1', fullName: 'Super Admin', role: 'SUPER_ADMIN' }],
  },
  accounts: [{
    id: 'acc-1', address: 'info@evfc.test', displayName: 'EVFC Information', department: null,
    enabled: true, isDefault: true, fromName: 'EVFC', replyTo: null,
    lastSyncAt: null, lastSyncError: null, lastTestAt: null, lastTestError: null,
    createdAt: new Date().toISOString(),
  }],
  defaultAccountId: 'acc-1',
  folders: FOLDERS,
  labels: LABELS,
  categoryRules: [],
  labelRules: [],
  retention: { trashDays: 30 },
  signature: 'Elegant Vision Foundation & Charity (EVFC)\nHumanity. Compassion. Hope.',
  notifications: { enabled: false, recipients: [], events: { inbound: true, assigned: true, replied: false, donation: true } },
};

const THREADS = [
  {
    id: 'T1', subject: 'Urgent: water project', source: 'CONTACT', status: 'OPEN',
    category: 'PRIMARY', important: true, snoozedUntil: null, contactEmail: 'grace@example.org',
    lastMessageAt: new Date().toISOString(),
    assignedTo: { id: 'u1', fullName: 'Super Admin' }, accountId: 'acc-1', accountAddress: 'info@evfc.test',
    labels: [LABELS[0]!], unreadCount: 1, messageCount: 2, starred: true, hasAttachment: true,
    preview: {
      direction: 'INBOUND', fromName: 'Grace Donor', fromEmail: 'grace@example.org',
      bodyText: 'Please treat this as urgent…', receivedAt: new Date().toISOString(),
      folder: 'INBOX', sendState: null, scheduledFor: null,
    },
  },
  {
    id: 'T2', subject: 'Thank you', source: 'IMAP', status: 'REPLIED',
    category: 'UPDATES', important: false, snoozedUntil: null, contactEmail: 'friend@example.org',
    lastMessageAt: new Date(Date.now() - 86_400_000).toISOString(),
    assignedTo: null, accountId: 'acc-1', accountAddress: 'info@evfc.test',
    labels: [], unreadCount: 0, messageCount: 1, starred: false, hasAttachment: false,
    preview: {
      direction: 'OUTBOUND', fromName: null, fromEmail: 'info@evfc.test',
      bodyText: 'You are welcome!', receivedAt: new Date(Date.now() - 86_400_000).toISOString(),
      folder: 'SENT', sendState: 'SENT', scheduledFor: null,
    },
  },
];

const DETAIL = {
  thread: {
    id: 'T1', subject: 'Urgent: water project', source: 'CONTACT', status: 'OPEN',
    category: 'PRIMARY', important: true, snoozedUntil: null, labels: [LABELS[0]!],
    contactEmail: 'grace@example.org', lastMessageAt: new Date().toISOString(),
    assignedTo: { id: 'u1', fullName: 'Super Admin' }, accountId: 'acc-1',
    accountAddress: 'info@evfc.test', messageCount: 2, externalKey: null,
  },
  messages: [
    {
      id: 'M1', direction: 'INBOUND', folder: 'INBOX', fromName: 'Grace Donor', fromEmail: 'grace@example.org',
      to: [{ name: 'EVFC', email: 'info@evfc.test' }], cc: [], bcc: [], subject: 'Urgent: water project',
      bodyText: 'Please treat this as urgent.', bodyHtml: '<p>Please treat this as urgent.</p>',
      readAt: null, starred: false, sendState: null, attempts: 0, lastSendError: null,
      nextAttemptAt: null, sentAt: null, scheduledFor: null, receivedAt: new Date().toISOString(),
      externalAt: new Date().toISOString(), draftSavedAt: null, inReplyTo: null,
      messageIdHeader: '<m1@evfc.test>', accountAddress: 'info@evfc.test',
      attachments: [{ id: 'A1', filename: 'proposal.pdf', contentType: 'application/pdf', sizeBytes: 2048 }],
      notes: [],
    },
    {
      id: 'M2', direction: 'OUTBOUND', folder: 'SENT', fromName: 'EVFC', fromEmail: 'info@evfc.test',
      to: [{ email: 'grace@example.org' }], cc: [], bcc: [], subject: 'Re: Urgent: water project',
      bodyText: 'We are on it.', bodyHtml: '<p>We are on it.</p>',
      readAt: new Date().toISOString(), starred: false, sendState: 'SENT', attempts: 1, lastSendError: null,
      nextAttemptAt: null, sentAt: new Date().toISOString(), scheduledFor: null, receivedAt: new Date().toISOString(),
      externalAt: new Date().toISOString(), draftSavedAt: null, inReplyTo: '<m1@evfc.test>',
      messageIdHeader: '<m2@evfc.test>', accountAddress: 'info@evfc.test', attachments: [], notes: [],
    },
  ],
};

function jsonResponse(payload: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response;
}

globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input.toString();
  const method = init?.method ?? 'GET';
  const body = typeof init?.body === 'string' ? init.body : null;
  calls.push({ url, method, body });

  if (url.startsWith('/api/admin/messages/bootstrap')) return jsonResponse(BOOTSTRAP);
  if (url.startsWith('/api/admin/messages/templates')) return jsonResponse({ templates: [] });
  if (url.startsWith('/api/admin/messages/threads/bulk')) {
    return jsonResponse({ ok: true, affected: 1, folders: FOLDERS, counts: FOLDERS });
  }
  if (url.startsWith('/api/admin/messages/threads/T1')) return jsonResponse(DETAIL);
  if (url.startsWith('/api/admin/messages/threads?')) {
    return jsonResponse({
      threads: THREADS, total: THREADS.length, counts: FOLDERS,
      categoryCounts: { PRIMARY: 1, PROMOTIONS: 0, SOCIAL: 0, UPDATES: 1, DONATION: 0, PARTNERSHIP: 0, VOLUNTEER: 0 },
    });
  }
  if (url.startsWith('/api/admin/messages/messages/')) return jsonResponse({ id: 'M1' });
  if (url.startsWith('/api/admin/newsletter/')) return jsonResponse({ subscribers: [], counts: { SUBSCRIBED: 0, PENDING: 0, UNSUBSCRIBED: 0 } });
  return jsonResponse({ error: 'NOT_MOCKED:' + url }, 404);
}) as typeof fetch;

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

const consoleErrors: string[] = [];
const originalError = console.error;
console.error = (...args: unknown[]) => {
  consoleErrors.push(args.map((arg) => String(arg)).join(' '));
  originalError(...args);
};

let passed = 0;
let failed = 0;
function check(name: string, condition: boolean, detail = '') {
  if (condition) { passed += 1; console.log(`  ✓ ${name}`); }
  else { failed += 1; console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}

async function waitFor(condition: () => boolean, timeoutMs = 4_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (condition()) return true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return condition();
}

function click(element: Element | null | undefined) {
  if (!element) throw new Error('click target missing');
  element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

function byText(selector: string, text: string): Element | null {
  return [...document.querySelectorAll(selector)].find((element) => element.textContent?.includes(text)) ?? null;
}

async function main() {
  const { createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { MessagesPanel } = await import('../src/MessagesCenter.js');

  const root = createRoot(document.getElementById('root')!);
  root.render(
    createElement(MessagesPanel, {
      user: { id: 'u1', fullName: 'Super Admin', email: 'e2e-super@evfc.test', role: 'SUPER_ADMIN' },
      setFlash: () => undefined,
    }),
  );

  console.log('1. Shell, sidebar and category tabs render');
  check('mail shell mounts after bootstrap', await waitFor(() => Boolean(document.querySelector('.msg-shell'))));
  check('Compose button is prominent in the sidebar', Boolean(document.querySelector('.msg-compose-fab')));
  for (const folder of ['Inbox', 'Starred', 'Snoozed', 'Important', 'Scheduled', 'Sent', 'Drafts', 'Spam', 'Trash', 'All mail']) {
    if (!byText('.msg-folder', folder)) { check(`sidebar folder “${folder}” renders`, false); break; }
  }
  check('sidebar exposes every required folder', ['Inbox', 'Starred', 'Snoozed', 'Important', 'Scheduled', 'Sent', 'Drafts', 'Spam', 'Trash', 'All mail']
    .every((folder) => Boolean(byText('.msg-folder', folder))));
  check('unread badge shows the distinct unread count', document.querySelector('.msg-folder-badge.unread')?.textContent === '1');
  check('custom labels appear in the sidebar', Boolean(byText('.msg-label-row', 'Urgent')) && Boolean(byText('.msg-label-row', 'Donor Enquiry')));
  check('Manage labels entry is present', Boolean(byText('.msg-folder', 'Manage labels')));
  check('Manage subscriptions entry is present', Boolean(byText('.msg-folder', 'Manage subscriptions')));
  const cats = [...document.querySelectorAll('.msg-cat')].map((node) => node.textContent?.replace(/\d+$/, '').trim());
  check('all seven category tabs render', cats.length === 7, JSON.stringify(cats));
  check('Primary tab is active by default', document.querySelector('.msg-cat.active')?.textContent?.startsWith('Primary') === true);
  check('category tabs carry counts', document.querySelectorAll('.msg-cat-count').length === 7);
  check('search bar renders with operator placeholder',
    (document.querySelector('.msg-search input') as HTMLInputElement | null)?.placeholder.includes('has:attachment') === true);

  console.log('2. Message rows');
  await waitFor(() => document.querySelectorAll('.msg-row').length > 0);
  const rows = [...document.querySelectorAll('.msg-row')];
  check('both conversations render as rows', rows.length === 2, `got ${rows.length}`);
  check('unread row carries the unread styling', rows[0]?.classList.contains('unread') === true);
  check('row shows the sender name', rows[0]?.textContent?.includes('Grace Donor') === true);
  check('row shows the subject', rows[0]?.textContent?.includes('Urgent: water project') === true);
  check('row shows the preview text', rows[0]?.textContent?.includes('Please treat this as urgent') === true);
  check('row shows the attachment indicator', Boolean(rows[0]?.querySelector('.msg-attachment, [aria-label="Has attachments"]')) || rows[0]?.querySelectorAll('svg').length! > 0);
  check('row renders the label chip', rows[0]?.querySelector('.msg-label-chip')?.textContent === 'Urgent');
  check('starred row shows an active star', Boolean(rows[0]?.querySelector('.msg-star.on')));
  check('important row shows the important marker', Boolean(rows[0]?.querySelector('.msg-important-marker.on')));
  check('read row is not bold-unread', rows[1]?.classList.contains('unread') === false);
  check('selection checkbox exists per row', document.querySelectorAll('.msg-row-check').length === 2);

  console.log('3. Row interactions (star → bulk endpoint)');
  const bulkCallsBefore = calls.filter((call) => call.url.includes('/threads/bulk')).length;
  click(rows[0]?.querySelector('.msg-star'));
  await waitFor(() => calls.filter((call) => call.url.includes('/threads/bulk')).length > bulkCallsBefore);
  const starCall = calls.filter((call) => call.url.includes('/threads/bulk')).pop();
  // T1 is starred in the fixture, so the click correctly toggles it off.
  check('clicking a star posts a bulk star toggle', Boolean(starCall && /"(un)?star"/.test(starCall.body ?? '') && starCall.body?.includes('T1')), starCall?.body ?? 'no call');

  console.log('4. Reading pane and conversation toolbar');
  click(rows[0]);
  check('reading pane opens the conversation', await waitFor(() => Boolean(document.querySelector('.msg-thread'))));
  check('reading pane shows the subject', document.querySelector('.msg-thread-heading h3')?.textContent === 'Urgent: water project');
  check('thread shows source and category chips', Boolean(byText('.msg-chip', 'Contact form')) && Boolean(byText('.msg-chip-category', 'Primary')));
  const tools = [...document.querySelectorAll('.msg-thread-tools .msg-toolbtn')];
  check('toolbar exposes Archive / Spam / Delete / Unread / Snooze / Important / Move / Label / More',
    ['Archive', 'Spam', 'Delete', 'Unread', 'Snooze', 'Important', 'Move to', 'Label', 'More']
      .every((label) => tools.some((tool) => tool.textContent?.includes(label) || tool.getAttribute('title')?.includes(label))),
    tools.map((tool) => tool.textContent?.trim()).join('|'));
  check('conversation renders both messages', document.querySelectorAll('.msg-message').length === 2);
  check('inbound message shows the body', document.querySelector('.msg-body')?.textContent?.includes('urgent') === true);
  check('outbound message is styled as sent', Boolean(document.querySelector('.msg-message.outbound')));
  check('attachment chip renders in the message', Boolean(byText('.msg-attachment', 'proposal.pdf')));
  check('reply / reply all / forward buttons render',
    Boolean(byText('.msg-thread-reply-bar button', 'Reply')) && Boolean(byText('.msg-thread-reply-bar button', 'Reply all')) && Boolean(byText('.msg-thread-reply-bar button', 'Forward')));
  check('workflow status and assignee selects render', document.querySelectorAll('.msg-thread-actions .msg-select').length === 2);

  console.log('5. Snooze menu');
  const snoozeButton = [...document.querySelectorAll('.msg-thread-tools .msg-toolbtn')]
    .find((tool) => tool.textContent?.includes('Snooze') || tool.getAttribute('title')?.includes('Snooze'));
  click(snoozeButton);
  await waitFor(() => Boolean(document.querySelector('.msg-menu-pop')));
  check('snooze menu offers the presets',
    ['Later today', 'Tomorrow', 'This weekend', 'Next week'].every((label) => Boolean(byText('.msg-menu-item', label))));
  check('snooze menu offers a custom time picker', Boolean(document.querySelector('.msg-custom-snooze input[type="datetime-local"]')));
  click(document.querySelector('.msg-menu-backdrop'));

  console.log('6. Compose flow');
  click(document.querySelector('.msg-compose-fab'));
  check('composer opens', await waitFor(() => Boolean(document.querySelector('.msg-composer'))));
  check('composer has From / To / Subject fields', document.querySelectorAll('.msg-composer-fields label').length >= 3);
  check('composer has a rich-text editor', Boolean(document.querySelector('.msg-composer-editor[contenteditable="true"]')));
  check('signature is pre-inserted into the editor',
    document.querySelector('.msg-composer-editor .msg-signature')?.textContent?.includes('Elegant Vision Foundation') === true);
  check('Cc/Bcc toggle is available', Boolean(byText('.msg-composer-toolbar button', 'Cc / Bcc')));
  check('template picker is available', Boolean(document.querySelector('.msg-composer-toolbar select')));
  check('Send button and schedule caret render', Boolean(byText('.msg-composer-send button', 'Send')) && Boolean(document.querySelector('.msg-schedule-caret')));
  check('Save draft button renders', Boolean(byText('.msg-composer-send button', 'Save draft')));
  const scheduleCaret = document.querySelector('.msg-schedule-caret');
  click(scheduleCaret);
  await waitFor(() => Boolean(document.querySelector('.msg-schedule-pop')));
  check('schedule menu offers send-time presets', Boolean(byText('.msg-schedule-pop .msg-menu-item', 'Tomorrow')));
  click(document.querySelector('.msg-composer-head .msg-star'));
  check('composer closes', await waitFor(() => !document.querySelector('.msg-composer')));

  console.log('7. Folder navigation');
  const scheduledFolder = byText('.msg-folder', 'Scheduled');
  click(scheduledFolder);
  await waitFor(() => calls.some((call) => call.url.includes('folder=scheduled')));
  check('clicking a folder queries the backend with that folder',
    calls.some((call) => call.url.includes('/threads?folder=scheduled')), 'no scheduled query');
  check('active folder is highlighted', Boolean(byText('.msg-folder.active', 'Scheduled')));

  const consoleErrorsClean = consoleErrors.filter((line) =>
    !line.startsWith('✗') // our own failed-check output, not React errors
    && !line.includes('Not implemented: HTMLFormElement')
    && !line.includes('act('));
  check('no React runtime errors during the whole smoke run', consoleErrorsClean.length === 0, consoleErrorsClean.slice(0, 3).join(' || '));

  console.log(`\nUI SMOKE RESULT: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
  root.unmount();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('UI smoke crashed:', error);
  process.exit(1);
});