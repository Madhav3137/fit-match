# FITMATCH — Final Joint Engineering Audit & Repair Report

**Repository:** `https://github.com/Madhav3137/fit-match`  
**Audited Branch:** `feat/phase-2-sizing-engine` (incorporating local uncommitted Phase 5–7.9 DB/auth work plus all fixes implemented during this audit)  
**Production URL Inspected:** `https://fit-match-seven.vercel.app/`  
**Audit Date:** December 10, 2026  

---

## 1. Executive Summary

An independent end-to-end engineering, security, sizing, frontend performance, and QA audit was performed against both the live production deployment (`https://fit-match-seven.vercel.app/`) and the local codebase (`feat/phase-2-sizing-engine`).

The audit confirmed **severe production-readiness gaps in the currently deployed `main` build** (process-local storage Maps on serverless Vercel, missing authentication/DB, 6-dimension model missing outseam, misleading "Verified" provenance on unverified manual charts, and mobile/tablet layout issues) **and discovered multiple new critical and high-severity defects** in the local `feat/phase-2-sizing-engine` workspace—most notably:

1. **Broken manual chart submission (`<footer>` blocking modal clicks)** caused by `<main className="relative z-10">` trapping `z-50` overlays below `<SiteFooter className="relative z-20">`.
2. **Ephemeral process-local `Map` storage in `src/lib/storage/analysis-store.ts`** dropping active guest/user analysis runs across cold starts/instances and exposing `/api/analysis/[id]` without persistent `fitmatch_guest` cookie ownership checks.
3. **Cross-user `analysisId` overwrite and forged `isVerified` trust bug** in `src/app/api/analyses/route.ts`.
4. **Silent background `z-0` canvas stacking bug (`ThreeSceneBackground`)** masking un-positioned `<main>` content when `<main>` lost `z-10` without isolating `<body>`.
5. **Double-doubling hazard in `matchSize`** if an already-normalized `flat_width` chart was re-evaluated, plus negative/NaN body measurement acceptance (`0 cm` / `-10 cm`) and missing tie-breaker determinism.
6. **SSRF gaps** allowing embedded URL credentials (`https://user:pass@host/`), incomplete IPv6 private/tunnel range blocking (`64:ff9b::/96`, `2002::/16`, `[zone%id]`), and DNS rebinding window between validation and `fetch()`.
7. **Marketing/UI honesty and UX regressions** (Zara/H&M labeled `"beta"` with `"auto_extracted"` in marketing sections, fabricated `"98% CONFIDENCE"` / `"P > 0.95 CONFIRMED"` copy, `UnitToggle` pill clipping `"CENTIMETERS (CM)"`, 768px header overlap, SVG caliper label overflow, and numeric empty inputs coercing to `0`).

All **Critical**, **High**, and verified **Medium** issues in the local codebase have been fixed, regression-tested (**25 Vitest files / 179 tests passing**, including live Neon PostgreSQL end-to-end tests), verified across 5 browser viewports (`360px`, `390px`, `768px`, `1024px`, `1440px`) via headless Chromium Playwright journeys, and codified into GitHub Actions CI (`.github/workflows/ci.yml`).

> **Important Deployment Notice:** The live URL `https://fit-match-seven.vercel.app/` has **not** been redeployed during this audit and still serves the pre-audit `main` release. Production verification applies only after the updated code is deployed to Vercel and verified live.

---

## 2. Issues Independently Discovered

The following issues were discovered independently during local code inspection, Playwright browser testing, and static/dynamic testing:

1. **CSS Stacking Context Showstopper Blocking Manual Chart Submission & Deleting Profiles**
   - `src/app/layout.tsx` placed `relative z-10` on `<main>`, while `SiteFooter` used `relative z-20`. Both `ManualChartDrawer` (`z-50`) and the profile Delete Confirmation modal rendered inside `<main>`, trapping them at stacking level `10` behind the footer (`z-20`). On smaller/short viewports, footer links intercepted clicks on `"Apply Size Chart"` and `"Confirm Delete"`.
   - Furthermore, removing `z-10` from `<main>` exposed a second hidden defect: `ThreeSceneBackground` (`z-0` with `bg-[#050507]`) and `ContinuousBackground` (`z-0`) painted *in front of* un-positioned content inside `<main>` (causing `/dashboard` summary cards to vanish until positioned with `isolate` + `-z-20`/`-z-10`).

