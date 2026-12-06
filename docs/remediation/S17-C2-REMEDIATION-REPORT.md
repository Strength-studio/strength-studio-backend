# Strength Studio — S17-C2 Remediation Report
## Staging-Safe Runtime Workflows, Bounded Notification Workers & Sandbox Delivery (`F-02`)

- **Date:** 1 December 2026
- **Repository:** `Strength-studio/strength-studio-backend`
- **Base Branch / Verified S17-C1 SHA:** `codex/s17-c1-mobile-contract-auth` @ `d546467d44da787ae3db697bf4351a8c484c08ad` (Draft PR #13, unmerged)
- **S17-C2 Branch:** `codex/s17-c2-staging-runtime-delivery`
- **Draft PR:** https://github.com/Strength-studio/strength-studio-backend/pull/14 (`OPEN`, `isDraft: true`, stacked on PR #13)
- **Code Verified SHA:** `6170e71b35f23400159721317206d79a679931b7` (CI runs `46653599655` and `46653585082`: 6/6 checks `SUCCESS`, 417/417 tests passed, 0 skipped)
- **Scope:** Blocker **`F-02`** only (Core Workflows Disabled at Normal Startup)

**Current Authorization States (Unchanged):**
- Staging Readiness: `NO-GO` (`F-03` and `F-04` remain open)
- Beta Readiness: `NO-GO`
- Production Readiness: `NO-GO`
- Production Deployment: `NOT AUTHORIZED`

---

## 1. Root Cause Summary (`F-02`)

In baseline `fdd1f2f` / S17-C1 `d546467`:
1. `loadConfig()` (`apps/backend/src/platform/config.ts`) never populated `attendanceCaptureForTesting` or `notificationsForTesting`, so every normal process startup left attendance capture `CLOSED` (`409 WORKFLOW_NOT_ENABLED`) and notification dispatch `PAUSED` (`409 NOTIFICATION_DELIVERY_PAUSED`).
2. `Notifications.dispatch()`, `OnboardingDeliveryService.dispatch()`, and `RecoveryDeliveryService.dispatch()` existed only as manual test-harness methods with no bounded worker loop wired into the NestJS lifecycle.
3. No safe local/sandbox email adapter existed to deliver onboarding verification, account recovery, or opted-in notification emails in staging without risking accidental delivery to real external addresses or leaking tokens into logs.

---

## 2. Implemented Changes

### A. Explicit Staging-Safe Runtime Configuration (`apps/backend/src/platform/config.ts`, `.env.example`)
- Introduced explicit `APP_ENV` (`development` | `test` | `staging` | `production`) with fail-closed cross-validation against `NODE_ENV=production` (any combination of `NODE_ENV=production` with non-production `APP_ENV` fails startup).
- Added explicit per-capability staging opt-in flags (all default to `false` / `disabled`, even when `APP_ENV=staging`):
  - `STAGING_ATTENDANCE_ENABLED`
  - `STAGING_NOTIFICATIONS_ENABLED`
  - `STAGING_EMAIL_SANDBOX_MODE` (`disabled` | `memory` | `file`) + `STAGING_EMAIL_SANDBOX_DIR` (required non-root absolute path for `file`) + `STAGING_EMAIL_SANDBOX_ALLOWLIST` (default `.example,.invalid,.test,staging.local`) + `STAGING_EMAIL_SANDBOX_MAX_MESSAGES` (`1..5000`) + `STAGING_EMAIL_SANDBOX_LOG_EVENTS`
  - `EMAIL_TRANSPORT` (`disabled` | `sandbox`; any external provider value rejected)
  - `STAGING_WORKERS_ENABLED`, `STAGING_WORKER_INTERVAL_MS` (`100..300000`, default `5000`), `STAGING_WORKER_BATCH_SIZE` (`1..50`, default `25`), `STAGING_WORKER_CONCURRENCY` (`1..4`, default `2`)
- Enforced fail-closed runtime guard `assertConfigSafeForRuntime(config)` in both `loadConfig()` and `createApp()`, guaranteeing production can never enable staging flags, sandbox email, or programmatic `*ForTesting` harness flags.
- Preserved backwards compatibility for existing non-production test harnesses using `attendanceCaptureForTesting` and `notificationsForTesting`.

### B. Safe Sandbox Email Adapter (`apps/backend/src/platform/sandbox-email.ts`)
- Implemented `SandboxEmailTransport` providing typed transports for `ONBOARDING_VERIFICATION`, `ACCOUNT_RECOVERY`, and `NOTIFICATION` emails.
- Performs zero network I/O (imports no HTTP/SMTP/socket client).
- Enforces strict recipient domain allowlist matching, refusing non-allowlisted external domains (`SANDBOX_RECIPIENT_NOT_ALLOWLISTED`).
- Supports bounded in-memory ring capture (`memory`) and private local JSONL persistence (`file`, `0o700` directory, `0o600` file).
- Emits only redacted structured metadata to stdout (`event`, `id`, `kind`, `mode`, `recipientDomain`, `deduplicationKey`); never logs tokens, verification/recovery URLs, full email addresses, or message bodies.

### C. Bounded Outbox Delivery Worker & Clean Shutdown (`apps/backend/src/platform/delivery-worker.service.ts`, `database.ts`, `app.ts`)
- Implemented `DeliveryWorkerService` backed by existing PostgreSQL outbox tables (`notification_outbox`, `onboarding_delivery`, `recovery_delivery`) with zero external broker dependencies.
- Uses chained `setTimeout` (`unref()`) and a single-flight `inFlight` promise guard so ticks never overlap.
- Enforces bounded batch size (`1..50`) and bounded concurrency (`1..4`), catches subsystem failures with redacted error codes (`DISPATCH_FAILED` or safe HTTP code — never raw exception strings), and drains cleanly on `OnModuleDestroy`.
- Moved `Database.$disconnect()` from `onModuleDestroy()` to `beforeApplicationShutdown()` (`BeforeApplicationShutdown`), ensuring NestJS always finishes `DeliveryWorkerService.onModuleDestroy()` and drains any in-flight worker tick before disconnecting Prisma.
- Starts the worker only in `startApp()` after `app.listen()` (never during `createApp()` / OpenAPI generation).

### D. Service Wiring & Truthful Readiness (`attendance.service.ts`, `notification.service.ts`, `operations.service.ts`)
- Wired `AttendanceService` gates (`submissionEnabled`, `returnEnabled`, `verificationEnabled`, `submit()`, `returnForCorrection()`, `reaffirm()`, `verify()`) to `isAttendanceEnabled(config)` while preserving full Coach/Admin role separation and atomic entitlement debit.
- Wired `Notifications` (`preferences()`, `failures()`, `replay()`, `claim()`, `complete()`, `dispatch()`) to `isNotificationDispatchEnabled(config)` and `isSandboxEmailEnabled(config)`:
  - When sandbox email is enabled in staging, `claim()` also claims `EMAIL` outbox rows seeded in `PAUSED` state, suppressing opted-out recipients (`SUPPRESSED`) and delivering opted-in recipients via `SandboxEmailTransport` with retry/exponential backoff (`min(3600, 30 * 2^attempts)s`) up to 8 attempts (`FAILED` / `RETRY_EXHAUSTED`).
  - Added bounded concurrency lanes (`1..4`) to `Notifications.dispatch()`.
  - Enabled Admin replay of `FAILED` `EMAIL` jobs when sandbox email is active.
- Updated `/api/v1/operations/readiness` to report `STAGING_ENABLED` and `SANDBOX_ONLY` truthfully in staging while preserving `CLOSED`/`PAUSED`/`INTERNAL_TEST_ONLY` for default/test modes and keeping `deployment: "NOT_AUTHORIZED"`.

---

## 3. Verification Evidence

### Added Automated Test Coverage
1. **Unit Suite (`apps/backend/test/s17-c2-staging-runtime.unit.test.cjs` — 7 test suites):**
   - Default closed behavior; staging explicit opt-in; production rejection of every staging/sandbox/worker/test flag; development/test rejection of staging flags; invalid/inconsistent flag & bound validation; sandbox email memory/file modes (`0o600`), allowlist enforcement, and zero secret stdout leakage; worker bounds, non-overlapping single-flight ticks, redacted error handling, and graceful shutdown.
2. **PG17 Integration Suite (`apps/backend/test/s17-c2-staging-workflows.integration.test.cjs` — 4 E2E suites):**
   - Default startup closed verification (`CLOSED`/`PAUSED`, `409 WORKFLOW_NOT_ENABLED`, `409 NOTIFICATION_DELIVERY_PAUSED`, worker inactive).
   - Staging startup via real `loadConfig()` (zero `*ForTesting` flags): Admin client invitation -> setup accept -> automatic background worker sandbox verification email (`file` mode, zero token stdout leakage) -> email verify -> password setup -> login -> account recovery -> old session revoked + token reuse rejected -> self-registration policy enable + self-register E2E -> graceful `app.close()` worker drain.
   - Staging attendance E2E: unassigned Coach rejected (`404`), assigned Coach submits idempotently, Coach blocked from Admin verify (`403`), zero entitlement debit pre-verification, Admin return -> `COACH_RETURN` inbox delivered (with Coach email suppressed), Coach reaffirm -> Admin verify idempotently -> atomic entitlement debit (`2 -> 1`), duplicate verify rejected (`409`), Client receives both `ATTENDANCE` inbox item and sandbox email notification.
   - Worker bounds & resilience on real PG17: bounded batching + concurrent parallel dispatch with zero duplicates, 8-attempt exponential backoff to terminal `FAILED` (`RETRY_EXHAUSTED`) without storing provider secret text, and Admin failure inspection + replay recovery in sandbox mode.

### Hosted CI Verification (Code SHA `6170e71b35f23400159721317206d79a679931b7`)
- **PR Run `46653599655` & Push Run `46653585082`:** **6/6 CheckRuns `SUCCESS`**
  - `verify`: 26 PG17 migrations clean; **3/3** Python backup tests; **26/26** backend unit tests; **236/236** backend PG17 integration tests; **76/76** Dashboard HTTP + Chrome regression tests; OpenAPI snapshot **0 diff**; **0** shutdown/worker errors.
  - `mobile`: `flutter analyze` **0 issues**; **76/76** Flutter tests; Web release & Android debug APK builds PASS.
  - `ios-compile`: unsigned iOS simulator build PASS.
  - **Grand Total:** **417 passed / 0 failed / 0 skipped / 0 cancelled**.

---

## 4. Remaining Scope & Next Recommended Slice

- **`F-02` Status:** **`VERIFIED`** (staging-safe runtime workflows, bounded worker, and sandbox email delivery proven end-to-end on real PG17).
- **Remaining Staging Blockers:** `F-03` (staging deployment packaging, proxy trust, bootstrap CLI, BFF/header hardening) and `F-04` (full integrated C4 live qualification gate).
- **Policy Gates Intentionally Preserved:** Production attendance capture (`O-09`) and production SMTP (`O-11`) remain closed by default until formal owner sign-off.
- **Recommended Next Slice:** **S17-C3** (`F-03`, partial `F-15`, `F-20.5`, `F-20.9`), stacked cleanly on PR #14 (`codex/s17-c2-staging-runtime-delivery`).
