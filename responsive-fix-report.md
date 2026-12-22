# EVFC Website — Responsive Design Fix Report

**Branch:** `arena/91a62988-elegant` · **Date:** 2026-12-21

## Result at a glance

| Acceptance criterion | Before | After |
|---|---|---|
| Horizontal-overflow checks (headless Chromium) | **353 checks → 25 failing** | **434 checks → 0 failing** |
| Desktop nav crowded / spilling past the viewport | Yes at 901–993px (Donate button cut off, page scrollWidth 982–993px at 901–992px widths) | Desktop nav 992px+ fits exactly; hamburger below 992px |
| Hamburger open/close interaction tests | 9/9 at ≤900px only | **9/9** across 1280/1024/992/950/901/900/768/390/320 — opens inside viewport and closes every time |
| Horizontal scrollbar anywhere | Homepage (6 widths), /donate, all 6 admin views at 390/375/320 | **None** |
| `overflow-x: hidden` shortcut used? | Never present in codebase | Still **zero** occurrences — all fixes are real layout fixes |
| Typecheck / test suite | — | `npx tsc -b` exit 0 · **174/174 API tests pass** |

## Breakpoints now in effect (responsive CSS only — no device/UA detection)

| Width | Behaviour |
|---|---|
| ≥1200px (Large) | Full desktop header: brand · 7-item nav · Donate |
| 1024–1199px (Laptop) | Full desktop header (fits untouched) |
| 992–1023px (Laptop edge) | Full desktop header with tightened header gap (16px) so all items fit inside the viewport |
| ≤991px (Tablet 768–991 + Mobile ≤767) | Desktop nav automatically becomes the hamburger dropdown panel (Donate button + ☰ stay visible) |

## Root causes found (measured in a real browser, not guessed)

1. **Header crowded 901–993px** — brand + 7 nav items + Donate needed ~969px inside a 944px header at 992px; below 992px the row extended past the viewport (page scrollWidth 982–993px) and stayed horizontal all the way down to 901px.
2. **Homepage video card** — `.video-channel-art` derived a fixed width (444px) from `aspect-ratio:16/9 + min-height:250px` and overflowed its parent at 900/768/901/375/320px (page scrollWidth up to 382px at 320px).
3. **Donate page at 320px** — the `.text-link` “Explore our accountability commitments” is `white-space: nowrap`; its 354px min-content forced the single-column grid track wider than the 286px container (page scrollWidth 371px, copy visibly cut off).
4. **Admin/dashboard topbar at ≤390px** — “Administration › Overview + Authenticated pill + Refresh + avatar” needed ~494px (page scrollWidth 494–504px in every admin view; Refresh button cut off).
5. All other fixed-width-looking values from a static CSS grep turned out to be `max-width`/`min-width` media queries — no fixed-width containers remained problematic; large screens use centered `max-width` columns (standard responsive pattern, full-bleed header/footer/sections).

## Changes made (5 targeted fixes, no redesign)

| File | Fix |
|---|---|
| `src/styles.css` | Nav-collapse media block moved `max-width: 900px → 991px` (comment updated) |
| `src/styles.css` | New `@media (min-width: 992px) and (max-width: 1023px) { .site-header-inner { gap: 16px } }` — frees 32px so the desktop nav fits exactly at 992–1023px |
| `src/styles.css` | `.video-channel-art` gets `width: 100%` (stays inside its card at every width; `aspect-ratio`/`min-height` visuals preserved) |
| `src/styles.css` | New `@media (max-width: 480px) { .text-link { white-space: normal } }` — inline CTA links wrap instead of forcing tracks wider than the viewport (event-card links keep their higher-specificity `nowrap`) |
| `src/multipage.css` | Nav-collapse block moved `900 → 991px` + `gap: 15px` added so the panel spacing matches the already-approved ≤900px panel; donate grid uses `minmax(0, …)` tracks as a guard |
| `src/dashboard-styles.css` | Topbar at ≤480px: hide redundant “Administration ›” prefix and the “Authenticated” pill (both already hidden elsewhere on small screens — house pattern), keep view name + Refresh + avatar with ellipsis |

Nav collapse rule set (styles.css `top: 100%` panel pin, multipage group/submenu restyling, contact-panel stacking) was NOT duplicated — the existing ≤900px rules simply activate one band earlier.

## Pages tested (every one at every listed width)

**Widths (13):** 1920, 1440, 1280, 1024, **992**, **950**, **901**, 900, 768, 600, 390, 375, 320
(the spec’s ten widths plus three boundary probes at 992/950/901 to catch the exact nav-fit/flip transition — also covering a gradual resize through every band)

