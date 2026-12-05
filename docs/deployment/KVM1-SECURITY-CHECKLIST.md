# KVM1 security and operations review

Date: 2026-12-05 (Africa/Cairo). Repository preparation only. No live VPS, DNS, firewall, TLS, production data, deployment or cutover has been accessed or changed. Commands are for a future separately authorized operator.

| Area | Repository control | Remaining acceptance |
|---|---|---|
| Authentication/session | verified active identities, refresh rotation/revocation, secure native storage; BFF HttpOnly Secure __Host cookies and CSRF | real HTTPS/device upgrade/session acceptance |
| Authorization | object scope + RBAC + explicitly approved audited Staff grants; reasoned Admin overrides | owner Staff assignments; no legacy dormant auto-grants |
| Commissions | Admin-only writes; own-Coach bounded read; private schema, fixed SECURITY DEFINER search_path, no runtime table access | real distributions/authorized Admin identities |
| Entitlements/ledger | immutable integer units; no pre-verification debit; locked/idempotent commands; no automatic commission formulas | per-type/charging/cancellation configuration |
| Abuse/rate limiting | application throttler + exact trusted proxy /32s; endpoint-specific auth limits; bounded body/file validation | load/abuse measurement; do not widen trust to whole private subnets |
| Origin/transport | exact HTTPS Dashboard CORS; BFF internal host allowlist; TLS/headers/unknown-host rejection at Nginx | real domain/cert renewal/provider TLS; HSTS subdomain review |
| Database | private network; runtime separate from owner; reporting/worker ACL checks; bounded connections | host firewall/SSH/patching explicitly authorized |
| Containers | nonroot Backend/Dashboard/migrator, dropped capabilities; no-new-privileges; bounded memory/logs; patched pinned base derivatives | preserve artifact IDs; review scanner findings; no host builds |
| Upload/evidence | authorized private DB evidence, validation/digest/access audit; backup covers content | retention/legal handling approval; device picker/share acceptance |
| Secrets | private external env/key files; PostgreSQL17 psql reads the role password via getenv instead of argv; no committed production config; rejected baked secret ENV; no raw provider errors | secure handover, escrow, rotation owner; no credentials in chat |
| Logs/errors | structured redaction; Nginx omits query/headers/referrer/body; PG parameters/errors restricted; public health sanitized | host/journal retention and private incident access |
| Notifications | durable in-app/SMTP boundary; TLS required; worker retry/drain controls; push disabled | verified SMTP delivery/bounce; mandatory push provider/device acceptance |
| Recovery | encrypted/authenticated snapshot backups, bounded restore, ACL/financial/evidence checks and sanitization | independent off-host copy/key restore; measured RPO/RTO |
| Account privacy | audited request + acknowledgement only | actual erasure/retention policy and implementation; store compliance BLOCKED |

Production npm audit initially found three high advisories in engine.io/ws. Overrides now select engine.io 6.6.13 and ws 8.23.0; fixed production audit returned zero findings. Every final candidate must rerun `pnpm audit --prod --audit-level high`. This does not scan OS, Flutter native or SDK vulnerabilities.

Trivy 0.77.0 is publisher-checksum pinned; CI scans each built image sequentially, preserves full JSON and gates **fix-available HIGH/CRITICAL**, including migrator. Unfixed HIGH/CRITICAL are reported separately and require explicit release risk review; scanner gate PASS never means zero total vulnerabilities. Public base scans found OS/global package-manager/gosu vulnerabilities, motivating OS refresh, removal of unused global tools and current-Go gosu rebuild. Database contents/indexes are a separate concern. Final built-image counts and unresolved findings must be recorded in final evidence. Scanning needs network vulnerability DB availability and fails closed on errors.

Operational checklist before authorized use: exact clean SHA/provenance; fixed/unfixed vulnerability review; source-matched migration rehearsal; actual backups/off-host restore/key custody; no unexpected host ports; final domain/CORS/proxy allowlist; TLS renewal test; no test fixtures/credentials; bootstrap/recovery verified; real SMTP acceptance; policy configuration/grants; least-privilege operator access; disk/RAM/cert/backup alerts; incident owner and maintenance window. These are pending live acceptance items, not evidence that the host has been hardened.

Primary references: [Docker installation](https://docs.docker.com/engine/install/), [Node release support](https://nodejs.org/en/about/previous-releases), [PostgreSQL 17.12](https://www.postgresql.org/docs/17/release-17-12.html), [Trivy](https://github.com/aquasecurity/trivy/releases/tag/v0.77.0), [ws advisory](https://github.com/websockets/ws/security/advisories/GHSA-37g9-w4hg-h9qr).
