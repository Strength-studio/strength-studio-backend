# Strength Studio — Owner Decisions Required

**Date:** 2027-01-01  
**Policy:** No business rule, retention period, or legal text has been invented without owner authorization.

## 1. Decisions Blocking Web Platform Launch

| # | Decision Item | Status | Current Safe Implementation | Recommended Default |
|---|---|---|---|---|
| **W1** | Production domain (`PROD_SERVER_NAME` / `DASHBOARD_ORIGIN`) & DNS `A` record → `189.72.188.204` | `BLOCKED BY OWNER INPUT` | Placeholder `studio.example.com` blocked by `kvm1-preflight.py` | Owner's production FQDN |
| **W2** | Live SMTP provider credentials (`SS-02`) | `BLOCKED BY EXTERNAL PROVIDER` | `SmtpEmailTransport` (STARTTLS/TLSv1.2+) ready | Postmark / Amazon SES / Resend SMTP |
| **W3** | Production secrets & backup key custody | `BLOCKED BY OWNER EXECUTION` | Generated locally on VPS (`/etc/strength-studio/production.env`, `backup.key`) | 3 distinct 64-hex keys + 32-byte raw backup key |
| **W4** | Initial workflow switches (`PRODUCTION_ATTENDANCE_ENABLED`, `PRODUCTION_NOTIFICATIONS_ENABLED`, `PRODUCTION_WORKERS_ENABLED`) | `BLOCKED BY OWNER DECISION` | Default `false` on first boot until verified | Start `false`, enable after HTTPS + SMTP verification |

## 2. Decisions Blocking Mobile Store Publication Only

| # | Decision Item | Status | Current Safe Implementation | Recommended Default |
|---|---|---|---|---|
| **M1** | Android upload keystore, Google Play Console & Data Safety inputs | `BLOCKED BY OWNER SIGNING` | Debug/CI APK passes; release keystore is owner-owned | Generate `upload-keystore.jks` per `ANDROID-SIGNING-GUIDE.md` |
| **M2** | Apple Developer Program, Distribution Certificate, Provisioning Profile & macOS archive | `BLOCKED BY OWNER SIGNING` | iOS simulator compile passes in CI | Archive & upload to TestFlight per `IOS-SIGNING-GUIDE.md` |
| **M3** | Final EN/AR studio copy, privacy policy URL & support email (`APP-13`) | `BLOCKED BY OWNER DECISION` | App structure complete; awaits final studio legal/intro copy | Owner supplies EN/AR copy & hosted privacy URL |
| **M4** | Installment UI vs Tamara (`APP-12`) | `BLOCKED BY OWNER DECISION` | Backend installment ledger intact | Launch v1 with backend installment ledger |
| **M5** | Push notification provider & credentials (FCM + APNs) | `BLOCKED BY EXTERNAL PROVIDER` | Safely fail-closed (`PUSH_TRANSPORT=disabled`) | Optional for v1; enable with FCM + APNs when ready |

## 3. Business Policy Decisions (Safe Defaults Active; Configurable Post-Launch)

| # | Decision Item | Status | Current Safe Implementation | Recommended Default |
|---|---|---|---|---|
| **B1** | Minimum session duration per session type | `BLOCKED BY OWNER DECISION` | Configurable in `AttendancePolicyVersion` | 45 min (PT) / 60 min (Group) |
| **B2** | Whether `NO_SHOW` consumes a session | `BLOCKED BY OWNER DECISION` | Configurable integer debit (`0` default) | 1 session deducted for unexcused no-show |
| **B3** | Whether late cancellations consume a session (`SS-12`) | `BLOCKED BY OWNER DECISION` | No auto-deduction enforced yet | 12-hour cutoff before session start |
| **B4** | Direct client cancellation vs Admin approval | `BLOCKED BY OWNER DECISION` | Configurable (`DIRECT` vs `APPROVAL`) | `APPROVAL` for initial launch |
| **B5** | Data-retention periods & account-erasure policy | `BLOCKED BY OWNER DECISION` | Deletion request & Admin acknowledgement only; auto-erasure blocked | 7-year financial ledger retention; 30-day PII anonymization |
| **B6** | Notification schedules & policy tuning | `BLOCKED BY OWNER DECISION` | Outbox worker bounded & configurable | 7 days & 24 hours before expiry |
| **B7** | Admin deactivation & handover (`SS-11`) | `BLOCKED BY OWNER DECISION` | Returns `409 ADMIN_LIFECYCLE_POLICY_PENDING` | Require >= 2 active Admins before disabling one |
