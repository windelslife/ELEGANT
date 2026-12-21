# EVFC digital experience

A multi-page, responsive website for Elegant Vision Foundation & Charity, plus an API and PostgreSQL data model foundation. The site uses forest green, ivory and champagne gold, with respectful storytelling and verified-information-first content.

## Run locally

1. Install dependencies, copy the example environment file and start the local PostgreSQL service:

   ```sh
   npm install
   cp .env.example .env
   docker compose up -d db
   ```

   The Compose password is for local development only. Change `.env` to use a managed PostgreSQL database in any shared or production environment.
2. Leave `PAYSTACK_SECRET_KEY` empty unless EVFC has an authorized Paystack account and the relevant environment is ready.
3. Start the API and website in separate terminals:

   ```sh
   npm run dev:api
   npm run dev
   ```

   Vite proxies relative `/api/*` requests to the API on port `4174`. Browser code does not call a local API address directly.

4. For database setup, after PostgreSQL is available:

   ```sh
   npm run prisma:validate
   npm run prisma:generate
   npm run prisma:migrate:deploy
   ```

The API intentionally reports payment processing as disabled unless a database, provider credentials, allowed currency and safe callback URL are all configured. Monthly gifts are offered only when a recurring-capable provider (Stripe or PayPal) is configured; Paystack and Flutterwave remain one-time only and are never asked to imitate recurring charges.

## Public pages

The public site has shared navigation and separate page routes:

- `/` — Home and current giving availability
- `/about` — About EVFC
- `/mission` — Mission and vision
- `/what-we-do` — EVFC’s priorities and current programme-status disclosures
- `/causes` — compatibility route to What We Do
- `/causes/:slug` — priority detail pages, including delivery and evidence status
- `/projects` and `/projects/:slug` — public directory of published project profiles plus a detail page per project setting out purpose, location, intended participants, timeframe, partners and how progress will be measured
- `/campaigns` — open campaign listings, when published
- `/donate` — donation experience with live payment-readiness checks
- `/impact` — impact and accountability reporting status
- `/standing-for-justice` — advocacy statement on justice and human dignity
- `/stories` — story standards and published stories, when available
- `/a-call-for-courage` — “A Call for Courage, Unity & Love Before It’s Too Late”
- `/volunteer` — volunteer information and recruitment status
- `/partners` — partnership information and opportunity status
- `/leadership` and `/leadership/:slug` — configured leadership categories and individually approved team profiles
- `/fundraise` — fundraising information and authorisation status
- `/events` and `/events/:slug` — confirmed EVFC events, when listed, with a live client-side countdown (`DAYS : HOURS : MINUTES : SECONDS`) and automatic status (**Upcoming**, **Starting Soon** within 24 hours, **Live Now** until the scheduled end, then **Event Ended**). The homepage **Upcoming Events** section shows CMS-featured events first (falling back to the next upcoming events). Event dates are stored as absolute instants converted from the event's official timezone (default `Africa/Lagos`), displayed in that timezone with the visitor's local time shown alongside when it differs; the countdown is always recomputed from the stored instant, so it stays accurate after refresh with no extra requests and no hardcoded values
- `/news` — news and articles, when published
- `/gallery` — illustrative stock imagery with consent and context disclosures
- `/contact` — current contact details and contact-form status
- `/faq` — answers to common questions about EVFC’s purpose, priorities, giving, involvement and current policy/contact status (with matching `FAQPage` structured data from `src/faqData.ts`)
- `/reviews` — public reviews, shown only when consent has been given and staff have marked them `APPROVED`, plus a moderated review submission form; never seeded with sample testimonials or ratings
- `/privacy`, `/safeguarding`, `/donation-policy` — policy publication and readiness notices
- `/donor` — private donor sign-in and giving-history dashboard
- `/admin` — authenticated staff workspace with role-specific operations
- `/donation/thank-you` — provider-verified donation status page
- `/donation/cancelled` — checkout cancellation status page

## API foundation

