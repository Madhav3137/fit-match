# FITMATCH — PROJECT STATUS & ARCHITECTURE AUDIT

**Branch:** `feat/phase-2-sizing-engine`
**Base:** `fix/phase-1-measurement-pipeline`
**Audit Status:** Phase 7.8 Controlled Neon PostgreSQL Migration (Neon Schema Initialized and Verified)
**Frontend Design Status:** FINAL & Fully Preserved (monochromatic aesthetic, 3D mannequin, layout, typography untouched)

---

## 1. Executive Summary

FITMATCH is an algorithmic apparel sizing intelligence platform. The system operates on verified physical dimensions, structured brand size charts, and rigorous anthropometric modeling.

Following the successful completion of Phase 1 (measurement pipeline), Phase 2 (sizing engine & ease models), Phase 3 (retailer extraction & caching), and Phase 3.5 (production readiness hardening), **Phase 4: Production Integration & End-to-End Shopping Experience** has been implemented. FITMATCH now provides a cohesive end-to-end shopping journey:
1. Universal profile calibration with drift-free unit conversion and category-specific readiness indicators.
2. Safe product URL ingestion, retailer recognition, and variant selection with synchronous analysis updates.
3. Transparent size recommendations with qualitative confidence calibration, measurement coverage, and non-fabricated reasoning.
4. Product-specific dimensional comparison matrix (`SizeComparisonTable`) comparing body measurements, garment specifications, ease allowances, differences, and adjacent sizes.
5. Persistent saved-product hub with history management, historical profile change detection, and one-click re-analysis.
6. Zero fabricated defaults, zero silent substitutions, and complete adherence to privacy and monochromatic design principles.

---

## 2. Phase 1 Accomplishments: Measurement Pipeline & Outseam Integrity

1. **Complete 7-Point Anthropometric Support**:
   - `height`, `chest`, `waist`, `hip`, `shoulder`, `inseam`, and `outseam`.
   - Outseam added across TypeScript schemas, validation models, profile mappers, and storage layers.
2. **True Leg Measurement Semantics**:
   - Inseam: crotch junction to bottom hem along inner leg seam.
   - Outseam: top waistband to bottom hem along outer leg.
   - Complete removal of fabricated fallback estimates (`outseam = inseam + 24`).
3. **Drift-Free Unit Conversion**:
   - Implemented `canonicalCmRef` in profile forms to eliminate floating-point rounding drift upon repeated switching between centimeters and inches.
4. **Renormalized Trouser Weights**:
   - Trouser weights renormalize across available dimensions (`waist: 0.40`, `hip: 0.35`, `inseam: 0.25`, `outseam: 0.25`). Missing dimensions do not contaminate non-trouser evaluations.
5. **Leg Transparency Warnings**:
   - Generates transparent explanations when inseam or outseam data is missing from either the user profile or published retailer chart.

---

## 3. Phase 2 Accomplishments: Sizing Engine & Ease Allowance Models

### A. Measurement Semantics & Removal of Heuristic Doubling (`src/lib/sizing/ease.ts`)
- **Heuristic Removal**: Eliminated arbitrary auto-doubling based on raw values $\le 70\text{cm}$ and body ratios.
- **Explicit Semantics**: Introduced `MeasurementSemantics`: `"circumference" | "flat_width" | "unknown"`.
- **Strict Doubling Rule**: ONLY doubles when the source explicitly identifies a flat-width measurement (`semantics === "flat_width"`).
- **Audit Preservation**: Preserves raw value, normalized cm, semantics, and doubling audit flag (`wasDoubled`). Unknown semantics are NEVER silently doubled.

### B. Strict Ease Allowance Isolation & Fallback Removal (`src/lib/sizing/ease.ts`)
- **No Fallback Guessing**: Removed generic fallback ease values (e.g., target 4cm or 6cm for unmodeled dimensions).
- **Validated Models Only**: If no validated ease model exists for a category/dimension combination, `getEaseAllowance()` returns `null`, and `evaluateGarmentMeasure()` returns `supported: false`.
- **Trouser Length Separation**: `TROUSER_LENGTH_ALLOWANCE` (target delta $0.0\text{cm}$, tolerance $[-2.0, +2.0]\text{cm}$) is strictly isolated to trousers (`inseam` and `outseam`). Length allowances are never inherited by tops, outerwear, or dresses.

### C. Strict Manual Chart Schemas (`src/app/api/analyze/manual/route.ts`)
- **Strict Payload Schemas**:
  - `body_ranges`: Accepts only paired min/max bounds (`chestMin`/`chestMax`, etc.). Rejects any finished garment fields (`chest`, `waist`, etc.) with validation errors.
  - `garment_measures`: Accepts only individual finished garment dimensions (`chest`, `waist`, etc.) with explicit semantics. Rejects any range bounds (`chestMin`, `waistMax`, etc.).
- **No Silent Field Aliasing**: Never interprets `chestMin` as a garment chest value or `waistMin` as garment waist.
- **Finite & Positive Checks**: Rejects non-finite (`NaN`, `Infinity`), negative, zero, incomplete, or reversed bounds.
- **Preserved Unit Conversion**: Converts from inches to cm when `unit === "in"` and records `originalUnit: "in"`.

### D. Provenance & Verification Integrity (`src/lib/retailers/chart-validator.ts`)
- **Manual Charts Remain Estimates**: `sourceType === "manual"` enforces `isEstimate: true`.
- **No Falsified Timestamps**: `verifiedAt` is strictly omitted/undefined for manual entries.
- **No Accidental Verification**: Unverified charts are never upgraded to verified merely because formatting/validation passed.

### E. Semantics-Aware Validation & No Silent Row Dropping (`src/lib/retailers/chart-validator.ts`)
- **Differentiated Plausibility Bounds**: Body bounds (e.g. adult chest $[50, 200]\text{cm}$) are not applied blindly to finished garment dimensions. Garment flat-widths have dedicated limits (e.g. $[25, 120]\text{cm}$).
- **Complete Row Integrity**: If any size row contains invalid, non-finite, or reversed numbers, validation fails with `isValid: false`. Malformed rows are never silently discarded to match on partial data.

