# Strength Studio — S17 Wave E Fresh Independent Adversarial Re-Review

**Final Verdict:** **`FAIL`**  
**Owner iPhone Preview Gate:** **STOPPED / BLOCKED**  
**Repository:** `Strength-studio/strength-studio-backend`  
**PR Reviewed:** [#17](https://github.com/Strength-studio/strength-studio-backend/pull/17) (`codex/s17-wave-e-adversarial-remediation`, `OPEN`, `Draft`, unmerged)  
**Exact Candidate HEAD SHA:** `cf6103e1b65ebf64be78f89d66ffc1be27068a14`  
**Verified Code SHA:** `e7577dc041fbcd6ee63b557a0f5cb080f948317f` (ancestor; diff to HEAD is strictly `docs/qualification/S17-WAVE-E-ADVERSARIAL-REMEDIATION.md`)  
**Base Branch / SHA:** `codex/s17-wave-d-unified-remediation` @ `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228` (PR [#16](https://github.com/Strength-studio/strength-studio-backend/pull/16), `OPEN`, `Draft`, unmerged)  
**Review Date:** 2026-12-02 (UTC)  

---

## 1. Executive Summary

This fresh, independent adversarial re-review evaluated S17 Wave E (`cf6103e1b65ebf64be78f89d66ffc1be27068a14`) from a clean isolated checkout to determine whether all 15 confirmed Wave D findings (`ADV-01` through `ADV-15`) were genuinely remediated without introducing regressions or leaving exploitable/material bypasses.

### Key Outcomes
- **All 3 original HIGH blockers (`ADV-01`, `ADV-02`, `ADV-03`) are RESOLVED AND INDEPENDENTLY VERIFIED**, alongside `ADV-05`, `ADV-06`, `ADV-07`, `ADV-09`, `ADV-11`, and `ADV-12` (**9 of 15** original findings resolved cleanly).
- **However, the candidate DOES NOT PASS independent review (`FAIL`).** Independent adversarial code inspection and counterexample construction uncovered **0 CRITICAL**, **0 HIGH**, **7 confirmed MEDIUM**, **10 confirmed LOW**, and **4 INFO** findings — including:
  1. **1 confirmed regression vs. Wave D (`RE-E-01` / `ADV-14`)**: `NOTIFICATION_DISMISSED` was omitted from `operationalAuditActions` in `apps/backend/src/operations-center/queries.ts:20-53`, causing all notification dismissals to vanish silently from Operations Center audit feeds and compliance exports.
  2. **1 confirmed security-sanitization bypass (`RE-E-02` / `ADV-08`)**: `sanitize_restored_database()` consumes `public.auth_token`, **but completely omits `public.onboarding_challenge`**, leaving pre-backup `SETUP` (24h), `EMAIL` (24h), and `PASSWORD` (15m) onboarding tokens replayable against a sanitized restored staging DB (directly contradicting `S17-WAVE-E-ADVERSARIAL-REMEDIATION.md:199`).
  3. **1 confirmed public BFF rate-limit DoS gap (`RE-E-03` / `ADV-13`)**: `apps/dashboard/app/api/onboarding/[action]/route.ts:21, 60` omits `forwardedFor: forwardedClientIp(request)` across all 7 public `IP_ONLY_PATHS` (`register`, `request-password-reset`, `reset-password`, `accept-invitation`, `verify-email`, `setup-password`, `resend-verification`), collapsing all public Dashboard onboarding/recovery traffic onto the single Dashboard container IP (`172.28.0.20`) 10-req/60s throttle bucket.
  4. **1 confirmed Dashboard attendance UI misrepresentation (`RE-E-04` / `ADV-04`)**: `apps/dashboard/app/attendance/workspace.tsx:255` hardcodes literal `· Attended` for all revision outcomes in the Admin/Coach history view linked from the verification queue, and lines `149, 281` still hardcode `outcome: 'ATTENDED'` for Dashboard Coach submit/reaffirm.
  5. **2 confirmed Mobile lifecycle/auth defects (`RE-E-05`, `RE-E-06` / `ADV-10`)**: `ApiFailure` lacks `==`/`hashCode` so `_LoginState.didUpdateWidget()` overwrites active login/recovery errors back to `SESSION_EXPIRED` on every `StudioApp` rebuild; offline cold-start `restore()` can still race an in-flight manual `login()` (sharing `_epoch`) and unmount `Login` on resume; and `CoachHome` Tab 1 (`coach-assignments`) plus pushed routes (`CoachRoster`, `ClientDetailPage`, `ClientProfile`) stay stale after foreground resume.
  6. **1 confirmed misleading test coverage gap (`RE-E-07` / `ADV-04` test)**: `apps/mobile/test/widget_test.dart:224-300` is titled `'ADV-04: CoachRoster supports submitting NO_SHOW and reaffirming RETRACTED'` (and cited as verified proof in the Wave E report), yet executes **0%** of the `RETURNED` / `RETRACTED` reaffirmation flow.

**Owner iPhone Preview remains STOPPED** until a focused remediation resolves all 7 confirmed MEDIUM findings (and recommended LOW fixes/test gaps) and passes targeted independent re-review.

---

## 2. Review Identity

- **Reviewer Methodology:** Multi-specialist adversarial audit using 4 fresh, read-only independent domain auditors (zero prior Wave E authoring context) followed by direct line-by-line cross-verification of every confirmed finding, empirical Python `tracemalloc` and `unittest` execution on the isolated checkout, and independent GitHub Actions CI log verification for exact HEAD `cf6103e1b65ebf64be78f89d66ffc1be27068a14`.
- **Exact Candidate HEAD SHA:** `cf6103e1b65ebf64be78f89d66ffc1be27068a14`
- **Verified Code SHA:** `e7577dc041fbcd6ee63b557a0f5cb080f948317f`
- **Base SHA:** `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228`
- **Isolated Checkout Path:** `/tmp/strength-studio-s17-wave-e-indep-review` (detached HEAD, clean working tree)
- **Review Host Environment:** Ubuntu 24.04 Linux (`Linux 7.0.0-44-generic x86_64`), Node `v20.19.5`, Python `3.12.3` (`cryptography` installed); no local `pnpm`, `psql`, `docker`, `flutter`, `dart`, or `xcodebuild` (hosted GitHub Actions logs verified directly via `gh` CLI).

---

## 3. Independence Statement

This review was conducted independently of Wave E's self-reported conclusions:
1. A fresh isolated Git clone (`/tmp/strength-studio-s17-wave-e-indep-review`) was created directly from GitHub and checked out at detached HEAD `cf6103e1b65ebf64be78f89d66ffc1be27068a14`.
2. Four fresh read-only specialist auditors (each starting with a clean conversation context containing zero Wave E authoring history) were assigned disjoint domains (`DB/Migrations/Purchases/Security`, `Entitlements/Attendance/Client/Notifications`, `Backup/Restore & Dashboard BFF/UI`, and `Mobile Reliability & Test Quality`) and explicitly instructed **not** to read `docs/qualification/S17-WAVE-E-ADVERSARIAL-REMEDIATION.md` until after completing independent code, diff, migration, contract, and test analysis.
3. Every reported finding, file path, line number, counterexample, and CI count was directly cross-verified against the isolated checkout and raw GitHub Actions logs. Only afterward were the claims in `S17-WAVE-E-ADVERSARIAL-REMEDIATION.md` compared against independent evidence, exposing multiple direct factual discrepancies.
4. No source files were modified, no commits or PR changes were made, `docs/qualification/S17-WAVE-D-INDEPENDENT-ADVERSARIAL-REVIEW.md` was preserved untouched, and no deployment, VPS, Apple, or Owner Preview actions occurred.

---

## 4. Scope

- All 15 confirmed Wave D adversarial findings: `ADV-01` through `ADV-15`.
- Complete Wave E diff (`68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228..cf6103e1b65ebf64be78f89d66ffc1be27068a14`): 43 files (`42` code/test/contract/infra files + `S17-WAVE-E-ADVERSARIAL-REMEDIATION.md`).
- Database Migration `#32` (`20261201140000_s17_e1_adversarial_hardening`) and its interaction with Migrations `#1`–`#31`, role grants, and triggers.
- Cross-cutting regressions across authorization, authentication, transactions, idempotency, concurrency, audit trails, BFF proxy/attribution, backup/restore, OpenAPI contract, and mobile lifecycle state.
- Independent verification of test quality and hosted CI runs on exact HEAD `cf6103e1b65ebf64be78f89d66ffc1be27068a14`.

---

## 5. Review Methodology

Executed strictly in sequence:
1. Baseline & PR integrity verification (`#6`–`#17`).
2. Review of original Wave D finding definitions (`S17-WAVE-D-INDEPENDENT-ADVERSARIAL-REVIEW.md`).
3. Inspection of base implementation (`68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228`) and Wave E diff (`68ca2cde..cf6103e1`).
4. Deep-dive audit of Migration `#32`, lock ordering, trigger semantics, role grants, and adjacent service paths.
5. API contract (`openapi.json`), DTOs, and exhaustive audit of all Dashboard BFF routes and relay modules.
6. Adversarial counterexample construction for all 15 domains + empirical `tracemalloc` and `unittest` execution on `infra/backup`.
7. Test quality audit (checking for weakened assertions, tautologies, missing negative tests, and unverified test claims).
8. Independent extraction of raw CI job logs on exact HEAD `cf6103e1b65ebf64be78f89d66ffc1be27068a14`.
9. Comparison of `S17-WAVE-E-ADVERSARIAL-REMEDIATION.md` claims against independent evidence.

---

## 6. Candidate Identity Verification

| Check | Expected | Observed | Status |
|---|---|---|---|
| Repository | `Strength-studio/strength-studio-backend` | `Strength-studio/strength-studio-backend` | Verified |
| PR `#17` state / draft / merged | `OPEN`, `draft=true`, `mergedAt=null` | `OPEN`, `draft=true`, `mergedAt=null` | Verified |
| PR `#17` HEAD SHA | `cf6103e1b65ebf64be78f89d66ffc1be27068a14` | `cf6103e1b65ebf64be78f89d66ffc1be27068a14` | Verified |
| PR `#17` base branch / merge-base | `codex/s17-wave-d-unified-remediation` @ `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228` | `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228` | Verified |
| Verified code SHA ancestry | `e7577dc041fbcd6ee63b557a0f5cb080f948317f` is ancestor of HEAD | `YES`; diff `e7577dc..cf6103e` is strictly `docs/qualification/S17-WAVE-E-ADVERSARIAL-REMEDIATION.md` | Verified |
| PR `#16` frozen baseline | `OPEN`, `draft=true`, unmerged @ `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228` | `OPEN`, `draft=true`, `mergedAt=null` @ `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228` | Verified |
| PRs `#6`–`#15` | `OPEN`, `draft=true`, unmerged | All 10 `OPEN`, `draft=true`, `mergedAt=null` | Verified |
| Isolated checkout working tree | Clean | Clean (`git status --short` empty) | Verified |

---

## 7. Findings (Confirmed Residual, Regressed & New Findings)

**Totals:** **0 CRITICAL**, **0 HIGH**, **7 MEDIUM**, **10 LOW**, **4 INFO**.

### MEDIUM Findings (Blocking)

#### `RE-E-01` — **MEDIUM (REGRESSION INTRODUCED vs. Wave D; `ADV-14`)**: `NOTIFICATION_DISMISSED` omitted from `operationalAuditActions`, causing all notification dismissals to vanish from Operations Center audit feeds and compliance exports
- **Exact File & Lines:** `apps/backend/src/operations-center/queries.ts:20-53` (line 51) and `apps/backend/src/operations-center/operations.service.ts:126-129`.
- **Preconditions:** Admin dismisses any failed notification outbox record via `POST /api/v1/notifications/:id/dismiss`, then reviews Operations Center audit (`GET /api/v1/operations/audit`) or exports audit records (`POST /api/v1/operations/exports` with `type: 'AUDIT'`).
- **Reproduction Scenario:**
  1. Notification enters `FAILED` state; Admin calls `POST /api/v1/notifications/:id/dismiss` -> `Notifications.dismiss()` (`apps/backend/src/notifications/notification.service.ts:297`) writes `audit_log` row with `action = 'NOTIFICATION_DISMISSED'`.
  2. Admin queries `GET /api/v1/operations/audit` or exports `AUDIT` CSV/JSON.
  3. `operations.service.ts:129` filters `WHERE action::text IN (${allowed})` using `operationalAuditActions`.
- **Technical Root Cause:** Wave E migrated `Notifications.dismiss()` from `NOTIFICATION_REPLAYED` to the new `NOTIFICATION_DISMISSED` enum value (Migration `#32` + `schema.prisma:76`), but failed to add `"NOTIFICATION_DISMISSED"` to `operationalAuditActions` (`queries.ts:51` still lists only `"NOTIFICATION_REPLAYED"`).
- **Impact:** Direct regression against Wave D: dismissed notifications are now completely invisible in Operations Center audit feeds and exports.
- **Evidence:** Direct inspection of `apps/backend/src/operations-center/queries.ts:50-53` confirms `"NOTIFICATION_DISMISSED"` is absent.
- **Recommended Remediation:** Add `"NOTIFICATION_DISMISSED"` to `operationalAuditActions` in `apps/backend/src/operations-center/queries.ts` and add a PG17 integration assertion verifying a dismissed notification appears in `GET /api/v1/operations/audit`.

#### `RE-E-02` — **MEDIUM (`ADV-08` PARTIALLY RESOLVED)**: `sanitize_restored_database()` omits `public.onboarding_challenge`, leaving pre-backup `SETUP`, `EMAIL`, and `PASSWORD` onboarding tokens replayable after restore
- **Exact File & Lines:** `infra/backup/studio_backup.py:176-196`; `apps/backend/src/onboarding/onboarding.service.ts:65, 143-176, 188-236`; `apps/backend/src/onboarding/security.ts:3-4`.
- **Preconditions:** A staging backup is taken while any invited or self-registered Client/Staff/Coach holds an unconsumed `SETUP` (24h TTL), `EMAIL` (24h TTL), or `PASSWORD` (15m TTL) token in `public.onboarding_challenge`.
- **Reproduction Scenario:**
  1. Admin invites a Client/Staff/Coach (`POST /api/v1/users/invite` or `/team/staff` or `/team/coaches`), receiving a one-time `setupLink` token stored only in `public.onboarding_challenge` (or user receives `EMAIL` verification link / completes `/verify-email` receiving a 15m `PASSWORD` token).
  2. Backup & sanitized restore run via `studio_backup.py restore --scope staging-operational --sanitize`.
  3. `sanitize_restored_database()` updates `auth_session`, `auth_token`, `notification_outbox`, `onboarding_delivery`, and `recovery_delivery`, leaving `public.onboarding_challenge` completely untouched (`revoked_at IS NULL`, `consumed_at IS NULL`).
  4. Replaying `POST /api/v1/auth/accept-invitation`, `/verify-email`, or `/setup-password` against the restored staging DB succeeds (`202` / `200` / `204`), activating accounts with pre-backup credentials.
- **Technical Root Cause:** Live onboarding credentials reside in `public.onboarding_challenge`, not `public.auth_token`. Wave E sanitized `public.auth_token` only, while `S17-WAVE-E-ADVERSARIAL-REMEDIATION.md:108, 199` inaccurately claimed onboarding and email-verification tokens cannot be replayed after restore.
- **Impact:** Pre-backup onboarding invitations, email-verification links, and password-setup tokens remain replayable in restored staging environments.
- **Evidence:** Direct inspection of `infra/backup/studio_backup.py:180-193` and `apps/backend/src/onboarding/onboarding.service.ts:65`.
- **Recommended Remediation:** Add CTE `c AS (UPDATE public.onboarding_challenge SET revoked_at = clock_timestamp() WHERE consumed_at IS NULL AND revoked_at IS NULL RETURNING 1)` to `sanitize_restored_database()` (satisfying `onboarding_challenge_shape_check`), return `'revokedOnboardingChallenges'`, and extend `staging-backup-restore.mjs` to seed a pre-backup onboarding challenge and verify HTTP `400` replay rejection against the restored NestJS app.

#### `RE-E-03` — **MEDIUM (`ADV-13` PARTIALLY RESOLVED)**: `apps/dashboard/app/api/onboarding/[action]/route.ts` omits `forwardedFor: forwardedClientIp(request)` on all 7 public `IP_ONLY_PATHS`
- **Exact File & Lines:** `apps/dashboard/app/api/onboarding/[action]/route.ts:4, 21, 60`; `apps/backend/src/platform/studio-throttler.guard.ts:14-23, 53-67`; `infra/nginx/staging.conf:113-126`.
- **Preconditions:** Dashboard deployed behind Nginx in staging (`compose.staging.yml`).
- **Reproduction Scenario:**
  1. Any single external IP sends 10 requests in 60 seconds to `POST https://staging/api/onboarding/request-reset` (or `/register`, `/accept`, `/verify`, `/password`, `/resend`, `/reset`).
  2. Nginx sets `X-Forwarded-For: <client_ip>`, but `onboarding/[action]/route.ts:60` omits `forwardedFor`, calling `backend:3000` directly from Dashboard container IP (`172.28.0.20`) without `X-Forwarded-For`.
  3. Backend `StudioThrottlerGuard` puts all 7 paths in `IP_ONLY_PATHS` (`10 req / 60s`), exhausting the bucket `ip:172.28.0.20`.
  4. All other legitimate users from unrelated IPs receive `429 RATE_LIMITED` on every Dashboard registration, invite acceptance, verification, and password-reset flow.
- **Technical Root Cause:** Wave E updated `api/studio/v1/[...path]/route.ts` and the 11 `lib/*-relay.ts` files, missing `api/onboarding/[action]/route.ts` entirely (it does not even import `forwardedClientIp`).
- **Impact:** Trivial unauthenticated global DoS of all public Dashboard onboarding and password-recovery endpoints behind the staging reverse proxy.
- **Evidence:** Direct inspection of `apps/dashboard/app/api/onboarding/[action]/route.ts:4, 21, 60`.
- **Recommended Remediation:** Import `forwardedClientIp` in `apps/dashboard/app/api/onboarding/[action]/route.ts` and pass `forwardedFor: forwardedClientIp(request)` on both line `21` (`GET auth/registration-policy`) and line `60` (`POST auth/<path>`), plus add a multi-IP isolation regression test in `s17-wave-e-bff.integration.test.cjs`.

#### `RE-E-04` — **MEDIUM (`ADV-04` PARTIALLY RESOLVED)**: Dashboard `/attendance` workspace hardcodes `· Attended` for all revision outcomes and `outcome: 'ATTENDED'` for Dashboard Coach submit/reaffirm
- **Exact File & Lines:** `apps/dashboard/app/attendance/workspace.tsx:149, 255, 281-286`; `apps/dashboard/lib/attendance.ts:10, 36`.
- **Preconditions:** Coach submits `NO_SHOW` or reaffirms `RETRACTED`; Admin navigates to `/attendance?scheduledSessionId=<id>` via the `"Review submission, return and reaffirmation history"` link from `verification-queue.tsx:182` (or Coach uses Dashboard `/attendance`).
- **Reproduction Scenario:**
  1. Coach submits `NO_SHOW` via Mobile.
  2. Admin opens Verification Queue (correctly sees `NO_SHOW`), clicks the history review link to `/attendance?scheduledSessionId=<id>`, and opens `Review <Client>`.
  3. `workspace.tsx:255` renders: `Revision 1 · Original submission · Attended` — misrepresenting `NO_SHOW` (or `RETRACTED`) as `Attended`.
  4. On Dashboard `/attendance`, Coaches can only submit `outcome: 'ATTENDED'` (`line 149`) and reaffirm `outcome: 'ATTENDED'` (`line 281`).
- **Technical Root Cause:** Wave E updated `verification-queue.tsx` and mobile `coach.dart`, but omitted `apps/dashboard/app/attendance/workspace.tsx` and `apps/dashboard/lib/attendance.ts`.
- **Impact:** Admins inspecting revision history or deciding returns see factually wrong `Attended` labels on `NO_SHOW`/`RETRACTED` submissions; Dashboard Coach workflow lacks non-attended outcomes.
- **Evidence:** Direct inspection of `apps/dashboard/app/attendance/workspace.tsx:149, 255, 281-286`.
- **Recommended Remediation:** Render `revision.outcome` in `workspace.tsx:255`, widen `AttendanceItem.outcome` / `AttendanceRevision.outcome` in `apps/dashboard/lib/attendance.ts` to `'ATTENDED' | 'NO_SHOW' | 'RETRACTED'`, add outcome controls to Dashboard Coach submit/reaffirm, and add regression coverage.

#### `RE-E-05` — **MEDIUM (`ADV-10` PARTIALLY RESOLVED / INTRODUCED REGRESSION)**: Mobile `_LoginState.didUpdateWidget()` clobbers active errors back to `SESSION_EXPIRED` on every rebuild, and offline `restore()` still races manual `login()`
- **Exact File & Lines:** `apps/mobile/lib/api.dart:28-33, 213-230, 270-298`; `apps/mobile/lib/main.dart:91-97, 99-136, 209-214, 246-253`.
- **Preconditions:**
  - *(Case A)* User's session expires (`sessionEndCode = 'SESSION_EXPIRED'`), landing on `Login`.
  - *(Case B)* User cold-starts offline with a stored refresh token `T_old` (`error = ApiFailure('SERVER_UNAVAILABLE')`).
- **Reproduction Scenarios:**
  - **Case A (Introduced Regression — Error Clobber):** On `Login` after session expiry, user triggers local validation error (`INVALID_EMAIL`) or requests password recovery (`recoveryRecorded = true, error = null`). User toggles EN/AR language or briefly backgrounds/resumes app. `_StudioAppState.build()` allocates a brand-new `ApiFailure(widget.api!.sessionEndCode!)` (`main.dart:213`). Because `ApiFailure` does not override `operator ==`/`hashCode` (`api.dart:28-33`), `widget.initialError != oldWidget.initialError` (`main.dart:250`) is ALWAYS `true` on every rebuild, overwriting `_LoginState.error` back to `SESSION_EXPIRED`.
  - **Case B (In-Flight Login Hijack & Form Wipe):** After offline cold start (`_refresh == null`, `T_old` still in `credentials`, `_StudioAppState.error == SERVER_UNAVAILABLE`), user taps Sign in (`api.login()` sets `_epoch = 1`, does not delete `T_old` because `previousRefresh == null`) or switches to a password manager. When `AppLifecycleState.resumed` fires, `main.dart:129-134` launches `restore()`, setting `restoring = true` (unmounting/wiping `Login`!) and calling `api.restore()` which captures the **same** `_epoch = 1` and reads `T_old`. If `T_old` is expired, `_performRotation(1)` calls `_clear(reason: 'SESSION_EXPIRED')`, aborting and revoking the legitimate in-flight `login()`; if valid, both race at `_epoch == 1`.
- **Technical Root Cause:** Missing value equality on `ApiFailure`; no in-flight login check or `_epoch++` isolation inside `StudioApi.restore()`; and `api.login()` not clearing `credentials` when `_refresh == null` after an offline cold start.
- **Impact:** Directly affects the upcoming Owner iPhone Preview client — clobbers visible login/recovery notices on language switch/resume, wipes login form on password-manager switch, and can abort a legitimate sign-in after offline cold start.
- **Evidence:** Direct inspection of `apps/mobile/lib/api.dart:28-33, 213-230, 270-298` and `apps/mobile/lib/main.dart:111, 129-134, 213, 250-252`.
- **Recommended Remediation:** Implement `operator ==` and `hashCode` on `ApiFailure` (or compare `.code`), increment `_epoch` (or guard against in-flight `login()` and concurrent `restore()`) inside `StudioApi.restore()`, clear stale `credentials` unconditionally on `login()` start, and avoid unmounting `Login` when manual sign-in is active or user has interacted with the form.

#### `RE-E-06` — **MEDIUM (`ADV-10` PARTIALLY RESOLVED)**: Mobile foreground resume leaves `CoachHome` Tab 1 (`coach-assignments`) and pushed routes (`CoachRoster`, `ClientDetailPage`, `ClientProfile`) stale
- **Exact File & Lines:** `apps/mobile/lib/coach.dart:297-300, 424-443`; `apps/mobile/lib/client_views.dart:108-155, 855-898`; `apps/mobile/lib/records.dart:50-57`.
- **Preconditions:** Coach is viewing `CoachHome` Tab 1 (`Clients`) or pushed `CoachRoster`; or Client is viewing pushed `ClientDetailPage` (Membership ledger, Installments, Purchase detail) or `ClientProfile`. App backgrounds and later resumes (`revalidateSession()` succeeds and increments `api.sessionVersion`).
- **Reproduction Scenario:**
  1. Coach opens `CoachRoster` before session start (`captureOpen == false`) or while a participant is `PENDING_REVIEW`, backgrounds the app, and resumes after session start or after Admin returns/cancels the session.
  2. `CoachHome` bumps `revision++`, reloading Tab 0 (`key: ValueKey('schedule-$query-$revision')`) and Tab 2 (`key: ValueKey('coach-inbox-$revision')`), **but Tab 1 (`coach.dart:297`) has NO `key`** (so `Records.didUpdateWidget()` never reloads it) and pushed `CoachRoster` has no `api` listener (so `serverTime`, `session.revision`, and participant statuses stay stale, causing false `captureOpen == false` or `409` optimistic-lock conflict on submit).
  3. Likewise, pushed `ClientDetailPage` and `ClientProfile` never listen to `api.sessionVersion`, leaving the visible top screen stale while `ClientHome` reloads behind it.
- **Technical Root Cause:** Missing `ValueKey('assignments-$revision')` on `coach.dart:297`, and `sessionVersion` listeners added only to root `ClientHome`/`CoachHome` rather than pushed data routes.
- **Impact:** Directly degrades Coach attendance capture and Client detail freshness after iOS/Android backgrounding.
- **Evidence:** Direct inspection of `apps/mobile/lib/coach.dart:297-300` and `apps/mobile/lib/coach.dart:424-443`.
- **Recommended Remediation:** Add `key: ValueKey('assignments-$revision')` to `coach.dart:297`, subscribe `CoachRoster`, `ClientDetailPage`, and `ClientProfile` to `api.sessionVersion` (with `didUpdateWidget`/`dispose` cleanup and `signedIn` guard) to refresh when foregrounded without wiping unsaved dialogs.

#### `RE-E-07` — **MEDIUM (TEST QUALITY / UNVERIFIED CLAIM; `ADV-04`)**: Mobile widget test claims to verify `CoachRoster` reaffirming `RETRACTED` while testing 0% of reaffirmation
- **Exact File & Lines:** `apps/mobile/test/widget_test.dart:224-300`; claimed in `docs/qualification/S17-WAVE-E-ADVERSARIAL-REMEDIATION.md:166, 225`.
- **Preconditions:** Reviewing mobile verification coverage for `ADV-04`.
- **Reproduction Scenario:** Inspect `widget_test.dart:224-300`: the mock roster returns a single `UNSUBMITTED` booking (`revision: 0`), taps `Submit NO_SHOW` -> `Confirm`, and ends at line 300. It never renders a `RETURNED` booking, never opens the history/reaffirm dialog, never exercises the new `DropdownButtonFormField` outcome selector (`coach.dart:554-557, 615-638, 705-719`), and never asserts a `POST .../reaffirm` payload with `outcome: 'RETRACTED'`.
- **Technical Root Cause:** Test body stopped after `Submit NO_SHOW` while the test description and Wave E remediation report claimed both `Submit NO_SHOW` and `reaffirming RETRACTED` were verified.
- **Impact:** New reaffirmation outcome dropdown and submission flow in `apps/mobile/lib/coach.dart` has zero automated test coverage; the Wave E remediation report overstates verification evidence.
- **Evidence:** Direct inspection of `apps/mobile/test/widget_test.dart:224-300`.
- **Recommended Remediation:** Add an explicit `RETURNED` booking reaffirmation test in `widget_test.dart` exercising the outcome dropdown (`ATTENDED` -> `RETRACTED`), acknowledgment checkbox, confirmation dialog, and asserting `POST .../reaffirm` body `outcome == 'RETRACTED'`.

---

### LOW Findings (Non-Blocking Hardening & Cleanup)

| ID | Area | Exact File & Lines | Confirmed Issue |
|---|---|---|---|
| `RE-E-L01` | `ADV-02` / `ADV-03` | `apps/backend/src/memberships/state.ts:40-52` | `suspensionOverlaps()` omits `if (end && end <= from) return false;`. A zero-length cancelled/same-day-resumed suspension `(D, D)` permanently blocks booking & attendance verification for any session straddling Riyadh midnight `D 00:00+03:00` with `MEMBERSHIP_SUSPENDED`. |
| `RE-E-L02` | `ADV-01` | `apps/backend/src/memberships/membership.service.ts:251-268`, `entitlement.service.ts:271, 354` | Admin-only `extend` on an expired membership or positive `adjust`/`reverse` on an exhausted `SESSION` membership does not check for a newer active/pending purchase or lock `app_user(clientId)`, allowing post-renewal re-animation of a prior membership alongside the renewal. Also minor TS/SQL divergence on 0-balance `SUSPENDED`/`SCHEDULED` `SESSION` memberships (`purchase-acceptance.service.ts:97` vs `migration.sql:35`). |
| `RE-E-L03` | `ADV-09` | `apps/dashboard/app/commercial/staff-payment-recorder.tsx:58-62, 75-86` (and pre-existing `workspace.tsx:115, 141, 161`) | Form inputs in `StaffPaymentRecorder` are not `disabled={busy}`, allowing mid-flight edits to clear `intent.current` before a 503 timeout (duplicate payment risk) or get silently wiped on success; line 61's safe-retry message is dead code because `catalog.ts:65-67` wraps network failures in `CatalogError(503)`. Pre-existing lockups also remain in Admin `CommercialWorkspace` (`POSITIVE_PRICE_ACCEPTANCE_EXISTS`, `PAYMENT_SOURCE_ALREADY_RECORDED`, `authorize` 400). |
| `RE-E-L04` | `ADV-15` | `infra/backup/studio_backup.py:280, 313, 322`, `infra/backup/README.md:32` | `backup()` streams SHA-256 in O(64 KiB) RAM, **but `restore()` empirically peaks at ~5.0× archive size** (`tracemalloc`: 50 MiB peak for 10 MiB archive due to `bytes` slice copy `raw[...]` + `cryptography` buffers) and never frees `raw` (`del raw`) before `pg_restore`, contradicting `README.md:32`'s `~2×` / `~250 MiB on 1–2 GiB hosts` claim (~1.25 GiB peak risks OOM on 1 GiB host). |
| `RE-E-L05` | `ADV-05` | `apps/dashboard/app/booking-workflows/workspace.tsx:254-256` | Dashboard Client booking view ignores `r.attendanceOutcome` (even though `client-workflow-relay.ts:77` now forwards it) and renders `'Attendance verified'` identically for `ATTENDED`, `NO_SHOW`, and `RETRACTED`. |
| `RE-E-L06` | `ADV-04` | `apps/mobile/lib/coach.dart:728` | Arabic reaffirmation confirmation dialog hardcodes `'تأكيد الحضور مجدداً؟'` ("Confirm ATTENDED again?") regardless of whether Coach selected `NO_SHOW` or `RETRACTED`. |
| `RE-E-L07` | `ADV-14` | `apps/mobile/lib/api.dart:456-459` | Malformed recovery emails containing `@` without spaces (e.g. `"@"`, `"a@"`, `"foo@bar"`) pass local validation, are rejected by NestJS with HTTP `400`, and `api.dart:456-459` maps HTTP `400` to `SERVER_UNAVAILABLE` instead of `INVALID_EMAIL`. |
| `RE-E-L08` | `ADV-10` | `apps/mobile/lib/main.dart:49, 102, 125`, `client.dart:63-69`, `coach.dart:64-70` | `_StudioAppState` lacks `didUpdateWidget()` for `api` swap, calls `setState` synchronously inside `initState()` when mounted already signed in, and omits `mounted` check at `main.dart:125`; `_ClientHomeState`/`_CoachHomeState` schedule dead `setState(() => revision++)` on logout/expiry after any resume because `_onApiChanged` does not check `widget.api.signedIn`. |
| `RE-E-L09` | `ADV-11` / Tests | `apps/backend/test/s17-wave-e.integration.test.cjs:327, 698-706`; `s17-wave-e-bff.integration.test.cjs:328, 346-381`; `api_test.dart` / `widget_test.dart` | `idempotency_key` monotonicity test updates `result_status = 500`, which is already rejected (`23514`) by pre-existing `CHECK (result_status BETWEEN 200 AND 299)` (tautological — should test `NULL`, `200`, and `result_reference`); `ADV-01` SQL race doesn't inspect `23505` or test active-commitment / `P2002` catch branch; BFF tests assert `settlementAdjustments` on empty `[]` and don't assert forwarded IP reaches backend; mobile `ADV-10` tests lack negative/race/`_LoginState`/`CoachHome` coverage. |
| `RE-E-L10` | `ADV-13` | 16 SSR `apps/dashboard/app/**/page.tsx`, `route.ts`, `commercial-relay.ts`, `purchase-funding-relay.ts` | SSR `api('me', ...)` calls omit `forwardedFor` (invalid cookie requests bucket on Dashboard IP); `x-studio-actor` remains opt-in when omitted on 3 legacy write relays (6 legacy UIs do not send it) and unchecked on `POST auth/socket-ticket`. |

### INFO Notes
- `RE-E-I01`: `infra/backup/studio_backup.py:324-331` — 2-line `KeyboardInterrupt` window between `CREATE DATABASE` and entering `try: ... finally:`.
- `RE-E-I02`: `apps/backend/src/attendance/attendance.controller.ts:54-55, 65` — Swagger `@ApiOperation` descriptions still state `"Reaffirm ATTENDED ... no alternative outcomes"`; `coach.dart:864-871` omits `r['outcome']` on roster card until opening history.
- `RE-E-I03`: `docs/qualification/S17-WAVE-E-ADVERSARIAL-REMEDIATION.md` contains minor technical inaccuracies vs. actual code: lines `72-76` reference nonexistent `resumedAt`/`resumedOn` columns and unique constraint on `membership_suspension` (actual schema uses `resume_on` + partial unique index `membership_one_open_suspension`); line `134` refers to `staff_permission_grant` (actual table is `staff_grant`); line `199` overstates `ADV-08` onboarding token sanitization; lines `166, 225` overstate `widget_test.dart` `RETRACTED` reaffirmation coverage.
- `RE-E-I04`: `scripts/qualification/populated-upgrade.mjs:3` header comment still reads `31 migrations` (assertions correctly check `32`), and `schemaReadiness` in Gate 1 still checks `expectedMigration: "20261130120000_m3_operations_center"` rather than Migration `#32` (`20261201140000_s17_e1_adversarial_hardening`). Also `onboarding_challenge` lacks a defense-in-depth monotonic `BEFORE UPDATE` trigger analogous to `auth_token`.

---

## 8. `ADV-01` Through `ADV-15` Disposition Matrix

| ID | Wave D Severity | Independent Re-Review Disposition | Blocking Residual? | Notes |
|---|---|---|---|---|
| `ADV-01` | HIGH | **RESOLVED AND INDEPENDENTLY VERIFIED** | No | Migration `#32` `FOR NO KEY UPDATE` on `app_user`, `COALESCE(effective_valid_through, valid_through)`, unverified booking commitment check, and `P2002`/`P2010(23505)` -> `409` verified deadlock-free and sound. (`RE-E-L02` LOW defense-in-depth notes.) |
| `ADV-02` | HIGH | **RESOLVED AND INDEPENDENTLY VERIFIED** | No | Exact single-row `membership_suspension` update verified across repeated cycles on identical `startsOn` dates. (`RE-E-L01` adjacent LOW midnight-interval bug in `state.ts:51`.) |
| `ADV-03` | HIGH | **RESOLVED AND INDEPENDENTLY VERIFIED** | No | `serviceEligibility()` aligned with `lifecycleCovers()` (`s.endsAt > m.terminatedAt`); delayed verification after termination/expiry and trigger interactions verified consistent. (`RE-E-L01` adjacent LOW note.) |
| `ADV-04` | MEDIUM | **PARTIALLY RESOLVED** | **Yes (`RE-E-04`, `RE-E-07`)** | Backend queue/verify, OpenAPI, Verification Queue UI, and Mobile submit fixed; Dashboard `/attendance/workspace.tsx` still hardcodes `· Attended` history and `ATTENDED`-only submit/reaffirm; mobile `RETRACTED` reaffirmation 0% tested; Arabic confirm title hardcodes `ATTENDED` (`RE-E-L06`). |
| `ADV-05` | MEDIUM | **RESOLVED AND INDEPENDENTLY VERIFIED** | No | Backend, BFF, and Mobile cleanly expose and render distinct verified `attendanceOutcome` without leaking unverified submissions. (`RE-E-L05` LOW Dashboard `booking-workflows` UI gap.) |
| `ADV-06` | MEDIUM | **RESOLVED AND INDEPENDENTLY VERIFIED** | No | Source vs. target session cancellation flags, multi-client `audit_id` outbox deduplication, idempotent replay, row-locking, and worker retry all verified sound. |
| `ADV-07` | MEDIUM | **RESOLVED AND INDEPENDENTLY VERIFIED** | No | Fail-closed cleanup drops target DB on any post-creation failure even under `--keep-target`, preserves pre-existing DBs, cleans temp dirs, and exits non-zero. (`RE-E-I01` INFO note.) |
| `ADV-08` | MEDIUM | **PARTIALLY RESOLVED** | **Yes (`RE-E-02`)** | `public.auth_token` consumed cleanly (trigger-compatible), **but `public.onboarding_challenge` is completely omitted**, leaving `SETUP`/`EMAIL`/`PASSWORD` tokens replayable after sanitized restore. |
| `ADV-09` | MEDIUM | **RESOLVED AND INDEPENDENTLY VERIFIED** | No | Primary deterministic-4xx & form-edit stale-intent lockup fixed and verified in headless Chrome; transient 5xx/429 retries preserve intent. (`RE-E-L03` LOW mid-flight input-edit race + dead retry message.) |
| `ADV-10` | MEDIUM | **PARTIALLY RESOLVED** | **Yes (`RE-E-05`, `RE-E-06`)** | Duplicate resume storm guard & `ClientHome` refresh work, **but** `_LoginState.didUpdateWidget()` clobbers errors on every rebuild, offline `restore()` races manual `login()` & unmounts `Login` on resume, and `CoachHome` Tab 1 + pushed routes (`CoachRoster`/`ClientDetailPage`/`ClientProfile`) stay stale. |
| `ADV-11` | MEDIUM | **RESOLVED AND INDEPENDENTLY VERIFIED** | No | All 3 `BEFORE UPDATE` monotonic triggers + `SECURITY DEFINER`/`search_path`/Public revocation + column-level `studio_api` grants verified airtight with zero workflow regressions. (`RE-E-L09` LOW tautological test note.) |
| `ADV-12` | LOW | **RESOLVED AND INDEPENDENTLY VERIFIED** | No | Zero dormant grant leakage across `/me`, `/team`, `/team/:id`, Dashboard; strict runtime blocking; idempotent revocation verified. |
| `ADV-13` | LOW | **PARTIALLY RESOLVED** | **Yes (`RE-E-03`)** | All 12 `api/studio/v1` relays pass `forwardedFor` and validate supplied `x-studio-actor`, **but `apps/dashboard/app/api/onboarding/[action]/route.ts` omits `forwardedFor` on all 7 public `IP_ONLY_PATHS`** (global DoS risk). (`RE-E-L10` LOW opt-in/SSR notes.) |
| `ADV-14` | LOW | **REGRESSION INTRODUCED** | **Yes (`RE-E-01`)** | `NOTIFICATION_DISMISSED` logged, `settlementAdjustments` projected & rendered, recovery email checked locally, **but `NOTIFICATION_DISMISSED` omitted from `operationalAuditActions`** (vanishes from Operations Center audit & exports). (`RE-E-L07` LOW HTTP 400 mapping.) |
| `ADV-15` | INFO | **PARTIALLY RESOLVED** | No (`RE-E-L04` LOW) | `backup()` genuinely streams SHA-256 in O(64 KiB) RAM, **but `restore()` empirically peaks at ~5.0× archive size** (not ~2× as documented in `README.md:32`) and never calls `del raw` before `pg_restore`. |

**Summary of Original 15 Findings:**
- `RESOLVED AND INDEPENDENTLY VERIFIED`: **9** (`ADV-01`, `ADV-02`, `ADV-03`, `ADV-05`, `ADV-06`, `ADV-07`, `ADV-09`, `ADV-11`, `ADV-12`)
- `PARTIALLY RESOLVED`: **5** (`ADV-04`, `ADV-08`, `ADV-10`, `ADV-13`, `ADV-15`)
- `REGRESSION INTRODUCED`: **1** (`ADV-14`)
- `NOT RESOLVED`: **0** | `UNVERIFIABLE`: **0**

---

## 9. New Findings Summary

New or newly exposed defects beyond Wave D's original list:
- **`RE-E-01` (MEDIUM — Regression):** `NOTIFICATION_DISMISSED` missing from `operationalAuditActions` (`apps/backend/src/operations-center/queries.ts:51`).
- **`RE-E-05` (MEDIUM — Regression + Race):** `ApiFailure` missing value equality causing `_LoginState.didUpdateWidget()` to clobber active login/recovery errors back to `SESSION_EXPIRED` on every rebuild (`api.dart:28-33`, `main.dart:213, 250-252`), plus offline `restore()` racing manual `login()` and unmounting `Login` on resume.
- **`RE-E-07` (MEDIUM — Test Integrity):** `widget_test.dart:224-300` claims `RETRACTED` reaffirmation tested while executing 0% of reaffirmation.
- **`RE-E-L01` (LOW):** `suspensionOverlaps()` empty-interval `(D, D)` false overlap across Riyadh midnight (`state.ts:51`).
- **`RE-E-L02` (LOW):** Post-renewal membership re-animation via Admin `extend` or positive entitlement `adjust`/`reverse`.
- **`RE-E-L03` (LOW):** Pre-existing Admin `CommercialWorkspace` lockups (`workspace.tsx:115, 141, 161`) and un-disabled `StaffPaymentRecorder` inputs during in-flight submit.
- **`RE-E-L04` (LOW):** Empirical 5.0× peak restore memory (`tracemalloc`) and unfreed `raw` buffer vs. `~2×` README claim.

---

## 10. Regression Analysis

- **Confirmed Regressions Introduced by Wave E:**
  1. **Operations Center Audit Visibility (`RE-E-01`, MEDIUM):** Moving `Notifications.dismiss()` to `NOTIFICATION_DISMISSED` without updating `operationalAuditActions` removed notification dismissals from `GET /api/v1/operations/audit` and audit exports.
  2. **Mobile Login Error Clobbering (`RE-E-05`, MEDIUM):** Adding `_LoginState.didUpdateWidget()` comparing newly allocated `ApiFailure` instances (which lack `==`/`hashCode`) causes every parent rebuild after session expiry to overwrite validation/recovery UI states with `SESSION_EXPIRED`.
- **Verified Non-Regressions:**
  - `apps/backend/test/entitlement.integration.test.cjs:452` fixture adjustment (`terminatedAt = startsAt + 1000ms`) is legitimate and preserves exact negative assertions for mid-session termination.
  - Migration `#32` monotonic triggers cause zero regressions across all Backend session/token/idempotency update paths and `sanitize_restored_database()`.
  - `ADV-01` `FOR NO KEY UPDATE` on `app_user` introduces zero lock-order deadlocks across all NestJS command paths.
  - Zero `.skip`, `.todo`, or `.only` markers exist in any Wave E test file.

---

## 11. Test Evidence (Independently Verified)

### Local Execution on Clean Checkout (`/tmp/strength-studio-s17-wave-e-indep-review`)
- `python3 -m unittest discover -v -s infra/backup`: **11 / 11 passed (`0.072s`)**, 0 failed, 0 skipped.
- Empirical `tracemalloc` benchmark of `studio_backup.py:313` restore decryption on a 10.0 MiB encrypted archive: confirmed **50.0 MiB peak (`5.0×`)** and **10.0 MiB (`1.0×`) retained** in `raw` after `del plaintext`.

### Hosted CI Test Counts Independently Extracted from Exact HEAD `cf6103e1b65ebf64be78f89d66ffc1be27068a14`
Source: `pull_request` Run [`46769694738`](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46769694738) (`verify` job `143079648990`, `mobile` job `143079648646`, `c4-requalification` job `143079649178`):

| Suite | Reported by Wave E | Independently Verified on `cf6103e` | Failed | Skipped | Quality Assessment |
|---|---:|---:|---:|---:|---|
| Python Backup/Restore Unit | 11 | **11** (`0.086s`) | 0 | 0 | Good for `ADV-07`; `ADV-08` unit test is mock-based (mitigated by Gate 2) |
| Backend Unit (`pnpm verify`) | 34 | **34** | 0 | 0 | Solid |
| Backend PG17 Integration (`pnpm verify`) | 251 | **251** | 0 | 0 | Strong overall; `ADV-11` `result_status=500` test tautological (`RE-E-L09`) |
| Dashboard HTTP & Headless Chrome | 85 | **85** | 0 | 0 | Strong Chrome test for `ADV-09`; omits `/api/onboarding` IP test & `workspace.tsx` history check |
| Mobile Flutter (`flutter test`) | 86 | **86** | 0 | 0 | **`RE-E-07` MEDIUM gap** (`RETRACTED` reaffirmation 0% tested) + missing `ADV-10` negative/race tests |
| **Total Automated Tests** | **467** | **467** | **0** | **0** | Counts accurate; coverage claims overstated in places |

---

## 12. CI Evidence (Independently Verified on Exact HEAD `cf6103e1b65ebf64be78f89d66ffc1be27068a14`)

| Workflow Run | Event | Head SHA | Status / Conclusion | Jobs (5/5) | Notes |
|---|---|---|---|---|---|
| [`46769694738`](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46769694738) | `pull_request` | `cf6103e1b65ebf64be78f89d66ffc1be27068a14` | `completed` / **`success`** | `verify` (`143079648990`), `c4-requalification` (`143079649178`), `staging-assets` (`143079649175`), `mobile` (`143079648646`), `ios-compile` (`143079649231`) — all `success` | Verified directly: OpenAPI `git diff --exit-code` 0 diff; `flutter analyze` 0 issues; web/APK/iOS simulator builds succeeded; Gate 1 (`16 -> 32` upgrade), Gate 2 (`consumedTokens: 1`, `revokedSessions: 1`, `pausedNotifications: 1`, live replay `400`), Gate 3 (Compose fault injection + zero secret leaks) all passed. |
| [`46769689231`](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46769689231) | `push` | `cf6103e1b65ebf64be78f89d66ffc1be27068a14` | `completed` / **`success`** | All 5 jobs `success` (after rerun of transient Maven Central `429 Too Many Requests` on `mobile` APK download) | Confirms reproducibility on exact final HEAD. |

---

## 13. Migration & Security Review

- **Migration `#32` (`20261201140000_s17_e1_adversarial_hardening/migration.sql`):**
  - **Approved as technically sound:** Additive enum value (`NOTIFICATION_DISMISSED`), `CREATE OR REPLACE FUNCTION public.guard_purchase_active_duplicate()` with `FOR NO KEY UPDATE` on `app_user` and `COALESCE(effective_valid_through, valid_through)`, and 3 monotonic `BEFORE UPDATE` triggers (`auth_session_guard_monotonic`, `auth_token_guard_monotonic`, `idempotency_key_guard_monotonic`).
  - All trigger functions enforce `SECURITY DEFINER`, `SET search_path = pg_catalog, public`, and `REVOKE ALL ON FUNCTION ... FROM PUBLIC`.
  - Verified live upgrade from populated `main` (`16` migrations) -> `32` migrations with financial/entitlement totals preserved.
- **Remaining Security Gaps Outside Migration `#32`:**
  - `public.onboarding_challenge` is not revoked during staging restore sanitization (`RE-E-02`, MEDIUM) and lacks a defense-in-depth monotonic trigger (`RE-E-I04`, INFO).
  - `apps/dashboard/app/api/onboarding/[action]/route.ts` drops client IP attribution across all 7 public `IP_ONLY_PATHS` (`RE-E-03`, MEDIUM).
  - `NOTIFICATION_DISMISSED` audit records are hidden from Operations Center audit/exports (`RE-E-01`, MEDIUM).

---

## 14. Operational Limitations & Evidentiary Boundaries

| Verification Layer | Executed? | Boundary / Limitation |
|---|---|---|
| Independent code, diff, migration & contract review | **Yes** | Static/analytical verification; supplemented by live CI tests |
| Local Python backup `unittest` + `tracemalloc` benchmark | **Yes** | Synthetic 10 MiB archive on Ubuntu 24.04 x86_64 host |
| Hosted CI automated tests (`467/467`), PG17 Gates 1–3, headless Chrome | **Yes** | Ephemeral GitHub-hosted runners, synthetic data |
| iOS Simulator & Android APK / Web compilation (CI) | **Yes** | `--simulator --debug --no-codesign`; no Apple code signing or TestFlight |
| **Physical iPhone / Android device QA** | **NO** | Keychain/Secure Storage, real iOS background suspension, biometrics/autofill, RTL layout on physical devices **unverified** |
| **Hostinger VPS / Live Staging Hardware** | **NO** | Actual VPS RAM behavior (critical given `RE-E-L04`'s 5.0× restore peak), real DNS/TLS/SMTP, and production proxy behavior **unverified** |

---

## 15. Remaining Risks

1. **Compliance & Audit Blind Spot (`RE-E-01`):** Notification dismissals vanish from Operations Center audit queries and exports.
2. **Staging Credential Replay (`RE-E-02`):** Restored staging databases allow replay of pre-backup `SETUP`, `EMAIL`, and `PASSWORD` onboarding tokens.
3. **Public Onboarding Availability (`RE-E-03`):** A single abusive client IP can exhaust the shared Dashboard container throttle bucket for all public onboarding/password-reset users.
4. **Admin Attendance Misrepresentation (`RE-E-04`):** Admins inspecting participant revision history in Dashboard see `Attended` even for `NO_SHOW` and `RETRACTED` revisions.
5. **Mobile UX & Session Races (`RE-E-05`, `RE-E-06`, `RE-E-07`):** Directly impact the upcoming Owner iPhone Preview build (clobbered login/recovery notices on rebuild, offline `restore()`/`login()` race, stale `CoachRoster`/Tab 1/detail views on resume, and untested `RETRACTED` reaffirmation).
6. **VPS Restore Memory Risk (`RE-E-L04`):** At 5.0× peak RAM (~1.25 GiB for a 250 MiB archive), large restores risk OOM on 1–2 GiB VPS hosts unless `memoryview` + `del raw` (or chunked AEAD) is adopted and documented accurately.

---

## 16. Final Verdict

### **FAIL**

Although Wave E made major engineering progress — cleanly resolving **all 3 original HIGH blockers (`ADV-01`, `ADV-02`, `ADV-03`)** and **9 of 15** Wave D findings overall with strong Migration `#32` database hardening — **7 confirmed MEDIUM defects** remain (including a direct Operations Center audit regression, replayable `onboarding_challenge` tokens after staging restore, a global public onboarding BFF throttling DoS gap, hardcoded `· Attended` history in Dashboard attendance review, mobile login/resume regressions directly impacting the Owner iPhone Preview app, and an unverified `RETRACTED` reaffirmation test claim).

**Owner iPhone Preview Gate:** **REMAINS STOPPED / BLOCKED.**  
**Recommended Next Action:** Execute a focused follow-up remediation pass (Wave E2 / Wave F) addressing all 7 MEDIUM findings (`RE-E-01` through `RE-E-07`) and the quick LOW fixes (`RE-E-L01` `state.ts:51`, `RE-E-L03` `disabled={busy}`, `RE-E-L04` `memoryview`/`del raw` + accurate README, `RE-E-L05`–`RE-E-L09`), followed by a targeted independent re-review before unblocking Owner iPhone Preview or staging progression.
