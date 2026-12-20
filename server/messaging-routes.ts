import { Router, type Request, type Response, type NextFunction } from 'express';
import { rateLimit } from 'express-rate-limit';
import { randomUUID } from 'node:crypto';
import {
  EmailCategory,
  EmailDirection,
  EmailFolder,
  EmailSendState,
  MessageSource,
  MessageWorkflow,
  Prisma,
  type AdminRole,
} from '@prisma/client';
import { z } from 'zod';
import { getPrisma } from './db.js';
import { requireAdmin, requirePasswordChangeComplete } from './auth-routes.js';
import { hasTrustedOrigin } from './auth-security.js';
import { roleCan, type AdminPermission } from './permissions.js';
import {
  bulkActionSchema,
  categoryRulesSchema,
  emailAccountSchema,
  folderMoveSchema,
  labelRulesSchema,
  labelSchema,
  messageFlagSchema,
  normalizeAttachment,
  normalizeCategoryKey,
  noteSchema,
  notificationSettingsSchema,
  parseSearchQuery,
  renderTemplate,
  retentionSchema,
  sanitizeEmailHtml,
  searchFiltersActive,
  sendEmailSchema,
  signatureSchema,
  snoozeUntilFrom,
  sourceScopeForRole,
  templateSchema,
  threadUpdateSchema,
  totalAttachmentBytes,
  htmlToText,
  type NormalizedAttachment,
  type SearchFilters,
} from './messaging-rules.js';
import { encryptMailSecret } from './messaging-secrets.js';
import {
  testImapConnection,
  testSmtpConnection,
  type MailAccountConfig,
} from './messaging-transport.js';
import {
  deleteAttachmentFile,
  loadCategoryRules,
  loadLabelRules,
  loadNotificationSettings,
  loadRetention,
  loadSignature,
  notifyStaff,
  persistAttachment,
  resolveAttachmentFile,
  saveCategoryRules,
  saveLabelRules,
  saveNotificationSettings,
  saveRetention,
  saveSignature,
  scopeWhere,
  snippet,
  isUniqueViolation,
  type AdminScope,
} from './messaging-store.js';
import { enqueueOutboundDelivery, newOutboundMessageIdHeader, autoHtmlFromText } from './messaging-outbox.js';
import { markImapSeen, syncAccount, syncAllAccounts } from './messaging-imap.js';

export const messagesRouter = Router();

const sendLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });
const testLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
const syncLimiter = rateLimit({ windowMs: 60 * 1000, limit: 12, standardHeaders: true, legacyHeaders: false });

const FOLDERS = [
  'inbox', 'unread', 'starred', 'snoozed', 'important', 'scheduled',
  'sent', 'drafts', 'archived', 'spam', 'trash', 'all', 'assigned',
] as const;
type FolderKey = (typeof FOLDERS)[number];

messagesRouter.use(requireAdmin, requirePasswordChangeComplete);
messagesRouter.use((request, response, next) => {
  if (request.method === 'GET' || request.method === 'HEAD') { next(); return; }
  if (!hasTrustedOrigin(request)) { response.status(403).json({ error: 'UNTRUSTED_ORIGIN' }); return; }
  next();
});

function actor(response: Response) {
  return response.locals.adminUser as { id: string; email: string; fullName: string; role: AdminRole };
}

function requireMsgPermission(permission: AdminPermission) {
  return (_request: Request, response: Response, next: NextFunction) => {
    const admin = response.locals.adminUser as { role: AdminRole } | undefined;
    if (!admin) { response.status(401).json({ error: 'AUTH_REQUIRED' }); return; }
    if (!roleCan(admin.role, permission)) { response.status(403).json({ error: 'INSUFFICIENT_PERMISSION' }); return; }
    next();
  };
}

async function audit(
  adminId: string,
  action: string,
  entityType: string,
  entityId: string | null,
  details?: Record<string, unknown>,
) {
  const database = getPrisma();
  if (!database) return;
  await database.auditLog
    .create({ data: { actorId: adminId, action, entityType, entityId, requestId: randomUUID(), details: (details ?? undefined) as Prisma.InputJsonValue | undefined } })
    .catch(() => undefined);
}

function scopeOf(admin: { id: string; role: AdminRole }): AdminScope {
  return { id: admin.id, role: admin.role };
}

function zodError(response: Response, error: z.ZodError) {
  response.status(400).json({
    error: 'VALIDATION_FAILED',
    fields: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
  });
}

function routeParam(request: Request, name: string) {
  const value = request.params[name];
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

// ---------------------------------------------------------------------------
// Bootstrap: capabilities, folder counters, mailbox list, signature, alerts.
// ---------------------------------------------------------------------------

// Folder filters are built per request so the snooze boundary always compares
// against the current clock (a module-load timestamp would go stale).
function folderWhereFor(folder: FolderKey): Prisma.EmailThreadWhereInput {
  const snoozeInactive: Prisma.EmailThreadWhereInput = { OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: new Date() } }] };
  switch (folder) {
    case 'inbox': return { AND: [{ messages: { some: { folder: EmailFolder.INBOX } } }, snoozeInactive] };
    case 'unread': return { AND: [{ messages: { some: { folder: EmailFolder.INBOX, readAt: null, direction: EmailDirection.INBOUND } } }, snoozeInactive] };
    case 'starred': return { messages: { some: { starred: true } } };
    case 'snoozed': return { snoozedUntil: { gt: new Date() } };
    case 'important': return { AND: [{ important: true }, { NOT: { messages: { some: { folder: { in: [EmailFolder.SPAM, EmailFolder.TRASH] } } } } }] };
    case 'scheduled': return { messages: { some: { folder: EmailFolder.SCHEDULED } } };
    case 'sent': return { messages: { some: { folder: EmailFolder.SENT } } };
    case 'drafts': return { messages: { some: { folder: EmailFolder.DRAFTS } } };
    case 'archived': return { messages: { some: { folder: EmailFolder.ARCHIVED } } };
    case 'spam': return { messages: { some: { folder: EmailFolder.SPAM } } };
    case 'trash': return { messages: { some: { folder: EmailFolder.TRASH } } };
    case 'all': return {};
    case 'assigned': return { NOT: { assignedToId: null } };
  }
}

const unreadThreadWhere: Prisma.EmailThreadWhereInput = {
  messages: { some: { folder: EmailFolder.INBOX, readAt: null, direction: EmailDirection.INBOUND } },
};

type FolderCounts = Record<FolderKey, { total: number; unread: number }>;

async function folderCounts(admin: { id: string; role: AdminRole }): Promise<FolderCounts> {
  const database = getPrisma();
  if (!database) return Object.fromEntries(FOLDERS.map((folder) => [folder, { total: 0, unread: 0 }])) as FolderCounts;
  const base = scopeWhere(scopeOf(admin));
  const entries = await Promise.all(
    FOLDERS.map(async (folder) => {
      const clause: Prisma.EmailThreadWhereInput = folder === 'assigned' ? { assignedToId: admin.id } : folderWhereFor(folder);
      const withExtra = (extra: Prisma.EmailThreadWhereInput): Prisma.EmailThreadWhereInput =>
        ({ AND: [base, clause, extra].filter(Boolean) as Prisma.EmailThreadWhereInput[] });
      const total = await database.emailThread.count({ where: withExtra({}) });
      if (folder === 'unread') return [folder, { total, unread: total }] as const;
      const unread = await database.emailThread.count({ where: withExtra(unreadThreadWhere) });
      return [folder, { total, unread }] as const;
    }),
  );
  return Object.fromEntries(entries) as FolderCounts;
}

type AccountRow = Prisma.EmailAccountGetPayload<Record<string, never>>;

function serializeAccount(account: AccountRow, includeConfig: boolean) {
  const base = {
    id: account.id,
    address: account.address,
    displayName: account.displayName,
    department: account.department,
    enabled: account.enabled,
    isDefault: account.isDefault,
    fromName: account.fromName,
    replyTo: account.replyTo,
    lastSyncAt: account.lastSyncAt?.toISOString() ?? null,
    lastSyncError: account.lastSyncError,
    lastTestAt: account.lastTestAt?.toISOString() ?? null,
    lastTestError: account.lastTestError,
    createdAt: account.createdAt.toISOString(),
  };
  if (!includeConfig) return base;
  return {
    ...base,
    smtpHost: account.smtpHost,
    smtpPort: account.smtpPort,
    smtpEncryption: account.smtpEncryption,
    smtpUsername: account.smtpUsername,
    hasSmtpPassword: Boolean(account.smtpPasswordEnc),
    smtpTimeoutSec: account.smtpTimeoutSec,
    imapEnabled: account.imapEnabled,
    imapHost: account.imapHost,
    imapPort: account.imapPort,
    imapEncryption: account.imapEncryption,
    imapUsername: account.imapUsername,
    hasImapPassword: Boolean(account.imapPasswordEnc),
    imapFolder: account.imapFolder,
    imapLastUid: account.imapLastUid,
  };
}

