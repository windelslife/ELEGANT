import { type FormEvent, type MutableRefObject, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Archive, ArrowLeft, Bold, Bookmark, CalendarClock, Check, ChevronDown, Clock, FileText,
  Forward, Inbox, Italic, Layers, Link2, List, Mail, MailOpen, Menu as MenuIcon, MessageSquare, MoreHorizontal,
  Pencil, Paperclip, Plus, RefreshCw, Reply, Search, Send, Settings, ShieldAlert, ShieldCheck, Star, StickyNote,
  Tag, Trash2, Underline, Users, X,
} from 'lucide-react';

// ---------------------------------------------------------------------------
// Messages & Email Center — Gmail-style staff inbox built on the real EVFC
// SMTP/IMAP message store. Sidebar folders with unread badges, category tabs,
// selection + bulk actions, snooze, labels, search DSL, scheduled send and a
// rich composer. Every control performs a server-side operation; SMTP/IMAP
// secrets never reach this component.
// ---------------------------------------------------------------------------

type MsgUser = { id: string; fullName: string; email: string; role: string };

type Capabilities = {
  canSend: boolean;
  canManage: boolean;
  canSettings: boolean;
  canTemplates: boolean;
  canManageSubscriptions: boolean;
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

type FolderCounts = Record<string, { total: number; unread: number }>;

type LabelSummary = { id: string; name: string; color: string; threadCount?: number };

type CategoryRule = { category: string; field: 'FROM' | 'SUBJECT' | 'BODY' | 'SOURCE'; contains: string; enabled: boolean };
type LabelRule = { labelId: string; field: 'FROM' | 'SUBJECT' | 'BODY' | 'SOURCE'; contains: string; enabled: boolean };

type Bootstrap = {
  capabilities: Capabilities;
  accounts: AccountSummary[];
  defaultAccountId: string | null;
  folders: FolderCounts;
  labels: LabelSummary[];
  categoryRules: CategoryRule[] | null;
  labelRules: LabelRule[] | null;
  retention: { trashDays: number } | null;
  signature: string;
  notifications: NotificationSettings | null;
};

type MailAddress = { name?: string | null; email: string };

type ThreadLabel = { id: string; name: string; color: string };

type ThreadListItem = {
  id: string;
  subject: string;
  source: string;
  status: string;
  category: string;
  important: boolean;
  snoozedUntil: string | null;
  contactEmail: string | null;
  lastMessageAt: string;
  assignedTo: { id: string; fullName: string } | null;
  accountId: string | null;
  accountAddress: string | null;
  labels: ThreadLabel[];
  unreadCount: number;
  messageCount: number;
  starred: boolean;
  hasAttachment: boolean;
  preview: {
    direction: string;
    fromName: string | null;
    fromEmail: string;
    bodyText: string;
    receivedAt: string;
    folder: string;
    sendState: string | null;
    scheduledFor: string | null;
  } | null;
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
  scheduledFor: string | null;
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
    category: string;
    important: boolean;
    snoozedUntil: string | null;
    labels: ThreadLabel[];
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
  clientToken: string;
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

function newClientToken() {
  return `t_${crypto.randomUUID().replaceAll('-', '')}`;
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

// ---------------------------------------------------------------------------
// Sidebar folders, category tabs and snooze presets
// ---------------------------------------------------------------------------

type FolderDef = { key: string; label: string; icon: typeof Inbox; primary?: boolean };

const FOLDERS: FolderDef[] = [
  { key: 'inbox', label: 'Inbox', icon: Inbox, primary: true },
  { key: 'starred', label: 'Starred', icon: Star, primary: true },
  { key: 'snoozed', label: 'Snoozed', icon: Clock, primary: true },
  { key: 'important', label: 'Important', icon: Bookmark, primary: true },
  { key: 'scheduled', label: 'Scheduled', icon: CalendarClock, primary: true },
  { key: 'sent', label: 'Sent', icon: Send, primary: true },
  { key: 'drafts', label: 'Drafts', icon: Pencil, primary: true },
  { key: 'spam', label: 'Spam', icon: ShieldAlert, primary: true },
  { key: 'trash', label: 'Trash', icon: Trash2, primary: true },
  { key: 'all', label: 'All mail', icon: Layers, primary: true },
  { key: 'unread', label: 'Unread', icon: Mail },
  { key: 'assigned', label: 'Assigned to me', icon: Users },
  { key: 'archived', label: 'Archived', icon: Archive },
  { key: 'subscriptions', label: 'Manage subscriptions', icon: Tag },
];

const CATEGORIES = [
  { key: 'primary', label: 'Primary', enum: 'PRIMARY', description: 'Personal messages, general enquiries and conversations requiring direct attention.' },
  { key: 'promotions', label: 'Promotions', enum: 'PROMOTIONS', description: 'Newsletter subscriptions, promotional communications and campaign marketing emails.' },
  { key: 'social', label: 'Social', enum: 'SOCIAL', description: 'Social network notifications and approved social-platform communications.' },
  { key: 'updates', label: 'Updates', enum: 'UPDATES', description: 'Automated notifications, donation receipts, system notifications and operational updates.' },
  { key: 'donations', label: 'Donations', enum: 'DONATION', description: 'Donation-related communications, donor enquiries and receipt requests.' },
  { key: 'partnerships', label: 'Partnerships', enum: 'PARTNERSHIP', description: 'Messages from sponsors, partner organizations and institutional collaborators.' },
  { key: 'volunteer', label: 'Volunteer Enquiries', enum: 'VOLUNTEER', description: 'Volunteer applications, enquiries and related correspondence.' },
];

const LABEL_PALETTE = [
  '#123C2E', '#1F6B4F', '#3E7A64', '#4A7C2E', '#8A6D1F', '#D6B56D',
  '#B0761F', '#A63A2B', '#7A2E4E', '#5B4B8A', '#2C5578', '#3E5C6E',
];

const WORKFLOW_STATUSES = ['OPEN', 'PENDING_RESPONSE', 'IN_PROGRESS', 'REPLIED', 'RESOLVED'];

function clockTime(date: Date) {
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function snoozeOptions(now = new Date()) {
  const laterToday = new Date(now);
  laterToday.setHours(17, 30, 0, 0);
  if (laterToday.getTime() - now.getTime() < 60_000) laterToday.setDate(laterToday.getDate() + 1);

  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(8, 0, 0, 0);

  const weekend = new Date(now);
  const daysUntilSaturday = (6 - weekend.getDay() + 7) % 7 || 7;
  weekend.setDate(weekend.getDate() + daysUntilSaturday);
  weekend.setHours(8, 0, 0, 0);

  const nextWeek = new Date(now);
  const daysUntilMonday = ((1 - nextWeek.getDay() + 7) % 7) || 7;
  nextWeek.setDate(nextWeek.getDate() + daysUntilMonday);
  nextWeek.setHours(8, 0, 0, 0);

  return [
    { key: 'later', label: 'Later today', detail: clockTime(laterToday), until: laterToday },
    { key: 'tomorrow', label: 'Tomorrow', detail: clockTime(tomorrow), until: tomorrow },
    { key: 'weekend', label: 'This weekend', detail: weekend.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }), until: weekend },
    { key: 'nextweek', label: 'Next week', detail: nextWeek.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }), until: nextWeek },
  ];
}

