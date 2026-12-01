# Encrypted Backup and Restore Tooling (Disposable Test & Operational Staging)

This tooling supports two explicit, mutually isolated scopes and **strictly refuses production**:

1. **`DISPOSABLE_TEST_ONLY` (default):** Accepts only loopback `studio_*test_*` sources and creates/drops its own unique `studio_restore_test_*` target.
2. **`STAGING_OPERATIONAL` (explicit opt-in):** Requires `STUDIO_BACKUP_SCOPE=staging`, `APP_ENV=staging`, and `STUDIO_BACKUP_EXPECTED_DB` containing a `staging` segment (refusing any `prod`/`production`/`live` token in DB name or host). Verifies both URL DB match and live server-side `SELECT current_database()` before dump/restore. Supports `--target-db <staging_target> --keep-target --post-restore-sanitize` for verified staging restore and application startup qualification (refusing in-place overwrite of the active source DB and refusing `--keep-target` without `--post-restore-sanitize`).

Never point this tooling at production. Production **O-12** setup (off-VPS storage provider, key custody, monitoring, alerting, and scheduled restore drills) remains separate and unattested.

Prerequisites: PostgreSQL 17 client tools on PATH, Python 3 and `cryptography`
(pinned dependency: 50.0.2; install `-r infra/backup/requirements.txt`). Keep the source connection and 32-byte encryption key
outside the repository. Set `STUDIO_BACKUP_DATABASE_URL` in the process environment
from a private configuration; do not put a URL/password in CLI arguments or logs.
Set `STUDIO_BACKUP_KEY_FILE` to a private `0600` binary key file, then:

```sh
# Disposable rehearsal (default):
python3 infra/backup/studio_backup.py backup --directory /private/rehearsal-archives
python3 infra/backup/studio_backup.py restore --archive /private/rehearsal-archives/studio-TIMESTAMP-ID.bak.gcm
python3 infra/backup/studio_backup.py retention --directory /private/rehearsal-archives

# Operational staging backup & sanitized restore:
STUDIO_BACKUP_SCOPE=staging APP_ENV=staging STUDIO_BACKUP_EXPECTED_DB=strength_studio_staging \
  python3 infra/backup/studio_backup.py backup --directory /private/staging-archives

STUDIO_BACKUP_SCOPE=staging APP_ENV=staging STUDIO_BACKUP_EXPECTED_DB=strength_studio_staging \
  python3 infra/backup/studio_backup.py restore \
    --archive /private/staging-archives/studio-TIMESTAMP-ID.bak.gcm \
    --target-db strength_studio_restore_staging --keep-target --post-restore-sanitize
```

The backup uses `pg_dump --format=custom --no-owner` with AES-256-GCM authenticated encryption. Only ciphertext is streamed to the archive, and SHA-256 is computed in a streaming pass during encryption (O(64 KiB) RAM). The HMAC-authenticated manifest records its SHA-256, scope, post-dump source counts, and ledger/financial totals. On restore, AES-256-GCM tag verification (`decrypt.finalize()`) completes **entirely in memory** before any plaintext touches disk or any target database is created (memory envelope during restore is ~2× compressed custom-dump size; suitable for studio-scale databases up to ~250 MiB compressed on 1–2 GiB hosts — larger databases should migrate to a chunked AEAD v2 format). `--post-restore-sanitize` revokes all active `auth_session` rows, consumes all unconsumed `auth_token` rows (including sessionless `PASSWORD_RESET` tokens), pauses pending/leased `notification_outbox` rows, and safely fails in-flight `onboarding_delivery`/`recovery_delivery` rows (clearing ciphertext) after verifying exact pre-sanitization row-count, ledger/financial-total, and `studio_api` append-only ACL parity. If any stage of `restore` (including `pg_restore`, count/ledger parity, ACL verification, or sanitization) fails, the newly created target database is **always dropped** — even when `--keep-target` is specified — so an unverified or unsanitized database is never retained. Retention evaluation verifies `manifestMac` whenever `STUDIO_BACKUP_KEY_FILE` is set or `STUDIO_BACKUP_SCOPE=staging`.

Retention is **dry-run only**: latest per 30 distinct days, 12 ISO weeks and 12 months;
union the selections. No archives are deleted. Production jobs must be reviewed and
configured separately. Daily encrypted off-VPS backup and 24-hour RPO/8-hour target RTO
are owner requirements, not achieved claims from a local rehearsal. Rehearsal duration
and counts are in the implementation report; no production recovery time is inferred.

The source fixture must have all current M3 migrations. Counts cover service, ledger,
financial, notification, export/audit and migration sources. Source ACLs/schema are
restored, not just row counts. Consult the [authenticated-encryption API](https://cryptography.io/en/latest/hazmat/primitives/symmetric-encryption/)
before changing the streaming format or authenticated-decryption order.