### F. Honest Confidence Calibration (`src/lib/sizing/matcher.ts`)
- **No High Confidence on Generic/Manual Charts**: Generic brand charts (`sourceType: "brand"`) and manual charts (`sourceType: "manual"`) are capped at `"medium"` confidence.
- **Category Coverage Requirement**: Tops and outerwear require verified `chest` coverage; trousers require `waist` coverage; dresses require at least 2 key dimensions. Sparse coverage drops confidence to `"low"`.
- **Borderline Candidate Ties**: If penalty delta between best and runner-up is $< 0.08$, confidence drops to `"low"`.
- **Qualitative Honesty**: Confidence is reported as structured qualitative tiers (`"high" | "medium" | "low"`) without fabricated statistical probabilities.

---

## 4. Phase 3 Accomplishments: Real Retailer & Product Intelligence

### A. HTML Table & Structured Size Chart Extractor (`src/lib/retailers/table-extractor.ts`)
- **Multi-Orientation Parsing**:
  - Horizontal tables: rows = sizes, columns = dimensions.
  - Vertical / transposed tables: rows = dimensions, columns = sizes.
- **Heuristic Dimension & Size Recognition**:
  - Automatically identifies clothing dimensions (`chest`, `waist`, `hip`, `inseam`, `outseam`, `shoulder`, `length`, `height`).
  - Automatically parses standard clothing size labels (`XS`–`5XL`, numeric waist sizes `28`–`48`, dual sizes `30x30`, etc.).
- **Automatic Unit & Semantics Detection**:
  - Detects `cm` vs `in` from table headers, captions, or contextual headings. Converts inches to centimeters with `originalUnit` tracking.
  - Identifies flat-width semantics (`"pit to pit"`, `"across"`, `"half chest"`, `"laid flat"`, `"1/2"`) and circumferences (`"round"`, `"body"`, `"circumference"`).
- **Physical Validation & Normalization**:
  - Every extracted table passes through `validateAndNormalizeSizeChart()` to ensure physical realism against adult anthropometric limits.
  - Maintains a complete dimension-by-dimension audit log (`ExtractedDimensionRecord[]`).

### B. Product & Chart In-Memory Caching (`src/lib/retailers/cache.ts`)
- **TTL Expiry & Normalized Keys**:
  - 15-minute default TTL with tracking parameter removal (`utm_*`, `fbclid`, `gclid`, etc.).
  - Variant-aware cache keys (`<normalized-url>#variant=<id>`).
- **In-Flight Request Deduplication**:
  - Concurrent requests to the same URL join the in-progress fetch promise, eliminating redundant network traffic.
- **Safe Eviction & Failure Handling**:
  - Automatic LRU-style eviction when capacity (200 entries) is reached.
  - Never permanently caches failed extractions or network timeouts.

### C. Modular Retailer Adapters (`src/lib/retailers/`)
- **ShopifyRetailerAdapter (`shopify-adapter.ts`) [Status: `active`]**:
  - Handles independent boutique and fashion brands on Shopify.
  - Confirms Shopify platform via `isShopifyHtml()` heuristics (`cdn.shopify.com`, `window.Shopify`, meta tokens) before asserting platform support.
  - Extracts structured product metadata and multi-sku variants (`ProductVariant[]`) with pricing, availability, and color/size breakdown from schema.org JSON-LD and HTML elements.
  - Grants verified product status (`isVerified: true`) ONLY when size tables are confirmed inside verified product descriptions with complete category dimensions.
- **GenericRetailerAdapter (`generic-adapter.ts`) [Status: `beta`]**:
  - Universal OpenGraph and schema.org JSON-LD parser.
  - Integrated with `TableChartExtractor` to parse static HTML size tables across arbitrary retailers.
  - Explicitly marks extracted charts as unverified brand estimates (`sourceType: "brand"`, `isVerified: false`, `isEstimate: true`), strictly preventing generic HTML extractions from receiving high confidence.
- **Honest SPA Fallback: Zara & H&M (`zara-adapter.ts`, `hm-adapter.ts`) [Status: `manual_only`]**:
  - Transparently acknowledges when size charts are rendered behind dynamic client-side Web Components, triggering manual chart entry rather than fabricating data.

### D. Provenance & High Confidence Enforcement (`src/lib/sizing/matcher.ts`)
- **Strict Verification Gate**: `isVerifiedProduct` is strictly evaluated as:
  ```ts
  chart.provenance?.sourceType === "product" &&
  (chart.provenance?.isVerified ?? false) === true &&
  Boolean(chart.provenance?.verifiedAt) &&
  !chart.provenance?.isEstimate &&
  chart.provenance?.extractionMethod !== "fallback" &&
  chart.provenance?.extractionMethod !== "manual_entry"
  ```
- **Zero Accidental Verification**: Generic HTML extractions, manual charts, and charts lacking confirmed product-specific provenance are capped at `"medium"` or `"low"` confidence.
- **Strict User Forgery Prevention**: The server-side API guarantees that user input cannot forge `sourceType: "product"` or `isVerified: true`.

### E. URL & Network Security Safeguards (`src/lib/security/url-safety.ts`)
- **Port Restriction**: Restricts outbound connections strictly to standard HTTPS (port `443` or default). Blocks internal ports (e.g. `8080`, `6379`, `22`, `9200`).
- **Comprehensive IP Blocking**: Rejects private RFC 1918, loopback (`127.0.0.0/8`), link-local/cloud metadata (`169.254.169.254`), Carrier-Grade NAT (`100.64.0.0/10`), documentation blocks (`192.0.2.0/24`, `198.51.100.0/24`, `203.0.113.0/24`), benchmarking (`198.18.0.0/15`), and IPv4-mapped IPv6 addresses (`::ffff:x.x.x.x`).
- **Content-Type Enforcement**: Validates that HTTP responses declare `text/html` or `application/xhtml+xml`. Rejects binary files, images, PDFs, and streaming payloads with HTTP 415.
- **DNS Rebinding & Redirect Defense**: Re-resolves and validates target destinations on every redirect hop (up to 3 redirects).
- **Resource Capping**: 2MB response size limit streamed with chunked byte counting; 8-second request timeout via `AbortController`.

### F. Cache Correctness & Production Architecture (`src/lib/retailers/cache.ts`)
- **True LRU Eviction**: Cache hit refreshes key position in memory; least-recently-used entry is evicted when capacity (200 entries) is reached.
- **Variant Normalization**: Strips marketing parameters (`utm_*`, `fbclid`, `gclid`, etc.) and canonicalizes `?variant=...` to ensure deterministic cache hits.
- **In-Flight Deduplication**: Coalesces concurrent requests for the same URL, preventing external thundering herds.
- **Safe State**: Never caches failed requests or timeouts.
- **Production Architecture Note**: The cache is process-local in-memory. In multi-instance serverless deployments (e.g. Vercel), each container holds an isolated pool; external distributed stores (e.g. Upstash Redis) can be backed behind this interface for global synchronization.