- `GET /api/health` — API/database readiness (database is not required to start the API)
- `GET /api/payments/config` — safe, public payment readiness, supported currencies (after the enabled-currency and per-gateway filters), the default currency, country-to-currency map, currency metadata and the cached exchange-rate snapshot with its timestamp; never returns secrets
- `POST /api/donations` — validates the donation, requires a configured database/provider, creates a pending record and requests Paystack checkout
- `POST /api/payments/paystack/webhook` — checks the Paystack HMAC signature against the raw body, verifies successful transactions server-side, and deduplicates webhook events
- `GET /api/donations/verify?reference=...` — verifies a payment directly with Paystack before returning its status
- `GET /api/auth/status` — reports whether staff and donor login are safely enabled for the current configuration
- `POST /api/auth/admin/login`, `GET /api/auth/admin/session`, `POST /api/auth/admin/logout` — server-side staff authentication and opaque, revocable sessions
- `POST /api/auth/admin/verify-mfa` — completes sign-in with a TOTP code against the single-use challenge returned by login
- `GET /api/auth/admin/mfa`, `POST /api/auth/admin/mfa/setup`, `POST /api/auth/admin/mfa/activate`, `POST /api/auth/admin/mfa/disable` — self-service second-factor enrollment (QR + secret), activation, status and code-protected removal
- `POST /api/auth/admin/change-password` — mandatory password update for newly provisioned staff
- `POST /api/auth/donor/request-link` and `POST /api/auth/donor/verify-link` — generic-response, one-time email sign-in links
- `GET /api/admin/*` — server-authorized staff operations; each action checks the role on the server
- `GET /api/admin/inquiries` and `PATCH /api/admin/inquiries/:kind/:id/status` — the staff Inquiries inbox for contact and partnership messages and submitted website reviews (`:kind` = `contact`, `partnership` or `review`), with audited review-status updates
- `POST /api/reviews` and `GET /api/content/reviews` — rate-limited, honeypot-protected review submission (consent and 1–5 rating required; stored as `RECEIVED`) and public listing of only `APPROVED` reviews (never exposing reviewer email addresses)
- `GET/POST/PATCH/DELETE /api/admin/projects` — staff project directory for content roles: creation always yields a draft, status/publication changes are audited, slug conflicts return 409, and a published project cannot be deleted until it is unpublished
- `POST /api/admin/donations/:id/status` and `POST /api/admin/donations/:id/refund` — finance-role ledger controls: audited manual status corrections through a fixed transition matrix with a required reason, and full provider-backed refunds (Paystack, Flutterwave, Stripe, PayPal) that update the ledger only after the provider confirms; missing gateway keys return `REFUND_PROVIDER_NOT_CONFIGURED` instead of pretending money moved
- `GET /api/admin/currencies`, `PUT /api/admin/currencies/settings`, `POST /api/admin/currencies/rates/refresh` — Super Admin multi-currency module: enable/disable currencies, default and reporting currency, editable country-to-currency map and regional groups, per-gateway currency matrix, exchange rates with timestamps, and totals by currency (all audited)
- `GET /api/admin/donations/report?currency=KES&format=csv` — currency-specific financial report: totals per status plus the record listing with each donation's recorded exchange rate and reporting amount; CSV download uses the same endpoint
- `GET /api/donor/me` and `GET /api/donor/donations` — private profile and giving history, always scoped to the authenticated donor ID
- `GET /api/content/*` — published page overrides, article listings and details, approved site settings/navigation, public media, campaigns, consent-reviewed stories, and published partner and leadership showcases, categories, and profiles; `GET /api/content/projects` and `GET /api/content/projects/:slug` expose only staff-published project profiles
- `/api/admin/content/studio/*` — authenticated Website Studio APIs for pages, revisions, schedules, posts/categories, partner records and showcase settings, configurable leadership categories and profiles, media, brand, navigation, settings and per-person CMS grants

The API validates amounts and currencies server-side, converts values to minor units, rate-limits public payment and authentication endpoints, and stores no card data. Payment status is never inferred from a browser redirect alone. Paystack currency eligibility depends on EVFC’s account configuration; `PAYSTACK_SUPPORTED_CURRENCIES` defaults to `NGN,GHS,KES,ZAR`.

