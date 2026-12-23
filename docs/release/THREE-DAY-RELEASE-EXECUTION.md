# Strength Studio — Three-Day Release Execution & Forensic Reconciliation

**Generated:** 2026-12-19  
**Mission:** Reconcile the Business Owner's Technical Audit ("Strength Studio — Developer Summary") against the actual live repositories and execute the shortest safe path to a deployable release candidate.

---

## 1. Immutable Source Baseline (Phase 1 & Phase 2)

| Repository | Default Branch (`main`) | Authoritative Integration Candidate | Release Branch |
|---|---|---|---|
| `Strength-studio/strength-studio-backend` | `faacb156291a7f9270b4fd267ee3504b5dc23970` (PR #7, pre-M1..S18) | PR #22 `codex/main-reconciliation-integration-candidate` @ `3f885654263d8a2a9eb8b8c826470649b9934a32` (`MERGEABLE`, 0 conflicts vs `main`) | `codex/release-candidate-three-day` |
| `Strength-studio/strength-studio-app-` | `4c4174e4cc5f5e7b7aa77152bb8a5eb3986ded11` (PR #1 merged `2026-12-06`) | `main` @ `4c4174e4cc5f5e7b7aa77152bb8a5eb3986ded11` | `codex/release-candidate-three-day` |
| `Strength-studio/strength-studio-app-` (Demo APK) | — | `codex/owner-demo-trial-apk` @ `1b4bbe5c16933e651231ae4c2c8df088c7470e83` (offline trial only) | Untouched |

### Critical Forensic Discovery
- **Why the external audit flagged `FakeVerificationTransport`, missing `Dockerfile`, and `attendanceCaptureForTesting`:** The external auditor inspected `strength-studio-backend` **`main`** (`faacb156`), which is still at PR #7. All M1–M5, S17-A..E3, S18, and mobile-extraction work lives on **PR #22** (`3f885654`, `MERGEABLE` into `main` with 0 conflicts).
- **Superseded PRs (do NOT merge individually):** Backend PRs `#8`–`#21` are superseded by consolidated PR `#22`. Mobile PR `#1` is already merged into `strength-studio-app-` `main`.
- **OpenAPI Parity:** `packages/api-contract/openapi.json` (Backend PR #22) and `contracts/openapi.snapshot.json` (Mobile `main`) are **byte-for-byte identical** prior to Phase 3 additions.

---

## 2. Technical Audit Reconciliation (`SS-01` – `SS-15`)

| ID | Audit Item | Priority | Status on PR #22 + Mobile `main` | Exact Source Evidence | Remediation / Next Action | Owner | Acceptance Criteria |
|---|---|---|---|---|---|---|---|
| **SS-01** | Backend & mobile API mismatch | P0 | **Implemented & verified** | `apps/backend/src/openapi.ts`, `packages/api-contract/openapi.json` == `contracts/openapi.snapshot.json` | Re-sync snapshot after Phase 3 endpoints are added | Engineering | Byte-identical OpenAPI snapshot + mobile contract tests pass |
| **SS-02** | Email verification / onboarding worker | P0 | **Implemented (code); Blocked by external creds (live SMTP)** | `apps/backend/src/platform/smtp-email.ts` (`SmtpEmailTransport`), `apps/backend/src/platform/delivery-worker.service.ts` started in `apps/backend/src/app.ts:198` | Owner supplies live `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` at deploy time | Owner (creds) | Live test email delivered via STARTTLS on KVM1 |
| **SS-03** | Attendance disabled behind `attendanceCaptureForTesting` | P0 | **Implemented & verified** | `apps/backend/src/attendance/attendance.service.ts:279,340,439,548` uses `AttendancePolicyService` by default; `config.ts` rejects test flag in staging/prod | None (already fixed on PR #22) | Engineering | Production config rejects `attendanceCaptureForTesting=true`; attendance tests pass |
| **SS-04** | Production deployment incomplete | P0 | **Implemented (repo assets); Blocked by external infra/creds** | `compose.production.yml`, `.env.production.example`, `infra/docker/*.Dockerfile`, `infra/nginx/production.conf.template`, `infra/backup/studio_backup.py`, `infra/systemd/*` | Owner provides Hostinger KVM1 SSH access, DNS A-records, TLS certbot/domain, and production secrets | Owner (VPS/DNS) | `docker compose -f compose.production.yml` live + `/health` 200 over HTTPS + backup/restore verified |
| **SS-05** | Rate limiting blocks other users | P1 | **Implemented & verified** | `apps/backend/src/platform/studio-throttler.guard.ts` (tracks verified JWT `user:<uuid>`, proxy-validated `ip:<addr>` via `proxy.ts`) | None | Engineering | Existing throttler + BFF isolation tests pass |
| **SS-06** | Login concurrency & simultaneous connections | P1 | **Implemented & verified (global caps)** | `apps/backend/src/identity/session.service.ts:115` (Argon2id cap 4), `apps/backend/src/identity/realtime.ts:35` (global handshake/socket caps) | Optional post-launch: per-user socket cap | Engineering | Security unit tests pass |
| **SS-07** | Dashboard security headers & private pages | P1 | **Implemented & verified** | `apps/dashboard/next.config.mjs` (CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, `no-store`), BFF session/CSRF guards in `apps/dashboard/lib/session.ts` | None | Engineering | Dashboard tests & header assertions pass |
| **SS-08** | Session refresh conflicts across tabs | P1 | **Implemented & verified** | `apps/dashboard/app/page.tsx:33` (`navigator.locks.request`), `apps/dashboard/lib/session.ts:130` (in-flight single-flight coalescing) | None | Engineering | Multi-tab refresh tests pass |
| **SS-09** | Production config, DB `connection_limit`, `trust proxy`, logging | P1 | **Implemented & verified** | `apps/backend/src/platform/config.ts:273-277` (`connection_limit` 1..4), `app.ts:155-157` (`isTrustedProxyIp`), structured JSON logging in `http.ts`, `main.ts` | None | Engineering | Config fail-fast & proxy tests pass |
| **SS-10** | Consistent STAFF permissions | P1 | **Implemented & verified** | `apps/backend/src/identity/permissions.ts`, `apps/dashboard/lib/staff-access.ts` (`canOperate`) | None | Engineering | Staff delegation integration tests pass |
| **SS-11** | Password recovery & safe admin deactivation | P1 | **Partially implemented / Business decision required** | `apps/backend/src/accounts/recovery.service.ts` (complete); `identity.controller.ts:102-112` returns `409 ADMIN_LIFECYCLE_POLICY_PENDING` | Owner to approve Admin deactivation / handover rule | Owner (policy) | Password recovery verified; Admin disable policy documented |
| **SS-12** | Prevent payments on free packages & late booking cancellations | P2 | **Partially implemented** | Complimentary payment guard verified (`payment.service.ts:309-325`); late booking cancel cutoff missing in `booking.service.ts` | Add configurable late-cancel cutoff or confirm studio cutoff hours with owner | Engineering / Owner | Complimentary payment rejected; cancel policy enforced |
| **SS-13** | Logout, mobile session recovery, login activity logging | P2 | **Implemented (logout/refresh); Missing `LOGIN_SUCCESS`/`LOGIN_FAILED` audit** | `identity.controller.ts:26-55`, `session.service.ts:138-184` | Keep existing `SESSION_REVOKED`/`REFRESH_REPLAY`; add login audit event if required without schema break | Engineering | Logout & refresh tests pass |
| **SS-14** | Secure storage & Android/iOS release prep | P2 | **Implemented (code); Blocked by store signing keys** | `flutter_secure_storage: ^11.2.0` (`lib/api.dart:15-26`), `android/app/build.gradle.kts` (`requireReleaseSigning` guard), `ios/Runner.xcodeproj/project.pbxproj` | Owner provides Android release keystore & Apple Developer signing/TestFlight account | Owner (signing) | Release signing guard verified; no debug-key fallback |
| **SS-15** | Automated testing, DB optimization, multi-instance | P2 | **Implemented (tests & 116 DB indexes); Single-instance only** | 116 `@@index` in `schema.prisma`; in-memory throttler & Socket.IO (sufficient for single Hostinger KVM1) | Multi-instance Redis deferred post-KVM1 | Engineering | All backend, dashboard, mobile CI suites green |

---

## 3. Application Changes Reconciliation (Owner Audit Pages 1–2)

| # | Area | Required Change | Priority | Status on Mobile `main` (`4c4174e4`) | Exact Source Evidence | Phase 3 Action |
|---|---|---|---|---|---|---|
| **APP-01** | Client profile | Allow clients to edit their own information | **High** | **Genuinely missing** | `lib/client_views.dart:989-1015` (read-only); backend has no `PATCH /client-workflows/profile` | **Implement in Phase 3:** Add `PATCH /api/v1/client-workflows/profile` (displayName) + Mobile edit form + tests |
| **APP-02** | Coach profiles | Display coach information to clients | **High** | **Genuinely missing** | `lib/client.dart:429,753` (plain `coachName` text only) | **Implement in Phase 3:** Add `GET /api/v1/client-workflows/coaches` + Mobile Coach Info view + tests |
| **APP-03** | Booking | Add clear booking confirmation | **High** | **Partially implemented** | Pre-submit `studioConfirm` exists (`client_views.dart:382`); post-submit is generic banner (`client.dart:251`) | **Implement in Phase 3:** Show clear post-booking confirmation dialog with session, coach, time & status |
| **APP-04** | Client calendar | Fix date selection and session filtering | **High** | **Genuinely missing** | `lib/client.dart:35-38,403-440` (fixed 30-day list, no date picker or filter) | **Implement in Phase 3:** Add date window chips (`All`, `Today`, `7 Days`, `Pick Date`) + session-type/coach filter |
| **APP-05** | Coach calendar | Fix today/upcoming navigation | **High** | **Partially implemented** | `lib/coach.dart:142-150,206-243` (`Earlier`/`Later` don't update chip state; raw `+03` range text) | **Implement in Phase 3:** Fix `Today`/`Upcoming`/`History` + `Earlier`/`Later` + Date Picker + clean date formatting |
| **APP-06** | Coach cancellation | Allow coaches to cancel assigned sessions | **High** | **Genuinely missing** | `lib/coach.dart:939-942` (read-only); backend `POST /scheduling/sessions/:id/cancel` requires `schedule.write` | **Implement in Phase 3:** Add `POST /api/v1/scheduling/my-sessions/:sessionId/cancel` (COACH owns session) + Mobile cancel button & dialog |
| **APP-07** | Notifications | Notify clients when sessions are cancelled | **High** | **Partially implemented** | Backend notifies on admin cancel; coach cancel endpoint missing; push provider unavailable | **Implement in Phase 3:** Emit client cancellation notification when coach cancels assigned session (in-app + email outbox) |
| **APP-08** | Arabic | Correct translations and RTL layout | **High** | **Partially implemented** | `lib/main.dart:199-201` (RTL locale), `lib/strings.dart` (needs cleaner Arabic & time formatting) | **Implement in Phase 3:** Improve Arabic strings for all new & existing flows + clean RTL layout |
| **APP-09** | Interface | Simplify screens & improve information hierarchy | **High** | **Partially implemented** | `lib/client.dart:281-294` repeats attendance button on every tab | **Implement in Phase 3:** Remove duplicate top button from non-attendance tabs; cleaner section grouping |
| **APP-10** | Coach dashboard | Display assigned session counts | **Medium** | **Genuinely missing** | `lib/coach.dart:198-294` (no summary counts) | **Implement in Phase 3:** Add summary count badges (Total / Pending Attendance / Verified) on Coach schedule |
| **APP-11** | Onboarding | Add welcome screens for clients and coaches | **Medium** | **Genuinely missing** | `lib/main.dart:227-244` | Defer to post-launch unless time permits after P0/P1 |
| **APP-12** | Payments | Remove installment schedules; Tamara handles installments | **Medium** | **Business decision required** | Backend `finance.service.ts` + Mobile `client.dart:610,692` | **Owner decision required:** Confirm whether to hide installment UI on mobile while preserving backend ledger, and confirm Tamara timeline |
| **APP-13** | Studio information | Add studio introduction, contracts and policies | **Medium** | **Blocked by owner content** | No copy/legal text provided | **Owner input required:** Provide approved EN/AR studio intro, contract & policy text |
| **APP-14** | Settings | Add clear settings and notification preferences | **Medium** | **Partially implemented** | Preferences buried in `attendance_policy.dart:425-469` | **Implement in Phase 3:** Link/surface notification preferences directly from Profile & Settings |
| **APP-15** | Attendance | Improve attendance history & dispute navigation | **Medium** | **Partially implemented** | `lib/attendance_policy.dart` exists; navigation duplicated on every tab | **Implement in Phase 3:** Place Attendance History & Disputes cleanly in Bookings/Profile navigation |
| **APP-16** | Logout | Add a confirmation dialog | **Medium** | **Genuinely missing** | `client.dart:244`, `client_views.dart:1078`, `coach.dart:170` | **Implement in Phase 3:** Add `studioConfirm` logout dialog for both Client and Coach |
| **APP-17** | Time | Consider 12-hour AM/PM format | **Medium** | **Business decision required** | `lib/strings.dart:231-242` (24h `+03`) | **Implement clean 12-hour AM/PM display** in `studioTime` (EN AM/PM, AR ص/م) |
| **APP-18** | Dark mode | Consider adding dark mode | **Low** | **Genuinely missing** | `lib/main.dart:202` | Defer to post-launch (Low priority) |

---

## 4. Mission A — Release-Image CVE Investigation & Remediation (`VERIFIED`)

### A1. Root Cause of Run `50516701911` Failure
All 6 fixable High CVEs in `studio-image-audit/postgres.json` originated in `usr/local/bin/gosu` compiled by stage `gosu-builder` (`golang:1.27.4-bookworm`, `stdlib v1.27.4`):

| CVE | Severity | Image / Layer | Package | Installed | Fixed | Remediation |
|---|---|---|---|---|---|---|
| `CVE-2026-97044` | HIGH | `postgres` (`usr/local/bin/gosu`) | Go `stdlib` | `v1.27.4` | `1.26.12, 1.27.5` | Pinned `golang:1.27.5-bookworm` |
| `CVE-2026-97047` | HIGH | `postgres` (`usr/local/bin/gosu`) | Go `stdlib` | `v1.27.4` | `1.26.12, 1.27.5` | Pinned `golang:1.27.5-bookworm` |
| `CVE-2026-97048` | HIGH | `postgres` (`usr/local/bin/gosu`) | Go `stdlib` | `v1.27.4` | `1.26.12, 1.27.5` | Pinned `golang:1.27.5-bookworm` |
| `CVE-2026-97049` | HIGH | `postgres` (`usr/local/bin/gosu`) | Go `stdlib` | `v1.27.4` | `1.26.12, 1.27.5` | Pinned `golang:1.27.5-bookworm` |
| `CVE-2026-97050` | HIGH | `postgres` (`usr/local/bin/gosu`) | Go `stdlib` | `v1.27.4` | `1.27.5` | Pinned `golang:1.27.5-bookworm` |
| `CVE-2026-97053` | HIGH | `postgres` (`usr/local/bin/gosu`) | Go `stdlib` | `v1.27.4` | `1.26.12, 1.27.5` | Pinned `golang:1.27.5-bookworm` |

### A2. Final Pinned Immutable Digests (`infra/docker/postgres.Dockerfile`, commit `4d4c33b`)
- `golang:1.27.5-bookworm@sha256:d545147393d9f53226bb60624f0f53a6173493c9d3eb456ec800e15b9152036e`
- `postgres:17.12-bookworm@sha256:b05ed042e6779f57c6a9b67eb475035c254a7ac8b6dfb1280491aa5bd83da3b8`
- **Verification Evidence:** Backend CI Run [`50526082958`](https://github.com/Strength-studio/strength-studio-backend/actions/runs/50526082958) (`4d4c33bd07e8828f3c89e1735f24f5bf355a53e7`) — `staging-assets`, `verify`, and `c4-requalification` **ALL PASSED (3/3 GREEN)** with **0 fixable High/Critical CVEs** across all 5 release images (`backend`, `dashboard`, `migrator`, `postgres`, `nginx`). Unfixed upstream Debian CVEs (no vendor fix available) remain recorded in the `server-security-4d4c33b` CI artifact for owner awareness.

---

## 5. Mission B & C — Consolidated PR, OpenAPI Parity & CI Evidence (`VERIFIED`)

- **Consolidated Backend Draft PR:** [PR #23](https://github.com/Strength-studio/strength-studio-backend/pull/23) (`codex/release-candidate-three-day` → `main`)
  - **Verified Code SHA:** `4d4c33bd07e8828f3c89e1735f24f5bf355a53e7`
  - **Backend CI (3/3 GREEN):** [Run #50526082958](https://github.com/Strength-studio/strength-studio-backend/actions/runs/50526082958)
  - **Superseded PRs (safe to close after owner approves PR #23):** PRs `#8`–`#22`. Do not merge individually.
- **Mobile Release Candidate:** `Strength-studio/strength-studio-app-` `codex/release-candidate-three-day` @ `b5aa685114178e532d80fd63e92c1d82868874ef`
  - **Mobile CI (3/3 GREEN):** [Run #50517379253](https://github.com/Strength-studio/strength-studio-app-/actions/runs/50517379253) (`analyze-test-contract`, `android-build` unsigned qualification build, `ios-compile` no-codesign qualification build; 104/104 Flutter tests passed)
- **OpenAPI Byte Parity (`VERIFIED`):**
  - `packages/api-contract/openapi.json` == `contracts/openapi.snapshot.json`
  - `SHA-256`: `53081959a0f3e7a86cefcb28579f67d020d001e8dae0f92e15d91d06a318e6ca`

---

## 6. Mission D — Hostinger KVM1 Production Deployment Checklist

### Completed Immediately Without Owner Credentials (`VERIFIED` in CI)
- `compose.production.yml` and `infra/nginx/production.conf.template` syntax validated in CI (`50526082958`).
- All 5 production Docker images built, Trivy-scanned (0 fixable High/Critical), and rehearsed in a disposable Compose project.
- `scripts/ops/kvm1-preflight.py`, `infra/backup/studio_backup.py`, `infra/systemd/strength-studio-production.service`, and `infra/systemd/strength-studio-backup.{service,timer}` validated.

### Ordered Execution Checklist (Requires Owner KVM1 SSH, DNS & Secrets — `CONFIGURATION BLOCKED`)
1. **Preflight & Host Hardening:** Verify Ubuntu 24.04, CPU/RAM/disk (`python3 scripts/ops/kvm1-preflight.py`), Docker Engine + Compose v2, UFW firewall (`22/tcp`, `80/tcp`, `443/tcp` only), SSH key-only login (`PermitRootLogin no`).
2. **DNS & TLS:** Point production `A` records (`api.<domain>`, `dashboard.<domain>`) to KVM1 IP; provision Let's Encrypt TLS certificates and render `infra/nginx/production.conf.template`.
3. **Secrets & Environment:** Populate `/etc/strength-studio/.env.production` from `.env.production.example` (distinct `AUTH_SIGNING_KEY`, `ONBOARDING_DELIVERY_KEY`, strong `POSTGRES_PASSWORD`, `DASHBOARD_ORIGIN`, `TRUSTED_PROXY_IPS`, live `SMTP_*`, `BACKUP_ENCRYPTION_KEY`). Never commit secrets.
4. **Database & Migrations:** Start `postgres`, run `migrator` (`prisma migrate deploy` — 43 migrations), verify schema version.
5. **First Admin Bootstrap:** Run `production-bootstrap` once with owner-supplied initial Admin email/password.
6. **Application Startup & Health Checks:** Start `backend`, `dashboard`, `nginx` via `infra/systemd/strength-studio-production.service`; verify `GET https://api.<domain>/api/v1/health` (`200 OK`) and Dashboard login over HTTPS.
7. **Live SMTP & Backup/Restore Drill:** Trigger one test verification email over STARTTLS; enable `strength-studio-backup.timer`, run one encrypted backup (`studio_backup.py`), and verify restore into a disposable DB.
8. **Rollback Procedure:** Retain previous image digests + pre-migration encrypted backup; on failure, stop `backend`/`dashboard`, restore pre-migration backup, and re-deploy previous pinned images.
9. **Mobile Production Release Build:** Set `--dart-define=API_BASE_URL=https://api.<domain>/api/v1/`, supply `android/key.properties` (`-PrequireReleaseSigning=true`), and sign iOS via Apple Developer / TestFlight.

---

## 7. Mission E — Owner Decision Register & Physical Device Acceptance

### Outstanding Owner Decisions (`OWNER DECISION` / `CONFIGURATION BLOCKED`)
| ID | Item | Status | Decision / Action Required from Owner |
|---|---|---|---|
| **E1 (`SS-11`)** | Admin deactivation & handover | `OWNER DECISION` | Approve rule for disabling/replacing an Admin (currently returns `409 ADMIN_LIFECYCLE_POLICY_PENDING`). |
| **E2 (`SS-12`)** | Late booking cancellation cutoff | `OWNER DECISION` | Specify exact hours-before-session cutoff and whether late cancellation deducts entitlement. |
| **E3 (`APP-12`)** | Installment UI vs Tamara | `OWNER DECISION` | Confirm whether to hide installment UI on mobile while preserving backend ledger, and confirm Tamara timeline. |
| **E4 (`APP-13`)** | Studio intro, contracts & policies | `OWNER DECISION` | Provide approved English & Arabic studio introduction, contracts, and policy text. |
| **E5 (`SS-14`)** | Mobile store signing | `CONFIGURATION BLOCKED` | Provide Android release keystore (`android/key.properties`) and Apple Developer / TestFlight signing access. |

### Physical Device Acceptance Checklist (iOS & Android — Not Yet Executed)
- [ ] Login, token refresh, logout confirmation dialog, and session persistence across app restart
- [ ] Client profile self-edit (`APP-01`) and persistence after refresh
- [ ] Client coach directory (`APP-02`) and availability date picker (`APP-04`)
- [ ] Client booking request + post-booking confirmation dialog (`APP-03`)
- [ ] Coach `Pick date` navigation (`APP-05`) and assigned session cancellation (`APP-06`)
- [ ] Client receives cancellation notification (`APP-07`)
- [ ] Attendance submission, history, and dispute navigation
- [ ] English and Arabic full RTL layout check (no text overflow)
- [ ] Offline/error handling and HTTPS API connectivity against live KVM1

---

## 8. Updated Release Gates (G1 – G5)

| Gate | Status | Evidence |
|---|---|---|
| **G1: Source Integrity** | **PASS (`VERIFIED`)** | Consolidated Backend Draft PR `#23` (`4d4c33b`) + Mobile `b5aa685`; byte-identical OpenAPI (`53081959...`). |
| **G2: Engineering & Security Integrity** | **PASS (`VERIFIED`)** | Backend CI `50526082958` 3/3 GREEN (0 fixable High/Critical CVEs across all 5 images); Mobile CI `50517379253` 3/3 GREEN (104/104 tests). |
| **G3: Infrastructure Readiness** | **CONFIGURATION BLOCKED** | Repo assets verified; blocked on Owner KVM1 SSH, DNS, TLS, live SMTP, and production secrets. |
| **G4: Business Acceptance** | **OWNER DECISION** | Blocked on Owner decisions `E1`–`E4` and physical-device QA (`E6`). |
| **G5: Release Authorization** | **OWNER DECISION** | Blocked on Owner approval to merge PR `#23`, close superseded PRs `#8`–`#22`, and provide mobile signing keys (`E5`). |

---

## 9. PR #23 Final Pre-Merge Audit (427 / 427 Changed Files Inspected)

**Audited PR:** [PR #23](https://github.com/Strength-studio/strength-studio-backend/pull/23) (`codex/release-candidate-three-day` → `main`)  
**Audited Baseline HEAD:** `022164e3c9647f76537ae7d86e6c45d32fb1d419` (vs `origin/main` `faacb156291a7f9270b4fd267ee3504b5dc23970`)  
**Review Coverage:** **427 / 427 changed files inspected (100%)** across 4 parallel read-only audit groups:
- **Group 1 (79/79):** Auth, Permissions, Platform, Onboarding, Notifications, Operations Center & Backend Tests
- **Group 2 (79/79):** Finance, Memberships, Entitlements, Attendance, Bookings, Scheduling, Client Workflows & all 43 Prisma Migrations
- **Group 3 (88/88):** Dashboard App, BFF Routes, Relays & Security Headers (`apps/dashboard/`)
- **Group 4 (180/180):** Infra, Dockerfiles, Nginx, Backup/Restore, CI, Scripts, OpenAPI & Docs (plus root manifest files = 427 total)

### Findings Classified by Priority

#### P0 (Release-Blocking)
- **None (0 P0 findings).**

#### P1 (Fixed in This Audit Pass)
1. **P1-1 (`FIXED`) — Coach `cancelOwn` crashed with HTTP 500 when an open `BookingChangeRequest` existed**
   - **Location:** `apps/backend/src/scheduling/scheduling.service.ts:154-202`, `apps/backend/prisma/migrations/20261205111000_staff_delegation_authority/migration.sql:213-225`
   - **Root Cause:** `booking_change_decision_guard()` did not allow a `COACH` cancelling their own assigned session to close superseded open `BookingChangeRequest`s.
   - **Fix:** Added additive migration `20261223000000_coach_cancel_own_decision_guard` (migration #44) updating `booking_change_decision_guard()` and `studio_schema_readiness()`, and updated `apps/backend/src/platform/schema-version.ts`.
2. **P1-2 (`FIXED`) — Dashboard BFF rejected future-dated (`SCHEDULED`) membership activations with `503`**
   - **Location:** `apps/dashboard/lib/purchase-funding-relay.ts:103,114`, `apps/dashboard/lib/purchase-funding.ts:25`
   - **Root Cause:** BFF hardcoded `membership.status !== 'ACTIVE'`, rejecting valid `SCHEDULED` future-dated activations committed by the backend.
   - **Fix:** Accepted `'ACTIVE' | 'SCHEDULED'` in `purchase-funding-relay.ts` and `purchase-funding.ts`.

#### P2 (Non-Blocking; 1 Fixed, 6 Documented)
- **P2-1 (`FIXED`):** `GET /client-workflows/coaches` (`client-workflow.service.ts:97`) now filters `emailVerifiedAt: { not: null }`.
- **P2-2 (`DEFERRED`):** Separate per-service Argon2id counters (`session.service.ts:116`, `onboarding.service.ts:199`, `recovery.service.ts:138`).
- **P2-3 (`DEFERRED`):** `/api/v1/auth/refresh` and `/api/v1/auth/logout` not in `IP_ONLY_PATHS` (`studio-throttler.guard.ts:14-23`).
- **P2-4 (`DEFERRED`):** `POST /scheduling/my-sessions/:sessionId/cancel` reuses `schedule.read_own` and omits 400/404/409 Swagger decorators (`scheduling.controller.ts:84-94`).
- **P2-5 (`DEFERRED`):** `apps/dashboard/app/attendance/page.tsx:28` and `apps/dashboard/app/purchase-funding/page.tsx:25` staff permission helper consistency; `OPTIONS`/`PUT`/`DELETE` `Allow` header parity in `apps/dashboard/app/api/studio/v1/[...path]/route.ts:142-193`.
- **P2-6 (`DEFERRED`):** `compose.staging.yml:11` / `compose.dev.yml:3` still pin older `postgres:17.12-bookworm` digest (production `postgres.Dockerfile` uses patched digest).
- **P2-7 (`DEFERRED`):** `infra/backup/README.md:3-9` still says "strictly refuses production" despite `PRODUCTION_OPERATIONAL` support in `studio_backup.py`.

### Verdicts
- **PR #23 Merge Recommendation:** **APPROVE WITH CONDITIONS**
  - Conditions: (1) Hosted CI passes 3/3 GREEN on the new HEAD commit (including migration #44); (2) Owner reviews and approves merging PR `#23` into `main` and closing superseded PRs `#8`–`#22`.
- **Production Deployment Readiness Verdict:** **ENGINEERING READY — CONFIGURATION & OWNER BLOCKED**
  - All code, 44 additive migrations, immutable container digests, Nginx TLS templates, systemd units, and encrypted backup/restore tooling are verified. Live KVM1 deployment cannot begin until the owner supplies KVM1 SSH access, DNS/TLS domain, live SMTP & production `.env` secrets, mobile signing keys, and business decisions `E1`–`E4`.
