import { type FormEvent, type MutableRefObject, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Archive, ArrowLeft, Bold, Check, FileText, Forward, Inbox, Italic,
  Link2, List, Mail, MessageSquare, Paperclip, Pencil, Plus, RefreshCw, Reply, Send, Settings,
  ShieldCheck, Star, StickyNote, Trash2, Underline, Users, X,
} from 'lucide-react';

// ---------------------------------------------------------------------------
// Messages & Email Center — the staff inbox, composer, mailbox accounts,
// templates and notification settings. Every request is authenticated by the
// admin session cookie; SMTP/IMAP secrets never reach this component.
// ---------------------------------------------------------------------------

type MsgUser = { id: string; fullName: string; email: string; role: string };

type Capabilities = {
  canSend: boolean;
  canManage: boolean;
  canSettings: boolean;
  canTemplates: boolean;
  scope: string[] | null;
  staff: { id: string; fullName: string; role: string }[];
};

type AccountSummary = {
  id: string;
  address: string;
  displayName: string;
  department: string | null;
  enabled: boolean;
  isDefault: boolean;
  fromName: string | null;
  replyTo: string | null;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  lastTestAt: string | null;
  lastTestError: string | null;
  createdAt: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpEncryption?: 'SSL' | 'STARTTLS' | 'NONE';
  smtpUsername?: string | null;
  hasSmtpPassword?: boolean;
  smtpTimeoutSec?: number;
  imapEnabled?: boolean;
  imapHost?: string | null;
  imapPort?: number | null;
  imapEncryption?: 'SSL' | 'STARTTLS' | 'NONE';
  imapUsername?: string | null;
  hasImapPassword?: boolean;
  imapFolder?: string;
  imapLastUid?: number;
};

type NotificationSettings = {
  enabled: boolean;
  recipients: string[];
  events: { inbound: boolean; assigned: boolean; replied: boolean; donation: boolean };
};

type Bootstrap = {
  capabilities: Capabilities;
  accounts: AccountSummary[];
  defaultAccountId: string | null;
  folders: Record<string, number>;
  signature: string;
  notifications: NotificationSettings | null;
};

type MailAddress = { name?: string | null; email: string };

type ThreadListItem = {
  id: string;
  subject: string;
  source: string;
  status: string;
  contactEmail: string | null;
  lastMessageAt: string;
  assignedTo: { id: string; fullName: string } | null;
  accountId: string | null;
  accountAddress: string | null;
  unreadCount: number;
  messageCount: number;
  starred: boolean;
  hasAttachment: boolean;
  preview: { direction: string; fromName: string | null; fromEmail: string; bodyText: string; receivedAt: string } | null;
};

type AttachmentView = { id: string; filename: string; contentType: string; sizeBytes: number };

type MessageView = {
  id: string;
  direction: 'INBOUND' | 'OUTBOUND' | 'DRAFT';
  folder: string;
  fromName: string | null;
  fromEmail: string;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  subject: string;
  bodyText: string;
  bodyHtml: string | null;
  readAt: string | null;
  starred: boolean;
  sendState: 'QUEUED' | 'SENDING' | 'SENT' | 'FAILED' | null;
  attempts: number;
  lastSendError: string | null;
  nextAttemptAt: string | null;
  sentAt: string | null;
  receivedAt: string;
  externalAt: string | null;
  draftSavedAt: string | null;
  inReplyTo: string | null;
  messageIdHeader: string | null;
  accountAddress: string | null;
  attachments: AttachmentView[];
  notes: { id: string; body: string; createdAt: string; author: { id: string; fullName: string } | null }[];
};

type ThreadDetail = {
  thread: {
    id: string;
    subject: string;
    source: string;
    status: string;
    contactEmail: string | null;
    lastMessageAt: string;
    assignedTo: { id: string; fullName: string } | null;
    accountId: string | null;
    accountAddress: string | null;
    messageCount: number;
    externalKey?: string | null;
  };
  messages: MessageView[];
};

type EmailTemplate = {
  id: string;
  key: string;
  name: string;
  category: string;
  subject: string;
  bodyText: string;
  bodyHtml: string | null;
  description: string | null;
  enabled: boolean;
  updatedAt: string;
};

type DeliveryLog = {
  id: string;
  attempt: number;
  state: string;
  error: string | null;
  durationMs: number | null;
  createdAt: string;
  messageId: string;
  threadId: string;
  subject: string;
  sendState: string | null;
  recipients: MailAddress[];
  accountAddress: string | null;
};

type ComposerAttachment = { filename: string; contentType: string; data: string };

type ComposerState = {
  mode: 'new' | 'reply' | 'replyAll' | 'forward';
  threadId?: string;
  draftId?: string;
  to: string;
  cc: string;
  bcc: string;
  showCc: boolean;
  subject: string;
  bodyHtml: string;
  attachments: ComposerAttachment[];
};

class MessagesApiError extends Error {
  status: number;
  code: string;
  fields: { path: string; message: string }[];
  constructor(status: number, code: string, message: string, fields: { path: string; message: string }[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

async function msgApi<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    credentials: 'same-origin',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    },
    body: options.body,
  });
  const payload = (await response.json().catch(() => ({}))) as T & {
    error?: string;
    message?: string;
    fields?: { path: string; message: string }[];
  };
  if (!response.ok) {
    throw new MessagesApiError(response.status, payload.error ?? 'REQUEST_FAILED', payload.message ?? payload.error ?? 'The request failed.', payload.fields);
  }
  return payload;
}

function splitRecipients(value: string): string[] {
  return value
    .split(/[,;\s]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0)
    .filter((entry, index, all) => all.indexOf(entry) === index)
    .slice(0, 30);
}

function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

function formatFullDate(value: string | null | undefined) {
  if (!value) return '—';
  return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function sourceLabel(source: string) {
  const labels: Record<string, string> = {
    CONTACT: 'Contact form', PARTNERSHIP: 'Partnership form', VOLUNTEER: 'Volunteer form',
    REVIEW: 'Website review', DONATION: 'Donation', NEWSLETTER: 'Newsletter', WEBSITE: 'Website',
    IMAP: 'Incoming email', MANUAL: 'Composed',
  };
  return labels[source] ?? source;
}

function displayStatus(status: string) {
  return status.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function fileToComposerAttachment(file: File): Promise<ComposerAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('FILE_READ_FAILED'));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const data = result.includes(',') ? result.split(',')[1]! : '';
      resolve({ filename: file.name, contentType: file.type || 'application/octet-stream', data });
    };
    reader.readAsDataURL(file);
  });
}

async function attachmentToComposer(messageId: string, attachment: AttachmentView): Promise<ComposerAttachment> {
  const response = await fetch(`/api/admin/messages/messages/${messageId}/attachments/${attachment.id}`, { credentials: 'same-origin' });
  if (!response.ok) throw new Error('ATTACHMENT_FETCH_FAILED');
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return { filename: attachment.filename, contentType: attachment.contentType, data: btoa(binary) };
}

const FOLDERS: { key: string; label: string }[] = [
  { key: 'inbox', label: 'Inbox' },
  { key: 'unread', label: 'Unread' },
  { key: 'starred', label: 'Starred' },
  { key: 'sent', label: 'Sent' },
  { key: 'drafts', label: 'Drafts' },
  { key: 'archived', label: 'Archived' },
  { key: 'spam', label: 'Spam' },
  { key: 'trash', label: 'Trash' },
  { key: 'all', label: 'All messages' },
  { key: 'assigned', label: 'Assigned to me' },
];

const WORKFLOW_STATUSES = ['OPEN', 'PENDING_RESPONSE', 'IN_PROGRESS', 'REPLIED', 'RESOLVED'];

