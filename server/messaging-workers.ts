import { getPrisma } from './db.js';
import { pumpOutboundOnce } from './messaging-outbox.js';
import { syncAllAccounts } from './messaging-imap.js';
import { ensureDefaultLabels, ensureDefaultTemplates, purgeExpiredTrash, releaseSnoozedThreads } from './messaging-store.js';

// ---------------------------------------------------------------------------
// Background processing for the Messages & Email Center:
//  - outbound delivery pump (queue → SMTP, with retry/backoff; scheduled sends
//    become due at their scheduledFor time and ride the same queue)
//  - incoming IMAP synchronization for every enabled mailbox
//  - snooze release: conversations wake up on schedule even if nobody opens
//    the dashboard (the list queries also treat past snoozes as released)
//  - trash retention purge (configured policy, default 30 days)
//  - one-time default template and label seeding
// All timers are unref()ed so they never keep the process alive on shutdown,
// and every run is idempotent because state lives in the database.
// ---------------------------------------------------------------------------

let started = false;

export function startMessagingWorkers() {
  if (started) return;
  started = true;

  const outboxTimer = setInterval(() => { void pumpOutboundOnce().catch(() => undefined); }, 10_000);
  outboxTimer.unref();

  const syncTimer = setInterval(() => { void syncAllAccounts().catch(() => undefined); }, 5 * 60_000);
  syncTimer.unref();

  const snoozeTimer = setInterval(() => { void releaseSnoozedThreads().catch(() => undefined); }, 60_000);
  snoozeTimer.unref();

  const retentionTimer = setInterval(() => { void purgeExpiredTrash().catch(() => undefined); }, 6 * 60 * 60_000);
  retentionTimer.unref();

  const bootTimer = setTimeout(() => {
    void ensureDefaultTemplates().catch(() => undefined);
    void ensureDefaultLabels().catch(() => undefined);
    void pumpOutboundOnce().catch(() => undefined);
    void syncAllAccounts().catch(() => undefined);
    void releaseSnoozedThreads().catch(() => undefined);
    void purgeExpiredTrash().catch(() => undefined);
  }, 3_000);
  bootTimer.unref?.();
}

export async function runMessagingMaintenance() {
  const database = getPrisma();
  if (database) {
    await ensureDefaultTemplates();
    await ensureDefaultLabels();
  }
  await pumpOutboundOnce();
  await releaseSnoozedThreads();
}
