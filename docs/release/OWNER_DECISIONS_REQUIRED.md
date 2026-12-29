# Strength Studio — Owner Decisions Required

**Date:** 2026-12-30  
**Policy:** No business rule, retention period, or legal text has been invented without owner authorization.

| # | Decision Item | Status | Current Safe Implementation | Technical Consequence | Recommended Default |
|---|---|---|---|---|---|
| **1** | Minimum session duration per session type | `BLOCKED BY OWNER DECISION` | Configurable in `AttendancePolicyVersion` (admin-governed) | Governs minimum-duration review flags on coach attendance submission | 45 min (PT) / 60 min (Group) |
| **2** | Whether `NO_SHOW` consumes a session | `BLOCKED BY OWNER DECISION` | Configurable integer debit (`0` currently in `verification_requires_debit` / policy) | Controls whether verified `NO_SHOW` deducts 1 session from membership | 1 session deducted for unexcused no-show |
| **3** | Whether late cancellations consume a session (`SS-12`) | `BLOCKED BY OWNER DECISION` | No hard cutoff enforced yet; cancellations do not auto-deduct | Controls late-cancel cutoff window and entitlement deduction | 12-hour cutoff before session start |
| **4** | Direct client cancellation vs Admin approval | `BLOCKED BY OWNER DECISION` | Configurable via `policy.clientCancellation` (`DIRECT` vs `APPROVAL`) | Controls whether client cancel executes immediately or enters Admin queue | `APPROVAL` for initial launch |
| **5** | Data-retention periods & account-erasure policy | `BLOCKED BY OWNER DECISION` | Deletion **request** & Admin **acknowledgement** only; automated erasure blocked by CI | Controls legal anonymization/erasure of PII while preserving financial audit integrity | 7-year financial ledger retention; 30-day PII anonymization after approval |
| **6** | Push notification provider & credentials | `BLOCKED BY EXTERNAL PROVIDER` | Cleanly fail-closed (`PUSH_TRANSPORT=disabled`) | Enables native iOS/Android push alerts | Firebase Cloud Messaging (FCM) + APNs |
| **7** | Live SMTP provider credentials & acceptance (`SS-02`) | `BLOCKED BY EXTERNAL PROVIDER` | `SmtpEmailTransport` (STARTTLS/TLSv1.2+) ready | Required for live client email verification & password recovery | Postmark / Amazon SES / Resend SMTP |
| **8** | Notification schedules & policy tuning | `BLOCKED BY OWNER DECISION` | Outbox worker bounded & ready; reminder cadence configurable | Controls membership-expiry and overdue reminder lead times | 7 days & 24 hours before expiry |
| **9** | Admin deactivation & handover (`SS-11`) | `BLOCKED BY OWNER DECISION` | Returns `409 ADMIN_LIFECYCLE_POLICY_PENDING` | Prevents accidental lockout of last Admin | Require >= 2 active Admins before disabling one |
| **10** | Installment UI vs Tamara (`APP-12`) & Studio copy (`APP-13`) | `BLOCKED BY OWNER DECISION` | Backend installment ledger intact; mobile copy awaits owner text | Determines mobile finance screen layout and legal/intro screens | Keep backend ledger; owner supplies EN/AR copy |