messagesRouter.get('/bootstrap', requireMsgPermission('messages:read'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const admin = actor(response);
  const canSend = roleCan(admin.role, 'messages:send');
  const canManage = roleCan(admin.role, 'messages:manage');
  const canSettings = roleCan(admin.role, 'messages:settings');
  const canTemplates = roleCan(admin.role, 'messages:templates');
  try {
    const [folders, accounts, signature] = await Promise.all([
      folderCounts(admin),
      database.emailAccount.findMany({ orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] }),
      loadSignature(),
    ]);
    let staff: { id: string; fullName: string; role: AdminRole }[] = [];
    if (canManage) {
      const users = await database.adminUser.findMany({
        where: { disabledAt: null },
        select: { id: true, fullName: true, role: true },
        orderBy: { fullName: 'asc' },
      });
      staff = users.filter((user) => roleCan(user.role, 'messages:read'));
    }
    const notifications = canManage ? await loadNotificationSettings() : null;
    const enabledAccounts = accounts.filter((account) => account.enabled);
    const labels = await database.emailLabel.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true, color: true },
    });
    const [categoryRules, labelRules, retention] = await Promise.all([
      canSettings ? loadCategoryRules() : Promise.resolve(null),
      canSettings ? loadLabelRules() : Promise.resolve(null),
      canSettings ? loadRetention() : Promise.resolve(null),
    ]);
    response.json({
      capabilities: {
        canSend,
        canManage,
        canSettings,
        canTemplates,
        canManageSubscriptions: roleCan(admin.role, 'newsletter:manage'),
        scope: sourceScopeForRole(admin.role),
        staff,
      },
      accounts: accounts.map((account) => serializeAccount(account, canSettings)),
      defaultAccountId: enabledAccounts.find((account) => account.isDefault)?.id ?? enabledAccounts[0]?.id ?? null,
      folders,
      labels,
      categoryRules,
      labelRules,
      retention,
      signature,
      notifications,
    });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

// ---------------------------------------------------------------------------
// Thread list & detail
// ---------------------------------------------------------------------------

