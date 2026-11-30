# Disposable backup and recovery rehearsal

This tooling refuses production and shared development database names. It accepts
only an explicit loopback `studio_*test_*` source and creates/drops its own unique
`studio_restore_test_*` target. Never point it at production. Production O-12 setup
(storage, off-VPS copy, key custody, monitoring and schedules) remains unattested.

Prerequisites: PostgreSQL 17 client tools on PATH, Python 3 and `cryptography`
(pinned rehearsal dependency: 50.0.2; install `-r infra/backup/requirements.txt`). Keep the source connection and 32-byte encryption key
outside the repository. Set `STUDIO_BACKUP_DATABASE_URL` in the process environment
from a private test configuration; do not put a URL/password in CLI arguments or logs.
Set `STUDIO_BACKUP_KEY_FILE` to a private 0600 binary key file, then:

```sh
python3 infra/backup/studio_backup.py backup --directory /private/rehearsal-archives
python3 infra/backup/studio_backup.py restore --archive /private/rehearsal-archives/studio-TIMESTAMP-ID.bak.gcm
python3 infra/backup/studio_backup.py retention --directory /private/rehearsal-archives
```

The backup uses pg_dump's custom-format snapshot and AES-256-GCM authenticated
encryption. Only ciphertext is streamed to the archive. The authenticated manifest records its
SHA-256, scope, post-dump source counts and ledger/financial totals. Use an idle disposable fixture for the
count-comparison rehearsal; post-dump counts are not a claim of snapshot consistency
under concurrent writes. Authenticated decryption completes before restore or target
database creation. Temporary verified plaintext exists only inside a private temporary
directory and is removed on exit. A restore restores schema/data/privileges, compares
source counts/totals and runtime append-only privileges, then drops only the exact generated target database. Wrong keys and
modified archives fail before any database creation. Preserve original archives/keys.

Retention is **dry-run only**: latest per 30 distinct days, 12 ISO weeks and 12 months;
union the selections. No archives are deleted. Production jobs must be reviewed and
configured separately. Daily encrypted off-VPS backup and 24-hour RPO/8-hour target RTO
are owner requirements, not achieved claims from a local rehearsal. Rehearsal duration
and counts are in the implementation report; no production recovery time is inferred.

The source fixture must have all current M3 migrations. Counts cover service, ledger,
financial, notification, export/audit and migration sources. Source ACLs/schema are
restored, not just row counts. Consult the [authenticated-encryption API](https://cryptography.io/en/latest/hazmat/primitives/symmetric-encryption/)
before changing the streaming format or authenticated-decryption order.