## Messages & Email Center

A centralized, professional inbox built into the Super Admin and Administrator workspace (`Messages` in the sidebar), so routine correspondence is handled on the site instead of cPanel Webmail or a separate mail client.

**What it does**

- **One inbox for every channel.** Website contact, partnership, volunteer and review submissions are captured into conversation threads automatically; incoming email sent straight to EVFC mailboxes arrives through IMAP synchronization. Each conversation shows sender, subject, body, received time, source, assignee, workflow status, attachment indicators and full history.
- **Reply for real, from the dashboard.** Compose, reply, reply-all and forward with To/Cc/Bcc, rich-text bodies, templates, drafts and attachments. Outbound mail is queued in the database and delivered by a background worker over the configured SMTP server (cPanel or VPS), with exponential-backoff retries, a per-attempt delivery log, and visible failure states plus manual retry. Replies carry `Message-ID`/`In-Reply-To`/`References` threading headers and a plain-text alternative.
- **Mailbox accounts & mailboxes** (Super Admin): one record per EVFC address (`info@`, `donations@`, `partnerships@`, …) with SMTP (SSL/STARTTLS/none), IMAP folder mapping, enable/disable, default-sender selection, connection tests for SMTP and IMAP, sync status, last-sync time and connection errors. Passwords are AES-256-GCM encrypted at rest (`EMAIL_ENCRYPTION_KEY`, falling back to `DATABASE_URL`), write-only in the API, and never returned to the browser.
- **Incoming synchronization.** IMAP runs on a background timer (every 5 minutes and on boot) plus an on-demand *Sync mail* action — not only when someone opens the dashboard. Imports are idempotent: a unique (account, folder, UID) key plus Message-ID checks prevent duplicates, thread relationships follow `In-Reply-To`/`References` with a subject+sender fallback, attachments are copied to private storage with an executable/HTML/SVG blocklist, and read-status changes are pushed back as `\Seen` on a best-effort basis.
- **Templates, signature and staff alerts.** Editable acknowledgement/transactional/marketing templates with `{{variable}}` placeholders (seeded once, never overwritten after editing), a configurable default signature, and opt-in staff notification emails for new messages, assignments, dashboard replies and confirmed donations.
- **Gmail-style workspace layout.** A three-part interface: elegant left sidebar (Compose button, folders with visually distinct unread badges, custom labels, expand/collapse, active highlighting and a mobile drawer), a message list with selection checkboxes, star and important markers, sender, subject, preview, attachment indicators, timestamps and bold unread styling, and a reading pane with the full conversation. A selection or an open conversation reveals the action toolbar — Archive, Report Spam, Delete, Mark as Unread, Snooze, Add to Important, Move to, Apply Label and More Actions — and every button performs a real backend operation.
- **Category tabs.** Primary, Promotions, Social and Updates plus the EVFC-specific Donations, Partnerships and Volunteer Enquiries tabs, with per-tab counts. Classification is rule-driven (configurable From/Subject/Body/Source rules owned by Super Admin) with EVFC source mapping and a sender-pattern heuristic as fallback — nothing is bucketed randomly, and administrators can re-categorize any conversation.
- **Labels.** Create, rename, recolor and delete labels (seeded with the EVFC set: Donor Enquiry, Donation Receipt, Urgent, Partnership, Volunteer, Finance, General Enquiry, Requires Response, Resolved), apply/remove them individually or in bulk, filter by label, and define automatic label rules for new mail.
- **Star, snooze & scheduled send.** Stars persist per conversation and filter the Starred folder (including bulk starring). Snooze until Later today, Tomorrow, This weekend, Next week or a custom time — the conversation leaves the inbox and a background job returns it on schedule without anyone opening the browser. Schedule Send queues a composed message for a future time (up to 30 days); the outbox worker delivers it exactly when due, and it can be cancelled back into Drafts beforehand.
- **Search.** The search bar speaks a Gmail-style DSL — `from:`, `to:`, `subject:`, `has:attachment`, `before:`/`after:`, `is:unread`, `is:starred`, `is:important`, `label:`, `category:`, `status:` plus free text — executed server-side against only the conversations the role may see.
- **Message organization.** Inbox (attention), All Mail (everything non-spam/non-trash), Sent, Drafts, Spam, Trash (retained per a configurable policy and purged by a background job), Important, Scheduled, plus Unread, Assigned-to-me and Archived views. Bulk operations cover archive, delete (permanent only from Trash), mark read/unread, star, label, move, spam, snooze and category.
- **Manage Subscriptions.** The sidebar links the internal EVFC newsletter mailing list — subscriber counts, status filtering, CSV export and removal — alongside recent campaign history; campaign composition stays in the existing Newsletter workspace.
- **Workflow.** Workflow statuses (Open, Pending response, In progress, Replied, Resolved), assignment to staff, internal notes (staff-only — never included in outbound email), draft editing, autosave and deletion, and authenticated attachment downloads.