---

## 5. Verification & Test Coverage

All automated suites pass cleanly:

1. **Vitest Test Suite (18 test files, 130 tests)**:
   - `src/lib/sizing/matcher.test.ts` (27 tests)
   - `src/lib/sizing/ease.test.ts` (14 tests)
   - `src/app/api/analyze/manual/manual-analyze.test.ts` (13 tests)
   - `src/lib/retailers/table-extractor.test.ts` (9 tests)
   - `src/lib/retailers/cache.test.ts` (8 tests)
   - `src/lib/units/converter.test.ts` (8 tests)
   - `src/lib/security/url-safety.test.ts` (7 tests)
   - `src/lib/validation/profile-schema.test.ts` (6 tests)
   - `src/lib/retailers/chart-validator.test.ts` (6 tests)
   - `src/app/api/analyze/analyze.test.ts` (5 tests)
   - `src/lib/sizing/size-comparison.test.ts` (5 tests)
   - `src/lib/storage/saved-analyses.test.ts` (4 tests)
   - `src/lib/storage/profile-editing.test.ts` (4 tests)
   - `src/lib/retailers/provenance-security.test.ts` (4 tests)
   - `src/lib/retailers/product-parser.test.ts` (3 tests)
   - `src/lib/retailers/shopify-adapter.test.ts` (3 tests)
   - `src/lib/storage/profile-storage.test.ts` (3 tests)
   - `src/app/api/analyze/journey.test.ts` (1 test — end-to-end 10-step journey)
   - **Total: 130 passing unit & integration tests (0 failures).**

2. **TypeScript Compilation**:
   - `npx tsc --noEmit` exits with code 0 (0 errors).

3. **Code Style & Linting**:
   - `npm run lint` exits with code 0 (0 warnings, 0 errors).

4. **Production Turbopack Build**:
   - `npm run build` succeeds completely with static and dynamic routes compiled in ~1.4s.

---

## 6. Phase 3.5: Production Readiness Hardening Highlights

1. **Pluggable Cache Architecture (`src/lib/retailers/cache.ts`)**:
   - Decoupled `IExtractionCacheStore` with a true in-memory LRU store (`InMemoryLRUStore`) that shifts accessed keys to the tail on read.
   - Provides turnkey compatibility for external distributed backends (e.g., Redis / Upstash) across serverless micro-instances.
2. **Provenance Security Boundary (`src/lib/retailers/provenance-security.test.ts`, `matcher.ts`)**:
   - Strict unforgeable boundary: `isVerified === true` can only be set when extracted from verified product scope, matching variant, and possessing required dimensions.
   - User payloads and generic HTML fallback cannot forge high confidence.
3. **Robust 2D Grid Table Parser (`src/lib/retailers/table-extractor.ts`)**:
   - `tableToMatrix()` expands `colspan` and `rowspan` to prevent column misalignment in complex retail tables.
   - Negative keyword filtering excludes non-sizing tables (shipping, returns, payment, materials).
   - Per-column unit conversion ensures cm/in dual tables are scaled accurately without corrupting audit records.
   - Dual size label parsing (e.g. `S/M`, `30x30`).
   - Footwear and accessory table detection with safe category isolation.
4. **Structured Redacted Logging (`src/lib/observability/logger.ts`)**:
   - Operational telemetry for security events, adapter routing, and cache hits.
   - Automatic deep redaction of private body anthropometrics (`chestCm`, `waistCm`, etc.), authorization tokens, and credentials.
5. **Frontend Race-Condition & Variant Integrity (`src/app/analyze/page.tsx`)**:
   - `latestRequestIdRef` ensures async responses from delayed requests are dropped if a newer request was dispatched.
   - Real-time variant switching synchronizes variant ID and image without resetting page state.

---

## 7. Phase 4: Production Integration & End-to-End Shopping Experience Highlights

1. **End-to-End User Journey (`src/app/api/analyze/journey.test.ts`)**:
   - Integrated full 10-step flow: Profile Creation -> Calibration -> URL Analysis -> Retailer Identification -> Variant Switching -> Provenance Verification -> Sizing Matching -> Explanations -> Comparison Matrix -> Saved History.
   - Dead-ends eliminated: guest analyses smoothly guide users to calibrate without losing product context (`returnUrl`).
2. **Measurement Profile Experience & Editing (`src/components/profile/profile-form.tsx`, `profile-storage.ts`)**:
   - Partial editing (`updateStoredProfile`) preserves profile ID, consent, and unedited dimensions.
   - Clear visual indicators distinguish required (`height`, `chest`, `waist`) vs optional (`hip`, `shoulder`, `inseam`, `outseam`) dimensions.
   - Category Readiness Breakdown provides live feedback on readiness for Tops, Trousers, and Dresses.
   - Zero fabricated defaults and zero silent substitutions.
3. **Product Analysis Experience (`src/app/analyze/page.tsx`)**:
   - Synchronous variant selection updates server-side analysis records dynamically.
   - Error banner equipped with instant "Retry Inspection" and "Switch to Manual Chart".
   - Context-aware CTA button adapts between "Configure Chart", "Calibrate Profile", and "Calculate Fit".
4. **Recommendation Explanations & Calibration (`src/lib/sizing/matcher.ts`, `size-hero-card.tsx`)**:
   - Qualitative confidence calibration (`high`, `medium`, `low`) with transparent explanations.
   - Coverage telemetry detailing evaluated vs missing dimensions.
   - Evaluated dimension pill tags with body measurements.
   - Zero invented percentage confidence scores.
5. **Product-Specific Size Comparison Matrix (`src/components/results/size-comparison-table.tsx`)**:
   - Detailed matrix comparing user body measurements, garment specifications, applied ease allowances, fit deltas, and adjacent sizes (smaller & larger).
   - Clear semantics indicators ("Circumference", "Flat width (doubled)").
   - Never compares raw flat-width against circumference without proper normalization.
   - Marks unmeasured or unmodeled dimensions honestly as "Comparison Unavailable".
6. **Persistent Saved Products & Hub (`src/lib/storage/saved-analyses-storage.ts`, `src/app/dashboard/page.tsx`)**:
   - Save, inspect, reanalyze, and delete saved products.
   - Detects when an analysis record is a "Historical Snapshot" due to subsequent user profile updates.
   - Direct one-click re-analysis pre-populates URL and variant.

