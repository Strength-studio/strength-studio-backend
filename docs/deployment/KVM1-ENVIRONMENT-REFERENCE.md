# KVM1 environment reference

Date: 2026-12-05 (Africa/Cairo). All examples are placeholders or technical planning values. No populated production configuration is committed. Store the file at `/etc/strength-studio/production.env`, root-owned 0600, parent 0700. The strict preflight parser accepts unique KEY=value assignments, optional matched outer quotes and comments on separate lines; no shell expansion/evaluation. Literal dollar-containing values must be single-quoted. Never `source`/`eval` this file or print resolved Compose config to shared logs.

| Name | Purpose | Requirement | Example format | Consumer | Public exposure |
|---|---|---|---|---|---|
| `PROD_SERVER_NAME` | Exact final public hostname/certificate name | Required | `studio.example.com` | Nginx | Yes |
| `DASHBOARD_ORIGIN` | Exact HTTPS browser origin and CORS/CSRF audience | Required | `https://studio.example.com` | Backend/Dashboard | Yes |
| `PROD_BIND_IP` | Host listen address for 80/443 only | Optional | `0.0.0.0` | Compose edge | Yes |
| `PROD_LETSENCRYPT_DIR` | Whole certificate tree so symlink targets resolve | Required | `/etc/letsencrypt` | Nginx mount | Internal path |
| `PROD_TLS_CERT_DIR` | Certificate directory for host expiry diagnostic | Required | `/etc/letsencrypt/live/studio.example.com` | Health check | Internal path |
| `STUDIO_RELEASE_ID` | Reviewed clean 40-character source SHA matching all five image tags | Required | `launch-candidate` | Compose/preflight | Yes |
| `PROD_ACME_WEBROOT` | Owner provisioned renewal challenge directory | Required | `/var/www/certbot` | Nginx mount | Internal path |
| `PROD_NGINX_IP` | Static proxy address outside dynamic pool | Required | `172.29.0.10` | Compose | Internal topology |
| `PROD_DASHBOARD_IP` | Static BFF proxy address outside dynamic pool | Required | `172.29.0.20` | Compose | Internal topology |
| `TRUSTED_PROXIES` | Exactly the two matching proxy /32s; no wildcard/subnet trust | Required | `172.29.0.10/32,172.29.0.20/32` | Backend | Internal topology |
| `PROD_POSTGRES_DB` | Exact database name; must equal backup expected DB | Required | `strength_studio` | Compose/backup | Internal name |
| `POSTGRES_PASSWORD` | Distinct owner password, generated 48+ URL-safe hex characters | Required secret | `REPLACE_WITH_STRONG_POSTGRES_SUPERUSER_PASSWORD` | Postgres/migrator/host backup | No |
| `STUDIO_API_PASSWORD` | Separate least-privilege runtime role password, URL-safe hex | Required secret | `REPLACE_WITH_STRONG_STUDIO_API_PASSWORD` | Postgres/Backend/migrator | No |
| `AUTH_SIGNING_KEY` | Authentication HMAC key; 64 hex chars | Required secret | `REPLACE_WITH_64_HEX_CHAR_AUTH_SIGNING_KEY` | Backend | No |
| `ONBOARDING_DELIVERY_KEY` | Distinct delivery token encryption key; 64 hex chars | Required secret | `REPLACE_WITH_64_HEX_CHAR_DISTINCT_ONBOARDING_KEY` | Backend | No |
| `DASHBOARD_CSRF_KEY` | Distinct BFF CSRF HMAC key; 64 hex chars | Required secret | `REPLACE_WITH_64_HEX_CHAR_DISTINCT_CSRF_KEY` | Dashboard | No |
| `PRODUCTION_ATTENDANCE_ENABLED` | Explicit workflow switch; false until owner policy acceptance | Required | `false` | Backend | Internal flag |
| `PRODUCTION_NOTIFICATIONS_ENABLED` | Notification workflow switch; false initially | Required | `false` | Backend | Internal flag |
| `PRODUCTION_WORKERS_ENABLED` | Embedded worker switch; false initially | Required | `false` | Backend | Internal flag |
| `PRODUCTION_WORKER_INTERVAL_MS` | Polling interval milliseconds, bounded by app config | Optional | `5000` | Backend | Internal tuning |
| `PRODUCTION_WORKER_BATCH_SIZE` | Bounded per-tick claims | Optional | `25` | Backend | Internal tuning |
| `PRODUCTION_WORKER_CONCURRENCY` | Bounded parallel sends | Optional | `2` | Backend | Internal tuning |
| `PRODUCTION_DEPLOYMENT_AUTHORIZED` | Owner attestation only; never infer authorization | Required before live startup | `false` | Preflight/Backend | Internal attestation |
| `PRODUCTION_BACKUP_VERIFIED_AT` | Actual completed restore timestamp with timezone, never future | Required before live startup | `<pending owner value>` | Preflight/Backend | Internal recovery metadata |
| `EMAIL_TRANSPORT` | smtp only for commissioned production; no filesystem sandbox | Required | `smtp` | Backend | Internal provider setup |
| `SMTP_HOST` | Selected provider hostname | Required | `smtp.mailprovider.example` | Backend | Internal provider setup |
| `SMTP_PORT` | Provider port, usually 587 STARTTLS or 465 implicit TLS | Required | `587` | Backend | Internal provider setup |
| `SMTP_SECURE` | true implicit TLS; false mandatory STARTTLS; no plaintext fallback | Required | `false` | Backend | Internal provider setup |
| `SMTP_USER` | Provider-owned username | Required secret | `REPLACE_WITH_SMTP_USERNAME` | Backend | No |
| `SMTP_PASS` | Provider password; single-quote literal $ for Compose | Required secret | `REPLACE_WITH_SMTP_PASSWORD` | Backend | No |
| `EMAIL_FROM` | Verified sender mailbox and optional display name | Required | `Strength Studio <no-reply@studio.example.com>` | Backend | Public sender |
| `SMTP_HELO_DOMAIN` | Studio/provider-approved HELO identity | Optional | `studio.example.com` | Backend | Public domain |
| `SMTP_TIMEOUT_MS` | Bounded transport timeout milliseconds | Optional | `10000` | Backend | Internal tuning |
| `SMTP_LOG_EVENTS` | Sanitized transport metadata only, no provider payload/token/body | Optional | `true` | Backend | Internal tuning |
| `STUDIO_BACKUP_SCOPE` | Must be production for the root backup service | Required | `production` | Backup | Internal |
| `STUDIO_BACKUP_PRODUCTION_CONFIRMED` | Explicit commissioning gate; default false | Required before production backup | `false` | Backup/preflight | Internal attestation |
| `STUDIO_BACKUP_EXPECTED_DB` | Positive exact DB match, never inferred from URL | Required | `strength_studio` | Backup/preflight | Internal name |
| `STUDIO_BACKUP_KEY_FILE` | 0600 current-owner regular file containing 32 raw bytes | Required secret path | `/etc/strength-studio/backup.key` | Backup/preflight | No key contents; path internal |
| `STUDIO_BACKUP_DIR` | Private archive/manifest directory, not the independent key | Required | `/var/backups/strength-studio` | Backup/health | Internal path |
| `PUSH_TRANSPORT` | disabled only; provider intentionally unselected | Required | `disabled` | Backend | Yes |
| `STUDIO_RESTORE_MAX_BYTES` | Positive authenticated-restore archive cap after RAM review | Optional | `1073741824` | Restore | Internal tuning |
| `MAX_DISK_PCT` | Disk utilization diagnostic threshold | Optional | `80` | Health check | Internal tuning |
| `MAX_MEM_PCT` | RAM warning threshold | Optional | `85` | Health check | Internal tuning |
| `MIN_CERT_DAYS` | Minimum remaining certificate days diagnostic | Optional | `14` | Health check | Internal tuning |
| `MAX_BACKUP_AGE_MINUTES` | Local archive-recency diagnostic, not verified RPO | Optional | `2160` | Health check | Internal tuning |
| `STUDIO_BACKUP_RETAIN_DAILY` | Owner-selected daily groups; preview only | Owner input; all three or none | `<pending owner value>` | Retention | Internal policy |
| `STUDIO_BACKUP_RETAIN_WEEKLY` | Owner-selected weekly groups; preview only | Owner input; all three or none | `<pending owner value>` | Retention | Internal policy |
| `STUDIO_BACKUP_RETAIN_MONTHLY` | Owner-selected monthly groups; preview only | Owner input; all three or none | `<pending owner value>` | Retention | Internal policy |

