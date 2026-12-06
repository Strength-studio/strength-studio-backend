# Account closure and retention preparation

Date: 2026-12-06 (Africa/Cairo). **BLOCKED — OWNER POLICY REQUIRED.** The owner response in the continuation chat authorizes inventory, dependency analysis, design and preservation tests. It explicitly withholds authorization for actual erasure, automated retention expiry and irreversible anonymization. All seven classifications and proposed handling below are **PENDING OWNER APPROVAL**. No retention duration, approval, exception or processing deadline is inferred.

## Current executable boundary

Client/Coach requests and reasoned Admin receipt acknowledgements continue through the existing audited workflow. They do not close an account, revoke credentials, cancel bookings, settle money, alter balances, delete data or anonymize a subject. Own status remains REQUESTED/ACKNOWLEDGED with `processingEnabled=false` and `retentionPolicyConfigured=false`. No erasure route, scheduler, executor, new grant, database privilege, cascade, trigger bypass or migration is introduced.

The offline [review tool](../../scripts/privacy/retention_review.py) reads the [proposed matrix](retention-matrix.proposed.json) and [metadata inventory](data-inventory.json). It reports missing decisions and always returns BLOCKED/OWNER_POLICY_REQUIRED with execution and automatic expiry disabled. It does not inspect accounts, load environment secrets, contact a database/provider, calculate eligibility or write a processing plan/SQL. A successful command exit means the pending design is structurally valid. It cannot approve a policy; changing approval labels, adding execution switches or permitting Admin overrides is rejected.

```sh
python3 scripts/privacy/retention_review.py
python3 -m unittest discover -s scripts/privacy
```

The matrix is a versioned proposal format, **not a production configuration setting**. Treatment, duration, unit, start event, exception rules and secondary-copy policies remain null. A reviewer may propose a treatment/duration/anchor in a private working copy; this cannot authorize processing. Each category is a review bucket: a future approved matrix needs field/record-specific subrules where legal purpose, retention anchor or hold differs. It must not apply one destructive treatment to an entire mixed table.

## Proposed classification and decision matrix

| Classification | Proposed handling — PENDING OWNER APPROVAL | Decisions still required |
|---|---|---|
| Personal profile | Eligible for approved deletion/anonymization, subject to dependencies and retention requirements | Which fields, account roles, retained identity anchor, email uniqueness/re-registration treatment, conditions and timing |
| Authentication | Revoke active sessions, credentials and any device tokens during an approved closure | Exact authorization/closure point, open invitations/recovery/setup proofs, socket invalidation, device acknowledgement and retained security evidence |
| Financial/payment/installment/commission | Preserve transaction integrity; retain or anonymize under approved accounting/legal schedule | Field-specific schedules and triggering events, actor/subject identities, receipts/notes/agreement snapshots, open refunds/corrections/receivables and exceptional retention |
| Membership/booking/attendance | Preserve entitlement integrity, operational history and auditability | Original subject/Coach attribution, active bookings/memberships, disputes/corrections, approved retention and closure consequences; no automatic cancellation or debit |
| Dispute evidence/attachments | Remain private and access-restricted | Open/closed dispute treatment, original bytes/hash, third-party information, storage copies, retention timing and approved exceptions |
| Audit/security | Preserve integrity and restrict access | Permitted minimization, actor/target linkage, request identifiers, free text, log rotation/retention, security holds and authority access |
| Notifications/contact | Minimize unnecessary personal data; invalidate tokens when closure is authorized | Pending deliveries and leases, transactional contact obligations, provider records, contact suppression, device/account switching, retention and residual copies |

Studio Owner or explicitly designated privacy authority approves the complete schedule and exceptions. Designation itself needs a recorded authority decision. An application Admin can process a request only within that approved policy and cannot override retention independently. Technical/migrator access does not confer privacy authority. Neither a deletion request, Admin acknowledgement nor a JSON `APPROVED` label is approval evidence.

## Dependency map

[DATA-INVENTORY.md](DATA-INVENTORY.md) describes all entities and off-database surfaces. The JSON inventory enumerates **71 tables, 545 columns and 184 SQL foreign keys** from a freshly migrated disposable PostgreSQL 17 database through migration `20261205131000_account_deletion_requests`. Its classifications are proposed. A database regression compares the complete actual SQL metadata, including relationships omitted from Prisma and all four private commission tables, to this inventory. New tables/columns/relationships must be classified before that check passes.

```mermaid
flowchart TD
    U[Account identity and profiles] --> A[Sessions, credentials, onboarding and recovery]
    U --> F[Purchases, receipts, installments and finance ledger]
    U --> S[Coach assignments, membership and booking]
    S --> V[Attendance revisions and verification]
    V --> E[Immutable entitlement ledger]
    V --> D[Disputes and private evidence bytes]
    U --> C[Private commission history and payments]
    U --> N[Notification preferences, jobs and inbox]
    U --> R[Request and Admin acknowledgement]
    F --> L[Audits, actor identities and exports]
    S --> L
    C --> L
    R --> L
    L --> B[Encrypted backup and restored copies]
    D --> B
    A --> B
```

Arrows describe linked data, not cascade instructions. Every recorded SQL delete action is RESTRICT or NO ACTION. IDs, actor references, monetary amounts, session outcomes, reversal links, source keys and hashes remain linkable even without names. Removing profile fields alone is not complete anonymization. JSON, notes, evidence, exports, backups and recipients may still identify the subject or another person.

## Future mechanism design — unimplemented and disabled