**Public site (28 routes × 13 widths = 364 checks):**
`/` · `/about` · `/mission` · `/what-we-do` · `/projects` · `/campaigns` · `/donate` · `/impact` · `/accountability` · `/standing-for-justice` · `/stories` · `/a-call-for-courage` · `/volunteer` · `/partners` · `/leadership` · `/fundraise` · `/events` · `/news` · `/gallery` · `/contact` · `/faq` · `/reviews` · `/privacy` · `/safeguarding` · `/donation-policy` · `/donor` · `/voices-for-humanity` · `/home`

**Staff admin — logged in as SUPER_ADMIN (6 views × 10 widths = 60 checks):**
`/admin` → Overview · **Messages (Messages & Email Center)** · **Website Studio** · Donations · Volunteers · Inquiries

**Donor portal:** `/donor` × 10 widths (10 checks)

**Navigation interaction:** hamburger open → panel visible inside viewport → close, at 9 widths.

Method: headless Chromium (Puppeteer) measuring `document.scrollWidth` vs `clientWidth` on every load, listing the outermost offending element when overflow exists, plus screenshots. Raw data: `.local-dev/audit/before/results.json` (353 checks) and `.local-dev/audit/after/results.json` (434 checks).

## Before / after screenshots (88 before, 92 after — `.local-dev/audit/`)

Strongest pairs:

| Page @ width | Before (problem) | After (fixed) |
|---|---|---|
| Homepage @950 — nav crammed, Donate cut off at edge, page scrollWidth 988 | `before/home_950.png` | `after/home_950.png` (hamburger, fits) |
| Homepage @901 — horizontal nav overflowing (sw 982) | `before/home_901.png` | `after/home_901.png` (hamburger, sw=vw) |
| Homepage @375 — video card pushes page to 382px | `before/home_375.png` | `after/home_375.png` |
| Homepage @320 — page 62px wider than screen | `before/home_320.png` | `after/home_320.png` |
| Donate @320 — copy cut mid-sentence (sw 371) | `before/donate_320.png` | `after/donate_320.png` |
| Admin Overview @390 — Refresh cut off (sw 494) | `before/admin-overview_390.png` | `after/admin-overview_390.png` |
| Admin Messages @375 (sw 495) | `before/admin-messages_375.png` | `after/admin-messages_375.png` |
| Hamburger panel open | — | `after/nav-open_950.png`, `nav-open_901.png`, `nav-open_390.png`, `nav-open_320.png` |

Full matrix: `.local-dev/audit/before/` and `.local-dev/audit/after/`.

## What did NOT change

Routes, functionality, animations, branding, colors, typography, footer, homepage content (4 events / 4 news), event “Mark as Ended” — untouched. Visual design identical at desktop widths; only header behaviour below 1024px and the listed overflow fixes changed.

## Follow-up: mobile homepage sections show 2 cards, one per row (corrected)

On phones each of the four homepage sections shows **a total of 2 cards, one per row (single column)**:

| Section | Mobile rule | Behaviour on mobile |
|---|---|---|
| News & Updates (`.home-news-grid`) | ≤560px | 1 column; cards 3+ hidden (`nth-child(n+3)`) → exactly 2 cards |
| Upcoming Events (`.homepage-events-list`) | ≤650px | 1 column; cards 3+ hidden → exactly 2 cards (original date/status badges restored — full-width cards don’t collide) |
| Team carousel (`.leadership-card`) | ≤650px | one card per view (original `min(76vw, 270px)` sizing); members 3+ hidden in each loop half (both halves hide identical indices, so the seamless −50% loop stays valid) → total 2 members |
| Priority / humanitarian programmes (`.focus-grid`) | ≤700px | 1 column; cards 3+ hidden → exactly 2 of the 8 priority cards, original card design (no clamps, original heights/typography) |

A first attempt rendered these as **2 cards per row** — rejected by review; those screenshots are archived in `.local-dev/audit/sections/rejected-2-per-row/` and the grids were reverted to single column with the 2-card cap above.

Measurements: at 390px and 320px → all four grids compute to a single track (356px / 286px), visible card count = 2 for each section (team loop groups `[2, 2]`), `scrollWidth == clientWidth` (no horizontal overflow). Tablet/desktop unchanged: 1280px = 4-col news, 3-col priority grid with all 8 cards, team loop groups `[8, 8]`; 768px = 2-col with all cards visible. Screenshots: `.local-dev/audit/sections/{before,after}/` (`news|events|team|priority` × `390|320`). Verified: `npx tsc -b` 0, 174/174 tests.

Note: the local homepage team carousel was empty in this sandbox, so four sample published members + the showcase row were seeded into the local dev database (`.local-dev/seed-leadership.ts`) to verify the carousel layout — that is data only, not shipped code; your environment’s own team members render through the same CSS (the first two featured members are what show on mobile).