---

## 8. Phase 4.5: Final Production Audit & Release Readiness Report

### A. Audit Objectives & Scope
- **Persistent Storage & Data Integrity**: Audit client storage boundary vs server session store, multi-user isolation verification, partial profile updates, and snapshot immutability.
- **API Security & Network Resilience**: Strict input schemas, bounded payload limits (100KB), SSRF defense, privacy redaction, and bounded timeouts.
- **Recommendation Correctness**: Body vs garment measurement evaluation, flat-width normalization without double-doubling, qualitative confidence calibration, and no-match vs insufficient-data handling.
- **Release Classification**: Release Blockers, High-Priority Fixes, Medium-Priority Enhancements, and Accepted Limitations.

### B. Data Integrity & Multi-User Boundary Finding
- **Storage Architecture**:
  - **Client Storage**: User profiles and saved analysis snapshots are stored locally in the user's browser via `localStorage` (`fitmatch_user_profile`, `fitmatch_saved_analyses`). Origin-based isolation guarantees that one user's browser cannot access another user's client-side profile or saved history.
  - **Server Session Store**: The server routes (`/api/profile`, `/api/analyze`, `/api/analyses`) use in-memory session maps (`memoryStore`, `globalAnalyses`) keyed by `profileId` / `analysisId` or defaulting to `"default_guest"`.
  - **Classification (Accepted Limitation for Staging)**: Multi-user tenant isolation on the server requires session tokens/JWTs or a persistent database (PostgreSQL/Redis). For staging/single-user evaluation, client-side isolation is completely intact. Multi-tenant production will require adding an authentication layer (e.g. NextAuth/Clerk) before public deployment.

### C. Security & Robustness Hardening Completed
1. **100KB Payload Limits**: Enforced on both `POST /api/analyze` and `POST /api/analyze/manual` with `413 PAYLOAD_TOO_LARGE`.
2. **SSRF Guard**: Strict validation against non-HTTPS protocols, local/private IP ranges, and internal hostnames with `403 URL_BLOCKED`.
3. **Privacy Telemetry**: Structured logger sanitizes all URLs and automatically redacts raw anthropometric measurements (`chestCm`, `waistCm`, etc.) and credentials.
4. **Drift-Free Unit Conversion**: Dual-state canonical CM reference prevents precision drift across repeated unit toggles.
5. **Snapshot Immutability**: Historical analyses are assigned immutable IDs (`anlz_${Date.now()}_${random}`); re-analysis produces a distinct record, preserving historical comparisons.

### D. Verification Summary
- **Automated Test Suite**: 18 test files, 132 tests passing (`npx vitest run`).
- **TypeScript**: 0 errors (`npx tsc --noEmit`).
- **ESLint**: 0 warnings, 0 errors (`npm run lint`).
- **Production Build**: Turbopack build successful in ~1.4s with 10 static and dynamic routes compiled (`npm run build`).
- **Git Tree Check**: `git diff --check` clean, zero whitespace errors.
- **Final Verdict**: `READY FOR STAGING`.

---

## 9. Phase 5: Authentication & Persistent Database Architecture

### A. Database Architecture & Schema Design
- **ORM & Dialect**: Drizzle ORM (`drizzle-orm`) with PostgreSQL.
- **Dual-Engine Execution**:
  - **Production/Staging**: Native PostgreSQL connection via `pg.Pool` or `@neondatabase/serverless` driven by `DATABASE_URL`.
  - **Automated Testing & Local**: Embedded `@electric-sql/pglite` (WASM PostgreSQL engine in Node.js) providing 100% native PostgreSQL SQL compliance without requiring an external database daemon.
- **Relational Models (`src/lib/db/schema.ts`)**:
  - `users`: User entity (`id`, `email` [unique], `password_hash`, `name`, `created_at`, `updated_at`).
  - `sessions`: Persistent sessions (`id` [token], `user_id` [FK -> `users.id` CASCADE], `expires_at`, `created_at`).
  - `user_profiles`: Authoritative anthropometric profiles (`id`, `user_id` [FK -> `users.id` CASCADE, UNIQUE], `name`, `unit`, `height_cm`, `chest_cm`, `waist_cm`, `hip_cm`, `shoulder_cm`, `inseam_cm`, `outseam_cm`, `fit_preference`, `consent`, `created_at`, `updated_at`).
  - `products`: Product entity avoiding duplicate retailer records across users (`id`, `canonical_url` [unique], `brand`, `title`, `category`, `image_url`, `currency`, `price`, `created_at`, `updated_at`).
  - `product_variants`: Variant specifications (`id`, `product_id` [FK -> `products.id` CASCADE], `retailer_variant_id`, `sku`, `title`, `size`, `color`, `available`, `image_url`, `created_at`).
  - `size_chart_snapshots`: Immutable size chart snapshots preserving provenance (`id`, `product_id` [FK], `chart_type`, `category`, `unit`, `original_unit`, `source_type`, `extraction_method`, `is_verified`, `verified_at`, `raw_chart_data`, `created_at`).
  - `saved_analyses`: User saved analyses / wardrobe records (`id`, `user_id` [FK -> `users.id` CASCADE], `product_id`, `product_variant_id`, `chart_snapshot_id`, `status`, `recommended_size`, `confidence`, `confidence_explanation`, `is_verified`, `comparison_matrix`, `coverage`, `warnings`, `product_snapshot`, `profile_snapshot`, `created_at`, `updated_at`).
  - `analysis_history`: Immutable audit trail of every recommendation run by the user (`id`, `user_id` [FK -> `users.id` CASCADE], `analysis_id`, `product_id`, `status`, `recommended_size`, `confidence`, `snapshot`, `created_at`).

### B. Authentication & Session Management
- **Provider & Cryptography**: Self-hosted session authentication integrated into Next.js App Router.
- **Password Security**: Standard `bcryptjs` with 12 salt rounds (`validatePasswordStrength` enforcing minimum 8 characters, letters, and numbers). Zero custom crypto.
- **Session Tokens**: 256-bit cryptographically secure random tokens (`sess_${crypto.randomBytes(32).toString('hex')}`).
- **Cookies**: HTTP-only, SameSite=Lax, Secure (in production), 30-day sliding expiry (`fitmatch_session`).
- **Identity Derivation**: `userId` is strictly derived on the server via `getSession(req)`. Request body `userId` fields are never trusted.

