# M5 — S17-B: Functional Integration & Release Qualification Report

**Document ID:** `M5-S17-B-INTEGRATION-QUALIFICATION`  
**Qualification Date:** 1 December 2026  
**Candidate Commit Reviewed:** `fdd1f2fe5b51daa15bcb54b78d544ad50c2f31af` (`codex/m5-s17a-effect-advisory-20261201`, `codex/m5-s17b-qualification-20261201`)  
**Repository:** `Strength-studio/strength-studio-backend`  
**Qualification Scope:** End-to-end architecture, database/migrations, business workflows, data consistency, API/UI/mobile contracts, permissions, mobile reliability, backup/recovery, and isolated staging readiness gate prior to M6.

---

## 1. Executive Summary

| Gate Dimension | Verdict | Rationale |
|---|---|---|
| **Qualification Verdict** | **NOT READY FOR STAGING** | Critical mobile-to-backend contract break, runtime-disabled core workflows, missing staging bootstrap/packaging, and unexecuted live DB/Flutter/Chrome verification block isolated staging entry. |
| **Overall Risk** | **HIGH** | Core financial ledger, database constraints, and idempotent command infrastructure are well-engineered, but integration seams (mobile timestamps, mobile logout, BFF field projection, BFF rate-limiting, runtime feature gates, and attendance/booking state transitions) contain severe defects. |
| **Staging Readiness (M6 Gate)** | **NO** | Blocked by 4 BLOCKER findings (`F-01` through `F-04`). |
| **Beta Readiness** | **NO** | Blocked by all 4 BLOCKER and 11 HIGH findings (`F-05` through `F-15`), plus pending physical Android/iOS QA (58 S16 cases) and unresolved owner policy gates (`O-02`, `O-09`, `O-10`, `O-11`, `O-12`, `O-13`, `O-14`). |
| **Production Readiness** | **NO** | Explicitly unauthorized (`deployment: "NOT_AUTHORIZED"` in `/api/v1/operations/readiness`), no production infrastructure/SMTP/backups/signing/go-live approval. |

### Major Findings Summary

