# Strength Studio — Isolated Staging Deployment Runbook

> **Authorization Notice:** This document describes how to build, validate, and operate an **isolated staging environment** once the S17-C4 qualification gate passes and an authorized Technical Administrator approves staging provisioning. It does **not** authorize production deployment (`deployment: "NOT_AUTHORIZED"`). Never copy production data, production credentials, or external SMTP credentials into staging.

---

## 1. Prerequisites

| Category | Requirement |
|---|---|
| **Host OS** | Ubuntu 24.04 LTS (isolated staging host or staging VM; separate from production) |
| **Container Runtime** | Docker Engine 26+ with Docker Compose v2 plugin (`docker compose version`) |
| **Database Engine** | PostgreSQL 17.10 (`postgres:17.10-bookworm`, managed inside `compose.staging.yml` on `staging_internal` only) |
| **DNS & TLS** | Staging hostname (e.g. `staging.<domain>`) pointing to the staging host; valid TLS cert & key (`staging.crt`, `staging.key`, `0600` private key) mounted read-only into Nginx at `/etc/nginx/certs/` |
| **Firewall / Network** | Allow inbound TCP `80` and `443` (ideally restricted to QA VPN/allowlist); **deny** all public access to PostgreSQL (`5432`), Backend (`3000`), and Dashboard (`3001`) |
| **Required Secrets** | Distinct cryptographically random values generated via `openssl rand -hex 32`: `AUTH_SIGNING_KEY`, `ONBOARDING_DELIVERY_KEY`, `DASHBOARD_CSRF_KEY`; distinct strong DB passwords `POSTGRES_PASSWORD` and `STUDIO_API_PASSWORD`; high-entropy `STAGING_BOOTSTRAP_ADMIN_PASSWORD` (16–256 chars) |
| **Storage** | Persistent Docker volumes `staging_postgres_data` (DB data) and `staging_sandbox_mail` (`0700` private capture directory for sandbox email JSONL); minimum 10 GB free disk |
| **Logging & Monitoring** | Docker json-file log rotation (`max-size`, `max-file`); monitor `/api/v1/health` and `/api/v1/health/ready`; **never** ship `/var/lib/strength-studio/sandbox-mail` to public log aggregators |

---

## 2. Deployment Procedure

### Step 1: Obtain the Exact Verified Candidate SHA
```bash
git clone https://github.com/Strength-studio/strength-studio-backend.git /opt/strength-studio-staging
cd /opt/strength-studio-staging
git checkout <APPROVED_STAGING_CANDIDATE_SHA>
git rev-parse HEAD
```

### Step 2: Provision Isolated Staging Environment File
```bash
sudo install -d -m 0700 /etc/strength-studio-staging /etc/strength-studio-staging/certs
sudo cp .env.staging.example /etc/strength-studio-staging/staging.env
sudo chmod 0600 /etc/strength-studio-staging/staging.env
```
Edit `/etc/strength-studio-staging/staging.env` and set:
- Distinct 32-byte hex values (`openssl rand -hex 32`) for `AUTH_SIGNING_KEY`, `ONBOARDING_DELIVERY_KEY`, and `DASHBOARD_CSRF_KEY`.
- Strong unique `POSTGRES_PASSWORD` and `STUDIO_API_PASSWORD`.
- Exact HTTPS `DASHBOARD_ORIGIN` (e.g. `https://staging.example.invalid`).
- `STAGING_NGINX_IP=172.28.0.10`, `STAGING_DASHBOARD_IP=172.28.0.20`, and `TRUSTED_PROXIES=172.28.0.10/32,172.28.0.20/32` (explicit static `/32` proxy trust boundary; dynamic containers reside in `172.28.0.128/25` and are strictly untrusted).
- `STAGING_BOOTSTRAP_EXPECTED_DB=strength_studio_staging` (mandatory positive target database verification; must match `MIGRATION_DATABASE_URL` and PostgreSQL `current_database()` exactly).
- `EMAIL_TRANSPORT=sandbox`, `STAGING_EMAIL_SANDBOX_MODE=file`, and non-production `STAGING_EMAIL_SANDBOX_ALLOWLIST`.
- Keep `STAGING_BOOTSTRAP_ENABLED=false` in the standing file (pass it only during Step 6 one-shot bootstrap).

### Step 3: Validate Packaging & Build Artifacts
```bash
# 1. Validate compose schema with resolved staging env
docker compose -f compose.staging.yml --env-file /etc/strength-studio-staging/staging.env config --quiet

# 2. Build Backend and Dashboard multi-stage images (non-root runtime user `node`)
docker compose -f compose.staging.yml --env-file /etc/strength-studio-staging/staging.env build --pull

# 3. Verify non-root runtime user and absence of secrets in built images
docker run --rm --entrypoint id strength-studio/backend:staging
docker run --rm --entrypoint id strength-studio/dashboard:staging

# 4. Validate Nginx configuration syntax against mounted TLS certs
docker run --rm \
  -v "$(pwd)/infra/nginx/staging.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "/etc/strength-studio-staging/certs:/etc/nginx/certs:ro" \
  nginx:1.27-alpine nginx -t
```