### C. Multi-User Isolation & Access Control
- **Database-Level Ownership Enforcement**:
  - `GET /api/profile`: `WHERE user_profiles.user_id = session.user.id`.
  - `POST /api/profile`: `WHERE user_profiles.user_id = session.user.id`.
  - `DELETE /api/profile`: `WHERE user_profiles.user_id = session.user.id`.
  - `GET /api/analyses`: `WHERE saved_analyses.user_id = session.user.id`.
  - `GET /api/analysis/[id]`: `WHERE saved_analyses.id = id AND saved_analyses.user_id = session.user.id`.
  - `DELETE /api/analysis/[id]`: `WHERE saved_analyses.id = id AND saved_analyses.user_id = session.user.id`.
- **Zero Information Leakage**: Cross-user read or delete attempts return generic `404 NOT_FOUND` without disclosing whether the record exists under another tenant.
- **Complete Guest Fallback Removal**: The server routes no longer default unauthenticated requests to `"default_guest"`. Unauthenticated requests to protected resources return `401 UNAUTHORIZED`.

### D. Migration & Backward Compatibility
- **Endpoint**: `POST /api/migration/import` (`src/app/api/migration/import/route.ts`).
- **Data Safety**:
  - Allows authenticated users to safely import their existing `localStorage` profiles and wardrobe items into PostgreSQL.
  - Automatically deduplicates records to avoid duplicate products or analyses.
  - Validates schemas against `MeasurementProfileSchema`.
  - Strips forged verification flags on untrusted client inputs.
  - Never deletes local browser records upon migration failure.

### E. Frontend & Visual Aesthetic Preservation
- **Monochromatic UI Preserved**: Auth modal (`AuthModal`) and navigation controls in `SiteHeader` match the Swiss/minimal aesthetic with `#0a0a0c` dark surfaces, `border-neutral-800`, typography tokens, and luxury cursor integration.
- **Dashboard Integration**: User dashboard gracefully adapts between authenticated PostgreSQL state and guest local session, offering one-click sign-in to persist records.

### F. Verification & Test Summary
- **Test Suite**: 20 test files, 144 tests passing (`npx vitest run`).
- **TypeScript**: 0 errors (`npx tsc --noEmit`).
- **ESLint**: 0 warnings, 0 errors (`npm run lint`).
- **Production Build**: 15 static and dynamic routes compiled successfully in Turbopack (`npm run build`).
- **Git Tree Check**: `git diff --check` clean, zero whitespace errors.
- **Status**: Complete, Tested, and Verified.

---

## 10. Phase 5.5: Authentication Security & Database Production Audit

### A. Critical Security Hardening Implemented
1. **Cryptographic Session Token Hashing (`src/lib/auth/session.ts`)**:
   - Raw session tokens are never stored in the database.
   - Database stores only the SHA-256 hash (`hashSessionToken(rawToken)`) in `sessions.id`.
   - Protects users from session hijacking if a database dump or read leak occurs.
2. **Timing-Attack Neutralization (`src/app/api/auth/login/route.ts`)**:
   - Compares password against a pre-computed dummy bcrypt hash when email does not exist.
   - Ensures constant-time execution (~150-200ms) regardless of email validity, eliminating account enumeration vectors.
3. **Session Fixation Defense & Token Rotation (`src/lib/auth/session.ts`)**:
   - Rotating session tokens upon successful registration or login (`rotateSession`).
   - Automatically revokes the prior session identifier before issuing a new one.
4. **CSRF Origin Validation (`src/lib/security/csrf.ts`)**:
   - Validates `Origin` and `Referer` headers on all state-mutating requests (`POST`, `PUT`, `DELETE`).
   - Rejects mismatched origins with `403 CSRF_FAILED`.
5. **Brute-Force Rate Limiting (`src/lib/security/rate-limiter.ts`)**:
   - Sliding-window IP/email rate limiting on login (5 attempts / 15 mins), registration (5 attempts / 1 hour), and URL extraction (30 requests / 1 min).
   - Rejects abuse with `429 TOO_MANY_REQUESTS` and explicit `Retry-After` headers.
6. **Production Fail-Fast Database Configuration (`src/lib/db/index.ts`)**:
   - Throws immediate fatal exception in `NODE_ENV === "production"` if `DATABASE_URL` is missing.
   - Forbids silent fallback to ephemeral PGlite in production.
7. **Complete Account Lifecycle & Revocation**:
   - `DELETE /api/auth/account`: Erases user account, profile, sessions, and saved history via cascade while preserving shared catalog products.
   - `POST /api/auth/revoke-sessions`: Revokes all active sessions across devices.

### B. Verification & Test Summary
- **Test Suite**: 21 test files, 151 tests passing (`npx vitest run`).
- **TypeScript**: 0 errors (`npx tsc --noEmit`).
- **ESLint**: 0 warnings, 0 errors (`npm run lint`).
- **Production Build**: 17 static and dynamic routes compiled successfully in Turbopack (`npm run build`).
- **Git Tree Check**: `git diff --check` clean, zero whitespace errors.
- **Classification Verdict**: `READY FOR PRODUCTION REVIEW`.

---

## 11. Phase 6: Real-World Integration & End-to-End QA

### A. Real-World Integration & QA Test Matrix (`src/lib/qa/real-world-qa.test.ts`)
1. **Complete 16-Step User Journey Tested End-to-End**:
   - Guest visits and attempts unauthorized profile access (`401 Unauthorized`).
   - Guest ingests valid Shopify product URL, successfully extracting product metadata, variants, and verified size chart snapshot.
   - User selects specific garment variant (Size M).
   - User registers an authoritative account (`POST /api/auth/register`) and receives secure HTTP-only session cookie.
   - User calibrates universal measurement profile with 7 anthropometric dimensions (`height`, `chest`, `waist`, `hip`, `shoulder`, `inseam`, `outseam`), unit selection, and consent.
   - Evaluates size recommendation with qualitative confidence tier (`"high"`) and transparent reasoning.
   - Verifies `SizeComparisonTable` dimensional comparison matrix comparing body, garment, ease, and fit status (`"ideal"`).
   - Dynamically switches variant (Size S) via `/api/analyze`, verifying synchronized recalculation.
   - Saves analysis to persistent wardrobe database (`POST /api/analyses`).
   - Inspects dashboard hub (`GET /api/analyses`), verifying persistence of saved wardrobe.
   - Logs out session (`POST /api/auth/logout`), immediately invalidating session token.
   - Logs back in (`POST /api/auth/login`), issuing a fresh rotated session cookie.
   - Updates profile measurements (simulating 4cm waist expansion).
   - Verifies profile drift detection (`isHistoricalAnalysis`), flagging that the saved analysis was calibrated against a superseded body profile.
   - Deletes saved analysis (`DELETE /api/analysis/[id]`), verifying subsequent lookup returns `404 Not Found`.
   - Executes complete account erasure (`DELETE /api/auth/account`), verifying cascade deletion of user, sessions, profile, and wardrobe analyses while shared catalog products remain intact.

