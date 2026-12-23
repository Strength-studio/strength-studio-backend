# Strength Studio — S17-C3 Remediation Report
## Staging Bootstrap, Proxy Trust, Dashboard BFF Throttling, Configuration Hardening & Deployment Packaging (`F-03`, Partial `F-15`, `F-20.5`, `F-20.9`)

---

## 1. Executive Summary
- **Milestone:** S17-C3 (Staging Deployment Readiness, Infrastructure Packaging & Final Security Hardening)
- **Repository:** `Strength-studio/strength-studio-backend`
- **Base PR / Verified S17-C2 SHA:** Draft PR #14 (`codex/s17-c2-staging-runtime-delivery` @ `3bbcd0918e54493165a7b402d8eb7cac5503568f`)
- **S17-C3 Branch:** `codex/s17-c3-staging-bootstrap-deployment`
- **Draft PR:** https://github.com/Strength-studio/strength-studio-backend/pull/15 (`OPEN`, `isDraft: true`, unmerged)
- **Final Hardened Code SHA:** `16ab8b0e4f42b675b209163685e6af67e49d1e37`
  - Hosted CI (`pull_request`): https://github.com/Strength-studio/strength-studio-backend/actions/runs/46684486330 (`success`, 4/4 jobs — `verify`, `staging-assets`, `mobile`, `ios-compile`; **428/428 automated tests passed, 0 failed, 0 skipped**)
  - Hosted CI (`push`): https://github.com/Strength-studio/strength-studio-backend/actions/runs/46684468458
  - *Doc-closure HEAD note:* Final branch `HEAD` is this documentation-only closure commit on top of `16ab8b0e4f42b675b209163685e6af67e49d1e37` (zero code, test, or infrastructure delta from `16ab8b0`), verified by PR #15's final hosted CI rollup.
- **Superseded / Historical S17-C3 Candidates (Retained for Audit Lineage Only):**
  - *Historical pre-hardening code candidate:* `c76bbd930893dc1ba491748be6637fe557b6ed3f` — CI runs `46677211058` / `46677230899` (427/427 tests passed; superseded by final security hardening).
  - *Historical pre-hardening docs candidate:* `11b8c7f7b14edd1fc06692bf96c0890f1d6fd743` — CI runs `46679514780` / `46679498429` (427/427 tests passed; superseded by final security hardening).
- **Authorization States (Unchanged):** Staging `NO-GO` (`F-04` remains open), Beta `NO-GO`, Production `NO-GO`, Production Deployment `NOT AUTHORIZED`. No staging or production deployment occurred.

---

## 2. Final Security Hardening Pass Summary (`16ab8b0`)
Following initial S17-C3 qualification (`11b8c7f`), a focused final-hardening pass closed two residual defense-in-depth gaps:

1. **Positive Staging Bootstrap Target Verification (Status: `VERIFIED`):**
   - Replaced blacklist-only database checking with mandatory **positive, fail-closed target authorization** via `STAGING_BOOTSTRAP_EXPECTED_DB` in `apps/backend/src/staging-bootstrap.ts`.
   - Enforces valid PostgreSQL identifier syntax, rejects production/live names (`/(?:prod(?:uction)?|(?:^|[_-])live(?:$|[_-]))/i`), positively requires an explicit `staging` segment (`/(?:^|[_-])staging(?:$|[_-])/i`), requires exact string equality between `MIGRATION_DATABASE_URL` and `STAGING_BOOTSTRAP_EXPECTED_DB`, refuses non-staging `APP_ENV` and non-staging `NODE_ENV` (`development`/`test`/`production`), hardens PostgreSQL URL parsing (non-empty host, single path segment, safe URI decoding), and executes a server-side `SELECT current_database() AS db_name` assertion inside `runStagingBootstrap()` **before any write occurs**.
   - Added `sanitizeBootstrapErrorMessage()` to scrub any `postgres(ql)?://...` URI from CLI `stderr` output; unit tests verify DB passwords, full connection URLs, and admin passwords never appear in errors or logs.
