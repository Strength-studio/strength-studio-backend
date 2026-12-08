# Strength Studio — S17 Wave D Independent Adversarial Review (PR #16)

**Review Date:** 2026-12-01  
**Repository:** `Strength-studio/strength-studio-backend`  
**Reviewed PR:** PR #16 — `feat(s17-wave-d): unified remediation (F-06..F-21) & S17-C4 integrated requalification gates`  
**Reviewed Candidate HEAD SHA:** `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228`  
**Verified Code Candidate SHA:** `7376388280932636fb90993c33e0e57bd8f81aa3`  
**Base Branch / SHA:** `codex/s17-c3-staging-bootstrap-deployment` @ `3699cd8b2c1896488929e982cb18073c3cde6985`  
**Review Mode:** Strictly Read-Only (zero code edits, zero PR state changes, zero commits to PR #16)  
**Final Review Verdict:** **`FAIL`**  
**Workstream A Gate 1 Decision (Owner iPhone Preview):** **`STOP DISTRIBUTABLE BUILD`** (3 confirmed HIGH findings affect core Membership, Entitlement, Attendance, and Financial DB invariants)

---

## 1. Executive Summary

An independent, read-only adversarial code review was conducted against the exact PR #16 candidate (`68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228`, 72 changed files, `+5030 / -451` lines over `3699cd8b2c1896488929e982cb18073c3cde6985`).

While PR #16 passes all 5 hosted GitHub Actions CI jobs (`46730423548` push and `46730445992` PR) with 448/448 automated tests passing and contains **zero CRITICAL exploitable security vulnerabilities**, direct line-by-line adversarial inspection uncovered **3 confirmed HIGH defects**, **8 confirmed MEDIUM defects**, **3 confirmed LOW defects**, and **1 INFO observation** that were missed by existing automated tests:

- **0 CRITICAL**
- **3 HIGH (Confirmed):**
  - `ADV-01`: `guard_purchase_active_duplicate()` ignores `effective_valid_through` (extended memberships), lacks DB-level concurrency serialization under `READ COMMITTED`, and `PurchaseAcceptanceService` fails to map trigger-raised `23505` to HTTP `409` (returns `500`).
  - `ADV-02`: `MembershipService.change('resume')` updates all `membership_suspension` rows matching `(membershipId, startsOn)`, triggering HTTP `500 immutable suspension history` and permanently deadlocking resumption when a membership is re-suspended on a previously cancelled/resumed start date.
  - `ADV-03`: `serviceEligibility()` unconditionally rejects terminated memberships (`if (m.terminatedAt) return 'MEMBERSHIP_TERMINATED'`), contradicting `lifecycleCovers()` and permanently stranding pending attendance verifications for sessions legitimately served before termination.
- **8 MEDIUM (Confirmed):** `ADV-04` through `ADV-11` (Admin Verification Queue missing `outcome` / falsely blocking `NO_SHOW` & `RETRACTED` + Coach mobile unable to submit `NO_SHOW`/`RETRACTED`; Client `ownBookings()` collapsing all verified outcomes to `'VERIFIED'`; silent notification drop when a reschedule target session is cancelled; `studio_backup.py --keep-target` leaking unsanitized DB on mid-restore failure; `sanitize_restored_database()` leaving unconsumed `PASSWORD_RESET` `auth_token` rows active; `StaffPaymentRecorder` freezing stale `intent.current` across 4xx errors and form edits; mobile offline-resume concurrent `restore()` race + stale `_LoginState.initialError` + no data refresh on foreground resume; narrowed `studio_api` column `UPDATE` grants lacking monotonic `BEFORE UPDATE` triggers).
- **3 LOW (Confirmed):** `ADV-12` through `ADV-14`.
- **1 INFO:** `ADV-15`.

Because `ADV-01`, `ADV-02`, and `ADV-03` directly compromise Membership, Entitlement, Attendance, and Financial database invariants, the review verdict is **`FAIL`** and Workstream A Gate 1 **halts distributable Owner iPhone Preview packaging** until the remediation plan in Section 21 is completed and re-qualified.

---

## 2. Reviewed Repository State

Independently verified live on `2026-12-01` via `git` and `gh`:

| Check | Verified Live State |
|---|---|
| Repository remote | `https://github.com/Strength-studio/strength-studio-backend.git` |
| Active user workspace (`/home/kraken/Programming/Projects/Strength Studio`) | Branch `fix/booking-future-session-validation` @ `487872d3287116c4ab5b7430cfab0b0573b0e292`; untouched untracked docs (`docs/PROJECT_HANDOVER.md`, `docs/PROJECT_HANDOVER_API.md`, `docs/qualification/M5-S17-B-INTEGRATION-QUALIFICATION.md`, `docs/remediation/`) preserved |
| Read-only review clone (`/tmp/strength-studio-s17-wave-d`) | Branch `codex/s17-wave-d-unified-remediation` @ `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228`, clean working tree |
| PR #16 live metadata | `OPEN`, `isDraft: true`, `mergeStateStatus: CLEAN`, unmerged, `72` files (`+5030 / -451`) |
| PRs `#6`–`#15` | All verified `OPEN`, `Draft`, unmerged at frozen SHAs |
| Latest hosted CI for `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228` | Push `46730423548` (`success`, 5/5 jobs) & PR `46730445992` (`success`, 5/5 jobs) |
| Local host environment | Ubuntu 24.04 Linux (`x86_64`), Node `v20.19.5`; no local `flutter`, `dart`, `xcodebuild`, `cocoapods`, `psql`, or `docker` |

---

## 3. Exact Candidate SHA

- **PR #16 HEAD SHA:** `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228`
- **Last Code-Bearing Commit SHA:** `7376388280932636fb90993c33e0e57bd8f81aa3`
- **Diff Exported & Inspected:** `git diff 3699cd8b2c1896488929e982cb18073c3cde6985..68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228`

---

## 4. PR / Base Relationship

- `main`: `1fb9c220a4f234f3eb21d87019376b95b7635c7a` (16 migrations)
- Stacked chain `#8 (M1) -> #9 (M2) -> #10 (M3) -> #11 (M4) -> #12 (M5/S17-A) -> #13 (S17-C1) -> #14 (S17-C2) -> #15 (S17-C3 @ 3699cd8b2c1896488929e982cb18073c3cde6985) -> #16 (Wave D @ 68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228)`.
- All PRs `#6`–`#16` remain open Draft and unmerged.

---

## 5. Review Methodology

1. **Subagent Independence Attempt & Fallback Disclosure:** Four separate read-only `research` subagents were spawned across all 14 domains with only repository access, exact PR #16 diff, and adversarial scope. All 4 subagents terminated immediately with platform error `RESOURCE_EXHAUSTED (code 429): Individual quota reached`. Per Workstream A Section A1's explicit fallback procedure, the review proceeded via a deliberate fresh adversarial inspection pass treating all prior Wave D reports and green CI results as unverified claims requiring direct proof from source code.
2. **Code-Grounded Inspection:** Read complete source files (not only diff hunks) across all 5 Wave D migrations (`#27`–`#31`), earlier trigger/constraint migrations, backend services, Prisma schema, backup tool, Dashboard BFF & React components, Flutter mobile app & native iOS/Android files, CI qualification scripts, and test suites.
3. **Adversarial Scenario Tracing:** Manually traced concurrent requests, trigger/service mismatches, failure paths, edge-case date/lifecycle sequences, token replay, restore failure cleanup, and mobile lifecycle races.
4. **Strict Evidence Discipline:** Zero speculative or invented defects; every finding cites exact files, line numbers, verbatim code, and concrete reproduction steps.

---

## 6. Areas Inspected

| # | Domain | Key Files Inspected |
|---|---|---|
| 1 | Financial correctness | `finance.service.ts`, `refund.service.ts`, `purchase-acceptance.service.ts`, `purchase-funding.service.ts`, migration `#28`, `schema.prisma` |
| 2 | Membership & entitlement integrity | `membership.service.ts`, `state.ts`, `entitlement.service.ts`, migration `#27`, `schema.prisma` |
| 3 | Attendance state machine | `attendance.service.ts`, `verification-queue.tsx`, `coach.dart`, `client-workflow.service.ts`, migration `#27` |
| 4 | Booking & scheduling | `booking.service.ts`, `scheduling.service.ts`, `client-workflow.service.ts` |
| 5 | Database migrations `#27`–`#31` | All 5 `2026120112*` SQL migrations + trigger cross-checks against `#1`–`#26` |
| 6 | Database security | Migration `#31`, `studio_api` grants, `SECURITY DEFINER` functions, `search_path`, `PUBLIC` execute revokes |
| 7 | Auth & authorization | `permissions.ts`, `identity.controller.ts`, `session.service.ts`, `commands.ts`, `recovery.service.ts`, `recovery-delivery.service.ts`, `studio-throttler.guard.ts` |
| 8 | Notifications | `notification.service.ts`, `notification.controller.ts`, migration `#30`, `20261130100000_m3_notifications` |
| 9 | Backup & restore | `infra/backup/studio_backup.py`, `scripts/qualification/staging-backup-restore.mjs` |
| 10 | Mobile privacy & security | `MainActivity.kt`, `AndroidManifest.xml`, `AppDelegate.swift`, `SceneDelegate.swift`, `Info.plist`, `project.pbxproj`, `api.dart` |
| 11 | Mobile app correctness | `main.dart`, `api.dart`, `client.dart`, `client_views.dart`, `coach.dart`, `strings.dart` |
| 12 | Dashboard & BFF | `session.ts`, `api/session/[action]/route.ts`, `api/studio/v1/[...path]/route.ts`, `commercial-relay.ts`, `financial-relay.ts`, `onboarding-relay.ts`, `staff-payment-recorder.tsx`, `verification-queue.tsx` |
| 13 | Test quality & CI scripts | `s17-wave-d.integration.test.cjs`, `s17-wave-d.unit.test.cjs`, `s17-wave-d-bff.integration.test.cjs`, `api_test.dart`, `widget_test.dart`, `staging-backup-restore.mjs`, `compose-fault-injection.sh` |
| 14 | Regressions vs C1–C3 | Cross-checked against C1 session fencing, C2 bounded workers/sandbox delivery, C3 proxy trust & throttling |

---

## 7. Findings by Severity

| Severity | Count | Finding IDs |
|---|---|---|
| **CRITICAL** | **0** | None |
| **HIGH** | **3** | `ADV-01`, `ADV-02`, `ADV-03` |
| **MEDIUM** | **8** | `ADV-04`, `ADV-05`, `ADV-06`, `ADV-07`, `ADV-08`, `ADV-09`, `ADV-10`, `ADV-11` |
| **LOW** | **3** | `ADV-12`, `ADV-13`, `ADV-14` |
| **INFO** | **1** | `ADV-15` |

---

### HIGH FINDINGS

#### `ADV-01` — HIGH (Confirmed): `guard_purchase_active_duplicate()` ignores `effective_valid_through`, lacks DB-level concurrency serialization, and `PurchaseAcceptanceService` does not map trigger-raised `23505` to `409`

- **Affected Files & Lines:**
  - `apps/backend/prisma/migrations/20261201121000_s17_d2_purchase_renewals/migration.sql:12-48` (specifically line 31)
  - `apps/backend/src/purchases/purchase-acceptance.service.ts:126-132`
- **Code Evidence:**
  ```sql
  -- migration #28, lines 29-31
  m.status = 'ACTIVE'
  AND m.terminated_at IS NULL
  AND (m.valid_through IS NULL OR m.valid_through >= (clock_timestamp() AT TIME ZONE 'Asia/Riyadh')::date)
  ```
  ```ts
  // purchase-acceptance.service.ts:126-132
  }).catch(error => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
      && Array.isArray(error.meta?.target) && error.meta.target.includes('package_version_id')) {
      throw failure(409, complimentary ? 'COMPLIMENTARY_ACCEPTANCE_EXISTS' : 'POSITIVE_PRICE_ACCEPTANCE_EXISTS');
    }
    throw error;
  });
  ```
- **Reproduction / Attack Scenario:**
  1. Client has an `ACTIVE` membership whose original `valid_through` is `2026-11-30`, extended by Admin to `effective_valid_through = 2026-12-31`.
  2. On `2026-12-01`, an insert into `purchase` for `(client_id, package_version_id, type)` executes `guard_purchase_active_duplicate()`. Because `m.valid_through < 2026-12-01`, the trigger evaluates `EXISTS = false` and **permits a duplicate purchase** even though the membership is active through `2026-12-31`.
  3. Separately, two concurrent SQL transactions inserting into `purchase` for the same `(client_id, package_version_id, type)` without an external `app_user FOR UPDATE` lock both read `EXISTS = false` under `READ COMMITTED` and both commit (TOCTOU race).
  4. If the trigger raises `ERRCODE = '23505'` during a Prisma `tx.purchase.create()`, PostgreSQL does not attach column metadata `package_version_id` to a custom `RAISE EXCEPTION`, so `purchase-acceptance.service.ts:127-128` fails to match and returns HTTP `500` instead of `409`.
- **Expected Behavior:** DB trigger checks `COALESCE(m.effective_valid_through, m.valid_through) >= today_riyadh`, serializes per client via `PERFORM 1 FROM public.app_user WHERE id = NEW.client_id FOR NO KEY UPDATE` (or advisory xact lock), raises `ERRCODE = '23505'` with an explicit `CONSTRAINT` name, and `PurchaseAcceptanceService` maps trigger `23505` cleanly to `409`.
- **Actual Behavior:** Extended memberships bypass the DB duplicate guard; DB guard lacks concurrency locking; trigger-raised `23505` produces `500` through Prisma.
- **Impact:** Weakens database-enforced duplicate-purchase financial invariant for extended memberships and concurrent DB writes. *(Mitigated at the NestJS API layer only because `PurchaseAcceptanceService.record()` acquires `targetUser: clientId` `FOR UPDATE` via `Commands.run()` and checks `effectiveStatus()` in TypeScript.)*
- **Root Cause:** Migration `#28` referenced `m.valid_through` instead of `COALESCE(m.effective_valid_through, m.valid_through)` and replaced unique-index atomicity with an unlocked `IF EXISTS` trigger without updating Prisma's `catch` handler.
- **Recommended Remediation:** Add an additive migration `#32` replacing `guard_purchase_active_duplicate()` to lock `app_user` (`FOR NO KEY UPDATE`), use `COALESCE(m.effective_valid_through, m.valid_through)`, check unverified `CONFIRMED` bookings on non-cancelled sessions for `SESSION` memberships, and raise `USING ERRCODE = '23505', CONSTRAINT = 'purchase_active_duplicate'`. Update `PurchaseAcceptanceService` `catch` to map `23505`/`purchase_active_duplicate` to `409`.
- **Existing Test Coverage:** `s17-wave-d.integration.test.cjs` tests renewal after expiry/termination/exhaustion and single-threaded active duplicate rejection.
- **Missing Test Coverage:** Extended-membership (`effective_valid_through > today > valid_through`) DB-level duplicate test, concurrent renewal `Promise.all` race test, and Prisma-layer trigger-23505 → 409 mapping test.
- **Confidence Level:** Confirmed (100% verified in code).

---

#### `ADV-02` — HIGH (Confirmed): `MembershipService.change('resume')` updates all `membership_suspension` rows sharing `(membershipId, startsOn)`, crashing with HTTP 500 and permanently deadlocking resumption

- **Affected Files & Lines:**
  - `apps/backend/src/memberships/membership.service.ts:338-352`
  - `apps/backend/prisma/migrations/20261201120000_s17_d1_attendance_booking/migration.sql:67-87`
  - `apps/backend/prisma/schema.prisma:907-916`
- **Code Evidence:**
  ```ts
  // membership.service.ts:341-351
  if (hasScheduledSuspension && row.suspendedFrom) {
    await tx.membershipSuspension.updateMany({
      where: { membershipId: id, startsOn: row.suspendedFrom },
      data: { resumeOn: row.suspendedFrom },
    });
  } else if (row.suspendedFrom) {
    await tx.membershipSuspension.updateMany({
      where: { membershipId: id, startsOn: row.suspendedFrom },
      data: { resumeOn: update.resumeOn as Date },
    });
  }
  ```
  ```sql
  -- migration #27, lines 80-84
  IF OLD.resume_on IS NOT NULL THEN
    IF OLD.resume_on <= today_riyadh OR NEW.resume_on >= OLD.resume_on OR NEW.resume_on < OLD.starts_on THEN
      RAISE EXCEPTION 'immutable suspension history' USING ERRCODE = '23514';
    END IF;
  END IF;
  ```
- **Reproduction / Attack Scenario:**
  1. On `2026-12-01`, Admin schedules a suspension for `startsOn = 2026-12-10`, `resumeOn = 2026-12-20` (creates `membership_suspension` Row 1).
  2. Admin cancels that scheduled suspension via `resume` → Row 1 becomes `(starts_on = 2026-12-10, resume_on = 2026-12-10)`, and `membership.suspended_from = NULL`.
  3. Admin later schedules a new suspension starting on the same date `2026-12-10`, `resumeOn = 2026-12-25` (creates Row 2; `membership_suspension` index is non-unique).
  4. Admin calls `resume` again. `updateMany({ where: { membershipId: id, startsOn: '2026-12-10' } })` updates **both Row 1 and Row 2**. On Row 1, `OLD.resume_on = 2026-12-10` and `NEW.resume_on = 2026-12-10` → `NEW.resume_on >= OLD.resume_on` fires in `guard_suspension_history()` → **HTTP 500**.
  5. Same failure occurs on same-day suspend (`startsOn = today`) → resume (`resumeOn = today`) → suspend (`startsOn = today`) → resume!
- **Expected Behavior:** Only the currently active/scheduled suspension row (matching `resumeOn: row.resumeOn`, or the latest row by `id` where `resumeOn IS NULL OR resumeOn > today` and `resumeOn > startsOn`) is updated.
- **Actual Behavior:** `updateMany` targets all historical rows with the same `startsOn`, causing `guard_suspension_history()` to abort the transaction with HTTP `500` and permanently preventing resumption through the API.
- **Impact:** Permanent membership lifecycle deadlock on a legitimate administrative retry workflow (cancel/re-schedule or same-day re-suspend).
- **Root Cause:** `membership.service.ts` filters `membershipSuspension.updateMany` only by `{ membershipId, startsOn }` without scoping to the active/open row (`resumeOn: row.resumeOn`, or filtering `resumeOn > startsOn` / targeting the single open row ID).
- **Recommended Remediation:** Scope the update in `membership.service.ts:342-350` strictly to the single active/scheduled row matching `{ membershipId: id, startsOn: row.suspendedFrom, resumeOn: row.resumeOn }` (or fetch the single matching row `findFirst({ where: { membershipId: id, startsOn: row.suspendedFrom, OR: [{ resumeOn: null }, { resumeOn: { gt: row.suspendedFrom } }] } })` and update by `id`).
- **Existing Test Coverage:** `s17-wave-d.integration.test.cjs` tests single scheduled-suspension cancel and single fixed-end early resume.
- **Missing Test Coverage:** Re-suspending on the same `startsOn` date after cancelling/resuming, followed by a second `resume`.
- **Confidence Level:** Confirmed (100% verified in code).

---

#### `ADV-03` — HIGH (Confirmed): `serviceEligibility()` unconditionally rejects terminated memberships even for sessions served BEFORE `terminatedAt`, permanently stranding attendance verifications

- **Affected Files & Lines:**
  - `apps/backend/src/entitlements/entitlement.service.ts:41-46`
  - `apps/backend/src/memberships/state.ts:53-69` (line 59)
  - `apps/backend/src/memberships/membership.service.ts:315-329`
- **Code Evidence:**
  ```ts
  // entitlement.service.ts:41-46
  export function serviceEligibility(
    m: EntitlementMembership,
    s: { startsAt: Date; endsAt: Date; sessionTypeId: string },
    _now: Date,
  ) {
    if (m.terminatedAt) return 'MEMBERSHIP_TERMINATED';
  ```
  ```ts
  // memberships/state.ts:59
  return (
    (!m.terminatedAt || endsAt <= m.terminatedAt) &&
    !suspensionOverlaps(m, startsAt, endsAt) &&
  ```
- **Reproduction / Attack Scenario:**
  1. Client has an active `SESSION` membership and attends a session `10:00–11:00`.
  2. Coach submits `ATTENDED` at `11:05`.
  3. Admin terminates the membership at `12:00` — `MembershipService.change('terminate')` allows this because line 319 only blocks termination for future confirmed bookings (`s.ends_at > now`).
  4. At `12:05`, Admin attempts to verify the legitimately served `10:00–11:00` attendance.
  5. `AttendanceService.verify()` calls `serviceEligibility(membership, fullSession, now)` which hits line 46 (`if (m.terminatedAt) return 'MEMBERSHIP_TERMINATED'`) and rejects with `409 MEMBERSHIP_TERMINATED`, even though `fullSession.endsAt <= m.terminatedAt` and `lifecycleCovers()` would allow it!
- **Expected Behavior:** Either (a) `serviceEligibility()` checks `if (m.terminatedAt && s.endsAt > m.terminatedAt) return 'MEMBERSHIP_TERMINATED'` (consistent with `lifecycleCovers()` and F-07 served-interval eligibility), OR (b) `MembershipService.change('terminate')` blocks termination while unverified past attendance submissions exist.
- **Actual Behavior:** Termination succeeds while past unverified attendance exists, and verification then permanently fails with `409 MEMBERSHIP_TERMINATED`, stranding the verification record and skipping entitlement consumption.
- **Impact:** Broken attendance/entitlement reconciliation and permanently stranded verification queue items.
- **Root Cause:** F-07 moved validity-window and suspension checks in `serviceEligibility()` to the served interval, but left line 46's `if (m.terminatedAt)` unconditional check untouched.
- **Recommended Remediation:** Change `entitlement.service.ts:46` to `if (m.terminatedAt && s.endsAt > m.terminatedAt) return 'MEMBERSHIP_TERMINATED';` (matching `state.ts:59`), and verify DB trigger compatibility when verifying attendance on a terminated membership for a pre-termination session.
- **Existing Test Coverage:** `s17-wave-d.integration.test.cjs` tests Day N+1 verification after expiry and after post-session suspension, but NOT after post-session termination.
- **Missing Test Coverage:** Delayed verification of a session served prior to `membership.terminatedAt`, and rejection of a session ending after `membership.terminatedAt`.
- **Confidence Level:** Confirmed (100% verified in code).

---

### MEDIUM FINDINGS

#### `ADV-04` — MEDIUM (Confirmed): Admin Verification Queue omits `outcome`, falsely blocks `NO_SHOW`/`RETRACTED` verifications as ineligible, and Coach mobile UI cannot submit `NO_SHOW`/`RETRACTED`
- **Files:** `apps/backend/src/attendance/attendance.service.ts:713-750`, `apps/dashboard/app/attendance/verification-queue.tsx:168-228`, `apps/mobile/lib/coach.dart:584-654, 809-831`.
- **Evidence:** `AttendanceService.queue()` omits `outcome: r.outcome`, computes `ineligibleReason` without checking `r.outcome === 'RETRACTED'` (which bypasses `serviceEligibility` in `verify()` line 594) and applies `balance < 1 ? 'INSUFFICIENT_ENTITLEMENT'` even when `r.outcome !== 'ATTENDED'` (0-debit). `verification-queue.tsx:199` disables Verify whenever `!!r.ineligibleReason` and hardcodes `"Verify ATTENDED ... consumes one session"`. `coach.dart:824` and `650` hardcode `'outcome': 'ATTENDED'` with no selector for `NO_SHOW` or `RETRACTED`.
- **Impact:** Operational Admin UI cannot verify 0-balance `NO_SHOW` or `RETRACTED` submissions; Admins cannot see which outcome they are verifying in the queue; Coaches cannot submit `NO_SHOW`/`RETRACTED` from the mobile app.
- **Remediation:** Return `outcome: r.outcome` in `queue()`; skip `serviceEligibility` for `RETRACTED` and skip `balance < 1` check when `r.outcome !== 'ATTENDED'`; display `outcome` and accurate debit messaging in `verification-queue.tsx`; add outcome selector (`ATTENDED`/`NO_SHOW`, plus `RETRACTED` on reaffirm) in `coach.dart`.
- **Confidence Level:** Confirmed.

#### `ADV-05` — MEDIUM (Confirmed): `ClientWorkflows.ownBookings()` reports `attendanceStatus: 'VERIFIED'` identically for `ATTENDED`, `NO_SHOW`, and `RETRACTED`
- **Files:** `apps/backend/src/client-workflows/client-workflow.service.ts:124-138`, `apps/mobile/lib/client.dart:683-702`.
- **Evidence:** `ownBookings()` selects only `verification: { select: { verifiedAt: true } }` and maps `attendanceStatus: verification ? 'VERIFIED' : 'NOT_VERIFIED'`.
- **Impact:** A client verified as `NO_SHOW` or `RETRACTED` sees `"Verified"` / `"معتمد"` indistinguishable from `"Attended"`.
- **Remediation:** Include `verification: { select: { verifiedAt: true, revision: { select: { outcome: true } } } }` and surface `attendanceOutcome` (and localized label in `client.dart` using existing `strings.dart` keys `ATTENDED`/`NO_SHOW`/`RETRACTED`).
- **Confidence Level:** Confirmed.

#### `ADV-06` — MEDIUM (Confirmed): Cancelling a reschedule target session silently drops the client's rejection notification
- **Files:** `apps/backend/src/scheduling/scheduling.service.ts:155-186`, `apps/backend/prisma/migrations/20261201123000_s17_d4_notifications/migration.sql:26-32, 118-144`.
- **Evidence:** `SchedulingService.cancel(sessionB)` rejects open `BookingChangeRequest` rows where `targetSessionId = sessionB` with `scheduledSessionCancelled: true`. `notification_enqueue()` suppresses `BOOKING_CHANGE_DECIDED` whenever `scheduledSessionCancelled = 'true'` and only notifies clients with a `booking` on `sessionB` — excluding the client booked on `sessionA` whose reschedule request to `sessionB` was auto-rejected.
- **Impact:** Client's reschedule request is silently rejected with zero in-app or email notification.
- **Remediation:** Set `scheduledSessionCancelled: true` only when `change.source.scheduledSessionId === sessionId` (where the client already gets the `SCHEDULED_SESSION_CANCELLED` booking alert); omit that flag for `targetSessionId === sessionId` requests so `BOOKING_CHANGE_DECIDED` notifies the client.
- **Confidence Level:** Confirmed.

#### `ADV-07` — MEDIUM (Confirmed): `studio_backup.py restore --keep-target` leaks an unsanitized, unverified database if restore/verification/sanitization fails partway through
- **Files:** `infra/backup/studio_backup.py:301-369` (specifically line 364: `if created and not keep_target:`).
- **Evidence:** If `CREATE DATABASE` succeeds and a subsequent step (`pg_restore`, count parity, ledger parity, ACL check, or `sanitize_restored_database()`) raises an exception while `--keep-target` is set, the `finally:` block skips `DROP DATABASE`.
- **Impact:** Leaves a corrupted or unsanitized database (containing live unrevoked `auth_session` rows and active outbox/delivery ciphertexts) on PostgreSQL.
- **Remediation:** Track `verified_ok = False`, set `verified_ok = True` only right before `return result`, and drop the DB in `finally:` whenever `created and (not keep_target or not verified_ok)`.
- **Confidence Level:** Confirmed.

#### `ADV-08` — MEDIUM (Confirmed): `sanitize_restored_database()` does not consume unconsumed `auth_token` rows (`PASSWORD_RESET`, `EMAIL_VERIFICATION`, `REFRESH`)
- **Files:** `infra/backup/studio_backup.py:176-191`, `apps/backend/prisma/schema.prisma:287-303`.
- **Evidence:** `sanitize_restored_database()` revokes `auth_session` and clears `onboarding_delivery` / `recovery_delivery` ciphertexts, but never updates `public.auth_token SET consumed_at = clock_timestamp() WHERE consumed_at IS NULL`.
- **Impact:** Pre-backup `PASSWORD_RESET` tokens (which have `session_id IS NULL`) remain usable in a restored staging DB until expiry if an operator or test runner still possesses the link.
- **Remediation:** Add `t AS (UPDATE public.auth_token SET consumed_at = clock_timestamp() WHERE consumed_at IS NULL RETURNING 1)` to `sanitize_restored_database()` and assert `0` unconsumed tokens in Gate 2.
- **Confidence Level:** Confirmed.

#### `ADV-09` — MEDIUM (Confirmed): `StaffPaymentRecorder` permanently caches `intent.current` across deterministic 4xx errors and form edits
- **Files:** `apps/dashboard/app/commercial/staff-payment-recorder.tsx:15, 24-55`.
- **Evidence:** `intent.current` is created on the first submit and only cleared on success (line 41). Editing form fields or receiving a `400`/`403`/`404`/`409` error leaves `intent.current` bound to the old invalid payload and old idempotency key.
- **Impact:** Staff cannot correct a typo in `clientId` or `amount` and resubmit without reloading the browser page.
- **Remediation:** Clear `intent.current = null` on any form input change and on deterministic non-retryable `CatalogError` responses (`status < 500` except `429`).
- **Confidence Level:** Confirmed.

#### `ADV-10` — MEDIUM (Confirmed): Mobile lifecycle resume races `restore()` after offline cold start, ignores updated `_LoginState.initialError`, and does not refresh stale data on `revalidateSession()`
- **Files:** `apps/mobile/lib/main.dart:99-120, 224-228`, `apps/mobile/lib/api.dart:296-313`.
- **Evidence:** `StudioApp.restore()` never sets `restoring = true`, so repeated `resumed` events while `error == SERVER_UNAVAILABLE` launch concurrent `restore()` calls (and can race a manual login attempt). `_LoginState` copies `widget.initialError` only in `initState()`, never `didUpdateWidget()`. `revalidateSession()` only refetches `/me`, leaving pre-background membership/booking widgets displaying stale cached data until manual refresh.
- **Impact:** Confusing login/resume race after offline cold start and stale membership/booking balances after foreground resume.
- **Remediation:** Guard `restore()` with an in-flight flag (`if (restoring) return; setState(() => restoring = true);`), update `_LoginState.didUpdateWidget()`, and expose a `sessionRevalidated` counter/event on `StudioApi` (or trigger `revision++` in `ClientHome`/`CoachHome`) when `revalidateSession()` succeeds.
- **Confidence Level:** Confirmed.

#### `ADV-11` — MEDIUM (Confirmed): Narrowed `studio_api` column `UPDATE` grants on `auth_session`, `auth_token`, `staff_grant`, and `idempotency_key` lack monotonic `BEFORE UPDATE` triggers
- **Files:** `apps/backend/prisma/migrations/20261201124000_s17_d6_database_hardening/migration.sql:4-8`.
- **Evidence:** No `BEFORE UPDATE` triggers exist on `auth_session`, `auth_token`, `staff_grant`, or `idempotency_key`. While column grants block mutating `user_id`/`digest`/`expires_at`, a compromised `studio_api` role can still execute `UPDATE auth_session SET revoked_at = NULL`, `UPDATE auth_token SET consumed_at = NULL`, or overwrite an already-populated `idempotency_key.result_status`.
- **Impact:** Defense-in-depth gap if `studio_api` SQL injection or credential compromise ever occurs.
- **Remediation:** Add `BEFORE UPDATE` immutability triggers enforcing `OLD.revoked_at IS NULL` on `auth_session`, `OLD.consumed_at IS NULL` on `auth_token`, and `OLD.result_status IS NULL` on `idempotency_key`.
- **Confidence Level:** Confirmed.

---

### LOW & INFO FINDINGS

#### `ADV-12` — LOW (Confirmed): Legacy dormant `staff_grant` rows remain visible in `GET /me` and cannot be revoked via `PUT /staff-grants/:id/:permission`
- **Files:** `apps/backend/src/identity/permissions.ts:61-66`, `apps/backend/src/identity/identity.controller.ts:79-81, 128-129`.
- **Evidence:** `hasAction()` correctly blocks all dormant permissions at runtime (zero privilege escalation), but `GET /me` returns all `user.grants` unfiltered and `PUT /staff-grants/:id/:permission` rejects `{ enabled: false }` on dormant grants with `400 INVALID_STAFF_PERMISSION`.
- **Remediation:** Filter `GET /me` `permissions` to effective `staffPermissions` values and optionally allow `enabled: false` revocation of legacy dormant rows (or revoke legacy dormant grants in a migration).

#### `ADV-13` — LOW (Confirmed): Opt-in `X-Studio-Actor` fencing on legacy BFF routes and missing `forwardedFor` on `/api/studio/v1/*` relays
- **Files:** `apps/dashboard/app/api/studio/v1/[...path]/route.ts:105-109`, `apps/dashboard/lib/commercial-relay.ts:67`, `apps/dashboard/lib/session.ts:71-81`.
- **Evidence:** `route.ts:105` and `commercial-relay.ts:67` only enforce actor match when `x-studio-actor` header is present (unlike `financial-relay.ts:224` which requires it unconditionally). Non-session relays omit `forwardedFor`, mitigated for valid JWTs by `StudioThrottlerGuard` (`user:<uuid>`), but invalid/expired JWT requests through `/api/studio/v1/*` share the Dashboard container IP bucket.
- **Remediation:** Require `X-Studio-Actor` on all Dashboard write relays after verifying all UI workspaces send it, and pass `forwardedClientIp(request)` in `api()`/`resolveIdentity()` across all relays.

#### `ADV-14` — LOW (Confirmed): Minor UX & audit consistency gaps
- **Files:** `apps/mobile/lib/main.dart:361-376`, `apps/mobile/lib/client_views.dart:150-302`, `apps/backend/src/notifications/notification.service.ts:295-303`.
- **Evidence:** Mobile recovery button sends blank/invalid email without client-side check and shows `"Recovery request recorded"` on `202`; mobile `ClientDetailPage` shows `allocations` without `settlementAdjustments`; `Notifications.dismiss()` logs `action: 'NOTIFICATION_REPLAYED'` instead of a dedicated `NOTIFICATION_DISMISSED` audit action.
- **Remediation:** Validate email before `requestRecovery()`; render `settlementAdjustments` in mobile purchase detail; consider adding `NOTIFICATION_DISMISSED` enum value if audit reporting distinguishes replay vs dismiss.

#### `ADV-15` — INFO (Observed): In-memory archive buffering in `studio_backup.py` & iOS `AppDelegate` Keychain wipe scope
- **Files:** `infra/backup/studio_backup.py:246, 266, 299`, `apps/mobile/ios/Runner/AppDelegate.swift:17-24`.
- **Observation:** `studio_backup.py` buffers full archive/plaintext in RAM (acceptable for studio-scale staging DBs, but should stream if DB dumps grow >500 MB). `AppDelegate.clearKeychainOnFreshInstall()` deletes all `kSecClassGenericPassword` items whenever `UserDefaults` lacks `com.strengthstudio.installInitialized.v1` (effective for fresh installs; note that encrypted iTunes/iCloud backups restoring `UserDefaults` without Keychain or vice versa can behave subtly on physical hardware and must be verified during S16 physical iOS QA).

---

## 8. Findings by Subsystem

| Subsystem | Findings | Highest Severity |
|---|---|---|
| Purchases & Renewals / DB Trigger `#28` | `ADV-01` | **HIGH** |
| Membership Lifecycle / Suspensions / DB Trigger `#27` | `ADV-02` | **HIGH** |
| Entitlements & Attendance Verification | `ADV-03`, `ADV-04`, `ADV-05` | **HIGH** |
| Scheduling & Notifications | `ADV-06`, `ADV-14` | **MEDIUM** |
| Backup & Sanitized Restore | `ADV-07`, `ADV-08`, `ADV-15` | **MEDIUM** |
| Database Privileges & Hardening (`#31`) | `ADV-11` | **MEDIUM** |
| Dashboard & BFF | `ADV-04`, `ADV-09`, `ADV-13` | **MEDIUM** |
| Mobile App & Native Privacy | `ADV-04`, `ADV-05`, `ADV-10`, `ADV-14`, `ADV-15` | **MEDIUM** |
| Identity, Auth & Recovery (`#29`) | `ADV-12` | **LOW** |

---

## 9. Test-Quality Assessment

Automated test counts (`448/448`, `0` skipped) provide strong regression coverage for the happy paths and specific bug fixes Wave D implemented, **but failed to catch all 3 HIGH and 8 MEDIUM findings** because of missing negative/boundary/multi-cycle scenarios.

### Test-Quality Matrix (Critical Business Invariants)

| Invariant | Existing Test | Test Strength | Missing Scenario |
|---|---|---|---|
| Active/pending duplicate purchase prevention + repeat renewals (`F-11`) | `s17-wave-d.integration.test.cjs` (lines 532–728) | **Moderate** — tests expired/terminated/exhausted renewals and single active duplicate | Extended membership (`effective_valid_through > today > valid_through`) DB trigger check; concurrent `Promise.all` renewal race; Prisma mapping of trigger `23505` → `409` (`ADV-01`) |
| Membership suspension history & early resume (`F-18`) | `s17-wave-d.integration.test.cjs` (lines 775–988) | **Moderate** — tests single scheduled cancel & single fixed-end early resume | Re-suspending on the same `startsOn` after early resume/cancel, then resuming again (`ADV-02`) |
| Served-interval attendance eligibility (`F-07`) | `s17-wave-d.integration.test.cjs` (lines 465–530) | **Moderate** — covers Day N+1 after expiry and post-session suspension | Day N+1 verification after post-session **termination** (`ADV-03`) |
| `NO_SHOW` / `RETRACTED` 0-debit attendance workflow (`F-14`) | `s17-wave-d.integration.test.cjs` (lines 246–463), `s17-wave-d.unit.test.cjs` | **Moderate (API) / Weak (Queue & UI)** — tests `verify()` directly, not `queue()` with 0-balance `NO_SHOW`/`RETRACTED` | `GET /attendance/verification-queue` returning `outcome` & `ineligibleReason: null` for 0-balance `NO_SHOW`/`RETRACTED`; Client `ownBookings()` displaying distinct outcome (`ADV-04`, `ADV-05`) |
| Session cancel notification cascade (`F-13`, `F-18`) | `s17-wave-d.integration.test.cjs` (lines 775–988) | **Moderate** — tests cancelling the source session | Cancelling the **target** session of a `RESCHEDULE` request and verifying the requesting Client receives a notification (`ADV-06`) |
| Operational staging backup & sanitized restore (`F-15`) | `infra/backup/test_studio_backup.py` (7 unit tests) + Gate 2 `staging-backup-restore.mjs` | **Strong (happy path + tamper)** — tests live PG17 boot | Failed `--keep-target` restore cleanup (`ADV-07`); unconsumed `PASSWORD_RESET` `auth_token` sanitization (`ADV-08`) |
| Staff payment recording via BFF (`F-10`) | `s17-wave-d-bff.integration.test.cjs` (lines 320–388) | **Strong (BFF auth)** / **Missing (UI retry)** | `StaffPaymentRecorder` recovery after 4xx error and form edit (`ADV-09`) |
| Mobile session fencing, offline cold start & resume (`F-01`, `F-05`, `F-19`) | `apps/mobile/test/api_test.dart` (24 unit tests) + `widget_test.dart` | **Strong (API state machine)** / **Weak (widget lifecycle)** | Duplicate `didChangeAppLifecycleState(resumed)` calls after offline cold start; `_LoginState` error update; data refresh on foreground resume (`ADV-10`); physical iOS/Android hardware checks |
| DB privilege narrowing (`F-16`) | `s17-wave-d.integration.test.cjs` (lines 990–1049) | **Moderate** — tests blocked non-mutable columns | Attempting `UPDATE auth_session SET revoked_at = NULL` and `UPDATE auth_token SET consumed_at = NULL` as `studio_api` (`ADV-11`) |

---

## 10. Regression Analysis

Compared against S17-C1 (`d546467`), S17-C2 (`3bbcd09`), and S17-C3 (`3699cd8`):
- **S17-C1 Auth & Session Fencing:** No regressions found. `_refreshEpoch`, expired-JWT logout fallback, failed `/me` rollback, and 3xx redirect rejection remain intact and tested.
- **S17-C2 Bounded Notification Workers & Sandbox Delivery:** No regressions found. `SUPPRESSED` default for disabled `EMAIL` rows reduces `PAUSED` queue bloat; sandbox email claim/delivery paths remain properly bounded.
- **S17-C3 Proxy Trust, Throttling & Staging Packaging:** No regressions found. `StudioThrottlerGuard` identity-vs-IP tracking and `compose.staging.yml` static IPs (`/32` trusted proxies) remain intact.
- **Wave D Self-Introduced Regressions:** `ADV-01` (dropping unique index in `#28` introduced `effective_valid_through` bypass & unlocked DB trigger), `ADV-02` (Wave D early-resume `updateMany` interacts with `#27` `guard_suspension_history()` to deadlock repeat same-date suspensions), and `ADV-06` (Wave D `scheduledSessionCancelled: true` suppression inadvertently silenced target-session reschedule rejections).

---

## 11. Security Assessment

- **Authentication & Recovery (`F-12`, `#29`):** Strong. `recovery_complete_password()` validates `$argon2id$%` prefix, `auth_token` proof (`purpose = 'PASSWORD_RESET'`, `session_id IS NULL`, `consumed_at IS NOT NULL`, `expires_at > clock_timestamp()`), `account_state = 'ACTIVE'`, `email_verified_at IS NOT NULL`, and `password_hash IS NOT NULL`. Both `RecoveryService.complete()` and `Sessions.refresh()` serialize under `lockIdentity(..., exclusiveSession/revokeTargetSessions)`. No recovery token replay or disabled-user takeover path found.
- **Authorization & RBAC (`F-10`, `F-17`):** Strong at enforcement layer. `hasAction()` strictly denies all dormant Staff grants (`ADV-12` is visibility/cleanup only). Staff `payment.record` is properly bounded to unverified receipt creation; verification/authorization/allocation remain Admin-only.
- **Database Security (`F-16`, `#31`):** Improved via column-level `UPDATE` grants, `guard_staff_profile_role()`, `guard_notification_outbox_immutable()`, `search_path` hardening, and `REVOKE ALL FROM PUBLIC`. Residual defense-in-depth gap: monotonic `BEFORE UPDATE` triggers on `auth_session`/`auth_token`/`idempotency_key` (`ADV-11`).
- **Backup & Restore (`F-15`):** Strong cryptographic primitives (AES-256-GCM + AAD + HMAC-SHA256 manifest MAC + in-memory authentication before DB creation + strict regex DB validation preventing SQL/command injection). Residual gaps: failed `--keep-target` DB cleanup (`ADV-07`) and `auth_token` consumption during sanitization (`ADV-08`).

---

## 12. Financial Correctness Assessment

- **Non-Blocking MVCC Finance Reads (`F-08`):** Verified safe. Read-only `FinanceService.list/detail/history` avoid `FOR UPDATE`/`FOR SHARE` lock contention and respect `studio_api`'s `SELECT, INSERT` privileges on `purchase`, while write operations (`schedule`, `reviseDue`, `RefundService`, `CorrectionService`) continue to acquire exclusive locks (`lock_purchase_for_activation`, `lock_installment`, `lockPaymentSource`, `lock_finance_record`).
- **Refund Preservation (`F-09`):** `financial-relay.ts` preserves `state` in `safe` allowlist (`line 97`), resolving F-09 cleanly.
- **Repeat Renewals (`F-11`):** Application layer enforces active/pending duplicate check under `targetUser` `FOR UPDATE` lock; DB trigger has confirmed `HIGH` bug `ADV-01` (`effective_valid_through` omission + unlocked check + `P2002` catch mismatch).
- **Staff Payment Recording (`F-10`):** Backend & BFF enforce `payment.record` correctly; Dashboard UI `StaffPaymentRecorder` has `MEDIUM` stale-intent bug `ADV-09`.

---

## 13. Entitlement & Attendance Assessment

### Explicit Attendance State-Transition Table

| Current State | Actor / Action | Guards Enforced | Next State | Debit / Ledger Effect | Identified Defect / Ambiguity |
|---|---|---|---|---|---|
| `UNSUBMITTED` (rev 0, `CONFIRMED`) | Coach `POST /submit` (`ATTENDED` or `NO_SHOW`) | `attendanceEnabled`, `!cancelledAt`, `now >= startsAt`, `booking.status == CONFIRMED`, `expectedScheduleRevision`, `expectedRevision == 0` | `PENDING_REVIEW` (rev 1) | `0` | Coach mobile UI (`coach.dart`) hardcodes `ATTENDED` only (`ADV-04`) |
| `PENDING_REVIEW` (rev N) | Admin `POST /return` | `attendanceEnabled`, `!cancelledAt`, `!reviewDecision`, `!verification`, `reason` required | `RETURNED` (rev N) | `0` | Valid |
| `RETURNED` (rev N) | Coach `POST /reaffirm` (`ATTENDED`, `NO_SHOW`, or `RETRACTED`) | `attendanceEnabled`, `reviewedReturnId` matches latest `RETURNED` decision, `!verification` | `PENDING_REVIEW` (rev N+1) | `0` | Coach mobile UI hardcodes `ATTENDED` only (`ADV-04`) |
| `PENDING_REVIEW` (rev N, `ATTENDED`) | Admin `POST /verify` | `attendanceEnabled`, served-attribution match, `serviceEligibility()`, `INITIAL_GRANT` exists, `unitBalance >= 1` (SESSION) | `VERIFIED` (immutable) | `-1` unit (SESSION) or `0` (TIME), atomic via `verification_requires_debit()` | **HIGH `ADV-03`**: fails with `MEMBERSHIP_TERMINATED` if terminated after session ended |
| `PENDING_REVIEW` (rev N, `NO_SHOW`) | Admin `POST /verify` | `attendanceEnabled`, served-attribution match, `serviceEligibility()`, **0 debit** | `VERIFIED` (immutable) | `0` (enforced by `#27` trigger) | **MEDIUM `ADV-04`**: `queue()` omits `outcome` & falsely blocks 0-balance `NO_SHOW`; **MEDIUM `ADV-05`**: client sees generic `VERIFIED` |
| `PENDING_REVIEW` (rev N, `RETRACTED`) | Admin `POST /verify` | `attendanceEnabled`, served-attribution match, **skips `serviceEligibility()`**, **0 debit** | `VERIFIED` (immutable) | `0` (enforced by `#27` trigger) | **MEDIUM `ADV-04`**: `queue()` falsely runs `serviceEligibility` & `balance < 1`, disabling UI Verify; **MEDIUM `ADV-05`**: client sees generic `VERIFIED` |
| `PENDING_REVIEW` or `RETURNED` | Admin `booking.cancel` | `!booking.verification` | Booking `CANCELLED`; excluded from `queue()` (`v.id IS NOT NULL OR b.status='CONFIRMED'`) | `0` | Valid (O-09-E preserves evidence, blocks new transitions) |
| `VERIFIED` (any outcome) | Admin `booking.cancel` | Blocked in `BookingService.decide()` (`409 BOOKING_ATTENDANCE_VERIFIED`) **and** DB trigger `guard_verified_booking_cancel()` (`23514`) | Forbidden | None | Valid |
| `VERIFIED` (any outcome) | Coach/Admin `return` / `reaffirm` / `verify` | Blocked by `revision.verification != null` (`409 ATTENDANCE_STATE_CONFLICT`) + `UNIQUE(booking_id)` on `attendance_verification` | Forbidden | None | Post-verification correction requires separate Admin `entitlement.reverse` / `entitlement.adjust` |

---

## 14. Database Migration Assessment (`#27`–`#31`)

| Migration | Ordering & Safety | Issues Identified |
|---|---|---|
| `#27` `20261201120000_s17_d1_attendance_booking` | `ALTER TYPE ... ADD VALUE IF NOT EXISTS` placed outside explicit `BEGIN/COMMIT` (correct for PG transaction semantics); additive & preserves history | `guard_suspension_history()` interacts with `membership.service.ts` unscoped `updateMany` to deadlock same-`startsOn` re-suspensions (`ADV-02`). |
| `#28` `20261201121000_s17_d2_purchase_renewals` | Transactional `BEGIN/COMMIT`, drops static unique indexes, adds supporting index + trigger | **HIGH `ADV-01`**: checks `m.valid_through` instead of `COALESCE(m.effective_valid_through, m.valid_through)`, lacks `app_user` row lock for concurrent inserts, and `23505` lacks constraint name/Prisma mapping. |
| `#29` `20261201122000_s17_d3_staff_coach_recovery` | Clean `CREATE OR REPLACE FUNCTION`, `SET search_path = pg_catalog`, `REVOKE FROM PUBLIC`, `GRANT EXECUTE TO studio_api` | None. |
| `#30` `20261201123000_s17_d4_notifications` | Clean `CREATE OR REPLACE FUNCTION`, `SET search_path = pg_catalog`, `REVOKE FROM PUBLIC` | **MEDIUM `ADV-06`**: suppresses `BOOKING_CHANGE_DECIDED` for cancelled reschedule target sessions without notifying the requester. |
| `#31` `20261201124000_s17_d6_database_hardening` | Transactional `BEGIN/COMMIT`, safe dynamic constraint drop + strict replacement, 9 FK indexes + 3 chronological feed indexes, `search_path` + `REVOKE FROM PUBLIC` | **MEDIUM `ADV-11`**: narrowed column `UPDATE` grants lack monotonic `BEFORE UPDATE` triggers; note non-concurrent `CREATE INDEX` acquires `SHARE` lock during migration window (acceptable for planned staging downtime, note for future large live DBs). |

---

## 15. Backup / Restore Assessment

- Verified `infra/backup/studio_backup.py` and `scripts/qualification/staging-backup-restore.mjs`.
- Strong: AES-256-GCM with AAD, HMAC-SHA256 manifest verification, in-memory full authentication before creating target DB, strict staging scope/DB/host validation refusing production-like names, count + ledger + append-only ACL post-restore checks, zero credential leakage in exceptions.
- Confirmed defects: `ADV-07` (`--keep-target` fails to drop partial/unsanitized DB on error) and `ADV-08` (`sanitize_restored_database()` does not consume unconsumed `auth_token` rows).

---

## 16. Mobile Privacy Assessment

- **Android `FLAG_SECURE`:** Confirmed properly set in `MainActivity.kt:10` before/during `onCreate`, and `android:allowBackup="false"` confirmed in `AndroidManifest.xml:4`.
- **iOS Privacy Blur (`SceneDelegate.swift`):** Confirmed properly wired! `Info.plist:34-54` defines `UIApplicationSceneManifest` with `UISceneDelegateClassName = $(PRODUCT_MODULE_NAME).SceneDelegate`; `SceneDelegate.swift` adds full-window `UIVisualEffectView(.systemMaterial)` on `sceneWillResignActive` and removes it on `sceneDidBecomeActive`, complementing Flutter's `Offstage` + `StudioTokens.ink` cover in `main.dart:138-150`.
- **iOS Keychain Fresh-Install Cleanup (`AppDelegate.swift`):** Confirmed wired in `didFinishLaunchingWithOptions` (`kSecClassGenericPassword` wipe gated by `UserDefaults` sentinel).
- **Secure Storage & Session Isolation (`api.dart`):** Refresh token only in `flutter_secure_storage`; access token memory-only; `login()` revokes prior session; `_refreshEpoch` prevents stale rotation cross-contamination; `MaterialApp(key: ValueKey('actorId:role'))` forces full widget tree rebuild on account switch.
- **Physical Hardware Verification:** **`NOT PERFORMED`** — all native iOS/Android privacy behavior is verified by static inspection and simulator/APK compilation only, not on a physical iPhone or Android handset.

---

## 17. Test Evidence

Verified live hosted CI runs for exact candidate `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228`:
- Push Run `46730423548` (`https://github.com/Strength-studio/strength-studio-backend/actions/runs/46730423548`): **5/5 jobs `success`** (`verify`, `staging-assets`, `c4-requalification`, `mobile`, `ios-compile`).
- PR Run `46730445992` (`https://github.com/Strength-studio/strength-studio-backend/actions/runs/46730445992`): **5/5 jobs `success`**.
- Local test execution on this Linux host: **None possible** (no local `flutter`, `xcodebuild`, `psql`, `docker`, or `pnpm` installed; Node `v20.19.5` only). All findings above were proven directly from source code and SQL definitions.

---

## 18. Limitations

- Independent read-only subagent pool failed with `RESOURCE_EXHAUSTED (429)`; review executed via a single-agent fresh adversarial pass (explicitly disclosed per Section A1).
- No local PostgreSQL 17, Docker, Flutter, or macOS/Xcode toolchain on this Linux host to run newly authored reproducer tests live; reproducers are proven deterministically by code/SQL inspection.
- Physical iOS and Android hardware QA (`58` S16 cases) remains `NOT PERFORMED`.

---

## 19. Unreviewed Areas

- Visual/pixel-level inspection of all Dashboard CSS stylesheets and historical M1–M3 static documentation files outside the PR #16 diff.
- Third-party transitive npm / Dart / Swift package dependency CVEs (no online vulnerability scanner executed).
- Hostinger VPS, DNS, TLS certificates, SMTP providers, and Apple Developer / App Store Connect portal configuration (all strictly outside authorization boundaries).

---

## 20. Final Verdict & Workstream A Gate 1 Decision

- **Independent Adversarial Review Verdict:** **`FAIL`**
- **Workstream A Gate 1 Decision:** **`STOP` distributable Owner iPhone Preview build** from candidate `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228`.
  - **Rationale:** Three confirmed **HIGH** findings (`ADV-01`, `ADV-02`, `ADV-03`) directly affect Membership, Entitlement, Attendance, and Financial DB invariants. Per Gate 1 rules, a candidate with unresolved HIGH defects affecting core business correctness must NOT be packaged for distribution.
  - **Scope Note:** Non-executable Owner Preview documentation, iOS setup inspection, installation guide, owner testing checklist, and feedback template are prepared in `docs/owner-preview/` with status **`NOT READY — BLOCKERS REMAIN`** so they are immediately ready once the remediation pass below completes.

---

## 21. Required Remediation Plan Before Owner Preview & Re-Qualification

### Priority 0 — Mandatory Blockers (`ADV-01`, `ADV-02`, `ADV-03`)
1. **Additive Migration `#32` (`ADV-01`, `ADV-11`):**
   - Update `guard_purchase_active_duplicate()` to acquire `PERFORM 1 FROM public.app_user WHERE id = NEW.client_id FOR NO KEY UPDATE`, check `COALESCE(m.effective_valid_through, m.valid_through) >= (clock_timestamp() AT TIME ZONE 'Asia/Riyadh')::date`, check unverified `CONFIRMED` non-cancelled bookings on `SESSION` memberships, and raise `USING ERRCODE = '23505', CONSTRAINT = 'purchase_active_duplicate'`.
   - Update `PurchaseAcceptanceService.record()` `catch` to map `purchase_active_duplicate` / `23505` to `409`.
   - Add monotonic `BEFORE UPDATE` triggers on `auth_session`, `auth_token`, and `idempotency_key` (`ADV-11`).
2. **Fix Suspension Resume Scoping (`ADV-02`):**
   - In `apps/backend/src/memberships/membership.service.ts:338-352`, target only the single active/scheduled `membership_suspension` row by `id` (matching `startsOn: row.suspendedFrom` and `resumeOn: row.resumeOn`, or `resumeOn IS NULL OR resumeOn > startsOn`).
3. **Fix Post-Termination Served-Interval Eligibility (`ADV-03`):**
   - In `apps/backend/src/entitlements/entitlement.service.ts:46`, change `if (m.terminatedAt)` to `if (m.terminatedAt && s.endsAt > m.terminatedAt)`.

### Priority 1 — Strongly Recommended Before Owner Preview (`ADV-04`–`ADV-10`)
4. Return `outcome` in `AttendanceService.queue()`, fix `ineligibleReason` for `NO_SHOW`/`RETRACTED`, update `verification-queue.tsx`, and add outcome selection to `coach.dart` (`ADV-04`).
5. Surface `attendanceOutcome` in `ClientWorkflows.ownBookings()` and `client.dart` (`ADV-05`).
6. Fix `SchedulingService.cancel()` so `scheduledSessionCancelled: true` is omitted for target-session reschedule rejections (`ADV-06`).
7. Fix `studio_backup.py` `--keep-target` failure cleanup (`ADV-07`) and consume unconsumed `auth_token` rows in `sanitize_restored_database()` (`ADV-08`).
8. Reset `StaffPaymentRecorder` `intent.current` on input edit and non-retryable 4xx responses (`ADV-09`).
9. Guard `StudioApp.restore()` against concurrent resume calls, implement `_LoginState.didUpdateWidget()`, and refresh Client/Coach views after `revalidateSession()` (`ADV-10`).

### Required Re-Qualification Tests
- PG17 integration tests reproducing and verifying fixes for `ADV-01` (extended membership duplicate + concurrent `Promise.all` renewal + `23505 -> 409`), `ADV-02` (suspend → cancel/resume → re-suspend same `startsOn` → resume), `ADV-03` (Day N+1 verification after post-session termination), `ADV-04` (0-balance `NO_SHOW`/`RETRACTED` in `queue()`), `ADV-05` (`ownBookings()` outcome), `ADV-06` (reschedule target session cancel notification), and `ADV-11` (un-revoke/un-consume SQL blocked as `studio_api`).
- Python backup unit + Gate 2 test for failed `--keep-target` drop (`ADV-07`) and `0` unconsumed `auth_token` rows (`ADV-08`).
- Flutter tests for concurrent resume after offline cold start & stale data refresh (`ADV-10`), plus Dashboard test for `StaffPaymentRecorder` retry after 400 (`ADV-09`).
- Re-run all 5 hosted CI jobs (`verify`, `c4-requalification`, `staging-assets`, `mobile`, `ios-compile`) with `0` failures and `0` skips, followed by targeted re-review of the remediation diff.
