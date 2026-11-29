# Milestone 1 — Business & Membership Operations

Authoritative progress record for the owner's 29 November 2026 implementation mission. Its S1–S4 scope supersedes older historical milestone naming for this delivery. Older policies and acceptance evidence retain their dates. Engineering completion does not imply formal product acceptance or production approval.

## Delivery and Git

- Base main: `1fb9c220a4f234f3eb21d87019376b95b7635c7a`, verified unchanged locally and remotely.
- Branch: `codex/milestone1-business-operations-20261129`.
- Integrated S2-A `af755f81a2f24385766b85d0bfec58cfd338841f` ([Draft PR #6](https://github.com/Strength-studio/strength-studio-backend/pull/6)) and S1-C `bde69eb17a4bfee25bdf00e023df7d8b014985bc` ([Draft PR #7](https://github.com/Strength-studio/strength-studio-backend/pull/7)) locally through integration commit `a5ffb09b5986fae792e6efd6a2ea604739b693fa`.
- Both original PRs remain open Drafts at those exact heads. No protected/main merge or deployment occurred.
- Implementation commit: `971e5d32955291f8c60bdcb69b9fe07c0c989638`. [Milestone 1 Draft PR #8](https://github.com/Strength-studio/strength-studio-backend/pull/8) is published against main. A subsequent documentation/test checkpoint records publication evidence without changing runtime or schema.
- Original ten worktree HEADs/tracked files remain unchanged. The original worktree's previously untracked temporary `reset links` file is now absent; no task command modified or deleted it. Its final preservation cannot be asserted; the observation is retained in external preservation evidence.

## Feature status

| Slice / feature | Engineering state | Concrete result |
|---|---|---|
| S1 paid purchase, receipt, verification, allocation | Integrated / tested | Existing S1-A retained; separate actions, frozen terms and reasoned balance override |
| S1 complimentary commercial operations | Integrated / tested | SAR 0 agreement/purpose, pending Membership, no fabricated payment, stable purchase reference and replay |
| S1 activation and history | Integrated / tested | Explicit Admin activation, once-only activation/allowance evidence, active-Client recheck, optional approved future Riyadh start and derived scheduled status |
| S1 security/concurrency | Integrated / tested | Current authorization, funding/activation locks, immutable evidence, audit and original retry results preserved |
| S2 Admin Client onboarding | Integrated / tested | Manual setup link, separate verified-email/password stages, no implicit sign-in or purchase; historical formal acceptance remains pending |
| S2 self-registration and rollout | Integrated / tested | Closed by default, reasoned versioned Admin setting, neutral Client-only starts, closure blocks new starts/resends while valid proofs finish |
| S2 Client/Admin recovery | Integrated / tested | Neutral request, expiring single-use proof, encrypted delivery, atomic credential/proof/session/audit updates and socket revocation |
| S2 profile and lifecycle | Integrated / tested | Existing Admin name/disable workflow retained; own Client profile UI; identity/email/role preserved; no disabled-account reactivation |
| S3 Staff/Coach provisioning | Integrated / tested | Fixed-role Admin invitations and matching profiles through the existing separate proof/password flow; no initial Staff grants |
| S3 permission management | Integrated / tested | Functional Team UI for the five effective delegated actions; account/grant audit history; dormant legacy grants acquire no authority |
| S3 Coach profile and assignments | Integrated / tested | Reasoned Admin profile edits; multiple current Coaches per Client, unique current pair, permanent individual closure history, scoped pagination and own-Coach Client reads |
| S4 extension | Integrated / tested | Reasoned later expiration, including after expiry; original activation/expiration/allowance preserved; no purchase/payment/session grant |
| S4 suspension/resumption | Integrated / tested | Future/current Riyadh intervals, retained history, derived end-dated resumption, explicit open-ended resumption; validity continues |
| S4 termination | Integrated / tested | Final reasoned termination with immutable history and no automatic purchase/financial/booking effects |
| S4 operational safeguards/UI | Integrated / tested | Queues, dates/history, revision/idempotency checks, shared Membership locks, confirmed-booking rejection and direct links to separate explicit booking decisions |

No feature is marked formally **accepted** by engineering tests alone. Detailed workflows, routes, permission boundaries and migration recovery notes are in [Milestone 1 operations](milestone-1-operations.md).

## Owner decisions applied

| ID | Explicit owner answer | Implemented consequence |
|---|---|---|
| M1-D01 / O-02-I | Self-registration disabled by default; Admin can enable. Closing blocks new starts/resends; already-issued valid proofs may finish | Versioned rules preserved on unrelated policy publication; closure/start/resend serialize; Admin invitations remain independent |
| M1-D02 | Multiple current Coaches per Client, each with individual assignment history | No single-Coach overwrite, automatic assignment/removal or change to scheduled-session Coach assignment |
| M1-D03 / O-08 | Reject changes invalidating upcoming/in-progress confirmed bookings until separate explicit booking decisions; never auto-cancel | Membership-first locking, affected-session locks, current booking revalidation and actionable booking links |

The mission explicitly includes Client recovery; earlier approved verified-email Admin recovery remains. Recovery is limited to verified ACTIVE accounts in those roles with existing credentials. It cannot create/link identities, change email/role, reactivate disabled accounts or bootstrap an Admin. New-password range, bounded hashing, proof expiry and resend ceilings are security implementation choices documented in the operational guide.

Approved O-07 permits extension, dated/open suspension, resumption, independent termination and future activation. Unapproved pre-start revocation, disabled-account reactivation, initial Admin bootstrap and later finance/entitlement consequences are not invented. There is no unresolved business decision blocking the approved S1–S4 implementation delivered here.

## Validation evidence

Toolchain: Node 22.23.5, pnpm 10.34.9; pinned repository dependencies. PostgreSQL checks use only disposable loopback databases. The shared local template and production data are not migrated by this task.

| Validation | Result | Evidence / notes |
|---|---|---|
| Integrated baseline | PASS | 135 backend; 11 onboarding + 3 complimentary Dashboard tests, both builds |
| Backend full regression | PASS | **154 tests, 0 failures, 0 skips**; `logs/m1-delivery-backend.log` |
| Final assignment SQL shape guard | PASS | **10 account integration tests**, 0 failures/skips, after final constraint tightening; `logs/m1-final-db-check.log` |
| Dashboard full regression | PASS | **64 tests, 0 failures, 0 skips**: 46 existing commercial/catalog/Client/booking/attendance + 11 onboarding + 7 M1; `logs/m1-delivery-dashboard-final.log` |
| Backend and Dashboard builds | PASS | `pnpm build`; final functional build `logs/m1-final-build-3.log`, final Dashboard identity/error refinement `logs/m1-final-dashboard-build.log` |
| TypeScript | PASS | Both app projects with `tsc --noEmit`; no diagnostics |
| Prisma schema/migrations | PASS | Schema validation; all 20 migrations on fresh/isolated clones; historical upgrade boundaries preserve original records/replay; final FK/uniqueness/history/nullable-state checks |
| OpenAPI | PASS | Regeneration byte-stable; strict request/response metadata and conditional 204 revocation/new booking-review route checked |
| Security and integrity | PASS within tested scope | Role/grant/cross-scope denials, Origin/CSRF/actor checks, proof purpose/expiry/replay, atomic recovery revocation, immutable history/DB grants, concurrency and audit rollback; no app limits weakened |
| Documentation and secret hygiene | PASS | Updated relative links, diff whitespace and changed-file credential/capability scan; private evidence stays outside Git |
| Visual functional check | PASS | Team and Membership screenshots inspected; existing design reused with scoped functional layout |
| Lint | Not configured | No repository lint task; builds, TypeScript, tests and manual source review performed |
| GitHub CI | PASS on implementation `971e5d3` | Both push and pull-request `verify` checks passed: [push run](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46207762197), [PR run](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46207767906). The PR shows checks for the current documentation/test checkpoint |
| Real email / production | Not run / not authorized | No default sender, real email, production migration or deployment |

Reproducible principal commands (use a private, explicit loopback test environment):

```sh
pnpm build
node --env-file=<private-test-env> --test --test-concurrency=1 apps/backend/test/*.unit.test.cjs apps/backend/test/*.integration.test.cjs
STUDIO_TEST_CHROME=/usr/bin/google-chrome node --env-file=<private-test-env> --experimental-websocket --test --test-concurrency=1 apps/dashboard/test/catalog.integration.test.cjs apps/dashboard/test/m1-operations.integration.test.cjs apps/dashboard/test/onboarding.integration.test.cjs
```

Full logs, fixture screenshots, preservation snapshots and validation artifacts are stored privately outside Git in `/home/kraken/strength-studio-m1-20261129`. No raw verification/recovery proof, credentials or bearer URL is included in this record.

Broad validation found and fixed historical test-fixture problems without removing assertions or loosening app controls: current Prisma defaults at old migration boundaries, cross-case HTTP counters/session fixtures, synthetic Coach overlap, outage-test restoration, and first-page/hydration assumptions. New runtime fixes include initially disabled commercial choices while loading, correct empty Team revocation responses, transient identity-error handling and the actionable Membership booking-review path.

## Remaining delivery work and acceptance

1. Owner/reviewer performs formal product acceptance. Existing S2-A H01–H10 and S01–S11 PASS retain the S11 qualification; formal acceptance is not inferred.
2. Real email adapter activation and production readiness/deployment remain separate Milestone 3/infrastructure approvals. The isolated fake transport is the validation boundary; no application proof-reveal endpoint is provided.

Engineering recommendation: **READY FOR ACCEPTANCE WITH DOCUMENTED LIMITATIONS**, with formal reviewer acceptance still pending. All approved S1–S4 workflows are implemented, integrated and locally tested. The existing Low cosmetic S2-A HA-UI-01 resend-acknowledgement observation remains; it does not duplicate proof issuance or email. Entitlement deductions, refunds/financial termination consequences, full notification infrastructure, mobile completion and product-wide UI polish remain outside this delivery. Production has not been assessed.


## Publication checkpoint

- Published [Draft PR #8](https://github.com/Strength-studio/strength-studio-backend/pull/8), open/Draft, base `main`; original Draft PRs #6/#7 remain unchanged.
- Runtime/schema implementation commit: `971e5d32955291f8c60bdcb69b9fe07c0c989638`; the current branch's later checkpoint changes only this record and browser coverage. The PR's head SHA identifies that checkpoint.
- Both implementation CI runs passed dependency install, disposable migration, `pnpm verify`, stable OpenAPI and cleanup.
- Final added Staff profile browser interaction also passed within all seven M1 Dashboard cases (`logs/m1-profile-coverage-final-2.log`); total distinct Dashboard cases remain 64.
- Main remains `1fb9c220a4f234f3eb21d87019376b95b7635c7a`. All original ten worktree HEADs and tracked content are unchanged; the previously untracked temporary-file observation above remains explicit.
- No approved S1–S4 implementation work remains. Formal product acceptance, real delivery activation, later-milestone policies/infrastructure and protected merge/deployment remain separate decisions.
