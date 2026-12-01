# Strength Studio — S17 Remediation Tracker (F-01 through F-21)

- **Program:** S17-B Defect Remediation & Release Readiness Program
- **Baseline Candidate SHA:** `fdd1f2fe5b51daa15bcb54b78d544ad50c2f31af` (PR #12 `codex/m5-s17a-effect-advisory-20261201`)
- **Verified S17-C1 SHA:** `d546467d44da787ae3db697bf4351a8c484c08ad` (Draft PR #13 `codex/s17-c1-mobile-contract-auth`)
- **Verified S17-C2 SHA:** `3bbcd0918e54493165a7b402d8eb7cac5503568f` (Draft PR #14 `codex/s17-c2-staging-runtime-delivery`)
- **Latest Verified Remediation SHA (S17-C3):** `codex/s17-c3-staging-bootstrap-deployment` (Draft PR #15; final hardened code verified at `16ab8b0e4f42b675b209163685e6af67e49d1e37`, CI run `46684486330`, 428/428 tests PASS; superseded historical pre-hardening candidates `c76bbd9` / `11b8c7f` retained in ledger below)
- **Source Qualification Report:** `docs/qualification/M5-S17-B-INTEGRATION-QUALIFICATION.md`
- **Last Updated:** 1 December 2026

**Status Vocabulary:** `NOT INVESTIGATED` | `CONFIRMED` | `OWNER DECISION REQUIRED` | `IMPLEMENTED` | `UNIT-TESTED` | `INTEGRATION-TESTED` | `VERIFIED` | `BLOCKED` | `NOT REPRODUCIBLE`

**Current Gate States (Authoritative — Do Not Silently Change):**
- **Staging Readiness (M6 Gate):** `NO-GO` (`F-04` remains open)
- **Beta Readiness:** `NO-GO`
- **Production Readiness:** `NO-GO`
- **Production Deployment:** `NOT AUTHORIZED`

---

## 1. Master Defect Traceability Matrix (F-01 – F-21)

| Finding | Severity | Confirmed? | Root Cause | Remediation Slice | Status | Files | Tests | Evidence | Remaining Risk |
|---|---|---|---|---|---|---|---|---|---|
| **F-01** | BLOCKER | Confirmed | Client Mobile sent 6-digit microsecond ISO-8601 timestamps from `DateTime.now().toUtc().toIso8601String()` (`client.dart:32,357`, `client_views.dart:447,515`) while Backend `ScheduleWindowDto` (`scheduling.dto.ts:6`) rejected >3 fractional digits with HTTP 400. | **S17-C1** | **VERIFIED** | `apps/backend/src/scheduling/scheduling.dto.ts`, `apps/mobile/lib/api.dart`, `client.dart`, `client_views.dart`, `coach.dart` | `s17-c1-contract-auth.unit.test.cjs`, `client-booking.integration.test.cjs`, `api_test.dart`, `client_experience_test.dart` | Commit `d546467` (PR #13): CI run `46644511886` PASS (`verify`: 19 unit, 232 PG17 integration, 76 Chrome, OpenAPI 0 diff; `mobile`: 0 analyze issues, 76/76 Flutter tests, Web + Android APK; `ios-compile`: PASS) | Live physical Android/iOS smoke against staging API remains in S16/S17-D7 |
| **F-02** | BLOCKER | Confirmed | `loadConfig()` (`config.ts:4-15,43-44`) never enabled `attendanceCaptureForTesting` or `notificationsForTesting`, and no background dispatcher or sandbox email adapter was wired for `Notifications`, `OnboardingDeliveryService`, or `RecoveryDeliveryService`. | **S17-C2** | **VERIFIED** | `apps/backend/src/platform/config.ts`, `sandbox-email.ts`, `delivery-worker.service.ts`, `database.ts`, `app.ts`, `attendance/attendance.service.ts`, `notifications/notification.service.ts`, `operations-center/operations.service.ts`, `.env.example` | `s17-c2-staging-runtime.unit.test.cjs` (7 suites), `s17-c2-staging-workflows.integration.test.cjs` (4 PG17 E2E suites) | Draft PR #14 (`3bbcd09`): CI runs `46655467740` (PR) & `46655457502` (push) 6/6 `SUCCESS` (417/417 passed, 0 skipped) | Production capture (`O-09`) and production SMTP (`O-11`) deliberately remain closed pending owner policy decisions |
| **F-03** | BLOCKER | Confirmed | `local-seed.ts:5-9` refused non-dev/non-loopback DBs; `app.ts:75,128` omitted `trust proxy` and throttled all Dashboard BFF users in one IP bucket; BFF relays made redundant `GET /me` calls; `DASHBOARD_ORIGIN`/`ONBOARDING_DELIVERY_KEY` failed late (503); zero Docker/Compose/Nginx/systemd/runbook assets existed. Final hardening pass (`16ab8b0`) added mandatory positive staging DB verification (`STAGING_BOOTSTRAP_EXPECTED_DB` + `current_database()`) and narrowed staging `TRUSTED_PROXIES` from `172.28.0.0/24` to static `/32` host IPs (`172.28.0.10/32,172.28.0.20/32`). | **S17-C3** | **VERIFIED** | `apps/backend/src/platform/config.ts`, `proxy.ts`, `studio-throttler.guard.ts`, `http.ts`, `app.ts`, `staging-bootstrap.ts`, `apps/dashboard/lib/session.ts`, `apps/dashboard/lib/*-relay.ts`, `apps/dashboard/app/api/**`, `apps/dashboard/next.config.mjs`, `infra/docker/*`, `infra/nginx/staging.conf`, `infra/systemd/*`, `compose.staging.yml`, `.env.staging.example`, `docs/deployment/staging/*` | `s17-c3-config-proxy-bootstrap.unit.test.cjs` (5 suites incl. narrowed `/32` proxy boundary & positive bootstrap target + URI redaction), `s17-c3-proxy-throttle-bootstrap.integration.test.cjs` (3 PG17 suites incl. live `current_database()` & mismatch-before-writes), `apps/dashboard/test/s17-c3-bff-hardening.integration.test.cjs` (3 BFF suites), CI `staging-assets` (JSON Compose topology + `nginx -t` + Docker builds & smoke checks) | Draft PR #15 (`16ab8b0`): CI run `46684486330` (PR) PASS (`verify`: 3 backup, 31 unit, 239 PG17 integration, 79 Dashboard HTTP+Chrome, OpenAPI 0 diff; `staging-assets`: PASS; `mobile`: 0 analyze issues, 76/76 Flutter tests, Web + APK; `ios-compile`: PASS; **428/428 passed, 0 skipped**). *Historical superseded C3 candidates: `c76bbd9` (`46677211058`), `11b8c7f` (`46679514780`).* | No VPS deployment performed (unauthorized); full integrated live qualification awaits `S17-C4` (`F-04`) |
| **F-04** | BLOCKER | Confirmed | Stacked milestone PRs (#8 M1, #9 M2, #10 M3, #11 M4, #12 S17-A, #13 S17-C1, #14 S17-C2, #15 S17-C3) remain unmerged (`main` at `1fb9c22`); final integrated live qualification across the full candidate stack awaits S17-C4. | **S17-C4** | BLOCKED | Repository-wide, `.github/workflows/foundation.yml` | C1, C2 & finalized C3 CI green (`46644511886`, `46655467740`, `46684486330`); full C4 gate next | S17-B Phase 2, C1, C2 & finalized C3 CI evidence | Staging gate remains NO-GO until C4 zero-skip integrated qualification passes |
| **F-05** | HIGH | Confirmed | `StudioApi.logout()` (`api.dart:335-359`) omitted `refreshToken` whenever `_access != null`; `AuthController.logout` (`identity.controller.ts:36-41`) threw 401 on expired 300s Bearer without falling back to `refreshToken`, leaving 7-day server session active. | **S17-C1** | **VERIFIED** | `apps/backend/src/identity/identity.controller.ts`, `session.service.ts`, `apps/mobile/lib/api.dart` | `s17-c1-contract-auth.unit.test.cjs` (10 scenarios incl. forged & cross-session checks), `client-booking.integration.test.cjs`, `api_test.dart` | Commit `d546467` (PR #13): CI run `46644511886` PASS (19/19 unit, 232/232 PG17 integration, 76/76 Flutter tests, 0 skips) | Live device network-drop logout QA remains in S16/S17-D7 |
| **F-06** | HIGH | Confirmed | `BookingService.decide(..., 'cancel')` (`booking.service.ts:173-206`) omits `verification` and attendance checks, allowing cancellation of verified bookings (orphaning `-1 CONSUMPTION`) and stranding unverified attendance in `ATTENDANCE_REVIEW`/`RETURNED` queues. | **S17-D1** | CONFIRMED | `apps/backend/src/bookings/booking.service.ts`, `attendance/attendance.service.ts`, `operations-center/queries.ts` | None yet | Confirmed in S17-B | Data integrity risk for attendance/booking states |
| **F-07** | HIGH | Confirmed | `serviceEligibility()` (`entitlement.service.ts:41-47`) checks `effectiveStatus(m, now) !== 'ACTIVE'` at verification time instead of session time, permanently blocking verification of legitimate past sessions after expiry or post-session suspension/termination. | **S17-D1** | OWNER DECISION REQUIRED (O-09) | `apps/backend/src/entitlements/entitlement.service.ts`, `attendance/attendance.service.ts` | None yet | Confirmed in S17-B | Requires O-09 owner confirmation on historical verification policy |
| **F-08** | HIGH | Confirmed | Read-only `FinanceService.list/detail/history` (`finance.service.ts:28-33,222,249,296`) call `lock_purchase_for_activation()` (`FOR UPDATE`), locking up to 51 purchases per GET request and contending with financial writes under `lock_timeout = 2s`. | **S17-D2** | CONFIRMED | `apps/backend/src/finance/finance.service.ts` | None yet | Confirmed in S17-B | `503 RETRY_TRANSACTION` under concurrent finance load |
| **F-09** | HIGH | Confirmed | `apps/dashboard/lib/financial-relay.ts:83-147` omits `"state"` from both `safe` and `internal` projection allowlists, silently stripping `RefundResolution.state` rendered in `financial-integrity/workspace.tsx:557-559`. | **S17-D2** | CONFIRMED | `apps/dashboard/lib/financial-relay.ts` | None yet | Confirmed in S17-B | Admins cannot view refund resolution outcomes in Dashboard |
| **F-10** | HIGH | Confirmed | Backend (`permissions.ts:119`, `payment.controller.ts:44`) and Team UI allow Staff `payment.record`, but `commercial-relay.ts:68` & `commercial/page.tsx:17` hard-block non-`ADMIN` (`403`); Staff `payment.correction.request` lacks sidebar link (`catalog/dashboard.tsx:298`). | **S17-D3** | CONFIRMED | `apps/dashboard/lib/commercial-relay.ts`, `app/commercial/page.tsx`, `app/catalog/dashboard.tsx` | None yet | Confirmed in S17-B | Delegated Staff payment workflows unusable in Dashboard |
| **F-11** | HIGH | Confirmed | Partial unique indexes `purchase_positive_price_client_version_key` & `purchase_complimentary_client_version_key` (`20261112000300`, `20261112000500`) permanently block clients from renewing/repurchasing the same `package_version_id`. | **S17-D2** | OWNER DECISION REQUIRED (O-17/KH-07) | `apps/backend/prisma/migrations/*`, `purchases/purchase-acceptance.service.ts` | None yet | Confirmed in S17-B | Requires O-17/KH-07 owner approval on renewal cardinality |
| **F-12** | HIGH | Confirmed | `recovery.service.ts:12-24`, `recovery-delivery.service.ts:63`, and `recovery_complete_password()` (`20261129093000:48`) restrict password recovery strictly to `CLIENT`/`ADMIN`; `STAFF` and `COACH` have no recovery/reset path. | **S17-D3** | OWNER DECISION REQUIRED (O-02) | `apps/backend/src/accounts/recovery*.ts`, SQL migration | None yet | Confirmed in S17-B | Locked-out Staff/Coaches have no supported recovery |
| **F-13** | HIGH | Confirmed | `ClientWorkflows.decide()` (`client-workflow.service.ts:325-378`) emits 3 triggering audit actions on reschedule (6 outbox rows) / 2 on cancel (4 outbox rows); `notification_enqueue()` (`20261130110000:86-87`) unconditionally inserts `EMAIL` rows in `PAUSED` even when `emailEnabled=false`. | **S17-D4** | CONFIRMED | `apps/backend/src/client-workflows/client-workflow.service.ts`, `notifications/`, SQL migration | None yet | Confirmed in S17-B | Duplicate client notifications & unbounded `NOTIFICATION_PAUSED` queue |
| **F-14** | HIGH | Confirmed | `AttendanceOutcome` has only `ATTENDED` (no `NO_SHOW`/retraction after return); past unverified `CONFIRMED` bookings permanently consume `activeCommitment`; `EntitlementService.adjust()/reverse()` ignore `activeCommitment` and `project()` diverges from `remainingCommitments`. | **S17-D1** | OWNER DECISION REQUIRED (O-09) | `apps/backend/prisma/schema.prisma`, `attendance/`, `entitlements/entitlement.service.ts`, `bookings/booking.service.ts` | None yet | Confirmed in S17-B | Deadlocked returned attendance & over-adjusted entitlements |
| **F-15** | HIGH | Confirmed | `infra/backup/studio_backup.py:11` refuses non-test DBs (`DISPOSABLE_TEST_ONLY`); no staging/prod backup script, off-VPS replication, key custody, scheduler, or alerting. **S17-C3 partial scope addressed:** staging storage/retention/key-custody/post-restore boundaries documented in `docs/deployment/staging/ROLLBACK-AND-RECOVERY.md`; volumes cleanly isolated in `compose.staging.yml`. | **S17-C3** (partial — **VERIFIED**) / **S17-D5** (full) | CONFIRMED (O-12 for prod) | `infra/backup/*`, `compose.staging.yml`, `docs/deployment/staging/ROLLBACK-AND-RECOVERY.md` | 3/3 policy unit tests PASS in CI (`46684486330`) | S17-C3 staging boundaries documented; full DR remains in `S17-D5` | No automated off-VPS recovery or measured RPO/RTO until `S17-D5` / `O-12` |
| **F-16** | MEDIUM | Confirmed | Full-table `UPDATE` for `studio_api` on 4 Foundation tables (`20261104000100:255`); unchecked `staff_profile` INSERT; `notification_outbox` CHECK bugs & missing UPDATE trigger; unguarded numeric cast in `guard_correction_source()`; 8 unindexed FKs incl. `finance_entry(original_entry_id)`; 25 `@default(now())` vs `clock_timestamp()` Prisma drifts. | **S17-D6** | CONFIRMED | `apps/backend/prisma/schema.prisma`, new additive SQL migration | None yet | Confirmed in S17-B SQL audit | Privilege & schema-diff hygiene; hot-query scan on `REFUND_RETURNED` |
| **F-17** | MEDIUM | Confirmed | 11 dormant/phantom Staff grants accepted with `204` (`permissions.ts:52-63`) yet denied by `hasAction()` and hidden by `teamView()`; legacy Dashboard write relays omit `X-Studio-Actor`; Dashboard login switch omits prior-session revoke; Argon2 process cap of 2 (`429 AUTH_BUSY`). | **S17-D3** | CONFIRMED | `apps/backend/src/identity/permissions.ts`, `session.service.ts`, `apps/dashboard/app/api/*` | None yet | Confirmed in S17-B | Confusing phantom grants & stale-tab cross-account write risk |
| **F-18** | MEDIUM | Confirmed | Membership lifecycle cannot terminate `SCHEDULED` or cancel/early-resume scheduled/fixed-end suspension; `BookingService.requireClient()` allows `DISABLED` clients; `ClientWorkflows.change()` accepts invalid target sessions; orphaned change requests; `requiresReview` missing from Ops Center; cancelled session does not cancel/notify bookings. | **S17-D1** | CONFIRMED | `apps/backend/src/memberships/`, `bookings/`, `client-workflows/`, `scheduling/`, `operations-center/` | None yet | Confirmed in S17-B | Operational edge-case dead ends & silent schedule disruptions |
| **F-19** | MEDIUM | Confirmed | **Auth part (S17-C1 — VERIFIED):** `_refreshEpoch` & `_refreshFlight` cleanup, post-login `/me` rollback & server revocation, `followRedirects: false` & `3xx`/`<200` rejection, login `5xx` mapping, async `restore()`/`_accept()`/`login()` fencing. **Native/Device part (S17-D7 — CONFIRMED):** offline cold start deletes refresh token before send; missing Android `FLAG_SECURE` / iOS `SceneDelegate` blur; resume skips `/me`; iOS Keychain uninstall persistence; missing `CFBundleLocalizations`; ~14 missing error translations; 58 S16 physical-device cases unexecuted. | **S17-C1** (auth) / **S17-D7** (native/QA) | **VERIFIED** (C1 auth) / CONFIRMED (D7 native) | `apps/mobile/lib/api.dart`, `main.dart`, `strings.dart`, `android/`, `ios/` | `apps/mobile/test/api_test.dart` (5 new F-19 suites) | Commit `d546467` (PR #13): CI run `46644511886` `mobile` PASS (0 analyze issues, 76/76 Flutter tests, Web + Android APK; `ios-compile` PASS) | Native privacy/localization & 58 S16 physical-device cases remain for `S17-D7` |
| **F-20** | MEDIUM | Confirmed | Cross-cutting contract/UI/backend defects (`F-20.5` & `F-20.9` **VERIFIED** in S17-C3; remaining sub-items tracked in Section 2). | **S17-C3** (`F-20.5`, `F-20.9` — **VERIFIED**), **S17-D2**, **S17-D4**, **S17-D8** | PARTIAL (`F-20.5`/`F-20.9` **VERIFIED**; rest CONFIRMED) | Multiple across `apps/backend` & `apps/dashboard` | `s17-c3-bff-hardening.integration.test.cjs` | PR #15 (`16ab8b0`) CI `46684486330` PASS | Remaining F-20 sub-items tracked in Section 2 |
| **F-21** | LOW | Confirmed | `HA-UI-01` duplicate notice in `onboarding-flow.tsx`; 54 untyped 2xx OpenAPI ops; Coach RTL chevron; missing client login/refund-cap validation; `logoutWithRefresh()` skips `consumedAt`; untrimmed `NotificationReplayDto.reason`; `PurchaseFundingService.audit()` omits installment events; Coach `history()` exposes `membershipId`/`adminId`; `payment_guard_verification()` missing `search_path`; 5 trigger functions missing `REVOKE PUBLIC`; `studio_backup.py` `retention()` skips `manifestMac` & `restore()` temp-disk buffering before `finalize()`. | **S17-D8** (backup items in **S17-D5**) | CONFIRMED | Multiple across repo | None yet | Confirmed in S17-B | Minor UX, schema-doc & defense-in-depth hygiene |

---

## 2. Granular Tracking of F-20 Sub-Findings

| Sub-ID | Item | Component | Assigned Slice | Status |
|---|---|---|---|---|
| F-20.1 | `FinanceService.detail()` omits `UNALLOCATION` & `CREDIT_APPLY` from `allocations` while including them in `settledAmount` | Backend (`finance/finance.service.ts:259-283`) | **S17-D2** | CONFIRMED |
| F-20.2 | `Notifications.complete()` misclassifies concurrently disabled recipients as `TRANSPORT_FAILED` instead of `SUPPRESSED` | Backend (`notifications/notification.service.ts:270-331`) | **S17-D4** | CONFIRMED |
| F-20.3 | Random UUIDv4 ordering instead of chronological `created_at DESC` on 5 feeds (`notifications`, `notifications/failures`, `client-workflows/changes`, `operations/audit`, `attendance/verification-queue`) | Backend | **S17-D4** | CONFIRMED |
| F-20.4 | `StudioController` (`/studio-settings`) allows arbitrary timezone/currency while codebase hardcodes `Asia/Riyadh`/`SAR`, and has no Dashboard UI | Backend & Dashboard (`studio/studio.controller.ts`) | **S17-D8** (requires O-01 confirmation) | CONFIRMED |
| F-20.5 | BFF `OPTIONS`/`PUT`/`DELETE` routing inconsistencies (`route.ts:125-162`; `operations-relay.ts:77` `404` behavior preserved per existing M1 contract test) | Dashboard BFF (`apps/dashboard/app/api/studio/v1/[...path]/route.ts`) | **S17-C3** | **VERIFIED** (PR #15, `16ab8b0`, CI `46684486330`) |
| F-20.6 | Dead `retry`/`catch` code in `entitlements/workspace.tsx:99-120` and `attendance/verification-queue.tsx:69-96` | Dashboard UI | **S17-D8** | CONFIRMED |
| F-20.7 | Browser local timezone used in `notifications/workspace.tsx:109` and raw ISO string in `operations-center/workspace.tsx:250` | Dashboard UI | **S17-D4** | CONFIRMED |
| F-20.8 | Missing human-readable error-code mappings in `operations/workspace.tsx:17-79`, `commercial-relay.ts:9`, and `strings.dart:11-76` | Dashboard & Mobile | **S17-D4** / **S17-D7** | CONFIRMED |
| F-20.9 | Missing `next.config.*` security headers (CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, COOP, no-store on `/api/*`, `poweredByHeader: false`) | Dashboard (`apps/dashboard/next.config.mjs`) | **S17-C3** | **VERIFIED** (PR #15, `16ab8b0`, CI `46684486330`) |
| F-20.10 | Admin sidebar missing direct links to `/attendance` & `/bookings` (`catalog/dashboard.tsx:295-303`) | Dashboard UI | **S17-D3** | CONFIRMED |

---

## 3. Slice Dependency Graph

```mermaid
flowchart TD
    BASE["Candidate fdd1f2f (PR #12)"] --> C1["S17-C1 (P0 — VERIFIED, PR #13)<br/>F-01, F-05, Auth F-19"]
    C1 --> C2["S17-C2 (P0 — VERIFIED, PR #14)<br/>F-02 Staging Runtime & Sandbox Delivery"]
    C2 --> C3["S17-C3 (P0 — VERIFIED, PR #15)<br/>F-03, Partial F-15, F-20.5, F-20.9"]
    C3 --> C4["S17-C4 (P0 — NEXT)<br/>F-04 Full Integrated Live Qualification"]
    C4 -.->|STAGING GATE| M6["M6 Isolated Staging"]
    C4 --> D1["S17-D1 (P1)<br/>F-06, F-07*, F-14*, F-18"]
    C4 --> D2["S17-D2 (P1)<br/>F-08, F-09, F-11*, F-20.1"]
    C4 --> D3["S17-D3 (P1)<br/>F-10, F-12*, F-17, F-20.10"]
    C2 --> D4["S17-D4 (P1)<br/>F-13, F-20.2/3/7/8"]
    C3 --> D5["S17-D5 (P1)<br/>F-15* Full O-12 DR"]
    C4 --> D6["S17-D6 (P2)<br/>F-16 DB Hardening"]
    C1 --> D7["S17-D7 (P2)<br/>F-19 Native + 58 S16 Device QA"]
    C4 --> D8["S17-D8 (P3)<br/>F-21, Remaining F-20"]
```
*\*Denotes explicit Owner Policy Gate dependency.*

---

## 4. Open Owner Policy Decisions (Do Not Guess)

| Decision ID | Related Findings | Business Question / Impact | Safe Engineering Alternatives | Recommended Default (Pending Approval) | Blocked? |
|---|---|---|---|---|---|
| **O-02** | `F-03`, `F-12` | Staff/Coach password recovery policy & first/last Admin production bootstrap lifecycle. | (A) Extend self-service email-proof reset to active verified Staff/Coaches; (B) Admin-initiated reset link only; (C) Both. | Option (A) + explicit staging-only bootstrap CLI (`bootstrap:staging` verified in S17-C3); production bootstrap stays gated. | **Yes** for Staff/Coach reset & prod bootstrap |
| **O-09** | `F-02`, `F-07`, `F-14` | Production attendance capture deadlines, `NO_SHOW`/`ABSENT`/retraction outcomes, chargeability, Day N+1 verification after expiry/suspension, insufficient-unit behavior. | (A) Keep prod capture closed (`main.ts` default), enable explicit staging toggle only (verified in S17-C2); (B) Evaluate verification eligibility at served session time once O-09 approved. | Staging-only explicit toggle in `S17-C2`; gate `F-07`/`F-14` policy changes on written O-09 sign-off. | **Yes** for prod capture, `F-07`, `F-14` |
| **O-10** | (Isolated) | Manual commission recipients, distribution, and reversal rules. | Preserve sealed `commission_private` schema & `409` `/admin/commissions` stub. | Keep sealed; do not touch in S17. | **Yes** (deferred) |
| **O-11** | `F-02`, `F-13` | Production SMTP sender/domain, mandatory notification categories, reminder schedules & rate limits. | Non-production sandbox email capture adapter & allowlist verified in `S17-C2`; keep real external email disabled in prod. | Sandbox sink only for staging; prod SMTP remains `PAUSED`. | **Yes** for prod SMTP & reminders |
| **O-12** | `F-15` | Production off-VPS backup storage provider, key custody, failure alert recipients, restore-drill cadence. | Staging storage/retention/key-custody/post-restore boundaries documented in `S17-C3`; full DR commissioning in `S17-D5`. | Staging boundaries documented; prod O-12 awaits owner provider/custody choice. | **Yes** for prod O-12 |
| **O-13 / O-14** | `F-03`, `F-04` | Designated Technical Administrator, support/mobile launch targets, and separate production go-live authorization. | Keep `deployment: "NOT_AUTHORIZED"`; never deploy or touch VPS. | Production remains `NOT AUTHORIZED`. | **Yes** (release gate) |
| **O-17 / KH-07** | `F-11` | Repeat purchase / renewal cardinality for an unchanged published `package_version_id`. | (A) Allow renewal once prior purchase's membership is expired/terminated/exhausted; (B) Allow concurrent purchases guarded only by `Idempotency-Key`; (C) Require new catalog version. | Option (B) with explicit UI confirmation + idempotency key (or Option (A) if studio restricts duplicate active identical packages). | **Yes** for `F-11` schema change |

---

## 5. Physical-Device QA Matrix (58 S16 Cases)

| Platform | Executed | Passed | Failed | Blocked | Status |
|---|---|---|---|---|---|
| Android Emulator | 0 | 0 | 0 | 58 | BLOCKED (No Android SDK / AVD / staging API) |
| Physical Android | 0 | 0 | 0 | 58 | BLOCKED (No hardware / staging API) |
| iOS Simulator | 0 | 0 | 0 | 58 | BLOCKED (Linux host / no macOS Xcode; CI ran unsigned compile only) |
| Physical iOS | 0 | 0 | 0 | 58 | BLOCKED (No Mac / hardware / signing / staging API) |

---

## 6. Test Execution Matrix (Running Ledger)

| Slice / SHA | Validation | Result | Exact Command / Job | Counts / Notes |
|---|---|---|---|---|
| **S17-C1** (`d546467`) | CI `verify`, `mobile`, `ios-compile` | **PASS** | GitHub Actions `46644511886` & `46644501915` | **406 passed, 0 failed, 0 skipped** (3 backup, 19 unit, 232 PG17, 76 Chrome, 76 Flutter, OpenAPI 0 diff, Web/APK/iOS builds) |
| **S17-C2** (`3bbcd09`) | CI `verify`, `mobile`, `ios-compile` | **PASS** | GitHub Actions `46655467740` & `46655457502` | **417 passed, 0 failed, 0 skipped** (3 backup, 26 unit, 236 PG17, 76 Chrome, 76 Flutter, OpenAPI 0 diff, Web/APK/iOS builds) |
| **S17-C3 (Historical — Superseded)** (`c76bbd9` / `11b8c7f`) | Pre-hardening CI `verify`, `staging-assets`, `mobile`, `ios-compile` | **PASS (Historical)** | GitHub Actions `46677211058` (`c76bbd9`) & `46679514780` (`11b8c7f`) | **427 passed, 0 failed, 0 skipped** — superseded by S17-C3 final security hardening pass (`16ab8b0`) |
| **S17-C3 (Final Hardened)** (`16ab8b0`) | CI `verify` — PG17 migrations & backup tests | **PASS** | GitHub Actions `46684486330` / job `142774575987` | 26 migrations deployed; **3 passed, 0 failed, 0 skipped** |
| **S17-C3 (Final Hardened)** (`16ab8b0`) | CI `verify` — Backend unit tests | **PASS** | `pnpm verify` (`test/*.unit.test.cjs`) | **31 passed, 0 failed, 0 skipped** (+5 S17-C3 suites incl. narrowed `/32` proxy boundary & positive bootstrap target + URI redaction) |
| **S17-C3 (Final Hardened)** (`16ab8b0`) | CI `verify` — Backend PG17 integration | **PASS** | `pnpm verify` (`test/*.integration.test.cjs`) | **239 passed, 0 failed, 0 skipped** (+3 S17-C3 PG17 suites incl. live `current_database()` & mismatch-before-writes) |
| **S17-C3 (Final Hardened)** (`16ab8b0`) | CI `verify` — Dashboard HTTP + Chrome | **PASS** | `pnpm test:dashboard` | **79 passed, 0 failed, 0 skipped** (+3 S17-C3 BFF suites) |
| **S17-C3 (Final Hardened)** (`16ab8b0`) | CI `verify` — OpenAPI drift check | **PASS** | `pnpm openapi && git diff --exit-code` | 142 ops, 0 diff |
| **S17-C3 (Final Hardened)** (`16ab8b0`) | CI `staging-assets` — Compose topology, Nginx & Docker | **PASS** | GitHub Actions `46684486330` / job `142774575671` | JSON Compose topology verified (`TRUSTED_PROXIES=172.28.0.10/32,172.28.0.20/32`, `ip_range=172.28.0.128/25`, 0 public PG ports); `nginx -t` PASS; Backend & Dashboard multi-stage Docker builds, `USER node`, live `PrismaClient`, `next --version`, and zero `.env` in layers verified |
| **S17-C3 (Final Hardened)** (`16ab8b0`) | CI `mobile` — Flutter analyze, tests & builds | **PASS** | GitHub Actions `46684486330` / job `142774574950` | `No issues found!`; **76 passed, 0 failed, 0 skipped**; Web + APK PASS |
| **S17-C3 (Final Hardened)** (`16ab8b0`) | CI `ios-compile` — iOS Simulator | **PASS** | GitHub Actions `46684486330` / job `142774575940` | Unsigned simulator build PASS (3m3s) |

---

## 7. Release Gate Checklists

### Staging Gate (Strict — Currently `NO-GO`)
- [x] `F-01` **VERIFIED** (PR #13, `d546467`, CI `46644511886`)
- [x] `F-02` **VERIFIED** (PR #14, `3bbcd09`, CI `46655467740`)
- [x] `F-03` **VERIFIED** (PR #15, `16ab8b0`, CI `46684486330` — finalized with positive bootstrap target & `/32` proxy narrowing)
- [ ] `F-04` VERIFIED (`S17-C4`)
- [x] `S17-C1`, `S17-C2`, `S17-C3` completed & CI verified
- [ ] `S17-C4` full integrated candidate live qualification PASS with 0 skips

### Beta Gate (Currently `NO-GO`)
- [ ] Staging Gate = GO
- [ ] `F-05` (**VERIFIED**), `F-06`–`F-15` VERIFIED or formally accepted by owner with mitigation
- [ ] Open owner decisions (`O-02`, `O-09`, `O-11`, `O-12`, `O-17`) resolved
- [ ] Physical Android & iOS S16 QA (58 cases) executed or formally waived for beta

### Production Gate (Currently `NOT AUTHORIZED`)
- [ ] Separate explicit owner go-live authorization (`O-14`), designated Technical Administrator (`O-13`), production O-12 off-VPS backups & restore drill, production SMTP (`O-11`), signed mobile releases, and security sign-off.