1. **`F-01` [BLOCKER — Contract Break]:** Client Mobile (`apps/mobile/lib/client.dart:32-35, 357`; `client_views.dart:447-448, 515`) sends 6-digit microsecond ISO-8601 timestamps from `DateTime.now().toUtc().toIso8601String()` to `GET /api/v1/client-workflows/sessions`, which Backend `ScheduleWindowDto` (`apps/backend/src/scheduling/scheduling.dto.ts:6, 64, 68`) rejects with **HTTP 400 `INVALID_INPUT`** (~99.9% failure rate on Dart VM / Android / iOS). Missed by mobile widget tests because `MockClient` does not enforce `offsetInstant`.
2. **`F-02` [BLOCKER — Runtime Workflow Gating & Delivery]:** Normal server startup (`main.ts` -> `loadConfig()` in `apps/backend/src/platform/config.ts:4-15, 43-44`) never sets `attendanceCaptureForTesting` or `notificationsForTesting` and wires no background dispatcher or sandbox SMTP adapter. Under `main.ts`, **attendance submission/return/reaffirm/verify all fail with `409 WORKFLOW_NOT_ENABLED`**, **user notification inboxes stay permanently empty**, and **onboarding/recovery emails are never dispatched** (stranding self-registered users, invited users after setup-link acceptance, and password resets).
3. **`F-03` [BLOCKER — Staging Bootstrap, Proxy & Packaging]:** `local-seed.ts:5-9` refuses non-development/non-loopback databases (no staging first-Admin bootstrap); `app.ts:75, 128` omits `trust proxy` and rate-limits globally at `120 req/60s` (`12/60s` login) per `req.ip` across all Next.js BFF users (plus extra `GET /me` per BFF call); `ONBOARDING_DELIVERY_KEY`/`DASHBOARD_ORIGIN` fail late with 503; zero Dockerfiles, systemd units, Nginx configs, or deployment/rollback scripts exist.
4. **`F-04` [BLOCKER — Unmerged Integration & Blocked Live Runtime Suites]:** Stacked milestone PRs (#8 M1, #9 M2, #10 M3, #11 M4, S17-A) remain unmerged (`main` is at `1fb9c22`, 4 milestones behind `fdd1f2f`). Local live PostgreSQL migration rehearsal, 230 backend integration tests, 76 Dashboard HTTP/Chrome tests, 68 Flutter tests, and `pg_dump`/`pg_restore` rehearsal were **BLOCKED** in this host environment due to missing PostgreSQL 17, Docker, Flutter SDK, and Chrome binaries, and must be executed against the remediated candidate SHA before M6 entry.
5. **Key HIGH Integrity/Security Defects (`F-05`–`F-15`):** Mobile `logout()` fails server session revocation after >=5 min idle (`api.dart:335-359`); Admin booking cancel can cancel attendance-verified bookings and strand unverified attendance in queues (`booking.service.ts:173-206`); `serviceEligibility()` blocks verifying past sessions after membership expiry/suspension (`entitlement.service.ts:41-47`); read-only finance GETs take exclusive `FOR UPDATE` locks on up to 51 purchases (`finance.service.ts:222, 249, 296`); Dashboard BFF drops `RefundResolution.state` (`financial-relay.ts:83-147`); Staff `payment.record` grant is blocked in Dashboard (`commercial-relay.ts:68`, `commercial/page.tsx:17`); global purchase uniqueness blocks package renewals; Staff/Coach have no password recovery; duplicate notifications on booking changes & unbounded `NOTIFICATION_PAUSED` queue pollution.

---

## 2. Candidate Identification & Initial Repository State (Phase 0)

| Attribute | Verified Value |
|---|---|
| **Active Workspace Path** | `/home/kraken/Programming/Projects/Strength Studio` |
| **Active Workspace Branch / HEAD** | `fix/booking-future-session-validation` at `487872d3287116c4ab5b7430cfab0b0573b0e292` (historical checkout; preserved untouched) |
| **Active Workspace Dirty State** | 2 untracked handover files preserved untouched: `docs/PROJECT_HANDOVER.md`, `docs/PROJECT_HANDOVER_API.md` |
| **Merged `main` / `origin/main`** | `1fb9c220a4f234f3eb21d87019376b95b7635c7a` (`Implement Admin Client profile maintenance (#5)`) |
| **Integrated Candidate Branch(es)** | `codex/m5-s17a-effect-advisory-20261201`, `codex/m5-s17b-qualification-20261201` |
| **Integrated Candidate Commit SHA** | `fdd1f2fe5b51daa15bcb54b78d544ad50c2f31af` (`fix(m5): override Prisma config Effect dependency to remediate ReDoS advisory`) |
| **Inspection Isolation Method** | Read-only `git archive fdd1f2fe5b51daa15bcb54b78d544ad50c2f31af` extracted into ephemeral `/tmp/s17b-candidate` with isolated copied `node_modules`; active workspace, `.git`, and all branches left completely unmodified. |

### Verified Technology Stack (Discovered Directly from `fdd1f2f`)

| Component | Verified Technology & Version | Entry Point / Authoritative Path |
|---|---|---|
| **Backend** | TypeScript `5.9.3`, NestJS `11.2.8` (modular monolith), Express `5.2.1`, Socket.IO `4.8.3`, `@node-rs/argon2` `2.2.2`, Helmet `8.1.0`, `class-validator` `0.14.3`, `@nestjs/throttler` `6.5.0`, `@nestjs/jwt` `11.0.2`, `@nestjs/swagger` `11.4.8` (offline OpenAPI only) | `apps/backend/src/main.ts`, `apps/backend/src/app.ts` |
| **Runtime & Package Manager** | Node.js `>=20.19.0` (local: `v20.19.5`; CI: Node `22`), `pnpm@10.34.9` (workspace monorepo, lockfile v9) | `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml` |
| **Database Engine** | PostgreSQL `17.10-bookworm` + `btree_gist` extension | `compose.dev.yml`, `infra/postgres/01-local-roles.sh` |
| **ORM & Migrations** | Prisma `6.19.3` (`@prisma/client` + `prisma` CLI) + 26 hand-hardened SQL migrations (triggers, CHECKs, views, partial unique indexes, GiST exclusion, `SECURITY DEFINER` functions, column grants) | `apps/backend/prisma/schema.prisma`, `apps/backend/prisma/migrations/` |
| **API Architecture** | REST JSON under fixed `/api/v1` prefix (142 OpenAPI operations, 135 schemas; cursor pagination; `Idempotency-Key` writes) + Socket.IO auth/revocation channel (no domain event broadcasts) | `packages/api-contract/openapi.json` |
| **Admin Dashboard** | Next.js `16.4.5` (App Router + Turbopack + same-origin BFF finite relay), React `19.3.1`, TypeScript `5.9.3`, custom CSS (no Tailwind/UI kit) | `apps/dashboard/app/layout.tsx`, `apps/dashboard/app/api/studio/v1/[...path]/route.ts` |
| **Client & Coach Mobile** | **Single shared** Flutter `3.50.1` / Dart `^3.14.0` codebase with role-aware navigation (`CLIENT` 5 tabs, `COACH` 3 tabs), `http ^1.6.0`, `flutter_secure_storage ^11.2.0`, `flutter_localizations` (EN/AR) | `apps/mobile/pubspec.yaml`, `apps/mobile/lib/main.dart`, `client.dart`, `coach.dart`, `api.dart` |
| **Testing Frameworks** | Built-in `node:test` (`*.unit.test.cjs`, `*.integration.test.cjs`) + raw Chrome/CDP harness (`apps/dashboard/test/chrome.cjs`); `flutter_test` (`apps/mobile/test/*.dart`); Python `unittest` (`infra/backup/test_studio_backup.py`) | `apps/backend/test/`, `apps/dashboard/test/`, `apps/mobile/test/`, `infra/backup/` |
| **Backup / Recovery Tooling** | Python 3 + `cryptography` (`50.0.2` pinned in `requirements.txt`, local `41.0.7`) + `pg_dump`/`pg_restore` (disposable loopback test rehearsal only) | `infra/backup/studio_backup.py` |
| **CI/CD Workflows** | GitHub Actions `.github/workflows/foundation.yml` (`verify` on `ubuntu-24.04`, `mobile` on `ubuntu-24.04`, `ios-compile` on `macos-15-intel`); **no deploy/CD job** | `.github/workflows/foundation.yml` |
| **Deployment Config** | **NONE** (only local dev PostgreSQL Compose `compose.dev.yml`; no Dockerfiles, prod Compose, Nginx, systemd, Vercel config, or deploy scripts) | N/A |

---

## 3. Scope & Verification Classification

### Evidence Classification Standard
- **VERIFIED:** Directly observed via executed command output, build output, test execution, or exact source/SQL inspection at `fdd1f2f`.
- **PARTIALLY VERIFIED:** Source/SQL/build verified directly, but live runtime execution against PostgreSQL, Chrome, or physical/emulated mobile devices could not run in this environment.
- **INFERRED:** Architectural or runtime deduction explicitly derived from verified code/config behavior.
- **NOT VERIFIED:** External infrastructure (Hostinger KVM1 VPS, DNS/TLS, Hostinger SMTP, Vercel, Apple/Google signing, physical mobile hardware) and live PostgreSQL/Flutter runtime suites not executable in this sandbox.

### Reviewed vs. Not Reviewed
- **Reviewed (Direct Source/SQL/Build Inspection at `fdd1f2f`):** Full Git ancestry and worktree state; all 26 SQL migrations and `schema.prisma` (58 models, 18 enums, 7 views, 147 FKs, 107 CHECKs, 30 triggers, 36 functions); all backend controllers, services, DTOs, guards, and platform infrastructure (`apps/backend/src/**`); all Dashboard BFF relays, session/onboarding handlers, and workspaces (`apps/dashboard/app/**`, `apps/dashboard/lib/**`); all Flutter mobile source files, manifests, and tests (`apps/mobile/lib/**`, `android/`, `ios/`, `test/`); `infra/backup/**`; `.github/workflows/foundation.yml`; `packages/api-contract/openapi.json`; milestone reports and decision registers (`docs/**`).
- **Executed Locally:** Prisma schema validation & client generation; Backend TypeScript build; Backend unit test suite (15/16 passed; 1 blocked by pre-S17-A `node_modules`); Backend OpenAPI regeneration & zero-drift diff; Ephemeral compiled API startup + `/api/v1/health` (200) & `/api/v1/health/ready` (503); Dashboard TypeScript typecheck & Next.js production build; Python backup policy unit test suite (3/3 passed).
- **Not Executed Locally (BLOCKED by Host Environment):** Live PostgreSQL 17 migration deployment & 230 backend integration tests (no PostgreSQL/Docker); 76 Dashboard HTTP/Chrome regression tests (no PostgreSQL/Chrome); `flutter analyze`, 68 Flutter tests, and Android/iOS/Web builds (no Flutter/Dart SDK); live `pg_dump`/`pg_restore` rehearsal (no PostgreSQL client tools/server); `pnpm install --frozen-lockfile` / `pnpm audit` (no `pnpm` binary or network in sandbox); Hostinger KVM1 VPS inspection (prohibited by safety boundaries); physical Android/iOS device QA.

---

## 4. Component Inventory & Integration Map (Phase 1)

### Component Inventory (`fdd1f2f`)

| Component | Path | Inventory Summary |
|---|---|---|
| **Backend API** | `apps/backend/src/` | 22 controllers, 33 services/helpers across 16 domain modules (`accounts`, `attendance`, `bookings`, `catalog`, `client-workflows`, `clients`, `entitlements`, `finance`, `identity`, `memberships`, `notifications`, `onboarding`, `operations-center`, `payments`, `platform`, `purchases`, `scheduling`, `studio`) |
| **Database & Migrations** | `apps/backend/prisma/` | `schema.prisma` (58 models, 18 enums), 26 SQL migrations (`20261104000100`–`20261130120000`), `infra/postgres/01-local-roles.sh`, `compose.dev.yml`, `apps/backend/src/local-seed.ts` |
| **OpenAPI Contract** | `packages/api-contract/openapi.json` | 142 HTTP operations, 135 component schemas (offline-generated via `dist/openapi.js`) |
| **Admin Dashboard** | `apps/dashboard/` | 29 App Router routes (26 pages + 3 API route handlers: `/api/session/[action]`, `/api/onboarding/[action]`, `/api/studio/v1/[...path]`), 18 `lib/*.ts` relay/domain helpers, 4 test files |
| **Client & Coach Mobile** | `apps/mobile/` | 10 Dart source files (`main.dart`, `api.dart`, `client.dart`, `client_views.dart`, `coach.dart`, `design_system.dart`, `language.dart`, `navigation.dart`, `records.dart`, `strings.dart`), 8 test files, Android/iOS/Web scaffolding, `tool/preview.dart` |
| **Backup & Recovery** | `infra/backup/` | `studio_backup.py`, `test_studio_backup.py`, `requirements.txt`, `README.md` |
| **Acceptance & Ops Scripts** | `scripts/s2a-acceptance.cjs` | Operator-only S2-A onboarding isolated harness |
| **CI Pipeline** | `.github/workflows/foundation.yml` | 3 jobs: `verify` (Node 22 + PG17 + Python + Chrome), `mobile` (Flutter 3.50.1 + Web + Android debug APK), `ios-compile` (macOS unsigned simulator) |

### Milestone & Cross-Component Dependency Map

```mermaid
flowchart LR
    MAIN["main (1fb9c22)<br/>Foundation, Catalog, Clients,<br/>Purchases/Payments, Scheduling,<br/>Bookings, Attendance Capture"] --> M1["M1 (e1bd6b4, PR #8)<br/>Onboarding, Registration/Recovery,<br/>Team, Multi-Coach, Membership Lifecycle<br/>(Migrations 17–20)"]
    M1 --> M2["M2 (c2cfab8, PR #9)<br/>Attendance Verification + Entitlement Ledger,<br/>Installments, Payment Auth/Credits/Corrections/Refunds<br/>(Migrations 21–23)"]
    M2 --> M3["M3 (5ba3e8c, PR #10)<br/>Notifications Outbox/Inbox, Client Workflows,<br/>Flutter Client/Coach App, Ops Center, Backup Rehearsal<br/>(Migrations 24–26)"]
    M3 --> M4["M4 (d091c30, PR #11)<br/>Flutter Branded UX, S13 Client, S14 Coach,<br/>S15 Reliability, S16 QA/Release Handoff"]
    M4 --> S17A["M5 S17-A (fdd1f2f)<br/>Prisma Config Effect 3.22.1 Override<br/>+ ReDoS Regression Unit Test"]
    S17A --> S17B["M5 S17-B (Current Gate)<br/>Functional Integration &<br/>Release Qualification"]
    S17B -.->|BLOCKED: Fix F-01..F-04| S17C["Recommended S17-C<br/>Staging-Gate Remediation"]
    S17C -.-> M6["M6 Isolated Staging"]
```

### Critical Cross-Component Dependencies
1. **Identity & Session Spine:** `app_user` + `auth_session` + `auth_token` -> enforced by `AccessGuard`/`Sessions.authorize` -> consumed by Next.js `__Host-*` cookie BFF (`lib/session.ts`) and Flutter `StudioApi` (`lib/api.dart`) + Socket.IO tickets (`realtime.ts`).
2. **Commercial -> Financial -> Service Chain:** `PackageVersion` -> `Purchase` (frozen JSON terms) -> `Payment` -> `PaymentAuthorization` -> `PaymentAllocation` / `Installment` / `CreditLot` / `FinancialCorrection` / `RefundCase` -> `finance_entry` views -> `Membership` activation -> `entitlement_entry` (`INITIAL_GRANT`).
3. **Scheduling -> Booking -> Attendance -> Entitlement Chain:** `ScheduledSession` (GiST Coach exclusion) -> `Booking` (exact `Membership` + `activeCommitment`) <-> `BookingChangeRequest` -> `SessionAttendance` / `AttendanceRevision` -> `AttendanceVerification` -> `entitlement_entry` (`CONSUMPTION -1`).
4. **Audit -> Notifications -> Operations Center Spine:** Every transactional mutation writes `audit_log` -> PostgreSQL trigger `notification_enqueue()` inserts `notification_outbox` (`IN_APP` + `EMAIL`) -> `notification_inbox` (when dispatched) & `OperationsCenter` queues/reports/exports.

---

## 5. Validation Evidence (Phase 2)

Executed on 1 December 2026 against extracted candidate `fdd1f2fe5b51daa15bcb54b78d544ad50c2f31af` in `/tmp/s17b-candidate` (Node `v20.19.5`, Python `3.12`, `cryptography 41.0.7`).

| Command | Component | Result | Notes |
|---|---|---|---|
| `prisma validate --schema prisma/schema.prisma` | Backend / DB | **PASS** | Validated all 58 models and 18 enums cleanly with Prisma `6.19.3` (synthetic loopback env URLs). |
| `prisma generate --schema prisma/schema.prisma` | Backend / DB | **PASS** | Generated Prisma Client `6.19.3` in 1.09s inside isolated `/tmp/s17b-candidate`. |
| `tsc -p tsconfig.json` | Backend | **PASS** | Zero TypeScript errors across all 16 backend modules. |
| `node --test test/*.unit.test.cjs` | Backend | **FAIL** *(15 PASS / 1 BLOCKED-ENV)* | 15/16 unit tests passed (Argon2, permissions, Riyadh calendar, membership lifecycle, onboarding encryption). 1 test (`effect-advisory.unit.test.cjs`) timed out (`ETIMEDOUT`, 6.03s) **solely because** offline sandbox copied `node_modules` from `487872d` (`effect@3.21.0`) and lacks `pnpm`/network to install `effect@3.22.1`. Confirmed `pnpm-workspace.yaml:8` and `pnpm-lock.yaml:10,758,1566,1816` pin `effect@3.22.1`, and verified the regression genuinely detects vulnerable `3.21.0`. |
| `node dist/openapi.js` + `diff` vs committed `openapi.json` | Backend / Contract | **PASS** | Regenerated 142 operations / 135 schemas; byte-for-byte `OPENAPI_IDENTICAL` (zero drift). |
| Ephemeral `node dist/main.js` + `GET /api/v1/health` & `/health/ready` | Backend | **PASS** | Process started cleanly on loopback; `/health` returned `200 {"status":"ok"}`; `/health/ready` failed closed with `503 {"code":"DATABASE_UNAVAILABLE","requestId":"..."}`; redacted structured stdout logs verified. |
| `node --env-file=.env --test --test-concurrency=1 apps/backend/test/*.integration.test.cjs` | Backend | **BLOCKED** | No PostgreSQL 17 server or Docker available in sandbox host. (Historical S17-A report claimed 230/230 pass on Node 22/PG17 — **NOT independently re-verified here**.) |
| `tsc --noEmit` | Dashboard | **PASS** | Zero TypeScript errors across all 29 routes and 18 `lib/*` modules. |
| `NEXT_TELEMETRY_DISABLED=1 next build` | Dashboard | **PASS** | Next.js `16.4.5` (Turbopack) compiled in 5.2s, TypeScript in 9.3s, 23/23 static pages + all 29 dynamic/static routes emitted cleanly. |
| `pnpm test:dashboard` (HTTP + Chrome regression) | Dashboard | **BLOCKED** | Requires live PostgreSQL 17 template database and `google-chrome`; neither present in sandbox. (Historical S17-A report claimed 76/76 pass — **NOT re-verified here**.) |
| Dashboard Linting | Dashboard | **NOT RUN** | No ESLint configuration or `lint` script exists in root or workspace `package.json`. |
| `flutter analyze` | Mobile | **BLOCKED** | Flutter/Dart SDK not installed in sandbox (`flutter: command not found`). |
| `flutter test` | Mobile | **BLOCKED** | Flutter/Dart SDK not installed in sandbox. (Historical M4 report claimed 68/68 pass — **NOT re-verified here**.) |
| `flutter build apk --debug` / `flutter build web` / `flutter build ios` | Mobile | **BLOCKED** | No Flutter SDK, Android SDK, or macOS/Xcode in sandbox. |
| `python3 -m unittest discover -s infra/backup -v` | Backup / Infra | **PASS** | 3/3 policy unit tests passed in 0.342s (`keys`, `production/shared name refusal`, `retention dry-run`). |
| `python3 infra/backup/studio_backup.py backup/restore` | Backup / Infra | **BLOCKED** | Requires live PostgreSQL 17 test DB + `pg_dump`/`pg_restore`/`psql` client binaries (absent in sandbox). |
| `pnpm install --frozen-lockfile` & `pnpm audit` | Repository | **BLOCKED** | `pnpm` binary and network absent in sandbox. Lockfile consistency inspected statically (`pnpm-workspace.yaml` matches `pnpm-lock.yaml` v9; `apps/mobile/pubspec.yaml` matches `pubspec.lock`). |

---

## 6. Database Qualification (Phase 3)

### Static Schema & Migration Audit (VERIFIED via Direct SQL & Prisma Inspection)
- **Inventory:** 58 Prisma models = 58 SQL tables (zero table/column-name drift), 18 enums (100% parity), 7 SQL-only financial views (`installment_position`, `refund_hold`, `finance_source`, `financial_posting`, `payment_position`, `credit_position`, `purchase_position`), **26 sequential migrations** (`20261104000100_foundation` through `20261130120000_m3_operations_center`), 147 active foreign keys (**100% `ON DELETE RESTRICT`**, zero `CASCADE`, 1 deferred FK), 14 active partial unique indexes, 1 GiST exclusion constraint (`scheduled_session_coach_overlap` using `btree_gist`), 107 CHECK constraints, 30 triggers (23 row + 7 `DEFERRABLE INITIALLY DEFERRED` constraint triggers), and 36 functions (11 `SECURITY DEFINER`, all with `SET search_path = pg_catalog` and `REVOKE ALL FROM PUBLIC`).
- **Role Architecture:** `infra/postgres/01-local-roles.sh` provisions `studio_api` (`LOGIN`), `studio_reporting` (`NOLOGIN`, zero grants), and `studio_worker` (`NOLOGIN`, zero grants), and revokes `PUBLIC CREATE` on `public`. `commission_private` schema exists, empty, with access revoked from all ordinary roles.
- **Initialization Prerequisite:** Migration #1 fails unless `studio_api`, `studio_reporting`, and `studio_worker` exist first. Staging/production PostgreSQL instances (non-Docker) must run an equivalent role-provisioning script before `prisma migrate deploy` and allow `btree_gist` creation.

### Live Isolated Database Rehearsal Status
- **Status:** **BLOCKED** — PostgreSQL 17 / Docker is not available on this host, so fresh-DB migration deployment and live schema/seed execution were **not** performed.

### Concrete Database Findings Identified in SQL Audit
1. **Unscoped `UPDATE` on 4 security tables (`F-16`):** `20261104000100_foundation:255` grants full table `UPDATE` to `studio_api` on `auth_session`, `auth_token`, `staff_grant`, and `idempotency_key` (allowing mutation of provenance/digest/expiry columns), unlike all later tables which enforce column-scoped `UPDATE`.
2. **Unconstrained `staff_profile` INSERT (`F-16`):** `20261129090000_m1_account_operations:79` grants direct `INSERT` on `staff_profile` to `studio_api` with no trigger verifying `app_user.role = 'STAFF'`.
3. **`notification_outbox` CHECK defects (`F-16`):** `20261130100000_m3_notifications:19` (`(state='LEASED')=(lease_id IS NOT NULL AND lease_until IS NOT NULL)`) permits a dangling single lease column when `state <> 'LEASED'`; line `21` is a complete tautology across all 6 states; no trigger guards against regressing `DELIVERED` outbox rows.
4. **Unguarded numeric cast (`F-16`):** `guard_correction_source()` (`20261129130000:480`) casts `(original.terms->>'price')::numeric` without regex/type guard (unlike `guard_finance_entry()` at `:288`).
5. **Missing FK indexes (`F-16`):** `finance_entry(original_entry_id)` has only a partial unique index `WHERE kind = 'REVERSAL'`, leaving `REFUND_RETURNED` lookups (`guard_finance_entry()` `:348`) unindexed; 7 additional FKs lack leading indexes (`booking_change_request.target_session_id`, `session_attendance.served_coach_id`, `session_attendance.served_session_type_id`, `attendance_revision.submitted_by_id`, `payment.verified_by`, `client_coach_assignment.assigned_by`, `client_coach_assignment.ended_by`).
6. **Prisma vs. SQL Drift (`F-16`):** 25 M2/M3 columns declare `@default(now())` in `schema.prisma` vs `DEFAULT clock_timestamp()` in SQL (causes `prisma migrate diff` drift); 2 compound `UNIQUE` constraints (`booking_membership_key`, `attendance_revision_booking_key`) and 6 compound FKs exist in SQL only.
7. **Incremental Upgrade Hazards (Documented for Future Upgrades):** Migration #21 (`20261129110000:55,79-85`) fails if any historical `MEMBERSHIP_ACTIVATED` audit row had a non-`ADMIN` actor or malformed `activatedAt`; Migration #23 (`20261129130000:2`) adds `entitlement_reason_required` retroactively to fix a 3-valued-logic NULL bug from #21.
8. **Minor Hygiene (`F-21`):** `payment_guard_verification()` (`20261113000100:15`) omits `SET search_path = pg_catalog`; 5 trigger functions omit `REVOKE ALL FROM PUBLIC`; `guard_financial_workflow_commit()` is defined twice in `20261129130000:394,502`.

---

## 7. Business Workflow & Data Consistency Qualification (Phases 4 & 5)

| Workflow | Status | Verified Strengths | Verified Defects / Gaps |
|---|---|---|---|
| **A. Client Onboarding & Accounts** | **FAIL (BLOCKER)** | 256-bit tokens, SHA-256 digests, AES-256-GCM sealed payloads, 80ms timing pad, 60s cooldown / 5/hr rate limit, per-tab password flow correlation. | **`F-02` [BLOCKER]:** No email/SMTP adapter or dispatcher daemon -> self-registration, invited users post-`accept-invitation`, and password resets are permanently stranded. **`F-03` [BLOCKER]:** `ONBOARDING_DELIVERY_KEY`/`DASHBOARD_ORIGIN` fail late (503); no staging Admin bootstrap. **`F-12` [HIGH]:** `STAFF`/`COACH` have no password recovery. **`F-21` [LOW]:** `HA-UI-01` duplicate notice in `onboarding-flow.tsx`. |
| **B. Package & Membership Lifecycle** | **PARTIAL (HIGH)** | Immutable published versions, frozen `Purchase.terms`, concurrent memberships, Riyadh inclusive dates, future `startsOn`, confirmed-booking lock before suspend/terminate. | **`F-11` [HIGH]:** Partial unique index on `(client_id, package_version_id)` blocks renewing/repurchasing the same catalog version. **`F-18` [MEDIUM]:** Cannot terminate `SCHEDULED` membership, cannot early-resume fixed-end suspension, cannot cancel future suspension. |
| **C. Financial Workflow** | **PARTIAL (HIGH)** | Conserved canonical views (`net_cash = unapplied + credit + settled + restricted`), acyclic lock order, deferred constraint triggers, atomic audit, refund hold reservation & reconciliation. | **`F-08` [HIGH]:** Read-only `GET /finance/purchases[/:id]` & installment history take exclusive `FOR UPDATE` locks on up to 51 purchases. **`F-09` [HIGH]:** BFF drops `RefundResolution.state`. **`F-10` [HIGH]:** Staff `payment.record` blocked in Dashboard. **`F-20` [MEDIUM]:** `FinanceService.detail()` omits `UNALLOCATION`/`CREDIT_APPLY` from `allocations` list. |
| **D. Booking & Scheduling** | **FAIL (BLOCKER)** | GiST Coach overlap + post-session buffer exclusion, post-lock `clock_timestamp()` check, exact Membership selection, pending reserves nothing, atomic approval revalidation. | **`F-01` [BLOCKER]:** Client Mobile `GET /client-workflows/sessions` fails HTTP 400 due to microsecond timestamps. **`F-06` [HIGH]:** Admin cancel allows cancelling verified bookings & strands unverified attendance. **`F-18` [MEDIUM]:** `requireClient()` ignores `DISABLED` clients; `change()` accepts cancelled/past/full targets; orphaned change requests; `requiresReview` missing from Ops queues; cancelled session does not cancel/notify bookings. Waitlist, Coach availability, workload warnings, and Client overlap check are **unimplemented**. |
| **E. Attendance & Entitlements** | **FAIL (BLOCKER)** | Atomic `attendance_verification` + `-1 CONSUMPTION` debit via deferred trigger `verification_requires_debit`; verified bookings excluded from `activeCommitment` (no double-count). | **`F-02` [BLOCKER]:** All attendance writes (`submit`, `return`, `reaffirm`, `verify`) hard-gated behind programmatic `attendanceCaptureForTesting` -> `409 WORKFLOW_NOT_ENABLED` in staging/prod. **`F-07` [HIGH]:** `serviceEligibility()` checks `effectiveStatus(m, now)` at verify time, blocking verification of legitimate past sessions after expiry/suspension. **`F-14` [HIGH]:** `ATTENDED`-only outcome (no `NO_SHOW`/retraction); `adjust`/`reverse` ignore confirmed commitments. |
| **F. Coach Workflow** | **FAIL (BLOCKER)** | Strict own-Coach schedule/roster/assignment isolation (`404`/`403`), multiple concurrent Coaches per Client, immutable served attribution snapshot. | Blocked by **`F-02`** (cannot submit/reaffirm under `main.ts`) and **`F-14`** (cannot retract mistaken `ATTENDED` after return). Minor: `history()` exposes `verification.membershipId` & `adminId` to Coaches (`F-21`); no notifications on Coach-Client assignment changes. |
| **G. Notifications** | **FAIL (BLOCKER)** | Transactional `audit_log` trigger enqueue (`notification_enqueue`), `FOR UPDATE SKIP LOCKED` 30s leases, exponential backoff (max 8 attempts), EN/AR templates. | **`F-02` [BLOCKER]:** No dispatcher timer/worker, no SMTP adapter, and `notificationsForTesting` blocks dispatch/replay -> inboxes stay permanently empty. **`F-13` [HIGH]:** 3x/2x duplicate notifications on approved booking changes; unbounded `NOTIFICATION_PAUSED` queue pollution. **`F-20` [MEDIUM]:** Disabled recipient misclassified as `TRANSPORT_FAILED`; random UUIDv4 ordering; missing events (session cancel/edit to clients, payments/refunds/credits, entitlement adjustments, reminders). |

### Cross-Domain Data Consistency Audit Summary (Phase 5)
- **Verified Strong:** Financial conservation across all 11 posting kinds; no double-counting between `activeCommitment` and verified `CONSUMPTION`; strict `ON DELETE RESTRICT` referential integrity; transactional atomicity of domain writes + `audit_log` + `idempotency_key`; acyclic lock hierarchy across financial and booking writers.
- **Verified Consistency Defects:**
  1. `CANCELLED` booking can hold an active `AttendanceVerification` + `-1 CONSUMPTION` debit (`F-06`).
  2. Cancelled bookings with unverified attendance stay permanently stuck in `ATTENDANCE_REVIEW`/`ATTENDANCE_RETURNED` queues (`F-06`).
  3. Legitimate attended sessions inside membership validity become permanently unverifiable if verified after `validThrough` or post-session suspend/terminate (`F-07`).
  4. `EntitlementService.adjust()/reverse()` can drop `unitBalance` below `activeCommitment`, causing later verification failures (`F-14`).
  5. `FinanceService.detail()` `allocations` array contradicts its own `settledAmount` after unallocations or credit applications (`F-20`).
  6. Direct Admin booking cancel/reject leaves open `BookingChangeRequest` rows orphaned (`F-18`).

---

## 8. API & Application Contract Integration Matrix (Phase 6 & Phase 7)

### Cross-Surface Compatibility Matrix

| Feature / Domain | Backend (`/api/v1`) | Admin Dashboard (BFF + UI) | Client Mobile (`apps/mobile`) | Coach Mobile (`apps/mobile`) | Qualification Result |
|---|---|---|---|---|---|
| **Login / Refresh / Logout** | `POST /auth/{login,refresh,logout}` (300s JWT, 7d session) | Cookie BFF + CSRF + Origin (`lib/session.ts`); login 429 mapped generically; account switch skips old-session revoke | `StudioApi` (in-memory JWT, secure refresh); **FAIL**: `logout()` sends expired Bearer -> 401 (`F-05`) | Same `StudioApi` (`F-05`) | **FAIL (`F-05`, `F-03`)** |
| **Onboarding / Recovery** | `POST /users/invite`, `/auth/{accept-invitation,verify-email,setup-password,register,request-password-reset,reset-password}` | `/clients/new`, `/setup`, `/verify-email`, `/setup-password`, `/register`, `/recover`, `/reset-password`; `HA-UI-01` duplicate notice | Neutral `POST /auth/request-password-reset` on login & profile | Neutral recovery on login (unsupported for COACH role -> silent 202, `F-12`) | **FAIL (`F-02`, `F-12`)** |
| **Catalog & Studio Settings** | `/packages/*`, `/session-types/*`, `/studio-settings` | Catalog dashboard on `/`; **no UI/BFF for `/studio-settings`** (`SAR`/`Asia/Riyadh` hardcoded) | N/A | N/A | **PARTIAL (`F-20`)** |
| **Clients & Team / Grants** | `/clients/*`, `/team/*`, `/staff-grants/*`, `/coach-assignments/*` | `/clients`, `/clients/[id]`, `/team`; Staff `payment.record` blocked (`F-10`); 11 phantom grants accepted (`F-17`) | Read-only `/me/client-profile` | Scoped `/coach-assignments` (`/my-clients`) | **FAIL (`F-10`, `F-17`)** |
| **Purchases & Memberships** | `/purchases/*`, `/memberships/*`, `/entitlements/*` | `/commercial`, `/purchase-funding`, `/memberships`, `/entitlements`; dead retry code in `entitlements/workspace.tsx` | `/entitlements/memberships[/:id]` (truthful unknown kind, paginated ledger) | Properly excluded | **PARTIAL (`F-11`, `F-18`, `F-20`)** |
| **Payments, Installments, Credits, Corrections, Refunds** | `/payments/*`, `/finance/*` | `/commercial`, `/finance`, `/financial-integrity`; **drops `RefundResolution.state`** (`F-09`); Staff nav missing (`F-10`); `FOR UPDATE` reads (`F-08`) | Own purchases/payments/credits/refunds/history + `POST /finance/refunds` (`UNAPPLIED` only); Arabic digits normalized | Properly excluded | **FAIL (`F-08`, `F-09`, `F-10`)** |
| **Scheduling & Bookings** | `/scheduling/*`, `/bookings/*`, `/client-workflows/*` | `/scheduling`, `/bookings`, `/booking-workflows`; missing sidebar links to `/bookings` & `/attendance` | **BROKEN**: `GET /client-workflows/sessions` sends 6-digit microseconds -> HTTP 400 (`F-01`) | `GET /scheduling/my-sessions` (`UTC+3` midnight `.000Z`, unaffected by `F-01`) | **FAIL (`F-01`, `F-06`)** |
| **Attendance** | `/attendance/*` (all writes gated by `attendanceCaptureForTesting`) | `/attendance` + verification queue; blocked in runtime (`F-02`) | Verified outcomes visible via ledger | Roster, `submit`, `reaffirm`, return review; blocked in runtime (`F-02`); missing 5 attendance error translations | **FAIL (`F-02`, `F-07`, `F-14`)** |
| **Notifications** | `/notifications/*` (dispatch/replay gated by `notificationsForTesting`) | `/notifications`; local timezone display (`F-20`) | Inbox, unread filter, read toggle, preferences, category deep-links; empty in runtime (`F-02`) | Inbox, preferences, category routing; missing unread filter; empty in runtime (`F-02`) | **FAIL (`F-02`, `F-13`)** |
| **Operations Center** | `/operations/{queues,report,audit,readiness,exports}` | `/operations-center`; matches all fields; raw ISO display (`F-20`) | Properly excluded | Properly excluded | **PARTIAL (`F-06`, `F-13`)** |

### Permission Implementation Review Summary (Phase 7)
- **Verified Strong:** Fail-closed global `AccessGuard` (every route decorated with `@Public()` or `@RequireAction(...)`); live DB state/session/grant validation on every request; explicit AND checks on dual-permission audit/export endpoints; strict Client/Coach resource ownership; mobile hard-blocks `ADMIN`/`STAFF` (`MOBILE_ROLE_UNSUPPORTED`); `commission_private` and `/admin/commissions` remain completely sealed.
- **Verified Permission Defects:**
  1. **BFF vs. Backend RBAC Conflict (`F-10`):** Backend + Team UI allow Staff `payment.record`, but `commercial-relay.ts:68` & `commercial/page.tsx:17` hard-block non-`ADMIN`. Staff `payment.correction.request` is allowed in `/financial-integrity/page.tsx:11` but hidden from sidebar navigation (`catalog/dashboard.tsx:298`).
  2. **11 Dormant/Phantom Staff Grants (`F-17`):** `PUT /api/v1/staff-grants/:id/:permission` accepts 11 unimplemented permissions with `204`, writes DB & audit rows, and disconnects sockets, while `hasAction()` (`permissions.ts:113-120`) always denies them and `teamView()` hides them.
  3. **Inconsistent Actor Fencing on Legacy Dashboard Relays (`F-17`):** M1/M2/M3 relays check `X-Studio-Actor`, but legacy Catalog, Scheduling, Bookings, Attendance, and Purchase Funding write relays do not.
  4. **BFF Rate-Limit Collision (`F-03`):** Single shared IP bucket (`120/60s`) for all Dashboard users behind Next.js BFF + Nginx without `trust proxy`.

---

## 9. Mobile Reliability Review (Phase 8)

**Important Qualification Notice:** No physical Android/iOS device, emulator, or live Flutter SDK test execution was performed during this qualification (`BLOCKED`). Findings below are derived from complete line-by-line inspection of `apps/mobile/lib/*.dart`, `test/*.dart`, `AndroidManifest.xml`, `build.gradle.kts`, and `Info.plist`.

### Verified Strengths
- **Strict API URL Validation (`main.dart:13-24`, `api.dart:45-62`):** No hardcoded production URL; requires `https://` in release/profile, restricts HTTP to debug loopback (`localhost`, `127.0.0.1`, `10.0.2.2`), requires trailing `/api/v1/`.
- **Idempotency & Duplicate Prevention (`api.dart:35-42, 281-320`):** Single active `PendingCommand` with 192-bit random `Idempotency-Key`, immutable across retries; clears on definitive 4xx, retains on 5xx/429/network interruption.
- **Session & Navigation Fencing (`api.dart:126,140,248`, `main.dart:124-126`, `records.dart:42,61,78`):** `_epoch` revokes stale rotated tokens; `generation` counters fence pagination/detail responses; `MaterialApp` keyed on `actorId:role` tears down all private routes/drafts on logout/role change/switch.
- **Accessibility & Bilingual Design (`design_system.dart`, `navigation.dart`, `language.dart`, `strings.dart`):** All 6 foreground tokens verified >= 4.5:1 WCAG AA contrast; 48x48dp touch targets; `Semantics(header/liveRegion)`; Arabic RTL with LTR-isolated dates/amounts and Arabic-Indic numeral normalization; live language switching; responsive `NavigationBar` / `NavigationRail` with >1.5x text-scale icon-only fallback; `StudioDraftGuard` back-navigation confirmation.
- **Platform Hardening:** Android `allowBackup="false"`, release cleartext blocked, iOS ATS HTTPS enforced, no committed release keystores.

### Verified Mobile Defects & Gaps
1. **`F-01` [BLOCKER]:** `client.dart:32-35, 357` & `client_views.dart:447-448, 515` send 6-digit microsecond ISO timestamps rejected 400 by Backend `ScheduleWindowDto`.
2. **`F-05` [HIGH]:** `api.dart:335-359` `logout()` omits `refreshToken` when `_access != null`, failing server-side session revocation with 401 whenever idle >=5 minutes.
3. **`F-19` [MEDIUM]:**
   - Offline cold launch permanently wipes stored refresh token before HTTP send (`api.dart:190-201, 219`).
   - `_clear()` (`api.dart:149-161`) does not clear `_refreshFlight = null` (mid-refresh account-switch race); failed `GET /me` after login leaves orphaned refresh token in secure storage (`api.dart:176-177`).
   - No native Android `FLAG_SECURE` (`MainActivity.kt`) or iOS `SceneDelegate` blur overlay (task-switcher screenshot race); resume from background does not revalidate `/me`; `followRedirects` left `true` (`api.dart:91-103`); iOS Keychain persists across uninstall; missing `CFBundleLocalizations` (`en`, `ar`) in `Info.plist`.
   - ~14 backend error codes lack localized strings in `strings.dart:11-76` (including `REFUND_EXCEEDS_RECEIPT`, `WORKFLOW_NOT_ENABLED`, `ATTENDANCE_REVISION_STALE`, `SESSION_NOT_STARTED`).
4. **`F-21` [LOW]:** `coach.dart:231` uses non-mirrored `Icons.chevron_right` in RTL; `Login` omits client-side empty email/password validation (`main.dart:226-240`); `ClientRefundForm` omits `amount <= availableAmount` validation; Coach lacks Profile screen & Inbox Unread filter.

### Areas Strictly Requiring Physical-Device QA (Before Beta / Release)
All 58 pending cases in `docs/milestone-4/qa/s16-qa-handoff.md` remain **NOT EXECUTED**, specifically requiring real hardware for: (1) live non-mocked TLS/API end-to-end execution (reproducing `F-01`/`F-05`); (2) real Android Keystore & iOS Keychain persistence/uninstall/biometric behavior; (3) OS Recents / App Switcher snapshot leakage & process death; (4) real Wi-Fi/cellular handoff, airplane-mode cold launch, and captive portals; (5) native Arabic IME numeric input, password-manager autofill, and 200% Dynamic Type on 320–360dp viewports; (6) TalkBack & VoiceOver traversal; (7) release-signed builds verifying `kDebugMode == false` blocks loopback HTTP.

---

## 10. Backup & Recovery Qualification (Phase 9)

### Inspected Tooling (`infra/backup/studio_backup.py`)
- **Encryption & Integrity (VERIFIED):** Streams `pg_dump --format=custom --no-owner` directly into AES-256-GCM ciphertext with random 96-bit nonce and `MAGIC` AAD (`studio_backup.py:43-54`), `0o600` file permissions, private `0o700` directory, 32-byte external `0o600` key file, SHA-256 checksum, and HMAC-SHA256 authenticated manifest (`manifestMac` with derived subkey, `lines 36-38, 55-58`).
- **Restore Verification Logic (VERIFIED):** Verifies `manifestMac`, SHA-256, and GCM auth tag before creating target DB (`lines 62-71`); restores into fresh `studio_restore_test_*` DB; verifies 17 table row counts, 4 canonical ledger/financial totals, and `studio_api` append-only ACLs (`lines 29-35, 74-81`); drops temporary DB in `finally`.
- **Executed Local Validation:** `python3 -m unittest discover -s infra/backup -v` -> **PASS (3/3)** (key permissions/length, refusal of production/shared DB names, 30d/12w/12m dry-run retention math).
- **Live Isolated Restoration Rehearsal:** **BLOCKED** — `pg_dump`, `pg_restore`, `psql`, and a PostgreSQL 17 server are unavailable on this host.

### Remaining Backup & Recovery Gaps (`F-15` [HIGH], `F-21` [LOW])
1. **Test-Only Scope:** `studio_backup.py:11` hardcodes refusal of any DB name not matching `studio_[a-z0-9_]*test_[a-z0-9]+` and any non-loopback host. No staging/production backup script, systemd timer/cron, off-VPS storage target, key custody procedure, or failure alerting exists (O-12 unfulfilled).
2. **Post-Restore Operational Runbook Gaps:** `restore()` does not cover revoking recovered `auth_session` rows (preventing resurrected revoked sessions), pausing/clearing pending `notification_outbox`/`onboarding_delivery`/`recovery_delivery` rows, or reconciling external payment/payout state after RPO gap.
3. **Configuration & Secrets Recovery:** No documented/rehearsed procedure for recovering `.env`, `AUTH_SIGNING_KEY`, `DASHBOARD_CSRF_KEY`, `ONBOARDING_DELIVERY_KEY`, Nginx/TLS certs, or backup encryption keys.
4. **Minor Script Hardening (`F-21`):** `retention()` (`studio_backup.py:85-96`) does not verify `manifestMac` before parsing manifest JSON; `restore()` (`lines 68-69`) streams decrypted bytes to a `0o600` temp file before `decrypt.finalize()` confirms the GCM tag (temp dir is deleted on failure and no DB creation happens, but unauthenticated bytes briefly touch temp disk).

---

## 11. Staging Preparation Checklist (Phase 10)

*Hostinger KVM1 VPS (documented planning envelope: 1 vCPU / 4 GB RAM / 50 GB NVMe) was NOT accessed or configured per safety boundaries; its actual state is **NOT VERIFIED**.*

| Area | Requirement for Isolated M6 Staging | Status | Notes / Evidence |
|---|---|---|---|
| **Server & OS** | Provisioned Ubuntu 24.04 LTS VPS, firewall (`ufw`: 22/80/443 only), SSH key-only, non-root deploy user, swap & memory limits verified under KVM1 4 GB budget | **NOT VERIFIED** | VPS not accessed; KVM1 memory caps (`architecture-review.md`) are unmeasured estimates. |
| **Database (PostgreSQL 17)** | PostgreSQL 17 + `btree_gist`, pre-created `studio_api`/`studio_reporting`/`studio_worker` roles, `REVOKE CREATE ON SCHEMA public FROM PUBLIC`, 26 migrations deployed via `MIGRATION_DATABASE_URL`, `connection_limit` tuned (currently hard-capped `1..4`) | **REQUIRED** | Schema & role script verified; live migration execution blocked locally (`F-04`). |
| **Backend Packaging & Service** | Built NestJS artifact (`apps/backend/dist/main.js`), systemd unit or container, `trust proxy` enabled, rate-limit keying fixed for BFF (`F-03`), staging-safe switches for attendance & notifications (`F-02`) | **BLOCKED** | Blocked by `F-02` and `F-03` (no packaging, no `trust proxy`, workflows disabled under `main.ts`). |
| **Dashboard Packaging & Service** | Built Next.js 16 production server (`next build` + `next start` or Vercel staging), `DASHBOARD_ORIGIN` exact HTTPS match, `API_BASE_URL` loopback/HTTPS, security headers (`next.config.*` / Nginx) | **REQUIRED** | Build verified (`PASS`); no `next.config.*` or deployment unit exists. |
| **HTTPS & Reverse Proxy (Nginx)** | Valid TLS certs (Let's Encrypt) for staging Dashboard & API domains; Nginx sets `Host $host` (required by `trustedOrigin()` in `lib/session.ts:20-24`), `X-Forwarded-For`/`X-Forwarded-Proto`, WebSocket upgrade for Socket.IO, body size caps, HSTS/CSP/X-Frame-Options | **REQUIRED** | `__Host-ss_*` cookies require HTTPS; no Nginx config exists in repo. |
| **CORS** | Keep REST CORS closed for same-origin BFF & native mobile; if staging Flutter Web is hosted on a separate origin, configure strict origin allowlist or same-origin Nginx routing | **VERIFIED (Code)** | `app.ts` intentionally omits wildcard CORS; Socket.IO allows only `DASHBOARD_ORIGIN` (`realtime.ts:27-33`). |
| **Environment & Secrets** | Separate staging `.env` (`0o600`, outside Git) with unique 32-byte hex `AUTH_SIGNING_KEY`, `DASHBOARD_CSRF_KEY`, `ONBOARDING_DELIVERY_KEY`, separate DB passwords; fail-fast validation at boot (`F-03`) | **REQUIRED** | `.env.example` verified; `ONBOARDING_DELIVERY_KEY` & `DASHBOARD_ORIGIN` currently fail late (`503`). |
| **Health Checks** | External/systemd probe on `GET /api/v1/health` (200) and `GET /api/v1/health/ready` (200 with DB, 503 without DB) | **VERIFIED (Code)** | Verified directly against compiled candidate `fdd1f2f`. |
| **Logging & Monitoring** | Stdout JSON log retention/rotation (journald/logrotate), disk/RAM/WAL alerts, 5xx & `RETRY_TRANSACTION` alerting, TLS expiry check | **REQUIRED** | Structured redacted stdout logging verified (`platform/http.ts:24-27`); no alerting/monitoring exists. |
| **Backup Schedule & Recovery** | Staging-capable encrypted daily `pg_dump` script (extending `studio_backup.py` beyond `DISPOSABLE_TEST_ONLY`), off-VPS copy, external key custody, tested restore drill + session/outbox cleanup runbook | **BLOCKED** | Blocked by `F-15` (tool refuses non-test DBs; no off-VPS job or live restore rehearsal). |
| **Mobile API Connectivity** | Staging HTTPS API URL ending in `/api/v1/` passed via `--dart-define=API_BASE_URL=...`; `F-01` timestamp fix & `F-05` logout fix merged before mobile staging QA | **BLOCKED** | Blocked by `F-01` (400 on Client sessions) and `F-05` (401 on idle logout). |
| **Synthetic Staging Accounts** | Staging Admin bootstrap mechanism (`F-03`), synthetic Client A/B, Coach A/B, Staff (with tested grants), synthetic catalog/packages/sessions — zero production customer data | **BLOCKED** | Blocked by `F-03` (`local-seed.ts` refuses `NODE_ENV=production` / non-loopback). |
| **Email Sandbox** | Non-production SMTP sandbox (e.g. Mailpit/Mailhog/sandbox SMTP) wired to `OnboardingDeliveryService`, `RecoveryDeliveryService`, and `Notifications` dispatcher with hard non-production recipient guardrails | **BLOCKED** | Blocked by `F-02` (no email adapter or dispatcher exists). |
| **Payment Sandbox / Mock** | Manual SAR receipt workflow (`CASH`/`BANK_TRANSFER`/`MADA`/`STC_PAY`) uses synthetic receipt references only; no live payment gateway exists | **VERIFIED (Scope)** | Confirmed no external payment SDK exists; synthetic receipts only. |
| **Deployment & Rollback Plan** | Documented, reproducible deploy script (`prisma migrate deploy` + build + zero-downtime/drain restart + smoke check); forward-only DB rollback rule (no down migrations; drain writers before rollback; restore snapshot if schema-breaking) | **REQUIRED** | Not yet authored or rehearsed; note M2 S5 report warns older booking binaries are unsafe after entitlement postings. |

---

## 12. Prioritized Findings Register (Phase 11)

### BLOCKER Findings (Prevent Proceeding to Isolated Staging)

#### `F-01` — Client Mobile Microsecond Timestamps Rejected with HTTP 400 by Backend
- **Severity:** BLOCKER
- **Component:** Client Mobile (`apps/mobile`) / Backend Contract (`apps/backend`)
- **Exact Location:** `apps/mobile/lib/client.dart:32-35, 357`; `apps/mobile/lib/client_views.dart:447-448, 515`; `apps/backend/src/scheduling/scheduling.dto.ts:6, 64, 68`; `apps/backend/src/client-workflows/client-workflow.controller.ts:36`
- **Evidence:** `client.dart:32` initializes `DateTime.now().toUtc()` and passes `.toIso8601String()` as `from`/`until`. On Dart VM (Android/iOS), `DateTime.now()` includes microseconds (6 fractional digits, e.g. `2026-12-01T00:53:12.123456Z`). `ScheduleWindowDto` enforces `offsetInstant = /...(?:\.\d{1,3})?(?:Z|...)/`, allowing at most 3 fractional digits.
- **Description & Impact:** Client "Available Sessions" and "Reschedule Target Picker" fail with HTTP 400 `INVALID_INPUT` ~99.9% of the time against the real NestJS API. Completely breaks Client mobile booking discovery and rescheduling.
- **Reproduction:** Launch Flutter Client app against live NestJS API -> open Bookings -> Available sessions (or Reschedule) -> observe `400 INVALID_INPUT` on `GET /api/v1/client-workflows/sessions?from=...123456Z&until=...`.
- **Recommended Remediation:** Truncate mobile query instants to seconds or milliseconds (e.g. `DateTime.utc(t.year, t.month, t.day, t.hour, t.minute, t.second).toIso8601String()`), and add a shared contract test verifying real `offsetInstant` regex matching (and/or accept up to 6 fractional digits in `offsetInstant` if consistent with PG `timestamptz(6)`).
- **Suggested Slice:** `S17-C1` (Mobile-Backend Contract & Auth Fixes)
- **Acceptance Criteria:** Client `sessions` and reschedule picker send <=3 fractional digits (`.000Z` or whole seconds); backend accepts 100% of calls; mobile test asserts `offsetInstant` compliance.
- **Required Validation:** Flutter unit/widget contract test + live staging API smoke test.

#### `F-02` — Core Workflows Permanently Disabled / Undelivered Under `main.ts` Runtime
- **Severity:** BLOCKER
- **Component:** Backend (`apps/backend`) — Platform Config, Attendance, Notifications, Onboarding, Recovery
- **Exact Location:** `apps/backend/src/platform/config.ts:4-15, 43-44`; `apps/backend/src/attendance/attendance.service.ts:175-183, 397-398, 446-447, 738`; `apps/backend/src/notifications/notification.service.ts:206, 242-257`; `apps/backend/src/onboarding/delivery.service.ts:15-66`; `apps/backend/src/accounts/recovery-delivery.service.ts:12-130`
- **Evidence:** `loadConfig()` never sets `attendanceCaptureForTesting` or `notificationsForTesting`, and neither `Notifications.dispatch()`, `OnboardingDeliveryService.dispatch()`, nor `RecoveryDeliveryService.dispatch()` is invoked anywhere in `apps/backend/src/` (no worker process, timer, or SMTP adapter).
- **Description & Impact:** In any server started via `main.ts` (including isolated staging), Coaches cannot submit/reaffirm attendance (`409 WORKFLOW_NOT_ENABLED`), Admins cannot return/verify attendance or debit entitlements, user inboxes remain permanently empty, and onboarding/recovery emails never leave PostgreSQL (stranding all invited, self-registered, and recovering accounts).
- **Reproduction:** Start compiled `dist/main.js`, inspect `GET /api/v1/operations/readiness` (`attendanceCapture: "CLOSED"`, `notificationDispatch: "PAUSED"`, `externalEmail: "PAUSED"`), attempt `POST /attendance/sessions/:id/submit` -> `409 WORKFLOW_NOT_ENABLED`.
- **Recommended Remediation:** Introduce explicit, staging-safe environment-gated configuration (refusing unsafe prod activation until owner policy O-09/O-11 closes) for: (a) staging attendance capture/verification toggle, (b) bounded in-process or standalone worker loop for `Notifications` (`IN_APP` dispatch + sandbox SMTP) and `OnboardingDeliveryService`/`RecoveryDeliveryService` backed by a non-production sandbox SMTP adapter (e.g. Mailpit/allowlisted test sink).
- **Suggested Slice:** `S17-C2` (Staging Runtime Enablement, Sandbox Email & Worker Loop)
- **Acceptance Criteria:** Staging deployment can complete end-to-end invite -> email verify -> password setup, password reset, Coach attendance submit -> Admin verify -> entitlement debit, and in-app/sandbox-email notification delivery, while production safety guardrails remain intact.
- **Required Validation:** Isolated backend integration tests booting through `loadConfig()` + live staging E2E walkthrough.

#### `F-03` — Missing Staging Bootstrap, Reverse-Proxy `trust proxy`, BFF Rate-Limit Isolation & Packaging
- **Severity:** BLOCKER
- **Component:** Backend (`apps/backend`), Dashboard (`apps/dashboard`), Infrastructure (`infra/`)
- **Exact Location:** `apps/backend/src/local-seed.ts:5-9`; `apps/backend/src/app.ts:75, 128`; `apps/backend/src/platform/config.ts:30-44`; `apps/dashboard/lib/session.ts:20-24, 70`; `apps/dashboard/` (absent `next.config.*`); repository root (absent deployment assets)
- **Evidence:** `local-seed.ts` throws unless `NODE_ENV === 'development'` and URL is loopback `/strength_studio`. `app.ts` never calls `app.set('trust proxy', ...)` and throttles globally at `120 req/60s` (`12/60s` login) per `req.ip` — yet all Dashboard calls originate from the single Next.js BFF IP (with an extra `GET /me` per BFF call). `loadConfig()` allows omitting `DASHBOARD_ORIGIN`/`ONBOARDING_DELIVERY_KEY`, causing 503s only when onboarding/recovery is hit. No Dockerfiles, systemd units, Nginx templates, or deploy/rollback scripts exist.
- **Description & Impact:** Cannot bootstrap an initial staging Admin account safely; concurrent staging Dashboard QA testers will trip `429 RATE_LIMITED` globally; Nginx deployments will break `__Host-*` cookies or `trustedOrigin()` without explicit proxy templates; missing `ONBOARDING_DELIVERY_KEY` silently degrades the API.
- **Recommended Remediation:** (1) Add a reviewed, idempotent, audited non-production staging bootstrap CLI (refusing existing admins/unintended environments); (2) Configure explicit `trust proxy` depth and BFF-aware / per-actor rate-limiting so concurrent Dashboard users don't collide on loopback IP; (3) Fail fast on missing `DASHBOARD_ORIGIN`/`ONBOARDING_DELIVERY_KEY` in non-test environments; (4) Add staging `next.config.ts` security headers, Nginx reverse-proxy template (preserving `Host $host` + TLS + WS upgrade), systemd/Docker packaging, and deploy/rollback runbook.
- **Suggested Slice:** `S17-C3` (Staging Bootstrap, Proxy/Throttle Hardening & Packaging)
- **Acceptance Criteria:** Fresh staging VPS can provision DB roles, run 26 migrations, bootstrap initial Admin, serve Dashboard + API behind Nginx HTTPS, and handle >=5 concurrent Dashboard testers without `429` collisions.
- **Required Validation:** Automated BFF concurrency throttle test + isolated staging rehearsal.

#### `F-04` — Unmerged Milestone Stack & Unexecuted Live Database / Browser / Flutter Qualification Suites
- **Severity:** BLOCKER
- **Component:** Repository / CI / Release Qualification
- **Exact Location:** Git refs `main` (`1fb9c22`) vs stacked Draft PRs #8 (`e1bd6b4`), #9 (`c2cfab8`), #10 (`5ba3e8c`), #11 (`d091c30`), S17-A (`fdd1f2f`); `.github/workflows/foundation.yml`
- **Evidence:** `main` is 4 milestones behind `fdd1f2f`. In this local qualification host, PostgreSQL 17, Docker, `pnpm`, Chrome, and Flutter SDK are absent — blocking fresh execution of `pnpm install --frozen-lockfile`, `effect-advisory.unit.test.cjs` on `effect@3.22.1`, 26-migration fresh+upgrade DB deployment, 230 backend integration tests, 76 Dashboard HTTP/Chrome tests, 68 Flutter tests, and live `pg_dump`/`pg_restore`.
- **Description & Impact:** Proceeding to staging without merging/integrating the reviewed baseline and executing the complete automated suite (with zero skips) on the exact staging SHA leaves runtime DB, browser, and mobile regressions unverified.
- **Recommended Remediation:** Complete review/integration of stacked PRs #8–#11 + S17-A + S17-C into an approved staging candidate branch, and execute the full CI + local PG17/Chrome/Flutter/backup-restore verification matrix on that exact SHA before M6 deployment.
- **Suggested Slice:** `S17-C4` (Integrated Candidate Full-Suite Verification & Merge Gate)
- **Acceptance Criteria:** Green `verify`, `mobile`, and `ios-compile` CI jobs + recorded live fresh-DB migration, 230+ backend integration, 76+ Dashboard Chrome, 68+ Flutter, and isolated encrypted backup/restore evidence at exact staging candidate SHA.
- **Required Validation:** Full automated test matrix execution with 0 failures, 0 skips.

---

### HIGH Findings (Should Be Fixed Before Beta)

#### `F-05` — Mobile `logout()` Fails Server-Side Session Revocation After >=5 Minutes Idle
- **Severity:** HIGH
- **Component:** Mobile (`apps/mobile`) / Backend Auth (`apps/backend`)
- **Exact Location:** `apps/mobile/lib/api.dart:335-359`; `apps/backend/src/identity/identity.controller.ts:36-41`; `apps/backend/src/identity/session.service.ts:13, 90-101`
- **Evidence:** `StudioApi.logout()` sends `Authorization: Bearer <access>` and omits `refreshToken` whenever `access != null` (`api.dart:348-351`). Access JWTs expire after 300s (`session.service.ts:13`). `AuthController.logout` checks `req.headers.authorization` first and throws `401 UNAUTHENTICATED` on expired JWT without checking `dto.refreshToken`.
- **Impact:** Any mobile user idle >=5 minutes who taps Logout gets `logoutUnconfirmed = true` while their 7-day refresh session remains **active on the server** (security risk on shared/stolen devices).
- **Recommended Remediation:** Send `{ refreshToken }` on mobile logout (either unconditionally without expired Bearer, or fallback to `{ refreshToken }` on 401; and on Backend `AuthController.logout`, fall back to `dto.refreshToken` if Bearer JWT is expired).
- **Suggested Slice:** `S17-C1`
- **Acceptance Criteria:** Logging out with an expired access token + valid refresh token returns `204` and revokes the server `auth_session`.
- **Required Validation:** Backend integration test + Flutter `api_test.dart` regression.

#### `F-06` — Admin Booking Cancellation Corrupts Attendance-Verified Bookings & Strands Unverified Attendance
- **Severity:** HIGH
- **Component:** Backend (`apps/backend`) — Bookings, Attendance, Operations Center
- **Exact Location:** `apps/backend/src/bookings/booking.service.ts:173-206`; `apps/backend/src/attendance/attendance.service.ts:414, 655-657`; `apps/backend/src/operations-center/queries.ts:9`
- **Evidence:** `BookingService.decide(..., 'cancel')` checks only `previousStatus` (`PENDING`/`CONFIRMED`) and does not check `booking.verification`, `session.startsAt <= now`, or existing `attendanceParticipants`.
- **Impact:** (1) Verified bookings can be flipped to `CANCELLED` while `AttendanceVerification` and `-1 CONSUMPTION` ledger debit stay active; (2) cancelling a booking with unverified attendance makes `AttendanceService.currentParticipant()` throw `409 BOOKING_NOT_CONFIRMED`, permanently stranding the record in `ATTENDANCE_REVIEW`/`ATTENDANCE_RETURNED` queues.
- **Recommended Remediation:** Block `POST /bookings/:id/cancel` when `attendance_verification` exists (require entitlement reversal policy instead) and either block cancellation once attendance is submitted or cleanly close/exclude cancelled-booking items from active attendance review queues (also enforce at DB trigger level).
- **Suggested Slice:** `S17-D1` (Attendance, Entitlement & Booking Integrity Hardening)
- **Acceptance Criteria:** Verified booking cannot be cancelled (`409`); no cancelled booking can remain permanently stuck in Operations Center or Attendance verification queues.
- **Required Validation:** Backend integration tests covering post-submit and post-verify cancellation attempts + Operations Center queue check.

#### `F-07` — `serviceEligibility()` Blocks Verifying Legitimate Past Sessions After Membership Expiry or Suspension
- **Severity:** HIGH
- **Component:** Backend (`apps/backend`) — Entitlements & Attendance
- **Exact Location:** `apps/backend/src/entitlements/entitlement.service.ts:41-47`; `apps/backend/src/attendance/attendance.service.ts:586-587, 702`; `apps/backend/src/memberships/membership.service.ts:308`
- **Evidence:** `serviceEligibility()` rejects verification with `MEMBERSHIP_<STATUS>` whenever `effectiveStatus(m, now) !== 'ACTIVE'` at **verification time (`now`)**, even though lines `66-76` already validate that the session interval fell within `[validFrom, effectiveValidThrough]`, after `activatedAt`, and outside suspension intervals.
- **Impact:** A client attending on their final valid day (`validThrough = Day N`) cannot be verified by Admin on `Day N+1` (`409 MEMBERSHIP_EXPIRED`); similarly, suspending/terminating a membership after a session ended permanently blocks verifying that already-delivered session.
- **Recommended Remediation:** Confirm O-09 business policy with owner, then evaluate membership active/validity/suspension eligibility at the **served session interval** (checking `activatedAt <= servedStartsAt`, `validFrom..effectiveValidThrough`, `lifecycleCovers`, and `terminatedAt` only if terminated prior to the session) rather than blocking solely because `now` crossed `validThrough`.
- **Suggested Slice:** `S17-D1`
- **Acceptance Criteria:** Admin can verify a confirmed session that occurred on `validThrough` when reviewing the next day, while still rejecting sessions outside validity or during suspension.
- **Required Validation:** Backend unit + integration tests for Day N+1 verification and post-session suspension/termination.

#### `F-08` — Read-Only Finance GET Endpoints Take Exclusive `FOR UPDATE` Row Locks on Purchases
- **Severity:** HIGH
- **Component:** Backend (`apps/backend`) — Finance
- **Exact Location:** `apps/backend/src/finance/finance.service.ts:28-33, 222, 249, 296`; `apps/backend/prisma/migrations/20261114000100_membership_activation/migration.sql:26-29`
- **Evidence:** `FinanceService.list()`, `detail()`, and `history()` call `lockPurchase(tx, id)` -> `lock_purchase_for_activation(id)` -> `SELECT 1 FROM public.purchase WHERE id = purchase_id FOR UPDATE` on up to 51 purchases per list request.
- **Impact:** Concurrent read-only `GET /api/v1/finance/purchases` calls block each other and block allocations, activations, credit applications, and installment writes; under `lock_timeout = 2s` and `connection_limit <= 4`, triggers `503 RETRY_TRANSACTION` under light concurrent load.
- **Recommended Remediation:** Replace exclusive `FOR UPDATE` in read-only `FinanceService.list/detail/history` with `RepeatableRead` snapshot reads or `FOR SHARE` (matching `IntegrityReadService.list()` at `integrity-read.service.ts:83`).
- **Suggested Slice:** `S17-D2` (Finance Read Concurrency, BFF Contract & Renewal Policy)
- **Acceptance Criteria:** Concurrent `GET /finance/purchases` reads do not block each other or cause lock timeouts during writes.
- **Required Validation:** Backend concurrency integration test verifying parallel reads + allocation write without `503 RETRY_TRANSACTION`.

#### `F-09` — Dashboard BFF Silently Strips `RefundResolution.state`
- **Severity:** HIGH
- **Component:** Admin Dashboard BFF (`apps/dashboard`)
- **Exact Location:** `apps/dashboard/lib/financial-relay.ts:83-147`; `apps/dashboard/app/financial-integrity/workspace.tsx:557-559`; `apps/backend/src/finance/integrity-read.service.ts:259-262`
- **Evidence:** Backend returns `RefundResolution.state` (`UNCERTAIN`/`PAID`/`PARTIAL`/`UNPAID`/`VOIDED`), and Dashboard UI attempts to render it, but `financial-relay.ts` omits `"state"` from both `safe` and `internal` projection allowlists.
- **Impact:** Admins reviewing refund resolution history in `/financial-integrity` cannot see whether each resolution was `UNCERTAIN`, `PAID`, `PARTIAL`, `UNPAID`, or `VOIDED`.
- **Recommended Remediation:** Add `"state"` to `safe` (or `internal` per Client/Admin visibility policy) in `financial-relay.ts` and add a BFF projection assertion in Dashboard integration tests.
- **Suggested Slice:** `S17-D2`
- **Acceptance Criteria:** `/api/studio/v1/finance/refunds[/:id]` preserves `resolutions[].state` and UI renders it accurately.
- **Required Validation:** Dashboard HTTP/Chrome integration test asserting `RefundResolution.state` visibility.

#### `F-10` — Delegated Staff `payment.record` Blocked in Dashboard & `payment.correction.request` Missing Navigation
- **Severity:** HIGH
- **Component:** Admin Dashboard (`apps/dashboard`) — BFF & UI Permissions
- **Exact Location:** `apps/dashboard/lib/commercial-relay.ts:68`; `apps/dashboard/app/commercial/page.tsx:17`; `apps/dashboard/app/catalog/dashboard.tsx:298-300`; vs `apps/backend/src/identity/permissions.ts:119`, `apps/backend/src/payments/payment.controller.ts:44`, `apps/dashboard/app/team/workspace.tsx:33`
- **Evidence:** Backend grants `POST /api/v1/payments` to Staff with `payment.record`, and Team UI allows Admin to grant it, yet `commercial-relay.ts:68` returns `403 FORBIDDEN` whenever `actor?.role !== 'ADMIN'` and `commercial/page.tsx:17` blocks `STAFF`. Similarly, `/financial-integrity` supports Staff `payment.correction.request`, but `catalog/dashboard.tsx:298` hides the nav link behind `{admin && ...}`.
- **Impact:** Delegated Staff payment recording is completely unusable through the Dashboard, contradicting Team UI and Backend permission model.
- **Recommended Remediation:** Allow `STAFF` through `commercial-relay.ts` specifically for `POST /payments` (letting Backend enforce `payment.record`), expose a Staff-scoped receipt recording view (or scoped `/commercial`), and render `/financial-integrity` navigation for Staff with `payment.correction.request`.
- **Suggested Slice:** `S17-D3` (Permissions & Staff RBAC Alignment)
- **Acceptance Criteria:** Staff granted `payment.record` can record a payment via Dashboard; Staff without the grant receives `403`; Staff granted `payment.correction.request` can navigate to and submit correction requests.
- **Required Validation:** Dashboard HTTP + Chrome integration tests for granted vs. ungranted Staff.

#### `F-11` — Partial Unique Purchase Indexes Block Clients from Renewing Same Package Version
- **Severity:** HIGH
- **Component:** Database / Backend (`apps/backend`) — Purchases
- **Exact Location:** `apps/backend/prisma/migrations/20261112000300_complimentary_purchase_uniqueness/migration.sql:5-7`; `20261112000500_positive_price_purchase_uniqueness/migration.sql:2-4`; `apps/backend/src/purchases/purchase-acceptance.service.ts:75-81`
- **Evidence:** `UNIQUE (client_id, package_version_id) WHERE type = 'POSITIVE_PRICE'` (and `'COMPLIMENTARY'`) permanently blocks a second purchase of the same published version by the same client (`409 POSITIVE_PRICE_ACCEPTANCE_EXISTS`).
- **Impact:** Returning clients cannot renew an expired/exhausted monthly or session package unless Admin republishes a brand-new catalog version for every renewal.
- **Recommended Remediation:** Obtain owner confirmation on repeat-purchase / renewal cardinality (O-17 / KH-07), replace the permanent `(client_id, package_version_id)` uniqueness with an explicit renewal/idempotency-key or active-purchase rule, and migrate safely while preserving historical replay references.
- **Suggested Slice:** `S17-D2` (after owner confirmation)
- **Acceptance Criteria:** Client can purchase a renewal of an unchanged published package version per approved business rule while duplicate same-intent submissions remain blocked by idempotency.
- **Required Validation:** Additive migration test + backend acceptance/replay/concurrency integration tests.

#### `F-12` — `STAFF` and `COACH` Accounts Have No Password Recovery or Reset Path
- **Severity:** HIGH
- **Component:** Backend (`apps/backend`) — Account Recovery & Database Function
- **Exact Location:** `apps/backend/src/accounts/recovery.service.ts:12-24`; `apps/backend/src/accounts/recovery-delivery.service.ts:63`; `apps/backend/prisma/migrations/20261129093000_m1_account_recovery/migration.sql:48`
- **Evidence:** `eligible()`, `RecoveryDeliveryService.dispatch()`, and `public.recovery_complete_password()` hard-restrict password recovery to `role IN ('CLIENT', 'ADMIN')`. No Admin password-reset or Staff/Coach recovery endpoint exists.
- **Impact:** Any Staff or Coach who forgets their password is permanently locked out with no supported recovery workflow (submitting reset returns neutral `202` and silently queues nothing).
- **Recommended Remediation:** Confirm O-02 policy for Staff/Coach recovery (self-service email proof and/or Admin-initiated recovery reissue) and extend `recovery.service.ts`, `recovery-delivery.service.ts`, and `recovery_complete_password()` accordingly.
- **Suggested Slice:** `S17-D3`
- **Acceptance Criteria:** Active verified Staff and Coach accounts can recover passwords safely with full session revocation and audit trail.
- **Required Validation:** Backend integration tests + migration test covering Staff and Coach recovery + session revocation.

#### `F-13` — Duplicate Booking-Change Notifications & Unbounded `NOTIFICATION_PAUSED` Queue Growth
- **Severity:** HIGH
- **Component:** Backend (`apps/backend`) & Database — Notifications & Client Workflows
- **Exact Location:** `apps/backend/src/client-workflows/client-workflow.service.ts:325-378`; `apps/backend/prisma/migrations/20261130110000_m3_client_booking/migration.sql:66-69, 86-87`; `apps/backend/src/operations-center/queries.ts:17`; `apps/backend/src/notifications/notification.service.ts:175, 219`
- **Evidence:** (a) Approving a `RESCHEDULE` emits `BOOKING_APPROVED`, `BOOKING_CANCELLED`, and `BOOKING_CHANGE_DECIDED` — triggering 3x duplicate `IN_APP` + 3x `EMAIL` notifications (2x on `CANCEL`); (b) `notification_enqueue()` unconditionally inserts `EMAIL` outbox rows in `state = 'PAUSED'` even when `emailEnabled = false`, and `replay()` rejects `PAUSED`/`EMAIL` rows while Ops Center queues list all of them indefinitely.
- **Impact:** Clients receive 2–3 identical notifications per booking change; Admin `NOTIFICATION_PAUSED` queue grows without bound and obscures genuine failures.
- **Recommended Remediation:** Deduplicate or suppress secondary audit-triggered notifications for compound booking-change decisions; skip/suppress `EMAIL` outbox enqueueing when `emailEnabled = false` (or when email is paused by policy) and add an audited Admin dismiss/suppress action for obsolete paused rows.
- **Suggested Slice:** `S17-D4` (Notifications & Operations Center Hardening)
- **Acceptance Criteria:** Approved reschedule/cancel produces exactly 1 client notification; `emailEnabled = false` does not pollute `NOTIFICATION_PAUSED`.
- **Required Validation:** Backend notification + client-workflow + operations-center integration tests.

#### `F-14` — Attendance `ATTENDED`-Only Limitation, No Retraction, and Entitlement Adjustments Ignoring Commitments
- **Severity:** HIGH
- **Component:** Backend (`apps/backend`) — Attendance & Entitlements
- **Exact Location:** `apps/backend/prisma/schema.prisma:628-632`; `apps/backend/src/attendance/attendance.dto.ts:65-67, 123-125`; `apps/backend/src/bookings/booking.service.ts:29`; `apps/backend/src/entitlements/entitlement.service.ts:141-145, 262-266, 333-334`
- **Evidence:** `AttendanceOutcome` has only `ATTENDED`; after an Admin returns a mistaken `ATTENDED` submission, the Coach cannot retract it or record `NO_SHOW`/`ABSENT`. Past unverified `CONFIRMED` bookings remain in `activeCommitment` indefinitely. `EntitlementService.adjust()/reverse()` only enforce `unitBalance >= 0`, ignoring `activeCommitment`, and `project()` reports `usableSessions = balance` without subtracting commitments.
- **Impact:** Mistaken attendance submissions get deadlocked in `RETURNED`; past no-shows lock up session headroom; Admin negative adjustments can leave confirmed bookings unverifiable (`409 INSUFFICIENT_ENTITLEMENT`).
- **Recommended Remediation:** Close owner policy `O-09` (outcomes, chargeability, retraction/correction, deadlines); guard negative adjustments/reversals against `activeCommitment` (or surface explicit conflict); align `usableSessions` vs `remainingCommitments` semantics.
- **Suggested Slice:** `S17-D1` (contingent on O-09 owner approval)
- **Acceptance Criteria:** Retraction/absence outcomes handled cleanly per O-09; negative adjustments cannot silently orphan confirmed commitments.
- **Required Validation:** Backend unit/integration tests + Dashboard/Mobile UI regression.

#### `F-15` — Backup & Recovery Tooling Restricted to Disposable Test Databases; No Staging/Production Runbook
- **Severity:** HIGH
- **Component:** Infrastructure / Operations (`infra/backup`)
- **Exact Location:** `infra/backup/studio_backup.py:11, 55, 64, 85-96`; `infra/backup/README.md`
- **Evidence:** `source_env()` hard-refuses any non-loopback or non-`studio_*test_*` DB; retention is dry-run only; no off-VPS replication, cron/systemd scheduler, key custody, alerting, or post-restore session revocation/outbox suppression exists; live restore was blocked locally.
- **Impact:** Staging and beta environments cannot satisfy O-12 (daily encrypted off-VPS backup, 30d/12w/12m retention, 24h RPO / 8h RTO target) or safely recover without resurrecting revoked sessions and resending notifications.
- **Recommended Remediation:** Create a separate staging/production-capable encrypted backup/restore CLI (preserving test-only guardrails on `studio_backup.py`), wire off-VPS encrypted upload + systemd timer + failure alerting, add post-restore session revocation & outbox pause steps, and execute a timed isolated restore drill on staging.
- **Suggested Slice:** `S17-C3` (staging baseline) + `S17-D5` (beta/prod O-12 compliance)
- **Acceptance Criteria:** Timed encrypted backup -> off-VPS upload -> isolated restore drill passes with verified row counts, ledger totals, ACLs, and revoked sessions.
- **Required Validation:** Executed staging restore drill log with measured duration and checksum verification.

---

### MEDIUM Findings (Acceptable for Isolated Staging with Explicit Limitations)

#### `F-16` — Database Privilege Hardening, SQL CHECK/Index Gaps & Prisma Schema Drift
- **Severity:** MEDIUM
- **Component:** Database (`apps/backend/prisma/`)
- **Exact Location:** `20261104000100_foundation:255`; `20261129090000_m1_account_operations:79`; `20261129130000_m2_financial_integrity:181,348,480`; `20261130100000_m3_notifications:19,21,77`; `apps/backend/prisma/schema.prisma` (25 `@default(now())` columns, missing compound `UNIQUE`/FK declarations)
- **Description & Impact:** Full-table `UPDATE` for `studio_api` on 4 Foundation tables (`auth_session`, `auth_token`, `staff_grant`, `idempotency_key`), unchecked `staff_profile` INSERT, `notification_outbox` dangling-lease & tautological CHECKs, unguarded JSON numeric cast in `guard_correction_source()`, unindexed `finance_entry(original_entry_id)` for `REFUND_RETURNED` + 7 unindexed FKs, and `prisma migrate diff` drift.
- **Recommended Remediation:** Add an additive DB-hardening migration narrowing `studio_api` column updates on the 4 Foundation tables, adding a `staff_profile` role trigger, fixing `notification_outbox` CHECKs + `UPDATE` guard trigger, guarding `guard_correction_source()` cast, adding missing FK indexes, and reconciling `schema.prisma` compound constraints/defaults.
- **Suggested Slice:** `S17-D6` (Database Hardening & Schema Alignment)
- **Acceptance Criteria:** Direct `studio_api` privilege tests verify immutability of Foundation provenance columns and `staff_profile` role check; `EXPLAIN` confirms index use on `REFUND_RETURNED`.
- **Required Validation:** Additive migration fresh + upgrade test + `studio_api` SQL privilege regression tests.

#### `F-17` — Dormant/Phantom Staff Grants, Legacy BFF Actor Fencing & Argon2 Login Concurrency Cap
- **Severity:** MEDIUM
- **Component:** Backend Auth/Permissions (`apps/backend`) & Dashboard BFF (`apps/dashboard`)
- **Exact Location:** `apps/backend/src/identity/permissions.ts:52-63, 113-120`; `apps/backend/src/accounts/operations.service.ts:130-140`; `apps/backend/src/identity/session.service.ts:84, 114-123`; `apps/dashboard/app/api/studio/v1/[...path]/route.ts:99-106`; `apps/dashboard/app/api/session/[action]/route.ts:46-52`
- **Description & Impact:** 11 dormant Staff grants are accepted (`204`), persisted, and audited yet permanently ineffective and hidden; legacy Dashboard writes skip `X-Studio-Actor` verification; `POST /api/session/login` does not revoke the previous session on account switch; process-wide Argon2 cap of 2 returns `429 AUTH_BUSY` on 3rd simultaneous login.
- **Recommended Remediation:** Reject all 11 dormant grants with `400 INVALID_STAFF_PERMISSION` until implemented; add `X-Studio-Actor` check to legacy write relays; revoke prior refresh cookie session on Dashboard login switch; tune Argon2 concurrency cap per host vCPU/RAM measurements.
- **Suggested Slice:** `S17-D3`
- **Acceptance Criteria:** Only effective Staff grants are assignable; all Dashboard write relays enforce `X-Studio-Actor`; account switch revokes previous session.
- **Required Validation:** Backend permission tests + Dashboard multi-tab account-switch Chrome regression.

#### `F-18` — Booking, Scheduling & Membership Lifecycle Edge Cases
- **Severity:** MEDIUM
- **Component:** Backend (`apps/backend`) — Memberships, Bookings, Scheduling, Client Workflows
- **Exact Location:** `apps/backend/src/memberships/membership.service.ts:277-290`; `apps/backend/src/bookings/booking.service.ts:105, 214-218`; `apps/backend/src/client-workflows/client-workflow.service.ts:46-59, 236, 287-324`; `apps/backend/src/scheduling/scheduling.service.ts:143-156`; `apps/backend/src/operations-center/queries.ts:6-18`
- **Description & Impact:** Cannot terminate `SCHEDULED` membership or cancel/early-resume scheduled/fixed-end suspension; `BookingService.requireClient()` allows booking `DISABLED` clients; `ClientWorkflows.change()` accepts cancelled/past/full/ineligible target sessions; direct Admin booking cancel/reject leaves orphaned `BookingChangeRequest` rows; `requiresReview` bookings are absent from Ops Center; cancelling a `ScheduledSession` does not cancel bookings or notify booked clients. (Waitlist, Coach availability, workload warnings, and Client overlap detection are unimplemented per current M1–M4 scope.)
- **Recommended Remediation:** Allow terminating `SCHEDULED` memberships & cancelling/early-resuming suspensions (with owner confirmation); enforce `ACTIVE` client check on booking creation/approval; validate target session viability on reschedule request; auto-close open change requests when Admin directly cancels/rejects; surface `requiresReview` in Ops Center and notify affected clients on session edit/cancel.
- **Suggested Slice:** `S17-D1`
- **Acceptance Criteria:** All edge-case transitions behave consistently with zero orphaned change requests or silent client schedule disruptions.
- **Required Validation:** Backend integration tests across lifecycle, booking, client-workflows, and operations-center.

#### `F-19` — Mobile Offline Cold-Start Token Loss, Lifecycle Shielding & Device-QA Gap
- **Severity:** MEDIUM
- **Component:** Mobile (`apps/mobile`)
- **Exact Location:** `apps/mobile/lib/api.dart:91-103, 149-161, 176-177, 190-201, 219`; `apps/mobile/lib/main.dart:106-109, 127-139`; `apps/mobile/lib/strings.dart:11-76`; `apps/mobile/android/.../MainActivity.kt`; `apps/mobile/ios/Runner/Info.plist`
- **Description & Impact:** Opening app offline deletes stored refresh token before HTTP send (`api.dart:219`); `_clear()` leaves stale `_refreshFlight`; failed `GET /me` leaves orphaned refresh token; missing native Android `FLAG_SECURE` and iOS `SceneDelegate` blur; resume does not revalidate `/me`; `followRedirects` left `true`; iOS Keychain persists across uninstall; missing `CFBundleLocalizations` (`en`/`ar`); ~14 unmapped backend error codes; 58 physical-device QA cases unexecuted.
- **Recommended Remediation:** Reset `_refreshFlight = null` in `_clear()`; clear secure storage if post-login `/me` fails; disable `followRedirects`; add native Android `FLAG_SECURE` & iOS `SceneDelegate` privacy cover + resume `/me` check; add `CFBundleLocalizations` and missing error translations; evaluate offline-safe cold-start handling (keeping single-use rotation security); execute all 58 S16 cases on physical Android & iOS hardware.
- **Suggested Slice:** `S17-C1` (auth/flight/redirect fixes) + `S17-D7` (Native Hardening & S16 Physical Device QA)
- **Acceptance Criteria:** No cross-account refresh race; redirects disabled; native privacy shielding verified on physical Android/iOS; 58/58 S16 cases executed and signed off.
- **Required Validation:** Flutter widget/unit tests + physical Android & iOS S16 QA sign-off.

#### `F-20` — Dashboard Contract, Timezone, Navigation & Security Header Gaps
- **Severity:** MEDIUM
- **Component:** Dashboard (`apps/dashboard`) & Backend (`apps/backend`)
- **Exact Location:** `apps/backend/src/finance/finance.service.ts:259-283`; `apps/backend/src/notifications/notification.service.ts:73, 178, 270-331`; `apps/backend/src/studio/studio.controller.ts:24-67`; `apps/dashboard/app/api/studio/v1/[...path]/route.ts:125-162`; `apps/dashboard/app/notifications/workspace.tsx:109`; `apps/dashboard/app/entitlements/workspace.tsx:99-120`; `apps/dashboard/app/attendance/verification-queue.tsx:69-96`; `apps/dashboard/app/operations/workspace.tsx:17-79`; `apps/dashboard/app/catalog/dashboard.tsx:295-303`
- **Description & Impact:** `FinanceService.detail()` omits `UNALLOCATION`/`CREDIT_APPLY` from `allocations`; `Notifications.complete()` misclassifies concurrently disabled users as `TRANSPORT_FAILED`; UUIDv4 sorting on 5 paginated feeds instead of `created_at DESC`; `StudioController` timezone/currency disconnected from hardcoded `Asia/Riyadh`/`SAR` and absent from UI; BFF `OPTIONS`/`PUT`/`DELETE` routing inconsistencies; dead retry code in entitlements/verification-queue; browser local timezone in notifications UI; missing error-code mappings; no `next.config.*` headers.
- **Recommended Remediation:** Align `FinanceService.detail()` settlement lines with `financial_posting`; fix `Notifications.complete()` suppression flag and switch list endpoints to chronological cursor ordering; reconcile `studio-settings` scope; clean up BFF method handlers, dead UI retry blocks, Riyadh date formatting, sidebar links, and `next.config.ts` security headers.
- **Suggested Slice:** `S17-D2`, `S17-D4`, `S17-C3`
- **Acceptance Criteria:** Settlement lines match `settledAmount`; inbox/audit/queues sort chronologically; BFF returns exact `405` + `Allow`; security headers present on all Dashboard responses.
- **Required Validation:** Backend + Dashboard HTTP/Chrome integration tests.

---

### LOW Findings (Future Improvement)

#### `F-21` — Cosmetic UI Polish, OpenAPI Metadata Completeness & Minor Hygiene
- **Severity:** LOW
- **Component:** Dashboard, Mobile, Backend, Database, Backup Script
- **Exact Location:** `apps/dashboard/app/onboarding-flow.tsx:48-51, 71-76`; `packages/api-contract/openapi.json` (54 untyped 2xx ops); `apps/mobile/lib/coach.dart:231`, `main.dart:226-240`; `apps/backend/src/identity/session.service.ts:172-185`; `apps/backend/src/notifications/notification.dto.ts:24-29`; `apps/backend/src/purchases/purchase-funding.service.ts:92-104`; `apps/backend/src/attendance/attendance.service.ts:79-87`; `20261113000100:15`; `infra/backup/studio_backup.py:68-69, 85-96`
- **Description & Impact:** `HA-UI-01` duplicate neutral notice on setup+resend; 54 OpenAPI operations lack response DTO schemas; non-mirrored `Icons.chevron_right` in Coach RTL; missing client-side login/refund-cap validation; `logoutWithRefresh()` skips `consumedAt` check; `NotificationReplayDto.reason` untrimmed; `PurchaseFundingService.audit()` omits installment events; Coach attendance `history()` includes `verification.membershipId`/`adminId`; `payment_guard_verification()` omits `SET search_path`; 5 trigger functions omit `REVOKE ALL FROM PUBLIC`; `studio_backup.py` `retention()` skips `manifestMac` check and `restore()` briefly buffers unauthenticated bytes in temp file before `finalize()`.
- **Recommended Remediation:** Address opportunistically during beta polish slices without delaying staging remediation.
- **Suggested Slice:** `S17-D8` (Polish & OpenAPI Completeness)
- **Acceptance Criteria:** `HA-UI-01` deduplicated; OpenAPI 2xx operations fully typed; minor hygiene checks resolved.
- **Required Validation:** OpenAPI diff, backend unit/integration tests, Dashboard/Flutter widget tests.

---

## 13. Remediation Backlog (Phase 12)

*Grouped into prioritized implementation slices. Do NOT implement as part of S17-B.*

| Slice ID | Order | Priority | Objective | Scope (Findings) | Affected Components | Dependencies | Risk | Validation Plan |
|---|---|---|---|---|---|---|---|---|
| **S17-C1** | 1 | **P0 (Staging Gate)** | Fix Mobile-Backend contract breaks & auth security | `F-01`, `F-05`, partial `F-19` (`_refreshFlight`, post-login `/me` cleanup, `followRedirects: false`) | `apps/mobile`, `apps/backend` | None | Low | Flutter unit/widget tests + live backend API integration test verifying microsecond rejection prevention & expired-JWT logout revocation. |
| **S17-C2** | 2 | **P0 (Staging Gate)** | Enable staging-safe runtime workflows & sandbox delivery | `F-02` (staging attendance/notification switches, bounded dispatcher worker loop, sandbox SMTP adapter) | `apps/backend` | Owner sign-off on staging sandbox config | Medium | Backend integration tests booting via `loadConfig()` + E2E walkthrough (invite/verify/reset, attendance submit/verify, inbox & sandbox email). |
| **S17-C3** | 3 | **P0 (Staging Gate)** | Staging bootstrap, proxy/throttle hardening, headers & packaging | `F-03`, partial `F-15` (staging backup script), partial `F-20` (`next.config.ts`) | `apps/backend`, `apps/dashboard`, `infra/` | `S17-C2` | Medium | BFF concurrent-user throttle test, fail-fast config tests, Nginx/systemd rehearsal, fresh-DB staging bootstrap test. |
| **S17-C4** | 4 | **P0 (Staging Gate)** | Integrate stacked PRs & execute full live test matrix | `F-04` (PRs #8–#11 + S17-A + S17-C1..C3 integration + PG17/Chrome/Flutter/backup rehearsal) | Full Repository, CI | `S17-C1`..`S17-C3`, human PR review | Medium | All CI jobs green (`verify`, `mobile`, `ios-compile`) + live PG17 fresh/upgrade migration, 230+ backend, 76+ Dashboard Chrome, 68+ Flutter, and encrypted restore rehearsal with 0 skips. |
| **S17-D1** | 5 | **P1 (Pre-Beta)** | Attendance, Entitlement, Booking & Lifecycle integrity | `F-06`, `F-07`, `F-14`, `F-18` | `apps/backend`, `apps/backend/prisma` | Owner O-09 closure | High | Integration & concurrency tests for post-verify cancel denial, Day N+1 verification, commitment-aware adjustments, `SCHEDULED` termination, orphaned change cleanup. |
| **S17-D2** | 6 | **P1 (Pre-Beta)** | Finance read concurrency, BFF contract & renewal policy | `F-08`, `F-09`, `F-11`, partial `F-20` (`FinanceService.detail()`) | `apps/backend`, `apps/dashboard`, `apps/backend/prisma` | Owner O-17/KH-07 renewal policy | High | Finance read/write concurrency tests, Dashboard Chrome test for `RefundResolution.state`, renewal migration + replay tests. |
| **S17-D3** | 7 | **P1 (Pre-Beta)** | Permissions alignment, Staff recovery & account-switch hardening | `F-10`, `F-12`, `F-17` | `apps/backend`, `apps/dashboard`, `apps/backend/prisma` | Owner O-02 Staff/Coach recovery confirmation | Medium | Granted/ungranted Staff Dashboard Chrome tests, Staff/Coach recovery integration tests, dormant-grant denial & `X-Studio-Actor` tests. |
| **S17-D4** | 8 | **P1 (Pre-Beta)** | Notification deduplication, queue hygiene & chronological feeds | `F-13`, partial `F-20` (chronological ordering, `complete()` suppression, local TZ) | `apps/backend`, `apps/dashboard`, `apps/backend/prisma` | `S17-C2` | Medium | Booking-change single-notification tests, `emailEnabled=false` queue test, cursor ordering tests. |
| **S17-D5** | 9 | **P1 (Pre-Beta)** | O-12 off-VPS encrypted backup, key custody & recovery drills | `F-15` (full O-12 compliance + post-restore session/outbox runbook) | `infra/backup`, ops runbooks | Owner O-12 storage/key custody decisions | Medium | Timed off-VPS backup + isolated restore rehearsal with session revocation & ledger reconciliation proof. |
| **S17-D6** | 10 | **P2 (Pre-Beta)** | Database privilege hardening, SQL CHECK/index fixes & Prisma sync | `F-16` | `apps/backend/prisma` | None | Low | Additive migration fresh+upgrade tests, `studio_api` negative SQL privilege tests, `EXPLAIN` index checks. |
| **S17-D7** | 11 | **P2 (Pre-Beta)** | Mobile native privacy/localization hardening & S16 device QA | Remaining `F-19` (`FLAG_SECURE`, iOS blur, `CFBundleLocalizations`, error copy, 58 S16 device cases) | `apps/mobile` | Staging API live (`M6`) + Android/iOS hardware | Medium | Physical Android & iOS execution of all 58 S16 QA cases + release-mode HTTPS enforcement check. |
| **S17-D8** | 12 | **P3 (Polish)** | UI polish (`HA-UI-01`), OpenAPI response typing & minor hygiene | `F-21` | Full Repository | None | Low | OpenAPI drift check, unit/widget/Chrome regression tests. |

---

## 14. Final Gate Decision

### Is the integrated Strength Studio candidate ready to proceed to isolated staging?

**Answer: NO**

### Evidence-Based Justification

While Strength Studio `fdd1f2fe5b51daa15bcb54b78d544ad50c2f31af` demonstrates strong core domain engineering—verified clean Backend and Dashboard TypeScript/production builds, byte-identical 142-operation OpenAPI contract, 58-table PostgreSQL schema with 100% `RESTRICT` foreign keys and conserved financial ledger views/triggers, atomic `Commands.run` idempotency/audit boundaries, passing backup policy unit tests, and strong mobile contrast/RTL/fencing design—the candidate **cannot** enter isolated M6 staging today because four concrete **BLOCKER** defects prevent meaningful staging operation and qualification:

1. **Broken Live Client Mobile Contract (`F-01`):** Client Mobile session browsing and rescheduling will fail ~99.9% of requests with HTTP 400 `INVALID_INPUT` against the real API due to Dart VM 6-digit microsecond timestamps rejected by `ScheduleWindowDto`.
2. **Core Workflows Disabled Under `main.ts` (`F-02`):** Attendance submission/return/reaffirmation/verification, notification inbox dispatch, and onboarding/recovery email delivery are permanently closed or undelivered when booted through `loadConfig()`, preventing end-to-end staging validation of M1, M2, and M3 workflows.
3. **Missing Staging Bootstrap, Proxy & Rate-Limit Readiness (`F-03`):** `local-seed.ts` refuses non-development databases (blocking initial staging Admin creation), `app.ts` lacks `trust proxy` and collides all Next.js BFF users in a single `120 req/60s` IP throttle bucket, and no staging deployment/Nginx/systemd packaging exists.
4. **Unmerged Stack & Blocked Live Test Verification (`F-04`):** Milestone PRs #8–#11 and S17-A remain unmerged (`main` is 4 milestones behind), and live PostgreSQL 17 migration deployment, 230 backend integration tests, 76 Dashboard HTTP/Chrome tests, 68 Flutter tests, and encrypted `pg_dump`/`pg_restore` rehearsal could not be executed in this sandbox host.

**Recommended Gate Path:** Complete the four P0 staging-gate slices (**`S17-C1` -> `S17-C2` -> `S17-C3` -> `S17-C4`**), verify zero-skip green execution across all live backend, database, browser, mobile, and backup suites on the exact integrated SHA, and re-evaluate the M6 staging gate. Once in isolated staging, address the P1/P2 pre-beta slices (**`S17-D1`–`S17-D7`**) alongside owner closure of open business decisions (`O-02`, `O-09`, `O-10`, `O-11`, `O-12`, `O-13`, `O-14`, `O-17`) and physical-device S16 QA before any beta release.