2. **Narrowed Staging Trusted Proxy Boundary (Status: `VERIFIED`):**
   - Replaced subnet-wide `TRUSTED_PROXIES=172.28.0.0/24` with explicit deterministic `/32` static host entries in `compose.staging.yml` and `.env.staging.example`:
     - `nginx`: static `172.28.0.10` (`STAGING_NGINX_IP`)
     - `dashboard`: static `172.28.0.20` (`STAGING_DASHBOARD_IP`)
     - `backend` `TRUSTED_PROXIES`: `172.28.0.10/32,172.28.0.20/32`
   - Configured `staging_internal` IPAM with `subnet: 172.28.0.0/24` and `ip_range: 172.28.0.128/25` so dynamic containers (`postgres`, `backend`, ad-hoc migration/bootstrap containers) allocate strictly outside static proxy IPs and are **never trusted** as forwarding proxies.
   - Added JSON-parsed Compose topology verification to CI `staging-assets` (`PASS: staging Compose topology verified (TRUSTED_PROXIES=172.28.0.10/32,172.28.0.20/32, dynamic range=172.28.0.128/25)`) plus unit regressions proving untrusted sibling containers on `172.28.0.0/24` (including IPv4-mapped IPv6 `::ffff:172.28.0.129`) cannot spoof `X-Forwarded-For` or `X-Forwarded-Proto`.

---

## 3. F-03 Root Causes Confirmed & Findings Addressed
1. `loadConfig()` left `DASHBOARD_ORIGIN` and `ONBOARDING_DELIVERY_KEY` optional even in `staging`/`production`, causing delayed runtime `503 ONBOARDING_UNAVAILABLE` failures and permitting identical signing/delivery keys.
2. Express lacked an explicit trusted proxy configuration (`trust proxy` unset), leaving forwarding headers unvalidated and prone to misconfiguration behind Nginx/Docker.
3. Global `ThrottlerGuard` (`120 req/60s`, login `12/60s`) keyed solely on `req.ip`, forcing all Dashboard BFF users behind one server IP to share a single rate-limit bucket.
4. Multiple Dashboard BFF `GET` relays (`operations-center-relay.ts`, `operations-relay.ts`, `onboarding-relay.ts`) performed redundant `GET /me` preflights on every `GET` request, and concurrent Dashboard requests fired duplicate `GET /me` calls for the same access token.
5. `local-seed.ts` refused non-development/non-loopback databases with no controlled, idempotent synthetic staging bootstrap mechanism.
6. Zero staging Dockerfiles, Compose files, Nginx reverse proxy configurations, systemd units, Next.js security headers (`F-20.9`), consistent BFF `OPTIONS`/`PUT`/`DELETE` relay delegations (`F-20.5`), or deployment/rollback runbooks existed.

- **`F-03` [BLOCKER]:** **`VERIFIED`**
- **`F-20.5` [MEDIUM]:** **`VERIFIED`** (`OPTIONS`/`PUT`/`DELETE` delegation consistency in `apps/dashboard/app/api/studio/v1/[...path]/route.ts`; existing M1 `404` contract in `operations-relay.ts` preserved intentionally per `m1-operations.integration.test.cjs:320`)
- **`F-20.9` [MEDIUM]:** **`VERIFIED`** (`apps/dashboard/next.config.mjs` security headers + hardened Backend `helmet` + `Permissions-Policy`)
- **`F-15` [HIGH — partial staging boundary scope only]:** **`VERIFIED` (partial)** / overall `F-15` remains **`CONFIRMED`** pending `S17-D5` / Owner Policy `O-12`

### Findings Deferred
- **`F-04` [BLOCKER]:** `S17-C4` (full integrated live qualification gate)
- **`F-06`–`F-14`, full `F-15`, `F-16`–`F-18`, native `F-19`, remaining `F-20` sub-items, `F-21`:** Assigned per `S17-REMEDIATION-TRACKER.md` to `S17-D1`–`S17-D8` (and owner gates `O-02`, `O-09`, `O-11`, `O-12`, `O-17`).

---

## 4. Architecture & Controls Implemented

