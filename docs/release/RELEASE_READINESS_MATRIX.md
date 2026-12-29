# Strength Studio — Release Readiness Matrix

**Date:** 2026-12-30  
**Backend `main`:** `4a42cf94c943283f8fc739425d5fb0f513cf87f4` (CI [Run #51205700473](https://github.com/Strength-studio/strength-studio-backend/actions/runs/51205700473) — GREEN)  
**Mobile `main`:** `c261c87a23550cf0ee1ccd8d53a348114237d748` (CI [Run #51205841271](https://github.com/Strength-studio/strength-studio-app-/actions/runs/51205841271) — GREEN)

| Component / Capability | Classification | Repo / Component | Blocks Staging? | Blocks Prod Deploy? | Blocks Public Launch? |
|---|---|---|---|---|---|
| Core Backend API & 44 DB Migrations | `COMPLETED AND VERIFIED` | `strength-studio-backend` | No | No | No |
| Role & Staff Permission Isolation | `COMPLETED AND VERIFIED` | Backend + Dashboard | No | No | No |
| Finance, Payments, Refunds & Commissions | `COMPLETED AND VERIFIED` | Backend + Dashboard | No | No | No |
| Memberships, Entitlements & Attendance | `COMPLETED AND VERIFIED` | Backend + Dashboard + Mobile | No | No | No |
| Bookings, Coach Cancel & Notifications | `COMPLETED AND VERIFIED` | Backend + Mobile | No | No | No |
| OpenAPI Contract Parity | `COMPLETED AND VERIFIED` | Backend ↔ Mobile | No | No | No |
| Container Security & Dependency Audit | `COMPLETED AND VERIFIED` | `infra/docker/*`, CI | No | No | No |
| Encrypted Backup & Sanitized Restore | `COMPLETED AND VERIFIED` | `infra/backup/studio_backup.py` | No | No | No |
| Live SMTP Provider & Credentials | `BLOCKED BY EXTERNAL PROVIDER` | Production `.env` | No (sandbox) | **Yes** | **Yes** |
| Hostinger KVM1 SSH, DNS & TLS Certs | `BLOCKED BY INFRASTRUCTURE` | KVM1 VPS / DNS | No | **Yes** | **Yes** |
| Production Secrets & First Admin Bootstrap | `BLOCKED BY INFRASTRUCTURE` | `/etc/strength-studio/.env.production` | No | **Yes** | **Yes** |
| Android Release Keystore & Apple Signing | `BLOCKED BY OWNER DECISION` | Mobile `android/` & `ios/` | No | No | **Yes** |
| Physical iOS & Android Device QA | `IMPLEMENTED BUT NOT VERIFIED` | Mobile + Live API | No | No | **Yes** |
| Push Notification Provider (FCM/APNs) | `BLOCKED BY EXTERNAL PROVIDER` | Backend + Mobile | No | No | Optional / Owner |
| Automated Account Erasure & Retention Policy | `BLOCKED BY OWNER DECISION` | `scripts/privacy/*` | No | No | **Yes** |
| Studio Policies & Legal Copy (`APP-13`) | `BLOCKED BY OWNER DECISION` | Mobile UI | No | No | **Yes** |
| Business Policy Confirmations (`SS-11`, `SS-12`, `APP-12`) | `BLOCKED BY OWNER DECISION` | Backend + Mobile | No | No | **Yes** |