function toLocalInputValue(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// ---------------------------------------------------------------------------
// Small dropdown used by the toolbar (snooze / labels / move / more)
// ---------------------------------------------------------------------------

function Dropdown({
  title, icon, label, children, align = 'left',
}: {
  title: string;
  icon: ReactNode;
  label?: string;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  return (
    <span className="msg-menu">
      <button
        type="button"
        className={`msg-toolbtn${open ? ' open' : ''}`}
        title={title}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {icon}
        {label && <span className="msg-toolbtn-label">{label}</span>}
        <ChevronDown size={11} className="msg-toolbtn-caret" />
      </button>
      {open && (
        <>
          <div className="msg-menu-backdrop" onClick={() => setOpen(false)} />
          <div className={`msg-menu-pop${align === 'right' ? ' right' : ''}`} role="menu">
            {children(() => setOpen(false))}
          </div>
        </>
      )}
    </span>
  );
}

function MenuItem({ icon, children, onClick, danger }: { icon?: ReactNode; children: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" role="menuitem" className={`msg-menu-item${danger ? ' danger' : ''}`} onClick={onClick}>
      {icon && <span className="msg-menu-icon">{icon}</span>}
      <span>{children}</span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Main panel
// ---------------------------------------------------------------------------

export function MessagesPanel({ user, setFlash }: { user: MsgUser; setFlash: (message: string) => void }) {
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'inbox' | 'accounts' | 'templates' | 'settings'>('inbox');
  const [folder, setFolder] = useState('inbox');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('primary');
  const [activeLabelId, setActiveLabelId] = useState<string | null>(null);
  const [threads, setThreads] = useState<ThreadListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<FolderCounts>({});
  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>({});
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ThreadDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [listLoading, setListLoading] = useState(false);
  const [composer, setComposer] = useState<ComposerState | null>(null);
  const [sending, setSending] = useState(false);
  const [composerError, setComposerError] = useState('');
  const [autosavedAt, setAutosavedAt] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [labelsModal, setLabelsModal] = useState<{ create: boolean } | null>(null);
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [logs, setLogs] = useState<DeliveryLog[]>([]);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [composerTick, setComposerTick] = useState(0);
  const editorRef = useRef<HTMLDivElement | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const lastAutosaveKeyRef = useRef('');

  const capabilities = bootstrap?.capabilities ?? null;
  const canSend = capabilities?.canSend ?? false;
  const canManage = capabilities?.canManage ?? false;
  const canSettings = capabilities?.canSettings ?? false;
  const canTemplates = capabilities?.canTemplates ?? false;
  const canSubscriptions = capabilities?.canManageSubscriptions ?? false;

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
      void msgApi<{ templates: EmailTemplate[] }>('/api/admin/messages/templates')
        .then((templatePayload) => setTemplates(templatePayload.templates))
        .catch(() => undefined);
      return payload;
    } catch (err) {
      fail(err);
      return null;
    }
  }, [fail]);

  const loadThreads = useCallback(async (folderKey: string, search: string, categoryKey: string, labelId: string | null) => {
    if (folderKey === 'subscriptions') return;
    setListLoading(true);
    try {
      const params = new URLSearchParams({ folder: folderKey });
      if (search.trim()) params.set('query', search.trim());
      if ((folderKey === 'inbox' || folderKey === 'all') && !labelId && categoryKey) params.set('category', categoryKey);
      if (labelId) params.set('labelId', labelId);
      const payload = await msgApi<{ threads: ThreadListItem[]; total: number; counts: FolderCounts; categoryCounts: Record<string, number> }>(
        `/api/admin/messages/threads?${params.toString()}`,
      );
      setThreads(payload.threads);
      setTotal(payload.total);
      setCounts(payload.counts);
      setCategoryCounts(payload.categoryCounts);
      setSelection((current) => {
        const visible = new Set(payload.threads.map((thread) => thread.id));
        const next = new Set([...current].filter((id) => visible.has(id)));
        return next.size === current.size ? current : next;
      });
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
      if (payload.messages.some((message) => message.direction === 'INBOUND' && !message.readAt)) {
        void Promise.all(
          payload.messages
            .filter((message) => message.direction === 'INBOUND' && !message.readAt)
            .map((message) => msgApi(`/api/admin/messages/messages/${message.id}`, { method: 'PATCH', body: JSON.stringify({ read: true }) }).catch(() => undefined)),
        ).then(() => loadThreads(folder, query, category, activeLabelId));
      }
    } catch (err) {
      fail(err);
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }, [fail, folder, query, category, activeLabelId, loadThreads]);

  useEffect(() => { void loadBootstrap(); }, [loadBootstrap]);

  useEffect(() => {
    if (!bootstrap) return;
    setSelection(new Set());
    void loadThreads(folder, query, category, activeLabelId);
  }, [bootstrap, folder, query, category, activeLabelId, loadThreads]);

  // Light polling so newly arrived mail shows up without a manual refresh.
  useEffect(() => {
    if (!bootstrap || composer || tab !== 'inbox') return;
    const timer = window.setInterval(() => { void loadThreads(folder, query, category, activeLabelId); }, 60_000);
    return () => window.clearInterval(timer);
  }, [bootstrap, composer, tab, folder, query, category, activeLabelId, loadThreads]);

  useEffect(() => {
    if (!selectedThreadId) { setDetail(null); return; }
    void loadDetail(selectedThreadId);
  }, [selectedThreadId, loadDetail]);

  const refreshAll = useCallback(async () => {
    const payload = await loadBootstrap();
    await loadThreads(folder, query, category, activeLabelId);
    if (selectedThreadId) await loadDetail(selectedThreadId);
    return payload;
  }, [loadBootstrap, loadThreads, loadDetail, folder, query, category, activeLabelId, selectedThreadId]);

  // ---------------------------------------------------------------------
  // Composer (create / reply / forward / draft autosave / schedule send)
  // ---------------------------------------------------------------------

  const openComposer = useCallback((state: ComposerState) => {
    setComposerError('');
    setAutosavedAt(null);
    lastAutosaveKeyRef.current = '';
    setComposer(state);
  }, []);

  const signatureHtml = () => {
    const signature = bootstrap?.signature ?? '';
    return signature ? `<div class="msg-signature">${escapeHtml(signature).replaceAll('\n', '<br />')}</div>` : '';
  };

  const startNew = () => openComposer({
    mode: 'new',
    clientToken: newClientToken(),
    to: '',
    cc: '',
    bcc: '',
    showCc: false,
    subject: '',
    bodyHtml: `<p></p>${signatureHtml()}`,
    attachments: [],
  });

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
      clientToken: newClientToken(),
      to: mode === 'forward' ? '' : original.fromEmail.toLowerCase(),
      cc: mode === 'replyAll' ? [...new Set(others)].join(', ') : '',
      bcc: '',
      showCc: mode === 'replyAll',
      subject: mode === 'forward'
        ? (detail.thread.subject.toLowerCase().startsWith('fwd:') ? detail.thread.subject : `Fwd: ${detail.thread.subject}`)
        : (detail.thread.subject.toLowerCase().startsWith('re:') ? detail.thread.subject : `Re: ${detail.thread.subject}`),
      bodyHtml: `<p></p>${signatureHtml()}${quoteHtml}`,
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
        clientToken: newClientToken(),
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

  const buildSendPayload = (state: ComposerState, saveAsDraft: boolean, scheduledIso?: string) => {
    const editor = editorRef.current;
    const bodyHtml = editor ? editor.innerHTML : state.bodyHtml;
    return {
      clientToken: state.clientToken,
      mode: state.mode,
      threadId: state.threadId,
      draftId: state.draftId,
      to: splitRecipients(state.to),
      cc: splitRecipients(state.cc),
      bcc: splitRecipients(state.bcc),
      subject: state.subject.trim() || '(no subject)',
      bodyHtml,
      attachments: state.attachments,
      saveAsDraft,
      ...( !saveAsDraft && scheduledIso ? { scheduledFor: new Date(scheduledIso).toISOString() } : {}),
    };
  };

  const submitComposer = async (saveAsDraft: boolean, scheduledIso?: string) => {
    if (!composer) return;
    const to = splitRecipients(composer.to);
    if (!saveAsDraft && to.length === 0) {
      setComposerError('Add at least one recipient before sending.');
      return;
    }
    if (!saveAsDraft && !composer.subject.trim()) {
      setComposerError('Add a subject before sending.');
      return;
    }
    const plain = editorRef.current?.innerText.trim() ?? '';
    if (!saveAsDraft && !plain && composer.attachments.length === 0) {
      setComposerError('Write a message before sending.');
      return;
    }
    if (scheduledIso && new Date(scheduledIso).getTime() <= Date.now() + 30_000) {
      setComposerError('Choose a schedule time at least a minute from now.');
      return;
    }
    setSending(true);
    setComposerError('');
    try {
      const payload = buildSendPayload(composer, saveAsDraft, scheduledIso);
      const result = await msgApi<{ threadId: string; draft?: boolean; message?: { id: string } }>('/api/admin/messages/send', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setComposer(null);
      if (scheduledIso) {
        setFlash(`Email scheduled for ${formatFullDate(scheduledIso)} — the background worker will deliver it over SMTP.`);
      } else {
        setFlash(saveAsDraft ? 'Draft saved to the Messages & Email Center.' : 'Message queued — it will be delivered over the configured SMTP server.');
      }
      await refreshAll();
      setSelectedThreadId(result.threadId);
    } catch (err) {
      setComposerError(err instanceof MessagesApiError ? err.message : 'The message could not be queued.');
    } finally {
      setSending(false);
    }
  };

  // Draft autosave: debounced, silent, keeps a draftId so repeated saves edit
  // the same row instead of spawning new drafts.
  const autosaveDraft = useCallback(async (state: ComposerState, key: string) => {
    const to = splitRecipients(state.to);
    if (to.length === 0 || lastAutosaveKeyRef.current === key) return;
    try {
      const payload = buildSendPayload(state, true);
      const result = await msgApi<{ threadId: string; message?: { id: string } }>('/api/admin/messages/send', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      lastAutosaveKeyRef.current = key;
      setAutosavedAt(new Date().toISOString());
      if (!state.draftId && result.message?.id) {
        setComposer((current) => (current && current.clientToken === state.clientToken
          ? { ...current, draftId: result.message!.id, threadId: result.threadId ?? current.threadId }
          : current));
      }
    } catch {
      /* autosave is best-effort; manual Save draft still reports errors */
    }
  }, []);

  useEffect(() => {
    if (!composer || sending) return;
    const to = splitRecipients(composer.to);
    if (to.length === 0) return;
    const editorHtml = editorRef.current?.innerHTML ?? composer.bodyHtml;
    const key = JSON.stringify([composer.draftId, to.join(','), composer.subject, editorHtml, composer.attachments.length]);
    if (key === lastAutosaveKeyRef.current) return;
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(() => { void autosaveDraft(composer, key); }, 8000);
    return () => {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    };
  }, [composer, sending, composerTick, autosaveDraft]);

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
    setComposerTick((tick) => tick + 1);
  };

  // ---------------------------------------------------------------------
  // Bulk actions (toolbar, row controls, read-pane actions)
  // ---------------------------------------------------------------------

  const runBulkFor = useCallback(async (threadIds: string[], body: Record<string, unknown>, flashLabel?: string) => {
    if (threadIds.length === 0) return false;
    try {
      const payload = await msgApi<{ ok: boolean; affected: number; counts: FolderCounts }>('/api/admin/messages/threads/bulk', {
        method: 'POST',
        body: JSON.stringify({ ...body, threadIds }),
      });
      setCounts(payload.counts);
      setSelection(new Set());
      const touchesOpen = detail && threadIds.includes(detail.thread.id);
      if (touchesOpen && ['archive', 'trash', 'spam', 'deleteForever', 'move', 'snooze'].includes(String(body.action))) {
        setSelectedThreadId(null);
        setDetail(null);
      }
      setFlash(flashLabel ?? `${bulkLabel(body.action)} — ${payload.affected} conversation${payload.affected === 1 ? '' : 's'}.`);
      await loadThreads(folder, query, category, activeLabelId);
      if (selectedThreadId && touchesOpen) await loadDetail(selectedThreadId);
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  }, [detail, folder, query, category, activeLabelId, selectedThreadId, loadThreads, loadDetail, fail, setFlash]);

  const targets = selection.size > 0 ? [...selection] : detail ? [detail.thread.id] : [];
  const runBulk = (body: Record<string, unknown>, flashLabel?: string) => runBulkFor(targets, body, flashLabel);

  const toggleRowStar = async (thread: ThreadListItem) => {
    await runBulkFor([thread.id], { action: thread.starred ? 'unstar' : 'star' }, thread.starred ? 'Star removed.' : 'Starred.');
  };

  const toggleRowImportant = async (thread: ThreadListItem) => {
    await runBulkFor([thread.id], { action: thread.important ? 'unmarkImportant' : 'markImportant' },
      thread.important ? 'Removed from Important.' : 'Marked important.');
  };

  const toggleSelection = (threadId: string) => {
    setSelection((current) => {
      const next = new Set(current);
      if (next.has(threadId)) next.delete(threadId);
      else next.add(threadId);
      return next;
    });
  };

  const allVisibleSelected = threads.length > 0 && threads.every((thread) => selection.has(thread.id));
  const someSelected = threads.some((thread) => selection.has(thread.id));

  const toggleSelectAll = () => {
    setSelection(allVisibleSelected ? new Set() : new Set(threads.map((thread) => thread.id)));
  };

  // ---------------------------------------------------------------------
  // Thread detail actions
  // ---------------------------------------------------------------------

  const patchMessage = async (messageId: string, body: unknown) => {
    try {
      await msgApi(`/api/admin/messages/messages/${messageId}`, { method: 'PATCH', body: JSON.stringify(body) });
      if (selectedThreadId) await loadDetail(selectedThreadId);
      await loadThreads(folder, query, category, activeLabelId);
    } catch (err) { fail(err); }
  };

  const updateThread = async (body: { status?: string; assignedToId?: string | null; category?: string; important?: boolean }) => {
    if (!detail) return;
    try {
      await msgApi(`/api/admin/messages/threads/${detail.thread.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      await loadDetail(detail.thread.id);
      await loadThreads(folder, query, category, activeLabelId);
      if (body.assignedToId !== undefined) setFlash('Assignment updated.');
      if (body.status !== undefined) setFlash('Workflow status updated.');
      if (body.category !== undefined) setFlash('Category updated.');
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

  const cancelSchedule = async (messageId: string) => {
    try {
      await msgApi(`/api/admin/messages/messages/${messageId}/cancel-schedule`, { method: 'POST', body: JSON.stringify({}) });
      setFlash('Scheduled send cancelled — the message is back in Drafts.');
      if (selectedThreadId) await loadDetail(selectedThreadId);
      await loadThreads(folder, query, category, activeLabelId);
    } catch (err) { fail(err); }
  };

  const deleteDraft = async (messageId: string) => {
    try {
      await msgApi(`/api/admin/messages/messages/${messageId}`, { method: 'DELETE' });
      setFlash('Draft deleted.');
      setSelectedThreadId(null);
      await loadThreads(folder, query, category, activeLabelId);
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

  const openFolder = (key: string) => {
    setFolder(key);
    setActiveLabelId(null);
    setSelectedThreadId(null);
    setSelection(new Set());
    setCategory('primary');
    setSidebarOpen(false);
  };

  const openLabel = (labelId: string) => {
    setFolder('all');
    setActiveLabelId(labelId);
    setSelectedThreadId(null);
    setSelection(new Set());
    setCategory('');
    setSidebarOpen(false);
  };

  const bootstrapPayload = bootstrap;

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
  const activeLabel = activeLabelId ? bootstrap.labels.find((label) => label.id === activeLabelId) ?? null : null;
  const showCategoryTabs = tab === 'inbox' && (folder === 'inbox' || folder === 'all') && !activeLabel;

  return (
    <div className={`msg-center${sidebarOpen ? ' sidebar-open' : ''}`}>
      <div className="msg-topbar">
        <button type="button" className="msg-hamburger" onClick={() => setSidebarOpen((value) => !value)} aria-label="Toggle mailbox navigation">
          <MenuIcon size={18} />
        </button>
        <div className="msg-tabs" role="tablist" aria-label="Messages sections">
          <button type="button" className={`msg-tab${tab === 'inbox' ? ' active' : ''}`} onClick={() => setTab('inbox')}><Inbox size={15} /> Mail</button>
          {canSettings && <button type="button" className={`msg-tab${tab === 'accounts' ? ' active' : ''}`} onClick={() => setTab('accounts')}><Mail size={15} /> Email accounts</button>}
          <button type="button" className={`msg-tab${tab === 'templates' ? ' active' : ''}`} onClick={() => setTab('templates')}><FileText size={15} /> Templates</button>
          {canManage && <button type="button" className={`msg-tab${tab === 'settings' ? ' active' : ''}`} onClick={() => setTab('settings')}><Settings size={15} /> Settings</button>}
        </div>
        <div className="msg-search" role="search">
          <Search size={15} />
          <input
            type="search"
            placeholder='Search mail  (from:, to:, subject:, has:attachment, is:unread, label:, before:)'
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search messages"
          />
          {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><X size={13} /></button>}
        </div>
        <div className="msg-topbar-actions">
          {canManage && tab === 'inbox' && <button type="button" className="dashboard-quiet-button" onClick={() => void syncNow()} title="Synchronize mailboxes now"><RefreshCw size={14} /> Sync</button>}
          {canSend && tab === 'inbox' && (
            <button type="button" className="msg-compose-btn" onClick={startNew}><Pencil size={14} /> Compose</button>
          )}
        </div>
      </div>

      {error && <div className="msg-banner msg-banner-error" role="alert"><AlertTriangle size={15} /> {error} <button type="button" onClick={() => setError('')} aria-label="Dismiss"><X size={14} /></button></div>}
      {scopeNote && tab === 'inbox' && <div className="msg-banner msg-banner-info"><ShieldCheck size={15} /> {scopeNote}</div>}

      {tab === 'inbox' && (
        <div className={`msg-shell${selectedThreadId ? ' has-selection' : ''}`}>
          <div className="msg-sidebar-scrim" onClick={() => setSidebarOpen(false)} />
          <nav className="msg-sidebar" aria-label="Mailbox folders">
            {canSend && (
              <button type="button" className="msg-compose-fab" onClick={startNew}>
                <Pencil size={15} /> Compose
              </button>
            )}

            <div className="msg-folder-group">
              {FOLDERS.filter((entry) => entry.primary).map((entry) => {
                const Icon = entry.icon;
                const state = counts[entry.key] ?? { total: 0, unread: 0 };
                const active = folder === entry.key && !activeLabelId;
                const badge = state.unread > 0 ? state.unread : state.total > 0 && ['drafts', 'scheduled', 'sent'].includes(entry.key) ? state.total : 0;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    className={`msg-folder${active ? ' active' : ''}${state.unread > 0 ? ' has-unread' : ''}`}
                    onClick={() => openFolder(entry.key)}
                    title={entry.label}
                  >
                    <Icon size={16} />
                    <span className="msg-folder-label">{entry.label}</span>
                    {badge > 0 && <span className={`msg-folder-badge${state.unread > 0 ? ' unread' : ''}`}>{badge}</span>}
                  </button>
                );
              })}
            </div>

            <div className="msg-folder-group msg-folder-group-secondary">
              <p className="msg-sidebar-heading">More</p>
              {FOLDERS.filter((entry) => !entry.primary).map((entry) => {
                const Icon = entry.icon;
                const state = counts[entry.key] ?? { total: 0, unread: 0 };
                const active = folder === entry.key && !activeLabelId;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    className={`msg-folder${active ? ' active' : ''}`}
                    onClick={() => openFolder(entry.key)}
                    title={entry.label}
                  >
                    <Icon size={16} />
                    <span className="msg-folder-label">{entry.label}</span>
                    {state.total > 0 && <span className="msg-folder-badge subtle">{state.total}</span>}
                  </button>
                );
              })}
            </div>

            <div className="msg-folder-group msg-labels-group">
              <p className="msg-sidebar-heading">
                Labels
                {canManage && (
                  <button type="button" className="msg-heading-action" title="Create new label" aria-label="Create new label" onClick={() => setLabelsModal({ create: true })}>
                    <Plus size={13} />
                  </button>
                )}
              </p>
              {bootstrap.labels.length === 0 && <p className="msg-sidebar-empty">No labels yet</p>}
              {bootstrap.labels.map((label) => (
                <button
                  key={label.id}
                  type="button"
                  className={`msg-folder msg-label-row${activeLabelId === label.id ? ' active' : ''}`}
                  onClick={() => openLabel(label.id)}
                  title={label.name}
                >
                  <span className="msg-label-dot" style={{ background: label.color }} />
                  <span className="msg-folder-label">{label.name}</span>
                  {typeof label.threadCount === 'number' && label.threadCount > 0 && <span className="msg-folder-badge subtle">{label.threadCount}</span>}
                </button>
              ))}
              {canManage && (
                <button type="button" className="msg-folder msg-folder-quiet" onClick={() => setLabelsModal({ create: false })}>
                  <Tag size={15} /> <span className="msg-folder-label">Manage labels</span>
                </button>
              )}
            </div>

            <p className="msg-sidebar-foot">EVFC Messages & Email Center</p>
          </nav>

          <div className="msg-list-pane">
            {folder === 'subscriptions' ? (
              <SubscriptionsView canManage={canSubscriptions} onError={fail} />
            ) : (
              <>
                {showCategoryTabs && (
                  <div className="msg-cats" role="tablist" aria-label="Inbox categories">
                    {CATEGORIES.map((entry) => (
                      <button
                        key={entry.key}
                        type="button"
                        role="tab"
                        aria-selected={category === entry.key}
                        title={entry.description}
                        className={`msg-cat${category === entry.key ? ' active' : ''}`}
                        onClick={() => setCategory(entry.key)}
                      >
                        {entry.label}
                        <span className="msg-cat-count">{categoryCounts[entry.enum] ?? 0}</span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="msg-list-toolbar">
                  <label className="msg-select-all" title="Select all conversations">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      ref={(element) => { if (element) element.indeterminate = someSelected && !allVisibleSelected; }}
                      onChange={toggleSelectAll}
                      aria-label="Select all conversations"
                    />
                  </label>

                  {targets.length > 0 ? (
                    <div className="msg-tools" role="toolbar" aria-label="Conversation actions">
                      <button type="button" className="msg-toolbtn" title="Archive" onClick={() => void runBulk({ action: 'archive' }, 'Archived.')}><Archive size={15} /></button>
                      <button type="button" className="msg-toolbtn" title="Report spam" onClick={() => void runBulk({ action: 'spam' }, 'Marked as spam.')}><ShieldAlert size={15} /></button>
                      <button type="button" className="msg-toolbtn" title={folder === 'trash' ? 'Delete forever' : 'Delete'} onClick={() => {
                        if (folder === 'trash') {
                          if (window.confirm(`Permanently delete ${targets.length} conversation(s)? This cannot be undone.`)) {
                            void runBulk({ action: 'deleteForever' }, 'Deleted forever.');
                          }
                        } else {
                          void runBulk({ action: 'trash' }, 'Moved to trash.');
                        }
                      }}><Trash2 size={15} /></button>
                      <button type="button" className="msg-toolbtn" title="Mark as unread" onClick={() => void runBulk({ action: 'markUnread' }, 'Marked unread.')}><Mail size={15} /></button>
                      <Dropdown title="Snooze" icon={<Clock size={15} />}>
                        {(close) => (
                          <>
                            <p className="msg-menu-title">Snooze until</p>
                            {snoozeOptions().map((option) => (
                              <MenuItem key={option.key} icon={<Clock size={14} />} onClick={() => { close(); void runBulk({ action: 'snooze', until: option.until.toISOString() }, `Snoozed until ${option.label.toLowerCase()} (${option.detail}).`); }}>
                                {option.label} <span className="msg-menu-detail">{option.detail}</span>
                              </MenuItem>
                            ))}
                            <CustomSnooze onPick={(date) => { close(); void runBulk({ action: 'snooze', until: date.toISOString() }, `Snoozed until ${formatFullDate(date.toISOString())}.`); }} />
                          </>
                        )}
                      </Dropdown>
                      <button type="button" className="msg-toolbtn" title="Add to Important" onClick={() => void runBulk({ action: 'markImportant' }, 'Marked important.')}><Bookmark size={15} /></button>
                      <Dropdown title="Move to" icon={<FolderMoveIcon />}>
                        {(close) => (
                          <>
                            <p className="msg-menu-title">Move to</p>
                            <MenuItem icon={<Inbox size={14} />} onClick={() => { close(); void runBulk({ action: 'move', folder: 'INBOX' }, 'Moved to inbox.'); }}>Inbox</MenuItem>
                            <MenuItem icon={<Archive size={14} />} onClick={() => { close(); void runBulk({ action: 'archive' }, 'Archived.'); }}>Archive</MenuItem>
                            <MenuItem icon={<Send size={14} />} onClick={() => { close(); void runBulk({ action: 'move', folder: 'SENT' }, 'Moved to sent.'); }}>Sent</MenuItem>
                            <MenuItem icon={<ShieldAlert size={14} />} onClick={() => { close(); void runBulk({ action: 'spam' }, 'Marked as spam.'); }}>Spam</MenuItem>
                            <MenuItem icon={<Trash2 size={14} />} onClick={() => { close(); void runBulk({ action: 'trash' }, 'Moved to trash.'); }}>Trash</MenuItem>
                          </>
                        )}
                      </Dropdown>
                      <Dropdown title="Apply label" icon={<Tag size={15} />}>
                        {(close) => (
                          <>
                            <p className="msg-menu-title">Labels</p>
                            {bootstrap.labels.length === 0 && <p className="msg-menu-empty">No labels yet</p>}
                            {bootstrap.labels.map((label) => (
                              <MenuItem key={label.id} icon={<span className="msg-label-dot" style={{ background: label.color }} />} onClick={() => { close(); void runBulkFor(targets, { action: 'addLabel', labelId: label.id }, `Label “${label.name}” applied.`); }}>
                                {label.name}
                              </MenuItem>
                            ))}
                            {canManage && <MenuItem icon={<Plus size={14} />} onClick={() => { close(); setLabelsModal({ create: true }); }}>Create new label</MenuItem>}
                          </>
                        )}
                      </Dropdown>
                      <Dropdown title="More actions" icon={<MoreHorizontal size={15} />} align="right">
                        {(close) => (
                          <>
                            <MenuItem icon={<MailOpen size={14} />} onClick={() => { close(); void runBulk({ action: 'markRead' }, 'Marked read.'); }}>Mark as read</MenuItem>
                            <MenuItem icon={<Star size={14} />} onClick={() => { close(); void runBulk({ action: 'star' }, 'Starred.'); }}>Star</MenuItem>
                            <MenuItem icon={<Bookmark size={14} />} onClick={() => { close(); void runBulk({ action: 'unmarkImportant' }, 'Removed from Important.'); }}>Remove from Important</MenuItem>
                            <MenuItem icon={<Clock size={14} />} onClick={() => { close(); void runBulk({ action: 'unsnooze' }, 'Snooze cleared.'); }}>Clear snooze</MenuItem>
                            <p className="msg-menu-title">Move to category</p>
                            {CATEGORIES.map((entry) => (
                              <MenuItem key={entry.key} onClick={() => { close(); void runBulk({ action: 'setCategory', category: entry.enum }, `Moved to ${entry.label}.`); }}>{entry.label}</MenuItem>
                            ))}
                          </>
                        )}
                      </Dropdown>
                      {selection.size > 0 && (
                        <button type="button" className="msg-toolbtn" title="Clear selection" onClick={() => setSelection(new Set())}><X size={15} /></button>
                      )}
                    </div>
                  ) : (
                    <div className="msg-list-meta">
                      <span>{total} conversation{total === 1 ? '' : 's'}{activeLabel && <> with label “{activeLabel.name}”</>}</span>
                      {listLoading && <RefreshCw size={13} className="msg-spin" />}
                    </div>
                  )}
                </div>

                <div className="msg-list" aria-busy={listLoading}>
                  {threads.length === 0 && !listLoading && (
                    <div className="msg-empty"><Inbox size={22} /><h3>No conversations here</h3><p>{query ? 'Nothing matches your search.' : 'Messages in this folder will appear here.'}</p></div>
                  )}
                  {threads.map((thread) => {
                    const selected = selection.has(thread.id);
                    const isOpen = selectedThreadId === thread.id;
                    const sender = thread.preview?.direction === 'OUTBOUND' ? 'You' : thread.preview?.fromName || thread.preview?.fromEmail || thread.contactEmail || 'Unknown sender';
                    const isScheduled = thread.preview?.folder === 'SCHEDULED';
                    return (
                      <div
                        key={thread.id}
                        className={`msg-row${isOpen ? ' active' : ''}${thread.unreadCount > 0 ? ' unread' : ''}${selected ? ' selected' : ''}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => { setSelection(new Set()); setSelectedThreadId(thread.id); setSidebarOpen(false); }}
                        onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedThreadId(thread.id); } }}
                      >
                        <input
                          type="checkbox"
                          className="msg-row-check"
                          checked={selected}
                          onClick={(event) => event.stopPropagation()}
                          onChange={() => toggleSelection(thread.id)}
                          aria-label={`Select ${thread.subject || 'conversation'}`}
                        />
                        <button
                          type="button"
                          className={`msg-star${thread.starred ? ' on' : ''}`}
                          onClick={(event) => { event.stopPropagation(); void toggleRowStar(thread); }}
                          aria-label={thread.starred ? 'Unstar' : 'Star'}
                        >
                          <Star size={15} fill={thread.starred ? 'currentColor' : 'none'} />
                        </button>
                        <button
                          type="button"
                          className={`msg-important-marker${thread.important ? ' on' : ''}`}
                          onClick={(event) => { event.stopPropagation(); void toggleRowImportant(thread); }}
                          aria-label={thread.important ? 'Remove from Important' : 'Mark important'}
                          title={thread.important ? 'Important' : 'Mark important'}
                        >
                          <Bookmark size={14} fill={thread.important ? 'currentColor' : 'none'} />
                        </button>

                        <span className="msg-row-main">
                          <span className="msg-row-top">
                            <span className="msg-row-from">{sender}</span>
                            {thread.unreadCount > 0 && <span className="msg-unread-dot" aria-label="Unread" />}
                            {thread.assignedTo && <span className="msg-row-assignee" title={`Assigned to ${thread.assignedTo.fullName}`}><Users size={11} /></span>}
                            <span className="msg-row-date">
                              {isScheduled && <span className="msg-chip msg-chip-scheduled" title={formatFullDate(thread.preview?.scheduledFor)}>Scheduled</span>}
                              {thread.snoozedUntil && new Date(thread.snoozedUntil) > new Date() && <span className="msg-chip msg-chip-snoozed" title={formatFullDate(thread.snoozedUntil)}><Clock size={10} /></span>}
                              {formatDate(thread.lastMessageAt)}
                            </span>
                          </span>
                          <span className="msg-row-second">
                            <span className="msg-row-subject">{thread.subject || '(no subject)'}</span>
                            <span className="msg-row-preview">
                              {thread.hasAttachment && <Paperclip size={11} aria-label="Has attachments" />}
                              {thread.preview?.bodyText}
                            </span>
                          </span>
                        </span>

                        <span className="msg-row-labels">
                          {thread.labels.slice(0, 3).map((label) => (
                            <span key={label.id} className="msg-label-chip" style={{ '--label-color': label.color } as React.CSSProperties} title={label.name}>
                              {label.name}
                            </span>
                          ))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="msg-read-pane">
            {!detail && (
              <div className="msg-empty"><MessageSquare size={22} /><h3>Select a conversation</h3><p>Read, reply, snooze, label and organize messages from one place.</p></div>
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
                      <span className="msg-chip msg-chip-category">{CATEGORIES.find((entry) => entry.enum === detail.thread.category)?.label ?? displayStatus(detail.thread.category)}</span>
                      {detail.thread.contactEmail && <span className="msg-thread-contact">{detail.thread.contactEmail}</span>}
                      {detail.thread.snoozedUntil && new Date(detail.thread.snoozedUntil) > new Date() && (
                        <span className="msg-chip msg-chip-snoozed"><Clock size={10} /> Snoozed until {formatFullDate(detail.thread.snoozedUntil)}</span>
                      )}
                      {detail.thread.labels.map((label) => (
                        <span key={label.id} className="msg-label-chip" style={{ '--label-color': label.color } as React.CSSProperties}>{label.name}</span>
                      ))}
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
                  </div>
                </div>

                <div className="msg-thread-tools" role="toolbar" aria-label="Conversation actions">
                  <button type="button" className="msg-toolbtn" title="Archive" onClick={() => void runBulkFor([detail.thread.id], { action: 'archive' }, 'Archived.')}><Archive size={15} /><span className="msg-toolbtn-label">Archive</span></button>
                  <button type="button" className="msg-toolbtn" title="Report spam" onClick={() => void runBulkFor([detail.thread.id], { action: 'spam' }, 'Marked as spam.')}><ShieldAlert size={15} /><span className="msg-toolbtn-label">Spam</span></button>
                  <button type="button" className="msg-toolbtn" title="Delete" onClick={() => void runBulkFor([detail.thread.id], { action: folder === 'trash' ? 'deleteForever' : 'trash' }, folder === 'trash' ? 'Deleted forever.' : 'Moved to trash.')}><Trash2 size={15} /><span className="msg-toolbtn-label">Delete</span></button>
                  <button type="button" className="msg-toolbtn" title="Mark as unread" onClick={() => { void runBulkFor([detail.thread.id], { action: 'markUnread' }, 'Marked unread.'); setSelectedThreadId(null); }}><Mail size={15} /><span className="msg-toolbtn-label">Unread</span></button>
                  <Dropdown title="Snooze" icon={<Clock size={15} />} label="Snooze">
                    {(close) => (
                      <>
                        <p className="msg-menu-title">Snooze until</p>
                        {snoozeOptions().map((option) => (
                          <MenuItem key={option.key} icon={<Clock size={14} />} onClick={() => { close(); void runBulkFor([detail.thread.id], { action: 'snooze', until: option.until.toISOString() }, `Snoozed until ${option.label.toLowerCase()}.`); }}>
                            {option.label} <span className="msg-menu-detail">{option.detail}</span>
                          </MenuItem>
                        ))}
                        <CustomSnooze onPick={(date) => { close(); void runBulkFor([detail.thread.id], { action: 'snooze', until: date.toISOString() }, `Snoozed until ${formatFullDate(date.toISOString())}.`); }} />
                        {detail.thread.snoozedUntil && (
                          <MenuItem icon={<Clock size={14} />} onClick={() => { close(); void runBulkFor([detail.thread.id], { action: 'unsnooze' }, 'Snooze cleared.'); }}>Clear snooze</MenuItem>
                        )}
                      </>
                    )}
                  </Dropdown>
                  <button
                    type="button"
                    className={`msg-toolbtn${detail.thread.important ? ' on' : ''}`}
                    title={detail.thread.important ? 'Remove from Important' : 'Add to Important'}
                    onClick={() => void updateThread({ important: !detail.thread.important })}
                  >
                    <Bookmark size={15} fill={detail.thread.important ? 'currentColor' : 'none'} /><span className="msg-toolbtn-label">Important</span>
                  </button>
                  <Dropdown title="Move to" icon={<FolderMoveIcon />} label="Move to">
                    {(close) => (
                      <>
                        <p className="msg-menu-title">Move to</p>
                        <MenuItem icon={<Inbox size={14} />} onClick={() => { close(); void runBulkFor([detail.thread.id], { action: 'move', folder: 'INBOX' }, 'Moved to inbox.'); }}>Inbox</MenuItem>
                        <MenuItem icon={<Archive size={14} />} onClick={() => { close(); void runBulkFor([detail.thread.id], { action: 'archive' }, 'Archived.'); }}>Archive</MenuItem>
                        <MenuItem icon={<ShieldAlert size={14} />} onClick={() => { close(); void runBulkFor([detail.thread.id], { action: 'spam' }, 'Marked as spam.'); }}>Spam</MenuItem>
                        <MenuItem icon={<Trash2 size={14} />} onClick={() => { close(); void runBulkFor([detail.thread.id], { action: 'trash' }, 'Moved to trash.'); }}>Trash</MenuItem>
                      </>
                    )}
                  </Dropdown>
                  <Dropdown title="Apply label" icon={<Tag size={15} />} label="Label">
                    {(close) => (
                      <>
                        <p className="msg-menu-title">Labels</p>
                        {bootstrap.labels.length === 0 && <p className="msg-menu-empty">No labels yet</p>}
                        {bootstrap.labels.map((label) => {
                          const applied = detail.thread.labels.some((entry) => entry.id === label.id);
                          return (
                            <MenuItem key={label.id} icon={applied ? <Check size={14} /> : <span className="msg-label-dot" style={{ background: label.color }} />}
                              onClick={() => {
                                close();
                                void runBulkFor([detail.thread.id], { action: applied ? 'removeLabel' : 'addLabel', labelId: label.id },
                                  applied ? `Label “${label.name}” removed.` : `Label “${label.name}” applied.`);
                              }}>
                              {label.name}
                            </MenuItem>
                          );
                        })}
                        {canManage && <MenuItem icon={<Plus size={14} />} onClick={() => { close(); setLabelsModal({ create: true }); }}>Create new label</MenuItem>}
                      </>
                    )}
                  </Dropdown>
                  <Dropdown title="More actions" icon={<MoreHorizontal size={15} />} label="More" align="right">
                    {(close) => (
                      <>
                        <p className="msg-menu-title">Category</p>
                        {CATEGORIES.map((entry) => (
                          <MenuItem key={entry.key} icon={detail.thread.category === entry.enum ? <Check size={14} /> : undefined}
                            onClick={() => { close(); void updateThread({ category: entry.enum }); }}>
                            {entry.label}
                          </MenuItem>
                        ))}
                        <p className="msg-menu-title">Workflow</p>
                        <MenuItem icon={<Star size={14} />} onClick={() => { close(); void runBulkFor([detail.thread.id], { action: detail.thread && threads.find((t) => t.id === detail.thread.id)?.starred ? 'unstar' : 'star' }, 'Star updated.'); }}>
                          Toggle star
                        </MenuItem>
                      </>
                    )}
                  </Dropdown>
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
                      {message.folder === 'SCHEDULED' && message.sendState === 'QUEUED' && (
                        <div className="msg-banner msg-banner-info">
                          <CalendarClock size={14} /> Scheduled to send {formatFullDate(message.scheduledFor)} over SMTP.
                          <button type="button" className="dashboard-quiet-button" onClick={() => void cancelSchedule(message.id)}>Cancel send</button>
                        </div>
                      )}
                      {message.folder !== 'SCHEDULED' && message.sendState === 'QUEUED' && <div className="msg-banner msg-banner-info"><Send size={14} /> Queued for delivery over SMTP…</div>}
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

      {labelsModal && (
        <LabelsModal
          labels={bootstrap.labels}
          canManage={canManage}
          startCreate={labelsModal.create}
          onClose={() => setLabelsModal(null)}
          onChanged={refreshAll}
          setFlash={setFlash}
          onError={fail}
        />
      )}

      {composer && (
        <Composer
          state={composer}
          setState={setComposer}
          editorRef={editorRef}
          error={composerError}
          sending={sending}
          autosavedAt={autosavedAt}
          accounts={bootstrap.accounts}
          defaultAccountId={bootstrap.defaultAccountId}
          templates={templates}
          onAddFiles={addComposerFiles}
          onSubmit={submitComposer}
          onExec={execEditorCommand}
          onError={setComposerError}
          onEditorInput={() => setComposerTick((tick) => tick + 1)}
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
      clientToken: newClientToken(),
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

function bulkLabel(action: unknown) {
  const labels: Record<string, string> = {
    archive: 'Archived', trash: 'Moved to trash', deleteForever: 'Deleted forever', markRead: 'Marked read',
    markUnread: 'Marked unread', star: 'Starred', unstar: 'Star removed', markImportant: 'Marked important',
    unmarkImportant: 'Removed from Important', spam: 'Marked as spam', unspam: 'Moved to inbox', move: 'Moved',
    snooze: 'Snoozed', unsnooze: 'Snooze cleared', addLabel: 'Label applied', removeLabel: 'Label removed',
    setCategory: 'Category updated',
  };
  return labels[String(action)] ?? 'Updated';
}

function FolderMoveIcon() {
  return <Archive size={15} />;
}

function CustomSnooze({ onPick }: { onPick: (date: Date) => void }) {
  const [value, setValue] = useState('');
  return (
    <div className="msg-custom-snooze" onClick={(event) => event.stopPropagation()}>
      <input
        type="datetime-local"
        value={value}
        min={toLocalInputValue(new Date(Date.now() + 60_000))}
        onChange={(event) => setValue(event.target.value)}
        aria-label="Custom snooze time"
      />
      <button
        type="button"
        className="dashboard-quiet-button"
        disabled={!value}
        onClick={() => { if (value) onPick(new Date(value)); }}
      >
        Snooze
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Composer overlay — To/Cc/Bcc, rich text, templates, attachments, schedule
// ---------------------------------------------------------------------------

function Composer({
  state, setState, editorRef, error, sending, autosavedAt, accounts, defaultAccountId, templates,
  onAddFiles, onSubmit, onExec, onError, onEditorInput,
}: {
  state: ComposerState;
  setState: (value: ComposerState | null) => void;
  editorRef: MutableRefObject<HTMLDivElement | null>;
  error: string;
  sending: boolean;
  autosavedAt: string | null;
  accounts: AccountSummary[];
  defaultAccountId: string | null;
  templates: EmailTemplate[];
  onAddFiles: (files: FileList | null) => Promise<void>;
  onSubmit: (saveAsDraft: boolean, scheduledIso?: string) => Promise<void>;
  onExec: (command: string, value?: string) => void;
  onError: (message: string) => void;
  onEditorInput: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [accountId, setAccountId] = useState(defaultAccountId ?? '');
  const [templateId, setTemplateId] = useState('');
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleValue, setScheduleValue] = useState('');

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
    onEditorInput();
  };

  const scheduleOptions = snoozeOptions().slice(0, 3).map((option) => ({ key: option.key, label: `${option.label} · ${option.detail}`, until: option.until }));

  return (
    <div className="msg-composer-overlay" role="dialog" aria-modal="true" aria-label="Message composer">
      <div className="msg-composer">
        <header className="msg-composer-head">
          <h3>
            {state.draftId ? 'Edit draft' : state.mode === 'new' ? 'New message' : state.mode === 'forward' ? 'Forward message' : state.mode === 'replyAll' ? 'Reply to all' : 'Reply'}
          </h3>
          <div className="msg-composer-head-right">
            {autosavedAt && <span className="msg-autosave-hint" title={formatFullDate(autosavedAt)}>Draft autosaved · {formatDate(autosavedAt)}</span>}
            <button type="button" className="msg-star" onClick={() => setState(null)} aria-label="Close composer"><X size={17} /></button>
          </div>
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
          onInput={onEditorInput}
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
            <div className={`msg-schedule-wrap${scheduleOpen ? ' open' : ''}`}>
              <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void onSubmit(false)} disabled={sending}>
                <Send size={14} /> {sending ? 'Queuing…' : 'Send'}
              </button>
              <button
                type="button"
                className="dashboard-button dashboard-button-primary msg-schedule-caret"
                onClick={() => setScheduleOpen((value) => !value)}
                disabled={sending}
                aria-label="Schedule send"
                title="Schedule send"
              >
                <ChevronDown size={14} />
              </button>
              {scheduleOpen && (
                <>
                  <div className="msg-menu-backdrop" onClick={() => setScheduleOpen(false)} />
                  <div className="msg-menu-pop right msg-schedule-pop" role="menu">
                    <p className="msg-menu-title">Schedule send</p>
                    {scheduleOptions.map((option) => (
                      <MenuItem key={option.key} icon={<CalendarClock size={14} />} onClick={() => { setScheduleOpen(false); void onSubmit(false, option.until.toISOString()); }}>
                        {option.label}
                      </MenuItem>
                    ))}
                    <div className="msg-custom-snooze">
                      <input
                        type="datetime-local"
                        value={scheduleValue}
                        min={toLocalInputValue(new Date(Date.now() + 60_000))}
                        onChange={(event) => setScheduleValue(event.target.value)}
                        aria-label="Custom schedule time"
                      />
                      <button
                        type="button"
                        className="dashboard-quiet-button"
                        disabled={!scheduleValue}
                        onClick={() => { if (scheduleValue) { setScheduleOpen(false); void onSubmit(false, new Date(scheduleValue).toISOString()); } }}
                      >
                        Schedule
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Labels modal — create / rename / recolor / delete (server-persisted)
// ---------------------------------------------------------------------------

function LabelsModal({
  labels, canManage, startCreate, onClose, onChanged, setFlash, onError,
}: {
  labels: LabelSummary[];
  canManage: boolean;
  startCreate: boolean;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
  setFlash: (message: string) => void;
  onError: (error: unknown) => void;
}) {
  const [creating, setCreating] = useState(startCreate && canManage);
  const [name, setName] = useState('');
  const [color, setColor] = useState(LABEL_PALETTE[0]!);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState(LABEL_PALETTE[0]!);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await msgApi('/api/admin/messages/labels', { method: 'POST', body: JSON.stringify({ name: name.trim(), color }) });
      setFlash(`Label “${name.trim()}” created.`);
      setName('');
      setCreating(false);
      await onChanged();
    } catch (err) { onError(err); } finally { setBusy(false); }
  };

  const saveEdit = async (id: string) => {
    if (!editName.trim()) return;
    setBusy(true);
    try {
      await msgApi(`/api/admin/messages/labels/${id}`, { method: 'PATCH', body: JSON.stringify({ name: editName.trim(), color: editColor }) });
      setFlash('Label updated.');
      setEditingId(null);
      await onChanged();
    } catch (err) { onError(err); } finally { setBusy(false); }
  };

  const remove = async (label: LabelSummary) => {
    if (!window.confirm(`Delete the label “${label.name}”? It is removed from ${label.threadCount ?? 0} conversation(s).`)) return;
    try {
      await msgApi(`/api/admin/messages/labels/${label.id}`, { method: 'DELETE' });
      setFlash('Label deleted.');
      await onChanged();
    } catch (err) { onError(err); }
  };

  return (
    <div className="msg-composer-overlay msg-modal-overlay" role="dialog" aria-modal="true" aria-label="Manage labels" onClick={onClose}>
      <div className="msg-labels-modal" onClick={(event) => event.stopPropagation()}>
        <header className="msg-composer-head">
          <h3><Tag size={15} /> Manage labels</h3>
          <button type="button" className="msg-star" onClick={onClose} aria-label="Close"><X size={17} /></button>
        </header>

        {canManage && (
          <div className="msg-label-create">
            {creating ? (
              <>
                <input type="text" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} placeholder="Label name (e.g. Requires Response)" autoFocus />
                <div className="msg-palette">
                  {LABEL_PALETTE.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      className={`msg-swatch${color === swatch ? ' active' : ''}`}
                      style={{ background: swatch }}
                      onClick={() => setColor(swatch)}
                      aria-label={`Color ${swatch}`}
                    />
                  ))}
                </div>
                <div className="msg-label-actions">
                  <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void create()} disabled={busy || !name.trim()}><Check size={14} /> Create</button>
                  <button type="button" className="dashboard-button" onClick={() => { setCreating(false); setName(''); }}>Cancel</button>
                </div>
              </>
            ) : (
              <button type="button" className="dashboard-button" onClick={() => setCreating(true)}><Plus size={14} /> Create new label</button>
            )}
          </div>
        )}

        <div className="msg-labels-list">
          {labels.length === 0 && <p className="msg-menu-empty">No labels yet.</p>}
          {labels.map((label) => (
            <div key={label.id} className="msg-labels-row">
              {editingId === label.id ? (
                <>
                  <span className="msg-label-dot" style={{ background: editColor }} />
                  <input type="text" value={editName} onChange={(event) => setEditName(event.target.value)} maxLength={80} />
                  <div className="msg-palette">
                    {LABEL_PALETTE.map((swatch) => (
                      <button key={swatch} type="button" className={`msg-swatch${editColor === swatch ? ' active' : ''}`} style={{ background: swatch }} onClick={() => setEditColor(swatch)} aria-label={`Color ${swatch}`} />
                    ))}
                  </div>
                  <button type="button" className="dashboard-quiet-button" onClick={() => void saveEdit(label.id)} disabled={busy || !editName.trim()}><Check size={14} /> Save</button>
                  <button type="button" className="dashboard-quiet-button" onClick={() => setEditingId(null)}>Cancel</button>
                </>
              ) : (
                <>
                  <span className="msg-label-dot" style={{ background: label.color }} />
                  <span className="msg-labels-name">{label.name}</span>
                  <span className="msg-labels-count">{label.threadCount ?? 0} conversation{(label.threadCount ?? 0) === 1 ? '' : 's'}</span>
                  {canManage && (
                    <span className="msg-labels-actions">
                      <button type="button" className="dashboard-quiet-button" onClick={() => { setEditingId(label.id); setEditName(label.name); setEditColor(label.color); }}><Pencil size={13} /> Rename</button>
                      <button type="button" className="dashboard-quiet-button" onClick={() => void remove(label)}><Trash2 size={13} /></button>
                    </span>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Manage Subscriptions — EVFC newsletter mailing list (internal subscribers)
// ---------------------------------------------------------------------------

type SubscriberRow = {
  id: string;
  email: string;
  status: 'PENDING' | 'SUBSCRIBED' | 'UNSUBSCRIBED';
  source: string;
  consentAt: string;
  confirmedAt: string | null;
  unsubscribedAt: string | null;
  createdAt: string;
};

type CampaignRow = { id: string; subject: string; status: string; recipientCount: number; sentCount: number; failedCount: number; createdAt: string; sentAt: string | null };

function SubscriptionsView({ canManage, onError }: { canManage: boolean; onError: (error: unknown) => void }) {
  const [subscribers, setSubscribers] = useState<SubscriberRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [filter, setFilter] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [flashLocal, setFlashLocal] = useState('');

  const load = useCallback(async () => {
    if (!canManage) { setLoaded(true); return; }
    try {
      const [subs, camps] = await Promise.all([
        msgApi<{ subscribers: SubscriberRow[]; counts: Record<string, number> }>('/api/admin/newsletter/subscribers?limit=500'),
        msgApi<{ campaigns: CampaignRow[] }>('/api/admin/newsletter/campaigns').catch(() => ({ campaigns: [] as CampaignRow[] })),
      ]);
      setSubscribers(subs.subscribers);
      setCounts(subs.counts);
      setCampaigns(camps.campaigns);
      setLoaded(true);
    } catch (err) { onError(err); setLoaded(true); }
  }, [canManage, onError]);

  useEffect(() => { void load(); }, [load]);

  const removeSubscriber = async (subscriber: SubscriberRow) => {
    if (!window.confirm(`Remove ${subscriber.email} from the mailing list?`)) return;
    try {
      await msgApi(`/api/admin/newsletter/subscribers/${subscriber.id}`, { method: 'DELETE' });
      setFlashLocal(`${subscriber.email} removed from the list.`);
      await load();
    } catch (err) { onError(err); }
  };

  const exportCsv = async () => {
    try {
      const response = await fetch('/api/admin/newsletter/subscribers/export', { credentials: 'same-origin' });
      if (!response.ok) throw new Error('EXPORT_FAILED');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `evfc-newsletter-subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) { onError(err); }
  };

  const visible = filter
    ? subscribers.filter((subscriber) => subscriber.email.toLowerCase().includes(filter.toLowerCase()))
    : subscribers;

  return (
    <div className="msg-subscriptions">
      <div className="msg-section-head">
        <div>
          <p className="dashboard-section-kicker">MANAGE SUBSCRIPTIONS</p>
          <h2>Mailing list & newsletter communications</h2>
          <p className="admin-subtitle">
            EVFC newsletter subscribers captured from the website, with their consent status.
            Campaign writing and sending live in the Newsletter section of the staff dashboard.
          </p>
        </div>
        <div className="msg-label-actions">
          {canManage && <button type="button" className="dashboard-button" onClick={() => void exportCsv()}>Export CSV</button>}
          <button type="button" className="dashboard-quiet-button" onClick={() => void load()}><RefreshCw size={14} /> Refresh</button>
        </div>
      </div>

      {!canManage && (
        <div className="msg-banner msg-banner-info"><ShieldCheck size={15} /> Your role does not include newsletter management. Subscriber administration is available to Super Admin, Administrator and Content Editor roles.</div>
      )}

      {canManage && (
        <>
          {flashLocal && <div className="msg-banner msg-banner-info"><Check size={15} /> {flashLocal} <button type="button" onClick={() => setFlashLocal('')} aria-label="Dismiss"><X size={14} /></button></div>}

          <div className="msg-subscription-stats">
            <span className="msg-stat"><strong>{counts.SUBSCRIBED ?? 0}</strong> Subscribed</span>
            <span className="msg-stat"><strong>{counts.PENDING ?? 0}</strong> Pending</span>
            <span className="msg-stat"><strong>{counts.UNSUBSCRIBED ?? 0}</strong> Unsubscribed</span>
            <span className="msg-stat"><strong>{campaigns.length}</strong> Campaigns</span>
          </div>

          <div className="msg-list-search">
            <input type="search" placeholder="Filter subscribers…" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter subscribers" />
            <span className="msg-list-total">{visible.length} subscriber{visible.length === 1 ? '' : 's'}</span>
          </div>

          <div className="dashboard-table-wrap">
            <table className="dashboard-table">
              <thead><tr><th>Email</th><th>Status</th><th>Source</th><th>Subscribed</th><th>Actions</th></tr></thead>
              <tbody>
                {!loaded && <tr><td colSpan={5} className="dashboard-table-empty">Loading subscribers…</td></tr>}
                {loaded && visible.length === 0 && <tr><td colSpan={5} className="dashboard-table-empty">No subscribers match.</td></tr>}
                {visible.map((subscriber) => (
                  <tr key={subscriber.id}>
                    <td><strong>{subscriber.email}</strong></td>
                    <td><span className={`msg-chip${subscriber.status === 'SUBSCRIBED' ? ' msg-chip-unread' : ''}`}>{subscriber.status}</span></td>
                    <td><small>{subscriber.source}</small></td>
                    <td><small>{formatDate(subscriber.createdAt)}</small></td>
                    <td className="msg-row-actions">
                      <button type="button" className="dashboard-quiet-button" onClick={() => void removeSubscriber(subscriber)}><Trash2 size={13} /> Remove</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {campaigns.length > 0 && (
            <div className="msg-campaigns">
              <h4>Recent newsletter campaigns</h4>
              <div className="dashboard-table-wrap">
                <table className="dashboard-table">
                  <thead><tr><th>Subject</th><th>Status</th><th>Delivered</th><th>Sent</th></tr></thead>
                  <tbody>
                    {campaigns.slice(0, 10).map((campaign) => (
                      <tr key={campaign.id}>
                        <td>{campaign.subject}</td>
                        <td><span className="msg-chip">{campaign.status}</span></td>
                        <td><small>{campaign.sentCount}/{campaign.recipientCount}{campaign.failedCount > 0 && ` · ${campaign.failedCount} failed`}</small></td>
                        <td><small>{campaign.sentAt ? formatDate(campaign.sentAt) : '—'}</small></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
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
// Settings: signature, alerts, classification rules, retention, delivery log
// ---------------------------------------------------------------------------

const RULE_FIELDS = [
  { key: 'FROM', label: 'From contains' },
  { key: 'SUBJECT', label: 'Subject contains' },
  { key: 'BODY', label: 'Body contains' },
  { key: 'SOURCE', label: 'Source is' },
] as const;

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
  const [categoryRules, setCategoryRules] = useState<CategoryRule[]>(bootstrap.categoryRules ?? []);
  const [labelRules, setLabelRules] = useState<LabelRule[]>(bootstrap.labelRules ?? []);
  const [trashDays, setTrashDays] = useState(String(bootstrap.retention?.trashDays ?? 30));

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

  const saveCategoryRules = async () => {
    setBusy(true);
    try {
      await msgApi('/api/admin/messages/categories/rules', { method: 'PUT', body: JSON.stringify({ rules: categoryRules }) });
      setFlash('Classification rules saved. They apply to newly arriving conversations.');
      await onChanged();
    } catch (err) { onError(err); } finally { setBusy(false); }
  };

  const saveLabelRules = async () => {
    setBusy(true);
    try {
      await msgApi('/api/admin/messages/labels/rules', { method: 'PUT', body: JSON.stringify({ rules: labelRules }) });
      setFlash('Automatic label rules saved.');
      await onChanged();
    } catch (err) { onError(err); } finally { setBusy(false); }
  };

  const saveRetention = async () => {
    setBusy(true);
    try {
      const days = Number(trashDays);
      await msgApi('/api/admin/messages/retention', { method: 'PUT', body: JSON.stringify({ trashDays: days }) });
      setFlash(`Trash retention set to ${days} day${days === 1 ? '' : 's'}.`);
      await onChanged();
    } catch (err) { onError(err); } finally { setBusy(false); }
  };

  return (
    <div className="msg-settings">
      <div className="msg-section-head">
        <div>
          <p className="dashboard-section-kicker">MESSAGES & EMAIL CENTER SETTINGS</p>
          <h2>Signature, alerts, classification & retention</h2>
          <p className="admin-subtitle">Staff alerts are sent through the environment SMTP integration. Classification rules decide which category tab and labels new conversations land in — administrators always keep the final say by overriding any thread.</p>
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

      {canSettings && (
        <>
          <section className="dashboard-panel">
            <h3><Tag size={16} /> Category classification rules</h3>
            <p className="msg-form-hint">
              First matching enabled rule decides the category tab for new conversations. Unmatched mail falls back to EVFC source mapping
              (donations, partnerships, volunteers) and a sender heuristic — administrators can always re-categorize any thread.
            </p>
            <div className="msg-rules-list">
              {categoryRules.map((rule, index) => (
                <div key={index} className="msg-rule-row">
                  <select value={rule.category} onChange={(event) => setCategoryRules(categoryRules.map((entry, position) => position === index ? { ...entry, category: event.target.value } : entry))} aria-label="Category">
                    {CATEGORIES.map((entry) => <option key={entry.key} value={entry.enum}>{entry.label}</option>)}
                  </select>
                  <select value={rule.field} onChange={(event) => setCategoryRules(categoryRules.map((entry, position) => position === index ? { ...entry, field: event.target.value as CategoryRule['field'] } : entry))} aria-label="Field">
                    {RULE_FIELDS.map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}
                  </select>
                  <input type="text" value={rule.contains} maxLength={200} placeholder="text to match" onChange={(event) => setCategoryRules(categoryRules.map((entry, position) => position === index ? { ...entry, contains: event.target.value } : entry))} />
                  <label className="msg-check"><input type="checkbox" checked={rule.enabled} onChange={(event) => setCategoryRules(categoryRules.map((entry, position) => position === index ? { ...entry, enabled: event.target.checked } : entry))} /> On</label>
                  <button type="button" className="dashboard-quiet-button" onClick={() => setCategoryRules(categoryRules.filter((_, position) => position !== index))} aria-label="Remove rule"><Trash2 size={14} /></button>
                </div>
              ))}
              {categoryRules.length === 0 && <p className="msg-form-hint">No custom rules yet — source mapping and sender heuristics apply.</p>}
            </div>
            <div className="msg-account-form-actions">
              <button type="button" className="dashboard-quiet-button" onClick={() => setCategoryRules([...categoryRules, { category: 'PRIMARY', field: 'FROM', contains: '', enabled: true }])}><Plus size={14} /> Add rule</button>
              <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void saveCategoryRules()} disabled={busy || categoryRules.some((rule) => !rule.contains.trim())}><Check size={15} /> Save rules</button>
            </div>
          </section>

          <section className="dashboard-panel">
            <h3><Tag size={16} /> Automatic label rules</h3>
            <p className="msg-form-hint">Matching new conversations receive the label immediately; you can always add or remove labels by hand afterwards.</p>
            <div className="msg-rules-list">
              {labelRules.map((rule, index) => (
                <div key={index} className="msg-rule-row">
                  <select value={rule.labelId} onChange={(event) => setLabelRules(labelRules.map((entry, position) => position === index ? { ...entry, labelId: event.target.value } : entry))} aria-label="Label">
                    {bootstrap.labels.map((label) => <option key={label.id} value={label.id}>{label.name}</option>)}
                  </select>
                  <select value={rule.field} onChange={(event) => setLabelRules(labelRules.map((entry, position) => position === index ? { ...entry, field: event.target.value as LabelRule['field'] } : entry))} aria-label="Field">
                    {RULE_FIELDS.map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}
                  </select>
                  <input type="text" value={rule.contains} maxLength={200} placeholder="text to match" onChange={(event) => setLabelRules(labelRules.map((entry, position) => position === index ? { ...entry, contains: event.target.value } : entry))} />
                  <label className="msg-check"><input type="checkbox" checked={rule.enabled} onChange={(event) => setLabelRules(labelRules.map((entry, position) => position === index ? { ...entry, enabled: event.target.checked } : entry))} /> On</label>
                  <button type="button" className="dashboard-quiet-button" onClick={() => setLabelRules(labelRules.filter((_, position) => position !== index))} aria-label="Remove rule"><Trash2 size={14} /></button>
                </div>
              ))}
              {labelRules.length === 0 && <p className="msg-form-hint">No automatic label rules yet.</p>}
            </div>
            <div className="msg-account-form-actions">
              <button
                type="button"
                className="dashboard-quiet-button"
                disabled={bootstrap.labels.length === 0}
                onClick={() => setLabelRules([...labelRules, { labelId: bootstrap.labels[0]!.id, field: 'FROM', contains: '', enabled: true }])}
              >
                <Plus size={14} /> Add rule
              </button>
              <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void saveLabelRules()} disabled={busy || labelRules.some((rule) => !rule.contains.trim())}><Check size={15} /> Save rules</button>
            </div>
          </section>

          <section className="dashboard-panel">
            <h3><Trash2 size={16} /> Trash retention policy</h3>
            <p className="msg-form-hint">Conversations permanently purged after this many days in Trash — attachment files are deleted with them. The purge runs in the background; no dashboard visit required.</p>
            <div className="msg-retention-row">
              <label>Keep trash for
                <input type="number" min={1} max={365} value={trashDays} onChange={(event) => setTrashDays(event.target.value)} />
                days
              </label>
              <button type="button" className="dashboard-button dashboard-button-primary" onClick={() => void saveRetention()} disabled={busy || !Number(trashDays)}><Check size={15} /> Save retention</button>
            </div>
          </section>
        </>
      )}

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