2. **Multi-User Isolation & Adversarial QA**:
   - User A registers, creates profile, and saves private cashmere analysis.
   - User B registers with independent credentials.
   - Adversarial verification:
     - User B querying `GET /api/profile` receives only their own profile (or null), never User A's profile.
     - User B querying `GET /api/analysis/[userA_id]` receives `404 Not Found`.
     - User B attempting `DELETE /api/analysis/[userA_id]` receives `404 Not Found` and does not delete User A's record.
     - User B querying `GET /api/analyses` receives only their own empty wardrobe list.
     - User A confirms their analysis remains intact and private.

3. **Retailer Extraction Truthfulness & Failure Isolation**:
   - Structured Shopify pages yield verified size charts (`isVerified: true`).
   - Generic HTML pages lacking verified brand markup are strictly marked unverified (`isVerified: false`) and capped at `"medium"` confidence.
   - SPA dynamic-content fallbacks (Zara / H&M without SSR tables) return `status: "manual_required"` and transparent warning prompts, never fabricating fake measurements or fake size charts.

4. **Sizing Engine Regression**:
   - Explicit `flat_width` semantics doubles exactly once (`wasDoubled: true`).
   - `circumference` semantics is NOT doubled (`wasDoubled: false`).
   - Unknown semantics is NOT silently doubled (`wasDoubled: false`).
   - Unmodeled categories return `supported: false` and `insufficient_data`, eliminating arbitrary fallback numbers.
   - Trouser length allowances (target delta 0cm, tolerance $\pm 2$cm) are strictly isolated to trousers and never inherited by tops or dresses.

5. **Database Transaction & Fail-Fast Configuration**:
   - Production mode (`NODE_ENV === "production"`) throws a fatal configuration exception if `DATABASE_URL` is omitted, forbidding silent fallback to ephemeral PGlite.
   - Connection pool caching via `globalThis` reuses database instances across serverless requests.

### B. Environment & Infrastructure Reality
- **Local Mac Environment**: `psql` / external PostgreSQL daemon is not installed on this local development Mac.
- **Local & CI Engine**: Local automated tests run on `@electric-sql/pglite`, an in-process WebAssembly PostgreSQL engine that executes real PostgreSQL DDL, foreign keys, constraints, and cascades.
- **Production Boundary**: In production (`NODE_ENV === "production"`), `getDb()` strictly requires a real external PostgreSQL connection string (`DATABASE_URL`).

### C. Final Verification Suite
- **Test Suite**: 22 test files, 156 tests passing (`npx vitest run`).
- **TypeScript**: 0 errors (`npx tsc --noEmit`).
- **ESLint**: 0 warnings, 0 errors (`npm run lint`).
- **Production Build**: 17 static and dynamic routes compiled successfully in Turbopack (`npm run build`).
- **Git Tree Check**: `git diff --check` clean, zero whitespace errors.
- **Frontend Aesthetic**: 100% preserved (monochromatic luxury palette, typography, 3D mannequin, animations).

### D. Final Classification Verdict
**STAGING CANDIDATE — EXTERNAL INTEGRATION PENDING**
The FITMATCH codebase is completely hardened, mathematically verified, adversarial-tested, and clean. Prior to promoting from staging to public production, external PostgreSQL database hosting and production environment credentials (`DATABASE_URL`, `SESSION_SECRET`) must be configured on the deployment infrastructure.

---

## 12. Phase 7: Infrastructure & Staging-Readiness Audit

### A. Pre-Phase-7 Baseline Verification
1. **Production `DATABASE_URL` Fail-Fast Check**:
   - Confirmed `src/lib/db/index.ts` contains the mandatory `NODE_ENV === "production" && !databaseUrl` fail-fast check prior to checking `dbInstance`.
2. **PGlite Production Quarantine**:
   - Confirmed explicit runtime barrier prevents PGlite instantiation in `NODE_ENV === "production"`.
3. **Initialization Guard & Single-Execution for Concurrent Requests**:
   - Confirmed `dbInstance` and `initPromise` guards prevent race conditions and ensure single execution across concurrent requests.
4. **Authoritative Disk State & Conflict Resolution**:
   - Confirmed zero residual save conflicts and clean disk version.
5. **Git Status & Phase Work Preservation**:
   - Confirmed all Phase 1 through Phase 6 sizing engine, retailer, auth, and QA achievements remain intact.

### B. Phase 7 Infrastructure Deliverables
1. **Health & Readiness Probe Endpoint (`GET /api/health`)**:
   - Implemented `src/app/api/health/route.ts` returning HTTP 200/503 with structured JSON:
     - `status`: `"healthy"` | `"unhealthy"`
     - `database`: `status: "connected"`, `latencyMs` probe
     - `uptimeSeconds`: Server process uptime
     - `environment`: `NODE_ENV`
     - `version`: Application semver
   - Test suite: `src/app/api/health/health.test.ts`.
2. **Drizzle Kit Staging Configuration (`drizzle.config.ts`)**:
   - Declarative migration configuration targeting `./src/lib/db/schema.ts` and outputting migrations to `./drizzle`.
   - Ready for `npx drizzle-kit push` and `npx drizzle-kit generate` in staging environments.
3. **Production Security Headers (`next.config.ts`)**:
   - Standard security headers injected on all routes:
     - `X-Content-Type-Options: nosniff`
     - `X-Frame-Options: DENY`
     - `Referrer-Policy: strict-origin-when-cross-origin`
     - `X-DNS-Prefetch-Control: on`
     - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
4. **Environment Configuration Specification (`.env.example`)**:
   - Documented `DATABASE_URL` (mandatory in production), `SESSION_SECRET` (entropy recommendations), `NEXT_PUBLIC_APP_URL`, and `NODE_ENV`.

