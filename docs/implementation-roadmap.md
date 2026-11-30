# Implementation roadmap

Milestone 0 ended with the documentation corrections. The owner subsequently authorized Milestone 1 Foundation. Initial production go-live remains pending under O-14.

For the source-inspected status at commit `62f8043` and the proposed next complete
business journeys, use the [23 November application inventory and vertical slices](milestone-3-next-slices.md).
The table below remains the broader milestone sequence, not a claim that every
listed capability is already implemented. The [current technical report](milestone-3-technical-readiness.md)
and [pending O-09 owner brief](milestone-3-o09-owner-decision-brief.md) separate
verification evidence, outstanding decisions and future implementation authority.

| Order | Deliverable | Exit gate |
|---|---|---|
| 0. Architecture review | Review the documents and audit corrections. | A01–A06 are addressed in documentation. The owner authorized Foundation. |
| 1. Foundation | After authorization, initialize Git and the approved monorepo. Pin tooling, establish CI and local Compose, and build identity, authorization, settings, health, and the OpenAPI baseline. | Test denied routes and scoped ownership, independent grants, revocation versus writes, refresh replay, missed socket invalidation, atomic retries, reviewed migrations, and ordinary DB role denial for the private schema. Close audit B06 and the remaining O-02 onboarding choices before enabling real onboarding. |
| 2. Commercial and entitlement | Versioned offers, purchases, installments, manual payments, allocations, credit, refund reservations, membership lifecycle, and entitlement ledger. | Close audit B01–B03 and the catalog part of B05 before affected workflows. Reconcile O-15 before activation. Pass payment authorization, credit reconciliation, lifecycle, refund uncertainty and concurrent posting tests. |
| 3. Scheduling and attendance | Coach availability, buffered slots, holds, booking decisions, per-participant revisions, verification, and corrections. | Close audit B04 and the scheduling part of B05. Test PostgreSQL races including post-lock hold expiry and per-participant entitlement. Waitlisting stays disabled unless approved. |
| 4. Interfaces and delivery | Flutter client, Next.js role views, reports, private commission records and distributions, inbox, SMTP, and socket hints. | Close audit B07–B08 before enabling delivery and commissions. Pass end-to-end workflows, negative commission tests across all data paths, and Redis-loss recovery. |
| 5. Release readiness | Verify production prerequisites, TLS/SMTP, KVM1 mixed-load performance, off-server backup restore, rollback runbook, and handover. | Close audit B09. Owner approves remaining launch policies and measured readiness. Initial production deployment requires separate authorization. Subsequent audited deployments follow O-13. |

Proposed repository layout after foundation approval: `apps/backend`, `apps/dashboard`, `apps/mobile`, `packages/api-contract`, `infra`, and `docs`. Use a pnpm TypeScript workspace and native Flutter tooling. Keep Prisma and domain rules inside the backend. Local and production environments remain separate.

Client Management Slice 1 implements the authorized directory, detail, and Client own-profile reads on the Foundation schema. The dashboard includes the directory and detail views. Client profile writes and onboarding are later work. O-02 still gates onboarding. [Implemented API contract](api-contract.md#implemented-client-reads)

Booking Management Slice 1 adds an Admin workspace for booking against the selected Client membership and a scheduled session. PostgreSQL booking commands lock the membership before the scheduled session and recheck both limits. The booking table has restrictive references, column-scoped writes, and a partial unique index for pending and confirmed bookings. Booking history uses the existing append-only audit. [Implemented API contract](api-contract.md#implemented-booking-management-slice-1)

## Readiness after the audit corrections

The [original audit](milestone-0-final-readiness-audit.md) is retained as the pre-correction record. Its Foundation findings are addressed in the current contracts:

| Finding | Documentation correction |
|---|---|
| A01 | [Canonical permissions](permission-matrix.md) and [bound routes](api-contract.md#route-families), including Client-only invitations and a separate Admin activation exception. |
| A02 | [Revocation rules](api-contract.md#authorization-and-revocation) and transaction guards for writes, refresh replay, and connected sockets. |
| A03 | [Scoped FK and ownership map](data-dictionary.md#scoped-foreign-keys-and-ownership). |
| A04 | [Atomic retry outcome and write rules](business-rules.md#shared-command-transaction). |
| A05 | [Shared lock order](business-rules.md#shared-command-transaction) and [post-lock hold expiry](business-rules.md#hold-expiry-and-seat-locks). |
| A06 | [Private database and data-path boundaries](permission-matrix.md#commission-isolation) with tests scheduled in the Foundation and reporting gates above. |

The Foundation recommendation was based on a documentation cross-check. The owner has authorized Foundation. [Open studio decisions](open-decisions.md) still gate their affected workflows. The audit's later-workflow findings remain open. See [local setup and verification](../README.md) for the implementation scope and test commands.


## S2-A delivery checkpoint — 28 November 2026

S2-A Admin Client onboarding implements manual setup-link disclosure, separate
email proof and password setup, and automatic account access independent of
Membership/payment. Implementation and R01-R03 corrections were preserved in
`8b4ebc221e3e7cfe1d3dcf1bc7356049e33696f2`; the delivery follow-up adds reviewed
password-rejection audit coverage, regression tests and the isolated acceptance
harness. [Acceptance evidence](s2a-human-acceptance-session.md) records all required
human checks PASS, with the S11 qualification and Low cosmetic HA-UI-01 retained.
Formal product acceptance remains pending. No real email provider or production
operation is approved or assessed. The [engineering review](s2a-acceptance-review.md)
and [implementation report](s2a-onboarding-implementation.md) distinguish the
completed bounded slice from wider S2 and release gates. Finalization permits a
normal feature-branch commit/push; PR preparation, merge and release remain separate.

## S1-C complimentary operations — 28 November 2026

The existing positive-price commercial journey is already in main. S1-C closes the
approved SAR 0 entry gap: existing active Client → published SAR 0 version →
agreement/purpose → pending Membership → funding review → explicit activation →
scoped history. It reuses O-17 issuance and Admin-only activation contracts without
financial-policy or schema changes. [Completion evidence](s1c-complimentary-operations.md)
records the implementation and validation. It is based independently on main;
S2-A remains a separate Draft PR. Wider lifecycle, ledger, provisioning, delivery
and production work remain separately gated.

## M2/M3 implementation program — 29 November 2026

The owner authorized separate milestone worktrees/Draft PRs from PR #8's unmerged
head; formal M1 acceptance remains pending. Current delivery status and decision
matrix are in the [program report](milestones-2-3-implementation-report.md). S5 adds
atomic Admin verification and the exact-Membership ledger in disposable/test scope;
production capture remains closed. Historical planning and acceptance evidence
above retains its original scope and dates.

30 November 2026: S6 installment and S7 financial integrity implementations are in
the dedicated M2 branch. The [program report](milestones-2-3-implementation-report.md)
records checkpoint validation and remaining M3 work. Formal acceptance and production
authorization remain separate.

## 30 November 2026 implementation checkpoint

S5–S11 are implemented for the authorized internal-test boundary in stacked Draft
PRs #9 (M2) and #10 (M3), based on still-unmerged M1 Draft #8. The live
[implementation report](milestones-2-3-implementation-report.md) supersedes older
future-tense slice notes. S11 adds Admin persisted queues/report/audit/export,
honest schema/provider/recovery readiness, and encrypted disposable backup/restore
rehearsal with retention dry-run. Production readiness, independent human review,
formal M1 acceptance and native real-device/release acceptance remain open gates.