2. **Flat-Width Double-Doubling Risk in Sizing Engine (`matchSize` + `ChartValidator`)**
   - `validateAndNormalizeSizeChart()` doubled `flat_width` measurements in-place (e.g., `52 cm -> 104 cm`) while keeping `garmentMeasureSemantics[dim] = "flat_width"`. Calling `matchSize()` on that already-normalized `SizeChartData` triggered `validateAndNormalizeSizeChart()` a second time, doubling `104 cm -> 208 cm` without tracking prior normalization.

3. **Category Classifier False Negatives & False Positives (`generic-adapter.ts` / `shopify-adapter.ts`)**
   - `detectGarmentCategory` concatenated `title + " " + description` without precedence, causing `"Men's Oxford Dress Shirt"` to match `"dress"` (`"dress"` instead of `"top"`), `"Short Sleeve T-Shirt"` to match `"short"`, and `"Slim Chino Trousers (pairs cleanly with sneakers, belt loops)"` to match `"sneakers"` / `"belt"` -> `"other"`.

4. **HTML Table Extractor Range Misclassification (`table-extractor.ts`)**
   - Size tables whose title/caption contained the word `"Garment"` but whose cells contained numeric ranges (e.g. `88-94`) were misclassified as `garment_measures`, rejecting range cells and leaving `0` dimensions.

5. **Empty Numeric Inputs Coerced to `0` in `ManualChartDrawer`**
   - `onChange={(e) => updateRow(idx, field, Number(e.target.value))}` converted cleared/empty inputs (`""`) into `0`, failing plausibility validation or inserting zero-centimeter dimensions. Additionally, `ManualChartDrawer` did not sync `initialCategory` via `useEffect` when re-opened for a different product, and `addRow()` inserted chest/waist top fields even when `category === "trousers"`.

6. **768px Tablet Header Collision & Broken Icon Request (`404 /favicon.ico`)**
   - `SiteHeader` displayed the full 4-link desktop nav at `md` (`768px`) alongside action buttons without `whitespace-nowrap`, wrapping `"FAQ"` into `"BUILD PROFILE"`. Every page load also logged a `404` console error due to a missing app icon (`src/app/icon.svg`).

7. **3D Hero (`BodyMesh3D`) GPU/RAF Churn & Missing WebGL Fallbacks**
   - `BodyMesh3D` included `activeZone` in the main Three.js WebGL initialization `useEffect` dependency array, tearing down and rebuilding the entire WebGLRenderer/scene on every hover/click. Neither Three.js component handled `webglcontextlost`, `prefers-reduced-motion`, or missing WebGL graceful fallback UI, and `ThreeSceneBackground` overrode `document.body.style.cursor`.

8. **SVG Anatomical Caliper Overflow & `UnitToggle` / `MeasurementInput` Clipping**
   - `MeasurementDiagram` placed labels at `x="292"` inside `viewBox="0 0 350 560"` with `overflow-visible`, bleeding past the card edge. `UnitToggle` fixed `50%` width pill clipped `"CENTIMETERS (CM)"`. `MeasurementInput` badges lacked flex wrapping on narrow columns.

9. **`ProfileForm` Deleting & Guest-to-Auth Leakage**
   - `ProfileForm` did not check HTTP response status cleanly before clearing/saving state, `GET /api/analyses` lacked pagination validation, `POST /api/analyses` allowed cross-user `analysisId` upserts and trusted client-supplied `isVerified: true` booleans, and `dashboard/page.tsx` fell back to guest `localStorage` data when a newly signed-in user had an empty DB account.

10. **Marketing Copy Integrity & Misrepresented Retailer Automation**
    - `retailer-strip.tsx` listed Zara and H&M as `"beta"` with automated extraction notes, `chapter-02-scanner.tsx` showed a Zara URL with `"auto_extracted"`, and `chapter-03-synthesis.tsx` displayed fabricated `"98% CONFIDENCE"` and `"P > 0.95 CONFIRMED"`.