### C. Final Verification Results
- **Vitest Suite**: 23 test files, 157 tests passing (`npx vitest run`).
- **TypeScript**: 0 errors (`npx tsc --noEmit`).
- **ESLint**: 0 warnings, 0 errors (`npm run lint`).
- **Next.js Production Build**: 18 static and dynamic routes compiled in ~1.8s with Turbopack (`npm run build`).
- **Git Tree Check**: `git diff --check` clean, zero whitespace errors.
- **Frontend Aesthetics**: 100% preserved (monochromatic luxury palette, typography, 3D mannequin, animations).

### D. Final Classification Verdict
**READY FOR STAGING DEPLOYMENT**
All application code, security barriers, fail-fast safeguards, health probes, and migration configurations are validated. Staging rollout can proceed upon provisioning the external PostgreSQL instance.

---

## 13. Phase 7.5: Real PostgreSQL Integration & Staging Deployment Verification

### A. Pre-Deployment Audit Findings
1. **Mandatory Production `DATABASE_URL`**: Verified. In `NODE_ENV === "production"`, `getDb()` throws an immediate fatal exception if `DATABASE_URL` is omitted.
2. **`SESSION_SECRET` Keyed HMAC Hashing**: Hardened. `hashSessionToken(rawToken)` actively uses `process.env.SESSION_SECRET` via HMAC-SHA-256 (`crypto.createHmac("sha256", secret)`), neutralizing precomputation and rainbow-table attacks.
3. **PGlite Production Quarantine**: Verified. An explicit runtime barrier strictly forbids PGlite initialization in `NODE_ENV === "production"`.
4. **HTTPS Cookie Security**: Verified. Session cookies enforce `HttpOnly; SameSite=Lax; Path=/` and append `; Secure` automatically when `NODE_ENV === "production"`.
5. **Zero Credential Exposure**: Verified. Neither the health endpoint (`/api/health`) nor client bundles expose database credentials, secrets, or internal connection strings.
6. **Git Credential Audit**: Verified. Zero `.env` files or credentials are tracked in Git.

### B. Controlled Migration Generation (`drizzle/0000_damp_lady_bullseye.sql`)
Generated repeatable, reversible SQL migration using `drizzle-kit generate`:
- **Tables**: `users`, `sessions`, `user_profiles`, `products`, `product_variants`, `size_chart_snapshots`, `saved_analyses`, and `analysis_history`.
- **Foreign Keys**: `CASCADE` for personal user entities (`sessions`, `user_profiles`, `saved_analyses`, `analysis_history`); `SET NULL` for shared catalog references (`products`, `product_variants`).
- **Indexes**: Unique constraint on `canonical_url`, `email`, and `user_id`; composite indexes on `(user_id, created_at)` and `(product_id, retailer_variant_id)`.

### C. Distributed Rate Limiting Architectural Analysis
- **Current Mechanism**: In-process sliding-window limiter (`Map<string, RateLimitRecord>`).
- **Serverless Limitation**: In multi-instance serverless deployments (e.g. Vercel Functions auto-scaling across AWS Lambda regions), each instance maintains independent memory maps. Request bursts spread across distinct instances are not globally throttled by local memory.
- **Recommended Production Architecture**: Integration with Upstash Redis (`@upstash/ratelimit`) or a database-backed sliding-window table for global rate-limiting across horizontally scaled edge/serverless nodes.

### D. Provider Setup Instructions & Backup/Restore Readiness
Documented complete onboarding specifications for Neon, Supabase, and AWS RDS:
- Connection pooling parameters (`pg.Pool`, `max: 10`, `sslmode=require`).
- Daily automated snapshot frequency with 7-to-30 day retention and Point-In-Time-Recovery (PITR).
- CloudWatch / Datadog / Sentry instrumentation recommendations for extraction failure and 5xx alerting.

### E. Classification Verdict
**EXTERNAL DATABASE NOT CONFIGURED**
All local code, security guards, migrations, and health endpoints are verified green. External staging PostgreSQL credentials have not been configured in the local development environment. Awaiting user-provisioned staging database credentials to execute real database acceptance testing.

---

## 14. Phase 7.8: Controlled Neon PostgreSQL Migration

### A. Pre-Migration Safety Verification
1. **Target Identification**:
   - Hostname: `ep-***.c-3.ap-southeast-1.aws.neon.tech`
   - Database Name: `neondb`
   - Endpoint: Serverless pooled endpoint (ap-southeast-1 region)
   - Pre-Migration Table State: Clean database (`information_schema.tables` returned `[]`)
2. **TLS Security Hardening**:
   - Updated `src/lib/db/index.ts` from `rejectUnauthorized: false` to strict TLS certificate validation (`ssl: true`).
   - Verified that Neon's public CA certificate chain handshakes seamlessly without certificate bypassing.
3. **Reversibility Guarantee**:
   - `drizzle/rollback_0000.sql` authored with explicit reverse-dependency cascade drops (`DROP TABLE IF EXISTS ... CASCADE`).

### B. Controlled Migration Application
- Applied `drizzle/0000_damp_lady_bullseye.sql` via programmatic Drizzle migrator in 4,732ms.
- Recorded migration hash `3028d6c659657e34b4beb6d050384c995288f6b139a1a0feed5b9f215d226617` in `drizzle.__drizzle_migrations`.
- **Tables Verified in PostgreSQL Catalog (8 total)**:
  `analysis_history`, `product_variants`, `products`, `saved_analyses`, `sessions`, `size_chart_snapshots`, `user_profiles`, `users`.
- **Foreign Keys Verified (10 total)**: Exact CASCADE, SET NULL, and RESTRICT rules confirmed via `information_schema.table_constraints`.
- **Indexes Verified (25 total)**: Primary keys, unique indexes (`canonical_url`, `email`, `user_id`), and composite lookup indexes confirmed via `pg_indexes`.

### C. Live Post-Migration Probes
- `SELECT 1` executed against Neon PostgreSQL 18.6 successfully.
- Live `drizzle(pool).execute(sql`SELECT 1`)` executed in 620ms.
- Health endpoint (`src/app/api/health/route.ts`) verified returning HTTP 200 with `status: "healthy"` and database `status: "connected"`.

### D. Final Classification Verdict
**NEON SCHEMA INITIALIZED AND VERIFIED**
The real Neon staging database schema is fully initialized, verified, and secured with strict TLS. Ready for live staging integration acceptance testing (test account registration, profile calibration, and wardrobe analysis).


---

## 15. PHASE 7.9 VERIFICATION REPORT: REAL NEON POSTGRESQL END-TO-END INTEGRATION

