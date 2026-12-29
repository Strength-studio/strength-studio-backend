# Encrypted Backup and Restore Tooling (Disposable Test, Staging & Production)

This tooling supports three explicit, mutually isolated scopes:

1. **`DISPOSABLE_TEST_ONLY` (default):** Accepts only loopback `studio_*test_*` sources and creates/drops its own unique `studio_restore_test_*` target.
2. **`STAGING_OPERATIONAL` (explicit opt-in):** Requires `STUDIO_BACKUP_SCOPE=staging`, `APP_ENV=staging`, and `STUDIO_BACKUP_EXPECTED_DB` containing a `staging` segment (refusing any `prod`/`production`/`live` token in DB name or host). Verifies the URL DB match and live server-side `SELECT current_database()` before backup. Restore authenticates the archive and creates a separate validated target; it does not connect to the source database. Supports `--target-db <staging_target> --keep-target --post-restore-sanitize` for verified staging restore and application startup qualification (refusing in-place overwrite of the active source DB and refusing `--keep-target` without `--post-restore-sanitize`).
3. **`PRODUCTION_OPERATIONAL` (triple-gated opt-in):** Requires `STUDIO_BACKUP_SCOPE=production`, `APP_ENV=production`, `STUDIO_BACKUP_PRODUCTION_CONFIRMED=true`, and exact `STUDIO_BACKUP_EXPECTED_DB` match. See `docs/deployment/KVM1-BACKUP-RESTORE.md` for Hostinger KVM1 production backup, off-VPS custody, and restore drills.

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

The backup holds a read-only repeatable-read transaction and exports its PostgreSQL snapshot to `pg_dump --snapshot`; row counts and financial/ledger totals import the same snapshot. Concurrent source commits therefore cannot make the signed metrics disagree with the dump. The snapshot holder uses one additional read-only database connection for the duration of the dump and metric queries; the snapshot transaction closes on success or failure. The backup uses `pg_dump --format=custom --no-owner` with AES-256-GCM authenticated encryption. Only ciphertext is streamed to the archive, and SHA-256 is computed in a streaming pass during encryption (O(64 KiB) RAM). The HMAC-authenticated manifest records its SHA-256, scope, snapshot-consistent counts and ledger/financial totals (the existing manifest field names remain unchanged). On restore, ciphertext is streamed from disk in 64 KiB chunks and decrypted in-place via `CipherContext.update_into()` into a single pre-allocated `bytearray` so both SHA-256 and AES-256-GCM tag verification (`decrypt.finalize()`) complete **entirely in memory** before any plaintext touches disk or any target database is created, and the buffer is explicitly freed (`del out_mv, plaintext_buf`) before `CREATE DATABASE`/`pg_restore`. Empirically measured Python heap peak via `tracemalloc` on a 10 MiB synthetic archive is **~1.01×** compressed custom-dump size (`~0.06 MiB` retained once written to `verified.dump`), leaving comfortable headroom on 1–2 GiB hosts for studio-scale dumps up to ~250 MiB compressed (actual target Hostinger VPS runtime memory remains unverified until live staging deployment; larger databases should migrate to a chunked AEAD v2 format). `--post-restore-sanitize` revokes all active `auth_session` rows, consumes all unconsumed `auth_token` rows (including sessionless `PASSWORD_RESET` tokens), revokes all unconsumed `onboarding_challenge` rows (`SETUP`, `EMAIL`, `PASSWORD`), pauses pending/leased `notification_outbox` rows, and safely fails in-flight `onboarding_delivery`/`recovery_delivery` rows (clearing ciphertext) after verifying exact pre-sanitization row-count, ledger/financial-total, and `studio_api` append-only ACL parity. The parent defers SIGINT only while recording successful `CREATE DATABASE` ownership, and the CREATE client runs in its own session so terminal Ctrl-C cannot interrupt its acknowledgement. The pending interrupt is then replayed through fail-closed cleanup; an existing target is preserved when CREATE fails. If any stage of `restore` (including `pg_restore`, count/ledger parity, ACL verification, or sanitization) fails, the newly created target database is **always dropped** — even when `--keep-target` is specified — so an unverified or unsanitized database is never retained. Retention evaluation verifies `manifestMac` whenever `STUDIO_BACKUP_KEY_FILE` is set or `STUDIO_BACKUP_SCOPE=staging`.

Retention is **dry-run only**: latest per 30 distinct days, 12 ISO weeks and 12 months;
union the selections. No archives are deleted. Production jobs must be reviewed and
configured separately. Daily encrypted off-VPS backup and 24-hour RPO/8-hour target RTO
are owner requirements, not achieved claims from a local rehearsal. Rehearsal duration
and counts are in the implementation report; no production recovery time is inferred.

The source fixture must have all current M3 migrations. Counts cover service, ledger,
financial, notification, export/audit and migration sources. Source ACLs/schema are
restored, not just row counts. Consult the [authenticated-encryption API](https://cryptography.io/en/latest/hazmat/primitives/symmetric-encryption/)
before changing the streaming format or authenticated-decryption order.