**Roles (server-enforced):** Super Admin and Administrator see the whole inbox; Finance Officer sees donation-sourced conversations plus anything assigned to them; Volunteer Coordinator sees volunteer-sourced conversations plus assignments. Mailbox/SMTP/IMAP configuration, classification rules, label rules, retention policy and delivery logs are Super Admin only; label management is Super Admin/Administrator; templates are Super Admin/Administrator. Mutations require a trusted `Origin` and every sensitive action is written to the audit log.

**API surface** (all under `/api/admin/messages`, session-authenticated): `GET bootstrap`, `GET threads` (folder/category/label/search-DSL), `GET threads/:id`, `POST send` (compose/reply/forward/draft/schedule with client-token idempotency), `POST threads/bulk` (archive/trash/delete/read/unread/star/important/spam/move/snooze/labels/category), `PATCH messages/:id` (star/read), `POST messages/:id/retry` + `POST messages/:id/cancel-schedule`, `PATCH threads/:id` (status/assignee/category/importance), `PATCH threads/:id/folder`, `POST messages/:id/notes`, `DELETE messages/:id` (drafts), `GET messages/:id/attachments/:attachmentId`, labels CRUD, `GET/PUT categories/rules` + `GET/PUT labels/rules` + `GET/PUT retention`, accounts CRUD + `POST accounts/test` + `POST sync`, templates CRUD + preview, notifications and signature settings, `GET logs`.

**Deliverability.** The dashboard records provider acceptance only — never inbox delivery the provider does not report. Before enabling a real domain, publish SPF, DKIM and DMARC records for the cPanel/VPS mail host and set rDNS on VPS hosting; the Settings tab carries the checklist.

**Sandbox verification.** The 68-check acceptance flow is proven end-to-end against a local SMTP sink: form submission → inbox → dashboard reply → real SMTP delivery to the recipient address with threading headers → conversation history; SMTP connection testing; duplicate-send and duplicate-import prevention; labels (create/apply/filter/search/rename), starring, snooze leave-and-return with the background release job, archive/move, spam → not-spam → trash → delete-forever, category rules routing a fixture sender to the Promotions tab plus administrator override, the search DSL, scheduled send delivering exactly on time (and cancellation back to Drafts), role/origin denial on every new endpoint, the draft lifecycle, the newsletter-subscriptions view and the IMAP import pipeline (fixture emails through the same parse/store/dedupe path as live sync, UID and Message-ID dedupe). A separate jsdom UI smoke run mounts the real React panel and drives 48 DOM assertions (sidebar, tabs, rows, toolbar, snooze menu, compose flow, folder navigation) with zero runtime errors. Live IMAP retrieval against a real mailbox still requires EVFC's actual mailbox credentials and is not claimable until exercised against the production mail host.

## Multi-currency giving

