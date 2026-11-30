# S11 operational read/report/export and recovery contract

30 November 2026. Admin-only operational queues use persisted workflow state and
link to the existing domain decision screens. Reports aggregate canonical source
views, distinguish recorded/verified/authorized/settled/held/payout/credit/debt, and
never call receipts revenue. Exact SAR money remains strings. Unknown historical
purchase terms remain visibly excluded/requiring review. Entitlement totals are
ledger units across all lifecycle states, not a claim of currently usable units.

Read snapshots use one SQL statement per report/page. Queues are filtered by a finite
kind, bounded to 100 rows, and cursor-scoped to the current queue. Audit exposes only
an explicit operational action allowlist; no commission/auth/proof audit is included.
Distinct Admin export authority produces immutable, source-audited JSON snapshots of
one bounded page/report. Retry returns the original export, and downloads require the
current exporting Admin. No bulk raw database export or unbounded job is implied.

Readiness distinguishes live process/database, safe migration metadata, internal-test
notification dispatch vs paused external email/capture, and unattested production
backup. No healthy API flag attests backup/provider/deployment readiness.

Backup tooling is explicitly limited to disposable loopback `studio_*test_*` databases.
Use pg_dump custom-format snapshot, streaming authenticated AES-256-GCM encryption,
private external 32-byte key, a hash manifest, and authenticated decryption before
restore into a newly created isolated test database. Restore errors retain evidence;
cleanup drops only the exact test database created by the harness. Retention only
proposes a dry-run selection of 30 daily/12 weekly/12 monthly archives. It never
deletes archives. Off-VPS storage, production schedule, custody and alerts remain
owner setup/authorization gates; no production connection is permitted.

Checks: role/grant denials, persisted queues and money/lifecycle totals, cursor scope,
commission/proof redaction, export replay/current actor/immutable history, Dashboard
review/export, fresh/upgrade migration, tamper/wrong-key rejection and isolated
backup/restore evidence. No balancing repair, real payout, delivery or deployment.