1. **Versioned authority record.** After complete owner approval, implement a separate protected policy store with immutable matrix versions, authority designation/evidence reference, approved field treatments, retention duration/unit/anchor, roles, applicability, effective time, exceptions/holds and copy disposition. Proposed/approved/superseded states must be server controlled. No environment toggle, startup default, user-provided actor or Admin assertion may substitute for authority.
2. **Read-only assessment.** Resolve the request's exact subject and all relational and embedded references. Capture a metadata-only assessment against a fixed matrix version, source revision and subject revision. Distinguish subject from actor and related persons. Inventory open memberships/bookings, payments/receivables, refund/correction/dispute cases, recipient jobs, exports and copies. Unknown fields, missing anchors, unresolved ownership, pending exceptions or holds block the affected action. Keep assessments private and audited; never embed evidence bytes or credentials in the assessment/audit.
3. **Authorized closure.** Only a separately approved closure decision can initiate credential/session revocation. Coordinate existing identity locks, session and socket invalidation, onboarding/recovery challenge revocation and delivery fencing. A future selected push provider must revoke device addresses, protect account switching and stop stale callbacks; no device registry/provider exists today. Decide pending transactional communications before suppressing work. Request/acknowledgement continue to have no such side effects.
4. **Field-specific anonymization proposal.** Preserve stable subject/actor anchors and all foreign keys, ledger source/reversal links, immutable terms and report reconciliation. A reversible pseudonym is still linkable data. Pseudonym keys and mapping retention need approved handling. Existing append-only SQL contracts prohibit arbitrary rewriting: future changes require explicit reviewed migrations and invariant/restore tests. Do not disable guards or weaken runtime permissions to implement a generic scrubber. Free-text/structured snapshots and third-party identifiers need a reviewed field/content strategy; replacing only `display_name` is insufficient.
5. **Separately authorized processor.** Implement only after the complete matrix, durations, exception rules and authorization controls are approved and tested. No processor exists in this change. Its design must use bounded batches, per-subject serialization, optimistic revisions, idempotent operation keys and per-action outcomes. Recheck policy/hold/authority/subject state immediately before mutation. Transactionally record each approved operation and its outcome; isolate provider/file work through durable retries without falsely marking partial completion as finished. An expired clock alone never authorizes deletion.
6. **Auditable exceptions.** Record request, decision, authority, policy version, scope, purpose, hold/release, reason, timestamps and operation result without retaining the data being removed in the audit. Admin cannot release or override an authority hold independently. Preserve failed/deferred attempts and keep Client-visible acknowledgement distinct from future processing/completion states. Owner must approve status language, notification recipients and response targets.
7. **Copies and restore.** Approve backup/log/provider/export/device schedules separately. Whole-database encrypted backups retain old data and keys; live deletion cannot be represented as backup deletion. A future approved processing journal must survive source restore without resurrecting removed contacts/proofs or sending queued messages. Before reopening a restored application, reconcile the restored policy/hold/processing state against independent trusted evidence and reapply only approved actions. Current restore sanitization revokes tokens and pauses outbound work but is **not** account erasure or full anonymization. Do not edit signed/MAC-protected archives or erase a shared backup key to remove one subject.
8. **Acceptance before enablement.** Require owner-approved matrix plus legal/accounting review where the owner requires it, implementation review, disposable migration and populated restore checks, concurrent/idempotent interruption tests, permission/hold tests, ledger/evidence/report reconciliation and provider/device acceptance. Production enablement remains a separate authorization. Any future retention-expiry worker must remain absent/disabled until these gates are met.

## Required owner/authority decisions

| Decision | Required reviewable answer | Status |
|---|---|---|
| Authority | Named owner/designated authority, delegation evidence and approval/revocation rules | PENDING OWNER APPROVAL |
| Full matrix | Every field/copy class: purpose, treatment, duration/unit, triggering event, schedule applicability and authority reference | PENDING OWNER APPROVAL |
| Holds/exceptions | Scope, reason, approving authority, review/release rule and treatment during disputes, investigations or open balances | PENDING OWNER APPROVAL |
| Financial/history | Retained actor/subject identifiers and handling of immutable snapshots, commissions, receipts, ledgers and reports | PENDING OWNER APPROVAL |
| Evidence | Case closure, original private bytes/hash, third-party rights/access and all copies | PENDING OWNER APPROVAL |
| Authentication/closure | When closure is authorized, pending workflow consequences, sessions/proofs/devices/provider cleanup | PENDING OWNER APPROVAL |
| Backups/restore | Retention/key custody, off-host copies, old exports, restore reconciliation and residual-copy communication | PENDING OWNER APPROVAL |
| Operations/support | Published contact, identity assurance, processing/review targets, communications and confirmation evidence | PENDING OWNER APPROVAL |

No applicable law, mandatory duration or store compliance is asserted by this proposal. [Release register RET-01/RET-02](../release/ACCEPTANCE-REGISTER.md) stays **BLOCKED — OWNER POLICY REQUIRED**. The other studio/provider/device/security/hosting gates in that register remain open.

## Verification scope

Six offline tests cover pending defaults, rejected approval/execution/Admin overrides, proposed zero-duration handling without eligibility/execution, missing inventory/dependency/copy decisions, invalid retention dimensions and redacted CLI failures. Two added PostgreSQL regressions cover complete SQL metadata drift and populated preservation. The latter exercises real Client/Coach requests, reasoned Admin acknowledgements and lost-response retries with installments, payment allocation, manual credit/finance entries, entitlement grant/debit, completed attendance, private PDF evidence, partial commission payment, notification jobs and active credentials. It hashes every existing row of all 71 tables before and after each request/acknowledgement and checks continued evidence/commission isolation. Only new request/acknowledgement/audit/idempotency rows may be added. These tests exercise synthetic disposable data; they are not erasure execution, provider acceptance or live retention evidence.