### Configuration Hardening
- **`apps/backend/src/platform/config.ts`:** Mandatory `DASHBOARD_ORIGIN` and `ONBOARDING_DELIVERY_KEY` when `APP_ENV` is `staging` or `production`; enforces `ONBOARDING_DELIVERY_KEY !== AUTH_SIGNING_KEY`; validates `API_HOST` and `TRUSTED_PROXIES` fail-fast; preserves non-production test harness compatibility.
- **`apps/dashboard/lib/session.ts`:** Allows internal HTTP `API_BASE_URL` strictly when `APP_ENV=staging` and the single-label internal hostname (`backend`) is listed in `API_INTERNAL_HTTP_ALLOWLIST`.
- **`.env.example` & `.env.staging.example`:** Safe placeholders only (zero secrets); `.env.staging.example` defines `STAGING_NGINX_IP=172.28.0.10`, `STAGING_DASHBOARD_IP=172.28.0.20`, `TRUSTED_PROXIES=172.28.0.10/32,172.28.0.20/32`, and `STAGING_BOOTSTRAP_EXPECTED_DB=strength_studio_staging`.

### Proxy Trust Model
- **`apps/backend/src/platform/proxy.ts` & `apps/backend/src/app.ts`:**
  - `TRUSTED_PROXIES` defaults to empty (`app.set('trust proxy', false)` — ignores all forwarding headers).
  - Strictly parses IPv4/IPv6 addresses and CIDRs (`/8`–`/32` for IPv4, `/32`–`/128` for IPv6); rejects `*`, `true`, `false`, `all`, `0.0.0.0/0`, `::/0`, overly broad masks, and hostnames.
  - `resolveClientIp()` normalizes IPv4-mapped IPv6 (`::ffff:...`) and walks `X-Forwarded-For` **right-to-left** strictly across configured trusted hops, stopping safely on the first untrusted or malformed IP.
  - `resolveRequestProtocol()` honors `X-Forwarded-Proto` (`https`/`http` only) solely when the immediate socket peer is trusted.
  - Staging Compose restricts trust to exact `/32` static IPs (`172.28.0.10/32,172.28.0.20/32`) outside the dynamic container pool (`172.28.0.128/25`).

### Identity-Aware Rate-Limit Model
- **`apps/backend/src/platform/studio-throttler.guard.ts`:**
  - Authenticated API routes with a valid, non-expired, server-signed Bearer access JWT (`Sessions.parseAccess`) are tracked by `user:<uuid>`.
  - Public authentication, registration, onboarding, and recovery endpoints (`/api/v1/auth/login`, `/register`, `/request-password-reset`, `/reset-password`, `/accept-invitation`, `/verify-email`, `/setup-password`, `/resend-verification`) are **always** IP-bucketed (`ip:<clientIp>`), even if a Bearer header is supplied.
  - Forged/expired Bearer JWTs fall back strictly to `ip:<clientIp>`. Client-supplied actor headers (`X-Studio-Actor`) are never read for throttling.
  - Dashboard `/api/session/[action]` forwards validated client IP (`forwardedClientIp()`) through the trusted Dashboard BFF peer (`172.28.0.20/32`).

### Dashboard `/me` Optimization
- Removed redundant `GET /me` preflights on `GET` routes in `operations-center-relay.ts`, `operations-relay.ts`, and `onboarding-relay.ts` where Backend `@RequireAction(...)` enforces identical RBAC (`401`/`403`).
- Kept authoritative live `GET /me` + `X-Studio-Actor` verification on all state-mutating writes and role-projected finance reads, backed by `resolveIdentity()` strictly in-flight coalescing (`SHA-256(token)` key, cleared in `finally`, zero post-settlement cache).

### Positive-Target Synthetic Staging Bootstrap
- **`apps/backend/src/staging-bootstrap.ts`** (`pnpm bootstrap:staging`):
  - Strictly staging-only (`APP_ENV=staging`, `NODE_ENV` unset or `staging`, explicit `STAGING_BOOTSTRAP_ENABLED=true`).
  - Mandatory positive target check (`STAGING_BOOTSTRAP_EXPECTED_DB`), exact URL match, positive `staging` naming segment, negative production/live guard, robust URL parsing, and live PostgreSQL `SELECT current_database()` verification before any write.
  - Allowlisted non-production email domains, high-entropy 16–256 char password policy, random 32-byte passwords for synthetic QA accounts when omitted, redacted JSON summary output, and URI-redacted error reporting.
  - Preserves `apps/backend/src/local-seed.ts` completely untouched.