const threadQuerySchema = z.object({
  folder: z.enum(FOLDERS).default('inbox'),
  query: z.string().trim().max(300).optional(),
  category: z.string().trim().max(40).optional(),
  labelId: z.string().trim().max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

// Translates the Gmail-style search DSL into a thread-level Prisma filter.
// Every clause is scoped to threads the role can already see — search never
// widens access.
function searchToWhere(filters: SearchFilters): Prisma.EmailThreadWhereInput | undefined {
  const clauses: Prisma.EmailThreadWhereInput[] = [];
  if (filters.terms.length > 0) {
    const text = filters.terms.join(' ').slice(0, 200);
    clauses.push({
      OR: [
        { subject: { contains: text, mode: 'insensitive' } },
        { contactEmail: { contains: text, mode: 'insensitive' } },
        { messages: { some: { OR: [
          { bodyText: { contains: text, mode: 'insensitive' } },
          { fromEmail: { contains: text, mode: 'insensitive' } },
          { fromName: { contains: text, mode: 'insensitive' } },
          { subject: { contains: text, mode: 'insensitive' } },
        ] } } },
      ],
    });
  }
  if (filters.from) {
    clauses.push({
      OR: [
        { contactEmail: { contains: filters.from, mode: 'insensitive' } },
        { messages: { some: { OR: [
          { fromEmail: { contains: filters.from, mode: 'insensitive' } },
          { fromName: { contains: filters.from, mode: 'insensitive' } },
        ] } } },
      ],
    });
  }
  if (filters.to) {
    // Prisma's JSON path filter addresses one array slot at a time, so search
    // the first five To/Cc recipient positions (covers realistic mail).
    const recipientSlots = [0, 1, 2, 3, 4].flatMap((index) => [
      { toJson: { path: [String(index), 'email'], string_contains: filters.to!, mode: 'insensitive' as const } },
      { ccJson: { path: [String(index), 'email'], string_contains: filters.to!, mode: 'insensitive' as const } },
    ]);
    clauses.push({ messages: { some: { OR: recipientSlots } } });
  }
  if (filters.subject) clauses.push({ subject: { contains: filters.subject, mode: 'insensitive' } });
  if (filters.hasAttachment) clauses.push({ messages: { some: { attachments: { some: {} } } } });
  if (filters.before) clauses.push({ lastMessageAt: { lt: filters.before } });
  if (filters.after) clauses.push({ lastMessageAt: { gte: filters.after } });
  if (filters.unread) clauses.push(unreadThreadWhere);
  if (filters.starred) clauses.push({ messages: { some: { starred: true } } });
  if (filters.important) clauses.push({ important: true });
  if (filters.label) clauses.push({ labels: { some: { label: { name: { equals: filters.label, mode: 'insensitive' } } } } });
  if (filters.category) clauses.push({ category: filters.category as EmailCategory });
  if (filters.status) {
    const status = filters.status.toUpperCase() as MessageWorkflow;
    if (Object.values(MessageWorkflow).includes(status)) clauses.push({ status });
  }
  return clauses.length > 0 ? { AND: clauses } : undefined;
}

type ThreadListRow = Prisma.EmailThreadGetPayload<{
  include: {
    assignedTo: { select: { id: true; fullName: true } };
    account: { select: { address: true } };
    labels: { include: { label: { select: { id: true; name: true; color: true } } } };
    messages: { take: 1; orderBy: { receivedAt: 'desc' }; select: { direction: true; fromName: true; fromEmail: true; bodyText: true; receivedAt: true; folder: true; sendState: true; scheduledFor: true } };
  };
}>;

type ThreadFlags = { unread: number; total: number; starred: number; withAttachment: number };

function serializeThreadListItem(thread: ThreadListRow, flags: ThreadFlags) {
  const preview = thread.messages[0] ?? null;
  return {
    id: thread.id,
    subject: thread.subject,
    source: thread.source,
    status: thread.status,
    category: thread.category,
    important: thread.important,
    snoozedUntil: thread.snoozedUntil?.toISOString() ?? null,
    contactEmail: thread.contactEmail,
    lastMessageAt: thread.lastMessageAt.toISOString(),
    assignedTo: thread.assignedTo,
    accountId: thread.accountId,
    accountAddress: thread.account?.address ?? null,
    labels: thread.labels.map((entry) => entry.label),
    unreadCount: flags.unread,
    messageCount: flags.total,
    starred: flags.starred > 0,
    hasAttachment: flags.withAttachment > 0,
    preview: preview
      ? {
          direction: preview.direction,
          fromName: preview.fromName,
          fromEmail: preview.fromEmail,
          bodyText: snippet(preview.bodyText, 240),
          receivedAt: preview.receivedAt.toISOString(),
          folder: preview.folder,
          sendState: preview.sendState,
          scheduledFor: preview.scheduledFor?.toISOString() ?? null,
        }
      : null,
  };
}

const threadListInclude = {
  assignedTo: { select: { id: true, fullName: true } },
  account: { select: { address: true } },
  labels: { include: { label: { select: { id: true, name: true, color: true } } } },
  messages: {
    take: 1,
    orderBy: { receivedAt: 'desc' as const },
    select: { direction: true, fromName: true, fromEmail: true, bodyText: true, receivedAt: true, folder: true, sendState: true, scheduledFor: true },
  },
} satisfies Prisma.EmailThreadInclude;

async function loadThreadFlags(threadIds: string[]): Promise<Map<string, ThreadFlags>> {
  const database = getPrisma();
  const flags = new Map<string, ThreadFlags>();
  for (const id of threadIds) flags.set(id, { unread: 0, total: 0, starred: 0, withAttachment: 0 });
  if (!database || threadIds.length === 0) return flags;
  const [unread, totals, starred, attachmentThreads] = await Promise.all([
    database.emailMessage.groupBy({ by: ['threadId'], where: { threadId: { in: threadIds }, direction: EmailDirection.INBOUND, readAt: null, folder: EmailFolder.INBOX }, _count: { _all: true } }),
    database.emailMessage.groupBy({ by: ['threadId'], where: { threadId: { in: threadIds } }, _count: { _all: true } }),
    database.emailMessage.groupBy({ by: ['threadId'], where: { threadId: { in: threadIds }, starred: true }, _count: { _all: true } }),
    database.emailMessage.findMany({ where: { threadId: { in: threadIds }, attachments: { some: {} } }, select: { threadId: true } }),
  ]);
  for (const row of unread) flags.get(row.threadId)!.unread = row._count._all;
  for (const row of totals) flags.get(row.threadId)!.total = row._count._all;
  for (const row of starred) flags.get(row.threadId)!.starred = row._count._all;
  for (const row of attachmentThreads) flags.get(row.threadId)!.withAttachment = 1;
  return flags;
}

messagesRouter.get('/threads', requireMsgPermission('messages:read'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = threadQuerySchema.safeParse(request.query);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  const { folder, query, category, labelId, limit, offset } = parsed.data;
  try {
    const scope = scopeWhere(scopeOf(admin));
    const folderFilter: Prisma.EmailThreadWhereInput = folder === 'assigned' ? { assignedToId: admin.id } : folderWhereFor(folder);
    const filters = query ? parseSearchQuery(query) : null;
    const searchFilter = filters && searchFiltersActive(filters) ? searchToWhere(filters) : undefined;
    let categoryFilter: Prisma.EmailThreadWhereInput | undefined;
    if (category) {
      const resolved = normalizeCategoryKey(category);
      if (!resolved) { response.status(400).json({ error: 'VALIDATION_FAILED', fields: [{ path: 'category', message: 'Unknown category.' }] }); return; }
      categoryFilter = { category: resolved };
    }
    const labelFilter: Prisma.EmailThreadWhereInput | undefined = labelId
      ? { labels: { some: { labelId } } }
      : undefined;
    const where: Prisma.EmailThreadWhereInput = { AND: [scope, folderFilter, searchFilter, categoryFilter, labelFilter].filter(Boolean) as Prisma.EmailThreadWhereInput[] };
    // Tab badges are computed without the category filter so nothing hides silently.
    const baseWhere: Prisma.EmailThreadWhereInput = { AND: [scope, folderFilter, searchFilter, labelFilter].filter(Boolean) as Prisma.EmailThreadWhereInput[] };
    const [total, threads, categoryGroups] = await Promise.all([
      database.emailThread.count({ where }),
      database.emailThread.findMany({ where, orderBy: { lastMessageAt: 'desc' }, take: limit, skip: offset, include: threadListInclude }),
      database.emailThread.groupBy({ by: ['category'], where: baseWhere, _count: { _all: true } }),
    ]);
    const [counts, flags] = await Promise.all([folderCounts(admin), loadThreadFlags(threads.map((thread) => thread.id))]);
    const categoryCounts = Object.fromEntries(
      Object.values(EmailCategory).map((key) => [key, 0]),
    ) as Record<EmailCategory, number>;
    for (const group of categoryGroups) categoryCounts[group.category] = group._count._all;
    response.json({ threads: threads.map((thread) => serializeThreadListItem(thread, flags.get(thread.id)!)), total, counts, categoryCounts });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

type MessageRow = Prisma.EmailMessageGetPayload<{
  include: {
    attachments: true;
    notes: { include: { author: { select: { id: true; fullName: true } } }; orderBy: { createdAt: 'asc' } };
    account: { select: { address: true } };
  };
}>;

function serializeMessage(message: MessageRow) {
  const toArray = (value: Prisma.JsonValue | null): { name?: string | null; email: string }[] =>
    Array.isArray(value)
      ? value.filter((item): item is { name?: string | null; email: string } => typeof item === 'object' && item !== null && typeof (item as { email?: unknown }).email === 'string')
      : [];
  return {
    id: message.id,
    direction: message.direction,
    folder: message.folder,
    fromName: message.fromName,
    fromEmail: message.fromEmail,
    to: toArray(message.toJson),
    cc: toArray(message.ccJson),
    bcc: toArray(message.bccJson),
    subject: message.subject,
    bodyText: message.bodyText,
    bodyHtml: message.bodyHtml ? sanitizeEmailHtml(message.bodyHtml) : null,
    readAt: message.readAt?.toISOString() ?? null,
    starred: message.starred,
    sendState: message.sendState,
    attempts: message.attempts,
    lastSendError: message.lastSendError,
    nextAttemptAt: message.nextAttemptAt?.toISOString() ?? null,
    sentAt: message.sentAt?.toISOString() ?? null,
    scheduledFor: message.scheduledFor?.toISOString() ?? null,
    receivedAt: message.receivedAt.toISOString(),
    externalAt: message.externalAt?.toISOString() ?? null,
    draftSavedAt: message.draftSavedAt?.toISOString() ?? null,
    inReplyTo: message.inReplyTo,
    messageIdHeader: message.messageIdHeader,
    accountAddress: message.account?.address ?? null,
    attachments: message.attachments.map((attachment) => ({
      id: attachment.id,
      filename: attachment.filename,
      contentType: attachment.contentType,
      sizeBytes: attachment.sizeBytes,
    })),
    notes: message.notes.map((note) => ({
      id: note.id,
      body: note.body,
      createdAt: note.createdAt.toISOString(),
      author: note.author,
    })),
  };
}

const messageListInclude = {
  attachments: true,
  notes: { include: { author: { select: { id: true, fullName: true } } }, orderBy: { createdAt: 'asc' as const } },
  account: { select: { address: true } },
} satisfies Prisma.EmailMessageInclude;

async function loadVisibleThread(admin: { id: string; role: AdminRole }, threadId: string) {
  const database = getPrisma();
  if (!database) return null;
  const thread = await database.emailThread.findUnique({ where: { id: threadId } });
  if (!thread) return null;
  const scope = scopeWhere(scopeOf(admin));
  if (scope) {
    const visible = await database.emailThread.findFirst({ where: { id: threadId, AND: [scope] } });
    if (!visible) return null;
  }
  return thread;
}

messagesRouter.get('/threads/:id', requireMsgPermission('messages:read'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const admin = actor(response);
  try {
    const thread = await loadVisibleThread(admin, routeParam(request, 'id'));
    if (!thread) { response.status(404).json({ error: 'THREAD_NOT_FOUND' }); return; }
    const [detail, messages] = await Promise.all([
      database.emailThread.findUnique({
        where: { id: thread.id },
        include: {
          assignedTo: { select: { id: true, fullName: true } },
          account: { select: { address: true } },
          labels: { include: { label: { select: { id: true, name: true, color: true } } } },
          _count: { select: { messages: true } },
        },
      }),
      database.emailMessage.findMany({ where: { threadId: thread.id }, orderBy: { receivedAt: 'asc' }, include: messageListInclude }),
    ]);
    response.json({
      thread: {
        id: detail!.id,
        subject: detail!.subject,
        source: detail!.source,
        status: detail!.status,
        category: detail!.category,
        important: detail!.important,
        snoozedUntil: detail!.snoozedUntil?.toISOString() ?? null,
        labels: detail!.labels.map((entry) => entry.label),
        contactEmail: detail!.contactEmail,
        lastMessageAt: detail!.lastMessageAt.toISOString(),
        assignedTo: detail!.assignedTo,
        accountId: detail!.accountId,
        accountAddress: detail!.account?.address ?? null,
        messageCount: detail!._count.messages,
        externalKey: detail!.externalKey,
      },
      messages: messages.map(serializeMessage),
    });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

// ---------------------------------------------------------------------------
// Compose / reply / forward / draft
// ---------------------------------------------------------------------------

type SendBody = z.infer<typeof sendEmailSchema>;

async function normalizeAllAttachments(inputs: NonNullable<SendBody['attachments']>): Promise<NormalizedAttachment[] | { error: string }> {
  if (inputs.length > 0 && totalAttachmentBytes(inputs) > 25 * 1024 * 1024) return { error: 'ATTACHMENTS_TOO_LARGE' };
  const normalized: NormalizedAttachment[] = [];
  for (const input of inputs) {
    const result = normalizeAttachment(input);
    if ('error' in result) return result;
    normalized.push(result);
  }
  return normalized;
}

messagesRouter.post('/send', sendLimiter, requireMsgPermission('messages:send'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = sendEmailSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  const body = parsed.data;

  try {
    const attachments = await normalizeAllAttachments(body.attachments ?? []);
    if ('error' in attachments) { response.status(422).json({ error: attachments.error }); return; }

    let thread = body.threadId ? await loadVisibleThread(admin, body.threadId) : null;
    if (body.threadId && !thread) { response.status(404).json({ error: 'THREAD_NOT_FOUND' }); return; }

    let account: AccountRow | null = null;
    if (body.accountId) {
      account = await database.emailAccount.findUnique({ where: { id: body.accountId } });
      if (!account || !account.enabled) { response.status(409).json({ error: 'ACCOUNT_NOT_AVAILABLE' }); return; }
    } else {
      const accounts = await database.emailAccount.findMany({ where: { enabled: true }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] });
      account = accounts.find((item) => item.isDefault) ?? accounts[0] ?? null;
    }

    // Idempotency: a double-clicked or retried send returns the first message.
    const existing = await database.emailMessage.findUnique({ where: { clientToken: body.clientToken }, select: { id: true, threadId: true } });
    if (existing && existing.id !== body.draftId) {
      response.json({ message: { id: existing.id }, threadId: existing.threadId, duplicate: true });
      return;
    }

    // Editing an existing draft: update in place, then either keep it saved or
    // flip it into the outbound queue (never a second row, never a double send).
    if (body.draftId) {
      const draft = await database.emailMessage.findUnique({ where: { id: body.draftId }, include: { attachments: true } });
      if (!draft || draft.direction !== EmailDirection.DRAFT || draft.folder !== EmailFolder.DRAFTS) {
        response.status(409).json({ error: 'NOT_A_DRAFT' });
        return;
      }
      const draftThread = await loadVisibleThread(admin, draft.threadId);
      if (!draftThread) { response.status(404).json({ error: 'THREAD_NOT_FOUND' }); return; }
      for (const oldAttachment of draft.attachments) {
        await deleteAttachmentFile(oldAttachment.storagePath);
        await database.emailAttachment.deleteMany({ where: { id: oldAttachment.id } });
      }
      for (const attachment of attachments) {
        const storagePath = await persistAttachment(draft.id, attachment);
        await database.emailAttachment.create({
          data: { messageId: draft.id, filename: attachment.filename, contentType: attachment.contentType, sizeBytes: attachment.sizeBytes, storagePath },
        });
      }
      const now = new Date();
      const sending = body.saveAsDraft !== true;
      const scheduledFor = sending && body.scheduledFor ? new Date(body.scheduledFor) : null;
      const senderAddress = account?.address ?? process.env.EMAIL_FROM?.replace(/^.*<([^>]+)>.*$/, '$1').trim() ?? admin.email;
      const updated = await database.$transaction(async (transaction) => {
        const message = await transaction.emailMessage.update({
          where: { id: draft.id },
          data: {
            accountId: account?.id ?? draft.accountId,
            fromName: account?.fromName ?? draft.fromName ?? admin.fullName,
            fromEmail: senderAddress.slice(0, 254),
            toJson: body.to.map((email) => ({ email })),
            ...(body.cc?.length ? { ccJson: body.cc.map((email) => ({ email })) } : { ccJson: Prisma.DbNull }),
            ...(body.bcc?.length ? { bccJson: body.bcc.map((email) => ({ email })) } : { bccJson: Prisma.DbNull }),
            subject: body.subject.slice(0, 500),
            bodyText: (body.bodyText || (body.bodyHtml ? htmlToText(body.bodyHtml) : '')).slice(0, 200_000),
            bodyHtml: body.bodyHtml ? sanitizeEmailHtml(body.bodyHtml) : autoHtmlFromText(body.bodyText),
            draftSavedAt: sending ? null : now,
            ...(sending
              ? {
                  direction: EmailDirection.OUTBOUND,
                  folder: scheduledFor ? EmailFolder.SCHEDULED : EmailFolder.SENT,
                  sendState: EmailSendState.QUEUED,
                  nextAttemptAt: scheduledFor ?? now,
                  scheduledFor,
                  readAt: now,
                  lastSendError: null,
                }
              : {}),
          },
          include: messageListInclude,
        });
        await transaction.emailThread.update({
          where: { id: draftThread.id },
          data: { lastMessageAt: now, ...(sending && ['OPEN', 'PENDING_RESPONSE', 'IN_PROGRESS'].includes(draftThread.status) ? { status: MessageWorkflow.REPLIED } : {}) },
        });
        return message;
      });
      if (sending) {
        enqueueOutboundDelivery();
        await audit(admin.id, scheduledFor ? 'message.scheduled' : 'message.sent', 'EmailMessage', updated.id, { threadId: draftThread.id, mode: body.mode, draft: true, scheduledFor: scheduledFor?.toISOString() });
      } else {
        await audit(admin.id, 'message.draft_updated', 'EmailMessage', updated.id, { threadId: draftThread.id });
      }
      response.json({ message: serializeMessage(updated), threadId: draftThread.id, draft: !sending });
      return;
    }

    if (!thread) {
      thread = await database.emailThread.create({
        data: {
          subject: body.subject.slice(0, 500),
          source: MessageSource.MANUAL,
          contactEmail: body.to[0]!.slice(0, 254),
          accountId: account?.id ?? null,
        },
      });
    }

    const now = new Date();
    const senderAddress = account?.address ?? process.env.EMAIL_FROM?.replace(/^.*<([^>]+)>.*$/, '$1').trim() ?? admin.email;
    const messageIdHeader = newOutboundMessageIdHeader(senderAddress);
    const original = body.mode === 'reply' || body.mode === 'replyAll'
      ? await database.emailMessage.findFirst({
          where: { threadId: thread.id, direction: EmailDirection.INBOUND },
          orderBy: { receivedAt: 'desc' },
        })
      : null;
    const inReplyTo = (body.mode === 'reply' || body.mode === 'replyAll') ? original?.messageIdHeader ?? null : null;
    const referencesHeader = original
      ? [original.referencesHeader, original.messageIdHeader].filter(Boolean).join(' ').slice(0, 2000) || null
      : null;

    const bodyHtml = body.bodyHtml ? sanitizeEmailHtml(body.bodyHtml) : body.bodyText ? autoHtmlFromText(body.bodyText) : null;
    const bodyText = body.bodyText.trim() ? body.bodyText : body.bodyHtml ? htmlToText(body.bodyHtml) : '';
    const scheduledFor = !body.saveAsDraft && body.scheduledFor ? new Date(body.scheduledFor) : null;

    const created = await database.$transaction(async (transaction) => {
      const message = await transaction.emailMessage.create({
        data: {
          threadId: thread!.id,
          accountId: account?.id ?? null,
          direction: body.saveAsDraft ? EmailDirection.DRAFT : EmailDirection.OUTBOUND,
          folder: body.saveAsDraft ? EmailFolder.DRAFTS : scheduledFor ? EmailFolder.SCHEDULED : EmailFolder.SENT,
          clientToken: body.clientToken,
          messageIdHeader,
          inReplyTo,
          referencesHeader,
          fromName: account?.fromName ?? admin.fullName,
          fromEmail: senderAddress.slice(0, 254),
          toJson: body.to.map((email) => ({ email })),
          ...(body.cc?.length ? { ccJson: body.cc.map((email) => ({ email })) } : {}),
          ...(body.bcc?.length ? { bccJson: body.bcc.map((email) => ({ email })) } : {}),
          subject: body.subject.slice(0, 500),
          bodyText: bodyText.slice(0, 200_000),
          bodyHtml,
          readAt: body.saveAsDraft ? null : now,
          sendState: body.saveAsDraft ? null : EmailSendState.QUEUED,
          nextAttemptAt: body.saveAsDraft ? null : scheduledFor ?? now,
          scheduledFor,
          draftSavedAt: body.saveAsDraft ? now : null,
          receivedAt: now,
          externalAt: now,
        },
        include: messageListInclude,
      });
      for (const attachment of attachments) {
        const storagePath = await persistAttachment(message.id, attachment);
        await transaction.emailAttachment.create({
          data: {
            messageId: message.id,
            filename: attachment.filename,
            contentType: attachment.contentType,
            sizeBytes: attachment.sizeBytes,
            storagePath,
          },
        });
      }
      const threadNeedsReply = !body.saveAsDraft && (body.mode === 'reply' || body.mode === 'replyAll')
        && ['OPEN', 'PENDING_RESPONSE', 'IN_PROGRESS'].includes(thread!.status);
      await transaction.emailThread.update({
        where: { id: thread!.id },
        data: {
          lastMessageAt: now,
          accountId: thread!.accountId ?? account?.id ?? null,
          ...(threadNeedsReply ? { status: MessageWorkflow.REPLIED } : {}),
        },
      });
      const refreshed = await transaction.emailMessage.findUnique({ where: { id: message.id }, include: messageListInclude });
      return refreshed!;
    });

    if (!body.saveAsDraft) {
      enqueueOutboundDelivery();
      await audit(admin.id, scheduledFor ? 'message.scheduled' : 'message.sent', 'EmailMessage', created.id, {
        threadId: thread.id,
        mode: body.mode,
        recipients: body.to.length,
        scheduledFor: scheduledFor?.toISOString(),
      });
    } else {
      await audit(admin.id, 'message.draft_saved', 'EmailMessage', created.id, { threadId: thread.id });
    }

    response.status(201).json({ message: serializeMessage(created), threadId: thread.id, draft: body.saveAsDraft === true });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const duplicate = await database.emailMessage.findUnique({ where: { clientToken: body.clientToken }, select: { id: true, threadId: true } });
      if (duplicate) { response.json({ message: { id: duplicate.id }, threadId: duplicate.threadId, duplicate: true }); return; }
    }
    response.status(500).json({ error: 'MESSAGE_SEND_FAILED' });
  }
});

messagesRouter.patch('/messages/:id', requireMsgPermission('messages:send'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = messageFlagSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  try {
    const message = await database.emailMessage.findUnique({ where: { id: routeParam(request, 'id') }, select: { id: true, threadId: true, accountId: true, imapDedupeKey: true, readAt: true, direction: true } });
    if (!message) { response.status(404).json({ error: 'MESSAGE_NOT_FOUND' }); return; }
    const thread = await loadVisibleThread(admin, message.threadId);
    if (!thread) { response.status(404).json({ error: 'MESSAGE_NOT_FOUND' }); return; }

    const data: Prisma.EmailMessageUpdateInput = {};
    if (parsed.data.starred !== undefined) data.starred = parsed.data.starred;
    if (parsed.data.read !== undefined) data.readAt = parsed.data.read ? message.readAt ?? new Date() : null;
    const updated = await database.emailMessage.update({ where: { id: message.id }, data, include: messageListInclude });
    if (parsed.data.read === true && message.direction === EmailDirection.INBOUND) {
      void markImapSeen({ accountId: message.accountId, imapDedupeKey: message.imapDedupeKey, readAt: updated.readAt }).catch(() => undefined);
    }
    response.json(serializeMessage(updated));
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

messagesRouter.patch('/threads/:id', requireMsgPermission('messages:send'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = threadUpdateSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  try {
    const thread = await loadVisibleThread(admin, routeParam(request, 'id'));
    if (!thread) { response.status(404).json({ error: 'THREAD_NOT_FOUND' }); return; }

    const data: Prisma.EmailThreadUpdateInput = {};
    if (parsed.data.status !== undefined) data.status = parsed.data.status;
    if (parsed.data.category !== undefined) data.category = parsed.data.category;
    if (parsed.data.important !== undefined) data.important = parsed.data.important;
    if (parsed.data.assignedToId !== undefined) {
      const targetId = parsed.data.assignedToId;
      if (targetId === null) {
        data.assignedTo = { disconnect: true };
      } else {
        if (targetId !== admin.id && !roleCan(admin.role, 'messages:manage')) {
          response.status(403).json({ error: 'INSUFFICIENT_PERMISSION' });
          return;
        }
        const target = await database.adminUser.findFirst({ where: { id: targetId, disabledAt: null } });
        if (!target || !roleCan(target.role, 'messages:read')) { response.status(409).json({ error: 'ASSIGNEE_NOT_AVAILABLE' }); return; }
        data.assignedTo = { connect: { id: target.id } };
      }
    }
    const updated = await database.emailThread.update({
      where: { id: thread.id },
      data,
      include: { assignedTo: { select: { id: true, fullName: true } }, account: { select: { address: true } }, _count: { select: { messages: true } } },
    });

    if (parsed.data.assignedToId !== undefined && parsed.data.assignedToId !== thread.assignedToId) {
      await audit(admin.id, 'thread.assigned', 'EmailThread', thread.id, { assignedToId: parsed.data.assignedToId });
      if (parsed.data.assignedToId && parsed.data.assignedToId !== admin.id) {
        const assignee = await database.adminUser.findUnique({ where: { id: parsed.data.assignedToId }, select: { fullName: true } });
        void notifyStaff('assigned', {
          subject: `Message assigned to you — ${updated.subject}`.slice(0, 500),
          bodyText: `${admin.fullName} assigned a conversation in the EVFC Messages & Email Center to you.\n\nSubject: ${updated.subject}\nAssigned by: ${admin.fullName}`,
        }).catch(() => undefined);
        void assignee;
      }
    }
    if (parsed.data.status !== undefined && parsed.data.status !== thread.status) {
      await audit(admin.id, 'thread.status_changed', 'EmailThread', thread.id, { from: thread.status, to: parsed.data.status });
    }
    if (parsed.data.category !== undefined && parsed.data.category !== thread.category) {
      await audit(admin.id, 'thread.category_changed', 'EmailThread', thread.id, { from: thread.category, to: parsed.data.category });
    }
    if (parsed.data.important !== undefined && parsed.data.important !== thread.important) {
      await audit(admin.id, 'thread.important_changed', 'EmailThread', thread.id, { important: parsed.data.important });
    }
    response.json({
      id: updated.id,
      subject: updated.subject,
      source: updated.source,
      status: updated.status,
      category: updated.category,
      important: updated.important,
      snoozedUntil: updated.snoozedUntil?.toISOString() ?? null,
      contactEmail: updated.contactEmail,
      lastMessageAt: updated.lastMessageAt.toISOString(),
      assignedTo: updated.assignedTo,
      accountId: updated.accountId,
      accountAddress: updated.account?.address ?? null,
      messageCount: updated._count.messages,
    });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

messagesRouter.patch('/threads/:id/folder', requireMsgPermission('messages:send'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = folderMoveSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  try {
    const thread = await loadVisibleThread(admin, routeParam(request, 'id'));
    if (!thread) { response.status(404).json({ error: 'THREAD_NOT_FOUND' }); return; }
    await database.emailMessage.updateMany({ where: { threadId: thread.id }, data: { folder: parsed.data.folder } });
    await audit(admin.id, 'thread.moved', 'EmailThread', thread.id, { folder: parsed.data.folder });
    response.json({ ok: true, folder: parsed.data.folder });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

// ---------------------------------------------------------------------------
// Bulk organization: every toolbar / selection-bar action. Each thread is
// scope-checked before anything is written; one audit entry per operation.
// ---------------------------------------------------------------------------

messagesRouter.post('/threads/bulk', requireMsgPermission('messages:send'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = bulkActionSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  const body = parsed.data;
  try {
    const ids = [...new Set(body.threadIds)];
    // Validate every target first: bulk never half-applies on a bad id.
    const threads = await database.emailThread.findMany({ where: { id: { in: ids } }, select: { id: true } });
    if (threads.length !== ids.length) { response.status(404).json({ error: 'THREAD_NOT_FOUND' }); return; }
    const scope = scopeWhere(scopeOf(admin));
    if (scope) {
      const visible = await database.emailThread.count({ where: { id: { in: ids }, AND: [scope] } });
      if (visible !== ids.length) { response.status(403).json({ error: 'INSUFFICIENT_PERMISSION' }); return; }
    }
    const threadIds = threads.map((thread) => thread.id);
    const now = new Date();
    let affected = threadIds.length;

    switch (body.action) {
      case 'archive':
        await database.emailMessage.updateMany({ where: { threadId: { in: threadIds } }, data: { folder: EmailFolder.ARCHIVED } });
        break;
      case 'trash':
        await database.emailMessage.updateMany({ where: { threadId: { in: threadIds } }, data: { folder: EmailFolder.TRASH } });
        await database.emailThread.updateMany({ where: { id: { in: threadIds } }, data: { snoozedUntil: null } });
        break;
      case 'deleteForever': {
        const messages = await database.emailMessage.findMany({
          where: { threadId: { in: threadIds } },
          select: { id: true, threadId: true, folder: true, attachments: { select: { storagePath: true } } },
        });
        if (messages.some((message) => message.folder !== EmailFolder.TRASH)) {
          response.status(409).json({ error: 'MOVE_TO_TRASH_FIRST' });
          return;
        }
        for (const message of messages) {
          for (const attachment of message.attachments) await deleteAttachmentFile(attachment.storagePath);
        }
        await database.emailMessage.deleteMany({ where: { id: { in: messages.map((message) => message.id) } } });
        await database.emailThread.deleteMany({ where: { id: { in: threadIds } } });
        break;
      }
      case 'markRead':
        await database.emailMessage.updateMany({ where: { threadId: { in: threadIds }, readAt: null }, data: { readAt: now } });
        break;
      case 'markUnread':
        await database.emailMessage.updateMany({ where: { threadId: { in: threadIds }, readAt: { not: null } }, data: { readAt: null } });
        break;
      case 'star':
        await database.emailMessage.updateMany({ where: { threadId: { in: threadIds } }, data: { starred: true } });
        break;
      case 'unstar':
        await database.emailMessage.updateMany({ where: { threadId: { in: threadIds } }, data: { starred: false } });
        break;
      case 'markImportant':
        await database.emailThread.updateMany({ where: { id: { in: threadIds } }, data: { important: true } });
        break;
      case 'unmarkImportant':
        await database.emailThread.updateMany({ where: { id: { in: threadIds } }, data: { important: false } });
        break;
      case 'spam':
        await database.emailMessage.updateMany({ where: { threadId: { in: threadIds } }, data: { folder: EmailFolder.SPAM } });
        await database.emailThread.updateMany({ where: { id: { in: threadIds } }, data: { snoozedUntil: null } });
        break;
      case 'unspam':
        await database.emailMessage.updateMany({ where: { threadId: { in: threadIds }, folder: EmailFolder.SPAM }, data: { folder: EmailFolder.INBOX } });
        break;
      case 'move':
        await database.emailMessage.updateMany({ where: { threadId: { in: threadIds } }, data: { folder: body.folder } });
        if (body.folder !== EmailFolder.INBOX) {
          await database.emailThread.updateMany({ where: { id: { in: threadIds } }, data: { snoozedUntil: null } });
        }
        break;
      case 'snooze': {
        const until = snoozeUntilFrom(body.until, now);
        if (!until) { response.status(400).json({ error: 'VALIDATION_FAILED', fields: [{ path: 'until', message: 'Snooze time must be in the future (within 60 days).' }] }); return; }
        await database.emailThread.updateMany({ where: { id: { in: threadIds } }, data: { snoozedUntil: until } });
        break;
      }
      case 'unsnooze':
        await database.emailThread.updateMany({ where: { id: { in: threadIds } }, data: { snoozedUntil: null } });
        break;
      case 'addLabel': {
        const label = await database.emailLabel.findUnique({ where: { id: body.labelId }, select: { id: true } });
        if (!label) { response.status(404).json({ error: 'LABEL_NOT_FOUND' }); return; }
        await database.emailThreadLabel.createMany({
          data: threadIds.map((threadId) => ({ threadId, labelId: body.labelId, appliedBy: admin.id })),
          skipDuplicates: true,
        });
        break;
      }
      case 'removeLabel':
        await database.emailThreadLabel.deleteMany({ where: { threadId: { in: threadIds }, labelId: body.labelId } });
        break;
      case 'setCategory':
        await database.emailThread.updateMany({ where: { id: { in: threadIds } }, data: { category: body.category } });
        break;
      default:
        response.status(400).json({ error: 'VALIDATION_FAILED' });
        return;
    }

    await audit(admin.id, `threads.bulk.${body.action}`, 'EmailThread', null, { count: affected, ...(body.action === 'snooze' ? { until: body.until } : {}) });
    const counts = await folderCounts(admin);
    response.json({ ok: true, affected, counts });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

messagesRouter.post('/messages/:id/notes', requireMsgPermission('messages:send'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = noteSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  try {
    const message = await database.emailMessage.findUnique({ where: { id: routeParam(request, 'id') }, select: { id: true, threadId: true } });
    if (!message) { response.status(404).json({ error: 'MESSAGE_NOT_FOUND' }); return; }
    const thread = await loadVisibleThread(admin, message.threadId);
    if (!thread) { response.status(404).json({ error: 'MESSAGE_NOT_FOUND' }); return; }
    const note = await database.emailInternalNote.create({
      data: { messageId: message.id, authorId: admin.id, body: parsed.data.body.slice(0, 10_000) },
      include: { author: { select: { id: true, fullName: true } } },
    });
    await audit(admin.id, 'message.note_added', 'EmailMessage', message.id, { threadId: thread.id });
    response.status(201).json({ id: note.id, body: note.body, createdAt: note.createdAt.toISOString(), author: note.author });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

messagesRouter.delete('/messages/:id', requireMsgPermission('messages:send'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const admin = actor(response);
  try {
    const message = await database.emailMessage.findUnique({ where: { id: routeParam(request, 'id') }, include: { attachments: true } });
    if (!message) { response.status(404).json({ error: 'MESSAGE_NOT_FOUND' }); return; }
    if (message.direction !== EmailDirection.DRAFT || message.folder !== EmailFolder.DRAFTS) {
      response.status(409).json({ error: 'ONLY_DRAFTS_CAN_BE_DELETED' });
      return;
    }
    const thread = await loadVisibleThread(admin, message.threadId);
    if (!thread) { response.status(404).json({ error: 'MESSAGE_NOT_FOUND' }); return; }
    for (const attachment of message.attachments) await deleteAttachmentFile(attachment.storagePath);
    await database.emailMessage.delete({ where: { id: message.id } });
    const remaining = await database.emailMessage.count({ where: { threadId: thread.id } });
    if (remaining === 0) await database.emailThread.delete({ where: { id: thread.id } }).catch(() => undefined);
    await audit(admin.id, 'message.draft_deleted', 'EmailMessage', message.id, {});
    response.json({ ok: true });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

messagesRouter.post('/messages/:id/retry', requireMsgPermission('messages:send'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const admin = actor(response);
  try {
    const message = await database.emailMessage.findUnique({ where: { id: routeParam(request, 'id') }, select: { id: true, threadId: true, direction: true, sendState: true } });
    if (!message || message.direction !== EmailDirection.OUTBOUND) { response.status(404).json({ error: 'MESSAGE_NOT_FOUND' }); return; }
    if (message.sendState !== EmailSendState.FAILED) { response.status(409).json({ error: 'MESSAGE_NOT_FAILED' }); return; }
    const thread = await loadVisibleThread(admin, message.threadId);
    if (!thread) { response.status(404).json({ error: 'MESSAGE_NOT_FOUND' }); return; }
    await database.emailMessage.update({
      where: { id: message.id },
      data: { sendState: EmailSendState.QUEUED, nextAttemptAt: new Date(), attempts: 0, lastSendError: null },
    });
    enqueueOutboundDelivery();
    await audit(admin.id, 'message.retried', 'EmailMessage', message.id, { threadId: thread.id });
    response.json({ ok: true });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

// Cancel a scheduled send: the message returns to Drafts, fully editable.
messagesRouter.post('/messages/:id/cancel-schedule', requireMsgPermission('messages:send'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const admin = actor(response);
  try {
    const message = await database.emailMessage.findUnique({ where: { id: routeParam(request, 'id') }, select: { id: true, threadId: true, folder: true, sendState: true, scheduledFor: true } });
    if (!message) { response.status(404).json({ error: 'MESSAGE_NOT_FOUND' }); return; }
    if (message.folder !== EmailFolder.SCHEDULED || message.sendState !== EmailSendState.QUEUED || !message.scheduledFor) {
      response.status(409).json({ error: 'NOT_SCHEDULED' });
      return;
    }
    const thread = await loadVisibleThread(admin, message.threadId);
    if (!thread) { response.status(404).json({ error: 'MESSAGE_NOT_FOUND' }); return; }
    const updated = await database.emailMessage.update({
      where: { id: message.id },
      data: {
        direction: EmailDirection.DRAFT,
        folder: EmailFolder.DRAFTS,
        sendState: null,
        nextAttemptAt: null,
        scheduledFor: null,
        attempts: 0,
        lastSendError: null,
        draftSavedAt: new Date(),
      },
      include: messageListInclude,
    });
    await audit(admin.id, 'message.schedule_cancelled', 'EmailMessage', message.id, { threadId: thread.id });
    response.json({ message: serializeMessage(updated) });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

messagesRouter.get('/messages/:id/attachments/:attachmentId', requireMsgPermission('messages:read'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const admin = actor(response);
  try {
    const message = await database.emailMessage.findUnique({ where: { id: routeParam(request, 'id') }, select: { id: true, threadId: true } });
    if (!message) { response.status(404).json({ error: 'ATTACHMENT_NOT_FOUND' }); return; }
    const thread = await loadVisibleThread(admin, message.threadId);
    if (!thread) { response.status(404).json({ error: 'ATTACHMENT_NOT_FOUND' }); return; }
    const attachment = await database.emailAttachment.findFirst({ where: { id: routeParam(request, 'attachmentId'), messageId: message.id } });
    if (!attachment) { response.status(404).json({ error: 'ATTACHMENT_NOT_FOUND' }); return; }
    const file = await resolveAttachmentFile(attachment.storagePath);
    if (!file) { response.status(404).json({ error: 'ATTACHMENT_MISSING' }); return; }
    response.setHeader('Content-Type', attachment.contentType);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Disposition', `attachment; filename="${attachment.filename.replace(/"/g, '')}"`);
    response.setHeader('Cache-Control', 'private, no-store');
    const { createReadStream } = await import('node:fs');
    createReadStream(file.absolute).pipe(response);
  } catch {
    if (!response.headersSent) response.status(503).json({ error: 'ATTACHMENT_UNAVAILABLE' });
  }
});

// ---------------------------------------------------------------------------
// Labels (Super Admin + Administrator manage; everyone with read sees them)
// ---------------------------------------------------------------------------

messagesRouter.get('/labels', requireMsgPermission('messages:read'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  try {
    const [labels, usage] = await Promise.all([
      database.emailLabel.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, color: true, createdAt: true } }),
      database.emailThreadLabel.groupBy({ by: ['labelId'], _count: { _all: true } }),
    ]);
    const usageByLabel = new Map(usage.map((row) => [row.labelId, row._count._all]));
    response.json({
      labels: labels.map((label) => ({ ...label, createdAt: label.createdAt.toISOString(), threadCount: usageByLabel.get(label.id) ?? 0 })),
    });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

messagesRouter.post('/labels', requireMsgPermission('messages:manage'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = labelSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  try {
    const created = await database.emailLabel.create({
      data: { name: parsed.data.name, color: parsed.data.color.toUpperCase(), createdById: admin.id },
    });
    await audit(admin.id, 'email_label.created', 'EmailLabel', created.id, { name: created.name });
    response.status(201).json({ id: created.id, name: created.name, color: created.color, threadCount: 0 });
  } catch (error) {
    if (isUniqueViolation(error)) { response.status(409).json({ error: 'LABEL_NAME_EXISTS' }); return; }
    response.status(500).json({ error: 'LABEL_SAVE_FAILED' });
  }
});

messagesRouter.patch('/labels/:id', requireMsgPermission('messages:manage'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = labelSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  try {
    const existing = await database.emailLabel.findUnique({ where: { id: routeParam(request, 'id') } });
    if (!existing) { response.status(404).json({ error: 'LABEL_NOT_FOUND' }); return; }
    const updated = await database.emailLabel.update({
      where: { id: existing.id },
      data: { name: parsed.data.name, color: parsed.data.color.toUpperCase() },
    });
    await audit(admin.id, 'email_label.updated', 'EmailLabel', updated.id, { name: updated.name });
    response.json({ id: updated.id, name: updated.name, color: updated.color });
  } catch (error) {
    if (isUniqueViolation(error)) { response.status(409).json({ error: 'LABEL_NAME_EXISTS' }); return; }
    response.status(500).json({ error: 'LABEL_SAVE_FAILED' });
  }
});

messagesRouter.delete('/labels/:id', requireMsgPermission('messages:manage'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const admin = actor(response);
  try {
    const existing = await database.emailLabel.findUnique({ where: { id: routeParam(request, 'id') } });
    if (!existing) { response.status(404).json({ error: 'LABEL_NOT_FOUND' }); return; }
    await database.emailLabel.delete({ where: { id: existing.id } }); // thread links cascade
    // Drop automatic rules that referenced the deleted label.
    const rules = await loadLabelRules();
    const remaining = rules.filter((rule) => rule.labelId !== existing.id);
    if (remaining.length !== rules.length) await saveLabelRules(remaining);
    await audit(admin.id, 'email_label.deleted', 'EmailLabel', existing.id, { name: existing.name });
    response.json({ ok: true });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

// ---------------------------------------------------------------------------
// Classification rules & retention (Super Admin)
// ---------------------------------------------------------------------------

messagesRouter.get('/categories/rules', requireMsgPermission('messages:settings'), async (_request, response) => {
  response.json({ rules: await loadCategoryRules() });
});

messagesRouter.put('/categories/rules', requireMsgPermission('messages:settings'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = categoryRulesSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  try {
    await saveCategoryRules(parsed.data.rules);
    await audit(admin.id, 'email_category_rules.updated', 'SiteSetting', 'email.categoryRules', { count: parsed.data.rules.length });
    response.json({ rules: parsed.data.rules });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

messagesRouter.get('/labels/rules', requireMsgPermission('messages:settings'), async (_request, response) => {
  response.json({ rules: await loadLabelRules() });
});

messagesRouter.put('/labels/rules', requireMsgPermission('messages:settings'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = labelRulesSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  try {
    const known = await database.emailLabel.findMany({ select: { id: true } });
    const knownIds = new Set(known.map((label) => label.id));
    if (parsed.data.rules.some((rule) => !knownIds.has(rule.labelId))) {
      response.status(409).json({ error: 'LABEL_NOT_FOUND' });
      return;
    }
    await saveLabelRules(parsed.data.rules);
    await audit(admin.id, 'email_label_rules.updated', 'SiteSetting', 'email.labelRules', { count: parsed.data.rules.length });
    response.json({ rules: parsed.data.rules });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

messagesRouter.get('/retention', requireMsgPermission('messages:settings'), async (_request, response) => {
  response.json(await loadRetention());
});

messagesRouter.put('/retention', requireMsgPermission('messages:settings'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = retentionSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  try {
    await saveRetention(parsed.data);
    await audit(admin.id, 'email_retention.updated', 'SiteSetting', 'email.retention', parsed.data);
    response.json(parsed.data);
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

// ---------------------------------------------------------------------------
// Email accounts & mailboxes (Super Admin)
// ---------------------------------------------------------------------------

function toMailConfig(account: AccountRow): MailAccountConfig {
  return {
    id: account.id,
    address: account.address,
    fromName: account.fromName,
    replyTo: account.replyTo,
    smtpHost: account.smtpHost,
    smtpPort: account.smtpPort,
    smtpEncryption: account.smtpEncryption,
    smtpUsername: account.smtpUsername,
    smtpPasswordEnc: account.smtpPasswordEnc,
    smtpTimeoutSec: account.smtpTimeoutSec,
    imapEnabled: account.imapEnabled,
    imapHost: account.imapHost,
    imapPort: account.imapPort,
    imapEncryption: account.imapEncryption,
    imapUsername: account.imapUsername,
    imapPasswordEnc: account.imapPasswordEnc,
    imapFolder: account.imapFolder,
  };
}

messagesRouter.get('/accounts', requireMsgPermission('messages:settings'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  try {
    const accounts = await database.emailAccount.findMany({ orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] });
    response.json({ accounts: accounts.map((account) => serializeAccount(account, true)) });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

messagesRouter.post('/accounts', requireMsgPermission('messages:settings'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = emailAccountSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  const input = parsed.data;
  try {
    const created = await database.$transaction(async (transaction) => {
      if (input.isDefault) await transaction.emailAccount.updateMany({ data: { isDefault: false } });
      return transaction.emailAccount.create({
        data: {
          address: input.address,
          displayName: input.displayName,
          department: input.department || null,
          enabled: input.enabled ?? true,
          isDefault: input.isDefault ?? false,
          fromName: input.fromName || null,
          replyTo: input.replyTo || null,
          smtpHost: input.smtp.host,
          smtpPort: input.smtp.port,
          smtpEncryption: input.smtp.encryption,
          smtpUsername: input.smtp.username || null,
          smtpPasswordEnc: input.smtp.password ? encryptMailSecret(input.smtp.password) : null,
          smtpTimeoutSec: input.smtp.timeoutSec ?? 30,
          imapEnabled: input.imap?.enabled ?? false,
          imapHost: input.imap?.host || null,
          imapPort: input.imap?.port ?? (input.imap?.enabled ? 993 : null),
          imapEncryption: input.imap?.encryption ?? 'SSL',
          imapUsername: input.imap?.username || null,
          imapPasswordEnc: input.imap?.password ? encryptMailSecret(input.imap.password) : null,
          imapFolder: input.imap?.folder?.trim() || 'INBOX',
          createdById: admin.id,
        },
      });
    });
    await audit(admin.id, 'email_account.created', 'EmailAccount', created.id, { address: created.address });
    response.status(201).json(serializeAccount(created, true));
  } catch (error) {
    if (isUniqueViolation(error)) { response.status(409).json({ error: 'ADDRESS_ALREADY_EXISTS' }); return; }
    response.status(500).json({ error: 'ACCOUNT_SAVE_FAILED' });
  }
});

messagesRouter.patch('/accounts/:id', requireMsgPermission('messages:settings'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = emailAccountSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  const input = parsed.data;
  try {
    const existing = await database.emailAccount.findUnique({ where: { id: routeParam(request, 'id') } });
    if (!existing) { response.status(404).json({ error: 'ACCOUNT_NOT_FOUND' }); return; }
    const updated = await database.$transaction(async (transaction) => {
      if (input.isDefault) await transaction.emailAccount.updateMany({ data: { isDefault: false } });
      return transaction.emailAccount.update({
        where: { id: existing.id },
        data: {
          address: input.address,
          displayName: input.displayName,
          department: input.department || null,
          enabled: input.enabled ?? existing.enabled,
          isDefault: input.isDefault ?? existing.isDefault,
          fromName: input.fromName || null,
          replyTo: input.replyTo || null,
          smtpHost: input.smtp.host,
          smtpPort: input.smtp.port,
          smtpEncryption: input.smtp.encryption,
          smtpUsername: input.smtp.username || null,
          // Write-only secrets: a blank password keeps the stored value.
          ...(input.smtp.password ? { smtpPasswordEnc: encryptMailSecret(input.smtp.password) } : {}),
          smtpTimeoutSec: input.smtp.timeoutSec ?? existing.smtpTimeoutSec,
          imapEnabled: input.imap?.enabled ?? false,
          imapHost: input.imap?.host || null,
          imapPort: input.imap?.port ?? null,
          imapEncryption: input.imap?.encryption ?? existing.imapEncryption,
          imapUsername: input.imap?.username || null,
          ...(input.imap?.password ? { imapPasswordEnc: encryptMailSecret(input.imap.password) } : {}),
          imapFolder: input.imap?.folder?.trim() || existing.imapFolder,
        },
      });
    });
    await audit(admin.id, 'email_account.updated', 'EmailAccount', updated.id, { address: updated.address });
    response.json(serializeAccount(updated, true));
  } catch (error) {
    if (isUniqueViolation(error)) { response.status(409).json({ error: 'ADDRESS_ALREADY_EXISTS' }); return; }
    response.status(500).json({ error: 'ACCOUNT_SAVE_FAILED' });
  }
});

messagesRouter.delete('/accounts/:id', requireMsgPermission('messages:settings'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const admin = actor(response);
  try {
    const existing = await database.emailAccount.findUnique({ where: { id: routeParam(request, 'id') } });
    if (!existing) { response.status(404).json({ error: 'ACCOUNT_NOT_FOUND' }); return; }
    await database.emailAccount.delete({ where: { id: existing.id } });
    await audit(admin.id, 'email_account.deleted', 'EmailAccount', existing.id, { address: existing.address });
    response.json({ ok: true });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

const testRequestSchema = z.object({
  kind: z.enum(['smtp', 'imap']),
  id: z.string().min(1).max(64).optional(),
  config: emailAccountSchema.optional(),
});

function inlineMailConfig(input: z.infer<typeof emailAccountSchema>, stored: AccountRow | null, kind: 'smtp' | 'imap'): MailAccountConfig {
  const smtpPassword = input.smtp.password
    ? encryptMailSecret(input.smtp.password)
    : stored?.smtpPasswordEnc ?? null;
  const imapPassword = input.imap?.password
    ? encryptMailSecret(input.imap.password)
    : stored?.imapPasswordEnc ?? null;
  return {
    id: stored?.id ?? 'test',
    address: input.address,
    fromName: input.fromName ?? null,
    replyTo: input.replyTo ?? null,
    smtpHost: input.smtp.host,
    smtpPort: input.smtp.port,
    smtpEncryption: input.smtp.encryption,
    smtpUsername: input.smtp.username ?? null,
    smtpPasswordEnc: smtpPassword,
    smtpTimeoutSec: input.smtp.timeoutSec ?? 30,
    imapEnabled: input.imap?.enabled ?? false,
    imapHost: input.imap?.host ?? null,
    imapPort: input.imap?.port ?? null,
    imapEncryption: input.imap?.encryption ?? 'SSL',
    imapUsername: input.imap?.username ?? null,
    imapPasswordEnc: imapPassword,
    imapFolder: input.imap?.folder?.trim() || stored?.imapFolder || 'INBOX',
  };
}

messagesRouter.post('/accounts/test', testLimiter, requireMsgPermission('messages:settings'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = testRequestSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  const { kind, id, config } = parsed.data;
  try {
    let stored: AccountRow | null = null;
    if (id) {
      stored = await database.emailAccount.findUnique({ where: { id } });
      if (!stored) { response.status(404).json({ error: 'ACCOUNT_NOT_FOUND' }); return; }
    }
    const mailConfig = config
      ? inlineMailConfig(config, stored, kind)
      : stored
        ? toMailConfig(stored)
        : null;
    if (!mailConfig) { response.status(400).json({ error: 'CONFIG_REQUIRED' }); return; }

    const result = kind === 'smtp'
      ? { kind: 'smtp' as const, ...(await testSmtpConnection(mailConfig)) }
      : { kind: 'imap' as const, ...(await testImapConnection(mailConfig)) };
    if (stored) {
      await database.emailAccount.update({
        where: { id: stored.id },
        data: { lastTestAt: new Date(), lastTestError: result.ok ? null : result.error.slice(0, 1000) },
      }).catch(() => undefined);
    }
    await audit(admin.id, 'email_account.tested', 'EmailAccount', stored?.id ?? null, { kind, ok: result.ok });
    if (result.ok) response.json(result.kind === 'imap' ? { ok: true, folder: result.folder, uidValidity: result.uidValidity } : { ok: true });
    else response.status(422).json({ ok: false, error: result.error });
  } catch (error) {
    response.status(500).json({ ok: false, error: error instanceof Error ? error.message.slice(0, 1000) : 'TEST_FAILED' });
  }
});

messagesRouter.post('/sync', syncLimiter, requireMsgPermission('messages:manage'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const admin = actor(response);
  const accountId = typeof request.body?.accountId === 'string' ? request.body.accountId : null;
  try {
    if (accountId) {
      const account = await database.emailAccount.findUnique({ where: { id: accountId } });
      if (!account) { response.status(404).json({ error: 'ACCOUNT_NOT_FOUND' }); return; }
      const result = await syncAccount(account);
      await audit(admin.id, 'email_sync.triggered', 'EmailAccount', account.id, { imported: result.imported });
      response.json({ results: [{ accountId: account.id, address: account.address, ...result }] });
      return;
    }
    const results = await syncAllAccounts();
    await audit(admin.id, 'email_sync.triggered', 'EmailAccount', null, { accounts: results.length });
    response.json({ results });
  } catch (error) {
    response.status(500).json({ error: 'SYNC_FAILED', message: error instanceof Error ? error.message.slice(0, 500) : undefined });
  }
});

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

messagesRouter.get('/templates', requireMsgPermission('messages:read'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  try {
    const templates = await database.emailTemplate.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }] });
    response.json({
      templates: templates.map((template) => ({
        id: template.id,
        key: template.key,
        name: template.name,
        category: template.category,
        subject: template.subject,
        bodyText: template.bodyText,
        bodyHtml: template.bodyHtml,
        description: template.description,
        enabled: template.enabled,
        updatedAt: template.updatedAt.toISOString(),
      })),
    });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

messagesRouter.post('/templates', requireMsgPermission('messages:templates'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = templateSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  try {
    const created = await database.emailTemplate.create({
      data: {
        key: parsed.data.key,
        name: parsed.data.name,
        category: parsed.data.category ?? 'ACKNOWLEDGEMENT',
        subject: parsed.data.subject,
        bodyText: parsed.data.bodyText,
        bodyHtml: parsed.data.bodyHtml ? sanitizeEmailHtml(parsed.data.bodyHtml) : null,
        description: parsed.data.description || null,
        enabled: parsed.data.enabled ?? true,
        updatedById: admin.id,
      },
    });
    await audit(admin.id, 'email_template.created', 'EmailTemplate', created.id, { key: created.key });
    response.status(201).json({ id: created.id, key: created.key });
  } catch (error) {
    if (isUniqueViolation(error)) { response.status(409).json({ error: 'TEMPLATE_KEY_EXISTS' }); return; }
    response.status(500).json({ error: 'TEMPLATE_SAVE_FAILED' });
  }
});

messagesRouter.patch('/templates/:id', requireMsgPermission('messages:templates'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = templateSchema.partial().safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  try {
    const existing = await database.emailTemplate.findUnique({ where: { id: routeParam(request, 'id') } });
    if (!existing) { response.status(404).json({ error: 'TEMPLATE_NOT_FOUND' }); return; }
    const data: Prisma.EmailTemplateUpdateInput = { updatedBy: { connect: { id: admin.id } } };
    if (parsed.data.key !== undefined) data.key = parsed.data.key;
    if (parsed.data.name !== undefined) data.name = parsed.data.name;
    if (parsed.data.category !== undefined) data.category = parsed.data.category;
    if (parsed.data.subject !== undefined) data.subject = parsed.data.subject;
    if (parsed.data.bodyText !== undefined) data.bodyText = parsed.data.bodyText;
    if (parsed.data.bodyHtml !== undefined) data.bodyHtml = parsed.data.bodyHtml ? sanitizeEmailHtml(parsed.data.bodyHtml) : null;
    if (parsed.data.description !== undefined) data.description = parsed.data.description;
    if (parsed.data.enabled !== undefined) data.enabled = parsed.data.enabled;
    const updated = await database.emailTemplate.update({ where: { id: existing.id }, data });
    await audit(admin.id, 'email_template.updated', 'EmailTemplate', updated.id, { key: updated.key });
    response.json({ id: updated.id, key: updated.key, updatedAt: updated.updatedAt.toISOString() });
  } catch (error) {
    if (isUniqueViolation(error)) { response.status(409).json({ error: 'TEMPLATE_KEY_EXISTS' }); return; }
    response.status(500).json({ error: 'TEMPLATE_SAVE_FAILED' });
  }
});

messagesRouter.delete('/templates/:id', requireMsgPermission('messages:templates'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const admin = actor(response);
  try {
    const existing = await database.emailTemplate.findUnique({ where: { id: routeParam(request, 'id') } });
    if (!existing) { response.status(404).json({ error: 'TEMPLATE_NOT_FOUND' }); return; }
    await database.emailTemplate.delete({ where: { id: existing.id } });
    // Remember the removal so default seeding never resurrects it.
    const record = await database.siteSetting.findUnique({ where: { key: 'email.templates.removed' } });
    const removed = Array.isArray(record?.value) ? (record.value as string[]) : [];
    if (!removed.includes(existing.key)) removed.push(existing.key);
    await database.siteSetting.upsert({
      where: { key: 'email.templates.removed' },
      create: { key: 'email.templates.removed', value: JSON.stringify(removed), description: 'Template keys removed by Super Admin (not re-seeded).' },
      update: { value: JSON.stringify(removed) },
    });
    await audit(admin.id, 'email_template.deleted', 'EmailTemplate', existing.id, { key: existing.key });
    response.json({ ok: true });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

// ---------------------------------------------------------------------------
// Notifications, signature, delivery logs
// ---------------------------------------------------------------------------

messagesRouter.get('/notifications', requireMsgPermission('messages:manage'), async (_request, response) => {
  response.json({ settings: await loadNotificationSettings() });
});

messagesRouter.put('/notifications', requireMsgPermission('messages:manage'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = notificationSettingsSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  try {
    await saveNotificationSettings(parsed.data);
    await audit(admin.id, 'email_notifications.updated', 'SiteSetting', 'email.notifications', { enabled: parsed.data.enabled, recipients: parsed.data.recipients.length });
    response.json({ settings: parsed.data });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

messagesRouter.get('/signature', requireMsgPermission('messages:read'), async (_request, response) => {
  response.json({ value: await loadSignature() });
});

messagesRouter.put('/signature', requireMsgPermission('messages:manage'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = signatureSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  const admin = actor(response);
  try {
    await saveSignature(parsed.data.value);
    await audit(admin.id, 'email_signature.updated', 'SiteSetting', 'email.signature', {});
    response.json({ value: parsed.data.value });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

messagesRouter.get('/logs', requireMsgPermission('messages:settings'), async (_request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  try {
    const logs = await database.emailDeliveryLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        message: {
          select: {
            id: true,
            subject: true,
            sendState: true,
            attempts: true,
            toJson: true,
            account: { select: { address: true } },
            thread: { select: { id: true, subject: true } },
          },
        },
      },
    });
    response.json({
      logs: logs.map((log) => ({
        id: log.id,
        attempt: log.attempt,
        state: log.state,
        error: log.error,
        durationMs: log.durationMs,
        createdAt: log.createdAt.toISOString(),
        messageId: log.message.id,
        threadId: log.message.thread.id,
        subject: log.message.subject,
        sendState: log.message.sendState,
        recipients: Array.isArray(log.message.toJson) ? log.message.toJson : [],
        accountAddress: log.message.account?.address ?? null,
      })),
    });
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});

// Template preview helper used by the composer (server-rendered variables).
const previewSchema = z.object({
  templateId: z.string().min(1).max(64),
  variables: z.record(z.string().max(64), z.string().max(4000)).optional(),
});

messagesRouter.post('/templates/preview', requireMsgPermission('messages:send'), async (request, response) => {
  const database = getPrisma();
  if (!database) { response.status(503).json({ error: 'MESSAGES_SERVICE_UNAVAILABLE' }); return; }
  const parsed = previewSchema.safeParse(request.body);
  if (!parsed.success) { zodError(response, parsed.error); return; }
  try {
    const template = await database.emailTemplate.findUnique({ where: { id: parsed.data.templateId } });
    if (!template) { response.status(404).json({ error: 'TEMPLATE_NOT_FOUND' }); return; }
    const signature = await loadSignature();
    const rendered = renderTemplate(template, { signature, ...parsed.data.variables });
    response.json(rendered);
  } catch {
    response.status(503).json({ error: 'MESSAGES_UNAVAILABLE' });
  }
});