---

## 3. Issues Verified from the External Audit

| External Audit Concern | Verification Result | Status |
|---|---|---|
| `/api/profile` process-local `Map` unsuitable for production | Confirmed in **production (`main`)**; local branch had Drizzle/Neon DB implementation, but `parseJsonBodyWithLimit` and consistent consent/error handling were needed | **Verified & Repaired** |
| `src/lib/storage/analysis-store.ts` process-local `Map` | Confirmed on **both production and local branch**: guest & intermediate analyses lived in a process-local `Map`, breaking multi-instance retrieval and reload | **Verified & Replaced with DB `analysis_runs`** |
| `/api/analyses` cross-user privacy & pagination | Confirmed on local branch: missing `limit`/`offset` pagination, unsafe `saveMemoryAnalysis` fallback, cross-user `analysisId` overwrite risk, trusted `isVerified` | **Verified & Repaired** |
| `/api/analysis/[id]` ownership, ID validation & error handling | Confirmed: missing ID format validation, un-saved authenticated runs unreachable, no persistent guest token scoping, stack error exposure risk | **Verified & Repaired** |
| `ProfileForm` server sync & guest/server distinction | Confirmed: missing error distinction and server fetch on sign-in | **Verified & Repaired** |
| SSRF / DNS rebinding / IPv6 / redirect protection | Confirmed partial gaps: URL credentials not rejected, incomplete IPv6 transition/ULA checks, TOCTOU DNS rebinding window | **Verified & Repaired** |
| Outseam not fabricated from inseam & missing measurement confidence | Confirmed fixed in local `feat/phase-2-sizing-engine` (`matcher.ts` leaves outseam `unavailable` when omitted), still absent on **live production (`main`)** | **Verified locally; Production still unpatched** |
| Zero / negative bounds & deterministic tie-breaking in `matcher.ts` | Confirmed gaps with negative measurements / NaN handling & tie-breaking secondary key | **Verified & Repaired** |
| Continuous Three.js / cursor / animation overhead | Confirmed `BodyMesh3D` re-init churn, `LuxuryCursor` 60Hz `useState` rerenders, missing `prefers-reduced-motion` | **Verified & Repaired** |
| Zara / H&M automated claims without working E2E integration | Confirmed in marketing components (`retailer-strip.tsx`, `chapter-02-scanner.tsx`) | **Verified & Repaired** |

---

## 4. Severity Classification & Root Causes

### Critical
1. **`analysis-store.ts` Process-Local `Map` (`getAnalysis`/`saveAnalysis`)**
   - *Root Cause:* Transient and manual analyses were stored in module-scoped `const analysisStore = new Map()`, which clears on cold starts and is inaccessible across serverless instances.
2. **Broken Manual Chart Submit & Profile Delete Modals (`layout.tsx` z-index trap)**
   - *Root Cause:* `<main className="relative z-10">` confined `z-50` modals below `<SiteFooter className="relative z-20">`. Later removing `z-10` without `isolate` on `<body>` exposed `ThreeSceneBackground` (`z-0`) above un-positioned `<main>` content.
3. **Cross-User `analysisId` Overwrite & Forged `isVerified` Trust (`POST /api/analyses`)**
   - *Root Cause:* `POST /api/analyses` inserted/updated using client-supplied `id` without verifying ownership when `id` already belonged to another user, and persisted client-supplied `recommendation.isVerified`.
4. **Live Production (`main` @ `0ba16f4`) Missing Auth, Persistent Storage, and Outseam Model**
   - *Root Cause:* Live Vercel deployment has not been updated from `feat/phase-2-sizing-engine` + these audit repairs.

### High
5. **SSRF Gaps: Credentials, IPv6 Ranges, DNS Rebinding, Unbounded Request Bodies (`url-safety.ts`, `request-body.ts`)**
   - *Root Cause:* `validateSafeUrl` omitted `username`/`password` checks, had incomplete IPv6 hextet range expansion, and `fetch()` re-resolved DNS independently; API routes trusted `Content-Length` without measuring actual streamed UTF-8 bytes or catching malformed JSON consistently.