EVFC accepts gifts in **NGN (₦), KES (KSh), GHS (GH₵), ZAR (R), USD ($), GBP (£), EUR (€) and CAD (C$)**. Donation forms use country-only detection from trusted hosting-edge headers (Cloudflare, Vercel or CloudFront) against the Super Admin country map. A mapped currency is selected only when enabled and available from an eligible gateway; otherwise the configured fallback (USD by default) is used. If the fallback cannot be accepted by an active gateway, the form does not silently charge another currency and asks the donor to choose an available one. Manual choices persist for the browser session and include a control to return to automatic selection.

- **Gateway validation first.** A currency is offered only when it survives three gates: the provider account's configured list (`*_SUPPORTED_CURRENCIES`), the per-gateway allowed-currency matrix saved in the dashboard, and Super Admin's enabled-currency list. Checkout re-validates the selection server-side (`CURRENCY_NOT_ENABLED`), so adding a frontend option never enables charging.
- **Exchange rates.** Rates are fetched server-side over HTTPS from `EXCHANGE_RATE_API_URL` (default `open.er-api.com`), cached in the database with retrieval and provider timestamps, refreshed hourly on demand and every 30 minutes in the background. The public config exposes only the cached snapshot. When the provider is unreachable the last snapshot is served flagged as stale — rates are never hardcoded, and no rate means no conversion, not a guess.
- **Recorded conversions.** Every donation keeps its original amount and currency. When a gift's currency differs from the reporting currency, the server stamps `exchangeRate`, `exchangeRateAt`, `reportingCurrency` and `reportingAmountMinor` from the snapshot at creation or confirmation (and on manual confirmation). Totals are grouped per currency; cross-currency totals only ever appear through a recorded rate.
- **Country detection deployment.** Set the selected edge provider to inject/overwrite its country header before traffic reaches the app (`CF-IPCountry`, `x-vercel-ip-country` or `CloudFront-Viewer-Country`). The API accepts two-letter country codes only, does not persist IP/location, and reports unavailable detection so USD fallback is used. Do not expose the origin directly with client-controlled geo headers.
- **Super Admin module.** The **Currencies** workspace manages enable/disable, default and fallback currencies, automatic detection toggle and edge provider selection/status, reporting currency, country mapping (including Eurozone), regional groups, gateway-per-currency matrix, rate refreshes with timestamps, donation totals by currency, and per-currency reports with CSV export.

## Live impact statistics

The homepage "Our Giving Impact" section (`OUR COLLECTIVE IMPACT`) shows four cards — **Generous Donors**, **Funds Raised**, **Donations Received** and **Projects Completed** — computed entirely from the verified ledger. Nothing on the section is hardcoded.

- **Aggregation, not ledger scans.** `GET /api/content/impact-stats` serves four small indexed queries behind a 60-second cache: unique donors with an active successful gift, the count of active successful donations, projects with a `completedAt` date, and a `groupBy` over statuses that carry received money. Pending/failed/cancelled gifts never count; confirmed refunds net the money down (full refunds drop out of both the funds and donor counts; partial refunds reduce the total).
- **Multi-currency honesty.** Per-currency nets are grouped first and only combined through a **recorded** exchange rate: the donation's own stamped rate (when its reporting currency still matches the current setting), otherwise the cached snapshot, otherwise the currency is excluded and listed as unconverted — never guessed. The reporting currency (default USD) is Super Admin-configurable and shown beside the total; a visitor-facing currency selector offers clearly labelled approximate conversions.
- **Live updates.** The cache is invalidated on webhook confirmations, refunds, manual status changes, recorded recurring renewals and project completion toggles, so verified figures move immediately while a 60-second TTL backstops everything else.
- **Impact Statistics Management module.** Super Admins (and read-only for Administrators, Finance Officers and Auditors) open **Impact** in the secure dashboard to see every statistic, the native by-currency breakdown, card visibility toggles, editable kicker/headline/description, the reporting-currency selector and a live preview of the exact public section. Display settings are audited (`impact.settings_updated`), and totals can never be edited — corrections happen only through audited donation status changes or financial adjustments. Projects are marked complete from the **Projects** workspace (`Mark complete` / `Reopen`), which is the only thing that moves the Projects Completed card.

## Website Studio

