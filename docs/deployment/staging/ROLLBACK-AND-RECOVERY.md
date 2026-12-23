# Strength Studio — Staging Rollback, Recovery & Backup Boundaries

> **Scope Notice:** This runbook covers **isolated staging** application rollback, operational staging encrypted backup/restore (`infra/backup/studio_backup.py` in `STUDIO_BACKUP_SCOPE=staging` mode), and post-restore sanitization. Full production disaster recovery (`O-12`, off-VPS automated replication, alerting, and measured production RPO/RTO drills) remains bound to Owner Policy **O-12** and is **not** claimed complete here.

---

## 1. Clearly Distinguished Recovery Modes

| Mode | Scope | When to Use |
|---|---|---|
| **Application / Artifact Rollback** | Reverts `backend` and `dashboard` container images to the prior known-good tagged SHA | Code regression where the database schema has **no breaking forward-only changes** |
| **Database Restore (Point-in-Time / Pre-Release Snapshot)** | Restores PostgreSQL from an encrypted pre-change dump into a clean database | Failed or incompatible forward migration, or corrupted staging state |
| **Disposable Staging Reset** | Tears down `staging_postgres_data` + `staging_sandbox_mail` and re-runs migrations + synthetic bootstrap | Clean QA environment refresh (staging contains **synthetic data only**) |

---

## 2. Application & Artifact Rollback

1. **Tag every built staging image with its Git SHA before rollout:**
   ```bash
   docker tag strength-studio/backend:staging strength-studio/backend:<SHA>
   docker tag strength-studio/dashboard:staging strength-studio/dashboard:<SHA>
   ```
2. **Stop workers cleanly before swapping containers** (graceful `SIGTERM` drains in-flight `DeliveryWorkerService` ticks before `Database.beforeApplicationShutdown()` disconnects):
   ```bash
   docker compose -f compose.staging.yml --env-file /etc/strength-studio-staging/staging.env stop backend dashboard
   ```
3. **Revert repository checkout & image tags to `<PREVIOUS_GOOD_SHA>`** (only if the schema is backward-compatible with `<PREVIOUS_GOOD_SHA>`):
   ```bash
   git checkout <PREVIOUS_GOOD_SHA>
   docker tag strength-studio/backend:<PREVIOUS_GOOD_SHA> strength-studio/backend:staging
   docker tag strength-studio/dashboard:<PREVIOUS_GOOD_SHA> strength-studio/dashboard:staging
   docker compose -f compose.staging.yml --env-file /etc/strength-studio-staging/staging.env up -d --no-build backend dashboard nginx
   ```
4. **Verify health & readiness** (`/api/v1/health`, `/api/v1/health/ready`, `/api/v1/operations/readiness`).

---

## 3. Database Migration Rollback Limitations

- **Prisma SQL migrations in `apps/backend/prisma/migrations/` are FORWARD-ONLY.**
- They contain PostgreSQL triggers, append-only ledger guards (`audit_log`, `finance_entry`, `entitlement_entry`), enum additions, and exclusion constraints that are **not automatically reversible**.
- **Never** run ad-hoc `DROP`/`ALTER` statements against a live database to "undo" a migration.
- Always take a verified pre-migration encrypted dump **before** running `prisma migrate deploy`. If a migration fails or must be reverted, restore the pre-migration snapshot into a fresh database (Section 4) rather than attempting in-place schema downgrade.

---

## 4. Database Restore & Post-Restore Safety Controls

Before restoring any staging snapshot:

1. **Quiesce application writers and workers:**
   ```bash
   docker compose -f compose.staging.yml --env-file /etc/strength-studio-staging/staging.env stop backend dashboard
   ```
2. **Restore into a clean target database using operational staging mode:**
   ```bash
   STUDIO_BACKUP_SCOPE=staging APP_ENV=staging STUDIO_BACKUP_EXPECTED_DB=strength_studio_staging \
     python3 infra/backup/studio_backup.py restore \
       --archive /private/staging-archives/studio-TIMESTAMP-ID.bak.gcm \
       --target-db strength_studio_restore_staging \
       --keep-target \
       --post-restore-sanitize
   ```
   `studio_backup.py` verifies `manifestMac`, archive SHA-256, and AES-256-GCM tag in memory before creating the target DB or writing plaintext, verifies row counts, financial/entitlement totals, and `studio_api` append-only ACLs, and executes automated post-restore sanitization (Step 3).
3. **Mandatory Post-Restore Safety Actions (automated by `--post-restore-sanitize` BEFORE restarting `backend`):**
   - **Revoke resurrected sessions:** Expires all restored active rows in `auth_session` (`UPDATE auth_session SET revoked_at = clock_timestamp() WHERE revoked_at IS NULL;`) so tokens revoked after the backup timestamp cannot be replayed.
   - **Prevent duplicate deliveries from restored outboxes:** Pauses `PENDING`/`LEASED` rows in `notification_outbox` and fails unaccepted `onboarding_delivery`/`recovery_delivery` rows (clearing `ciphertext`) before re-enabling `STAGING_WORKERS_ENABLED=true`.
   - **Rotate keys if compromise triggered the restore:** Rotate `AUTH_SIGNING_KEY`, `ONBOARDING_DELIVERY_KEY`, and `DASHBOARD_CSRF_KEY` in `/etc/strength-studio-staging/staging.env` (`0600`). Note that rotating `ONBOARDING_DELIVERY_KEY` invalidates in-flight encrypted `onboarding_delivery`/`recovery_delivery` rows (fail them safely before restart).
4. **Restart `backend` and `dashboard`**, then run the post-startup verification checklist in `DEPLOYMENT-RUNBOOK.md`.

---

## 5. Disposable Staging Reset Procedure (Synthetic Data Only)

Because staging holds strictly synthetic data:
```bash
docker compose -f compose.staging.yml --env-file /etc/strength-studio-staging/staging.env down -v
# Then repeat Deployment Runbook Steps 4–6 (start postgres -> migrate -> bootstrap:staging -> up -d).
```

---

## 6. Backup Scope, Retention & Key Custody Boundaries (Partial `F-15`)

### What MUST Be Backed Up (When Staging/Prod Backups Are Commissioned in `S17-D5`)
- PostgreSQL logical dump (`pg_dump --format=custom --no-owner`, encrypted with AES-256-GCM + authenticated manifest per `infra/backup/studio_backup.py`).
- Reproducible infrastructure config tracked in Git (`compose.staging.yml`, `infra/nginx/staging.conf`, `infra/docker/*`, migrations).

### What MUST NOT Be Backed Up Into Shared/Unencrypted Storage
- **Never** back up `/var/lib/strength-studio/sandbox-mail` (`staging_sandbox_mail`) — it contains single-use staging verification and recovery links and must be treated as ephemeral local QA state (rotate/purge on every staging reset).
- **Never** commit or co-locate `/etc/strength-studio-staging/staging.env`, `AUTH_SIGNING_KEY`, `ONBOARDING_DELIVERY_KEY`, `DASHBOARD_CSRF_KEY`, TLS private keys, or backup encryption keys alongside database backup archives.
- **Never** store sandbox verification/recovery links in container stdout logs, CI logs, or public artifacts.

### Key Custody Requirements
- Backup encryption keys (`0600`, 32 random bytes) must be stored separately from backup archives and separately from the database host.
- Environment secret files (`/etc/strength-studio-staging/staging.env`) must be root/service-owner readable only (`0600`) inside a `0700` directory and rotated whenever operator access changes.
- Full off-VPS storage selection, alerting, and scheduled restore-drill cadence remain blocked on Owner Policy **O-12** and assigned to **S17-D5**.