6. **`flat_width` Double-Doubling & Negative Value Handling (`chart-validator.ts`, `matcher.ts`)**
   - *Root Cause:* `validateAndNormalizeSizeChart` retained `"flat_width"` semantics after doubling values without a `normalizedFromFlatWidth` flag; `matcher.ts` lacked `isPositiveFinite` guards on body dimensions and allowed category `"other"` / tie ambiguity edge cases.
7. **Category Classifier Collisions & Range Tables Labeled `"Garment"` (`generic-adapter.ts`, `table-extractor.ts`)**
   - *Root Cause:* Flat string concat allowed styling words in descriptions (`"sneakers"`, `"belt"`) or `"dress shirt"` / `"short sleeve"` to override the product title; range tables mentioning `"garment"` forced `garment_measures` parsing instead of `body_ranges`.
8. **Empty Numeric Input -> `0` & Missing Modal Category Sync (`manual-chart-drawer.tsx`)**
   - *Root Cause:* `Number("") === 0` coerced cleared cells to zero instead of `undefined`; `useState(initialCategory)` ignored subsequent prop updates when the drawer reopened.

### Medium
9. **3D Scene Re-initialization Churn, Memory Leaks, & Missing WebGL/Reduced-Motion Support (`body-mesh-3d.tsx`, `three-scene-background.tsx`, `luxury-cursor.tsx`, `animated-counter.tsx`)**
   - *Root Cause:* Reactive React state in Three.js dependency arrays recreated WebGL contexts on hover; missing `dispose()`, `ResizeObserver`, `webglcontextlost`, and reduced-motion checks; 60Hz `useState` cursor updates.
10. **768px Header Collision, `UnitToggle` Clipping, SVG Overflow, `/favicon.ico` 404 (`site-header.tsx`, `unit-toggle.tsx`, `measurement-input.tsx`, `measurement-diagram.tsx`, `icon.svg`)**
    - *Root Cause:* Tablet breakpoint showed desktop nav items that wrapped; fixed 50% width toggle clipped long text; SVG labels extended beyond `viewBox="0 0 350 560"`; no favicon existed.
11. **Guest-to-Auth Dashboard Fallback Leakage & Missing Pagination (`dashboard/page.tsx`, `GET /api/analyses`)**
    - *Root Cause:* Authenticated users with empty DB history fell back to browser `localStorage`; `/api/analyses` returned fixed unpaginated rows.
12. **Inaccurate Marketing Claims (`retailer-strip.tsx`, `chapter-02-scanner.tsx`, `chapter-03-synthesis.tsx`)**
    - *Root Cause:* Hardcoded landing demos overstated Zara/H&M automation and displayed fabricated confidence percentages (`98%`, `P > 0.95`).

### Low
13. **DB Initialization Latch on Failure (`src/lib/db/index.ts`)**
    - *Root Cause:* `initPromise` was not reset if initial DDL/connection failed, potentially pinning failed initialization in a warm container.
14. **Next.js Turbopack Workspace Root Inference (`next.config.ts`)**
    - *Root Cause:* Presence of a parent-directory `package-lock.json` triggered Next.js workspace root warnings unless `turbopack.root` was set explicitly.

---

## 5. Fixes Implemented & Files Changed

