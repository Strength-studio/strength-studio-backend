# KVM1 owner inputs and acceptance

Date: 2026-12-05 (Africa/Cairo). Repository preparation only. No live VPS, DNS, firewall, TLS, production data, deployment or cutover has been accessed or changed. Commands are for a future separately authorized operator.

The authoritative cross-platform input register is [ACCEPTANCE-REGISTER.md](../release/ACCEPTANCE-REGISTER.md). These are configuration/commissioning inputs; they do not block independent repository implementation. Keep all secrets out of this document, chat and GitHub.

| Required decision/action | Owner | Current status |
|---|---|---|
| Confirm purchased host resources/OS/architecture and private secure access process | Studio/infrastructure owner | BLOCKED; no VPS accessed |
| Explicit install/maintenance/cutover authorization and reviewed immutable SHA | Studio owner | BLOCKED; preparing a runbook is not authorization |
| Final domain, DNS authority, HTTPS/API mapping, certificate issuance/renewal owner | Studio owner/operator | BLOCKED |
| Private generated DB/application secrets, first Admin mailbox/password-file handover | Authorized operator | BLOCKED; never submit values in chat |
| SMTP provider/sender/SPF/DKIM/DMARC/credentials and delivery/retry/bounce acceptance | Studio/provider operator | BLOCKED |
| Push provider/platform accounts/native credentials and physical delivery acceptance | Studio owner | BLOCKED; provider choice intentionally open; boundary disabled |
| Initial type/minimum duration/charging/notice/cancellation mode values | Studio Admin | BLOCKED for live configuration; no defaults invented |
| Explicit Staff grants, commission Admins and manual distributions | Studio Admin | BLOCKED for initial operational assignment; capabilities implemented |
| Evidence/account/financial retention and actual erasure processor acceptance | Studio owner/technical team | BLOCKED; request acknowledgement alone is not erasure |
| Off-host destination/quota/transport identity/independent key escrow and restored-copy evidence | Studio owner/operator | BLOCKED |
| Backup retention budgets, log retention, recovery targets and actual restore window | Studio owner/operator | BLOCKED; no RPO/RTO invented |
| Monitoring/alert recipient, capacity/load threshold approval, support contact/response target | Studio owner/operator | BLOCKED |
| Review all final fixable/unfixed image findings and remediation/acceptance | Technical team + owner | BLOCKED for production acceptance; final image scans and vendor triage are recorded in IMAGE-SECURITY-FINDINGS.md; no blanket risk acceptance |
| Physical Android/iOS acceptance, signing/store/privacy/reviewer assets | Studio/release operator | BLOCKED/NOT_TESTED; no signing/publication authorized |

Next safe step after repository qualification is owner review of the final report and this register. Live connection/deployment, provider provisioning, signing and store actions need separate explicit authorization. Do not request a password, token, keystore or certificate in chat.
