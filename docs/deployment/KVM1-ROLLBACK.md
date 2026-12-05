# KVM1 rollback and recovery

Date: 2026-12-05 (Africa/Cairo). Repository preparation only. No live VPS, DNS, firewall, TLS, production data, deployment or cutover has been accessed or changed. Commands are for a future separately authorized operator.

Rollback is a separately authorized incident/maintenance action. Never run `down -v`, prune volumes, overwrite an active database, reset migrations, revert append-only records, restore over customer writes or silently downgrade schema.

1. Stop ingress and embedded workers with controlled app shutdown; record incident time, latest committed business state, release SHA, image IDs, schema marker, private config version and original backup manifests. Preserve failed cluster and audit evidence.
2. If no schema/data change occurred, compare old code's exact expected migration marker with the current DB. This app refuses schema mismatch. Reuse previous immutable images/config only when compatible, after the security/secret review and owner approval. Restart/readiness/role smoke checks must pass before reopening.
3. If schema advanced, **do not simply retag the old Backend**. Restore a fresh pre-change authenticated archive using its original verifier into a separate sanitized recovery DB. Reconcile writes since snapshot explicitly; define acceptable loss with owner, never infer from a daily schedule. If there is no valid recoverable snapshot or no disk/RAM, remain stopped and use an authorized independent recovery environment.
4. Verify source-era schema, all financial/entitlement totals, evidence bytes/digests, commission history, ACLs and audit; review required PostgreSQL btree_gist index remediation for reused physical data. Record all target checks and independent archive/key retrieval.
5. The protected restore tool intentionally prevents source overwrite/cutover. A reviewed operator plan must handle database connection/volume change and SMTP/outbox/session sanitization, keep the failed copy, and start the compatible previous release with workflow flags off. Rotate affected keys if compromised. Re-enable workflows only after reconciliation/owner acceptance.
6. Test final HTTPS/BFF/schema health and synthetic Client/Coach/Admin isolation, inspect worker queue and SMTP behavior, capture measured recovery duration and gaps, and obtain explicit approval to reopen.

Synthetic qualification exercises clean/populated upgrade, encrypted pre-change restore and post-restore boot. It does not claim a live cutover, achieved RPO/RTO or physical-server rollback. See [final release report](../release/FINAL-READINESS-REPORT.md) for the exact tested source and results.