### A. Save Conflict Resolution
- Authoritative on-disk version of `src/lib/db/index.ts` strictly preserved.
- Critical production safeguard (`process.env.NODE_ENV === "production" && !databaseUrl`) remains prioritized before `if (dbInstance)` instance checks.
- PGlite production quarantine actively maintained.
- `dbInstance` and `initPromise` concurrency guards intact.
- Strict TLS SSL certificate validation enforced without bypasses.
- Zero duplicate logic, zero syntax errors, and zero unresolved conflicts across the repository (`git diff --check` passed).

### B. Live Neon Integration Test Suite (`src/lib/qa/neon-live-integration.test.ts`)
1. **User Authentication & Session Persistence**:
   - Registered disposable test user `staging_user_a_*@fitmatch.test`.
   - Verified bcrypt password hash (`$2b$`) in Neon `users` table.
   - Verified keyed HMAC-SHA-256 session token hash in Neon `sessions` table (raw token is never persisted).
   - Verified session revocation on logout and session rotation upon subsequent login.
2. **7-Point Body Profile Persistence**:
   - Persisted complete anthropometric profile (height, chest, waist, hips, shoulders, inseam, outseam).
   - Updated profile in Neon (`waistCm: 84 -> 88`).
   - Verified persistence across simulated application restarts (`_resetDbInstanceForTesting()`).
3. **Product Analysis & Saved Wardrobe Persistence**:
   - Verified Shopify apparel parsing, size recommendation, and ease calculations.
   - Persisted analysis snapshot in Neon `saved_analyses` and verified retrieval by ID after connection reset.
4. **Adversarial Multi-User Isolation**:
   - Registered independent User B.
   - Verified User B receives 404 when attempting to access or delete User A's profile or saved analyses.
5. **Account Deletion & Cascade Verification**:
   - Registered disposable User C, created profile and analysis.
   - Invoked `DELETE /api/auth/account`.
   - Confirmed cascade deletion removed User C from `users`, `sessions`, `user_profiles`, and `saved_analyses`.
   - Verified shared catalog product remained intact in Neon `products` table.
6. **Live Health Endpoint & Latency Benchmark**:
   - `GET /api/health` returned HTTP 200 with `status: "healthy"` and `database: "connected"`.
   - Measured live database roundtrip latency: ~97ms - 150ms.

### C. Automated Verification Results
- **Vitest Suite**: 163 tests passed across 24 test files (157 unit/component tests against PGlite + 6 live integration tests against Neon).
- **TypeScript**: 0 errors (`npx tsc --noEmit`).
- **ESLint**: 0 warnings, 0 errors (`npm run lint`).
- **Turbopack Build**: Successful production build (`npm run build`).
- **Whitespace / Git Check**: Clean (`git diff --check`).

### D. Final Classification Verdict
**REAL NEON END-TO-END INTEGRATION PASSED**
All live Neon staging database integration assertions executed and passed against external Neon PostgreSQL 18.6 with strict TLS.


---

## 16. PHASE 7.10 AUDIT REPORT: VERCEL STAGING DEPLOYMENT & SERVERLESS PRODUCTION READINESS

### A. Serverless Architecture & Connection Pooling Audit
- **Neon Pooled Connection Requirement**: Vercel Serverless Functions spin up as independent Node.js container instances. Direct connections (`ep-...`) would quickly exhaust connection quotas. Staging must strictly use Neon's connection pooler endpoint (`ep-...-pooler...` on port 5432) which connects to PgBouncer.
- **Connection Reuse**: The global pool caching pattern `globalThis.__fitmatch_pool__` properly caches the pool within each warm serverless worker instance.
- **Pool Sizing Recommendation**: Set `max: 2` or `max: 5` per serverless container to prevent hundreds of auto-scaled instances from consuming PgBouncer connection slots.
- **Cold-Start Concurrency Guard**: `initPromise` guarantees only one initialization routine executes per warm container. Runtime DDL statements are idempotent (`IF NOT EXISTS`).

### B. Rate Limiting Analysis & Multi-Instance Assessment
- **Current Implementation**: `SlidingWindowRateLimiter` (`src/lib/security/rate-limiter.ts`) uses an in-memory `Map` per Node.js process.
- **Serverless Limitation**: Across multiple concurrent Vercel serverless worker instances, in-memory state is isolated per instance. An attacker whose requests hit different cold or concurrent instances experiences independent rate counters.
- **Production Recommendation**:
  1. *Option A (Recommended for Vercel)*: Upstash Redis with `@upstash/ratelimit` (HTTP REST API, sub-millisecond edge latency, native Vercel integration, free tier covers ~10k req/day).
  2. *Option B*: Neon-backed unlogged PostgreSQL table with row-level locks and TTL cleanup (avoids external services, but adds ~50ms database roundtrips to every mutation request).
  3. *Option C*: Vercel WAF Rate Limiting rules configured at the platform edge.

### C. Cookie, Session & CSRF Audit
- **Session Cookies**: Formatted with `HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000` and conditionally appended with `; Secure` when `NODE_ENV === "production"`.
- **CSRF Behind Proxies**: Hardened `validateCsrf` in `src/lib/security/csrf.ts` to inspect both `Host` and `x-forwarded-host` headers. Legitimate requests proxied through Vercel's edge network or custom staging domains match reliably without weakening origin validation.
- **Session Token Hashing**: Keyed HMAC-SHA-256 prevents database dump exposure from compromising active sessions.

### D. Environment & Deployment Readiness
- Mandatory staging variables documented in `.env.example`: `DATABASE_URL` (pooled), `SESSION_SECRET`, `NEXT_PUBLIC_APP_URL`.
- Sensitive `.env*.local` verified in `.gitignore`.
- Production build with Next.js Turbopack generates all 18 routes cleanly.

### E. Quality & Test Audit Results
- **Vitest Suite**: 163 passed (163) across 24 test files.
- **TypeScript**: 0 errors (`npx tsc --noEmit`).
- **ESLint**: 0 warnings, 0 errors (`npm run lint`).
- **Turbopack Build**: 0 errors (`npm run build`).
- **Whitespace / Conflicts**: Clean (`git diff --check`).

### F. Final Classification Verdict
**READY WITH DOCUMENTED LIMITATIONS**
The codebase is fully compatible and prepared for a separate Vercel staging deployment. The documented limitation is that in-memory sliding-window rate limiting operates per-serverless instance; transition to Upstash Redis or Neon-backed distributed rate limiting is recommended before high-volume public production release.
