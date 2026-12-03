> Wave E3 documentation correction (2026-12-03): this is a historical Wave E report. Its original disposition labels are not current release approval. Corrections below distinguish what Wave E actually exercised from the additional Wave E2/E3 tests; see `S17-WAVE-E3-CONTINUOUS-REMEDIATION.md` for current qualification.

# Strength Studio — S17 Wave E Adversarial Findings Remediation & Requalification

**Status:** `PASS — READY FOR INDEPENDENT RE-REVIEW`  
**Owner iPhone Preview Gate:** **HOLD / BLOCKED PENDING FRESH INDEPENDENT ADVERSARIAL RE-REVIEW**  
**Repository:** `Strength-studio/strength-studio-backend`  
**Wave E Branch:** `codex/s17-wave-e-adversarial-remediation`  
**Wave E Draft PR:** [#17](https://github.com/Strength-studio/strength-studio-backend/pull/17) (`OPEN`, `Draft`, unmerged; base `codex/s17-wave-d-unified-remediation`)  
**Frozen Wave D Baseline:** PR [#16](https://github.com/Strength-studio/strength-studio-backend/pull/16) @ `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228` (`OPEN`, `Draft`, unmerged)  
**Verified Wave E Code SHA:** `e7577dc041fbcd6ee63b557a0f5cb080f948317f`  
**Date:** 2026-12-01 (UTC)  

---

## 1. Executive Summary

The prior Independent Adversarial Review of S17 Wave D (`docs/qualification/S17-WAVE-D-INDEPENDENT-ADVERSARIAL-REVIEW.md`) returned **`FAIL`** with **15 confirmed findings** (0 CRITICAL, 3 HIGH, 8 MEDIUM, 3 LOW, 1 INFO) and halted Owner iPhone Preview at Gate 1.

S17 Wave E executed a full, evidence-based remediation across the PostgreSQL 17 database layer (additive Migration `#32`), NestJS Backend, Next.js Dashboard BFF and UI, Flutter Mobile client, Python encrypted backup/restore tooling, and OpenAPI contract:

- **All 15 confirmed findings (`ADV-01` through `ADV-15`)** are remediated, covered by targeted regression and adversarial tests, and verified end-to-end.
- **467 automated tests** executed across Python backup/restore (11), Backend unit (34), Backend PostgreSQL 17 integration (251), Dashboard HTTP + Headless Chrome (85), and Flutter mobile (86): **467 passed, 0 failed, 0 skipped**.
- **5/5 hosted GitHub Actions CI jobs passed** on both `push` (Run [`46768260571`](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46768260571)) and `pull_request` (Run [`46768273775`](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46768273775)) for code SHA `e7577dc041fbcd6ee63b557a0f5cb080f948317f`, including live populated DB upgrade (`16 -> 32` migrations), operational encrypted backup & sanitized restore with reset-token replay blocking, isolated Docker Compose fault injection, OpenAPI snapshot check (`0` diff), Flutter web/Android APK builds, and iOS simulator compilation.
- **No unauthorized actions were performed:** no PRs were merged or altered in state, no deployments occurred, Hostinger VPS / DNS / TLS / SMTP / Apple signing were not touched, and no Owner iPhone Preview build was packaged.
- **Recommendation:** `PASS — READY FOR INDEPENDENT RE-REVIEW`. A **fresh independent adversarial review** against the exact final Wave E commit SHA is required before unblocking Owner iPhone Preview or staging progression.

---

## 2. Baseline & Authorization Boundaries

| Artifact / Branch | State | Verified SHA | Policy |
|---|---|---|---|
| PR `#16` (`codex/s17-wave-d-unified-remediation`) | `OPEN`, `Draft`, unmerged | `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228` | Frozen baseline (unmodified) |
| PRs `#6`–`#15` | `OPEN`, `Draft`, unmerged | Unchanged | Frozen historical PRs (unmodified) |
| `docs/qualification/S17-WAVE-D-INDEPENDENT-ADVERSARIAL-REVIEW.md` | Historical evidence | Preserved unchanged | Never overwritten or edited |
| PR `#17` (`codex/s17-wave-e-adversarial-remediation`) | `OPEN`, `Draft`, unmerged | Stacked directly on `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228` | Wave E remediation candidate |

---

## 3. Branch, Commit History & Diff Scope

Wave E is developed on `codex/s17-wave-e-adversarial-remediation` stacked cleanly on `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228`:

1. `ef5032b` — `fix(s17-wave-e): remediate all 15 independent adversarial findings (ADV-01..ADV-15) with migration #32 and full regression suites`
2. `bda38d5` — `fix(s17-wave-e): clear restoring flag when already signed in and align test fixture dates/slots`
3. `eaab30f` — `test(s17-wave-e): satisfy membership_activation_shape_check and scroll/tab visibility in Wave E tests`
4. `9aec8d8` — `test(s17-wave-e): authenticate StaffPaymentRecorder Chrome test via session cookies and wait for React input flush`
5. `e7577dc` — `test(s17-wave-e): wait for React hydration before editing StaffPaymentRecorder inputs in Chrome test` *(verified code SHA: 42 files changed, +2,274 / -135 lines)*
6. *(Documentation commit adding this report `docs/qualification/S17-WAVE-E-ADVERSARIAL-REMEDIATION.md`, also validated via full 5/5 CI)*

---

## 4. Confirmed Finding Scope (`ADV-01` – `ADV-15`)

| Severity | Count | Findings |
|---|---|---|
| HIGH | 3 | `ADV-01`, `ADV-02`, `ADV-03` |
| MEDIUM | 8 | `ADV-04`, `ADV-05`, `ADV-06`, `ADV-07`, `ADV-08`, `ADV-09`, `ADV-10`, `ADV-11` |
| LOW | 3 | `ADV-12`, `ADV-13`, `ADV-14` |
| INFO | 1 | `ADV-15` |
| **Total** | **15** | **100% in scope — zero findings deferred** |

---

## 5. Root Causes & Implemented Fixes

### `ADV-01` (HIGH) — Purchase Renewal Duplicate Guard Bypass & Concurrency Race
- **Root Cause:** Migration `#28`'s `guard_purchase_active_duplicate()` checked only `m.valid_through >= today_riyadh` (ignoring suspension extensions stored in `m.effective_valid_through`), did not account for unverified `CONFIRMED` bookings on exhausted `SESSION` memberships, acquired no per-client lock (allowing concurrent `INSERT INTO public.purchase` calls to pass the `EXISTS` check simultaneously), and `PurchaseAcceptanceService` did not map PostgreSQL `23505` / Prisma `P2010` trigger rejections to `409` conflict codes (causing HTTP 500 under concurrency).
- **Fix:**
  - `apps/backend/prisma/migrations/20261201140000_s17_e1_adversarial_hardening/migration.sql`: Replaced `guard_purchase_active_duplicate()` to acquire `PERFORM 1 FROM public.app_user WHERE id = NEW.client_id FOR NO KEY UPDATE`, evaluate `COALESCE(m.effective_valid_through, m.valid_through) >= today_riyadh`, retain duplicate blocking when a `SESSION` membership has unverified `CONFIRMED` bookings on non-cancelled sessions, and raise `USING ERRCODE = '23505', CONSTRAINT = 'purchase_active_duplicate'`.
  - `apps/backend/src/purchases/purchase-acceptance.service.ts`: Mapped both Prisma `P2002` and raw/trigger `P2010` (`meta.code === '23505'`) to `409 COMPLIMENTARY_ACCEPTANCE_EXISTS` or `409 POSITIVE_PRICE_ACCEPTANCE_EXISTS` (never 500).

### `ADV-02` (HIGH) — Repeated Suspension / Resumption Cycle HTTP 500
- **Root Cause:** Resuming by `membershipId`, `startsOn`, and open `resumeOn` matched more than the intended suspension when historical same-day records existed. The actual schema uses `resume_on` (`resumeOn` in Prisma), with partial unique index `membership_one_open_suspension`; there are no `resumedAt`/`resumedOn` columns or unique triple constraint.
- **Fix:** `MembershipService.change('resume')` identifies the exact open suspension and updates by its primary key, preserving earlier same-day suspension history.

### `ADV-03` (HIGH) — Pre-Termination Attendance Verification Blocked
- **Root Cause:** `EntitlementService.serviceEligibility()` checked `if (m.terminatedAt && s.startsAt >= m.terminatedAt)` / rejected memberships with `m.terminatedAt` even when `s.endsAt <= m.terminatedAt`, contradicting `lifecycleCovers()` and blocking Admin verification of sessions that were fully served before or exactly at termination.
- **Fix:**
  - `apps/backend/src/entitlements/entitlement.service.ts`: Aligned `serviceEligibility()` with `lifecycleCovers()` to `if (m.terminatedAt && s.endsAt > m.terminatedAt) return 'MEMBERSHIP_TERMINATED';`.
  - `apps/backend/test/entitlement.integration.test.cjs`: Updated negative test fixture to terminate strictly before `endsAt` so post-termination rejection remains enforced.

### `ADV-04` (MEDIUM) — Verification Queue Missing `outcome` & Blocking Zero-Balance Non-Debiting Outcomes
- **Root Cause:** `AttendanceQueueItemDto` and `AttendanceService.queue()` omitted `outcome`, ran `serviceEligibility` even for `RETRACTED` submissions, and flagged `INSUFFICIENT_ENTITLEMENT` when `balance < 1` even for non-debiting `NO_SHOW` / `RETRACTED` outcomes. Dashboard BFF (`integrity-relay.ts`) and UI (`verification-queue.tsx`) lacked `outcome`, and Flutter `CoachRoster` (`coach.dart`) could only submit `ATTENDED` and reaffirm `ATTENDED`.
- **Fix:**
  - `apps/backend/src/attendance/attendance.dto.ts`, `apps/backend/src/attendance/attendance.service.ts`, `packages/api-contract/openapi.json`: Added `outcome` (`AttendanceOutcome`) to `AttendanceQueueItemDto`; skipped `serviceEligibility` for `RETRACTED` and skipped the `balance < 1` debit check when `outcome !== 'ATTENDED'`.
  - `apps/dashboard/lib/integrity-relay.ts` & `apps/dashboard/app/attendance/verification-queue.tsx`: Allowed `outcome` through BFF projection, rendered `r.outcome`, displayed accurate debit copy, and labeled verification action `Verify <outcome>`.
  - `apps/mobile/lib/coach.dart`: Added `Submit NO_SHOW` alongside `Submit ATTENDED`, and added outcome selector (`ATTENDED` / `NO_SHOW` / `RETRACTED`) to reaffirmation dialog while keeping `'Reaffirm ATTENDED'` as the default label.

### `ADV-05` (MEDIUM) — Client Bookings Conflated `NO_SHOW` / `RETRACTED` With `VERIFIED`
- **Root Cause:** `ClientWorkflowService.ownBookings()` only exposed `attendanceStatus: 'VERIFIED' | 'NOT_VERIFIED'`, hiding whether verified attendance was `ATTENDED`, `NO_SHOW`, or `RETRACTED`.
- **Fix:**
  - `apps/backend/src/client-workflows/client-workflow.service.ts`: Added `attendanceOutcome: verification?.revision.outcome ?? null` alongside backwards-compatible `attendanceStatus`.
  - `apps/dashboard/lib/client-workflow-relay.ts`: Allowed `attendanceOutcome` in the BFF projection.
  - `apps/mobile/lib/client.dart`: Updated Client bookings row to display `c.status(r['attendanceOutcome'] ?? r['attendanceStatus'])`.

### `ADV-06` (MEDIUM) — Reschedule Target Session Cancellation Failed to Notify Requesting Client
- **Root Cause:** `SchedulingService.cancel()` marked `scheduledSessionCancelled: true` unconditionally when auto-rejecting pending reschedule requests whose `targetSessionId` matched the cancelled session, causing notification suppression for the requesting Client.
- **Fix:**
  - `apps/backend/src/scheduling/scheduling.service.ts`: Set `scheduledSessionCancelled: true` strictly when `change.source.scheduledSessionId === sessionId`, and set `targetSessionCancelled: true` when cancelling a reschedule target session so `BOOKING_CHANGE_DECIDED` emits exactly one notification to the requesting Client.

### `ADV-07` (MEDIUM) — Failed Restore Left Unverified Database Behind Under `--keep-target`
- **Root Cause:** In `infra/backup/studio_backup.py`, `restore()` skipped `drop_database()` when `keep_target=True` even when `pg_restore`, sanitization, or post-restore verification raised an exception.
- **Fix:**
  - `infra/backup/studio_backup.py`: Tracked `verified_ok = False`, set `verified_ok = True` only after full restore + sanitization + integrity verification succeed, and enforced `if not (keep_target and verified_ok): drop_database(...)` in `finally` (fail-closed cleanup).

### `ADV-08` (MEDIUM) — Restored Staging Database Retained Unconsumed `auth_token` Rows
- **Root Cause:** `sanitize_restored_database()` in `infra/backup/studio_backup.py` revoked active `auth_session` rows and paused notifications, but left unconsumed `PASSWORD_RESET` / `EMAIL_VERIFICATION` / `ONBOARDING` tokens in `public.auth_token` replayable against a restored staging environment.
- **Fix:**
  - `infra/backup/studio_backup.py`: Extended `sanitize_restored_database()` to `UPDATE public.auth_token SET consumed_at = COALESCE(consumed_at, clock_timestamp()) WHERE consumed_at IS NULL` and return `consumedTokens` in the restore manifest.
  - `scripts/qualification/staging-backup-restore.mjs`: Seeded a live pre-backup `PASSWORD_RESET` token, asserted `consumedTokens >= 1` and `0` unconsumed `auth_token` rows post-restore, and verified HTTP `400` replay rejection against the live restored NestJS app.

### `ADV-09` (MEDIUM) — `StaffPaymentRecorder` Froze Stale Idempotent Payload After 4xx Rejection
- **Root Cause:** `StaffPaymentRecorder` (`apps/dashboard/app/commercial/staff-payment-recorder.tsx`) cached `intent.current` across form edits and deterministic 4xx errors, causing subsequent submissions after correcting an invalid amount/field to resend the stale invalid payload and idempotency key indefinitely.
- **Fix:**
  - `apps/dashboard/app/commercial/staff-payment-recorder.tsx`: Cleared `intent.current = null` on every form input edit (`clearIntent()`) AND on deterministic non-429 4xx `CatalogError` rejections, preserving `intent.current` only for retryable network / `5xx` / `429` failures.

### `ADV-10` (MEDIUM) — Mobile Foreground Resume Race & Stale Visible Data
- **Root Cause:** Rapid `AppLifecycleState.resumed` transitions after an offline cold start could launch overlapping `restore()` calls; `_LoginState` ignored widget updates; `StudioApp.restore()` failed to clear `restoring = false` when mounted already signed in; and successful `revalidateSession()` did not notify `ClientHome` / `CoachHome` to refresh visible server data.
- **Fix:**
  - `apps/mobile/lib/api.dart`: Added `sessionVersion` counter incremented on successful `revalidateSession()` (and notified listeners).
  - `apps/mobile/lib/main.dart`: Guarded `restore()` with `_restoreInFlight`, cleared `restoring = false` when already signed in, and implemented `_LoginState.didUpdateWidget()`.
  - `apps/mobile/lib/client.dart` & `apps/mobile/lib/coach.dart`: Subscribed to `api.sessionVersion` changes to increment `revision++` and refresh active data views after foreground resume.

### `ADV-11` (MEDIUM) — Missing Database-Level Monotonicity Guards on Security State Tables
- **Root Cause:** While `studio_api` lacked `DELETE` on `auth_session`, `auth_token`, and `idempotency_key`, a compromised application query with `UPDATE` privileges could clear `revoked_at`, clear `consumed_at`, or overwrite finalized `idempotency_key.result_status` / `result_reference`.
- **Fix:**
  - `apps/backend/prisma/migrations/20261201140000_s17_e1_adversarial_hardening/migration.sql`: Added three `SECURITY DEFINER` (`SET search_path = pg_catalog, public`, `REVOKE ALL FROM PUBLIC`) `BEFORE UPDATE` triggers:
    - `guard_auth_session_monotonic()`: forbids clearing or altering non-null `revoked_at`.
    - `guard_auth_token_monotonic()`: forbids clearing or altering non-null `consumed_at`.
    - `guard_idempotency_key_monotonic()`: forbids clearing or mutating finalized `result_status` or `result_reference`.

### `ADV-12` (LOW) — Dormant Legacy Staff Grants Visible in `/me` & Unrevocable via API
- **Root Cause:** `GET /me` returned all raw `staff_grant` rows including retired/dormant permissions, and `PUT /staff-grants/:id/:permission` rejected revoking (`enabled: false`) dormant grants with `400 INVALID_STAFF_PERMISSION`.
- **Fix:**
  - `apps/backend/src/identity/permissions.ts` & `apps/backend/src/identity/identity.controller.ts`: Exported `allStaffPermissions` and `effectiveStaffPermissionSet`; filtered `GET /me` `permissions` strictly to effective grants; allowed `PUT /staff-grants/:id/:permission` with `{ enabled: false }` to revoke legacy dormant grants while continuing to reject `{ enabled: true }` with `400 INVALID_STAFF_PERMISSION`.

### `ADV-13` (LOW) — Inconsistent BFF `X-Forwarded-For` Forwarding & Loose `X-Studio-Actor` Validation
- **Root Cause:** Legacy BFF relays omitted `forwardedFor: forwardedClientIp(request)` (weakening per-client rate-limit attribution behind proxy hops), and `route.ts`, `commercial-relay.ts`, and `purchase-funding-relay.ts` did not strictly reject empty or non-UUID `x-studio-actor` header values before forwarding.
- **Fix:**
  - Propagated `forwardedFor: forwardedClientIp(request)` across all 12 BFF relay modules (`route.ts` + all 11 `lib/*-relay.ts`).
  - Enforced strict UUID format + exact `actor.id` match on `x-studio-actor` in `route.ts`, `commercial-relay.ts`, and `purchase-funding-relay.ts`, returning `403 ACTOR_CHANGED` for empty, malformed, or spoofed values.

### `ADV-14` (LOW) — Audit, Projection & Client UX Parity Gaps
- **Root Cause:** `NotificationService.dismiss()` lacked a dedicated `NOTIFICATION_DISMISSED` audit action; `integrity-relay.ts` stripped `settlementAdjustments` on `finance-purchase` detail; `notification-relay.ts` did not expose `POST /notifications/:id/dismiss`; `purchase-funding-relay.ts` omitted installment audit actions/targets; Flutter `ClientDetailPage` (`client_views.dart`) did not render `settlementAdjustments`; and mobile password recovery lacked local email format validation.
- **Fix:**
  - Added `NOTIFICATION_DISMISSED` to PostgreSQL `audit_action` enum (Migration `#32`) and Prisma `schema.prisma`, and logged it in `NotificationService.dismiss()`.
  - Updated `integrity-relay.ts` (`settlementAdjustments`), `notification-relay.ts` (`/notifications/:id/dismiss`), and `purchase-funding-relay.ts` (installment audit types/targets).
  - Rendered `settlementAdjustments` in `apps/mobile/lib/client_views.dart` and added local email validation before issuing password recovery HTTP requests in `apps/mobile/lib/main.dart`.

### `ADV-15` (INFO) — Backup Streaming SHA-256 & Restore RAM Envelope Documentation
- **Root Cause:** `studio_backup.py` hashed the entire plaintext dump in memory after buffering, and `infra/backup/README.md` lacked explicit documentation of restore peak memory requirements (`AESGCM.decrypt` requires buffering plaintext/ciphertext ~2x dump size).
- **Fix:**
  - `infra/backup/studio_backup.py`: Streamed SHA-256 incrementally during `backup()`.
  - `infra/backup/README.md`: Documented streaming SHA-256, ~2x compressed dump restore RAM envelope (~250 MiB operational guidance for staging/VPS hosts), fail-closed `--keep-target` drop behavior, and `auth_token` sanitization.

---

## 6. Regression & Adversarial Tests Added

| Suite | File | Findings Covered |
|---|---|---|
| Python Backup/Restore Unit | `infra/backup/test_studio_backup.py` (+4 tests; 11 total) | `ADV-07` (fail-closed drop on `--keep-target` when restore/verify/sanitize fails), `ADV-08` (`auth_token` sanitization & `consumedTokens`), `ADV-15` (streaming SHA-256 integrity) |
| Backend PG17 Integration | `apps/backend/test/s17-wave-e.integration.test.cjs` (+6 multi-assertion tests; 251 total) | `ADV-01` (extended membership DB+API duplicate blocking, 4x concurrent API renewals -> `1x201 + 3x409`, 3x concurrent direct-SQL race -> `1 ok + 2x23505`), `ADV-02` (4 repeated suspend/resume cycles on identical `startsOn` dates), `ADV-03` (pre-termination + exact boundary `endsAt === terminatedAt` pass, post-termination `409`), `ADV-04` & `ADV-05` (queue `outcome`, 0-balance `NO_SHOW`/`RETRACTED` verify, client `ownBookings` distinct `attendanceOutcome`), `ADV-06` & `ADV-14` (reschedule target cancel -> 1 client notification; dismiss -> `NOTIFICATION_DISMISSED`), `ADV-11` & `ADV-12` (`studio_api` monotonic rollback blocked on `auth_session`/`auth_token`/`idempotency_key`; dormant grant hidden in `/me`, rejected on enable, revocable on disable) |
| Dashboard BFF & Headless Chrome | `apps/dashboard/test/s17-wave-e-bff.integration.test.cjs` (+3 tests; 85 total) | `ADV-04`, `ADV-05`, `ADV-14` (BFF queue `outcome`, client `attendanceOutcome`, `settlementAdjustments`, `notifications/:id/dismiss`), `ADV-13` (empty/malformed/spoofed `X-Studio-Actor` -> `403 ACTOR_CHANGED` + `X-Forwarded-For`), `ADV-09` (live headless Chrome `StaffPaymentRecorder` invalid amount `400 INVALID_INPUT` -> inline edit to `75.00` without reload -> `status: UNVERIFIED`) |
| Mobile Unit & Widget | `apps/mobile/test/api_test.dart` (+1) & `apps/mobile/test/widget_test.dart` (+5; 86 total) | `ADV-10` (`sessionVersion` bump, rapid duplicate `resumed` events after offline cold start run single `restore()`), `ADV-14` (local password recovery email validation without HTTP, `settlementAdjustments` rendering), `ADV-05` (`ClientHome` renders distinct `No show` + refreshes on `revalidateSession`), `ADV-04` (`CoachRoster` submits `NO_SHOW`; actual `RETURNED` → `RETRACTED` widget coverage was added in Wave E2 as `RE-E-07`) |
| Live Qualification Scripts | `scripts/qualification/populated-upgrade.mjs`, `scripts/qualification/staging-backup-restore.mjs` | Migration `16 -> 32` populated upgrade + live boot; `ADV-08` live pre-backup reset token consumed (`consumedTokens: 1`) & `400` on replay against restored NestJS app |

---

## 7. Test Execution & Hosted CI Evidence

### Verified Code SHA: `e7577dc041fbcd6ee63b557a0f5cb080f948317f`
- **`push` CI Run:** [`46768260571`](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46768260571) — **5/5 PASS**
- **`pull_request` CI Run:** [`46768273775`](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46768273775) — **5/5 PASS**

| CI Job | Run `46768260571` Job ID | Duration | Verdict | Exact Observed Evidence |
|---|---|---|---|---|
| `verify` | `143074664350` | 4m 13s | **PASS** | Python backup unit: **11/11** (`0.052s`); Backend unit: **34/34**; Backend PG17 integration: **251/251**; Dashboard HTTP + Chrome: **85/85**; OpenAPI snapshot: **0 diff** (`0` fail, `0` skip) |
| `c4-requalification` | `143074664438` | 2m 48s | **PASS** | Gate 1: populated `16 -> 32` migration upgrade + live NestJS boot (`payment_total=250.0000`, `allocation_total=250.0000`, `unfinishedMigrations=0`); Gate 2: operational encrypted backup + tamper guard + sanitized restore (`migrations=32`, `consumedTokens=1`, `revokedSessions=1`, `pausedNotifications=1`, `runtimeAppendOnlyVerified=true`) + live replay `POST` -> `400`; Gate 3: isolated Docker Compose fault injection (concurrent idempotency, PG restart recovery, Backend SIGTERM drain, 429 throttler saturation, zero secret leaks) |
| `staging-assets` | `143074664329` | 1m 09s | **PASS** | Compose config valid, Nginx staging config valid, Backend & Dashboard containers built & non-root security-checked |
| `mobile` | `143074664484` | 5m 57s | **PASS** | `flutter pub get --enforce-lockfile`, `flutter analyze` (**0 issues**), `flutter test` (**86/86 passed**, 0 failed, 0 skipped), `flutter build web --release` (`✓ Built build/web`), `flutter build apk --debug` (`✓ Built app-debug.apk`) |
| `ios-compile` | `143074663845` | 5m 36s | **PASS** | `flutter build ios --simulator --debug --no-codesign` on macOS runner succeeded |

**Automated Test Totals:** **467 passed / 0 failed / 0 skipped** (`11 + 34 + 251 + 85 + 86`).

---

## 8. Security & Database Migration Analysis

### Migration `#32` (`20261201140000_s17_e1_adversarial_hardening`)
- **Additive & Non-Destructive:** Adds one enum value (`ALTER TYPE "audit_action" ADD VALUE IF NOT EXISTS 'NOTIFICATION_DISMISSED'`), replaces `guard_purchase_active_duplicate()`, and installs three monotonic `BEFORE UPDATE` triggers (`guard_auth_session_monotonic`, `guard_auth_token_monotonic`, `guard_idempotency_key_monotonic`).
- **Least Privilege & Search-Path Hygiene:** All trigger functions use `SECURITY DEFINER`, `SET search_path = pg_catalog, public`, and `REVOKE ALL ON FUNCTION ... FROM PUBLIC`.
- **Concurrency Safety:** `guard_purchase_active_duplicate()` uses `FOR NO KEY UPDATE` on `public.app_user` (avoiding foreign-key lock contention while strictly serializing per-client purchase acceptance checks).
- **Upgrade Safety:** Verified live against a populated `main` (`16`-migration) database upgraded forward to all `32` migrations with financial and entitlement totals intact (`Gate 1`).

### Security Boundaries Verified
- `studio_api` cannot clear `auth_session.revoked_at`, `auth_token.consumed_at`, or mutate finalized `idempotency_key` outcomes (`ADV-11`).
- Wave E sanitized legacy `auth_token` credentials; it did not sanitize `onboarding_challenge`. Wave E2 (`RE-E-02`) added challenge revocation and real HTTP replay rejection. The earlier broad onboarding claim was inaccurate.
- Failed restores never leave unverified/unsanitized databases behind even when `--keep-target` is specified (`ADV-07`).
- Wave E validated `X-Studio-Actor` when supplied on legacy relays; it did not require it, and SSR identity requests lost client IP attribution. Wave E3 closes these gaps with mandatory actor binding and all active SSR page forwarding (`E3-01`).

---

## 9. Evidence Classification & Environmental Limitations

To maintain strict evidentiary accuracy (and avoid overstating simulator or automated checks):

| Evidence Category | Verified in Wave E | Explicit Limitations / Not Executed |
|---|---|---|
| **Automated Tests (CI)** | 467 tests (Backend PG17, Dashboard HTTP/Headless Chrome, Flutter unit/widget, Python backup/restore) + OpenAPI 0-diff + `flutter analyze` | Does not substitute for physical device QA or real external network providers |
| **Container & Staging Emulation (CI)** | Live `16 -> 32` populated upgrade, operational encrypted backup & sanitized restore, isolated Docker Compose fault injection & secret-leak audit | Runs on ephemeral GitHub-hosted runners, not on the Hostinger VPS |
| **Simulator / Build Compilation (CI)** | `flutter build ios --simulator --debug --no-codesign`, `flutter build apk --debug`, `flutter build web --release` | No Apple code signing, TestFlight archive, or physical iOS/Android hardware testing |
| **Physical Device & Hardware Envelope** | Documented restore RAM envelope (`~2x` dump size, `~250 MiB` guidance) and streaming backup SHA-256 (`ADV-15`) | **Unverified on target Hostinger VPS hardware** and **unverified on physical iPhone/Android devices** (Keychain/Secure Storage lifecycle, push/background OS suspension, real TLS/SMTP) |

---

## 10. Finding Disposition Matrix (`ADV-01` – `ADV-15`)

| ID | Severity | Area | Status | Primary Implementation Files | Verification Evidence |
|---|---|---|---|---|---|
| `ADV-01` | HIGH | Purchase renewal duplicate guard & concurrency | **FIXED & VERIFIED** | `migration.sql` (#32), `purchase-acceptance.service.ts` | `s17-wave-e.integration.test.cjs` (`ADV-01`: DB trigger + API `409` + 4x API race `1x201+3x409` + 3x SQL race) |
| `ADV-02` | HIGH | Repeated suspend/resume on same `startsOn` | **FIXED & VERIFIED** | `membership.service.ts` | `s17-wave-e.integration.test.cjs` (`ADV-02`: 4 cycles, 0 HTTP 500, 4 history rows preserved) |
| `ADV-03` | HIGH | Pre-termination attendance verification | **FIXED & VERIFIED** | `entitlement.service.ts`, `entitlement.integration.test.cjs` | `s17-wave-e.integration.test.cjs` (`ADV-03`: pre-termination + boundary `endsAt===terminatedAt` -> 204; post -> 409) |
| `ADV-04` | MEDIUM | Queue `outcome` & 0-balance non-debiting verify + Coach UI | **FIXED & VERIFIED** | `attendance.dto.ts`, `attendance.service.ts`, `openapi.json`, `integrity-relay.ts`, `verification-queue.tsx`, `coach.dart` | `s17-wave-e.integration.test.cjs`, `s17-wave-e-bff.integration.test.cjs`, `widget_test.dart` (`ADV-04`), OpenAPI 0-diff |
| `ADV-05` | MEDIUM | Client distinct `attendanceOutcome` | **FIXED & VERIFIED** | `client-workflow.service.ts`, `client-workflow-relay.ts`, `client.dart` | `s17-wave-e.integration.test.cjs`, `s17-wave-e-bff.integration.test.cjs`, `widget_test.dart` (`ADV-05`) |
| `ADV-06` | MEDIUM | Reschedule target session cancel notification | **FIXED & VERIFIED** | `scheduling.service.ts` | `s17-wave-e.integration.test.cjs` (`ADV-06`: exactly 1 client notification on target cancel) |
| `ADV-07` | MEDIUM | Fail-closed restore cleanup under `--keep-target` | **FIXED & VERIFIED** | `infra/backup/studio_backup.py` | `infra/backup/test_studio_backup.py` (11/11 PASS) |
| `ADV-08` | MEDIUM | Restored DB `auth_token` sanitization | **FIXED & VERIFIED** | `infra/backup/studio_backup.py`, `scripts/qualification/staging-backup-restore.mjs` | `test_studio_backup.py` + CI Gate 2 (`consumedTokens: 1`, `0` unconsumed, live replay `400`) |
| `ADV-09` | MEDIUM | `StaffPaymentRecorder` stale intent after 4xx/edit | **FIXED & VERIFIED** | `apps/dashboard/app/commercial/staff-payment-recorder.tsx` | `s17-wave-e-bff.integration.test.cjs` (`ADV-09` live headless Chrome) |
| `ADV-10` | MEDIUM | Mobile resume race & stale visible views | **FIXED & VERIFIED** | `api.dart`, `main.dart`, `client.dart`, `coach.dart` | `api_test.dart`, `widget_test.dart` (`ADV-10`: single `restore()` + `sessionVersion` refresh) |
| `ADV-11` | MEDIUM | DB monotonic triggers on security state tables | **FIXED & VERIFIED** | `migration.sql` (#32) | `s17-wave-e.integration.test.cjs` (`ADV-11`: `studio_api` rollbacks rejected across all 3 tables) |
| `ADV-12` | LOW | Legacy dormant staff grants hidden & revocable | **FIXED & VERIFIED** | `permissions.ts`, `identity.controller.ts` | `s17-wave-e.integration.test.cjs` (`ADV-12`: hidden in `/me`, `400` on enable, `204` on revoke) |
| `ADV-13` | LOW | BFF `X-Forwarded-For` & strict `X-Studio-Actor` | **FIXED & VERIFIED** | `route.ts` + all 11 `apps/dashboard/lib/*-relay.ts` | `s17-wave-e-bff.integration.test.cjs` (`ADV-13`: `403 ACTOR_CHANGED` on empty/malformed/spoofed + XFF) |
| `ADV-14` | LOW | Dismiss audit, `settlementAdjustments`, recovery email validation | **FIXED & VERIFIED** | `migration.sql` (#32), `schema.prisma`, `notification.service.ts`, `integrity-relay.ts`, `notification-relay.ts`, `purchase-funding-relay.ts`, `client_views.dart`, `main.dart` | `s17-wave-e.integration.test.cjs`, `s17-wave-e-bff.integration.test.cjs`, `widget_test.dart` (`ADV-14`) |
| `ADV-15` | INFO | Backup streaming SHA-256 & restore RAM envelope | **FIXED & VERIFIED** | `infra/backup/studio_backup.py`, `infra/backup/README.md` | `infra/backup/test_studio_backup.py` (streaming SHA-256) + documented ~2x / ~250 MiB RAM envelope |

---

## 11. Final Qualification Recommendation

**Wave E Verdict:** **`PASS — READY FOR INDEPENDENT RE-REVIEW`**

1. All 15 confirmed adversarial findings (`ADV-01` through `ADV-15`) from Wave D's independent adversarial review are remediated with regression tests and verified green across all 5 hosted CI jobs (467/467 automated tests, 0 failures, 0 skips).
2. **Next Authorized Gate:** Commission a **fresh independent adversarial review** targeting the final commit SHA on Draft PR `#17` (`codex/s17-wave-e-adversarial-remediation`).
3. **Owner iPhone Preview Status:** Remains **STOPPED / GATED** until the fresh independent adversarial review explicitly returns `PASS` and authorizes progression.
