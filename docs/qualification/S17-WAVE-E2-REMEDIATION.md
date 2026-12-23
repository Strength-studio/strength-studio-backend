# Strength Studio — S17 Wave E2 / Wave F Remediation Report

**Remediation Verdict:** **`PASS — READY FOR INDEPENDENT RE-REVIEW`**  
**Owner iPhone Preview Gate:** **STOP** — Owner iPhone Preview remains **STOP** pending a fresh independent adversarial review.  
**Merge / Deployment Authorization:** **NONE** — No merge or deployment authorization is implied or requested.

---

## A. Executive Summary

| Field | Value |
|---|---|
| **Repository** | `Strength-studio/strength-studio-backend` |
| **Wave E2 Branch** | `codex/s17-wave-e2-remediation` |
| **Verified Code Candidate SHA** | `9318810b7fd543aa94cf960f1cb7d25977580350` |
| **Final Candidate Diff from Verified Code SHA** | Strictly this report (`docs/qualification/S17-WAVE-E2-REMEDIATION.md`) |
| **Authoritative Base Branch / SHA (Frozen)** | `codex/s17-wave-e-adversarial-remediation` @ `cf6103e1b65ebf64be78f89d66ffc1be27068a14` (PR [#17](https://github.com/Strength-studio/strength-studio-backend/pull/17), `OPEN`, `Draft`, unmerged — untouched) |
| **Wave D Baseline (Frozen)** | `codex/s17-wave-d-unified-remediation` @ `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228` (PR [#16](https://github.com/Strength-studio/strength-studio-backend/pull/16), `OPEN`, `Draft`, unmerged — untouched) |
| **Wave E2 Draft PR** | [#18](https://github.com/Strength-studio/strength-studio-backend/pull/18) (`OPEN`, `Draft`, unmerged; base `codex/s17-wave-e-adversarial-remediation`) |
| **Date** | 2026-12-02 (UTC) |

### Scope & Outcome
Following the fresh independent adversarial re-review of S17 Wave E (`docs/qualification/S17-WAVE-E-INDEPENDENT-ADVERSARIAL-REVIEW.md`, verdict `FAIL` with 0 CRITICAL, 0 HIGH, 7 MEDIUM, 10 LOW, 4 INFO), this focused Wave E2 remediation pass:

- **Resolved all 7 blocking MEDIUM findings (`RE-E-01` through `RE-E-07`)** across Backend, Staging Backup/Restore, Dashboard BFF/UI, and Mobile.
- **Resolved 9 of 10 LOW findings (`RE-E-L01` through `RE-E-L09`)** and **1 INFO hardening note (`RE-E-I01`)**, while explicitly documenting the remaining non-blocking LOW/INFO items (`RE-E-L10`, pre-existing Admin `CommercialWorkspace` idempotency edge cases noted under `RE-E-L03`, and `RE-E-I02`–`RE-E-I04`) as transparently deferred.
- **Added 11 new dedicated regression tests** (bringing the full automated test suite from `467` to **`478` passing tests, `0` failures, `0` skipped**) plus hardened existing integration, Chrome, backup/restore, and mobile widget tests — with **0 new database migrations** (all 32 migrations intact) and **0 OpenAPI snapshot drift**.
- **Passed 5/5 hosted CI jobs** (`verify`, `mobile`, `c4-requalification`, `staging-assets`, `ios-compile`) on verified code SHA `9318810b7fd543aa94cf960f1cb7d25977580350` (Run [`46960749788`](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46960749788)).

> **Mandatory Gate Statements:**
> - **Owner iPhone Preview remains STOP pending a fresh independent adversarial review.**
> - **No merge or deployment authorization is implied or requested.**

---

## B. Finding-by-Finding Disposition

### 1. Confirmed MEDIUM Findings (All 7 Blocking Findings — `RESOLVED`)

#### `RE-E-01` — Operations Center Audit Visibility & Exports for `NOTIFICATION_DISMISSED`
- **Status:** **RESOLVED**
- **Original Evidence:** `apps/backend/src/operations-center/queries.ts:20-53` (line 51) omitted `"NOTIFICATION_DISMISSED"` from `operationalAuditActions` after Wave E migrated `Notifications.dismiss()` away from `NOTIFICATION_REPLAYED`, causing dismissed notifications to disappear from `GET /api/v1/operations/audit` and `POST /api/v1/operations/exports` (`type: 'AUDIT'`).
- **Root Cause:** Missing enum member in `operationalAuditActions` allowlist used by `operations.service.ts:129`.
- **Files Changed:**
  - `apps/backend/src/operations-center/queries.ts` (line 52)
  - `apps/backend/test/s17-wave-e.integration.test.cjs`
- **Fix Implemented:** Added `"NOTIFICATION_DISMISSED"` to `operationalAuditActions` in `apps/backend/src/operations-center/queries.ts:52`.
- **Regression Test(s):** `apps/backend/test/s17-wave-e.integration.test.cjs` — `ADV-06 & ADV-14: Cancelling reschedule target session emits exactly 1 client notification; dismiss emits NOTIFICATION_DISMISSED audit` extended to query `GET /api/v1/operations/audit` and create/download `POST /api/v1/operations/exports` (`type: 'AUDIT'`), asserting `NOTIFICATION_DISMISSED` appears exactly once for the dismissed outbox record in both surfaces.
- **Exact Test Result:** Passed in Backend PG17 Integration (`252/252`, 0 failed, 0 skipped; Run `46960749788`).
- **Remaining Risk / Limitations:** None identified within Backend Operations Center audit queries/exports.

#### `RE-E-02` — Sanitized Staging Restore Must Revoke `public.onboarding_challenge` Tokens
- **Status:** **RESOLVED**
- **Original Evidence:** `infra/backup/studio_backup.py:176-196` consumed `public.auth_token` during `sanitize_restored_database()` but omitted `public.onboarding_challenge`, leaving pre-backup `SETUP` (24h), `EMAIL` (24h), and `PASSWORD` (15m) tokens replayable against restored staging databases.
- **Root Cause:** Live onboarding credentials are stored in `public.onboarding_challenge`, which was omitted from the sanitization CTE.
- **Files Changed:**
  - `infra/backup/studio_backup.py` (lines 176–205)
  - `infra/backup/README.md`
  - `infra/backup/test_studio_backup.py`
  - `scripts/qualification/staging-backup-restore.mjs`
- **Fix Implemented:** Added CTE `c AS (UPDATE public.onboarding_challenge SET revoked_at = clock_timestamp() WHERE consumed_at IS NULL AND revoked_at IS NULL RETURNING 1)` to `sanitize_restored_database()`, preserving `onboarding_challenge_shape_check` and returning `'revokedOnboardingChallenges'` in the sanitization report.
- **Regression Test(s):**
  - `infra/backup/test_studio_backup.py` — `test_adv08_and_ree02_sanitize_sql_consumes_tokens_and_revokes_onboarding_challenges`
  - `scripts/qualification/staging-backup-restore.mjs` (CI Gate 2) — seeds valid `SETUP`, valid `EMAIL`, valid `PASSWORD`, expired `SETUP` (on a distinct invited user matching unique partial index `(user_id, purpose)`), and an already-consumed `EMAIL` challenge; asserts `revokedOnboardingChallenges: 4`, `0` open challenges remaining, `1` preserved consumed challenge, idempotent second sanitization returning all zeros, and live NestJS HTTP `400 CHALLENGE_INVALID_OR_EXPIRED` rejection across all 5 endpoints (`/auth/reset-password`, `/auth/accept-invitation` x2, `/auth/verify-email`, `/auth/setup-password`).
- **Exact Test Result:** Python Backup Unit (`12/12` in `0.077s`) and CI Gate 2 (`c4-requalification`, `revokedOnboardingChallenges: 4`, `5/5` live HTTP `400` rejections) PASSED (Run `46960749788`).
- **Remaining Risk / Limitations:** Verified against ephemeral PG17 in CI; live Hostinger VPS restore not executed.

#### `RE-E-03` — Public Dashboard `/api/onboarding/[action]` Client IP Attribution & Throttle Isolation
- **Status:** **RESOLVED**
- **Original Evidence:** `apps/dashboard/app/api/onboarding/[action]/route.ts:4, 21, 60` did not import or pass `forwardedFor: forwardedClientIp(request)`, collapsing all 7 public `IP_ONLY_PATHS` (`register`, `request-password-reset`, `reset-password`, `accept-invitation`, `verify-email`, `setup-password`, `resend-verification`) onto the single Dashboard container IP throttle bucket (`10 req / 60s`).
- **Root Cause:** Route missed during Wave E BFF proxy-attribution rollout.
- **Files Changed:**
  - `apps/dashboard/app/api/onboarding/[action]/route.ts` (lines 4, 21, 62)
  - `apps/dashboard/test/s17-wave-e-bff.integration.test.cjs`
- **Fix Implemented:** Imported `forwardedClientIp` from `../../../../lib/session` and passed `forwardedFor: forwardedClientIp(request)` on both `GET auth/registration-policy` (line 21) and all 7 `POST auth/<path>` actions (line 62).
- **Regression Test(s):** `apps/dashboard/test/s17-wave-e-bff.integration.test.cjs` — `RE-E-03: All 7 public /api/onboarding/[action] routes forward verified client IP and isolate throttle buckets from spoofed headers`: exhausts attacker IP `198.51.100.201` (`429`), verifies spoofed leftmost XFF (`192.0.2.99, 198.51.100.201`) stays throttled (`429`), and proves all 7 public actions plus `policy` succeed (non-`429`) from distinct legitimate client IPs against the live Backend throttler.
- **Exact Test Result:** Passed in Dashboard HTTP & Headless Chrome suite (`87/87`, 0 failed, 0 skipped; Run `46960749788`).
- **Remaining Risk / Limitations:** Assumes Nginx staging reverse proxy sets `X-Forwarded-For` with trusted hop count `TRUSTED_PROXY_HOPS=1` (as configured in `infra/nginx/staging.conf`).

#### `RE-E-04` — Dashboard `/attendance` Workspace Outcome Accuracy & Coach Submit/Reaffirm Controls
- **Status:** **RESOLVED**
- **Original Evidence:** `apps/dashboard/app/attendance/workspace.tsx:255` hardcoded literal `· Attended` for all revision history items, and lines `149, 281-286` hardcoded `outcome: 'ATTENDED'` for Coach submit and reaffirmation; `apps/dashboard/lib/attendance.ts:10, 36` narrowed `outcome` to `'ATTENDED'`.
- **Root Cause:** Dashboard `/attendance` workspace and DTO types were missed when `NO_SHOW` and `RETRACTED` outcomes were added in Wave E.
- **Files Changed:**
  - `apps/dashboard/lib/attendance.ts`
  - `apps/dashboard/app/attendance/workspace.tsx` (lines 11, 195, 229, 289, 315, 319, 331–332)
  - `apps/dashboard/test/s17-wave-e-bff.integration.test.cjs`
- **Fix Implemented:** Widened `AttendanceOutcome` to `'ATTENDED' | 'NO_SHOW' | 'RETRACTED'`; replaced hardcoded `· Attended` in revision history and participant rows with `outcomeLabel(revision.outcome)` / `outcomeLabel(row.outcome)`; added Coach submit outcome `<select>` (`ATTENDED` / `NO_SHOW`) and Coach reaffirmation `<select name="reaffirmOutcome">` (`ATTENDED` / `NO_SHOW` / `RETRACTED`) with synchronized confirmation copy and button text.
- **Regression Test(s):** `apps/dashboard/test/s17-wave-e-bff.integration.test.cjs` — `RE-E-04 & RE-E-L05: Dashboard /attendance renders real NO_SHOW/RETRACTED outcomes & supports Coach selection; /booking-workflows displays attendanceOutcome` (live headless Chrome workflow: Coach submits `NO_SHOW` -> Admin returns -> Coach sees `Original submission · No show` -> Coach reaffirms `RETRACTED` -> sees `Coach reaffirmation · Retracted` -> DB revision 2 confirmed `RETRACTED` -> Admin verifies -> Client opens `/booking-workflows` and sees `Attendance verified · Retracted`).
- **Exact Test Result:** Passed in Dashboard HTTP & Headless Chrome suite (`87/87`; Run `46960749788`).
- **Remaining Risk / Limitations:** None identified in Dashboard `/attendance` or `/booking-workflows`.

#### `RE-E-05` — Mobile `ApiFailure` Equality, Login Error Stability & Offline `restore()`/`login()` Race Fencing
- **Status:** **RESOLVED**
- **Original Evidence:**
  - *(Case A)* `ApiFailure` (`apps/mobile/lib/api.dart:28-33`) lacked `operator ==` and `hashCode`, so `_LoginState.didUpdateWidget()` (`apps/mobile/lib/main.dart:250-252`) overwrote active validation/recovery errors back to `SESSION_EXPIRED` whenever `StudioApp` rebuilt (e.g., EN/AR toggle or obscure/resume).
  - *(Case B)* After offline cold start (`_refresh == null` with stored token `T_old`), `login()` did not clear `credentials` and `restore()` did not increment `_epoch` or check an in-flight login, allowing `AppLifecycleState.resumed` to unmount `Login` (wiping form input) and race/abort an in-flight `login()`.
- **Root Cause:** Missing value equality on `ApiFailure`, missing `_loginInFlight` / `_restoreFlight` fencing and `_epoch++` isolation inside `StudioApi.restore()`, and unconditional `restore()` unmount in `_StudioAppState.didChangeAppLifecycleState`.
- **Files Changed:**
  - `apps/mobile/lib/api.dart` (lines 32–36, 220–272, 285–330)
  - `apps/mobile/lib/main.dart`
  - `apps/mobile/test/api_test.dart`
  - `apps/mobile/test/widget_test.dart`
- **Fix Implemented:**
  - Implemented `ApiFailure.operator ==` and `hashCode` based on `code`.
  - Added `_loginInFlight` / `loginInFlight`, `_restoreFlight` coalescing, `++_epoch` isolation inside `_performRestore()`, and unconditional `credentials.delete()` at `login()` start so leftover offline tokens can never race manual sign-in.
  - Added `_loginInteracted` tracking and `loginInFlight` checks in `_StudioAppState.didChangeAppLifecycleState()` so foreground resume never unmounts `Login` or wipes typed credentials after user interaction or during active sign-in, and guarded `_LoginState.didUpdateWidget()` to preserve active errors when `initialError` is semantically unchanged.
- **Regression Test(s):**
  - `apps/mobile/test/api_test.dart` — `RE-E-05: ApiFailure implements value equality and hashCode`
  - `apps/mobile/test/api_test.dart` — `RE-E-05: concurrent restore() never aborts in-flight login() and direct restore() calls coalesce`
  - `apps/mobile/test/widget_test.dart` — `RE-E-05: Login error survives language toggle and obscure/resume rebuilds after session expiry, and offline login is not wiped on resume`
- **Exact Test Result:** Passed in Mobile Flutter suite (`92/92`, `flutter analyze` 0 issues; Run `46960749788`).
- **Remaining Risk / Limitations:** Verified via Flutter widget/unit tests with synthetic lifecycle transitions; physical iOS Keychain / password-manager autofill behavior remains untested on real hardware.

#### `RE-E-06` — Mobile Foreground Resume Staleness on `CoachHome` Tab 1 & Pushed Routes
- **Status:** **RESOLVED**
- **Original Evidence:** `apps/mobile/lib/coach.dart:297-300` (`CoachHome` Tab 1 `Clients`) lacked a revision-keyed `ValueKey`, and pushed routes `CoachRoster` (`coach.dart:424-443`), `ClientDetailPage` (`client_views.dart:108-155`), and `ClientProfile` (`client_views.dart:855-898`) did not subscribe to `api.sessionVersion`, leaving visible screens stale after foreground resume.
- **Root Cause:** `sessionVersion` refresh hooks were attached only to root home widgets and omitted Tab 1's key.
- **Files Changed:**
  - `apps/mobile/lib/coach.dart` (line 303 + `CoachRoster` listener)
  - `apps/mobile/lib/client_views.dart` (`ClientDetailPage` converted to `StatefulWidget` with `sessionVersion` listener & keyed `Records`; `ClientProfile` subscribed to `sessionVersion` with keyed `ClientSnapshot`)
  - `apps/mobile/test/widget_test.dart`
- **Fix Implemented:** Added `key: ValueKey('assignments-$revision')` to `CoachHome` Tab 1 and added `api.sessionVersion` listeners (with `signedIn` guards, `didUpdateWidget` listener migration, and `dispose` cleanup) to `CoachRoster`, `ClientDetailPage`, and `ClientProfile`.
- **Regression Test(s):** `apps/mobile/test/widget_test.dart` — `RE-E-06: CoachHome Tab 1, CoachRoster, ClientDetailPage & ClientProfile refresh on revalidateSession and clear on expiry`.
- **Exact Test Result:** Passed in Mobile Flutter suite (`92/92`; Run `46960749788`).
- **Remaining Risk / Limitations:** Verified in Flutter widget harness; physical iOS background suspension timing not tested.

#### `RE-E-07` — Genuine Mobile Widget Test Coverage for `RETURNED` -> `RETRACTED` Reaffirmation
- **Status:** **RESOLVED**
- **Original Evidence:** `apps/mobile/test/widget_test.dart:224-300` was titled `'ADV-04: CoachRoster supports submitting NO_SHOW and reaffirming RETRACTED'` while executing 0% of the `RETURNED` booking / `RETRACTED` reaffirmation flow.
- **Root Cause:** Test title overstated test body coverage; reaffirmation dropdown and `POST .../reaffirm` payload had zero automated verification.
- **Files Changed:**
  - `apps/mobile/test/widget_test.dart` (lines 224, 366–535)
- **Fix Implemented:** Renamed the existing `ADV-04` test accurately to `'ADV-04: CoachRoster supports submitting NO_SHOW'` and added a dedicated end-to-end widget test exercising a `RETURNED` booking in both English and Arabic, opening history, selecting `RETRACTED` from the outcome dropdown, checking the return-reason acknowledgment box, confirming the localized dialog, and asserting the exact `POST .../reaffirm` JSON payload (`outcome == 'RETRACTED'`, `reviewedReturnId`, `acknowledgedReturn: true`).
- **Regression Test(s):** `apps/mobile/test/widget_test.dart` — `RE-E-07 & RE-E-L06: CoachRoster reaffirms RETURNED booking as RETRACTED in EN and AR with accurate confirmation title`.
- **Exact Test Result:** Passed in Mobile Flutter suite (`92/92`; Run `46960749788`).
- **Remaining Risk / Limitations:** None identified for Mobile `CoachRoster` reaffirmation paths.

---

### 2. Confirmed LOW Findings (`RE-E-L01`–`RE-E-L10`) & INFO Notes (`RE-E-I01`–`RE-E-I04`)

| ID | Status | Files Changed | Fix & Regression Verification | Remaining Risk / Notes |
|---|---|---|---|---|
| `RE-E-L01` | **RESOLVED** | `apps/backend/src/memberships/state.ts`, `apps/backend/test/membership-lifecycle.unit.test.cjs` | Added `if (end && end <= from) return false;` in `suspensionOverlaps()`. Unit test `RE-E-L01: suspensionOverlaps ignores zero-duration and inverted intervals across Riyadh midnight boundaries` passes (`35/35` Backend Unit). | None. |
| `RE-E-L02` | **RESOLVED** | `apps/backend/src/memberships/renewal-guard.ts` *(new)*, `membership.service.ts`, `entitlement.service.ts`, `apps/backend/test/s17-wave-e.integration.test.cjs` | Added `lockClientForMembership()` (`app_user FOR NO KEY UPDATE` -> `membership FOR NO KEY UPDATE`, preserving `PurchaseAcceptanceService` lock order) and `hasCompetingRenewal()` (matching Migration `#32` active-duplicate predicate). Blocks post-renewal `EXPIRED` extension and post-renewal/terminal positive `adjust`/`reverse` with `409 MEMBERSHIP_TRANSITION_INVALID`, while preserving legitimate solo `EXPIRED` extend (`200`) and `SUSPENDED` adjust without renewal (`201`). Verified by `RE-E-L02: Post-renewal extend/adjust/reverse cannot re-animate superseded or terminal memberships while preserving legitimate transitions` (`252/252` Backend Integration). | Minor TS/SQL zero-balance `SUSPENDED`/`SCHEDULED` `SESSION` edge noted in review kept aligned with Migration `#32` SQL predicate to avoid migration churn. |
| `RE-E-L03` | **RESOLVED (StaffPaymentRecorder) / DEFERRED NOTE (CommercialWorkspace)** | `apps/dashboard/app/commercial/staff-payment-recorder.tsx`, `apps/dashboard/test/s17-wave-e-bff.integration.test.cjs` | Wrapped `StaffPaymentRecorder` controls in `<fieldset disabled={busy}>` + individual `disabled={busy}` attributes, guarded `clearIntent()` with `if (busy) return;`, and fixed error copy so transient 5xx/429 errors display `'Retry safely with the same form values.'`. Verified in live headless Chrome (`ADV-09` test asserts inputs disabled during in-flight request, simulated 503 shows safe-retry copy, and retry replays identical `Idempotency-Key` & `intakeId`; `87/87`). | Pre-existing Admin `CommercialWorkspace` (`apps/dashboard/app/commercial/workspace.tsx:115, 141, 161`) idempotency lockup edge cases are transparently left deferred as non-blocking follow-up outside this focused pass. |
| `RE-E-L04` | **RESOLVED** | `infra/backup/studio_backup.py`, `infra/backup/README.md`, `infra/backup/test_studio_backup.py` | Replaced full-archive `bytes` slice copy in `restore()` with chunked 64 KiB streaming `CipherContext.update_into()` into a single pre-allocated `bytearray(ct_len + 16)`, verifying SHA-256 + GCM tag completely in memory before touching disk and calling `del out_mv, plaintext_buf` before `CREATE DATABASE`/`pg_restore`. Empirically benchmarked via `tracemalloc` on 10.0 MiB archive: reduced from `50.0 MiB` (`5.0×`) + `10.0 MiB` retained to **`10.13 MiB` (`1.01×`)** peak Python heap + **`0.064 MiB`** retained. Enforced automatically by `test_ree_l04_restore_uses_streaming_update_into_with_bounded_peak_memory` (`<1.5×` peak, `<512 KiB` retained; `12/12` Python Backup Unit). Updated `README.md` with honest VPS caveat. | `pg_restore` and OS page cache memory on actual 1–2 GiB Hostinger VPS hardware remain unmeasured until staging hardware testing. |
| `RE-E-L05` | **RESOLVED** | `apps/dashboard/app/booking-workflows/workspace.tsx`, `apps/dashboard/test/s17-wave-e-bff.integration.test.cjs` | Updated `/booking-workflows` to render distinct `Attendance verified · Attended`, `Attendance verified · No show`, and `Attendance verified · Retracted` from `r.attendanceOutcome`. Verified in live headless Chrome (`RE-E-04 & RE-E-L05` test; `87/87`). | None. |
| `RE-E-L06` | **RESOLVED** | `apps/mobile/lib/coach.dart`, `apps/mobile/test/widget_test.dart` | Updated reaffirmation confirmation dialog titles in EN & AR to match the selected outcome (`'تأكيد التراجع؟'`, `'تأكيد عدم الحضور؟'`, `'تأكيد الحضور مجدداً؟'`). Verified by `RE-E-07 & RE-E-L06` (`92/92`). | None. |
| `RE-E-L07` | **RESOLVED** | `apps/mobile/lib/api.dart`, `apps/mobile/test/api_test.dart` | Mapped `requestRecovery()` HTTP `400` -> `INVALID_EMAIL`, `401` -> `SESSION_EXPIRED`, `403` -> `FORBIDDEN`, `429` -> `RATE_LIMITED`, `404`/`5xx`/network -> `SERVER_UNAVAILABLE`. Verified by 8-case `RE-E-L07` unit test (`92/92`). | None. |
| `RE-E-L08` | **RESOLVED** | `apps/mobile/lib/main.dart`, `apps/mobile/lib/client.dart`, `apps/mobile/lib/coach.dart` | Initialized `restoring` cleanly without synchronous `setState` in `initState()`, added `_StudioAppState.didUpdateWidget()` for `api` listener swap, added `mounted` guard in `didChangeAppLifecycleState()`, and added `if (!widget.api.signedIn)` guard in `_ClientHomeState`/`_CoachHomeState._onApiChanged()`. Verified across `RE-E-05` & `RE-E-06` widget tests (`92/92`). | None. |
| `RE-E-L09` | **RESOLVED** | `apps/backend/test/s17-wave-e.integration.test.cjs`, `apps/dashboard/test/s17-wave-e-bff.integration.test.cjs`, `apps/mobile/test/api_test.dart`, `apps/mobile/test/widget_test.dart` | Replaced tautological `result_status = 500` check with non-tautological `SET result_status = NULL`, alternate valid `2xx` status, `result_reference = 'tampered-...'`, and non-null `auth_session`/`auth_token` timestamp rollback assertions verifying persisted DB state; tightened `ADV-01` SQL race to inspect PostgreSQL `23505` on every rejected promise; added `RE-E-03` multi-IP backend throttle isolation, `RE-E-04`/`RE-E-L05` Chrome, and `RE-E-05`/`RE-E-06`/`RE-E-07`/`RE-E-L06`/`RE-E-L07` mobile tests. | Note: pre-existing `ADV-14` BFF `settlementAdjustments` assertion in `s17-wave-e-bff.integration.test.cjs` still exercises an empty `[]` array on the BFF relay (non-empty `settlementAdjustments` projection is verified directly in Backend PG17 integration & Mobile widget tests). |
| `RE-E-L10` | **DEFERRED (Non-Blocking LOW)** | None | Intentionally deferred from Wave E2: SSR `api('me')` `forwardedFor` across 16 legacy pages and opt-in `x-studio-actor` enforcement across 3 legacy relays / 6 legacy UIs & `POST auth/socket-ticket`. | Low operational risk behind authenticated cookie sessions; scheduled for post-S17 dashboard cleanup. |
| `RE-E-I01` | **RESOLVED** | `infra/backup/studio_backup.py` | Wrapped `CREATE DATABASE` inside the `try: ... finally:` cleanup block to close the 2-line `KeyboardInterrupt` window. Verified in `12/12` Python Backup Unit. | None. |
| `RE-E-I02`–`RE-E-I04` | **NOTED / DEFERRED (INFO)** | None | Swagger `@ApiOperation` wording in `attendance.controller.ts`, `populated-upgrade.mjs` header comment / `expectedMigration` pointer, and optional `onboarding_challenge` monotonic trigger noted for follow-up (`onboarding_challenge` is already protected by `onboarding_challenge_shape_check` and `sanitize_restored_database()`). | Informational only; no functional defect. |

---

## C. Test Evidence

### 1. Local Execution (Ubuntu 24.04 Linux x86_64, Python 3.12.3)
- **Command:** `python3 -m unittest discover -v -s infra/backup` (on `/tmp/strength-studio-s17-wave-e2`)
- **Result:** **12 / 12 passed (`0.117s`)**, `0` failed, `0` skipped.
- **Empirical Restore Memory Benchmark (`tracemalloc`, 10.0 MiB synthetic encrypted archive):**
  - Wave E baseline (`cf6103e`): `50.0 MiB` (`5.0×`) peak, `10.0 MiB` retained after `del plaintext`.
  - Wave E2 (`9318810`): **`10.13 MiB` (`1.01×`)** peak, **`0.064 MiB`** retained after `del out_mv, plaintext_buf`.

### 2. Hosted CI Automated Test Suites (Verified Code SHA `9318810b7fd543aa94cf960f1cb7d25977580350`)
Source: GitHub Actions `pull_request` Run [`46960749788`](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46960749788) (`5/5` jobs `success`).

| Suite | CI Job / Command | Passed | Failed | Skipped | Delta vs. Wave E (`467`) |
|---|---|---:|---:|---:|---:|
| Python Backup/Restore Unit | `verify` (`143747756430`) — `python -m unittest discover -s infra/backup` | **12** (`0.077s`) | 0 | 0 | +1 (`test_ree_l04_...`) |
| Backend Unit | `verify` (`143747756430`) — `pnpm verify` | **35** | 0 | 0 | +1 (`RE-E-L01`) |
| Backend PG17 Integration | `verify` (`143747756430`) — `pnpm verify` | **252** | 0 | 0 | +1 (`RE-E-L02` + deepened `RE-E-01`/`RE-E-L09`) |
| Dashboard HTTP & Headless Chrome | `verify` (`143747756430`) — `Dashboard HTTP and Chrome regression` | **87** | 0 | 0 | +2 (`RE-E-03`, `RE-E-04 & RE-E-L05` + deepened `RE-E-L03`) |
| Mobile Flutter (`flutter test`) | `mobile` (`143747757110`) — `flutter test` | **92** | 0 | 0 | +6 (`RE-E-05` x3, `RE-E-06`, `RE-E-07 & RE-E-L06`, `RE-E-L07`) |
| **Total Automated Tests** | — | **478** | **0** | **0** | **+11 tests (0 skipped, 0 `.only`)** |

### 3. Build, Static Analysis, Contract & Qualification Gates (Run [`46960749788`](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46960749788))

| Job | Job ID | Conclusion | Verified Checks & Observed Evidence |
|---|---|---|---|
| `verify` | `143747756430` | **`success`** | `12` backup unit + `35` backend unit + `252` PG17 integration + `87` Dashboard HTTP/Chrome tests passed (`0` fail, `0` skip); OpenAPI snapshot check (`git diff --exit-code`): **0 diff**. |
| `mobile` | `143747757110` | **`success`** | `flutter analyze`: **`No issues found! (ran in 7.0s)`**; `flutter test`: **`92 tests passed`**; `flutter build web --release`: **`Built build/web`**; `flutter build apk --debug`: **`Built build/app/outputs/flutter-apk/app-debug.apk`**. |
| `ios-compile` | `143747756963` | **`success`** | `flutter build ios --simulator --debug --no-codesign` succeeded on macOS runner. |
| `staging-assets` | `143747757106` | **`success`** | Staging Docker Compose validation, Nginx staging reverse-proxy syntax validation, and staging Backend + Dashboard Docker image builds & security checks passed. |
| `c4-requalification` | `143747757139` | **`success`** | **Gate 1:** Populated `main` `16 -> 32` migration upgrade + financial/entitlement preservation + live NestJS boot (`PASS`). **Gate 2:** Staging encrypted backup + tamper guard + sanitized restore (`migrations: 32`, `revokedSessions: 1`, `consumedTokens: 1`, `pausedNotifications: 1`, **`revokedOnboardingChallenges: 4`**) + idempotent 2nd pass + live NestJS boot + **`5/5` live HTTP `400`** replay rejections (`PASS`). **Gate 3:** Isolated Docker Compose fault injection (concurrent idempotent command, PostgreSQL restart, graceful `SIGTERM` drain, rate-limit `429` burst) + **zero secret leaks** in container logs (`PASS`). |

*(Note: On the parallel `push` event Run `46960733531` for `9318810b7fd543aa94cf960f1cb7d25977580350`, 4/5 jobs passed and `mobile` failed strictly on a transient external Maven Central `429 Too Many Requests` error fetching `kotlin-gradle-plugins-bom-2.2.20.pom` during `assembleDebug`; final CI runs on the documentation-inclusive HEAD commit will verify full reproducibility.)*

---

## D. Security and Regression Review

1. **Operations Center Audit & Compliance Exports (`RE-E-01`):** `NOTIFICATION_DISMISSED` is now present in `operationalAuditActions`, restoring complete visibility in both `GET /api/v1/operations/audit` and exported `AUDIT` files without exposing non-operational audit actions.
2. **Backup/Restore Credential Sanitization & Memory (`RE-E-02`, `RE-E-L04`, `RE-E-I01`):** Restored staging databases now atomically revoke all open `public.onboarding_challenge` rows (`SETUP`, `EMAIL`, `PASSWORD`) while preserving already-consumed rows and satisfying `onboarding_challenge_shape_check`. Decryption authenticates SHA-256 + AES-256-GCM completely in memory using streaming `CipherContext.update_into()` (~1.01× Python heap peak), releases buffers before `CREATE DATABASE`/`pg_restore`, and wraps `CREATE DATABASE` inside `try: ... finally:` fail-closed cleanup.
3. **Public BFF Proxy Trust & Rate-Limit Attribution (`RE-E-03`):** All 7 public `IP_ONLY_PATHS` and `registration-policy` on `/api/onboarding/[action]` now forward `forwardedClientIp(request)`, isolating attacker throttle saturation per external IP and resisting leftmost spoofed `X-Forwarded-For` values.
4. **Attendance Outcome Integrity (`RE-E-04`, `RE-E-07`, `RE-E-L05`, `RE-E-L06`):** `ATTENDED`, `NO_SHOW`, and `RETRACTED` outcomes are rendered and selectable consistently across Backend, Dashboard Verification Queue, Dashboard `/attendance` revision history and Coach controls, Dashboard Client `/booking-workflows`, and Mobile `CoachRoster` (including accurate EN/AR confirmation dialog titles).
5. **Mobile Auth, Lifecycle Fencing & Freshness (`RE-E-05`, `RE-E-06`, `RE-E-L07`, `RE-E-L08`):** `ApiFailure` value equality stops parent rebuilds from clobbering active login/recovery errors; `login()` clears leftover offline tokens unconditionally and `_loginInFlight` / `++_epoch` / `_restoreFlight` coalescing prevents offline `restore()` from hijacking manual login or wiping user input on resume; `CoachHome` Tab 1 and pushed routes (`CoachRoster`, `ClientDetailPage`, `ClientProfile`) refresh cleanly on foreground `revalidateSession()` and guard against dead `setState` on logout/expiry; `requestRecovery()` maps HTTP `400` accurately to `INVALID_EMAIL`.
6. **Membership Suspension & Renewal Concurrency (`RE-E-L01`, `RE-E-L02`):** Zero-duration and inverted suspension intervals no longer trigger false Riyadh-midnight overlap rejections; post-renewal `extend` and positive `adjust`/`reverse` acquire `app_user FOR NO KEY UPDATE` before `membership FOR NO KEY UPDATE` (identical lock ordering to `PurchaseAcceptanceService`, deadlock-free) and block re-animating superseded or terminal memberships while preserving legitimate solo `EXPIRED` extensions and `SUSPENDED` adjustments.
7. **Payment Recording Idempotency UX (`RE-E-L03`):** `StaffPaymentRecorder` locks form inputs during in-flight submissions, prevents clearing the idempotency intent while busy, and surfaces accurate retry guidance on transient 5xx/429 failures.
8. **Database Schema & Migrations:** Zero new migrations added; all 32 existing migrations (including Migration `#32` triggers and role grants) remain untouched and passed Gate 1 (`16 -> 32` populated upgrade) and Gate 2 (`32` migrations verified).
9. **OpenAPI Contract & Authorization:** `openapi.json` snapshot check passed with `0` diff; role boundaries and dormant-grant isolation remain intact across all 478 tests.
10. **Test Suite Integrity:** Zero `.skip`, `.todo`, or `.only` markers introduced; tautological trigger assertion (`result_status = 500`) replaced with genuine `NULL`/alternate-2xx/`result_reference` DB-state assertions; misleading `ADV-04` mobile test title corrected and backed by a full EN+AR `RETURNED` -> `RETRACTED` widget test.

---

## E. Operational Limitations & Evidentiary Boundaries

| Verification Area | Executed in Wave E2? | Disclosure / Boundary |
|---|---|---|
| Local Python backup `unittest` + `tracemalloc` benchmark | **Yes** | Synthetic 10.0 MiB archive on Ubuntu 24.04 x86_64 host. |
| Hosted CI automated tests (`478/478`), OpenAPI diff, PG17 Gates 1–3, headless Chrome | **Yes** | Ephemeral GitHub-hosted runners with synthetic fixtures. |
| Web release, Android debug APK & iOS simulator debug builds (CI) | **Yes** | `--simulator --debug --no-codesign`; no Apple code signing, provisioning profiles, or TestFlight upload. |
| **Physical iPhone / Android device testing** | **NO** | Real iOS Keychain/Secure Storage, native iOS background suspension, password-manager autofill, and physical Arabic RTL layout remain **unverified**. |
| **Hostinger VPS / Live staging infrastructure** | **NO** | Real VPS RAM behavior under `pg_restore` + OS page cache, live Nginx/TLS/DNS/SMTP, and firewall configuration remain **unverified**. |
| **Production deployment / PR merging / Owner iPhone Preview** | **NO** | Strictly prohibited and not executed. |

---

**Final Gate Status:**
- **Remediation Verdict:** **`PASS — READY FOR INDEPENDENT RE-REVIEW`**
- **Owner iPhone Preview remains STOP pending a fresh independent adversarial review.**
- **No merge or deployment authorization is implied or requested.**