## Fixed Compose and executable settings

These are intentionally code/config values, not missing owner secrets. Change through a reviewed commit and qualify again.

| Setting | Purpose/requirement | Value/format | Consumer | Public exposure |
|---|---|---|---|---|
| NODE_ENV / APP_ENV | Required production validation | production / production | Backend/Dashboard | Mode only |
| API_HOST / API_PORT | Required internal bind | 0.0.0.0 / 3000 | Backend | Internal |
| DATABASE_URL | Required least-privilege URI; derived from secret runtime password | postgresql://studio_api:<secret>@postgres:5432/<db>?schema=public&connection_limit=4 | Backend/migrator | Never |
| MIGRATION_DATABASE_URL | Required only for owner maintenance connection | postgresql://postgres:<secret>@postgres:5432/<db>?schema=public | Migrator | Never; absent from runtime |
| NODE_OPTIONS | Optional bounded JS old-space | --max-old-space-size=512 | Backend/Dashboard | Internal |
| API_BASE_URL / API_INTERNAL_HTTP_ALLOWLIST | Required private BFF origin/host restriction | http://backend:3000 / backend | Dashboard only | Never expose internal URL to mobile |
| NEXT_TELEMETRY_DISABLED | Disable build/runtime Next telemetry | 1 | Dashboard | Safe |
| NGINX_ENVSUBST_FILTER | Expand only reviewed server hostname | PROD_SERVER_NAME | Nginx | Internal |
| API_BASE_URL (Dart define) | Required baked public mobile API | https://<owner-host>/api/v1/ | Android/iOS release | Public, no credentials |
| STUDIO_SOURCE_SHA (build arg) | Required immutable OCI source label, not secret | 40 lowercase hex chars | Five image builds | Public |
| POSTGRES_USER / POSTGRES_DB | Init owner role / exact selected DB | postgres / derived PROD_POSTGRES_DB | Postgres entrypoint | Internal |