The staff workspace has a dedicated **Website Studio** navigation entry. Its areas are Pages & Sections, Media Library, Posts & News, Partners & Sponsors, Leadership & Team Management, Brand & Design, Navigation, and Website Settings. The existing Campaigns workspace remains available for campaign and programme records, and the Projects workspace drafts, reviews and publishes project profiles for the public directory.

- Page content is built from approved text, image, call-to-action, and YouTube/Vimeo embed sections. Sections can be reordered, page URLs and search metadata are editable, and the public renderer uses ordinary React text rather than executable HTML. A `home` page can replace the existing homepage when published.
- Staff can save drafts, view an in-dashboard preview, publish or unpublish where authorized, schedule a publication, duplicate or delete pages, and restore a prior revision. Posts support category creation, editing and deletion, search metadata, schedules, preview, duplication and version recovery. Community stories keep review-state revisions and can be restored by users with publish access. Published pages/posts remain on their last published snapshot while unpublished edits are being prepared.
- Partners & Sponsors provides editable organization details, authorized logo uploads/replacements, HTTPS official links, ordering, homepage visibility, enable/disable controls, draft/publish workflows and editable showcase copy/layout/speed/direction with a preview. Public output uses only published snapshots for enabled, homepage-selected partners; no partner names or logos are seeded because none were supplied as verified and authorized. Publish only relationships EVFC can substantiate.
- Leadership & Team Management lets authorized staff configure directory category names, URL slugs, descriptions and order, then assign profiles to those categories. Category changes update public directory labels/order; each profile still has its own draft/publish workflow, verified biography, authorized portrait, safe public links and homepage selection. No people or profile claims are seeded because verified appointments and approved profile information were not supplied.
- **Demo preview seed (local only):** `npm run seed:demo` publishes fictional demo Partners, Team profiles, Events (one in each countdown status) and News posts so the showcases, directory, countdowns and the homepage "News with purpose." section can be previewed in a local database. It refuses to run with `NODE_ENV=production`; never run it against a shared or production database, and remove or replace the demo records with verified, authorized content before launch.
- Super Admin assigns per-person edit and publish rights for each CMS area in Website Settings. These grants are checked by the API on every request; the navigation only mirrors access and is not the security boundary. Super Admin retains full access. Publishing a community story still requires separate, documented fact and consent review.
- Image uploads accept JPG, PNG and WebP only, with a 5 MB limit, signature checks, generated storage names, and private-by-default access. Files are stored outside the public web root. Set `CMS_MEDIA_DIR` to a durable private volume path in production and back it up; published pages make referenced image assets publicly readable through a constrained image response. Do not use the local `data/cms-media` directory as ephemeral production storage.
- Video blocks accept only validated YouTube/Vimeo URLs and render in sandboxed, provider-specific frames; arbitrary embed code, scripts and uploaded SVG are not accepted. Brand themes are selected from four approved palettes; navigation destinations are limited to internal paths or HTTPS.
- Scheduled page/post publication is processed by the API process approximately every 30 seconds. Keep at least one API instance running and use a persistent PostgreSQL database; deployments with multiple API instances should monitor scheduler logs and the database. Revision snapshots and sensitive Studio changes are recorded in `ContentRevision` and `AuditLog`.

Run migrations before enabling the Studio: `npm run prisma:validate`, `npm run prisma:generate`, then `npm run prisma:migrate:deploy`. No database-backed migration or live upload integration was run in this workspace, so validate the migration against a staging copy before production.

## Tests

```sh
npm run build
npm run typecheck:api
npm run test:api
npm audit
```

The Messages & Email Center acceptance harness runs against the live dev API and database with a local SMTP capture server:

```sh
node scripts/smtp-sink.mjs &     # accepts SMTP on 127.0.0.1:2525, logs to data/e2e-sink.ndjson
npx tsx scripts/e2e-cleanup.ts   # optional: reset harness-created records
npx tsx scripts/e2e-messages.ts  # 68-check end-to-end acceptance run
npx tsx scripts/smoke-messages-ui.tsx  # 48-check jsdom UI smoke (no servers needed)
```