### Deployment Packaging, Security Headers & Runbooks
- **Dockerfiles & Compose:** `.dockerignore`, `infra/docker/backend.Dockerfile`, `infra/docker/dashboard.Dockerfile` (multi-stage `node:22-bookworm-slim`, isolated `prod-deps`, non-root `USER node`, `openssl`, `PrismaClient` & `next` runtime smoke-tested, zero `.env` baked into layers), `compose.staging.yml` (`staging_internal` `internal: true`, zero published PG ports, deterministic static proxy `/32` IPs + `ip_range: 172.28.0.128/25`).
- **Reverse Proxy & Systemd:** `infra/nginx/staging.conf` (HTTP→HTTPS 301, TLS 1.2/1.3, HSTS + security headers, `server_tokens off`, edge rate limits, header overwrite `$remote_addr`/`https`, WebSocket `/socket.io/`, `deny all` on `/.env`, `/.git`, `/sandbox-mail`, `/backups`, `/metrics`) and `infra/systemd/strength-studio-staging.service`.
- **Headers (`F-20.9`):** `apps/dashboard/next.config.mjs` (`poweredByHeader: false`, CSP, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy, COOP, `Cache-Control: no-store` on `/api/*`), Backend `helmet` + `Permissions-Policy`.
- **Runbooks:** `docs/deployment/staging/DEPLOYMENT-RUNBOOK.md` and `docs/deployment/staging/ROLLBACK-AND-RECOVERY.md` (including partial `F-15` staging backup/retention/key-custody boundaries).

---

## 5. Files Changed (Cumulative S17-C3 vs `3bbcd09`)
- **Backend (`apps/backend/`):** `src/app.ts`, `src/platform/config.ts`, `src/platform/http.ts`, `src/platform/proxy.ts` (new), `src/platform/studio-throttler.guard.ts` (new), `src/staging-bootstrap.ts` (new), `test/s17-c2-staging-runtime.unit.test.cjs`, `test/s17-c3-config-proxy-bootstrap.unit.test.cjs` (new), `test/s17-c3-proxy-throttle-bootstrap.integration.test.cjs` (new)
- **Dashboard (`apps/dashboard/`):** `next.config.mjs` (new), `lib/session.ts`, `lib/operations-center-relay.ts`, `lib/operations-relay.ts`, `lib/onboarding-relay.ts`, `lib/financial-relay.ts`, `lib/integrity-relay.ts`, `lib/notification-relay.ts`, `lib/commercial-relay.ts`, `lib/client-write-relay.ts`, `lib/client-workflow-relay.ts`, `app/api/session/[action]/route.ts`, `app/api/studio/v1/[...path]/route.ts`, `test/s17-c3-bff-hardening.integration.test.cjs` (new)
- **Infra, CI & Root:** `.dockerignore` (new), `.gitignore`, `.env.example`, `.env.staging.example` (new), `compose.staging.yml` (new), `infra/docker/backend.Dockerfile` (new), `infra/docker/dashboard.Dockerfile` (new), `infra/nginx/staging.conf` (new), `infra/systemd/strength-studio-staging.service` (new), `package.json`, `.github/workflows/foundation.yml`
- **Docs:** `docs/deployment/staging/DEPLOYMENT-RUNBOOK.md` (new), `docs/deployment/staging/ROLLBACK-AND-RECOVERY.md` (new), `docs/remediation/S17-REMEDIATION-TRACKER.md`, `docs/remediation/S17-C3-REMEDIATION-REPORT.md` (new)

---

## 6. Verification & Hosted CI Evidence

### Local Validation Notes (Transparent Tool Limitations)
- Local host lacks `docker`, `nginx`, PostgreSQL 17, Flutter SDK, and Node 22 (local host has Node 20.19.5).
- Locally executed and passed on `16ab8b0`: Backend `tsc`, 30/31 backend unit tests (all 5 S17-C3 suites passed; `effect-advisory` requires Node 22/pnpm CI environment), OpenAPI 0-diff, Dashboard `tsc --noEmit` + `next build`, and Python backup tests (3/3).
- Full Node 22, PostgreSQL 17, Chrome, Docker, Nginx, and Flutter Web/Android/iOS validation executed natively and passed 100% in hosted GitHub Actions CI.