### Backend, Database & Persistence
- [`src/lib/db/schema.ts`](../src/lib/db/schema.ts), [`src/lib/db/init.ts`](../src/lib/db/init.ts), [`drizzle/0001_gray_emma_frost.sql`](../drizzle/0001_gray_emma_frost.sql): Added `analysis_runs` table (`id`, `userId`, `guestTokenHash`, `status`, `payload`, `expiresAt`, `createdAt`, indexes) via Drizzle migration.
- [`src/lib/db/index.ts`](../src/lib/db/index.ts): Reset `initPromise` and `dbInstance` on DDL failure so transient connection failures recover cleanly.
- [`src/lib/auth/session.ts`](../src/lib/auth/session.ts): Added `GUEST_COOKIE_NAME`, `GUEST_RUN_TTL_MS`, `generateSecureId`, `extractGuestToken`, `createGuestToken`, and `createGuestCookie` (`HttpOnly`, `SameSite=Lax`, HMAC-signed & SHA-256 hashed in DB).
- [`src/lib/storage/analysis-store.ts`](../src/lib/storage/analysis-store.ts): Replaced process-local `Map` with PostgreSQL/PGlite `analysis_runs` queries scoped strictly by `userId` OR `guestTokenHash`, plus `isValidAnalysisId()` validation (`^[a-zA-Z0-9_-]{4,120}$`).
- [`src/lib/security/request-body.ts`](../src/lib/security/request-body.ts): Added `parseJsonBodyWithLimit(req, maxBytes)` enforcing true UTF-8 byte limits regardless of `Content-Length` and returning clean `400 INVALID_JSON` / `413 PAYLOAD_TOO_LARGE` responses.
- [`src/app/api/profile/route.ts`](../src/app/api/profile/route.ts), [`src/app/api/auth/login/route.ts`](../src/app/api/auth/login/route.ts), [`src/app/api/auth/register/route.ts`](../src/app/api/auth/register/route.ts), [`src/app/api/migration/import/route.ts`](../src/app/api/migration/import/route.ts): Adopted `parseJsonBodyWithLimit`, normalized profile fields (`consent`, `consentToStore`, timestamps), and used `crypto`-backed `generateSecureId`.
- [`src/app/api/analyses/route.ts`](../src/app/api/analyses/route.ts): Added validated `limit` (1–100) and `offset` (>=0) pagination, Zod `SaveAnalysisSchema`, cross-user overwrite prevention (`404`), and server-derived `isVerified` verification from authoritative run/provenance.
- [`src/app/api/analysis/[id]/route.ts`](../src/app/api/analysis/%5Bid%5D/route.ts): Added `400 INVALID_ID` validation, owner-scoped lookup across both `savedAnalyses` and `analysisRuns` (for users and `fitmatch_guest` owners), and production-safe error sanitization.
- [`src/app/api/analyze/route.ts`](../src/app/api/analyze/route.ts), [`src/app/api/analyze/manual/route.ts`](../src/app/api/analyze/manual/route.ts): Adopted `parseJsonBodyWithLimit`, DB-backed `saveAnalysis`, `fitmatch_guest` cookie issuance for guests, redirect URL re-attribution, and strict HTTP status mapping (`403`/`413`/`415`/`504`/`422`).

### Security & Extraction
- [`src/lib/security/url-safety.ts`](../src/lib/security/url-safety.ts): Blocked embedded URL credentials, implemented full 8-hextet IPv6 parsing (`::1`, `fc00::/7`, `fe80::/10`, `fec0::/10`, `ff00::/8`, `100::/64`, `2001:db8::/32`, `2001:10::/28`, `::ffff:0:0/96`, NAT64 `64:ff9b::/96`, 6to4 `2002::/16`), zone/bracket stripping, and pinned-IP HTTPS transport (`pinnedHttpsGet`) to eliminate DNS rebinding.
- [`src/lib/retailers/generic-adapter.ts`](../src/lib/retailers/generic-adapter.ts), [`src/lib/retailers/shopify-adapter.ts`](../src/lib/retailers/shopify-adapter.ts): Prioritized title over description in `detectGarmentCategory`, handled compound phrases (`dress shirt`, `short sleeve t-shirt`), guarded non-apparel fallback, flattened `AggregateOffer` variants, and resolved relative image URLs.
- [`src/lib/retailers/table-extractor.ts`](../src/lib/retailers/table-extractor.ts): Fixed range tables mentioning `"Garment"` without `flat_width` cues so they extract cleanly as `body_ranges`.

