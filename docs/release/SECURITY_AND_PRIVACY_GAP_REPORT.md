# Strength Studio — Security and Privacy Gap Report

**Date:** 2026-12-30

## 1. Security Posture (`COMPLETED AND VERIFIED`)
- **Authentication & Sessions:** HS256 JWT (300s access TTL, 7d refresh session), Argon2id password hashing with bounded concurrency, exclusive session-locked refresh rotation with `REFRESH_REPLAY` revocation, cryptographically verified logout fallback, 30s single-use WebSocket tickets.
- **Authorization & Isolation:** Strict role isolation (`ADMIN`, `STAFF`, `COACH`, `CLIENT`), explicit Admin-approved `staff_grant` (`approved_at IS NOT NULL`), `commission_private` schema isolated via `REVOKE ALL` + `SECURITY DEFINER`, Coach self-scoping on `cancelOwn` (migration #44) and `coach-assignments`.
- **Dashboard BFF & Transport:** `Origin`/`Host` validation against `DASHBOARD_ORIGIN`, HMAC-SHA256 CSRF with `timingSafeEqual`, `x-studio-actor` binding, `forwardedClientIp` propagation, CSP + HSTS + `X-Frame-Options: DENY` + `no-store` on `/api/*`.
- **Rate Limiting & Proxy Trust:** `StudioThrottlerGuard` buckets authenticated traffic by verified JWT `user:<uuid>` and public auth routes by right-to-left proxy-validated `ip:<addr>` (`TRUSTED_PROXIES` pinned to `/32` Nginx/Dashboard IPs).
- **Supply Chain & Container Images:** `pnpm audit --prod --audit-level high` clean; all 5 release containers (`backend`, `dashboard`, `migrator`, `postgres`, `nginx`) pinned by immutable `@sha256:` digests with **0 fixable High/Critical CVEs** (CI Run `51205700473`). Unfixed upstream Debian OS CVEs with no vendor patch are preserved in the CI `server-security-*` artifact.
- **Secrets:** Zero real secrets, passwords, or private keys in either repository.

## 2. Privacy, Data Retention & Account Erasure Gap Analysis
| Capability | Classification | Evidence / Gap |
|---|---|---|
| Client/Coach Account Deletion Request | `COMPLETED AND VERIFIED` | `account_deletion_request` table + append-only DB trigger + mobile UI (`lib/account_lifecycle.dart`) |
| Admin Receipt Acknowledgement | `COMPLETED AND VERIFIED` | `account_deletion_acknowledgement` table + Dashboard `/account-requests` workspace |
| Automated PII Erasure / Anonymization | `BLOCKED BY OWNER DECISION` | Intentionally non-executable (`scripts/privacy/retention_review.py` CI gate). A deletion request does **not** erase or anonymize PII today; requires owner-approved retention periods and financial-ledger legal exceptions. |
| Data Export (DSAR) | `NOT IMPLEMENTED` | Operational audit exports exist for Admin (`operations-center`), but self-service client DSAR export is not implemented; confirm legal requirement with owner. |
| Backup Retention & Erasure Propagation | `BLOCKED BY OWNER DECISION` | `studio_backup.py` supports AES-256-GCM encryption and retention pruning, but backup TTL and post-erasure backup rotation policy require owner sign-off. |
