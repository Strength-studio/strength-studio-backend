# KVM1 deployment and operations runbook

Date: 2026-12-05 (Africa/Cairo). Repository preparation only. No live VPS, DNS, firewall, TLS, production data, deployment or cutover has been accessed or changed. Commands are for a future separately authorized operator.

## Prerequisites and release package

Separate owner authorization is required before every live step below. Resolve [owner inputs](KVM1-OWNER-INPUTS.md), launch blockers and security findings first. Use a dedicated patched Linux/systemd host, Docker Engine/Compose >=2.24.4, PostgreSQL 17 clients, Python/venv, curl, OpenSSL and an owner-approved certificate renewal mechanism. Membership in the Docker group is root-equivalent. Do not copy CI credentials or synthetic fixtures to production.

On an isolated build machine at the reviewed clean 40-character release SHA, build five images. Set `STUDIO_SOURCE_SHA` to that SHA for each; Backend/Dashboard use default runtime targets, migrator uses `--target migrator`, Postgres/Nginx use their dedicated Dockerfiles. Tags are `strength-studio/{backend,dashboard,migrator,postgres,nginx}:<SHA>`. Run full Foundation CI and `python3 scripts/ci/scan_images.py` in its documented CI environment. Preserve fixed/unfixed reports and provenance. Then:

```sh
python3 scripts/release/package_server_images.py --output /private/new-release-directory
python3 scripts/release/package_server_images.py --verify /private/new-release-directory/server-images.manifest.json
```

The package streams all five Docker images into a compressed archive and records SHA-256, source, image IDs, architecture, schema and users. It does not sign, push or deploy. Transfer archive + manifest through the approved secure channel; verify hash against independently obtained trusted CI/operator evidence before `docker image load --input <archive>`. The adjacent manifest alone is not a digital signature. Record target architecture compatibility; do not rebuild on KVM1. Preserve previous release images and configuration.

## Authorized first installation

1. Prepare `/opt/strength-studio` as a clean checkout of the approved SHA; keep production secrets and generated output outside the checkout. Root-owned `/etc/strength-studio` and backup directory must be 0700. Populate the private 0600 `production.env` from the example; do not source/eval it or print `docker compose config` to shared output. Generate distinct keys locally with private output handling. Backup key is 32 raw random bytes, application keys three distinct 64-character hex strings, database passwords separate URL-safe hex. Never send secrets in chat/PRs.
2. Run read-only configuration validation: `python3 scripts/ops/kvm1-preflight.py --env-file /etc/strength-studio/production.env`. It deliberately blocks the example's placeholders. A successful format check does not authorize deployment or verify providers/host/business configuration.
3. After explicit domain/DNS/TLS authorization, provision the certificate for exactly `PROD_SERVER_NAME`. Initial standalone issuance requires free port 80. Mount the whole `/etc/letsencrypt` tree read-only so `live/` symlinks resolve into `archive/`; create the ACME webroot. Owner must configure renewal with an appropriate webroot challenge and a successful Nginx syntax-check/reload hook, test renewal, and record expiry monitoring. None has been run here. Unknown hosts are rejected; HTTP redirects to HTTPS except ACME; TLS 1.2/1.3 and HSTS includeSubDomains require owner review of subdomains.
4. Define a local shell function containing no credentials:

```sh
dc() { docker compose -f compose.production.yml --env-file /etc/strength-studio/production.env "$@"; }
dc up -d --no-build --wait postgres
```

5. Prepare `.venv-backup` with pinned backup requirements and PostgreSQL17 client PATH now (before using the backup wrapper). **Before first migration**, create and rehearse an encrypted pre-schema backup of the proven-empty database using [backup instructions](KVM1-BACKUP-RESTORE.md). Existing data must use its matching original release backup tool and a populated rehearsal. Record actual successful restore time; set backup commissioning confirmation and owner deployment attestation only after the corresponding actions/approval occurred.
6. `dc --profile maintenance run --rm --no-deps migrate` explicitly applies migrations. Abort on any nonzero status; never resolve/retry blindly. See [migration runbook](KVM1-DATABASE-MIGRATION.md). Startup/restart does not migrate.
7. Bootstrap the first Admin once with `apps/backend/dist/production-bootstrap.js` in the migrator container, production confirmation/expected DB/email and a read-only private password-file mount. Use the exact environment names listed in the environment reference and validated by `apps/backend/src/production-bootstrap.ts`. Run the bootstrap as UID 0 only to read the root-owned mounted file; it is not the steady runtime user. Never put the password in argv; remove the one-use file after secure handover. A repeat must fail without resetting an Admin.
   Future authorized bootstrap command (replace only the non-secret DB/email placeholders; password stays in its root-owned0600 file):

```sh
dc --profile maintenance run --rm --no-deps --user 0:0 \
  -v /etc/strength-studio/first-admin-password:/run/secrets/bootstrap-password:ro \
  -e APP_ENV=production -e PRODUCTION_BOOTSTRAP_CONFIRMED=true \
  -e PRODUCTION_BOOTSTRAP_EXPECTED_DB='<approved-db>' \
  -e PRODUCTION_BOOTSTRAP_ADMIN_EMAIL='<owner-mailbox>' \
  -e PRODUCTION_BOOTSTRAP_PASSWORD_FILE=/run/secrets/bootstrap-password \
  migrate node apps/backend/dist/production-bootstrap.js
```

   The example uses angle-bracket placeholders and must be edited before shell execution. With capabilities dropped, the container user must match the private mounted file's owner; the real host procedure uses root/root. The CI fixture instead explicitly uses its host owner's UID/GID and passed without restoring capability bypass.

8. Create `.venv-backup`, install pinned `infra/backup/requirements.txt`, ensure PostgreSQL 17 client PATH in systemd, and install reviewed production/backup unit and timer files. Do not enable/start the production unit until its read-only `--require-authorized` preflight succeeds. Start with workflow flags false. Production unit uses `--no-build`; no surprise compile or automatic migration is permitted.
9. Verify internal readiness, HTTPS edge, secure BFF cookies, authorized sign-in, unknown-host rejection, cert renewal, backup restore, SMTP delivery/bounce/retry and owner business values. Confirm scope before independently enabling attendance/notifications/workers; push remains disabled. Public/store release stays blocked by the acceptance register.

## Routine operations and incidents

Run `scripts/ops/kvm1-healthcheck.sh` from the release directory with `ENV_FILE` set. `/api/v1/health` is liveness; `/api/v1/health/ready` checks exact schema/database, not provider/device/owner acceptance. Inspect bounded logs with `dc logs --tail 100 backend dashboard nginx` in a private operator session; redact identifiers before sharing. No raw config dump, database URL, provider payload, cookie, authorization header or evidence body belongs in logs.

Restart `dc restart backend dashboard nginx` only after a compatible schema/configuration check. For controlled shutdown use `dc stop nginx dashboard backend`; Backend has 120-second grace for worker drain. `dc stop postgres` only after app/backup work is stopped. `systemctl stop strength-studio-production` performs Compose down without deleting volumes. Never add `-v` on a real host.

On incident: restrict exposure using an explicitly authorized operator action, preserve immutable audit/log/backup evidence, stop affected workers, record timeline and image/source IDs, rotate compromised credentials via the approved secret process, assess reconciliation and retention obligations, then follow [rollback](KVM1-ROLLBACK.md). No destructive cleanup or account/ledger edits as incident shortcuts. Recovery success requires explicit business reconciliation and renewed owner approval.
