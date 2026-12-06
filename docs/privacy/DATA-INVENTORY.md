# Personal-data inventory and dependencies

Date: 2026-12-06 (Africa/Cairo). **PENDING OWNER APPROVAL.** Metadata only from the 43-migration synthetic PostgreSQL 17 schema: 71 tables, 545 columns, 184 foreign keys. No account values, production database, provider account or external customer file was accessed. The [retention design](RETENTION-DESIGN.md) and [proposed matrix](retention-matrix.proposed.json) keep actual erasure blocked.

## Reading the inventory

[data-inventory.json](data-inventory.json) contains every column and SQL foreign-key dependency, including composite keys and private SQL-only commissions. Field classes identify direct identifiers, credentials/capabilities, private bytes, exports, free text, structured content and linkable/contextual identifiers. These are conservative proposed sensitivity classes, not approved retention treatments. IDs, dates, financial amounts, hashes, resource references and actor links can identify someone in context. Catalog text may contain personal data despite having no intended customer fields. Structured/free-text content needs explicit content review; schema inspection cannot prove its contents are anonymous.

Foreign-key `deleteAction` codes are `r` (RESTRICT) and `a` (NO ACTION). No cascade deletion is present. SQL triggers, check constraints, scoped security-definer functions, leases and ledger invariants add dependencies beyond foreign keys; the map must not be used as a deletion order. `resource_id`, audit `target_id`, source keys, JSON snapshots and export content also carry logical links without a foreign key.

## Every application entity

Columns below highlight direct identifiers and sensitive content. Every other column, including all identifiers and timestamps, remains classified in the JSON inventory. Targets are direct SQL dependencies; reverse dependencies can be derived from the same JSON.

