# Strength Studio — S17-C3 Remediation Report
## Staging Bootstrap, Proxy Trust, Dashboard BFF Throttling, Configuration Hardening & Deployment Packaging (`F-03`, Partial `F-15`, `F-20.5`, `F-20.9`)

---

## 1. Executive Summary
- **Milestone:** S17-C3 (Staging Deployment Readiness & Infrastructure Hardening)
- **Repository:** `Strength-studio/strength-studio-backend`
- **Base PR / Verified S17-C2 SHA:** Draft PR #14 (`codex/s17-c2-staging-runtime-delivery` @ `3bbcd0918e54493165a7b402d8eb7cac5503568f`)
- **S17-C3 Branch:** `codex/s17-c3-staging-bootstrap-deployment`
- **Draft PR:** https://github.com/Strength-studio/strength-studio-backend/pull/15 (`OPEN`, `isDraft: true`, unmerged)
- **Code Verified SHA:** `c76bbd930893dc1ba491748be6637fe557b6ed3f` (CI run `46677211058`: 4/4 jobs `SUCCESS` — `verify`, `staging-assets`, `mobile`, `ios-compile`; **427/427 tests passed, 0 failed, 0 skipped**)
- **Authorization States (Unchanged):** Staging `NO-GO` (`F-04` remains open), Beta `NO-GO`, Production `NO-GO`, Production Deployment `NOT AUTHORIZED`. No VPS/production deployment occurred.

---

## 2. F-03 Root Causes Confirmed
1. `loadConfig()` left `DASHBOARD_ORIGIN` and `ONBOARDING_DELIVERY_KEY` optional even in `staging`/`production`, causing delayed runtime `503 ONBOARDING_UNAVAILABLE` failures and permitting identical signing/delivery keys.
2. Express lacked an explicit trusted proxy configuration (`trust proxy` unset), leaving forwarding headers unvalidated and prone to misconfiguration behind Nginx/Docker.
3. Global `ThrottlerGuard` (`120 req/60s`, login `12/60s`) keyed solely on `req.ip`, forcing all Dashboard BFF users behind one server IP to share a single rate-limit bucket.
4. Multiple Dashboard BFF `GET` relays (`operations-center-relay.ts`, `operations-relay.ts`, `onboarding-relay.ts`) performed redundant `GET /me` preflights on every `GET` request, and concurrent Dashboard requests fired duplicate `GET /me` calls for the same access token.
5. `local-seed.ts` refused non-development/non-loopback databases with no controlled, idempotent synthetic staging bootstrap mechanism.
6. Zero staging Dockerfiles, Compose files, Nginx reverse proxy configurations, systemd units, Next.js security headers (`F-20.9`), consistent BFF `OPTIONS`/`PUT`/`DELETE` relay delegations (`F-20.5`), or deployment/rollback runbooks existed.

---

## 3. Findings Addressed
- **`F-03` [BLOCKER]:** **`VERIFIED`**
- **`F-20.5` [MEDIUM]:** **`VERIFIED`** (`OPTIONS`/`PUT`/`DELETE` delegation consistency in `apps/dashboard/app/api/studio/v1/[...path]/route.ts`; existing M1 `404` contract in `operations-relay.ts` preserved intentionally per `m1-operations.integration.test.cjs:320`)
- **`F-20.9` [MEDIUM]:** **`VERIFIED`** (`apps/dashboard/next.config.mjs` security headers + hardened Backend `helmet` + `Permissions-Policy`)
- **`F-15` [HIGH — partial staging boundary scope only]:** **`VERIFIED` (partial)** / overall `F-15` remains **`CONFIRMED`** pending `S17-D5` / Owner Policy `O-12`

---

## 4. Findings Deferred
- **`F-04` [BLOCKER]:** `S17-C4` (full integrated live qualification gate)
- **`F-06`–`F-14`, full `F-15`, `F-16`–`F-18`, native `F-19`, remaining `F-20` sub-items, `F-21`:** Assigned per `S17-REMEDIATION-TRACKER.md` to `S17-D1`–`S17-D8` (and owner gates `O-02`, `O-09`, `O-11`, `O-12`, `O-17`).

---

## 5. Architecture Decisions
- **Modular monolith preserved:** Zero external rate-limit brokers (Redis) or unnecessary orchestration added; identity-aware throttling runs cleanly inside NestJS `StudioThrottlerGuard` using cryptographic JWT verification (`Sessions.parseAccess`).
- **Zero-cache single-flight identity coalescing:** Dashboard BFF `resolveIdentity()` deduplicates strictly *concurrent in-flight* `GET /me` requests keyed by `SHA-256(token)` and clears immediately on settlement (`finally`), avoiding any global cache or stale-account/revocation window.
- **Air-gapped internal Docker network:** `compose.staging.yml` places `postgres`, `backend`, and `dashboard` exclusively on `staging_internal` (`internal: true`, `172.28.0.0/24`), with only `nginx` bridging `staging_edge` and `staging_internal`.