## Deploy on a VPS

The production build emits `dist/` (browser assets) and `dist-server/` (compiled API). See [DEPLOY.md](DEPLOY.md) for the full Ubuntu + Node.js + PostgreSQL + nginx guide, including the systemd unit (`deploy/evfc.service`) and nginx site (`deploy/nginx-evfc.conf`) kept in this repository. In short: `npm ci`, configure the production `.env`, `npm run build:production`, `npm run prisma:migrate:deploy`, then run `npm start` under systemd and proxy it with nginx. The Express server can also serve `dist/` itself for a single-process setup. A `patch-package` patch (`patches/@prisma+adapter-pg+6.19.3.patch`) fixes the upstream `@prisma/adapter-pg` PostgreSQL `name`-type bug so migrations run on a fresh install.

## Secure dashboards and private deployment setup

The dashboards are database-backed, but authentication intentionally remains disabled until the required private configuration and migrations exist. No accounts or credentials are seeded.

Required private environment values:

```dotenv
DATABASE_URL=postgresql://…
APP_BASE_URL=https://your-public-site.example
SMTP_URL=smtps://…
EMAIL_FROM=EVFC <verified-sender@example>
NODE_ENV=production
```

- `APP_BASE_URL` must be the exact public site origin. Writes are rejected unless the browser `Origin` matches it. `SMTP_URL` must use authenticated TLS (`smtps://user:password@smtp-host:465`), and `EMAIL_FROM` must be a valid sender mailbox. These values are required for both staff and donor sign-in; `/api/auth/status` validates configuration shape but does not send a test email, so verify SMTP delivery privately before enabling accounts. Production must use HTTPS; the staff and donor cookies are `HttpOnly`, `SameSite=Strict`, and `Secure` when `NODE_ENV=production`.
- Configure `TRUST_PROXY_HOPS` only for the exact reverse-proxy path so IP-based rate limits cannot be bypassed by spoofed forwarding headers. The built-in rate-limit store is process-local; multi-instance deployments need a shared production store.
- Apply migrations before enabling login: `npm run prisma:validate`, `npm run prisma:generate`, then `npm run prisma:migrate:deploy`.
- Create the first Super Admin only from a private interactive terminal with `npm run admin:bootstrap`. It refuses non-interactive input, hides the password while typing, requires a 14-character password, and will not create an additional bootstrap account after an active Super Admin exists. There is no public registration or default/demo password.
- A Super Admin creates named staff accounts with temporary passwords and can reset another staff member’s password. Share temporary passwords through a private channel; the recipient is forced to change it before any workspace data route is available. Staff passwords use salted scrypt hashes. Staff sessions are opaque, stored as hashes, expire after eight hours, and are revoked on logout, password reset, role changes or account disablement. Provision at least two trusted Super Admins so one can recover the other; the last active Super Admin cannot be demoted or disabled.
- Staff MFA is a standard TOTP second factor (SHA-1, 6 digits, 30 seconds, ±1 step drift). Staff turn it on for their own account from the Overview security panel: setup returns a QR code and manual-entry secret, and activation requires a valid code. Sign-in then issues a single-use, 10-minute challenge after the password and only creates the session after the code verifies; challenges expire, are consumed on use, and allow at most five attempts. TOTP secrets are encrypted at rest with AES-256-GCM — set `MFA_ENCRYPTION_KEY` for durable production keying (the database URL is the development fallback). Turning MFA off always requires a valid code, so a stolen session alone cannot remove it. A Super Admin can reset another account’s MFA from the staff table when a device is lost; nobody can reset their own MFA that way.
- Donor access uses a short-lived one-time link sent through SMTP only to an existing donor email. The link secret is in the URL fragment (not sent in the HTTP request), is stored hashed, expires after 15 minutes and is atomically consumed once. Donor sessions expire after 14 days. Request responses do not disclose whether an email is on file.
- Staff roles are enforced on every API request. Super Admin manages staff, roles and per-person Website Studio grants; Administrator, finance, campaign, content, volunteer and auditor roles receive separate capabilities. Sensitive changes, CMS revisions and sign-ins are recorded in `AuditLog`/`ContentRevision`. CMS publishing requires an explicit area-level publish grant; community-story fact and consent certification remains Super-Admin-only.
- Donor APIs derive the donor ID only from the authenticated server session. A donor cannot request another donor’s history by changing an email or ID in the browser.
- Website Studio manages the announcement, contact email, approved brand palette/tagline, navigation/footer links, pages, sections, posts and media. Never put secrets or private information in public fields. Content is plain text, not executable HTML. Story publication is blocked until a Super Admin records both factual and consent review.