export function MessagesPanel({ user, setFlash }: { user: MsgUser; setFlash: (message: string) => void }) {
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'inbox' | 'accounts' | 'templates' | 'settings'>('inbox');
  const [folder, setFolder] = useState('inbox');
  const [query, setQuery] = useState('');
  const [threads, setThreads] = useState<ThreadListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ThreadDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [listLoading, setListLoading] = useState(false);
  const [composer, setComposer] = useState<ComposerState | null>(null);
  const [sending, setSending] = useState(false);
  const [composerError, setComposerError] = useState('');
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [logs, setLogs] = useState<DeliveryLog[]>([]);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const editorRef = useRef<HTMLDivElement | null>(null);
  const composerSignatureRef = useRef<string>('');

  const capabilities = bootstrap?.capabilities ?? null;
  const canSend = capabilities?.canSend ?? false;
  const canManage = capabilities?.canManage ?? false;
  const canSettings = capabilities?.canSettings ?? false;
  const canTemplates = capabilities?.canTemplates ?? false;

  const fail = useCallback((err: unknown) => {
    if (err instanceof MessagesApiError) {
      const fieldText = err.fields.length ? ` ${err.fields.map((field) => field.message).join(' ')}` : '';
      setError(`${err.message}${fieldText}`);
    } else {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    }
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const payload = await msgApi<Bootstrap>('/api/admin/messages/bootstrap');
      setBootstrap(payload);
      setCounts(payload.folders);
      setError('');
      // Templates power the composer's insert menu; failures are non-fatal.
      void msgApi<{ templates: EmailTemplate[] }>('/api/admin/messages/templates')
        .then((templatePayload) => setTemplates(templatePayload.templates))
        .catch(() => undefined);
      return payload;
    } catch (err) {
      fail(err);
      return null;
    }
  }, [fail]);

  const loadThreads = useCallback(async (folderKey: string, search: string) => {
    setListLoading(true);
    try {
      const params = new URLSearchParams({ folder: folderKey });
      if (search.trim()) params.set('query', search.trim());
      const payload = await msgApi<{ threads: ThreadListItem[]; total: number; counts: Record<string, number> }>(
        `/api/admin/messages/threads?${params.toString()}`,
      );
      setThreads(payload.threads);
      setTotal(payload.total);
      setCounts(payload.counts);
    } catch (err) {
      fail(err);
    } finally {
      setListLoading(false);
    }
  }, [fail]);

  const loadDetail = useCallback(async (threadId: string) => {
    setDetailLoading(true);
    try {
      const payload = await msgApi<ThreadDetail>(`/api/admin/messages/threads/${threadId}`);
      setDetail(payload);
      // Opening a conversation marks its inbound messages as read.
      if (payload.messages.some((message) => message.direction === 'INBOUND' && !message.readAt)) {
        void Promise.all(
          payload.messages
            .filter((message) => message.direction === 'INBOUND' && !message.readAt)
            .map((message) => msgApi(`/api/admin/messages/messages/${message.id}`, { method: 'PATCH', body: JSON.stringify({ read: true }) }).catch(() => undefined)),
        ).then(() => loadThreads(folder, query));
      }
    } catch (err) {
      fail(err);
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, [fail, folder, query, loadThreads]);

  useEffect(() => { void loadBootstrap(); }, [loadBootstrap]);

  useEffect(() => {
    if (!bootstrap) return;
    void loadThreads(folder, query);
  }, [bootstrap, folder, query, loadThreads]);

  // Light polling so newly arrived mail shows up without a manual refresh.
  useEffect(() => {
    if (!bootstrap || composer || tab !== 'inbox') return;
    const timer = window.setInterval(() => { void loadThreads(folder, query); }, 60_000);
    return () => window.clearInterval(timer);
  }, [bootstrap, composer, tab, folder, query, loadThreads]);

  useEffect(() => {
    if (!selectedThreadId) { setDetail(null); return; }
    void loadDetail(selectedThreadId);
  }, [selectedThreadId, loadDetail]);

  const refreshAll = useCallback(async () => {
    const payload = await loadBootstrap();
    await loadThreads(folder, query);
    if (selectedThreadId) await loadDetail(selectedThreadId);
    return payload;
  }, [loadBootstrap, loadThreads, loadDetail, folder, query, selectedThreadId]);

  // ---------------------------------------------------------------------
  // Composer
  // ---------------------------------------------------------------------

  const openComposer = useCallback((state: ComposerState) => {
    setComposerError('');
    setComposer(state);
  }, []);

  const startNew = () => openComposer({ mode: 'new', to: '', cc: '', bcc: '', showCc: false, subject: '', bodyHtml: '<p></p>', attachments: [] });

  const startFromMessage = (mode: 'reply' | 'replyAll' | 'forward') => {
    if (!detail) return;
    const original = [...detail.messages].reverse().find((message) => message.direction === 'INBOUND') ?? detail.messages[detail.messages.length - 1];
    if (!original) return;
    const quoteHtml = `<blockquote class="msg-quote" style="margin:12px 0 0;padding:8px 12px;border-left:3px solid #b9a46a;color:#4a544d;white-space:pre-wrap;">${escapeHtml(
      `On ${formatFullDate(original.receivedAt)}, ${original.fromName || original.fromEmail} wrote:\n${original.bodyText.split('\n').map((line) => `> ${line}`).join('\n')}`,
    )}</blockquote>`;
    const selfAddress = (bootstrap?.accounts.find((account) => account.id === detail.thread.accountId)?.address ?? '').toLowerCase();
    const others = [...original.to.map((entry) => entry.email), ...original.cc.map((entry) => entry.email)]
      .filter((email) => email && email !== selfAddress && email !== original.fromEmail.toLowerCase());
    openComposer({
      mode,
      threadId: detail.thread.id,
      to: mode === 'forward' ? '' : original.fromEmail.toLowerCase(),
      cc: mode === 'replyAll' ? [...new Set(others)].join(', ') : '',
      bcc: '',
      showCc: mode === 'replyAll',
      subject: mode === 'forward'
        ? (detail.thread.subject.toLowerCase().startsWith('fwd:') ? detail.thread.subject : `Fwd: ${detail.thread.subject}`)
        : (detail.thread.subject.toLowerCase().startsWith('re:') ? detail.thread.subject : `Re: ${detail.thread.subject}`),
      bodyHtml: `<p></p>${quoteHtml}`,
      attachments: [],
    });
  };

  const openDraft = async (message: MessageView) => {
    try {
      const attachments = await Promise.all(message.attachments.map((attachment) => attachmentToComposer(message.id, attachment)));
      openComposer({
        mode: 'new',
        threadId: detail?.thread.id,
        draftId: message.id,
        to: message.to.map((entry) => entry.email).join(', '),
        cc: message.cc.map((entry) => entry.email).join(', '),
        bcc: message.bcc.map((entry) => entry.email).join(', '),
        showCc: message.cc.length > 0 || message.bcc.length > 0,
        subject: message.subject,
        bodyHtml: message.bodyHtml ?? `<p>${escapeHtml(message.bodyText).replaceAll('\n', '<br />')}</p>`,
        attachments,
      });
    } catch {
      setError('An attachment could not be loaded into the composer.');
    }
  };

  const submitComposer = async (saveAsDraft: boolean) => {
    if (!composer) return;
    const editor = editorRef.current;
    const bodyHtml = editor ? editor.innerHTML : composer.bodyHtml;
    const to = splitRecipients(composer.to);
    if (!saveAsDraft && to.length === 0) {
      setComposerError('Add at least one recipient before sending.');
      return;
    }
    if (!saveAsDraft && !composer.subject.trim()) {
      setComposerError('Add a subject before sending.');
      return;
    }
    const plain = editor?.innerText.trim() ?? '';
    if (!saveAsDraft && !plain && composer.attachments.length === 0) {
      setComposerError('Write a message before sending.');
      return;
    }
    setSending(true);
    setComposerError('');
    try {
      const payload = {
        clientToken: `t_${crypto.randomUUID().replaceAll('-', '')}`,
        mode: composer.mode,
        threadId: composer.threadId,
        draftId: composer.draftId,
        to,
        cc: splitRecipients(composer.cc),
        bcc: splitRecipients(composer.bcc),
        subject: composer.subject.trim() || '(no subject)',
        bodyHtml,
        attachments: composer.attachments,
        saveAsDraft,
      };
      const result = await msgApi<{ threadId: string; draft?: boolean }>('/api/admin/messages/send', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setComposer(null);
      setFlash(saveAsDraft ? 'Draft saved to the Messages & Email Center.' : 'Message queued — it will be delivered over the configured SMTP server.');
      await refreshAll();
      setSelectedThreadId(result.threadId);
    } catch (err) {
      setComposerError(err instanceof MessagesApiError ? err.message : 'The message could not be queued.');
    } finally {
      setSending(false);
    }
  };

  const addComposerFiles = async (files: FileList | null) => {
    if (!files || !composer) return;
    try {
      const converted = await Promise.all(Array.from(files).map(fileToComposerAttachment));
      setComposer({ ...composer, attachments: [...composer.attachments, ...converted].slice(0, 10) });
    } catch {
      setComposerError('A selected file could not be read.');
    }
  };

  const execEditorCommand = (command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
  };

  // ---------------------------------------------------------------------
  // Message actions
  // ---------------------------------------------------------------------

  const patchMessage = async (messageId: string, body: unknown) => {
    try {
      await msgApi(`/api/admin/messages/messages/${messageId}`, { method: 'PATCH', body: JSON.stringify(body) });
      if (selectedThreadId) await loadDetail(selectedThreadId);
      await loadThreads(folder, query);
    } catch (err) { fail(err); }
  };

  const moveThread = async (target: string) => {
    if (!detail) return;
    try {
      await msgApi(`/api/admin/messages/threads/${detail.thread.id}/folder`, { method: 'PATCH', body: JSON.stringify({ folder: target }) });
      setFlash(target === 'TRASH' ? 'Conversation moved to trash.' : target === 'ARCHIVED' ? 'Conversation archived.' : 'Conversation updated.');
      setSelectedThreadId(null);
      setDetail(null);
      await loadThreads(folder, query);
      await loadBootstrap();
    } catch (err) { fail(err); }
  };

  const updateThread = async (body: { status?: string; assignedToId?: string | null }) => {
    if (!detail) return;
    try {
      await msgApi(`/api/admin/messages/threads/${detail.thread.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      await loadDetail(detail.thread.id);
      await loadThreads(folder, query);
      if (body.assignedToId !== undefined) setFlash('Assignment updated.');
      if (body.status !== undefined) setFlash('Workflow status updated.');
    } catch (err) { fail(err); }
  };

  const addNote = async (messageId: string) => {
    const body = (noteDrafts[messageId] ?? '').trim();
    if (!body) return;
    try {
      await msgApi(`/api/admin/messages/messages/${messageId}/notes`, { method: 'POST', body: JSON.stringify({ body }) });
      setNoteDrafts((current) => ({ ...current, [messageId]: '' }));
      if (selectedThreadId) await loadDetail(selectedThreadId);
      setFlash('Internal note added. Notes are never emailed to recipients.');
    } catch (err) { fail(err); }
  };

  const retryMessage = async (messageId: string) => {
    try {
      await msgApi(`/api/admin/messages/messages/${messageId}/retry`, { method: 'POST', body: JSON.stringify({}) });
      setFlash('Message re-queued for delivery.');
      if (selectedThreadId) await loadDetail(selectedThreadId);
    } catch (err) { fail(err); }
  };

  const deleteDraft = async (messageId: string) => {
    try {
      await msgApi(`/api/admin/messages/messages/${messageId}`, { method: 'DELETE' });
      setFlash('Draft deleted.');
      setSelectedThreadId(null);
      await loadThreads(folder, query);
      await loadBootstrap();
    } catch (err) { fail(err); }
  };

  const syncNow = async () => {
    try {
      const payload = await msgApi<{ results: { address: string; imported: number; skipped: number; error?: string }[] }>('/api/admin/messages/sync', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const imported = payload.results.reduce((sum, result) => sum + result.imported, 0);
      const failed = payload.results.filter((result) => result.error);
      setFlash(failed.length
        ? `Synchronization finished: ${imported} imported, ${failed.length} mailbox error(s) — see Email Accounts.`
        : `Synchronization finished: ${imported} new message(s) imported.`);
      await refreshAll();
    } catch (err) { fail(err); }
  };

  const bootstrapPayload = bootstrap;
  composerSignatureRef.current = bootstrapPayload?.signature ?? '';

  // ---------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------

  if (!bootstrap) {
    return (
      <section className="dashboard-panel msg-center msg-center-loading">
        <p className="dashboard-section-kicker">MESSAGES & EMAIL CENTER</p>
        <h2>{error ? 'Messages are unavailable' : 'Loading the mailbox…'}</h2>
        {error && <p className="dashboard-form-error" role="alert">{error}</p>}
        {!error && <p className="admin-subtitle">Connecting to the EVFC message store.</p>}
        {!error && <button className="dashboard-quiet-button" type="button" onClick={() => void loadBootstrap()}><RefreshCw size={14} /> Retry</button>}
      </section>
    );
  }

  const selectedDraft = detail?.messages.find((message) => message.direction === 'DRAFT') ?? null;
  const activeCapabilities = bootstrap.capabilities;
  const scopeNote = activeCapabilities.scope && activeCapabilities.scope.length > 0
    ? `Your role only sees ${activeCapabilities.scope.map(displayStatus).join(' and ')} conversations plus anything assigned to you.`
    : null;

  return (
    <div className="msg-center">
      <div className="msg-topbar">
        <div className="msg-tabs" role="tablist" aria-label="Messages sections">
          <button type="button" className={`msg-tab${tab === 'inbox' ? ' active' : ''}`} onClick={() => setTab('inbox')}><Inbox size={15} /> Inbox</button>
          {canSettings && <button type="button" className={`msg-tab${tab === 'accounts' ? ' active' : ''}`} onClick={() => setTab('accounts')}><Mail size={15} /> Email accounts</button>}
          <button type="button" className={`msg-tab${tab === 'templates' ? ' active' : ''}`} onClick={() => setTab('templates')}><FileText size={15} /> Templates</button>
          {canManage && <button type="button" className={`msg-tab${tab === 'settings' ? ' active' : ''}`} onClick={() => setTab('settings')}><Settings size={15} /> Settings</button>}
        </div>
        <div className="msg-topbar-actions">
          {canManage && tab === 'inbox' && <button type="button" className="dashboard-quiet-button" onClick={() => void syncNow()}><RefreshCw size={14} /> Sync mail</button>}
          {canSend && <button type="button" className="dashboard-button dashboard-button-primary" onClick={startNew}><Pencil size={14} /> Compose</button>}
        </div>
      </div>

      {error && <div className="msg-banner msg-banner-error" role="alert"><AlertTriangle size={15} /> {error} <button type="button" onClick={() => setError('')} aria-label="Dismiss"><X size={14} /></button></div>}
      {scopeNote && tab === 'inbox' && <div className="msg-banner msg-banner-info"><ShieldCheck size={15} /> {scopeNote}</div>}

      {tab === 'inbox' && (
        <div className={`msg-layout${selectedThreadId ? ' has-selection' : ''}`}>
          <nav className="msg-folders" aria-label="Mailbox folders">
            {FOLDERS.map((entry) => (
              <button
                key={entry.key}
                type="button"
                className={`msg-folder${folder === entry.key ? ' active' : ''}`}
                onClick={() => { setFolder(entry.key); setSelectedThreadId(null); }}
              >
                <span>{entry.label}</span>
                <span className="msg-folder-count">{counts[entry.key] ?? 0}</span>
              </button>
            ))}
          </nav>

          <div className="msg-list-pane">
            <div className="msg-list-search">
              <input
                type="search"
                placeholder="Search subject, sender, content…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Search messages"
              />
              <span className="msg-list-total">{total} conversation{total === 1 ? '' : 's'}</span>
            </div>
            <div className="msg-list" aria-busy={listLoading}>
              {threads.length === 0 && !listLoading && (
                <div className="msg-empty"><Inbox size={22} /><h3>No conversations here</h3><p>Messages matching this folder will appear here.</p></div>
              )}
              {threads.map((thread) => (
                <button
                  key={thread.id}
                  type="button"
                  className={`msg-row${selectedThreadId === thread.id ? ' active' : ''}${thread.unreadCount > 0 ? ' unread' : ''}`}
                  onClick={() => setSelectedThreadId(thread.id)}
                >
                  <span className="msg-row-indicators">
                    <span className={`msg-dot${thread.unreadCount > 0 ? ' on' : ''}`} aria-hidden="true" />
                    {thread.starred && <Star size={12} className="msg-row-star" fill="currentColor" />}
                  </span>
                  <span className="msg-row-main">
                    <span className="msg-row-top">
                      <span className="msg-row-from">{thread.preview?.direction === 'OUTBOUND' ? 'You' : thread.preview?.fromName || thread.preview?.fromEmail || thread.contactEmail || 'Unknown sender'}</span>
                      <span className="msg-row-date">{formatDate(thread.lastMessageAt)}</span>
                    </span>
                    <span className="msg-row-subject">{thread.subject || '(no subject)'}</span>
                    <span className="msg-row-preview">
                      {thread.hasAttachment && <Paperclip size={11} aria-label="Has attachments" />}
                      {thread.source !== 'IMAP' && <span className="msg-chip">{sourceLabel(thread.source)}</span>}
                      {thread.unreadCount > 0 && <span className="msg-chip msg-chip-unread">{thread.unreadCount} new</span>}
                      {thread.preview?.bodyText}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="msg-read-pane">
            {!detail && (
              <div className="msg-empty"><MessageSquare size={22} /><h3>Select a conversation</h3><p>Read, reply, assign and annotate messages from one place.</p></div>
            )}
            {detailLoading && !detail && <div className="msg-empty"><RefreshCw size={22} className="msg-spin" /><h3>Loading conversation…</h3></div>}
            {detail && (
              <div className="msg-thread">
                <div className="msg-thread-header">
                  <button type="button" className="msg-back" onClick={() => { setSelectedThreadId(null); }} aria-label="Back to list"><ArrowLeft size={16} /></button>
                  <div className="msg-thread-heading">
                    <h3>{detail.thread.subject}</h3>
                    <p>
                      <span className="msg-chip">{sourceLabel(detail.thread.source)}</span>
                      {detail.thread.contactEmail && <span className="msg-thread-contact">{detail.thread.contactEmail}</span>}
                    </p>
                  </div>
                  <div className="msg-thread-actions">
                    <select
                      aria-label="Workflow status"
                      value={detail.thread.status}
                      onChange={(event) => void updateThread({ status: event.target.value })}
                      className="msg-select"
                    >
                      {WORKFLOW_STATUSES.map((status) => <option key={status} value={status}>{displayStatus(status)}</option>)}
                    </select>
                    <select
                      aria-label="Assign conversation"
                      value={detail.thread.assignedTo?.id ?? ''}
                      onChange={(event) => void updateThread({ assignedToId: event.target.value || null })}
                      className="msg-select"
                    >
                      <option value="">Unassigned</option>
                      <option value={user.id}>Assign to me</option>
                      {canManage && activeCapabilities.staff.filter((member) => member.id !== user.id).map((member) => (
                        <option key={member.id} value={member.id}>{member.fullName}</option>
                      ))}
                    </select>
                    <button type="button" className="dashboard-quiet-button" onClick={() => void moveThread('ARCHIVED')} title="Archive"><Archive size={14} /></button>
                    <button type="button" className="dashboard-quiet-button" onClick={() => void moveThread('SPAM')} title="Mark as spam"><AlertTriangle size={14} /></button>
                    <button type="button" className="dashboard-quiet-button" onClick={() => void moveThread('TRASH')} title="Move to trash"><Trash2 size={14} /></button>
                  </div>
                </div>

                {canSend && (
                  <div className="msg-thread-reply-bar">
                    <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => startFromMessage('reply')}><Reply size={14} /> Reply</button>
                    <button type="button" className="dashboard-button" onClick={() => startFromMessage('replyAll')}><Users size={14} /> Reply all</button>
                    <button type="button" className="dashboard-button" onClick={() => startFromMessage('forward')}><Forward size={14} /> Forward</button>
                  </div>
                )}

                <div className="msg-messages">
                  {detail.messages.map((message) => (
                    <article key={message.id} className={`msg-message${message.direction === 'OUTBOUND' ? ' outbound' : ''}${message.direction === 'DRAFT' ? ' draft' : ''}`}>
                      <header className="msg-message-head">
                        <div>
                          <strong>{message.direction === 'OUTBOUND' ? 'You' : message.fromName || message.fromEmail}</strong>
                          <span className="msg-message-email">{message.fromEmail}</span>
                          <span className="msg-message-meta">
                            to {message.to.map((entry) => entry.email).join(', ') || '—'}
                            {message.cc.length > 0 && <> · cc {message.cc.map((entry) => entry.email).join(', ')}</>}
                          </span>
                        </div>
                        <div className="msg-message-side">
                          <span title={formatFullDate(message.externalAt ?? message.receivedAt)}>{formatDate(message.externalAt ?? message.receivedAt)}</span>
                          <button type="button" className={`msg-star${message.starred ? ' on' : ''}`} onClick={() => void patchMessage(message.id, { starred: !message.starred })} aria-label={message.starred ? 'Unstar' : 'Star'}>
                            <Star size={15} fill={message.starred ? 'currentColor' : 'none'} />
                          </button>
                          <button type="button" className="msg-star" onClick={() => void patchMessage(message.id, { read: !message.readAt })} aria-label={message.readAt ? 'Mark unread' : 'Mark read'}>
                            <Mail size={15} />
                          </button>
                        </div>
                      </header>

                      {message.sendState === 'FAILED' && (
                        <div className="msg-banner msg-banner-error">
                          <AlertTriangle size={15} />
                          Delivery failed{message.attempts > 0 ? ` after ${message.attempts} attempt${message.attempts === 1 ? '' : 's'}` : ''}: {message.lastSendError || 'unknown error'}
                          <button type="button" className="dashboard-quiet-button" onClick={() => void retryMessage(message.id)}>Retry now</button>
                        </div>
                      )}
                      {message.sendState === 'QUEUED' && <div className="msg-banner msg-banner-info"><Send size={14} /> Queued for delivery over SMTP…</div>}
                      {message.sendState === 'SENDING' && <div className="msg-banner msg-banner-info"><RefreshCw size={14} className="msg-spin" /> Sending…</div>}

                      {message.direction === 'DRAFT' ? (
                        <div className="msg-draft-box">
                          <p className="msg-draft-label">Draft — not sent</p>
                          <div className="msg-body" dangerouslySetInnerHTML={{ __html: message.bodyHtml ?? `<p>${escapeHtml(message.bodyText).replaceAll('\n', '<br />')}</p>` }} />
                          <div className="msg-draft-actions">
                            {canSend && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void openDraft(message)}><Pencil size={14} /> Continue editing</button>}
                            <button type="button" className="dashboard-button" onClick={() => void deleteDraft(message.id)}><Trash2 size={14} /> Delete draft</button>
                          </div>
                        </div>
                      ) : message.bodyHtml ? (
                        <div className="msg-body" dangerouslySetInnerHTML={{ __html: message.bodyHtml }} />
                      ) : (
                        <pre className="msg-body-text">{message.bodyText}</pre>
                      )}

                      {message.attachments.length > 0 && (
                        <div className="msg-attachments">
                          {message.attachments.map((attachment) => (
                            <a
                              key={attachment.id}
                              className="msg-attachment"
                              href={`/api/admin/messages/messages/${message.id}/attachments/${attachment.id}`}
                              download={attachment.filename}
                            >
                              <Paperclip size={13} /> {attachment.filename}
                              <span>{Math.max(1, Math.round(attachment.sizeBytes / 1024))} KB</span>
                            </a>
                          ))}
                        </div>
                      )}

                      <div className="msg-notes">
                        {message.notes.map((note) => (
                          <div key={note.id} className="msg-note">
                            <StickyNote size={13} />
                            <div>
                              <p>{note.body}</p>
                              <span>{note.author?.fullName ?? 'Staff'} · {formatDate(note.createdAt)}</span>
                            </div>
                          </div>
                        ))}
                        {canSend && (
                          <form
                            className="msg-note-form"
                            onSubmit={(event) => { event.preventDefault(); void addNote(message.id); }}
                          >
                            <input
                              type="text"
                              placeholder="Add an internal note (never emailed)…"
                              value={noteDrafts[message.id] ?? ''}
                              onChange={(event) => setNoteDrafts((current) => ({ ...current, [message.id]: event.target.value }))}
                              maxLength={10_000}
                            />
                            <button type="submit" className="dashboard-quiet-button" disabled={!(noteDrafts[message.id] ?? '').trim()}><StickyNote size={14} /> Add note</button>
                          </form>
                        )}
                      </div>
                    </article>
                  ))}
                </div>

                {selectedDraft && canSend && (
                  <div className="msg-banner msg-banner-info">
                    <Pencil size={15} /> This conversation has an unsent draft.
                    <button type="button" className="dashboard-quiet-button" onClick={() => void openDraft(selectedDraft)}>Open draft</button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'accounts' && canSettings && (
        <AccountsView
          accounts={bootstrap.accounts}
          defaultAccountId={bootstrap.defaultAccountId}
          onChanged={refreshAll}
          setFlash={setFlash}
          onError={fail}
        />
      )}

      {tab === 'templates' && (
        <TemplatesView
          templates={templates}
          setTemplates={setTemplates}
          canEdit={canTemplates}
          canUse={canSend}
          setFlash={setFlash}
          onError={fail}
          onInsert={(template) => { setTab('inbox'); insertTemplateWith(template); }}
        />
      )}

      {tab === 'settings' && canManage && (
        <SettingsView
          bootstrap={bootstrap}
          logs={logs}
          setLogs={setLogs}
          canSettings={canSettings}
          setFlash={setFlash}
          onError={fail}
          onChanged={refreshAll}
        />
      )}

      {composer && (
        <Composer
          state={composer}
          setState={setComposer}
          editorRef={editorRef}
          error={composerError}
          sending={sending}
          accounts={bootstrap.accounts}
          defaultAccountId={bootstrap.defaultAccountId}
          templates={templates}
          onAddFiles={addComposerFiles}
          onSubmit={submitComposer}
          onExec={execEditorCommand}
          onError={setComposerError}
        />
      )}
    </div>
  );

  function insertTemplateWith(template: EmailTemplate) {
    const signature = bootstrapPayload?.signature ?? '';
    const variables: Record<string, string> = { signature, subject: detail?.thread.subject ?? '', senderName: user.fullName.split(' ')[0] ?? user.fullName, responseBody: '' };
    const fill = (text: string) => text.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_match, key: string) => variables[key] ?? '');
    openComposer({
      mode: 'new',
      to: detail?.thread.contactEmail ?? '',
      cc: '',
      bcc: '',
      showCc: false,
      subject: fill(template.subject),
      bodyHtml: `<p>${escapeHtml(fill(template.bodyText)).replaceAll('\n', '<br />')}</p>`,
      attachments: [],
    });
  }
}

// ---------------------------------------------------------------------------
// Composer overlay
// ---------------------------------------------------------------------------

function Composer({
  state, setState, editorRef, error, sending, accounts, defaultAccountId, templates, onAddFiles, onSubmit, onExec, onError,
}: {
  state: ComposerState;
  setState: (value: ComposerState | null) => void;
  editorRef: MutableRefObject<HTMLDivElement | null>;
  error: string;
  sending: boolean;
  accounts: AccountSummary[];
  defaultAccountId: string | null;
  templates: EmailTemplate[];
  onAddFiles: (files: FileList | null) => Promise<void>;
  onSubmit: (saveAsDraft: boolean) => Promise<void>;
  onExec: (command: string, value?: string) => void;
  onError: (message: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [accountId, setAccountId] = useState(defaultAccountId ?? '');
  const [templateId, setTemplateId] = useState('');

  const enabledAccounts = accounts.filter((account) => account.enabled);

  const applyTemplate = (id: string) => {
    setTemplateId(id);
    const template = templates.find((item) => item.id === id);
    if (!template) return;
    const signature = 'Elegant Vision Foundation & Charity (EVFC)\nHumanity. Compassion. Hope.';
    const variables: Record<string, string> = { signature, subject: state.subject, senderName: '', responseBody: '' };
    const fill = (text: string) => text.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_match, key: string) => variables[key] ?? '');
    onError('');
    setState({ ...state, subject: state.subject || fill(template.subject), bodyHtml: `<p>${escapeHtml(fill(template.bodyText)).replaceAll('\n', '<br />')}</p>` });
  };

  return (
    <div className="msg-composer-overlay" role="dialog" aria-modal="true" aria-label="Message composer">
      <div className="msg-composer">
        <header className="msg-composer-head">
          <h3>
            {state.draftId ? 'Edit draft' : state.mode === 'new' ? 'New message' : state.mode === 'forward' ? 'Forward message' : state.mode === 'replyAll' ? 'Reply to all' : 'Reply'}
          </h3>
          <button type="button" className="msg-star" onClick={() => setState(null)} aria-label="Close composer"><X size={17} /></button>
        </header>

        <div className="msg-composer-fields">
          <label>
            <span>From</span>
            <select value={accountId} onChange={(event) => setAccountId(event.target.value)} aria-label="Sending mailbox">
              {enabledAccounts.length === 0 && <option value="">Default (environment SMTP)</option>}
              {enabledAccounts.map((account) => <option key={account.id} value={account.id}>{account.displayName} — {account.address}</option>)}
            </select>
          </label>
          <label>
            <span>To</span>
            <input type="text" value={state.to} onChange={(event) => setState({ ...state, to: event.target.value })} placeholder="recipient@example.org, another@example.org" />
          </label>
          {state.showCc && (
            <label>
              <span>Cc</span>
              <input type="text" value={state.cc} onChange={(event) => setState({ ...state, cc: event.target.value })} placeholder="Copy recipients" />
            </label>
          )}
          {state.showCc && (
            <label>
              <span>Bcc</span>
              <input type="text" value={state.bcc} onChange={(event) => setState({ ...state, bcc: event.target.value })} placeholder="Blind copy recipients" />
            </label>
          )}
          <label>
            <span>Subject</span>
            <input type="text" value={state.subject} onChange={(event) => setState({ ...state, subject: event.target.value })} maxLength={500} placeholder="Subject" />
          </label>
        </div>

        <div className="msg-composer-toolbar">
          <button type="button" onClick={() => onExec('bold')} title="Bold"><Bold size={15} /></button>
          <button type="button" onClick={() => onExec('italic')} title="Italic"><Italic size={15} /></button>
          <button type="button" onClick={() => onExec('underline')} title="Underline"><Underline size={15} /></button>
          <button type="button" onClick={() => onExec('insertUnorderedList')} title="Bulleted list"><List size={15} /></button>
          <button
            type="button"
            title="Insert link"
            onClick={() => {
              const url = window.prompt('Link address (https://…)');
              if (url && /^https?:\/\//i.test(url)) onExec('createLink', url);
            }}
          >
            <Link2 size={15} />
          </button>
          <span className="msg-toolbar-sep" />
          {!state.showCc && <button type="button" onClick={() => setState({ ...state, showCc: true })}>Cc / Bcc</button>}
          <select value={templateId} onChange={(event) => applyTemplate(event.target.value)} aria-label="Insert template" className="msg-select">
            <option value="">Insert template…</option>
            {templates.filter((template) => template.enabled).map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
          </select>
        </div>

        <div
          ref={editorRef}
          className="msg-composer-editor"
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Message body"
          data-placeholder="Write your message…"
          dangerouslySetInnerHTML={{ __html: state.bodyHtml }}
          onInput={() => undefined}
        />

        {state.attachments.length > 0 && (
          <div className="msg-composer-attachments">
            {state.attachments.map((attachment, index) => (
              <span key={`${attachment.filename}-${index}`} className="msg-attachment">
                <Paperclip size={13} /> {attachment.filename}
                <button type="button" onClick={() => setState({ ...state, attachments: state.attachments.filter((_, position) => position !== index) })} aria-label={`Remove ${attachment.filename}`}>
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        {error && <p className="dashboard-form-error" role="alert">{error}</p>}

        <footer className="msg-composer-foot">
          <div>
            <button type="button" className="dashboard-button" onClick={() => fileInputRef.current?.click()}><Paperclip size={14} /> Attach</button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              onChange={(event) => { void onAddFiles(event.target.files); event.target.value = ''; }}
            />
          </div>
          <div className="msg-composer-send">
            <button type="button" className="dashboard-button" onClick={() => void onSubmit(true)} disabled={sending}>Save draft</button>
            <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void onSubmit(false)} disabled={sending}>
              <Send size={14} /> {sending ? 'Queuing…' : 'Send'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Email accounts & mailboxes (Super Admin)
// ---------------------------------------------------------------------------

type AccountFormState = {
  id?: string;
  address: string;
  displayName: string;
  department: string;
  enabled: boolean;
  isDefault: boolean;
  fromName: string;
  replyTo: string;
  smtpHost: string;
  smtpPort: number;
  smtpEncryption: 'SSL' | 'STARTTLS' | 'NONE';
  smtpUsername: string;
  smtpPassword: string;
  smtpTimeoutSec: number;
  imapEnabled: boolean;
  imapHost: string;
  imapPort: number;
  imapEncryption: 'SSL' | 'STARTTLS' | 'NONE';
  imapUsername: string;
  imapPassword: string;
  imapFolder: string;
};

const emptyAccountForm: AccountFormState = {
  address: '', displayName: '', department: '', enabled: true, isDefault: false, fromName: '', replyTo: '',
  smtpHost: '', smtpPort: 465, smtpEncryption: 'SSL', smtpUsername: '', smtpPassword: '', smtpTimeoutSec: 30,
  imapEnabled: false, imapHost: '', imapPort: 993, imapEncryption: 'SSL', imapUsername: '', imapPassword: '', imapFolder: 'INBOX',
};

function accountToForm(account: AccountSummary): AccountFormState {
  return {
    id: account.id,
    address: account.address,
    displayName: account.displayName,
    department: account.department ?? '',
    enabled: account.enabled,
    isDefault: account.isDefault,
    fromName: account.fromName ?? '',
    replyTo: account.replyTo ?? '',
    smtpHost: account.smtpHost ?? '',
    smtpPort: account.smtpPort ?? 465,
    smtpEncryption: account.smtpEncryption ?? 'SSL',
    smtpUsername: account.smtpUsername ?? '',
    smtpPassword: '',
    smtpTimeoutSec: account.smtpTimeoutSec ?? 30,
    imapEnabled: account.imapEnabled ?? false,
    imapHost: account.imapHost ?? '',
    imapPort: account.imapPort ?? 993,
    imapEncryption: account.imapEncryption ?? 'SSL',
    imapUsername: account.imapUsername ?? '',
    imapPassword: '',
    imapFolder: account.imapFolder ?? 'INBOX',
  };
}

function accountPayload(form: AccountFormState) {
  return {
    address: form.address.trim().toLowerCase(),
    displayName: form.displayName.trim(),
    department: form.department.trim() || null,
    enabled: form.enabled,
    isDefault: form.isDefault,
    fromName: form.fromName.trim() || null,
    replyTo: form.replyTo.trim() || null,
    smtp: {
      host: form.smtpHost.trim(),
      port: Number(form.smtpPort),
      encryption: form.smtpEncryption,
      username: form.smtpUsername.trim() || null,
      password: form.smtpPassword || null,
      timeoutSec: Number(form.smtpTimeoutSec),
    },
    imap: {
      enabled: form.imapEnabled,
      host: form.imapHost.trim() || null,
      port: form.imapEnabled ? Number(form.imapPort) : null,
      encryption: form.imapEncryption,
      username: form.imapUsername.trim() || null,
      password: form.imapPassword || null,
      folder: form.imapFolder.trim() || 'INBOX',
    },
  };
}

function AccountsView({
  accounts, defaultAccountId, onChanged, setFlash, onError,
}: {
  accounts: AccountSummary[];
  defaultAccountId: string | null;
  onChanged: () => Promise<unknown>;
  setFlash: (message: string) => void;
  onError: (error: unknown) => void;
}) {
  const [form, setForm] = useState<AccountFormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [testResult, setTestResult] = useState('');
  const [testing, setTesting] = useState('');

  const save = async () => {
    if (!form) return;
    setBusy(true);
    try {
      const payload = accountPayload(form);
      if (form.id) {
        await msgApi(`/api/admin/messages/accounts/${form.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        setFlash('Mailbox account updated. Secrets stay encrypted on the server.');
      } else {
        await msgApi('/api/admin/messages/accounts', { method: 'POST', body: JSON.stringify(payload) });
        setFlash('Mailbox account created.');
      }
      setForm(null);
      await onChanged();
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  };

  const test = async (kind: 'smtp' | 'imap') => {
    if (!form) return;
    setTesting(kind);
    setTestResult('');
    try {
      await msgApi('/api/admin/messages/accounts/test', {
        method: 'POST',
        body: JSON.stringify({ kind, id: form.id, config: accountPayload(form) }),
      });
      setTestResult(`${kind.toUpperCase()} connection succeeded${kind === 'imap' ? ' — mailbox opened' : ''}.`);
    } catch (err) {
      setTestResult(err instanceof MessagesApiError ? `${kind.toUpperCase()} failed: ${err.message}` : 'Test failed.');
    } finally {
      setTesting('');
    }
  };

  const remove = async (account: AccountSummary) => {
    if (!window.confirm(`Remove the mailbox ${account.address}? Existing conversations are kept.`)) return;
    try {
      await msgApi(`/api/admin/messages/accounts/${account.id}`, { method: 'DELETE' });
      setFlash('Mailbox account removed.');
      await onChanged();
    } catch (err) { onError(err); }
  };

  return (
    <div className="msg-accounts">
      <div className="msg-section-head">
        <div>
          <p className="dashboard-section-kicker">EMAIL ACCOUNTS & MAILBOXES</p>
          <h2>cPanel / VPS mailboxes</h2>
          <p className="admin-subtitle">Configure one mailbox per EVFC address. SMTP sends dashboard replies; IMAP pulls messages sent straight to the address into this inbox. Passwords are encrypted and never shown again.</p>
        </div>
        {!form && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => setForm({ ...emptyAccountForm })}><Plus size={15} /> Add mailbox</button>}
      </div>

      {testResult && <div className="msg-banner msg-banner-info"><Check size={15} /> {testResult}</div>}

      {!form && (
        <div className="dashboard-table-wrap">
          <table className="dashboard-table">
            <thead>
              <tr><th>Mailbox</th><th>Department</th><th>SMTP</th><th>IMAP sync</th><th>Last test</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {accounts.length === 0 && <tr><td colSpan={6} className="dashboard-table-empty">No mailbox accounts yet. Add the first EVFC address to start sending and receiving.</td></tr>}
              {accounts.map((account) => (
                <tr key={account.id}>
                  <td>
                    <strong>{account.displayName}</strong>
                    <small className="dashboard-cell-sub">{account.address}</small>
                    {account.isDefault && <span className="msg-chip msg-chip-unread">Default</span>}
                    {!account.enabled && <span className="msg-chip">Disabled</span>}
                  </td>
                  <td>{account.department || '—'}</td>
                  <td><small>{account.smtpHost}:{account.smtpPort} · {account.smtpEncryption}</small></td>
                  <td>
                    {account.imapEnabled
                      ? <small>{account.lastSyncAt ? `Synced ${formatDate(account.lastSyncAt)}` : 'Never synced'}{account.lastSyncError ? <span className="msg-error-text"> · error</span> : null}</small>
                      : <small>Off</small>}
                  </td>
                  <td><small>{account.lastTestAt ? formatDate(account.lastTestAt) : '—'}{account.lastTestError ? <span className="msg-error-text"> · {account.lastTestError.slice(0, 60)}</span> : null}</small></td>
                  <td className="msg-row-actions">
                    <button type="button" className="dashboard-quiet-button" onClick={() => { setForm(accountToForm(account)); setTestResult(''); }}><Pencil size={14} /> Edit</button>
                    <button type="button" className="dashboard-quiet-button" onClick={() => void remove(account)}><Trash2 size={14} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {form && (
        <form
          className="msg-account-form"
          onSubmit={(event: FormEvent) => { event.preventDefault(); void save(); }}
        >
          <div className="msg-form-grid">
            <label>Display name<input required maxLength={160} value={form.displayName} onChange={(event) => setForm({ ...form, displayName: event.target.value })} placeholder="EVFC Information" /></label>
            <label>Email address<input required type="email" maxLength={254} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} placeholder="info@your-evfc-domain.org" /></label>
            <label>Department<input maxLength={120} value={form.department} onChange={(event) => setForm({ ...form, department: event.target.value })} placeholder="General Administration" /></label>
            <label>Reply-to address<input type="email" maxLength={254} value={form.replyTo} onChange={(event) => setForm({ ...form, replyTo: event.target.value })} placeholder="Optional" /></label>
            <label>From display name<input maxLength={160} value={form.fromName} onChange={(event) => setForm({ ...form, fromName: event.target.value })} placeholder="Elegant Vision Foundation & Charity" /></label>
            <div className="msg-form-flags">
              <label className="msg-check"><input type="checkbox" checked={form.enabled} onChange={(event) => setForm({ ...form, enabled: event.target.checked })} /> Enabled</label>
              <label className="msg-check"><input type="checkbox" checked={form.isDefault} onChange={(event) => setForm({ ...form, isDefault: event.target.checked })} /> Default sender</label>
            </div>
          </div>

          <h4>SMTP — outgoing mail</h4>
          <div className="msg-form-grid">
            <label>Host<input required value={form.smtpHost} onChange={(event) => setForm({ ...form, smtpHost: event.target.value })} placeholder="mail.your-evfc-domain.org" /></label>
            <label>Port<input required type="number" min={1} max={65535} value={form.smtpPort} onChange={(event) => setForm({ ...form, smtpPort: Number(event.target.value) })} /></label>
            <label>Encryption
              <select value={form.smtpEncryption} onChange={(event) => setForm({ ...form, smtpEncryption: event.target.value as AccountFormState['smtpEncryption'] })}>
                <option value="SSL">SSL/TLS (port 465)</option>
                <option value="STARTTLS">STARTTLS (port 587)</option>
                <option value="NONE">None (local/dev only)</option>
              </select>
            </label>
            <label>Username<input value={form.smtpUsername} onChange={(event) => setForm({ ...form, smtpUsername: event.target.value })} placeholder="Usually the full address" /></label>
            <label>Password<input type="password" autoComplete="new-password" value={form.smtpPassword} onChange={(event) => setForm({ ...form, smtpPassword: event.target.value })} placeholder="•••••••• (leave blank to keep)" /></label>
            <label>Timeout (seconds)<input type="number" min={5} max={120} value={form.smtpTimeoutSec} onChange={(event) => setForm({ ...form, smtpTimeoutSec: Number(event.target.value) })} /></label>
          </div>

          <h4>IMAP — incoming mail</h4>
          <div className="msg-form-grid">
            <label className="msg-check msg-check-wide"><input type="checkbox" checked={form.imapEnabled} onChange={(event) => setForm({ ...form, imapEnabled: event.target.checked })} /> Synchronize this mailbox (pulls mail sent straight to the address into the inbox)</label>
            <label>IMAP host<input value={form.imapHost} onChange={(event) => setForm({ ...form, imapHost: event.target.value })} placeholder="mail.your-evfc-domain.org" disabled={!form.imapEnabled} /></label>
            <label>IMAP port<input type="number" min={1} max={65535} value={form.imapPort} onChange={(event) => setForm({ ...form, imapPort: Number(event.target.value) })} disabled={!form.imapEnabled} /></label>
            <label>Encryption
              <select value={form.imapEncryption} onChange={(event) => setForm({ ...form, imapEncryption: event.target.value as AccountFormState['imapEncryption'] })} disabled={!form.imapEnabled}>
                <option value="SSL">SSL/TLS (port 993)</option>
                <option value="STARTTLS">STARTTLS (port 143)</option>
                <option value="NONE">None (local/dev only)</option>
              </select>
            </label>
            <label>Username<input value={form.imapUsername} onChange={(event) => setForm({ ...form, imapUsername: event.target.value })} disabled={!form.imapEnabled} /></label>
            <label>Password<input type="password" autoComplete="new-password" value={form.imapPassword} onChange={(event) => setForm({ ...form, imapPassword: event.target.value })} placeholder="•••••••• (leave blank to keep)" disabled={!form.imapEnabled} /></label>
            <label>Folder<input value={form.imapFolder} onChange={(event) => setForm({ ...form, imapFolder: event.target.value })} disabled={!form.imapEnabled} placeholder="INBOX" /></label>
          </div>

          <div className="msg-account-form-actions">
            <button type="submit" className="dashboard-button dashboard-button-primary" disabled={busy}><Check size={15} /> {busy ? 'Saving…' : 'Save mailbox'}</button>
            <button type="button" className="dashboard-button" onClick={() => void test('smtp')} disabled={testing !== ''}>{testing === 'smtp' ? 'Testing…' : 'Test SMTP'}</button>
            <button type="button" className="dashboard-button" onClick={() => void test('imap')} disabled={testing !== '' || !form.imapEnabled}>{testing === 'imap' ? 'Testing…' : 'Test IMAP'}</button>
            <button type="button" className="dashboard-button" onClick={() => { setForm(null); setTestResult(''); }}>Cancel</button>
          </div>
          <p className="msg-form-hint">Deliverability: point SPF, DKIM and DMARC DNS records at your cPanel or VPS mail host before enabling sending. The dashboard records provider acceptance only — it never claims inbox delivery the provider does not report.</p>
        </form>
      )}

      {defaultAccountId && !form && (
        <p className="msg-form-hint">Default sending mailbox: <strong>{accounts.find((account) => account.id === defaultAccountId)?.address ?? '—'}</strong></p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

function TemplatesView({
  templates, setTemplates, canEdit, canUse, setFlash, onError, onInsert,
}: {
  templates: EmailTemplate[];
  setTemplates: (value: EmailTemplate[]) => void;
  canEdit: boolean;
  canUse: boolean;
  setFlash: (message: string) => void;
  onError: (error: unknown) => void;
  onInsert: (template: EmailTemplate) => void;
}) {
  const [editing, setEditing] = useState<EmailTemplate | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const payload = await msgApi<{ templates: EmailTemplate[] }>('/api/admin/messages/templates');
      setTemplates(payload.templates);
    } catch (err) { onError(err); }
  }, [onError, setTemplates]);

  useEffect(() => { void load(); }, [load]);

  const blank: EmailTemplate = { id: '', key: '', name: '', category: 'ACKNOWLEDGEMENT', subject: '', bodyText: '', bodyHtml: null, description: '', enabled: true, updatedAt: new Date().toISOString() };

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      const payload = {
        key: editing.key,
        name: editing.name,
        category: editing.category,
        subject: editing.subject,
        bodyText: editing.bodyText,
        bodyHtml: editing.bodyHtml,
        description: editing.description,
        enabled: editing.enabled,
      };
      if (creating) await msgApi('/api/admin/messages/templates', { method: 'POST', body: JSON.stringify(payload) });
      else await msgApi(`/api/admin/messages/templates/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      setFlash('Template saved.');
      setEditing(null);
      setCreating(false);
      await load();
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (template: EmailTemplate) => {
    if (!window.confirm(`Delete the template “${template.name}”?`)) return;
    try {
      await msgApi(`/api/admin/messages/templates/${template.id}`, { method: 'DELETE' });
      setFlash('Template deleted.');
      await load();
    } catch (err) { onError(err); }
  };

  return (
    <div className="msg-templates">
      <div className="msg-section-head">
        <div>
          <p className="dashboard-section-kicker">EMAIL TEMPLATES</p>
          <h2>Reusable replies & notifications</h2>
          <p className="admin-subtitle">Templates use {'{{variable}}'} placeholders such as {'{{senderName}}'}, {'{{subject}}'} and {'{{signature}}'}. Transactional mail is categorised separately from marketing.</p>
        </div>
        {canEdit && !editing && <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => { setCreating(true); setEditing({ ...blank }); }}><Plus size={15} /> New template</button>}
      </div>

      {!editing && (
        <div className="dashboard-table-wrap">
          <table className="dashboard-table">
            <thead><tr><th>Name</th><th>Key</th><th>Category</th><th>Subject</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {templates.length === 0 && <tr><td colSpan={6} className="dashboard-table-empty">Loading templates…</td></tr>}
              {templates.map((template) => (
                <tr key={template.id}>
                  <td><strong>{template.name}</strong>{template.description && <small className="dashboard-cell-sub">{template.description}</small>}</td>
                  <td><code>{template.key}</code></td>
                  <td><span className="msg-chip">{template.category}</span></td>
                  <td>{template.subject}</td>
                  <td>{template.enabled ? <span className="msg-chip msg-chip-unread">Enabled</span> : <span className="msg-chip">Disabled</span>}</td>
                  <td className="msg-row-actions">
                    {canUse && <button type="button" className="dashboard-quiet-button" onClick={() => onInsert(template)}><Send size={14} /> Use</button>}
                    {canEdit && <button type="button" className="dashboard-quiet-button" onClick={() => { setCreating(false); setEditing(template); }}><Pencil size={14} /> Edit</button>}
                    {canEdit && <button type="button" className="dashboard-quiet-button" onClick={() => void remove(template)}><Trash2 size={14} /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <form className="msg-account-form" onSubmit={(event: FormEvent) => { event.preventDefault(); void save(); }}>
          <div className="msg-form-grid">
            <label>Name<input required maxLength={160} value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} /></label>
            <label>Key<input required disabled={!creating} maxLength={100} value={editing.key} onChange={(event) => setEditing({ ...editing, key: event.target.value.toLowerCase() })} placeholder="contact_acknowledgement" /></label>
            <label>Category
              <select value={editing.category} onChange={(event) => setEditing({ ...editing, category: event.target.value })}>
                <option value="ACKNOWLEDGEMENT">Acknowledgement</option>
                <option value="TRANSACTIONAL">Transactional</option>
                <option value="MARKETING">Marketing</option>
              </select>
            </label>
            <label className="msg-check msg-check-wide"><input type="checkbox" checked={editing.enabled} onChange={(event) => setEditing({ ...editing, enabled: event.target.checked })} /> Enabled</label>
            <label className="msg-form-span">Subject<input required maxLength={500} value={editing.subject} onChange={(event) => setEditing({ ...editing, subject: event.target.value })} /></label>
            <label className="msg-form-span">Body (plain text)<textarea required rows={8} maxLength={200_000} value={editing.bodyText} onChange={(event) => setEditing({ ...editing, bodyText: event.target.value })} /></label>
            <label className="msg-form-span">Body (HTML, optional)<textarea rows={6} maxLength={500_000} value={editing.bodyHtml ?? ''} onChange={(event) => setEditing({ ...editing, bodyHtml: event.target.value || null })} /></label>
            <label className="msg-form-span">Description<input maxLength={320} value={editing.description ?? ''} onChange={(event) => setEditing({ ...editing, description: event.target.value || null })} /></label>
          </div>
          <div className="msg-account-form-actions">
            <button type="submit" className="dashboard-button dashboard-button-primary" disabled={busy}><Check size={15} /> Save template</button>
            <button type="button" className="dashboard-button" onClick={() => { setEditing(null); setCreating(false); }}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings: notifications, signature, delivery logs
// ---------------------------------------------------------------------------

function SettingsView({
  bootstrap, logs, setLogs, canSettings, setFlash, onError, onChanged,
}: {
  bootstrap: Bootstrap;
  logs: DeliveryLog[];
  setLogs: (value: DeliveryLog[]) => void;
  canSettings: boolean;
  setFlash: (message: string) => void;
  onError: (error: unknown) => void;
  onChanged: () => Promise<unknown>;
}) {
  const [signature, setSignature] = useState(bootstrap.signature);
  const [notifications, setNotifications] = useState<NotificationSettings>(
    bootstrap.notifications ?? { enabled: false, recipients: [], events: { inbound: true, assigned: true, replied: false, donation: true } },
  );
  const [recipientDraft, setRecipientDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const loadLogs = useCallback(async () => {
    if (!canSettings) return;
    try {
      const payload = await msgApi<{ logs: DeliveryLog[] }>('/api/admin/messages/logs');
      setLogs(payload.logs);
    } catch { /* logs are informational */ }
  }, [canSettings, setLogs]);

  useEffect(() => { void loadLogs(); }, [loadLogs]);

  const saveSignature = async () => {
    setBusy(true);
    try {
      await msgApi('/api/admin/messages/signature', { method: 'PUT', body: JSON.stringify({ value: signature }) });
      setFlash('Default signature saved.');
      await onChanged();
    } catch (err) { onError(err); } finally { setBusy(false); }
  };

  const saveNotifications = async () => {
    setBusy(true);
    try {
      await msgApi('/api/admin/messages/notifications', { method: 'PUT', body: JSON.stringify(notifications) });
      setFlash('Notification settings saved.');
      await onChanged();
    } catch (err) { onError(err); } finally { setBusy(false); }
  };

  const addRecipient = () => {
    const email = recipientDraft.trim().toLowerCase();
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return;
    if (notifications.recipients.includes(email)) { setRecipientDraft(''); return; }
    setNotifications({ ...notifications, recipients: [...notifications.recipients, email].slice(0, 10) });
    setRecipientDraft('');
  };

  return (
    <div className="msg-settings">
      <div className="msg-section-head">
        <div>
          <p className="dashboard-section-kicker">MESSAGES & EMAIL CENTER SETTINGS</p>
          <h2>Signature, alerts & delivery log</h2>
          <p className="admin-subtitle">Staff alerts are sent through the environment SMTP integration. The delivery log records every attempt the dashboard made.</p>
        </div>
      </div>

      <div className="msg-settings-grid">
        <section className="dashboard-panel">
          <h3>Default signature</h3>
          <textarea rows={5} value={signature} onChange={(event) => setSignature(event.target.value)} maxLength={4000} />
          <div className="msg-account-form-actions">
            <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void saveSignature()} disabled={busy}><Check size={15} /> Save signature</button>
          </div>
        </section>

        <section className="dashboard-panel">
          <h3>Staff notifications</h3>
          <label className="msg-check"><input type="checkbox" checked={notifications.enabled} onChange={(event) => setNotifications({ ...notifications, enabled: event.target.checked })} /> Email staff when events happen</label>
          <div className="msg-recipient-row">
            {notifications.recipients.map((recipient) => (
              <span key={recipient} className="msg-attachment">
                {recipient}
                <button type="button" onClick={() => setNotifications({ ...notifications, recipients: notifications.recipients.filter((entry) => entry !== recipient) })} aria-label={`Remove ${recipient}`}><X size={12} /></button>
              </span>
            ))}
          </div>
          <div className="msg-recipient-row">
            <input type="email" value={recipientDraft} onChange={(event) => setRecipientDraft(event.target.value)} placeholder="staff@your-evfc-domain.org" onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addRecipient(); } }} />
            <button type="button" className="dashboard-quiet-button" onClick={addRecipient}><Plus size={14} /> Add</button>
          </div>
          <div className="msg-form-flags">
            <label className="msg-check"><input type="checkbox" checked={notifications.events.inbound} onChange={(event) => setNotifications({ ...notifications, events: { ...notifications.events, inbound: event.target.checked } })} /> New website message</label>
            <label className="msg-check"><input type="checkbox" checked={notifications.events.assigned} onChange={(event) => setNotifications({ ...notifications, events: { ...notifications.events, assigned: event.target.checked } })} /> Message assigned</label>
            <label className="msg-check"><input type="checkbox" checked={notifications.events.replied} onChange={(event) => setNotifications({ ...notifications, events: { ...notifications.events, replied: event.target.checked } })} /> Dashboard reply sent</label>
            <label className="msg-check"><input type="checkbox" checked={notifications.events.donation} onChange={(event) => setNotifications({ ...notifications, events: { ...notifications.events, donation: event.target.checked } })} /> Donation confirmed</label>
          </div>
          <div className="msg-account-form-actions">
            <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void saveNotifications()} disabled={busy}><Check size={15} /> Save alerts</button>
          </div>
        </section>
      </div>

      <section className="dashboard-panel msg-deliverability">
        <h3><ShieldCheck size={16} /> Email deliverability checklist</h3>
        <ul>
          <li><strong>SPF</strong> — include your cPanel/VPS mail host in the domain's SPF record so receiving servers accept dashboard sends.</li>
          <li><strong>DKIM</strong> — enable domain signing in cPanel (or your mail server) and publish the generated public key.</li>
          <li><strong>DMARC</strong> — publish a DMARC record (start with <code>p=none</code> and review reports) to align SPF/DKIM with the From domain.</li>
          <li><strong>TLS</strong> — SMTP over SSL (465) or STARTTLS (587); IMAP over SSL (993). The dashboard refuses plain credentials in production use.</li>
          <li><strong>rDNS</strong> — on VPS hosting, set a reverse DNS/PTR record matching your mail hostname.</li>
          <li><strong>Bounces</strong> — delivery status is recorded per attempt below; provider-accepted ≠ inbox-delivered, so monitor bounce and complaint signals.</li>
        </ul>
      </section>

      {canSettings && (
        <section className="dashboard-panel">
          <h3>Recent delivery attempts</h3>
          <div className="dashboard-table-wrap">
            <table className="dashboard-table">
              <thead><tr><th>When</th><th>Subject</th><th>Recipients</th><th>Attempt</th><th>State</th><th>Error</th></tr></thead>
              <tbody>
                {logs.length === 0 && <tr><td colSpan={6} className="dashboard-table-empty">No delivery attempts recorded yet.</td></tr>}
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td>{formatDate(log.createdAt)}</td>
                    <td>{log.subject}</td>
                    <td><small>{log.recipients.map((entry) => entry.email).join(', ') || '—'}</small></td>
                    <td>#{log.attempt}</td>
                    <td><span className={`msg-chip${log.state === 'SENT' ? ' msg-chip-unread' : ''}`}>{log.state}</span></td>
                    <td><small className="msg-error-text">{log.error ?? '—'}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