---

## 6. Configuration Changes
- **`apps/backend/src/platform/config.ts`:**
  - `DASHBOARD_ORIGIN` and `ONBOARDING_DELIVERY_KEY` are now mandatory when `APP_ENV` is `staging` or `production`.
  - Enforces `ONBOARDING_DELIVERY_KEY !== AUTH_SIGNING_KEY` whenever both are set.
  - Validates `API_HOST` and `TRUSTED_PROXIES` at startup (fail-fast).
  - Preserves backward compatibility for non-production development/test harnesses.
- **`apps/dashboard/lib/session.ts`:**
  - Allows internal HTTP `API_BASE_URL` strictly when `APP_ENV=staging` and the single-label internal hostname (e.g. `backend`) is explicitly listed in `API_INTERNAL_HTTP_ALLOWLIST` (preserving strict SSRF protection).
- **`.env.example` & `.env.staging.example`:** Added documented safe placeholders only (zero secrets).

---

## 7. Proxy Trust Model
- **`apps/backend/src/platform/proxy.ts` & `apps/backend/src/app.ts`:**
  - `TRUSTED_PROXIES` defaults to empty (`app.set('trust proxy', false)` — ignores all forwarding headers).
  - Strictly parses IPv4/IPv6 addresses and CIDRs (`/8`–`/32` for IPv4, `/32`–`/128` for IPv6); rejects `*`, `true`, `false`, `all`, `0.0.0.0/0`, `::/0`, overly broad masks, and hostnames.
  - `resolveClientIp()` normalizes IPv4-mapped IPv6 (`::ffff:...`) and walks `X-Forwarded-For` **right-to-left** strictly across trusted hops, stopping safely on the first untrusted or malformed IP.
  - `resolveRequestProtocol()` honors `X-Forwarded-Proto` (`https`/`http` only) solely when the immediate socket peer is trusted.

---

## 8. Rate-Limit Model
- **`apps/backend/src/platform/studio-throttler.guard.ts`:**
  - Authenticated API routes with a valid, non-expired, server-signed Bearer access JWT are bucketed by `user:<uuid>` (isolating concurrent users behind a shared proxy/BFF while preventing session-switch bypasses for the same user).
  - Public authentication, registration, onboarding, and recovery endpoints (`/api/v1/auth/login`, `/register`, `/request-password-reset`, `/reset-password`, `/accept-invitation`, `/verify-email`, `/setup-password`, `/resend-verification`) are **always** IP-bucketed (`ip:<clientIp>`), even if a Bearer header is supplied.
  - Forged/expired Bearer JWTs fall back strictly to `ip:<clientIp>`. Client-supplied headers (`X-Studio-Actor`, etc.) are never read.
  - Dashboard `/api/session/[action]` forwards validated client IP (`forwardedClientIp()`) so anonymous browsers behind Nginx + BFF get isolated IP buckets when BFF is in `TRUSTED_PROXIES`.

---

## 9. Dashboard `/me` Optimization
- Removed redundant `GET /me` preflights on `GET` routes in `operations-center-relay.ts`, `operations-relay.ts`, and `onboarding-relay.ts` where Backend `@RequireAction(...)` enforces identical RBAC (`401`/`403`), cutting backend traffic by 50% on those reads.
- Kept authoritative live `GET /me` + `X-Studio-Actor` verification on all state-mutating writes and role-projected finance reads, backed by `resolveIdentity()` in-flight coalescing (`SHA-256(token)` key, zero post-settlement cache).
- Verified via live counting proxy in `s17-c3-bff-hardening.integration.test.cjs`: 0 `/me` calls on `GET /operations/readiness` & `GET /team`, in-flight coalescing on 5 concurrent `/me` calls, immediate `401` on logout, fresh User B identity on account switch, and `403 ACTOR_CHANGED` on stale-tab writes.

---

## 10. Bootstrap Implementation
- **`apps/backend/src/staging-bootstrap.ts`** (`pnpm bootstrap:staging`):
  - Strictly staging-only (`APP_ENV=staging`, `NODE_ENV !== 'production'`, explicit `STAGING_BOOTSTRAP_ENABLED=true`).
  - Refuses empty or production-like DB names (`/(?:^|[_-])prod(?:uction)?(?:$|[_-])/i`).
  - Requires allowlisted non-production domain for Admin and synthetic personas, plus high-entropy 16–256 char password (rejecting predictable weak patterns); generates random 32-byte passwords for synthetic QA accounts when `STAGING_BOOTSTRAP_SYNTHETIC_PASSWORD` is omitted.
  - Idempotently provisions Staging Admin + synthetic Coach/Staff/Client + Coach-Client assignment + SessionType + published 10-session Package + upcoming ScheduledSession + immutable audit entry, emitting only a redacted JSON summary (zero passwords/tokens logged).
  - Preserves existing `apps/backend/src/local-seed.ts` untouched.

