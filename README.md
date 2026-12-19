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

The API intentionally reports payment processing as disabled unless a database, Paystack secret, allowed currency and safe callback URL are all configured. Recurring gifts remain disabled; they are not sent to Paystack as one-time payments.

## Public pages

The public site has shared navigation and separate page routes:

- `/` — Home and current giving availability
- `/about` — About EVFC
- `/mission` — Mission and vision
- `/what-we-do` — EVFC’s priorities and current programme-status disclosures
- `/causes` — compatibility route to What We Do
- `/causes/:slug` — priority detail pages, including delivery and evidence status
- `/projects` — project directory and publication status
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
- `/events` — confirmed EVFC events, when listed
- `/news` — news and articles, when published
- `/gallery` — illustrative stock imagery with consent and context disclosures
- `/contact` — current contact details and contact-form status
- `/privacy`, `/safeguarding`, `/donation-policy` — policy publication and readiness notices
- `/donor` — private donor sign-in and giving-history dashboard
- `/admin` — authenticated staff workspace with role-specific operations
- `/donation/thank-you` — provider-verified donation status page
- `/donation/cancelled` — checkout cancellation status page

## API foundation

- `GET /api/health` — API/database readiness (database is not required to start the API)
- `GET /api/payments/config` — safe, public payment readiness and supported currencies; never returns secrets
- `POST /api/donations` — validates the donation, requires a configured database/provider, creates a pending record and requests Paystack checkout
- `POST /api/payments/paystack/webhook` — checks the Paystack HMAC signature against the raw body, verifies successful transactions server-side, and deduplicates webhook events
- `GET /api/donations/verify?reference=...` — verifies a payment directly with Paystack before returning its status
- `GET /api/auth/status` — reports whether staff and donor login are safely enabled for the current configuration
- `POST /api/auth/admin/login`, `GET /api/auth/admin/session`, `POST /api/auth/admin/logout` — server-side staff authentication and opaque, revocable sessions
- `POST /api/auth/admin/change-password` — mandatory password update for newly provisioned staff
- `POST /api/auth/donor/request-link` and `POST /api/auth/donor/verify-link` — generic-response, one-time email sign-in links
- `GET /api/admin/*` — server-authorized staff operations; each action checks the role on the server
- `GET /api/donor/me` and `GET /api/donor/donations` — private profile and giving history, always scoped to the authenticated donor ID
- `GET /api/content/*` — published page overrides, article listings and details, approved site settings/navigation, public media, campaigns, consent-reviewed stories, and published partner and leadership showcases, categories, and profiles
- `/api/admin/content/studio/*` — authenticated Website Studio APIs for pages, revisions, schedules, posts/categories, partner records and showcase settings, configurable leadership categories and profiles, media, brand, navigation, settings and per-person CMS grants

The API validates amounts and currencies server-side, converts values to minor units, rate-limits public payment and authentication endpoints, and stores no card data. Payment status is never inferred from a browser redirect alone. Paystack currency eligibility depends on EVFC’s account configuration; `PAYSTACK_SUPPORTED_CURRENCIES` defaults to `NGN`.

## Website Studio

The staff workspace has a dedicated **Website Studio** navigation entry. Its areas are Pages & Sections, Media Library, Posts & News, Partners & Sponsors, Leadership & Team Management, Brand & Design, Navigation, and Website Settings. The existing Campaigns workspace remains available for campaign and programme records.

- Page content is built from approved text, image, call-to-action, and YouTube/Vimeo embed sections. Sections can be reordered, page URLs and search metadata are editable, and the public renderer uses ordinary React text rather than executable HTML. A `home` page can replace the existing homepage when published.
- Staff can save drafts, view an in-dashboard preview, publish or unpublish where authorized, schedule a publication, duplicate or delete pages, and restore a prior revision. Posts support category creation, editing and deletion, search metadata, schedules, preview, duplication and version recovery. Community stories keep review-state revisions and can be restored by users with publish access. Published pages/posts remain on their last published snapshot while unpublished edits are being prepared.
- Partners & Sponsors provides editable organization details, authorized logo uploads/replacements, HTTPS official links, ordering, homepage visibility, enable/disable controls, draft/publish workflows and editable showcase copy/layout/speed/direction with a preview. Public output uses only published snapshots for enabled, homepage-selected partners; no partner names or logos are seeded because none were supplied as verified and authorized. Publish only relationships EVFC can substantiate.
- Leadership & Team Management lets authorized staff configure directory category names, URL slugs, descriptions and order, then assign profiles to those categories. Category changes update public directory labels/order; each profile still has its own draft/publish workflow, verified biography, authorized portrait, safe public links and homepage selection. No people or profile claims are seeded because verified appointments and approved profile information were not supplied.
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
- There is no staff MFA enrollment/challenge flow in this implementation. An account already marked `mfaEnabled` fails closed at sign-in; do not enable staff MFA flags manually until a tested second-factor flow exists.
- Donor access uses a short-lived one-time link sent through SMTP only to an existing donor email. The link secret is in the URL fragment (not sent in the HTTP request), is stored hashed, expires after 15 minutes and is atomically consumed once. Donor sessions expire after 14 days. Request responses do not disclose whether an email is on file.
- Staff roles are enforced on every API request. Super Admin manages staff, roles and per-person Website Studio grants; Administrator, finance, campaign, content, volunteer and auditor roles receive separate capabilities. Sensitive changes, CMS revisions and sign-ins are recorded in `AuditLog`/`ContentRevision`. CMS publishing requires an explicit area-level publish grant; community-story fact and consent certification remains Super-Admin-only.
- Donor APIs derive the donor ID only from the authenticated server session. A donor cannot request another donor’s history by changing an email or ID in the browser.
- Website Studio manages the announcement, contact email, approved brand palette/tagline, navigation/footer links, pages, sections, posts and media. Never put secrets or private information in public fields. Content is plain text, not executable HTML. Story publication is blocked until a Super Admin records both factual and consent review.

If the database, required auth tables, public origin or SMTP settings are missing, `/api/auth/status` reports the corresponding sign-in flow disabled, and the UI does not collect credentials. The bootstrap command and SMTP provider must be operated privately; never commit `.env` or enter production secrets in chat.

## Remaining limitations and launch boundary

The volunteer, partner and email-update pages, and the contact page’s form area, are status notices with no data-submitting web forms. The footer may display a confirmed public email address. The dashboards do not issue receipts, execute refunds, change payment statuses manually, manage recurring gifts, or store card information. Public campaign pages show only campaigns published by a staff member with campaign publish permission; donor dashboard totals come from the verified payment ledger. Payment processing cannot be exercised in this sandbox without an EVFC database and authorized Paystack test credentials. Test the payment provider and signed webhook fixtures in controlled staging before use. Only one-time Paystack checkout is implemented; monthly payments and other named gateways remain disabled. A verified public EVFC YouTube channel link has not been established, so the homepage does not link to an unverified channel.

Automated checks cover password hashing, opaque token handling, origin checks, role capability mapping and the disabled-auth configuration, but a live database integration and deployment penetration/security test have not been run here. Programme areas remain proposals where delivery is unverified; impact values, testimonials, registration/charity credentials, partners and leadership claims have not been invented. EVFC must verify public claims, approve privacy/safeguarding/donation policies, and test consent processes, backups, accessibility and operations before launch. **Do not describe the site or dashboards as production-ready until database-backed end-to-end authentication and role tests, payment/webhook verification, security review and deployment controls are completed.**
