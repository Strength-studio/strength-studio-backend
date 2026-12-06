# Strength Studio — S17-C4 Integrated Candidate Requalification Report

- **Qualification Phase:** S17-C4 Requalification (Post–Wave D Unified Remediation)
- **Repository:** `Strength-studio/strength-studio-backend`
- **Candidate Branch:** `codex/s17-wave-d-unified-remediation` (Draft PR #16, stacked on verified S17-C3 `3699cd8b2c1896488929e982cb18073c3cde6985`)
- **Verified Integrated Code SHA:** `7376388280932636fb90993c33e0e57bd8f81aa3`
- **Authoritative Hosted CI Evidence (5/5 Jobs Green):**
  - Push run `46727730863` (`https://github.com/Strength-studio/strength-studio-backend/actions/runs/46727730863`): **SUCCESS**
  - PR run `46727747190` (`https://github.com/Strength-studio/strength-studio-backend/actions/runs/46727747190`): **SUCCESS**
- **Schema Baseline -> Candidate:** `main` (`1fb9c220a4f234f3eb21d87019376b95b7635c7a`, 16 migrations) -> Candidate (31 migrations)
- **Date:** 1 December 2026

---

## 1. Authoritative Release Gate Verdicts (Conservative & Evidence-Based)

| Gate | Verdict | Rationale |
|---|---|---|
| **Technical Engineering Qualification (CI / Backend / DB / BFF / Compose / Mobile Builds)** | **PASS (WITH DOCUMENTED NON-CODE BOUNDARIES)** | All 21 S17-B findings (`F-01`–`F-21`) remediated and verified in hosted CI (448/448 tests PASS, 0 failures, 0 skips; 3/3 C4 live operational gates PASS; Android APK, Flutter Web, iOS Simulator compile PASS). |
| **Isolated Staging Readiness (M6 Gate)** | **CONDITIONAL GO — PENDING OWNER POLICY & PR STACK MERGE AUTHORIZATION** | All technical staging blockers (`F-01`, `F-02`, `F-03`, `F-04`) and high/medium/low code defects (`F-05`–`F-21`) are verified in hosted CI, including live populated upgrade (`16 -> 31`), operational staging encrypted backup/sanitized restore + app boot, and isolated Docker Compose fault injection. Remains gated on explicit owner approval of pending policy decisions (`O-02`, `O-09`, `O-11`, `O-12`, `O-17`) and explicit merge/deployment authorization (`O-13`, `O-14`). |
| **Beta Readiness** | **NO-GO** | 58 S16 physical-device Android & iOS QA cases are **NOT PERFORMED** (no physical Android/iOS hardware available); owner policy sign-offs pending. |
| **Production Readiness** | **NO-GO** | Production off-VPS DR (`O-12`), production SMTP (`O-11`), production attendance policy (`O-09`), Technical Administrator assignment (`O-13`), signed mobile store builds, and physical-device QA remain uncommissioned. |
| **Merge / Staging Deployment / Production Deployment** | **NOT AUTHORIZED** | All PRs `#6`–`#16` remain OPEN, Draft, and unmerged; zero deployment actions taken. |

---

## 2. Hosted CI Job Matrix (Verified SHA `7376388280932636fb90993c33e0e57bd8f81aa3`)

| CI Job | Runner | Job ID (Run `46727730863`) | Duration | Result | Verified Evidence |
|---|---|---|---|---|---|
| `verify` | `ubuntu-24.04` | `142930267573` | 3m 49s | **PASS** | 31/31 PG17 migrations deployed; **7/7** Python backup policy unit tests; **34/34** backend unit tests; **245/245** PG17 backend integration tests; **82/82** Dashboard HTTP + headless Chrome tests; OpenAPI snapshot **0 diff** |
| `c4-requalification` | `ubuntu-24.04` | `142930266811` | 3m 10s | **PASS** | **Gate 1:** Populated `16 -> 31` DB upgrade + live NestJS app boot; **Gate 2:** Operational staging encrypted backup, tamper guard, sanitized restore + live NestJS app boot (`F-15`); **Gate 3:** Isolated `compose.staging.yml` runtime fault injection (4 faults + secret-leak audit) |
| `staging-assets` | `ubuntu-24.04` | `142930267695` | 55s | **PASS** | JSON Compose topology (`TRUSTED_PROXIES=172.28.0.10/32,172.28.0.20/32`, `ip_range=172.28.0.128/25`, 0 public PG ports); Nginx `nginx -t` PASS; multi-stage Docker builds (`USER node`, PrismaClient verified, `next --version`, zero `.env` in image layers) |
| `mobile` | `ubuntu-24.04` | `142930267303` | 4m 32s | **PASS** | `flutter analyze` `No issues found!`; **80/80** Flutter tests PASS (0 skipped); Flutter Web release build PASS; Android debug APK build (with `FLAG_SECURE`) PASS |
| `ios-compile` | `macos-15-intel` | `142930267448` | 8m 36s | **PASS** | Unsigned iOS Simulator Xcode build PASS (verifies Swift `SceneDelegate` blur cover, `AppDelegate` Keychain fresh-install cleanup, and `CFBundleLocalizations` `en`/`ar`) |

**Aggregate Automated Test Count:** **448 passed, 0 failed, 0 skipped.**

---

## 3. Detailed Evidence for Previously Open S17-C4 Qualification Gaps

### 3.1 Gate 1 — Populated Database Upgrade (`main` 16 -> Candidate 31 Migrations) + Live App Startup
- **Script:** `scripts/qualification/populated-upgrade.mjs`
- **Procedure:** Created clean PG17 database -> applied exact 16 `main` baseline migrations (`20261104000100_foundation` through `20261127000100_client_profile_maintenance`) -> populated realistic legacy records (`app_user`, `coach_profile`, `client_profile`, `session_type`, `package`, `package_version`, `purchase`, `complimentary_acceptance`, `payment` 250.00 SAR, `payment_allocation` 250.00 SAR, `membership` ACTIVE, `scheduled_session`, `booking` CONFIRMED, `audit_log`) -> ran `prisma migrate deploy` across candidate migrations `#17`–`#31` -> booted live NestJS app using least-privilege `studio_api`.
- **Measured Parity:**
  - Migrations applied: `16 -> 31`, `0` unfinished/rolled-back.
  - Pre-upgrade == Post-upgrade: `users: 4`, `purchases: 1`, `payments: 1`, `payment_total: "250.0000"`, `allocations: 1`, `allocation_total: "250.0000"`, `memberships: 1`, `bookings: 1`, `audits: 1`, `backfilled_finance_accounts: 1`.
  - Schema readiness: `studio_schema_readiness()` returned `expectedApplied: true`, `unfinishedMigrations: "0"`, `requiredTablesPresent: true`.
  - Live application boot via `studio_api`: `GET /api/v1/health/ready` (`200`), migrated legacy Admin login (`200`), `GET /api/v1/operations/readiness` (`200`), `GET /api/v1/finance/purchases` (`200`, legacy purchase present).

### 3.2 Gate 2 — Operational Staging Encrypted Backup, Sanitized Restore & Live App Startup (`F-15`)
- **Script:** `scripts/qualification/staging-backup-restore.mjs`
- **Procedure:** Migrated fresh staging DB (`31` migrations) -> ran `staging-bootstrap.js` -> seeded active `auth_session` + `PENDING` `notification_outbox` row -> executed `infra/backup/studio_backup.py backup` in `STUDIO_BACKUP_SCOPE=staging`, `APP_ENV=staging`, `STUDIO_BACKUP_EXPECTED_DB` mode -> verified MAC-authenticated `retention` -> verified tampered ciphertext copy fails **in memory** before target DB creation -> executed `restore --target-db ... --keep-target --post-restore-sanitize` -> verified restored DB state -> booted live NestJS app via `studio_api` directly against the restored DB.
- **Measured Evidence:**
  - Scope: `STAGING_OPERATIONAL`; `status: VERIFIED_STAGING_RESTORE`; `retained: true`; `runtimeAppendOnlyVerified: true`; `migrations: 31`.
  - Tampered archive rejected before any target DB creation (`pg_database` existence check = `false`).
  - Automated sanitization verified: `revokedSessions: 1`, `pausedNotifications: 1`; post-restore live SQL confirmed `0` active `auth_session` rows and `0` `PENDING`/`LEASED` `notification_outbox` rows.
  - Live application boot via `studio_api` against restored DB: `GET /api/v1/health/ready` (`200`), bootstrapped Admin login (`200`), `GET /api/v1/operations/readiness` (`200`), `GET /api/v1/packages/management` (`200`, restored catalog readable).

### 3.3 Gate 3 — Isolated Docker Compose Runtime Fault Injection & Secret-Leak Audit
- **Script:** `scripts/qualification/compose-fault-injection.sh`
- **Procedure:** Booted full isolated `compose.staging.yml` (`postgres`, `backend`, `dashboard`, `nginx`) bound strictly to `127.0.0.1` with ephemeral synthetic secrets & self-signed TLS cert -> applied 31 migrations via builder image -> ran one-shot `staging-bootstrap.js` -> verified HTTPS health/dashboard -> injected 4 runtime faults -> audited all container logs for secret leakage -> tore down with `docker compose down -v`.
- **Measured Evidence:**
  - Baseline HTTPS: `/api/v1/health/ready` = `200`, Dashboard `/` = `200`.
  - **Fault 1 (Concurrent Duplicate Idempotent Write):** Simultaneous identical `POST /api/v1/session-types` calls with identical `Idempotency-Key` returned identical `sessionTypeId` (zero duplicate rows).
  - **Fault 2 (PostgreSQL Container Restart Mid-Operation):** `docker compose restart postgres` -> `backend` reconnected cleanly; `/api/v1/health/ready` = `200` and authenticated `GET /api/v1/me` = `200`.
  - **Fault 3 (Graceful Backend SIGTERM & Restart):** `docker compose restart backend` -> clean shutdown & recovery; `/api/v1/health/ready` = `200` and `GET /api/v1/me` = `200`.
  - **Fault 4 (Rate-Limit Saturation):** Rapid invalid login burst triggered `429` cleanly while `/api/v1/health/ready` stayed `200`.
  - **Secret Leakage Audit:** Zero occurrences of `POSTGRES_PASSWORD`, `STUDIO_API_PASSWORD`, `AUTH_SIGNING_KEY`, `ONBOARDING_DELIVERY_KEY`, `DASHBOARD_CSRF_KEY`, or `STAGING_BOOTSTRAP_ADMIN_PASSWORD` in `docker compose logs`.

---

## 4. Explicit Remaining Non-Code Boundaries (Not Overclaimed)

1. **Physical-Device Mobile QA (58 S16 Cases):** **NOT PERFORMED** across Android Emulator, Physical Android, iOS Simulator interactive UI, and Physical iOS (no physical devices or interactive simulators in CI/local host). Automated Flutter unit/widget tests (`80/80`), static analysis, Web release build, Android APK build, and macOS Xcode iOS Simulator compile all passed.
2. **Owner Policy Sign-Offs Still Required Before Production / Beta Commissioning:**
   - `O-02`: Formal sign-off on Staff/Coach password recovery policy & production Admin bootstrap lifecycle.
   - `O-09`: Formal sign-off on production attendance capture rules (`NO_SHOW`/`RETRACTED` 0-debit, Day N+1 verification).
   - `O-11`: Production SMTP sender/domain, notification categories & reminder schedules (sandbox-only in staging; production SMTP remains closed).
   - `O-12`: Production off-VPS backup storage provider, external key custody, alerting & scheduled restore-drill cadence (staging encrypted backup/sanitized restore verified; production off-VPS DR remains uncommissioned).
   - `O-13` / `O-14`: Designated Technical Administrator and separate formal go-live authorization.
   - `O-17` / `KH-07`: Formal confirmation of repeat package renewal cardinality (implemented as active/pending uniqueness allowing renewals after expiry/termination/exhaustion).
3. **PR Stack Unmerged:** PRs `#6`–`#16` remain OPEN Draft PRs; `main` remains frozen at `1fb9c220a4f234f3eb21d87019376b95b7635c7a`.