---

## 11. Deployment Packaging & Reverse Proxy
- **`.dockerignore`**, **`infra/docker/backend.Dockerfile`**, **`infra/docker/dashboard.Dockerfile`**: Multi-stage `node:22-bookworm-slim` builds with isolated `prod-deps` stages (zero `typescript`/`prisma` CLI devDependencies in runtime images), non-root `USER node`, `openssl` installed for Prisma, private `0700` sandbox-mail directory, HTTP `HEALTHCHECK`, and zero `.env` baked into layers.
- **`compose.staging.yml`**: Isolated `staging_internal` (`internal: true`, `172.28.0.0/24`) + `staging_edge`, PostgreSQL 17.10 with zero published host ports, persistent named volumes `staging_postgres_data` & `staging_sandbox_mail`, C2 staging workflows/workers explicitly configured, production flags closed.
- **`infra/nginx/staging.conf`**: HTTP->HTTPS 301 redirect, TLS 1.2/1.3, HSTS + security headers, `server_tokens off`, edge rate-limit zones, client forwarding header overwrite (`X-Forwarded-For $remote_addr`, `X-Forwarded-Proto https`), WebSocket `/socket.io/` upgrade support, body limits (`16k`/`32k`), and explicit `deny all` for `/.env`, `/.git`, `/sandbox-mail`, `/backups`, `/metrics`.
- **`infra/systemd/strength-studio-staging.service`**: Systemd wrapper for `compose.staging.yml`.

---