| Entity | Proposed categories | Identifiers or sensitive content | Depends on |
|---|---|---|---|
| `commission_private.distribution` | FINANCIAL | Linkable IDs and record context | `public.coach_profile` |
| `commission_private.distribution_revision` | FINANCIAL | `notes` | `commission_private.distribution`, `public.app_user`, `public.audit_log` |
| `commission_private.payment` | FINANCIAL | `notes` | `commission_private.distribution`, `public.app_user`, `public.audit_log` |
| `commission_private.payment_reversal` | FINANCIAL | Linkable IDs and record context | `commission_private.payment`, `public.app_user`, `public.audit_log` |
| `public.account_deletion_acknowledgement` | AUDIT_SECURITY | `reason` | `public.account_deletion_request`, `public.app_user`, `public.audit_log` |
| `public.account_deletion_request` | AUDIT_SECURITY | Linkable IDs and record context | `public.app_user`, `public.audit_log` |
| `public.app_user` | PROFILE, AUTHENTICATION, NOTIFICATIONS_CONTACT | `normalized_email`, `password_hash` | No SQL FK; logical/source links still apply |
| `public.attendance_batch` | SERVICE_HISTORY | `selections` | `public.app_user`, `public.audit_log` |
| `public.attendance_batch_result` | SERVICE_HISTORY | `result` | `public.attendance_batch`, `public.booking` |
| `public.attendance_dispute` | DISPUTE_EVIDENCE | `reason`, `explanation`, `late_exception_reason` | `public.attendance_verification`, `public.booking`, `public.client_profile` |
| `public.attendance_evidence` | DISPUTE_EVIDENCE | `content` | `public.app_user`, `public.attendance_dispute`, `public.audit_log` |
| `public.attendance_participant` | SERVICE_HISTORY | Linkable IDs and record context | `public.booking`, `public.session_attendance` |
| `public.attendance_policy_event` | SERVICE_HISTORY, DISPUTE_EVIDENCE | `data` | `public.app_user`, `public.attendance_dispute`, `public.attendance_revision`, `public.audit_log`, `public.booking` |
| `public.attendance_policy_version` | SERVICE_HISTORY | `policy` | `public.app_user`, `public.audit_log` |
| `public.attendance_reminder` | SERVICE_HISTORY | Linkable IDs and record context | `public.audit_log` |
| `public.attendance_review_decision` | SERVICE_HISTORY | `reason` | `public.app_user`, `public.attendance_revision` |
| `public.attendance_revision` | SERVICE_HISTORY | `details` | `public.app_user`, `public.attendance_participant`, `public.attendance_verification` |
| `public.attendance_verification` | SERVICE_HISTORY | `details` | `public.app_user`, `public.attendance_revision`, `public.booking`, `public.membership` |
| `public.audit_log` | AUDIT_SECURITY | `reason`, `redacted_details` | `public.app_user` |
| `public.auth_session` | AUTHENTICATION | Linkable IDs and record context | `public.app_user` |
| `public.auth_token` | AUTHENTICATION | `purpose`, `digest` | `public.app_user`, `public.auth_session` |
| `public.booking` | SERVICE_HISTORY | Linkable IDs and record context | `public.attendance_verification`, `public.client_profile`, `public.membership`, `public.scheduled_session` |
| `public.booking_change_decision` | SERVICE_HISTORY | `reason` | `public.app_user`, `public.audit_log`, `public.booking`, `public.booking_change_request` |
| `public.booking_change_request` | SERVICE_HISTORY | `reason`, `policy_snapshot` | `public.audit_log`, `public.booking`, `public.client_profile`, `public.scheduled_session` |
| `public.client_coach_assignment` | SERVICE_HISTORY | `reason`, `end_reason` | `public.app_user`, `public.client_profile`, `public.coach_profile` |
| `public.client_onboarding` | AUTHENTICATION | Linkable IDs and record context | `public.app_user` |
| `public.client_profile` | PROFILE | `display_name` | `public.app_user` |
| `public.coach_profile` | PROFILE | `display_name` | `public.app_user` |
| `public.complimentary_acceptance` | FINANCIAL | `agreement_evidence`, `purpose` | `public.purchase` |
| `public.correction_decision` | FINANCIAL | `reason` | `public.app_user`, `public.audit_log`, `public.financial_correction` |
| `public.correction_initiation` | FINANCIAL | `reason` | `public.app_user`, `public.audit_log`, `public.financial_correction` |
| `public.credit_lot` | FINANCIAL | Linkable IDs and record context | `public.app_user`, `public.audit_log`, `public.finance_account`, `public.payment` |
| `public.entitlement_entry` | SERVICE_HISTORY | `reason` | `public.app_user`, `public.attendance_verification`, `public.audit_log`, `public.client_profile`, `public.entitlement_entry`, `public.membership` |
| `public.finance_account` | FINANCIAL | Linkable IDs and record context | `public.client_profile` |
| `public.finance_entry` | FINANCIAL | `reason`, `evidence_ref`, `evidence_exception_reason` | `public.app_user`, `public.audit_log`, `public.credit_lot`, `public.finance_account`, `public.finance_entry`, `public.financial_correction`, `public.installment`, `public.payment`, `public.payment_allocation`, `public.purchase`, `public.refund_case`, `public.refund_resolution` |
| `public.financial_correction` | FINANCIAL | `evidence_ref`, `evidence_exception_reason`, `reason` | `public.app_user`, `public.audit_log`, `public.finance_account`, `public.finance_entry`, `public.installment`, `public.payment`, `public.payment_allocation`, `public.purchase` |
| `public.idempotency_key` | AUDIT_SECURITY | Linkable IDs and record context | `public.app_user` |
| `public.installment` | FINANCIAL | Linkable IDs and record context | `public.installment_plan`, `public.purchase` |
| `public.installment_due_revision` | FINANCIAL | `reason` | `public.app_user`, `public.audit_log`, `public.installment` |
| `public.installment_plan` | FINANCIAL | `agreement_evidence` | `public.app_user`, `public.audit_log`, `public.purchase` |
| `public.membership` | SERVICE_HISTORY | Linkable IDs and record context | `public.purchase` |
| `public.membership_lifecycle_event` | SERVICE_HISTORY | `reason`, `result` | `public.app_user`, `public.membership` |
| `public.membership_suspension` | SERVICE_HISTORY | Linkable IDs and record context | `public.membership` |
| `public.notification_inbox` | NOTIFICATIONS_CONTACT | Linkable IDs and record context | `public.app_user`, `public.notification_outbox` |
| `public.notification_outbox` | NOTIFICATIONS_CONTACT | Linkable IDs and record context | `public.app_user`, `public.audit_log` |
| `public.notification_preference` | NOTIFICATIONS_CONTACT | Linkable IDs and record context | `public.app_user` |
| `public.onboarding_challenge` | AUTHENTICATION | `purpose`, `digest` | `public.client_onboarding` |
| `public.onboarding_delivery` | AUTHENTICATION, NOTIFICATIONS_CONTACT | `ciphertext` | `public.onboarding_challenge` |
| `public.operational_export` | FINANCIAL, SERVICE_HISTORY | `content` | `public.app_user`, `public.audit_log` |
| `public.package` | SERVICE_HISTORY | Linkable IDs and record context | No SQL FK; logical/source links still apply |
| `public.package_version` | SERVICE_HISTORY | `name`, `description` | `public.package`, `public.package_version` |
| `public.package_version_session_type` | SERVICE_HISTORY | Linkable IDs and record context | `public.package_version`, `public.session_type` |
| `public.payment` | FINANCIAL | `evidence` | `public.app_user`, `public.client_profile` |
| `public.payment_allocation` | FINANCIAL | Linkable IDs and record context | `public.app_user`, `public.installment`, `public.payment`, `public.purchase` |
| `public.payment_authorization` | FINANCIAL | `evidence_exception_reason` | `public.app_user`, `public.audit_log`, `public.payment` |
| `public.payment_identity_claim` | FINANCIAL | Linkable IDs and record context | `public.payment`, `public.receipt_namespace` |
| `public.policy_revision` | AUDIT_SECURITY | `rules` | `public.app_user`, `public.studio_settings` |
| `public.purchase` | FINANCIAL, SERVICE_HISTORY | `terms` | `public.app_user`, `public.client_profile`, `public.package_version` |
| `public.receipt_namespace` | FINANCIAL | `label` | `public.app_user`, `public.audit_log` |
| `public.recovery_delivery` | AUTHENTICATION, NOTIFICATIONS_CONTACT | `ciphertext` | `public.auth_token` |
| `public.refund_case` | FINANCIAL | `reason` | `public.app_user`, `public.audit_log`, `public.credit_lot`, `public.finance_account`, `public.payment` |
| `public.refund_decision` | FINANCIAL | `reason` | `public.app_user`, `public.audit_log`, `public.refund_case` |
| `public.refund_execution` | FINANCIAL | `claim_token` | `public.app_user`, `public.audit_log`, `public.refund_case` |
| `public.refund_resolution` | FINANCIAL | `payout_namespace`, `evidence_ref`, `evidence_exception_reason`, `reason` | `public.app_user`, `public.audit_log`, `public.refund_case` |
| `public.scheduled_session` | SERVICE_HISTORY | `cancellation_reason` | `public.coach_profile`, `public.session_type` |
| `public.scheduling_settings` | SERVICE_HISTORY | Linkable IDs and record context | `public.session_type` |
| `public.session_attendance` | SERVICE_HISTORY | Linkable IDs and record context | `public.coach_profile`, `public.scheduled_session`, `public.session_type` |
| `public.session_type` | SERVICE_HISTORY | `name`, `description` | No SQL FK; logical/source links still apply |
| `public.staff_grant` | AUDIT_SECURITY | Linkable IDs and record context | `public.app_user` |
| `public.staff_profile` | PROFILE | `display_name` | `public.app_user` |
| `public.studio_settings` | AUDIT_SECURITY | Linkable IDs and record context | `public.policy_revision` |

