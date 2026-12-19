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