### Size Matching Engine
- [`src/lib/retailers/types.ts`](../src/lib/retailers/types.ts), [`src/lib/retailers/chart-validator.ts`](../src/lib/retailers/chart-validator.ts): Added `normalizedFromFlatWidth` tracking per dimension to prevent double-doubling upon repeated validation.
- [`src/lib/sizing/matcher.ts`](../src/lib/sizing/matcher.ts): Added `isPositiveFinite` guards, deduplicated coverage dimension counts across rows, normalized `insufficient_data` payloads on empty scores, handled category `"other"` safely, and added deterministic secondary tie-breaking (`totalPenalty` -> `evaluatedDimensionsCount` -> `centralityDistance`).

### Frontend, 3D & UI Fixes
- [`next.config.ts`](../next.config.ts): Set `turbopack.root` cleanly.
- [`src/app/icon.svg`](../src/app/icon.svg): Added SVG app icon eliminating `/favicon.ico` 404.
- [`src/app/layout.tsx`](../src/app/layout.tsx), [`src/components/layout/site-footer.tsx`](../src/components/layout/site-footer.tsx), [`src/components/motion/three-scene-background.tsx`](../src/components/motion/three-scene-background.tsx), [`src/components/motion/continuous-background.tsx`](../src/components/motion/continuous-background.tsx): Established clean `isolate` root stacking hierarchy (`-z-20` / `-z-10` backgrounds, un-stacked `<main>`, `z-10` footer, `z-[90]` modals) so drawers and modals render above header/footer without masking page cards.
- [`src/components/layout/site-header.tsx`](../src/components/layout/site-header.tsx): Moved desktop nav links to `hidden lg:flex whitespace-nowrap` and added responsive tablet/mobile menu drawer (`lg:hidden`).
- [`src/components/ui/body-mesh-3d.tsx`](../src/components/ui/body-mesh-3d.tsx): Moved `activeZone` to a ref (stopping WebGL re-init on hover), added `ResizeObserver`, full GPU resource `.dispose()`, `webglcontextlost`, `document.hidden` pause, `prefers-reduced-motion` support, semantic `<button>` callouts, and 2D schematic WebGL fallback.
- [`src/components/motion/three-scene-background.tsx`](../src/components/motion/three-scene-background.tsx), [`src/components/motion/luxury-cursor.tsx`](../src/components/motion/luxury-cursor.tsx), [`src/components/motion/animated-counter.tsx`](../src/components/motion/animated-counter.tsx): Added WebGL fallback/context-loss safety, reduced-motion handling, `document.body.style.cursor` cleanup, and eliminated 60Hz cursor React re-renders via MotionValues.
- [`src/components/profile/profile-form.tsx`](../src/components/profile/profile-form.tsx), [`src/components/profile/unit-toggle.tsx`](../src/components/profile/unit-toggle.tsx), [`src/components/profile/measurement-input.tsx`](../src/components/profile/measurement-input.tsx), [`src/components/ui/measurement-diagram.tsx`](../src/components/ui/measurement-diagram.tsx): Synced account profile cleanly on sign-in, separated `"SAVED TO ACCOUNT"` / `"SAVED LOCALLY (GUEST MODE)"` / server-error alerts, fixed pill clipping in `UnitToggle`, wrapped narrow badges in `MeasurementInput`, expanded SVG `viewBox="0 0 420 560"` to stop caliper label overflow, and raised delete modal to `z-[90]`.
- [`src/components/analyzer/manual-chart-drawer.tsx`](../src/components/analyzer/manual-chart-drawer.tsx): Fixed `z-[90]`, `initialCategory` sync effect, trouser `addRow()` fields, horizontal scroll table wrapper, and empty string numeric parsing (`undefined` instead of `0`).
- [`src/app/result/[analysisId]/page.tsx`](../src/app/result/%5BanalysisId%5D/page.tsx), [`src/app/dashboard/page.tsx`](../src/app/dashboard/page.tsx): Wired `"Save to Hub"` / delete actions to `/api/analyses` & `/api/analysis/[id]` with error banners, prevented guest `localStorage` leaks into authenticated dashboards, and added `"Load More"` pagination.
- [`src/components/marketing/retailer-strip.tsx`](../src/components/marketing/retailer-strip.tsx), [`src/components/marketing/chapter-02-scanner.tsx`](../src/components/marketing/chapter-02-scanner.tsx), [`src/components/marketing/chapter-03-synthesis.tsx`](../src/components/marketing/chapter-03-synthesis.tsx): Removed unsubstantiated Zara/H&M automated extraction claims and fabricated percentage/p-value claims.