## 12. Security Headers
- **Dashboard (`apps/dashboard/next.config.mjs`):** `poweredByHeader: false`, `Content-Security-Policy` (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`, staging/prod HSTS, and `Cache-Control: no-store` on `/api/*`.
- **Backend (`apps/backend/src/app.ts`, `platform/http.ts`):** Hardened `helmet` (`frameguard: deny`, `referrerPolicy: no-referrer`, `default-src 'none'`, staging/prod `HSTS`), `Permissions-Policy`, `Cache-Control: no-store`, `X-Request-Id`, and no `X-Powered-By`.
- **Edge (`infra/nginx/staging.conf`):** TLS HSTS + security headers with `always`.

---

## 13–15. Deployment Runbook, Rollback Runbook & Backup Boundaries
- Created `docs/deployment/staging/DEPLOYMENT-RUNBOOK.md` (prerequisites, SHA checkout, secret setup, artifact build/security validation, forward migrations, one-shot `bootstrap:staging`, startup, and 6-part post-startup verification checklist).
- Created `docs/deployment/staging/ROLLBACK-AND-RECOVERY.md` (application/artifact rollback, forward-only Prisma migration limitations, pre-migration snapshot requirement, mandatory post-restore `auth_session` revocation & outbox pause/dedup safety, disposable staging reset, and explicit partial `F-15` backup/retention/key-custody boundaries keeping `staging_sandbox_mail` and secrets out of shared backups).

---

## 16. Files Changed
- **Backend (`apps/backend/`):** `src/app.ts`, `src/platform/config.ts`, `src/platform/http.ts`, `src/platform/proxy.ts` (new), `src/platform/studio-throttler.guard.ts` (new), `src/staging-bootstrap.ts` (new), `test/s17-c2-staging-runtime.unit.test.cjs`, `test/s17-c3-config-proxy-bootstrap.unit.test.cjs` (new), `test/s17-c3-proxy-throttle-bootstrap.integration.test.cjs` (new)
- **Dashboard (`apps/dashboard/`):** `next.config.mjs` (new), `lib/session.ts`, `lib/operations-center-relay.ts`, `lib/operations-relay.ts`, `lib/onboarding-relay.ts`, `lib/financial-relay.ts`, `lib/integrity-relay.ts`, `lib/notification-relay.ts`, `lib/commercial-relay.ts`, `lib/client-write-relay.ts`, `lib/client-workflow-relay.ts`, `app/api/session/[action]/route.ts`, `app/api/studio/v1/[...path]/route.ts`, `test/s17-c3-bff-hardening.integration.test.cjs` (new)
- **Infra, CI & Root:** `.dockerignore` (new), `.gitignore`, `.env.example`, `.env.staging.example` (new), `compose.staging.yml` (new), `infra/docker/backend.Dockerfile` (new), `infra/docker/dashboard.Dockerfile` (new), `infra/nginx/staging.conf` (new), `infra/systemd/strength-studio-staging.service` (new), `package.json`, `.github/workflows/foundation.yml`
- **Docs:** `docs/deployment/staging/DEPLOYMENT-RUNBOOK.md` (new), `docs/deployment/staging/ROLLBACK-AND-RECOVERY.md` (new), `docs/remediation/S17-REMEDIATION-TRACKER.md`, `docs/remediation/S17-C3-REMEDIATION-REPORT.md` (new)

---

## 17–23. Tests Executed, Counts, Failures, Skips, CI Links, SHA & PR
- **Local Host Notes:** Local host lacks `docker`, `nginx`, PostgreSQL 17, and Flutter SDK; all four executed natively in hosted GitHub Actions CI (`ubuntu-24.04` + `macos-15-intel`). Local host verified Backend `tsc`, 29/29 offline unit tests, OpenAPI 0-diff, and Dashboard `tsc --noEmit` + `next build`.
- **Hosted CI Run (Code SHA `c76bbd930893dc1ba491748be6637fe557b6ed3f`):**
  - Push run: https://github.com/Strength-studio/strength-studio-backend/actions/runs/46677211058 (`success`, 4/4 jobs)
  - PR run: https://github.com/Strength-studio/strength-studio-backend/actions/runs/46677230899
- **Exact Test Counts (Run `46677211058`):**
  - Python backup unit tests: **3 passed, 0 failed, 0 skipped**
  - Backend unit tests (`pnpm test:unit`): **30 passed, 0 failed, 0 skipped**
  - Backend PG17 integration tests (`pnpm test:integration`): **239 passed, 0 failed, 0 skipped**
  - Dashboard HTTP + Chrome regression (`pnpm test:dashboard`): **79 passed, 0 failed, 0 skipped**
  - OpenAPI snapshot check: **PASS (0 diff)**
  - `staging-assets` (Compose config + zero public PG ports + `nginx -t` + Backend & Dashboard Docker builds + non-root `USER node` + `PrismaClient` + `next --version` + zero `.env` in layers): **PASS**
  - Flutter `mobile` (`flutter analyze` 0 issues + `flutter test` + Web release + Android debug APK): **76 passed, 0 failed, 0 skipped**
  - `ios-compile`: **PASS**
  - **Grand Total:** **427 passed / 0 failed / 0 skipped / 0 cancelled**
- **PR URL:** https://github.com/Strength-studio/strength-studio-backend/pull/15 (`OPEN`, `isDraft: true`)

---

## 24. Remaining Risks
- Stacked PRs #8–#15 remain unmerged (`F-04`); final integrated live qualification against a clean unified stack is required in `S17-C4`.
- Real staging VPS deployment, TLS cert issuance, and physical-device QA (58 S16 cases) are intentionally out of scope and unexecuted.
- Full production DR (`F-15` / `O-12`), production attendance capture (`O-09`), production SMTP (`O-11`), and production bootstrap (`O-02`) remain closed pending owner policy decisions.

---

## 25. Acceptance Checklist (`F-03`)
- [x] Root causes confirmed against actual codebase
- [x] Required staging/production config fails fast at startup (`DASHBOARD_ORIGIN`, `ONBOARDING_DELIVERY_KEY`, distinct keys, `API_HOST`, `TRUSTED_PROXIES`)
- [x] Explicit CIDR-validated trusted proxy model (`trust proxy` defaults to `false`; right-to-left `X-Forwarded-For`; untrusted/forged headers ignored)
- [x] Identity-aware rate-limiting verified with **5 concurrent synthetic users** behind shared proxy & Dashboard BFF; user 1 exhaustion does not throttle users 2–5; anonymous & login IP protection intact; forged headers ignored
- [x] Redundant Dashboard BFF `GET /me` calls eliminated on `GET` relays and concurrent `/me` calls coalesced in-flight with zero post-settlement cache; logout & account-switching safety verified
- [x] Controlled, idempotent, synthetic-only staging bootstrap (`bootstrap:staging`) implemented & verified on real PG17
- [x] Reproducible Dockerfiles, `compose.staging.yml` (zero public DB ports, non-root `USER node`, zero baked secrets), `infra/nginx/staging.conf` (`nginx -t` verified), and systemd unit created & CI-verified
- [x] Security headers (`F-20.9`) and `OPTIONS`/`PUT`/`DELETE` relay routing (`F-20.5`) implemented & verified
- [x] Deployment, rollback, and partial `F-15` backup-boundary runbooks completed
- [x] No production/VPS deployment; PRs #8–#14 untouched; all CI jobs pass with 0 skips

---

## 26. Recommendation for S17-C4
**VERIFIED — READY FOR S17-C4.** Proceed to S17-C4 (`F-04`) to execute the full integrated live qualification gate across the complete remediated stack (PR #8 through PR #15) before requesting formal M6 staging entry authorization.
