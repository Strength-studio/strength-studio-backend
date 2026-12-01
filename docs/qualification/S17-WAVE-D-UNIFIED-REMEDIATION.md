# Strength Studio — S17 Wave D Unified Remediation Report

- **Repository:** `Strength-studio/strength-studio-backend`
- **Branch:** `codex/s17-wave-d-unified-remediation`
- **Pull Request:** Draft PR #16 (`https://github.com/Strength-studio/strength-studio-backend/pull/16`) — **OPEN, Draft, Unmerged**
- **Stacked Base:** Verified S17-C3 (`codex/s17-c3-staging-bootstrap-deployment`, PR #15, `3699cd8b2c1896488929e982cb18073c3cde6985`)
- **Verified Code Candidate SHA:** `7376388280932636fb90993c33e0e57bd8f81aa3`
- **Hosted CI Verification Runs (Code SHA):**
  - Push run `46727730863`: `5/5` jobs **SUCCESS** (`verify`, `c4-requalification`, `staging-assets`, `mobile`, `ios-compile`)
  - PR run `46727747190`: `5/5` jobs **SUCCESS**
- **Automated Verification Total:** **448 passed, 0 failed, 0 skipped** (7 backup unit + 34 backend unit + 245 PG17 backend integration + 82 Dashboard HTTP & Chrome + 80 Flutter mobile tests; 0 OpenAPI diff; 3/3 C4 requalification gates PASS; Web + Android APK + iOS Simulator builds PASS)
- **Date:** 1 December 2026

---

## 1. Executive Summary

Wave D executes the complete unified remediation of every remaining confirmed finding from `S17-C4-INTEGRATED-CANDIDATE-QUALIFICATION.md` (`F-06` through `F-21`) and closes the remaining `F-04` integrated qualification execution gaps (populated database upgrade `16 -> 31`, operational staging backup/restore with live application boot, and isolated Docker Compose runtime fault injection) inside reproducible hosted GitHub Actions CI.

All changes were implemented strictly additively on a fresh branch stacked on verified S17-C3 (`3699cd8`). Zero frozen baseline commits or prior migrations (`#1`–`#26`) were altered. Five additive SQL migrations (`#27`–`#31`) were added, bringing the candidate schema cleanly to **31 migrations**.

**Strict Safety & Governance Posture Preserved:**
- PRs `#6`–`#15` remain untouched, open, Draft, and unmerged.
- PR `#16` remains open, Draft, and unmerged.
- Zero VPS deployment, zero Hostinger/DNS/TLS/SMTP configuration, zero real credentials or real client data.
- Owner policy gates (`O-02`, `O-09`, `O-11`, `O-12`, `O-13`, `O-14`, `O-17`) and 58 physical-device S16 QA cases remain explicitly documented without silent assumption or overclaiming.

---

## 2. Workstream-by-Workstream Remediation Inventory

### Workstream A — Attendance, Booking & Entitlement Integrity (`F-06`, `F-07`, `F-14`, `F-18`)
- **Additive Migration #27:** `apps/backend/prisma/migrations/20261201120000_s17_d1_attendance_booking/migration.sql`
  - Extends `attendance_outcome` enum with `NO_SHOW` and `RETRACTED`.
  - Adds `guard_verified_booking_cancel()` `BEFORE UPDATE OF status ON public.booking` (`SECURITY DEFINER`, `SET search_path = pg_catalog, public`, `REVOKE ALL FROM PUBLIC`) blocking cancellation of verified bookings at the PostgreSQL layer (`ERRCODE = '23514'`).
  - Updates `verification_requires_debit()` deferred constraint trigger so `ATTENDED` continues to enforce atomic `-1` debit on `SESSION` memberships (`0` on `TIME`), while `NO_SHOW` and `RETRACTED` enforce `0` debit at the database layer.
  - Updates `guard_suspension_history()` to allow early resume/cancellation of active or scheduled fixed-end suspensions while keeping completed historical suspensions strictly immutable.
- **Booking & Queue Guards (`F-06`):**
  - `apps/backend/src/bookings/booking.service.ts`: Blocks cancelling bookings with verified attendance (`409 BOOKING_ATTENDANCE_VERIFIED`); auto-closes open `BookingChangeRequest` rows on direct admin `reject`/`cancel`; enforces `AccountState.ACTIVE` on `create()` and `decide('approve')` (`409 CLIENT_NOT_ACTIVE`).
  - `apps/backend/src/attendance/attendance.service.ts` & `apps/backend/src/operations-center/queries.ts`: Filters unverified attendance review queues to `b.status = 'CONFIRMED'` so cancelled unverified bookings preserve history without stranding in active queues.
- **Served-Interval Eligibility (`F-07`):**
  - `apps/backend/src/entitlements/entitlement.service.ts` & `apps/backend/src/memberships/state.ts`: `serviceEligibility()` evaluates `validFrom`/`validThrough` and suspension overlap against the **served session interval** (`s.startsAt..s.endsAt`) rather than `now`, enabling Day N+1 verification after membership expiry or non-overlapping post-session suspension while keeping `MEMBERSHIP_TERMINATED` and overlapping suspension rejection intact. Fixed `lifecycleCovers()` bug where an empty `suspensions: []` array bypassed `suspendedFrom` fallback checks.
- **Attendance Outcomes & Commitment Protection (`F-14`):**
  - `apps/backend/src/attendance/attendance.dto.ts` & `attendance.service.ts`: Allows `ATTENDED`/`NO_SHOW` on `submit()` and `ATTENDED`/`NO_SHOW`/`RETRACTED` on `reaffirm()`; debits `-1` only for `ATTENDED` (`0` debit for `NO_SHOW`/`RETRACTED`).
  - `apps/backend/src/entitlements/entitlement.service.ts`: `project()` exposes `confirmedCommitments` and `availableCommitments`; `adjust()` and `reverse()` reject reductions below `confirmedCommitments` (`409 INSUFFICIENT_ENTITLEMENT`).
- **Lifecycle & Scheduling Edge Cases (`F-18`):**
  - `apps/backend/src/memberships/membership.service.ts`: Permits `terminate` on `SCHEDULED` memberships and `resume` on scheduled or fixed-end suspensions.
  - `apps/backend/src/client-workflows/client-workflow.service.ts`: Rejects cancelled or past target sessions on `change()` (`SESSION_CANCELLED`/`SCHEDULE_START_IN_PAST`).
  - `apps/backend/src/scheduling/scheduling.service.ts`: Cancelling a scheduled session closes open `BookingChangeRequest` rows referencing that session or its bookings while preserving historical booking status & race semantics, and `notification_enqueue()` notifies all affected booked Clients.

### Workstream B — Finance & Dashboard Integrity (`F-08`, `F-09`, `F-10`, `F-11`, `F-20.1`, `F-20.10`)
- **Additive Migration #28:** `apps/backend/prisma/migrations/20261201121000_s17_d2_purchase_renewals/migration.sql`
  - Replaces static `purchase_positive_price_client_version_key` and `purchase_complimentary_client_version_key` unique indexes with non-unique `purchase_client_version_type_idx` + `BEFORE INSERT ON public.purchase` trigger `guard_purchase_active_duplicate()` (raising `ERRCODE = '23505'` for active/pending `COMPLIMENTARY`/`POSITIVE_PRICE` duplicates while allowing repeat renewals after prior memberships expire, terminate, or exhaust).
- **Non-Blocking Finance Reads & Detail Parity (`F-08`, `F-20.1`):**
  - `apps/backend/src/finance/finance.service.ts`: Removed exclusive `FOR UPDATE` row locks (`lock_purchase_for_activation`) from read-only `list()`, `detail()`, and `history()`, replacing them with non-blocking MVCC reads; added `settlementAdjustments` (`UNALLOCATION`/`CREDIT_APPLY` entries) to `detail()`.
- **Refund State Allowlist (`F-09`):**
  - `apps/dashboard/lib/financial-relay.ts`: Added `"state"` to the `safe` projection allowlist so `RefundResolution.state` is preserved across the Dashboard BFF.
- **Delegated Staff Payment Workflow & Admin Sidebar (`F-10`, `F-20.10`):**
  - `apps/backend/src/identity/identity.controller.ts`, `apps/dashboard/lib/session.ts`, `apps/dashboard/lib/catalog.ts`: `GET /me` returns active `permissions` for `Role.STAFF`; preserved through BFF `resolveIdentity()`.
  - `apps/dashboard/lib/commercial-relay.ts`, `apps/dashboard/app/commercial/page.tsx`, `apps/dashboard/app/commercial/staff-payment-recorder.tsx`, `apps/dashboard/app/catalog/dashboard.tsx`: Permits `STAFF` on `POST /payments` (Backend enforces `PAYMENT_RECORD`), renders dedicated Staff-only unverified receipt recorder on `/commercial` when granted (retaining denial for ungranted Staff and blocking verify/authorize/allocate), surfaces Staff navigation links, and adds Admin `/bookings` and `/attendance` links in both Dashboard and `/commercial` sidebars.

### Workstream C — Identity, Recovery & Permissions (`F-12`, `F-17`, `F-21`)
- **Additive Migration #29:** `apps/backend/prisma/migrations/20261201122000_s17_d3_staff_coach_recovery/migration.sql`
  - Widens `recovery_complete_password()` to `role IN ('CLIENT', 'ADMIN', 'STAFF', 'COACH')`.
- **Staff & Coach Recovery (`F-12`):**
  - `apps/backend/src/accounts/recovery.service.ts` & `recovery-delivery.service.ts`: Extends eligible password reset and dispatch to active verified `STAFF` and `COACH` accounts (with automatic session revocation on password reset).
- **Dormant Grant Rejection, Session Hygiene & BFF Fencing (`F-17`, `F-21`):**
  - `apps/backend/src/identity/permissions.ts`: Restricts `staffPermissions` strictly to the 6 effective `staffActions` (`payment.correction.request`, `client.manage`, `catalog.read`, `catalog.manage`, `audit.read`, `payment.record`), rejecting dormant grants upfront with `400 INVALID_STAFF_PERMISSION`.
  - `apps/backend/src/identity/session.service.ts`: Raises Argon2 login concurrency cap from 2 -> 4; enforces `token.consumedAt` rejection in `logoutWithRefresh()` (`F-21`).
  - `apps/dashboard/app/api/session/[action]/route.ts`: Revokes prior refresh-cookie server session when logging into another account.
  - `apps/dashboard/app/api/studio/v1/[...path]/route.ts`: Enforces `X-Studio-Actor` fencing (`403 ACTOR_CHANGED`) on legacy write relays.

### Workstream D — Notifications & Reliability (`F-13`, `F-20.2`, `F-20.3`, `F-20.7`, `F-21`)
- **Additive Migration #30:** `apps/backend/prisma/migrations/20261201123000_s17_d4_notifications/migration.sql`
  - Updates `notification_enqueue()` to deduplicate secondary `BOOKING_APPROVED`/`BOOKING_CANCELLED` carrying `sourceChangeId` and superseded `BOOKING_CHANGE_DECIDED` rows, insert `EMAIL` rows directly as `SUPPRESSED` when `email_enabled = false` (preventing unbounded `NOTIFICATION_PAUSED` queue growth while preserving 2-row outbox audit invariants), and notify booked Clients on `SCHEDULED_SESSION_CANCELLED`.
- **Concurrent Suppression, Chronological Feeds, Dismiss & Timezones (`F-13`, `F-20.2`, `F-20.3`, `F-20.7`, `F-21`):**
  - `apps/backend/src/notifications/notification.service.ts`, `notification.controller.ts`, `notification.dto.ts`: Classifies concurrently disabled recipients in `complete()` as `SUPPRESSED`; adds Admin `POST /notifications/:id/dismiss` for `PAUSED`/`FAILED` rows; trims `NotificationReplayDto.reason`; switches notification, failure, change-request, audit, and attendance verification feeds to chronological `created_at DESC, id DESC` ordering.
  - `apps/dashboard/app/notifications/workspace.tsx` & `apps/dashboard/app/operations-center/workspace.tsx`: Standardizes displayed timestamps to `Asia/Riyadh` formatting.

### Workstream E — Database Security Hardening & Operational Staging Backup/Restore (`F-15`, `F-16`, `F-21`)
- **Additive Migration #31:** `apps/backend/prisma/migrations/20261201124000_s17_d6_database_hardening/migration.sql`
  - Narrows `studio_api` `UPDATE` privileges on `auth_session(revoked_at)`, `auth_token(consumed_at)`, `staff_grant(revoked_at, changed_by)`, and `idempotency_key(result_status, result_reference)`.
  - Adds `guard_staff_profile_role()` trigger enforcing `role = 'STAFF'` on `staff_profile`.
  - Tightens `notification_outbox` lease constraint (`notification_outbox_lease_strict_check`) removing half-leased states and tautological checks, and adds `guard_notification_outbox_immutable()` trigger protecting provenance columns.
  - Hardens `guard_correction_source()` with strict regex/JSONB type guard before `::numeric` cast on `purchase.terms->>'price'`.
  - Adds all 8 missing foreign-key indexes (`finance_entry(original_entry_id)`, `client_coach_assignment(assigned_by)`, `client_coach_assignment(ended_by)`, `payment(verified_by)`, `session_attendance(served_coach_id)`, `session_attendance(served_session_type_id)`, `attendance_revision(booking_id)`, `attendance_revision(submitted_by_id)`, `booking_change_request(target_session_id)`) plus 3 chronological feed indexes.
  - Sets `search_path = pg_catalog, public` on `payment_guard_verification()` and revokes `PUBLIC` `EXECUTE` on all 5 previously unrevoked trigger functions (`payment_guard_verification`, `guard_assignment_history`, `guard_membership_history`, `guard_suspension_history`, `guard_notification_inbox`).
  - Reconciles all 25 `clock_timestamp()` defaults and new indexes in `apps/backend/prisma/schema.prisma`.
- **Operational Staging Encrypted Backup & Sanitized Restore (`F-15`, `F-21`):**
  - `infra/backup/studio_backup.py` & `infra/backup/test_studio_backup.py`: Preserves default `DISPOSABLE_TEST_ONLY` guard while adding explicit opt-in `STAGING_OPERATIONAL` scope (`STUDIO_BACKUP_SCOPE=staging`, `APP_ENV=staging`, mandatory `STUDIO_BACKUP_EXPECTED_DB` containing `staging` and rejecting `prod`/`production`/`live`, live `SELECT current_database()` verification, `--target-db`, `--keep-target`, mandatory `--post-restore-sanitize` revoking active `auth_session` rows, pausing `PENDING`/`LEASED` notifications, and safely failing unaccepted onboarding/recovery deliveries).
  - Hardens `restore()` (`F-21`) to authenticate and finalize AES-256-GCM decryption **completely in memory** before any plaintext touches disk or any target database is created, and hardens `retention()` to verify `manifestMac` whenever `STUDIO_BACKUP_KEY_FILE` is set or `STUDIO_BACKUP_SCOPE=staging`.
  - Updated `infra/backup/README.md` and `docs/deployment/staging/ROLLBACK-AND-RECOVERY.md`.

### Workstream F — Mobile Native Privacy, Reliability & Localization (`F-19`, `F-21`)
- **Native Android & iOS Hardening:**
  - `apps/mobile/android/app/src/main/kotlin/com/strengthstudio/strength_studio/MainActivity.kt`: Enforces `WindowManager.LayoutParams.FLAG_SECURE`.
  - `apps/mobile/ios/Runner/SceneDelegate.swift`: Attaches native `UIVisualEffectView` privacy shield on `sceneWillResignActive` and removes on `sceneDidBecomeActive`.
  - `apps/mobile/ios/Runner/AppDelegate.swift`: Clears stale iOS Keychain items on fresh install via `UserDefaults` sentinel (`SecItemDelete`).
  - `apps/mobile/ios/Runner/Info.plist`: Declares `CFBundleLocalizations` (`en`, `ar`).
- **Offline Cold-Start, Resume Revalidation & UX (`F-19`, `F-21`):**
  - `apps/mobile/lib/api.dart` & `apps/mobile/lib/main.dart`: Pre-flight `GET /health` reachability probe in `restore()` preserves stored refresh tokens during offline cold starts while retaining pre-send consumption once `POST /auth/refresh` transmits; adds `revalidateSession()` on `AppLifecycleState.resumed`; adds client-side email/password validation before HTTP login.
  - `apps/mobile/lib/strings.dart`: Adds EN/AR translations for 20 backend domain error codes plus `NO_SHOW`/`RETRACTED` status labels.
  - `apps/mobile/lib/coach.dart`: Makes roster chevron RTL-aware (`Icons.chevron_left` in Arabic).
  - `apps/mobile/lib/client_views.dart`: Adds exact minor-unit refund-cap validation against `availableAmount`.

### Workstream G — Remaining `F-20` & `F-21` Polish + OpenAPI Contract
- `apps/backend/src/studio/studio.controller.ts` (`F-20.4`): Explicitly reports `operationalRuntime: { ledgerCurrency: 'SAR', businessTimezone: 'Asia/Riyadh' }` alongside `activePolicy`.
- `apps/backend/src/purchases/purchase-funding.service.ts` (`F-21`): Includes `INSTALLMENT_SCHEDULE_CREATED` and `INSTALLMENT_DUE_REVISED` in purchase audit history.
- `apps/backend/src/attendance/attendance.service.ts` (`F-21`): Redacts `verification.adminId` and `verification.membershipId` for `Role.COACH` history views.
- `apps/dashboard/app/entitlements/workspace.tsx` & `apps/dashboard/app/attendance/verification-queue.tsx` (`F-20.6`): Removes dead local `retry`/`catch` code superseded by `ops.pending`.
- `apps/dashboard/app/operations/workspace.tsx` & `apps/dashboard/lib/commercial-relay.ts` (`F-20.8`): Adds human-readable mappings and conflict allowlist codes for all Wave D domain errors.
- `apps/dashboard/app/onboarding-flow.tsx` (`F-21`): Deduplicates `HA-UI-01` status notice on resend.
- `packages/api-contract/openapi.json`: Regenerated and verified zero-diff in CI.

### Workstream H — Automated Hosted CI Requalification Gates (`F-04`)
- Added `scripts/qualification/populated-upgrade.mjs`, `scripts/qualification/staging-backup-restore.mjs`, `scripts/qualification/compose-fault-injection.sh`, and parallel GitHub Actions job `c4-requalification` in `.github/workflows/foundation.yml`.
- Full gate results documented in `docs/qualification/S17-C4-REQUALIFICATION.md`.

---

## 3. Regression Test Suites Added in Wave D

| Suite | Scope | Executed In | Result |
|---|---|---|---|
| `infra/backup/test_studio_backup.py` (+4 tests -> 7 total) | `F-15` staging scope/target auth & prod refusal; `F-21` MAC-verified retention & in-memory GCM auth before disk write | CI `verify` | **7/7 PASS** |
| `apps/backend/test/s17-wave-d.unit.test.cjs` (+3 tests -> 34 total) | `F-17` effective vs dormant Staff grants; `F-21` replay reason trim; `F-14` submit/reaffirm DTO outcomes | CI `verify` | **34/34 PASS** |
| `apps/backend/test/s17-wave-d.integration.test.cjs` (+6 E2E PG17 suites -> 245 total) | `F-06`, `F-07`, `F-08`, `F-10`, `F-11`, `F-12`, `F-13`, `F-14`, `F-16`, `F-18`, `F-20.1/3/4`, `F-21` against live PostgreSQL 17 | CI `verify` | **245/245 PASS** |
| `apps/dashboard/test/s17-wave-d-bff.integration.test.cjs` (+3 live Next.js+NestJS+PG17 suites -> 82 total) | `F-09` `RefundResolution.state`; `F-10` granted vs ungranted Staff payment recording & `/commercial` UI; `F-17` account-switch revocation & legacy BFF `X-Studio-Actor` fencing; `F-20.10` Admin sidebar links | CI `verify` | **82/82 PASS** |
| `apps/mobile/test/api_test.dart` & `widget_test.dart` (+4 tests -> 80 total) | `F-19` offline cold-start token preservation, resume `revalidateSession()`, EN/AR domain error/status localization; `F-21` client-side login validation | CI `mobile` | **80/80 PASS** |
| `scripts/qualification/*` (3 live gates) | Populated `16 -> 31` DB upgrade + app boot; staging encrypted backup/sanitized restore + app boot; isolated Docker Compose runtime fault injection & secret-leak audit | CI `c4-requalification` | **3/3 GATES PASS** |