## One-operation host/recovery settings

| Name | Purpose/requirement | Example format | Consumer | Public exposure |
|---|---|---|---|---|
| STUDIO_BACKUP_DATABASE_URL | Required privately supplied source/recovery DSN; host wrapper derives it | postgresql://<owner>:<secret>@<private-IP>:5432/<exact-db> | Backup/restore | Never |
| STUDIO_BACKUP_PRE_SCHEMA | Optional **one-operation** explicit empty-database mode; must match signed manifest | true or false (default false) | Backup/restore | Internal; never persist true in timer |
| PRODUCTION_BOOTSTRAP_CONFIRMED | Required explicit first-Admin operation confirmation | true | Bootstrap only | Internal |
| PRODUCTION_BOOTSTRAP_EXPECTED_DB | Required exact selected DB | <exact-db> | Bootstrap only | Internal |
| PRODUCTION_BOOTSTRAP_ADMIN_EMAIL | Required owner mailbox | <owner mailbox> | Bootstrap only | Personal data; private handling |
| PRODUCTION_BOOTSTRAP_PASSWORD_FILE | Required private regular file mounted read-only; no password argv | /run/secrets/bootstrap-password | Bootstrap only | Never contents |
| ENV_FILE / COMPOSE_FILE | Optional health diagnostic overrides | /etc/strength-studio/production.env / compose.production.yml | Health check | Internal paths |

## Storage, security and health without environment overrides

Evidence is private PostgreSQL content; no evidence/public filesystem bucket setting exists. Commission storage is `commission_private`; account request data remains audited in PostgreSQL. Back up the entire DB. Retention/actual account erasure remain pending policy and implementation; no hidden deletion cron. SMTP sandbox/STAGING_* variables and SMTP_ALLOW_INSECURE_LOCAL must never be introduced into production.

CORS is exactly DASHBOARD_ORIGIN. Rate limiting is code-defined: global 120 requests/60 seconds and stricter endpoint rules (authentication/onboarding limits); the proxy is not a replacement for app throttling. JSON limit 16 KiB; attendance evidence raw limit 5 MiB with validated PNG/JPEG/PDF and audited access. No owner rate-limit environment knob is invented. PostgreSQL tuning and memory/log ceilings are in Compose; json-file logs 10m ×5/service. Nginx omits query strings/headers/bodies/referrers. PostgreSQL suppresses bind parameter/error details. No credentials or provider payloads in public diagnostics.

Public `/api/v1/health` and `/api/v1/health/ready` report sanitized liveness/readiness; they do not verify SMTP inbox, push, signing, physical devices, backup recoverability or business policy acceptance. TLS key/certificate paths are mounted read-only; there is no plaintext mobile exception. Off-host transport and account credentials remain owner-selected external integration inputs, not silently populated env settings.