## Files, copies, logs and integrations

| Surface | Personal/sensitive data and dependencies | Present control and unresolved handling |
|---|---|---|
| PostgreSQL persistent volume, WAL, temporary files and snapshots | All public/private tables, credentials/proof digests and encrypted delivery payloads; evidence lives in `attendance_evidence.content` as bytea | Database role/host access; removing a live row would not prove removal from storage/WAL/copies. Storage/backup schedule remains pending. No standalone production evidence directory is assumed |
| Encrypted backup archives, manifests, verifier snapshots and retained restore targets | Whole-database logical dump includes evidence, commission history, profile/auth/contact data. Manifests contain archive identity, hashes and aggregate counts | [Backup implementation](../../infra/backup/studio_backup.py) uses authenticated encryption and independent key custody; keys and off-host copies need separate owner policy. Current restore sanitization revokes sessions/proofs and pauses delivery; it retains personal profiles, hashes, ledgers and evidence. It is not anonymization |
| Operational exports | Immutable `operational_export.content` contains copied report/queue/audit projections, subject IDs and financial/service context; downloaded JSON creates another copy | [Operations queries/service](../../apps/backend/src/operations-center/operations.service.ts) enforce scope. Scrubbing only source tables cannot remove old snapshots or operator downloads. Preserve report totals and approve copy handling |
| API process/access/error logs | [Request logger](../../apps/backend/src/platform/http.ts) records generated request ID, method, status, duration and error class; transport logs include message kind, recipient domain, deduplication key and timing | No request bodies/headers/query tokens in normal HTTP logs; metadata remains linkable. SQL errors/debug output/incident captures need restricted handling and review. No approved log retention duration |
| Nginx, Docker, systemd and host logs | [Proxy log](../../infra/nginx/production.conf.template) includes IP, method, URI/resource IDs, response size/status and timing; container/host/DB diagnostics may add identifiers | Query strings/headers/referrers/bodies omitted from proxy access log. Docker size/count rotation is a capacity control, not an approved privacy schedule. Host error/debug log contents and third-party collectors still require commissioning/inventory |
| Browser/Dashboard cookies and memory | HttpOnly secure access/refresh cookies, CSRF token, authenticated profile/financial/evidence responses and in-flight BFF identity digests | [Session handling](../../apps/dashboard/lib/session.ts) clears credentials on logout and uses no-store. Browser downloads, extensions, caches and user copies are not centrally erased by a server request |
| Native secure storage and in-memory screens | Refresh credential in [api.dart](../../apps/mobile/lib/api.dart), locale preference, Client/Coach profile/schedule/finance/notification rows, pending idempotent command body | Existing logout/expiry/account-switch cleanup remains. A future authorized closure must revoke server authority and reconcile device cleanup; request receipt does not log the user out |
| Native file picker, PDF sharing and OS copies | Original selected images/PDFs; [evidence view/share](../../apps/mobile/lib/attendance_policy.dart) holds authenticated bytes in memory and passes PDFs to the share plugin, which can create OS temporary/shared copies | Private API authorization remains; no assertion that the app can erase originals, recipient copies or OS/plugin caches. Device/plugin backup and cleanup require real-device acceptance and approved policy |
| SMTP and recipient mailboxes | [SMTP transport](../../apps/backend/src/platform/smtp-email.ts) sends recipient, subject/body, one-use proof URL or resource notification. Provider logs, queues, bounce records and mailbox copies may outlive application state | Strict TLS/STARTTLS and bounded retry; real provider remains uncommissioned. Future closure must fence pending deliveries, invalidate proofs and request supported provider cleanup under approved terms. Recipient mailbox deletion cannot be promised |
| Staging sandbox messages and test fixtures | [Sandbox transport](../../apps/backend/src/platform/sandbox-email.ts) keeps message captures in memory or private `sandbox-emails.jsonl`, including recipient/body/one-use URL; test logs, screenshots and cloned databases can copy synthetic identities | Sandbox is forbidden in production. Use synthetic data only; do not repurpose it as a real inbox. Fixture retention and old external acceptance artifacts remain distinct from production policy |
| Push service/APNs/FCM and SMS | Currently no provider/device registry, SDK enrollment or persisted native device tokens. Future addresses, installation IDs and provider delivery records will be personal/contact data | [Disabled push boundary](../release/PUSH-INTEGRATION-BOUNDARY.md) remains provider-unselected. Future integration must add these surfaces to the matrix and implement approved invalidation/account-switch/late-callback handling. No SMS integration is claimed |
| Socket connections, worker leases and transient caches | Active authenticated identity, session state, bounded notification/onboarding/recovery leases, retry keys and resource IDs | A future approved closure must serialize against identity/worker state and invalidate sockets/deliveries. Current deletion requests do not trigger closure or a new background job |
| Build/CI artifacts and repository/issue copies | Build inputs/public API origin/native manifests, synthetic fixtures/logs and qualification reports; accidentally copied production values would be another sensitive surface | No production credentials/data belong in these surfaces. GitHub artifact expiry is operational retention, not an approved account-retention schedule. Existing historical local artifacts were not imported or asserted to contain production records |
| Infrastructure/provider accounts and secrets | DB/application signing/encryption/SMTP/backup keys, TLS/signing assets and operator identities | Studio ownership, secure delegation and restricted secret storage remain separate commissioning gates. Do not delete shared signing/encryption/backup keys to satisfy an individual request |

The schema inventory covers application relations in `public` and `commission_private`. `_prisma_migrations` is deployment metadata (migration/checksum/status and potential error logs), not an account entity; include its diagnostic logs in restricted operational handling. Database roles, extensions, host access logs and external provider/device copies are represented above, not falsely presented as Prisma models. Logical references inside JSON/text or arbitrary attachment bytes cannot be enumerated completely through schema metadata; their treatment needs approved content-specific review.