### Step 4: Start PostgreSQL & Run Forward Migrations
```bash
docker compose -f compose.staging.yml --env-file /etc/strength-studio-staging/staging.env up -d postgres

# Run Prisma migrations via the migrator role (`MIGRATION_DATABASE_URL`) inside staging_internal
docker compose -f compose.staging.yml --env-file /etc/strength-studio-staging/staging.env \
  run --rm --no-deps \
  -e MIGRATION_DATABASE_URL \
  backend node -e "require('node:child_process').execFileSync('npx', ['prisma', 'migrate', 'deploy', '--schema', 'apps/backend/prisma/schema.prisma'], { stdio: 'inherit' })"
```
*(Alternatively, run `pnpm db:migrate` from a transient migration container pinned to `prisma@6.19.3` on `staging_internal` using `MIGRATION_DATABASE_URL` so the runtime image remains free of migration CLI tooling.)*

### Step 5: One-Shot Idempotent Synthetic Staging Bootstrap
Run bootstrap explicitly with operator-supplied staging Admin credentials (never persisted as `STAGING_BOOTSTRAP_ENABLED=true`):
```bash
docker compose -f compose.staging.yml --env-file /etc/strength-studio-staging/staging.env \
  run --rm --no-deps \
  -e APP_ENV=staging \
  -e STAGING_BOOTSTRAP_ENABLED=true \
  -e STAGING_BOOTSTRAP_EXPECTED_DB=strength_studio_staging \
  -e MIGRATION_DATABASE_URL \
  -e STAGING_BOOTSTRAP_ADMIN_EMAIL \
  -e STAGING_BOOTSTRAP_ADMIN_PASSWORD \
  -e STAGING_BOOTSTRAP_SYNTHETIC_DOMAIN=staging.local \
  backend node apps/backend/dist/staging-bootstrap.js
```
Expected redacted output (zero passwords or tokens printed):
```json
{"event":"staging_bootstrap_complete","adminCreated":true,"syntheticAccountsCreated":3,"catalogCreated":true,"sessionCreated":true,"assignmentCreated":true,"idempotentReplay":false}
```
Re-running the command is idempotent (`"idempotentReplay":true`) and creates zero duplicates.

### Step 6: Start Staging Services (or Enable Systemd Unit)
```bash
docker compose -f compose.staging.yml --env-file /etc/strength-studio-staging/staging.env up -d
```
For systemd-managed staging hosts, install `infra/systemd/strength-studio-staging.service` to `/etc/systemd/system/`, run `systemctl daemon-reload`, and start `strength-studio-staging.service`.

---

## 3. Post-Startup Verification Checklist

Execute all checks before opening staging to QA:

1. **Health & Schema Readiness:**
   - `curl -fsS https://<STAGING_HOST>/api/v1/health` -> `{"status":"ok"}`
   - `curl -fsS https://<STAGING_HOST>/api/v1/health/ready` -> `{"status":"ready"}`
   - Authenticated Admin `GET /api/v1/operations/readiness` confirms:
     - `database: "READY"`
     - `migration.expectedApplied: true`, `unfinishedMigrations: "0"`
     - `attendanceCapture: "STAGING_ENABLED"`
     - `notificationDispatch: "STAGING_ENABLED"`
     - `externalEmail: "SANDBOX_ONLY"`
     - `deployment: "NOT_AUTHORIZED"`
2. **HTTP Redirect & Security Headers:**
   - `curl -sI http://<STAGING_HOST>/` -> `301` redirect to `https://<STAGING_HOST>/`
   - `curl -sI https://<STAGING_HOST>/` -> confirms `Strict-Transport-Security`, `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and no `X-Powered-By` / Nginx version token.
   - `curl -sI https://<STAGING_HOST>/.env` and `/sandbox-mail` -> `404` / denied.
3. **Proxy Trust & Header Spoofing Defense:**
   - Verify Backend is unreachable directly from outside `staging_internal`.
   - Verify requests with spoofed `X-Forwarded-For` from external clients are overwritten by Nginx `$remote_addr`.
4. **Dashboard Login & Multi-User Isolation:**
   - Sign in as the bootstrapped Staging Admin via `https://<STAGING_HOST>/`; verify `__Host-ss_access` and `__Host-ss_refresh` cookies carry `HttpOnly; Secure; SameSite=Lax; Path=/`.
   - Confirm concurrent Dashboard sessions operate under independent rate-limit buckets.
5. **Mobile API Connectivity:**
   - Point a staging Flutter build (`--dart-define=API_BASE_URL=https://<STAGING_HOST>/api/v1/`) to the staging host and verify login, `/me`, client session window queries, and clean logout.
6. **S17-C2 Workflows & Sandbox Email:**
   - Invite a synthetic client (`qa.client@staging.local`), accept setup link, confirm sandbox capture appears in `staging_sandbox_mail` (`/var/lib/strength-studio/sandbox-mail/sandbox-emails.jsonl`, `0600`) with zero raw tokens in container stdout logs.
   - Complete email verification, password setup, account recovery, Coach attendance submission -> Admin verification -> atomic entitlement debit, and inbox + sandbox email notification delivery.
