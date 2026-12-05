# KVM1 encrypted backup, off-host custody and restore

Date: 2026-12-05 (Africa/Cairo). Repository preparation only. No live VPS, DNS, firewall, TLS, production data, deployment or cutover has been accessed or changed. Commands are for a future separately authorized operator.

`infra/backup/studio_backup.py` performs PostgreSQL custom-format logical dumps, AES-256-GCM encryption, SHA-256 archive checks and authenticated manifest MACs. A single exported DB snapshot covers dump and verification metrics. Evidence bytes, ledgers, entitlement units, payment/refund aggregates, immutable manual commissions (assigned/net paid/counts) and deletion request/acknowledgement counts are verified. Restores check private evidence/commission/account ACLs, including denial to runtime/reporting/worker where applicable. Corrupt data/MAC/hash/ACL/totals fail closed and temporary targets are removed.

The independent 32-byte raw key file is private 0600, owned by the operator and stored outside Git/images. Owner must escrow a recoverable copy independently from VPS/off-host archives, restrict access and rehearse loss/rotation handling. Losing all keys loses recovery; storing the only key beside the only archive is not independent custody.

Production backup is triple-gated by `APP_ENV=production`, `STUDIO_BACKUP_SCOPE=production`, explicit `STUDIO_BACKUP_PRODUCTION_CONFIRMED=true` and exact expected database. `scripts/ops/production-backup.py` discovers the private Docker DB IP and supplies credentials in child environment, not command arguments/logs. The systemd service reads the protected EnvironmentFile and invokes this wrapper. After authorized commissioning, a manual `systemctl start strength-studio-backup.service` runs the same operation as the timer. Timer is daily 00:15 UTC plus <=5-minute jitter (02:15 Cairo on this task date); proposed cadence is not achieved RPO. Check exit status, authenticated manifest and actual restore, not just existence.

## Before first schema migration

Create the backup venv and install pinned requirements **before** the first rehearsal. Use the private operator environment (never shell-source an env file) and run the production backup wrapper once with `STUDIO_BACKUP_PRE_SCHEMA=true`. Supply the same flag when restoring that archive. The signed manifest binds this mode and the tool proves **zero non-system relations/functions/types** before dumping and after restoring. It refuses existing application objects. Result is `VERIFIED_PRE_SCHEMA_RESTORE`, never an application-health claim. Never persist this flag in the normal timer. A normal signed archive cannot use this mode to skip integrity/ACL verification.

## Safe rehearsal and recovery

A future authorized recovery operator provides the protected environment with `STUDIO_BACKUP_DATABASE_URL`, key path, exact scope/expected DB and actual archive. Do not put a credential URL on CLI. With the matching release's Python venv/tool:

```sh
python infra/backup/studio_backup.py restore --archive /private/selected.bak.gcm --post-restore-sanitize
```

For a concrete host invocation, put the required recovery variables from the environment reference in a root-owned 0600 `/etc/strength-studio/recovery.env` outside Git. This includes the exact private source DSN, scope/confirmations/key path, archive cap, and the explicit pre-schema flag only when applicable. Use an approved private editor; no URL/password in shell history. Load it through systemd rather than sourcing it:

```sh
systemd-run --wait --pipe --collect \
  --property=WorkingDirectory=/opt/strength-studio \
  --property=EnvironmentFile=/etc/strength-studio/recovery.env \
  /opt/strength-studio/.venv-backup/bin/python infra/backup/studio_backup.py \
  restore --archive /private/selected.bak.gcm --post-restore-sanitize
```

Ensure PostgreSQL17 clients are on that unit's PATH. Use the actual approved archive path; do not paste a credential URI into argv. For an authorized empty pre-migration backup, the same transient-unit pattern can load `production.env`, add `--setenv=STUDIO_BACKUP_PRE_SCHEMA=true`, and invoke `scripts/ops/production-backup.py`. This starts a real host operation only when separately authorized; it has not been executed here.

The default target is randomized and dropped after verification. To retain a **separate** sanitized staging recovery target, use `--target-db strength_studio_restore_staging_<unique>` plus `--keep-target --post-restore-sanitize`, in the explicitly scoped environment. Production-scoped tool targets must satisfy its own protected name checks; no source overwrite is permitted. Kept targets require sanitization. Sanitization revokes sessions/refresh credentials, consumes recovery/verification tokens and onboarding challenges, and pauses/fails pending outbound work. Never send real notifications from a rehearsal. Confirm current verifier accepts source schema; use original release verifier for historical archives, then upgrade the separate target to current code.

GCM authentication completes before any plaintext temporary file or target DB is created. Restore rejects archives larger than `STUDIO_RESTORE_MAX_BYTES` (default 1 GiB) before allocation. The authenticated plaintext still needs private temporary disk and target DB storage. Plan simultaneous RAM/disk using [resource assessment](KVM1-RESOURCE-ASSESSMENT.md); remove plaintext in finally paths and encrypted rehearsal output according to approved custody rules.

## Off-host transfer and retention

Owner must select destination/account/region/quota, secure transport, restricted identity, encryption key escrow and retention before live acceptance. No destination or paid account is created here. Configure the authorized backup directory and a separately reviewed off-host copy operation (for example an owner-managed restricted SSH/object-store transport); copy **both archive and authenticated JSON manifest**, never the key. Confirm remote sizes and hashes from an independently retrieved copy and restore using escrowed key in an isolated environment. A local backup service success does not verify off-host transfer. Keep transport credentials outside the repository and logs; never place remote credentials in argv. Off-host transfer acceptance remains **BLOCKED** pending selection/commissioning.

`retention --directory <private-directory>` is **DRY_RUN_ONLY** and never deletes files. Set all three `STUDIO_BACKUP_RETAIN_DAILY/WEEKLY/MONTHLY` budgets explicitly (nonnegative, at least one positive). If unset, the historical 30/12/12 preview is unapproved legacy behavior, not studio policy. Do not enable deletion from that preview. Evidence/account/business retention, backup retention and log retention require distinct owner decisions. No automatic evidence/account erasure is implemented.

Record backup completion age, last successful off-host copy, actual restore start/end, peak RAM/disk, corruption failure, role/evidence/commission reconciliation and alert ownership in a real authorized rehearsal. Only measured data establishes accepted RPO/RTO. Current isolated tests prove mechanics, not production recovery targets.