### Tests & CI Added
- [`src/lib/qa/audit-regressions.test.ts`](../src/lib/qa/audit-regressions.test.ts): 16 automated unit/API/DB/SSRF/sizing regression tests.
- [`tests/e2e/browser-journeys.mjs`](../tests/e2e/browser-journeys.mjs): Automated Chromium Playwright verification across all 5 viewports (`360px`–`1440px`), routes, WebGL canvases, guest manual flow + reload persistence, SSRF UI rejection, authenticated registration, DB profile save/delete, and `/dashboard` history.
- [`.github/workflows/ci.yml`](../.github/workflows/ci.yml): GitHub Actions workflow running `npm ci`, `npm run lint`, `npx next typegen && npx tsc --noEmit`, `npm test`, and `npm run build`.

---

## 6. Verification & Before/After Results

| Check | Before Fixes (Baseline on Local Branch) | After All Final Edits (Verified) |
|---|---|---|
| `npm ci` | Clean install succeeded | Re-verified (`510` packages, exited `0`) |
| `npm run lint` (`eslint src`) | Exited `0` | **Exited `0`** |
| `npx next typegen && npx tsc --noEmit` | Exited `0` | **Exited `0`** |
| `npm test` (Vitest + live Neon integration) | `24` test files / `163` tests passed | **`25` test files / `179` tests passed (`0` skipped, `0` failed)** |
| `npm run build` (Next.js 16.4.5 Turbopack) | Exited `0` (18 routes) | **Exited `0` (19 routes including `/icon.svg`)** |
| Browser Audit (`360/390/768/1024/1440`) | `768px` header overlap, `404 /favicon.ico`, `ManualChartDrawer` footer block, `UnitToggle` pill clip | **`overflowPx: 0`, `navWrappedOrClipped: false`, `headerHeight: 76` on all 5 viewports x 4 routes; `pageErrors: []`; `unexpectedHttpErrors: []`** |
| E2E Guest & Auth Browser Journeys | Manual submit blocked; `/result/[id]` backed only by RAM | **Guest URL SSRF block, Zara manual fallback -> `/result/[id]` DB reload persistence, Account Sign Up -> DB Profile Save/Delete -> Dashboard Save History all `true`** |

---

## 7. Required Environment Variables & Production Database Migration

Configured via [`.env.example`](../.env.example):
- `DATABASE_URL` — **Mandatory in `NODE_ENV=production`** (fail-fast enforced in [`src/lib/db/index.ts`](../src/lib/db/index.ts); PGlite fallback runs only in `development` / `test`).
- `SESSION_SECRET` — **Mandatory in `NODE_ENV=production`** (at least 32 high-entropy characters used for HMAC-SHA-256 session and guest token cookies).
- `NEXT_PUBLIC_APP_URL` — Canonical public deployment origin (used for CSRF `Origin` validation and canonical links).

### Production Database Migration Instructions
Verified Drizzle schema & migration chain (`npx drizzle-kit check` passed):
- Baseline schema migration: [`drizzle/0000_damp_lady_bullseye.sql`](../drizzle/0000_damp_lady_bullseye.sql) (`users`, `sessions`, `user_profiles`, `products`, `product_variants`, `size_chart_snapshots`, `saved_analyses`, `analysis_history`)
- Audit repair migration: [`drizzle/0001_gray_emma_frost.sql`](../drizzle/0001_gray_emma_frost.sql) (`analysis_runs` table & indexes)
- Before promoting to production:
  1. Export `DATABASE_URL="<production-postgres-url>"` in a secure release shell (never committed).
  2. Validate migration integrity: `npx drizzle-kit check`
  3. Apply pending SQL migrations: `npx drizzle-kit migrate`
  4. Verify runtime schema readiness via `GET /api/health` (`database.status === "connected"`). Note that [`getDb()`](../src/lib/db/index.ts) also executes idempotent `CREATE TABLE IF NOT EXISTS` statements on cold boot as a safety net, while `npx drizzle-kit migrate` keeps Drizzle's `__drizzle_migrations` journal authoritative.

