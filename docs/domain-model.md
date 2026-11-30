# Domain model and revised ERD

Status: proposed schema. See the [Milestone 2 entity deltas](milestone-2-implementation-plan.md#proposed-domain-entities) for pending payment, credit and lifecycle design. The two panels form one model. The [data dictionary](data-dictionary.md) defines all foreign keys, including actor, policy, scoped, and self-referencing edges omitted from the panels for readability. One studio is assumed. Branches are out of scope.

## Commercial and entitlement

```mermaid
erDiagram
    USER ||--o| CLIENT_PROFILE : has
    USER ||--o| COACH_PROFILE : has
    USER ||--o{ STAFF_GRANT : receives
    USER ||--o{ AUTH_SESSION : owns
    USER ||--o{ AUTH_TOKEN : receives
    AUTH_SESSION o|--o{ AUTH_TOKEN : scopes
    STUDIO_SETTINGS ||--o{ POLICY_REVISION : versions
    CLIENT_PROFILE o|--o{ PACKAGE : owns_private_offers
    PACKAGE ||--o{ PACKAGE_VERSION : versions
    PACKAGE_VERSION ||--o{ PACKAGE_VERSION_SESSION_TYPE : permits
    SESSION_TYPE ||--o{ PACKAGE_VERSION_SESSION_TYPE : maps
    CLIENT_PROFILE ||--o{ PURCHASE_REQUEST : submits
    PACKAGE_VERSION ||--o{ PURCHASE_REQUEST : requested_as
    PURCHASE_REQUEST o|--o| PURCHASE : becomes
    CLIENT_PROFILE ||--o{ AGREEMENT_EVIDENCE : confirms
    AGREEMENT_EVIDENCE ||--o| PURCHASE : supports
    CLIENT_PROFILE ||--o{ FINANCE_ACCOUNT : owns_by_currency
    FINANCE_ACCOUNT ||--o{ PURCHASE : scopes
    PURCHASE ||--|{ PURCHASE_ITEM : contains
    PACKAGE_VERSION ||--o{ PURCHASE_ITEM : supplies_terms
    PURCHASE ||--o{ INSTALLMENT : schedules
    PURCHASE_ITEM ||--o| MEMBERSHIP : grants
    CLIENT_PROFILE ||--o{ MEMBERSHIP : holds
    FINANCE_ACCOUNT ||--o{ PAYMENT : records
    FINANCE_ACCOUNT ||--o{ CREDIT_LOT : owns
    FINANCE_ACCOUNT ||--o{ FINANCE_EVENT : posts
    FINANCE_ACCOUNT ||--o{ REFUND : scopes
    PAYMENT o|--o| CREDIT_LOT : originates
    FINANCE_EVENT o|--o| PAYMENT : posts_authorized_origin
    CREDIT_LOT o|--o{ FINANCE_EVENT : funds
    PURCHASE o|--o{ FINANCE_EVENT : targets
    INSTALLMENT o|--o{ FINANCE_EVENT : allocates
    PAYMENT ||--o{ REFUND : caps
    CREDIT_LOT ||--o{ REFUND : funds
    REFUND o|--o{ FINANCE_EVENT : links_postings
    MEMBERSHIP ||--o{ MEMBERSHIP_EVENT : changes
    FINANCE_EVENT o|--o{ MEMBERSHIP_EVENT : evidences_activation
    MEMBERSHIP ||--o{ ENTITLEMENT_ENTRY : reconciles
    MEMBERSHIP ||--o{ ENTITLEMENT_REVIEW : reviews
    REFUND o|--o{ ENTITLEMENT_REVIEW : prompts
    FINANCE_EVENT o|--o{ ENTITLEMENT_REVIEW : prompts_after_correction
    PURCHASE o|--o{ ENTITLEMENT_REVIEW : prompts_after_cancellation
    ENTITLEMENT_REVIEW o|--o{ MEMBERSHIP_EVENT : authorizes
    ENTITLEMENT_REVIEW o|--o| ENTITLEMENT_ENTRY : sources
    MEMBERSHIP_EVENT o|--o| ENTITLEMENT_ENTRY : sources
```

## Service delivery, privacy, and operations

```mermaid
erDiagram
    COACH_PROFILE ||--o{ COACH_AVAILABILITY : declares
    COACH_PROFILE ||--o{ COACH_RESERVATION : holds
    SESSION_TYPE ||--o{ SESSION_SLOT : classifies
    SESSION_SLOT ||--o{ COACH_RESERVATION : records_assignments
    SESSION_SLOT o|--o{ BOOKING_PARTICIPANT : hosts
    CLIENT_PROFILE ||--o{ BOOKING_PARTICIPANT : reserves
    MEMBERSHIP ||--o{ BOOKING_PARTICIPANT : qualifies
    BOOKING_PARTICIPANT ||--o{ BOOKING_CHANGE : tracks
    SESSION_SLOT ||--o{ BOOKING_CHANGE : original_slot
    SESSION_SLOT o|--o{ BOOKING_CHANGE : target_slot
    BOOKING_PARTICIPANT ||--o| ATTENDANCE : has
    COACH_RESERVATION ||--o{ ATTENDANCE : attributes_service
    ATTENDANCE ||--|{ ATTENDANCE_REVISION : preserves
    ATTENDANCE_REVISION ||--o| ATTENDANCE_VERIFICATION : receives_decision
    ATTENDANCE_VERIFICATION o|--o| ENTITLEMENT_ENTRY : sources
    USER ||--o{ NOTIFICATION : receives
    USER ||--o{ OUTBOX_EVENT : receives_delivery
    NOTIFICATION o|--o{ OUTBOX_EVENT : may_trigger
    OUTBOX_EVENT ||--o{ DELIVERY_ATTEMPT : records
    USER o|--o{ AUDIT_LOG : acts_in
    USER ||--o{ IDEMPOTENCY_KEY : scopes
    COACH_PROFILE ||--o{ COMMISSION_RECORD : relates_to
    COMMISSION_RECORD ||--o{ COMMISSION_DISTRIBUTION : settles_manually
    COMMISSION_RECORD o|--o{ COMMISSION_AUDIT_LOG : audited
    COMMISSION_DISTRIBUTION o|--o{ COMMISSION_AUDIT_LOG : audited
```

## Relationship corrections

- **Payment allocation is a relationship, not a second ledger.** Read PAYMENT → CREDIT_LOT → allocation FINANCE_EVENT → PURCHASE and optional INSTALLMENT. The event is the allocation row. Many lots can fund one installment and one lot can fund many installments. Reversal events reference prior allocation events. REFUND references the original payment and lot, and its linked events record any funding reversals and cash return. A refund can have zero or more entitlement reviews, each scoped to one membership.
- **Activation evidence belongs to the purchase.** MEMBERSHIP comes from one PURCHASE_ITEM. An Admin activation MEMBERSHIP_EVENT cites eligible allocations to the same purchase backed by authorized payment or client credit, or the SAR 0 purchase basis. The separate Admin exception remains gated. Capture applied policy and evaluated funding across relevant allocations. One cited event is an evidence anchor. Concurrent memberships keep independent histories.
- **Entitlement has multiple authorized sources.** An initial grant or administrative adjustment comes from a membership event, a service consequence from an entitlement review, and a verified usage adjustment from an accepted attendance verification. Each entry has exactly one source. ATTENDANCE_VERIFICATION is not a child of MEMBERSHIP_EVENT. They meet through the participant and entitlement entry.
- **One participant is one seat.** BOOKING_PARTICIPANT is the public booking ID. A group slot has many participant bookings, one per client per active slot. Slotless alternative requests do not reserve a seat. Group attendance is per participant. The participant explicitly identifies the covering membership and Admin attendance verification applies any unit effect only there.
- **Current projections and history differ.** Booking and membership hold current state. Booking changes, membership events, served coach assignments, attendance revisions, verification decisions, finance events, and entitlement entries preserve history. Account and unit balances are computed, never overwritten. The [scoped FK and ownership map](data-dictionary.md#scoped-foreign-keys-and-ownership) binds these records to the same client, purchase, or service assignment where required.
- **Versioned offers preserve agreed terms.** Public or client-only packages have immutable published versions and session eligibility. Dedicated formal acceptance records client agreement evidence. The purchase item snapshots agreed terms. Renegotiation creates a new version or a new explicit offer. It never silently substitutes terms on an existing request or purchase. An issued private version has optional Riyadh expiry and becomes ineligible on supersession or reasoned withdrawal.
- **Private commission audit is a distinct access surface.** Commission records, distributions, and their audit use a restricted schema. Staff profiles do not need a separate table. Waitlist can use the participant model if enabled. A general ledger, branch entity, and push device registration are outside the initial build.

See [business rules](business-rules.md) for states and locks, and [permissions](permission-matrix.md) for access boundaries.

## Implemented S5 relationships

```mermaid
erDiagram
 MEMBERSHIP ||--o{ ENTITLEMENT_ENTRY : derives_balance
 AUDIT_LOG ||--o| ENTITLEMENT_ENTRY : authorizes_initial_grant
 BOOKING ||--o| ATTENDANCE_VERIFICATION : verifies_once
 ATTENDANCE_REVISION ||--o| ATTENDANCE_VERIFICATION : exact_revision
 MEMBERSHIP ||--o{ ATTENDANCE_VERIFICATION : exact_booking_source
 ATTENDANCE_VERIFICATION ||--o| ENTITLEMENT_ENTRY : consumes_for_SESSION
 ENTITLEMENT_ENTRY o|--o| ENTITLEMENT_ENTRY : exact_reversal
```

The immutable activation audit bridges legacy sources. Missing/mismatched grants
remain quarantined. Original allowance is evidence, not an independent balance.

## Implemented S6 relationships

```mermaid
erDiagram
 PURCHASE ||--o| INSTALLMENT_PLAN : records_agreed_schedule
 INSTALLMENT_PLAN ||--|{ INSTALLMENT : freezes_originals
 INSTALLMENT ||--o{ INSTALLMENT_DUE_REVISION : preserves_changes
 INSTALLMENT o|--o{ PAYMENT_ALLOCATION : targets_exact_installment
 PURCHASE ||--o{ PAYMENT_ALLOCATION : counts_settlement_once
```

## 30 November 2026 — M2 money provenance

Client → finance account → payment → independent authorization → allocation →
purchase/optional installment. Payment → CASH credit lot; Admin grant → MANUAL
credit lot. Both lots have immutable application/decrease/inverse entries. Correction
request → Admin initiation → decision → exact compensation; each decision retains
the immutable original. Payment/optional CASH lot → refund case → reservation →
single execution claim → observed resolution → payout entry → capped returned-cash
entry. `financial_posting` combines these original sources once. No finance relation
automatically mutates service entitlement.

## M3 notification flow

Approved source audit → recipient/channel outbox → fenced worker lease → own inbox
and atomic delivery acknowledgement, or bounded failure/reasoned replay. Email is
paused; supplied internal-test transports receive stable deduplication identities
and safe templates only. Notifications never drive business state changes.

## M3 Client booking change flow

Own Client → exact Membership + session → pending Booking → separate Admin approval.
Active Booking → immutable Client change request → Admin decision → atomic original
cancellation/optional exact-Membership replacement. Reasons, source and decision
history persist; service changes emit safe approved notifications with no money effect.

## M3 operations center

An active Admin creates an `OperationalExport` linked to one `REPORT_EXPORTED` audit
and its original bounded projection. Downloads retain that actor relationship.
Read-only queues join booking/change, attendance, Membership, receipt, installment,
financial correction/refund and notification sources. Reports reuse the same
canonical financial positions as command validation; no duplicate balance store is
introduced. Disposable encrypted recovery preserves these sources and their ACLs.