If the database, required auth tables, public origin or SMTP settings are missing, `/api/auth/status` reports the corresponding sign-in flow disabled, and the UI does not collect credentials. The bootstrap command and SMTP provider must be operated privately; never commit `.env` or enter production secrets in chat.

## Remaining limitations and launch boundary

Contact, volunteer and partnership forms and the email-update sign-up submit to rate-limited server endpoints with honeypot protection; stored messages are triaged in the staff workspace’s Inquiries inbox with audited status changes. The footer may display a confirmed public email address. The dashboards do not issue receipts or store card information. Super Admin and Finance Officer roles can execute provider-backed refunds and make audited manual status corrections from the donation ledger: a fixed transition matrix keeps confirmed or refunded money out of reach of manual edits, every correction requires a recorded reason, and a refund updates the ledger only after the provider confirms it. Public campaign pages show only campaigns published by a staff member with campaign publish permission; donor dashboard totals come from the verified payment ledger. Payment processing cannot be exercised in this sandbox without an EVFC database and authorized Paystack test credentials. Exchange-rate conversion depends on the configured `EXCHANGE_RATE_API_URL`; where no rate provider is reachable, reporting-conversion fields stay null and the dashboard shows “rate unavailable” instead of a guessed number. Test the payment provider, rate provider and signed webhook fixtures in controlled staging before use. Monthly checkout is implemented for Stripe and PayPal subscriptions; renewal charges are recorded as new donation records only from signature-verified webhooks (Paystack and Flutterwave remain one-time only), and PayPal and Stripe stay disabled until approved EVFC accounts exist. A verified public EVFC YouTube channel link has not been established, so the homepage does not link to an unverified channel.

Automated checks cover password hashing, opaque token handling, origin checks, role capability mapping and the disabled-auth configuration, but a live database integration and deployment penetration/security test have not been run here. Programme areas remain proposals where delivery is unverified; impact values, testimonials, registration/charity credentials, partners and leadership claims have not been invented. EVFC must verify public claims, approve privacy/safeguarding/donation policies, and test consent processes, backups, accessibility and operations before launch. **Do not describe the site or dashboards as production-ready until database-backed end-to-end authentication and role tests, payment/webhook verification, security review and deployment controls are completed.**

## SEO, answer discovery and geographic signals

The public site includes route-aware page titles/descriptions, canonical URLs, Open Graph and X/Twitter previews, crawl directives, and JSON-LD `NGO`, `WebSite`, and `WebPage` entities. The organization markup uses the public Abuja address and Nigeria service area; keep these details aligned with approved public organization records. Staff/donor portals and one-time donation/newsletter result pages are marked `noindex` and excluded from the sitemap.

`public/llms.txt` provides a concise, accuracy-first guide for answer engines and language-model crawlers. Keep its route list and descriptions in sync when public pages change. Structured answer/FAQ markup should only be added when matching, visible and maintained FAQ content exists—do not publish speculative answers or impact claims.

For production builds, set `SITE_URL` to the public HTTPS origin (for example, `SITE_URL=https://www.example.org npm run build`). The build then writes `dist/sitemap.xml` and an origin-specific sitemap directive in `dist/robots.txt`. Without `SITE_URL`, the app still builds, but sitemap generation is skipped. Route metadata is applied by the React app at runtime; deployments that require metadata in the initial HTML for non-JavaScript bots should add prerendering/server-side rendering at the hosting layer.