---

## 8. Retailer Integration Status

| Adapter / Target | Support Status | Mechanism & Honest Limitations |
|---|---|---|
| Shopify Boutiques (`*.myshopify.com`, `/products/*`, JSON-LD storefronts) | **Active / Best-Effort Public Schema** | Parses public JSON-LD, product variants (`AggregateOffer`/`Offer`), and HTML size tables; falls back cleanly to manual entry if a store omits tables or loads charts solely via external JS widgets. |
| Generic Apparel Retailers | **Best-Effort HTML / JSON-LD** | Extracts title, image, category, and static HTML measurement tables within strict SSRF/size/timeout guardrails. |
| **Zara** (`zara.com`) | **Manual Fallback Supported** | Size matrices are dynamically hydrated / access-gated. FITMATCH extracts product metadata if accessible and directs users to `ManualChartDrawer` (`status: "manual_required"`). Never bypasses bot/access controls. |
| **H&M** (`hm.com`, `www2.hm.com`) | **Manual Fallback Supported** | Size guides rely on client-side APIs/modals and bot defenses. Handled honestly via manual fallback without fabricated size values. |

---

## 9. Remaining Limitations & Production Status

1. **Production URL Still Unpatched:** `https://fit-match-seven.vercel.app/` remains on the older pre-audit `main` deployment (`0ba16f4`). It cannot be claimed fixed until this branch is pushed, deployed to Vercel with `DATABASE_URL` and `SESSION_SECRET` configured, and verified against the live URL.
2. **In-Memory Extraction Cache & Rate Limiter:** `ProductExtractionCache` and `RateLimiter` remain per-instance in-memory utilities; user data (`users`, `sessions`, `user_profiles`, `analysis_runs`, `saved_analyses`, `analysis_history`) is fully persisted in PostgreSQL.
3. **Browser Verification Environment:** Browser checks ran in headless Chromium using SwiftShader WebGL (`--use-angle=swiftshader`); native desktop Safari and real mobile hardware GPU rendering were not tested.
4. **Live Retailer Parsing Scope:** Automated URL parsing depends on public SSR/HTML/JSON-LD availability; anti-bot protected or purely client-rendered size modals intentionally trigger manual calibration (`manual_required`).

---

## 10. Visual & Browser Test Evidence

Before (Production `https://fit-match-seven.vercel.app/`) and After (Verified Local Production Build `http://127.0.0.1:3000`) screenshots were captured and inspected visually via Playwright (`tests/e2e/browser-journeys.mjs`):

- **Production Baseline Captures** (`01-home-1440.png`–`06-dashboard-1440.png`, `vp-360-*.png`–`vp-1440-*.png`):
  - Reproduced overlapping `768px` tablet header links, `404 /favicon.ico`, `6`-dimension model missing outseam, process-local profile banner, and `"VERIFIED RECOMMENDATION"` on manual charts.
- **Verified Post-Fix Captures**:
  - `after-home-hero.png`: Settled `100%` / `0%` / `7` stats, crisp wireframe 3D mesh, clean navigation.
  - `after-768-home.png`: Responsive hamburger menu + non-overlapping tablet CTAs.
  - `after-1440-profile.png`: Clean `UnitToggle` pill containment, enclosed SVG caliper labels, flex-wrapped badges.
  - `after-manual-drawer.png`: Accessible modal above footer (`z-[90]`) with non-zero numeric inputs and `"Apply Size Chart"` enabled.
  - `after-result-guest.png`: Persistent `/result/[analysisId]` across page reload (`MEDIUM CONFIDENCE`, `CHART SOURCE : MANUAL`, comparison matrix).
  - `after-dashboard-auth.png`: Authenticated `/dashboard` displaying persisted Neon profile (`178 cm`, `100 cm`, `84 cm`) and saved ZARA manual analysis history (`1 ITEMS STORED`).