### Final Hardened Code Hosted CI (`16ab8b0e4f42b675b209163685e6af67e49d1e37`)
- **`pull_request` run:** https://github.com/Strength-studio/strength-studio-backend/actions/runs/46684486330 (**4/4 jobs `SUCCESS`**)
- **`push` run:** https://github.com/Strength-studio/strength-studio-backend/actions/runs/46684468458

| Job / Suite | Passed | Failed | Skipped | Verified Details |
|---|---:|---:|---:|---|
| `verify` — Python backup unit tests | 3 | 0 | 0 | `infra/backup` unittest |
| `verify` — Backend unit tests | 31 | 0 | 0 | Includes all 5 S17-C3 suites (config, proxy, narrowed `/32` proxy boundary, throttler guard, positive-target bootstrap + URI redaction) + `effect-advisory` |
| `verify` — Backend PG17 integration tests | 239 | 0 | 0 | Includes 3 S17-C3 PG17 suites (5 concurrent users behind shared proxy, untrusted XFF spoofing, live `current_database()` bootstrap target verification + mismatch-before-writes + idempotency) |
| `verify` — Dashboard HTTP + Chrome regression | 79 | 0 | 0 | Includes 3 S17-C3 BFF suites (`F-20.5`, `F-20.9`, 0 redundant `/me`, in-flight coalescing, logout/account-switch/`ACTOR_CHANGED`, 5 concurrent users) |
| `verify` — OpenAPI snapshot check | PASS | 0 | 0 | 0 diff |
| `staging-assets` — Compose, Nginx & Docker | PASS | 0 | 0 | JSON Compose topology verified (`TRUSTED_PROXIES=172.28.0.10/32,172.28.0.20/32`, `ip_range=172.28.0.128/25`, 0 public PG ports); `nginx -t` PASS; Backend & Dashboard multi-stage Docker builds, `USER node`, live `PrismaClient`, `next --version`, 0 `.env` in layers |
| `mobile` — Flutter analyze, tests & builds | 76 | 0 | 0 | `No issues found!`, 76/76 Flutter tests, Web release, Android debug APK |
| `ios-compile` — iOS Simulator | PASS | 0 | 0 | Unsigned simulator compile PASS |
| **Grand Total** | **428** | **0** | **0** | **0 failed, 0 skipped, 0 cancelled** |

---

## 7. Remaining Limitations
- Staging has **not** been deployed to a live VPS; live TLS issuance, real infrastructure smoke testing, and physical Android/iOS QA (58 S16 cases) have **not** been executed.
- Stacked PRs #8–#15 remain open, Draft, and unmerged (`F-04`); integrated live qualification across the full candidate stack is next in **S17-C4**.
- Full `F-15` disaster recovery (`O-12`), production attendance capture (`O-09`), production SMTP (`O-11`), and production bootstrap (`O-02`) remain closed pending owner policy decisions.
- Staging readiness remains **`NO-GO`** until **S17-C4** passes.

---

## 8. Final Acceptance Checklist
- [x] Positive staging database identity verification implemented (`STAGING_BOOTSTRAP_EXPECTED_DB` + URL match + positive `staging` naming + server-side `SELECT current_database()` before writes); missing/mismatched/production/malformed targets fail closed without leaking secrets.
- [x] Trusted proxy trust boundary narrowed from `172.28.0.0/24` to deterministic static `/32` IPs (`172.28.0.10/32,172.28.0.20/32`) outside dynamic range `172.28.0.128/25`; untrusted container peers on the same subnet cannot spoof `X-Forwarded-For` or `X-Forwarded-Proto`.
- [x] All prior S17-C3 controls preserved (fail-fast config, identity-aware 5-user throttling, BFF `/me` optimization & zero-cache coalescing, `F-20.5`/`F-20.9`, multi-stage non-root Dockerfiles, Nginx, systemd, runbooks, untouched `local-seed.ts`).
- [x] Historical pre-hardening candidates (`c76bbd9`, `11b8c7f`) clearly labeled superseded; final hardened SHA (`16ab8b0`) and CI run (`46684486330`, 428/428 tests, 0 failed, 0 skipped) recorded in both report and tracker.
- [x] PR #15 remains Open/Draft/unmerged; PRs #8–#14 untouched; no deployment or VPS changes; S17-C4 not started.

**VERIFIED — S17-C3 FINALIZED, READY FOR S17-C4**
