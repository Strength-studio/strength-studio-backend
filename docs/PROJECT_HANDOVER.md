# Strength Studio — Project Handover and Knowledge Transfer

## 1. Document metadata and reading guide

| Item | Investigation snapshot |
|---|---|
| Prepared | 29 November 2026, Africa/Cairo; business dates in the application use Asia/Riyadh |
| Audience | Incoming developer, technical owner, reviewer, and their coding agent |
| Canonical repository | [Strength-studio/strength-studio-backend](https://github.com/Strength-studio/strength-studio-backend) |
| Inspected checkout, **C** | `fix/booking-future-session-validation`, `487872d3287116c4ab5b7430cfab0b0573b0e292` |
| Merged baseline, **M** | Local `main`, local `origin/main`, and live remote `main`: `1fb9c220a4f234f3eb21d87019376b95b7635c7a` |
| Latest integrated candidate, **N** | `codex/milestone1-business-operations-20261129`, `e1bd6b48a55e5e61259a9c924a2ef0227f9f684b`; **open Draft PR #8**, not merged |
| Initial working state | This checkout and all 10 sibling worktrees clean; no stashes or tags found |
| Scope of this handover change | Documentation only; no feature implementation, branch switch, merge, commit, push, production action, or shared-database migration |
| Supporting document | [Complete API handover appendix](PROJECT_HANDOVER_API.md): endpoint inventory, request/response schemas, baseline differences, and browser relay contracts |

**Read the baseline labels before relying on any feature statement.** This directory is a historical worktree, not the latest application. It has 22 Prisma models, 13 migrations, and 57 documented HTTP operations. M has 26 models, 16 migrations, and 64 operations. N has 34 models, 20 migrations, and 90 operations. These counts exclude Prisma's migration bookkeeping table, Socket.IO transport endpoints, and Next.js handlers. Older implementation and milestone names are retained in history; the 29 November “Milestone 1” mission is a later operational delivery, not a restart of the 4 November Foundation.

This document is the navigation and continuity reference. Code, reviewed SQL, and dated approval records still determine behavior. Relative source links resolve against C. Links for files that exist only on M/N are pinned GitHub source links, so another account can follow them without the original machine. Where a table says “implemented but not fully verified,” source exists, but this investigation did not successfully execute that workflow end to end. Historical test reports and current CI evidence are identified separately.

### Contents

1. [Metadata and evidence](#1-document-metadata-and-reading-guide)
2. [Executive summary](#2-executive-summary)
3. [Business context and scope](#3-business-context-and-scope)
4. [History and timeline](#4-project-history-and-timeline)
5. [Repository and branch ownership](#5-repository-structure-and-git-ownership)
6. [Functional status](#6-functional-scope-and-implementation-status)
7. [Roles and permissions](#7-user-roles-and-permissions)
8. [Business workflows](#8-business-workflows)
9. [Architecture](#9-system-architecture)
10. [Technology inventory](#10-technology-stack)
11. [Database](#11-database-architecture-and-migrations)
12. [APIs](#12-api-contracts-and-conventions)
13. [Frontend](#13-frontend-architecture-and-extension-guide)
14. [Backend](#14-backend-architecture-and-extension-guide)
15. [Security and configuration](#15-authentication-security-and-configuration)
16. [Development setup](#16-development-environment-and-commands)
17. [Testing](#17-testing-strategy-and-verification-matrix)
18. [Deployment](#18-deployment-infrastructure-and-recovery)
19. [Decisions](#19-decision-register)
20. [Problems and lessons](#20-problems-known-issues-and-lessons-learned)
21. [Current status](#21-current-project-status)
22. [Outstanding work](#22-outstanding-work-and-prioritized-roadmap)
23. [Implementation sequence](#23-recommended-next-step-and-delivery-sequence)
24. [First-day checklist](#24-first-day-onboarding-checklist)
25. [Next-agent instructions](#continuation-instructions-for-the-next-codex-agent)
26. [Critical information](#26-critical-information-that-must-not-be-lost)
27. [Information gaps](#27-known-information-gaps-and-confidence)
28. [Glossary](#28-glossary)
29. [Evidence and maintenance](#29-evidence-index-and-maintenance)

### Evidence rules

- **Confirmed implementation:** inspected tracked code/SQL at the named SHA. This does not establish production enablement or product acceptance.
- **Confirmed recorded policy:** an existing dated owner-decision document states the answer. The original private conversation is not independently available in this investigation.
- **Reconstructed history:** Git ancestry, diffs, migrations, and GitHub PR metadata corroborate the event. A commit message alone does not establish its rationale.
- **Inference:** explicitly marked interpretation of the implementation, not a remembered discussion.
- **Unverified:** “This information could not be verified from the available repository history or documentation.” This applies particularly to original conception dates, stakeholder identities, original reports/diagrams, and actual production assets.

## 2. Executive summary

### A. One-paragraph explanation

Strength Studio manages a single fitness/training studio: its Clients, Coaches, packages, purchase agreements, manual receipts, memberships, scheduled sessions, bookings, and eventually verified attendance and service usage. Admin retains control over financial decisions, service activation, and booking decisions; Staff receive specific delegated actions, Coaches work with their own assigned service records, and Clients are intended to use a later mobile interface. The repository contains a working TypeScript backend and browser dashboard, substantial automated tests, and detailed policy records. It is an incremental implementation with a newer operational candidate awaiting acceptance; it is not an evidenced production launch.

### B. Business explanation

The documented workflows address traceability between an agreed package, money received, funds explicitly applied to that purchase, Admin approval to start service, and the exact membership covering each booking. These are separate decisions. An apparent payment or a Client's expression of interest must not silently activate service. Concurrent memberships, immutable agreed terms, per-participant attendance, and preserved history allow Admin to explain who authorized an action and which entitlement was used.

The target users are Admin, independently authorized Staff, Coaches, and Clients. The project owner approves business policies and acceptance. A designated Technical Administrator is a proposed operational responsibility, separate from business authority. Personal identities, contractual owners, studio size, transaction volumes, budgets, commercial success metrics, and customer research were not established by the available files. Reducing manual coordination and preventing inconsistent finance/booking records are supported interpretations of the documented workflows, not measured outcomes.

### C. Technical explanation

A pnpm monorepo contains a NestJS modular monolith and Next.js App Router dashboard. PostgreSQL is authoritative; Prisma handles typed access and migration deployment, supplemented by reviewed SQL constraints, triggers, privileges, and row locks. The browser uses a finite Next.js relay and Secure HttpOnly cookies; NestJS owns bearer sessions, current authorization, and retry-safe commands. Socket.IO currently implements connection authentication and access invalidation. Flutter is a README placeholder. Redis, BullMQ, general notifications, SMTP production transport, and deployment automation remain planned; N adds a narrower durable encrypted onboarding/recovery delivery mechanism with an explicitly supplied transport.

**Current phase:** development and acceptance preparation. M includes attendance capture/reaffirmation behind a closed test-only gate and Admin commercial/profile workflows. N integrates onboarding, registration/recovery, Team management, multiple Coach assignments, and membership lifecycle operations. No defensible percentage-complete figure exists because the full launch scope and several policies remain open. Engineering tests, product acceptance, merge status, real email delivery, and production readiness are separate states.

## 3. Business context and scope

The policy baseline is Saudi Arabia, SAR, and Asia/Riyadh. The host/user timezone Africa/Cairo does not change studio business dates. Studio settings currently permit other supported timezone/currency values, but commercial code is SAR-specific and validity helpers use Riyadh directly; do not interpret settings flexibility as a multi-currency or multi-country implementation.

| Boundary | Confirmed direction | Current practical limit |
|---|---|---|
| Studio model | One studio | No branch entity, tenant isolation, or multi-studio selection |
| Packages | TIME or SESSION; immutable issued versions and accepted snapshots | Public catalog only; no implemented client-private offers |
| Agreements | Formal Admin acceptance, or future independently granted Staff acceptance | Runtime acceptance is Admin-only; signed-reference/verbal-note methods, no in-app agreement-confirmation workflow |
| Finance | Manual receipts and explicit purchase allocation; independent activation | No gateway, ERP ledger, installments, credit/refund execution, or separate final payment authorization stage |
| Memberships | Several independent memberships per Client | One membership per purchase; repeat purchase of the same Client/version/type is constrained |
| Service | Individual/group sessions; exact membership per participant booking | Admin-assisted booking; no Client booking API, holds, waitlist, or reschedule requests |
| Attendance | Served Coach submits; Admin must eventually verify before usage is charged | M/N capture only ATTENDED, return, reaffirmation; no verification/debit ledger; production capture disabled |
| Delivery | In-app and bilingual email direction; replaceable Hostinger SMTP | N proof-delivery persistence and fake transport only; no general inbox/worker/provider launch |
| Confidential commissions | Admin-only, including when the Coach is recipient | Restricted empty schema and disabled route, not a commission product |
| Client/Coach interfaces | Flutter planned; existing dashboard role views | No Dart application, mobile build, SDK pin, or mobile tests |
| Release/support | Separate initial go-live; documented backup/support policies | No verified deployment, operator, backup job, restore drill, or production bootstrap |

Requirements sources are [business rules](business-rules.md), [owner register](milestone-2-decision-register.md), [decision index](open-decisions.md), and later pinned records in section 29. Their dates matter. The original “Project Report – STRENGTH STUDIO,” infrastructure blueprint, and conversation diagrams are referenced by the architecture review but are not supplied as independent tracked originals.

## 4. Project history and timeline

Dates below use commit-local calendar dates or dated reports; GitHub timestamps are UTC and can fall on the preceding date in local displays. History begins with Foundation, not a verified conception meeting. Diffs were checked against implementation and migration names. [PR index](https://github.com/Strength-studio/strength-studio-backend/pulls) was queried live on the investigation date.

| Milestone | Approximate date | Evidence and change | Outcome | Current relevance |
|---|---|---|---|---|
| Conception and original requirements | Before 4 Nov; exact date unverified | Architecture review cites original report/blueprint/conversation diagrams | Single-studio scope and operating boundaries recorded | Original discussions and authorship cannot be reconstructed fully |
| Foundation | 4 Nov | `d8390ab`; identity/settings/audit/command code, first migration, Compose and CI | Authenticated baseline and strict DB-role boundary | Security/transaction patterns remain foundational |
| Commercial readiness review | 7 Nov | `055a67d`; M2 decision/implementation/readiness docs | Explicit unresolved policy and technical gates | Historical review; not current feature inventory |
| Public catalog | 10 Nov | `ee5cf7c`, `bfe79e2`; catalog services, immutable-version SQL, browser relay/UI | Versioned public offers with independent grants | No private catalog can be inferred from this |
| Client reads and browser privacy | 11–12 Nov | `67abed3`, `f5071b7`, `b51f789`; scoped reads, method restrictions, early BFCache concealment | Directory/detail/own profile; stale history protection | Preserve before-hydration and account-switch behavior |
| Complimentary acceptance | 12 Nov | `2b496c8`; agreement evidence and pending membership | SAR 0 issuance without fake payment | Existing acceptance IDs/replays must remain stable |
| Purchase refactor and paid acceptance | 12 Nov | `6b5fa0f`, `2de650d`, `d3fcc3d`; backfill into Purchase, type-scoped partial unique indexes | Shared frozen Purchase terms for paid and free paths | `PurchaseAcceptance` still maps to `complimentary_acceptance` |
| Manual receipt capture | 12 Nov | `4b055bf`; Payment model, immutable receipt facts/intake UUID | UNVERIFIED receipt with no service effects | Intake deduplication is not real-world transaction identity |
| Verification, allocation, funding | 13 Nov | `57afc8c`, `c58b64f`, `f0c7930`, `d578889`, `e2595cc` | Admin verification, locked allocation, frozen-price funding view | Full finance-event design remains deferred |
| Session-expiry UI correction | 13 Nov | `5ccdd06`; funding page handles 401 through session-expired route | Predictable reauthentication | Do not turn 401 into empty successful data |
| Explicit activation | 14 Nov | `29b7e88`; activation service/migration/browser controls | Riyadh validity and allowance; balance override requires reason | Actual purchase activation differs from disabled legacy membership routes |
| Scheduling foundation | 14 Nov | `e1ab14d`; settings, sessions, GiST Coach conflict constraint | Buffered individual/group scheduling | Server-side capacity and time boundaries persist |
| Booking management | 16 Nov | `27cb12a`; Booking, membership/session locks, Admin workspace | Pending/confirmed/rejected/cancelled lifecycle | Confirmations reserve capacity/headroom, not usage debits |
| Future-session validation | 16–17 Nov | C `487872d`, squash `ef4ef65`, [PR #1](https://github.com/Strength-studio/strength-studio-backend/pull/1) | Booking creation/approval require start after post-lock database time | Original branch is preserved; do not reapply it to M |
| Coach attendance capture | 17 Nov | `c189b9c`, squash `55e442b`, [PR #2](https://github.com/Strength-studio/strength-studio-backend/pull/2) | Scoped roster, served snapshot, immutable ATTENDED submissions | Test-only gate; no acceptance/deduction |
| Return and explicit reaffirmation | 23 Nov | `62f8043`; review-decision/revision models and commands | Admin returns with reason; Coach appends reaffirmation | Return never equals verification or editing prior evidence |
| Technical readiness and flake diagnosis | 23 Nov | `d1c45d9`; readiness report, owner brief, next-slice plan, hydration regression fix | Reproduced test race and bounded marker-wait fix | Recommended O-09 values still pending |
| Provenance consolidation | 23–24 Nov | `ffd2131`, `beefbe0`, [PR #3](https://github.com/Strength-studio/strength-studio-backend/pull/3) | Historical worktrees reconciled; missing readiness docs integrated | Multiple directories are linked worktrees, not repositories to copy together |
| Paid commercial journey | 25–27 Nov | `120e8c9`, `ab8ae4a`, `cb2d3f1`, squash `8d28031`, [PR #4](https://github.com/Strength-studio/strength-studio-backend/pull/4) | Admin acceptance/payment/verify/allocate UI, history, loading/abort/expiry handling; purchase cap in API | Present in M; absent from C |
| Admin Client profile maintenance | 27 Nov | `4630462`, squash `1fb9c22`, [PR #5](https://github.com/Strength-studio/strength-studio-backend/pull/5) | Name-only optimistic edit plus explicit disable UI | Staff `client.manage` remains read-only for this operation |
| O-02 closure and onboarding | 27–28 Nov | `153690b`, `8b4ebc2`, `7dfa926`; clean candidate `af755f8`, [Draft PR #6](https://github.com/Strength-studio/strength-studio-backend/pull/6) | Manual setup → separate email proof → password; acceptance and security corrections recorded | Human H01–H10/S01–S11 recorded PASS with S11 qualification; formal acceptance pending |
| Complimentary operations UI | 28 Nov | `bde69eb`, [Draft PR #7](https://github.com/Strength-studio/strength-studio-backend/pull/7) | Complete SAR 0 commercial entry/history and stable Purchase reference | Included by N; do not duplicate after integrating N |
| Later Milestone 1 Business & Membership Operations | 29 Nov | `a5ffb09`, runtime `971e5d3`, checkpoint `e1bd6b4`, [Draft PR #8](https://github.com/Strength-studio/strength-studio-backend/pull/8) | Integrates #6/#7; registration/recovery, Team, multi-Coach relationships, lifecycle/future activation | Latest integrated candidate, CI green, review/product acceptance pending |
| This handover | 29 Nov | Read-only repository/GitHub investigation and documentation change | Portable context and explicit baseline distinction | No new application feature delivered |

Only #3 and the N integration commit appear as merge commits in the inspected history; several PRs were squash integrated. No revert commit or tag was found in `git log --all`/`git tag`. This does not prove no failed experiment ever occurred: uncommitted/discarded work and private discussion are unavailable. Earlier consolidation reports preserve some historical test/tooling failures (section 20).

## 5. Repository structure and Git ownership

### Architectural map

| Location | Purpose and significance |
|---|---|
| [Root package manifest](../package.json), [workspace](../pnpm-workspace.yaml), lockfile | Pins package manager/dependencies; orchestrates generate/build/migration/test/dev. Backend and dashboard are workspace packages; mobile is not a Node workspace. |
| [Backend source](../apps/backend/src/app.ts) | Flat NestJS dependency-injection composition with domain folders: identity, catalog, clients, purchases, payments, scheduling, bookings; platform holds transaction/config/security infrastructure. |
| [Backend Prisma schema](../apps/backend/prisma/schema.prisma), [migrations](../apps/backend/prisma/migrations) | Canonical persisted model plus SQL-only enforcement. Reviewing only Prisma omits essential partial indexes, privileges, exclusion constraints, and triggers. |
| [Backend tests](../apps/backend/test) | Node test runner, units and real PostgreSQL/API/Socket.IO/relay integration. N adds separate onboarding/account/lifecycle suites. |
| [Dashboard app](../apps/dashboard/app/layout.tsx) | File-based routing, server-rendered protected pages, client workspaces/forms, and same-origin route handlers. Root page hosts sign-in/catalog. |
| [Dashboard libraries](../apps/dashboard/lib/session.ts) | Server credential bridge, finite relay route/query/body/response projections, domain browser API helpers. These are part of the security boundary. |
| [Dashboard tests](../apps/dashboard/test/catalog.integration.test.cjs) | Real API + built Next server + optional Chrome/CDP tests using disposable database clones. |
| [Mobile](../apps/mobile/README.md) | Interface contract placeholder only. No `pubspec.yaml`, Dart, Android/iOS project, SDK pin, or executable app. |
| [API contract package](../packages/api-contract/openapi.json) | Committed generated OpenAPI snapshot; no generated TS/Dart client package yet. |
| [Local infrastructure](../compose.dev.yml), [role initialization](../infra/postgres/01-local-roles.sh) | PostgreSQL development service and ordinary runtime/reporting/worker roles. No production Compose, Dockerfile, Nginx config, or worker entry point discovered. |
| [CI](../.github/workflows/foundation.yml) | Install, disposable database setup, verification, OpenAPI drift check, cleanup; no deploy. |
| [Documentation directory](.) | Historical architecture/policy/audit plans plus per-slice delivery records on newer refs. Some “current baseline” wording refers to November 10, not today. |
| `.env`, ignored dependencies/builds | Machine-local secrets and generated assets; not a transferable source bundle. `.env` is ignored, untracked, mode 0600 in this checkout. |

### Active branches and worktrees

All paths below are sibling directories beneath the original `Programming/Projects` directory, sharing this repository's Git metadata. Path names are historical labels, not reliable status indicators. All were clean at inspection; do not remove them or copy older variants over descendants.

| Worktree directory | Branch | HEAD | Interpretation |
|---|---|---|---|
| Strength Studio | `fix/booking-future-session-validation` | `487872d` | C, this documentation destination; future-session fix already squash merged |
| Strength Studio M3-S1 | `codex/m3-s1-coach-attendance` | `c189b9c` | Original capture branch, already squash merged |
| Strength Studio M3-S1-PR2 | `codex/m3-s1-attendance-corrections` | `beefbe0` | Historical branch now pointing at consolidated baseline |
| Strength Studio Next Milestone | `codex/m3-technical-readiness` | `d1c45d9` | Historical readiness delivery, merged through consolidation |
| Strength Studio Consolidation | `integration/strength-studio-consolidation` | `ffd2131` | PR #3 source |
| Strength Studio MVP Audit 20261124 | `codex/full-platform-mvp-audit-20261124` | `beefbe0` | No additional tracked audit commit on this ref |
| Strength Studio S1-A | `codex/s1a-commercial-integration` | `cb2d3f1` | Paid commercial source, squash merged #4 |
| Strength Studio S1-B1 | `codex/s2a-client-onboarding-20261127` | `7dfa926` | Original onboarding source despite directory name |
| Strength Studio S2-A Clean PR | `codex/pr-s2a-clean-20261128` | `af755f8` | Open Draft #6 |
| Strength Studio S1-C Complimentary | `codex/s1c-complimentary-operations-20261128` | `bde69eb` | Open Draft #7 |
| Strength Studio Milestone 1 | `codex/milestone1-business-operations-20261129` | `e1bd6b4` | N, open Draft #8, integrates #6 and #7 |

Additional local branches: `main` at `1fb9c22`; `codex/s1b1-client-profile-maintenance-20261127` at documentation checkpoint `153690b`. Its remote source ref is at `4630462`, whose runtime change is squash merged into M. N contains both clean onboarding and complimentary sources; applying those again independently after N would duplicate work. `git rev-list --left-right --count HEAD...main` returned **1 / 8**; squash identity differences mean that number is not a missing-feature count.

### Portable transfer

Clone/fetch the canonical repository using the incoming developer's own GitHub access. C is not the recommended development baseline. Review M and PR #8 before selecting a branch. Transfer this uncommitted handover patch through the owner's normal review process; writing it locally does not publish it for another account. Keep original branches and business evidence. The old machine's `.env`, ignored caches, private acceptance files, credentials, and chat history must not be copied into Git. Obtain new secrets and operational access through the accountable owner.

## 6. Functional scope and implementation status

Status vocabulary: **Implemented and verified** means a relevant fresh check succeeded; **Implemented but not fully verified** means code exists with limited or historical execution evidence; **Partially implemented** means only part of the business domain exists; **Designed but not implemented**, **Planned**, **Pending business confirmation**, **Blocked**, **Deprecated**, and **Out of scope** have their literal meanings. Presence of an enum or route in OpenAPI is not feature completion.

| Domain / feature | Purpose, roles, rules and validation | C status | M/N difference, evidence and remaining work |
|---|---|---|---|
| Password hashing and action helpers | Salted Argon2id; separate Staff grants; Admin-only verification/allocation/activation | **Implemented and verified** by 10 current units (including calendar/config helpers) | M/N extend action vocabulary without broadening five effective Staff grants; full request paths require DB |
| Sign-in/session/refresh/logout | Active verified account; normalized email; 5-minute access/7-day absolute session; replay revokes | **Implemented but not fully verified** end to end in this investigation | Extensive integration tests and merged/candidate CI; no automatic browser refresh loop |
| Client directory/detail/own read | Admin or `client.manage` Staff; Client own-profile only; literal prefix/filter/cursor validation | **Implemented but not fully verified** | M adds Admin name edit and disable UI; N adds a read-only own Client profile screen; no Client self-edit or identity/email mutation |
| Public catalog | Manage drafts, version optimistic checks, active eligibility, Admin-only free publication/session-type administration | **Implemented but not fully verified** | Source/SQL/test coverage retained on M/N; authenticated “public” catalog means public-to-Clients, not anonymous |
| Private offers | Exact intended Client, immutable versions/expiry/withdrawal | **Designed but not implemented** | Still absent M/N; Staff withdrawal/reuse cardinality unresolved |
| Formal paid/free acceptance | Exact current published version; agreement note/reference and purpose; one Client/version/type; Admin only | **Implemented but not fully verified** | M paid commercial UI/active-Client check; N free UI/response `purchaseId` and active-Client checks. Staff dedicated acceptance remains target policy only |
| Payment record | Admin or `payment.record` Staff; positive SAR decimal, past explicit-offset instant, unique intake UUID | **Implemented but not fully verified** | No real-world receipt identity namespace or missing-reference authorization workflow |
| Verify and allocate | Admin only; immutable receipt; verified source; same Client; receipt balance cap | **Partially implemented** relative to full finance design | M additionally caps paid purchase allocation at frozen price in API; no separate final authorization, reversals, ledger, installments, or credit |
| Funding and activation | Frozen terms minus explicit allocations; independent Admin command; free basis or explicit reasoned balance override | **Implemented but not fully verified** | M audit/history and complete paid entry journey; N optional future start + active Client validation. General policy prose remains ahead of/partly inconsistent with this restricted implementation |
| Membership full lifecycle | Independent validity, extension/suspension/resume/termination | **Partially implemented**: pending/active persistence and derived expiry only | N **implemented but not fully verified here**: operational queues/history, future starts, lifecycle and booking safeguards; its reported suites/CI pass; product acceptance pending |
| Scheduling | Admin duration/buffer/group defaults and manual eligible Coach assignment; future time/revision checks | **Implemented but not fully verified** | Coach own-session API; no availability declaration/approval workflow. N account-level Coach relationships are separate |
| Booking | Admin request/approve/reject/cancel; exact membership; no pending seat; post-lock future start; group capacity/allowance | **Implemented but not fully verified** | N booking eligibility also checks lifecycle intervals; Client/Staff writes, holds/waitlist/reschedule remain deferred |
| Attendance | Coach records own participant ATTENDED; Admin reads/returns; Coach explicitly reaffirms | **Designed but not implemented in C** | M/N **Partially implemented** with immutable revisions and test-only write gate; verification/deduction/new outcomes/full corrections absent |
| Usage/entitlement ledger | Initial grants, accepted usage, source-linked deltas and reconciliation | **Designed but not implemented** | Initial allowance/confirmed commitments are projections, not a ledger; O-09 and ledger/backfill decisions block charging |
| Onboarding | Admin invites; manual link, separate email ownership proof, then password | **Blocked** in C/M (`ONBOARDING_POLICY_PENDING`) | N **implemented but not fully verified here**; transport fake/explicit only; real delivery and formal acceptance remain open |
| Registration/recovery | Admin rollout policy; neutral responses; Client/Admin recovery, atomic session revocation | **Blocked** in C/M | N implemented, closed-by-default registration; no Staff/Coach recovery, Admin bootstrap, disabled-account reactivation, identity linking |
| Team/profiles/assignments | Fixed-role invitations, named Staff grants, multiple current Coach relationships | **Planned** beyond C primitives | N implemented API/UI/history; account relationships do not assign session Coaches or confer finance rights |
| Delivery/notifications | Reliable proof messages then general inbox/email/reminders | **Designed but not implemented** | N narrower encrypted proof/recovery delivery tables + bounded leased dispatch exist; no default sender/provider/daemon, Redis/BullMQ/general inbox |
| Reports/audit | Safe operational traceability | **Partially implemented**: package history and append-only audit | M purchase audit, N account/grant/lifecycle histories; no consolidated reporting/export product |
| Commissions | Admin-only confidential records/distributions | **Designed but not implemented** | Empty isolated schema and disabled route; O-10 unresolved; automated calculation **Out of scope** |
| Flutter/mobile | Client/Coach own journeys | **Planned** | No executable mobile project on any inspected ref |
| Arabic/English experience | Initial bilingual notifications and eventual local experience | **Partially implemented** only in N proof message text | C dashboard `lang="en"`; no localization catalog/RTL solution; broader translation pending |
| Production/backup/monitoring | Reproducible deploy/recovery and accountable operations | **Planned**, initial launch **Pending business confirmation** | No production assets or restore evidence found |
| Legacy membership routes | Earlier activation/exception shape | **Designed but not implemented**: disabled compatibility boundaries, with no formal OpenAPI deprecation marker | Use purchase-scoped activation. No removal migration is authorized by this handover |

Dependencies and tests are detailed in workflows, database/API sections, and section 17. Key code owners are domain service folders, not detached proposed entities from `domain-model.md`.

## 7. User roles and permissions

### Effective permission matrix

`G` means exactly the current independent Staff grant. `Own` means server-scoped ownership/assignment. `M`/`N` indicate availability only at those baselines. Admin does not automatically act as a Coach.

| Feature/action | Admin | Staff | Coach | Client |
|---|---|---|---|---|
| `/me`, logout, refresh, socket ticket | Own | Own | Own | Own |
| Client directory/detail, user Client lookup | Yes | G `client.manage`, Client targets only | No | No |
| `/me/client-profile` | No | No | No | Own |
| Client name edit (M) / disable non-Admin account | Yes | No | No | No; N own-profile screen is read-only |
| Studio settings / registration rollout (N) | Yes | No | No | No |
| Current public packages/session types | Yes | G `catalog.read` | No | Yes |
| Draft/historical catalog management | Yes | G `catalog.manage` | No | No |
| Package audit | Yes | Both `catalog.manage` and `audit.read` | No | No |
| Publish zero-price version / create/archive session type | Yes | No | No | No |
| Formal purchase acceptance/funding/activation | Yes | No | No | No |
| Record payment | Yes | G `payment.record` | No | No |
| Verify payment / allocate / paid commercial workspace (M) | Yes | No, including legacy grants | No | No |
| Purchase audit (M) | Both funding read and audit read (Admin has both) | No | No | No |
| Scheduling management/booking decisions | Yes | No, even stored schedule/booking grants | No | No |
| Own assigned schedule API | No under `schedule.read_own`; uses Admin list | No | Own | No |
| Attendance detail/history (M) | Yes | No | Own assigned and frozen served scope | No |
| Attendance submission/reaffirmation (M) | No | No | Own; test gate only | No |
| Attendance return (M) | Yes; test gate only | No | No | No |
| Attendance verification/deduction | Absent | Absent | Absent | Absent |
| Staff grant management / Team invitations (N) | Yes | No self/other grants | No | No |
| Client–Coach relationships (N) | Manage/history | No | Own current Client IDs/names | No |
| Membership lifecycle/queues (N) | Yes | No | No | No own membership API yet |
| Commission route | Authorized but 409 disabled | Denied | Denied, even recipient | Denied |
| Public registration/recovery proof endpoints (N) | Public proof/policy rules, not Admin role assignment | No Staff recovery | No Coach recovery | Client-only registration; eligible Client recovery |

### Enforcement and limitations

The actual vocabulary and role checks are in [permissions.ts](../apps/backend/src/identity/permissions.ts). Roles come from current DB state, not user-supplied fields or bearer role claims. `AccessGuard` denies protected handlers without action metadata. `Sessions.authorize(..., [a,b])` uses **OR**, not AND. For package/purchase audit, services call authorization separately to require both actions. N follows the same distinction for Admin-or-own-Coach assignment reads.

Only five Staff actions currently confer behavior: `client.manage`, `catalog.read`, `catalog.manage`, `audit.read`, `payment.record`. Many persisted enum/grant names are dormant. Grant assignment rejects legacy activation/verify/allocation/booking values (and attendance read on M/N), but some other dormant grants can still be stored without being effective. Do not activate them merely because a database row exists. Staff catalog read/manage/audit are independent; a manager may need a separate read grant to select active session types in the UI.

Resource scope is applied in services and queries: Staff user lookup is Client-only; Client own-profile uses authenticated identity; Coach attendance requires both current assignment and compatible frozen served Coach. Invalid out-of-scope resources commonly return 404, while a disallowed action returns 403. Booking membership ownership is checked by joining through Purchase. The C booking FKs alone do not prove same-Client membership ownership; that is an application invariant.

The Technical Administrator is not a fifth application role or universal business override. Current PostgreSQL owner/migrator power is technically broader than `studio_api`; production least-privilege operator/backup/private-schema controls are design work, not established by a role description.

## 8. Business workflows

### 8.1 Authentication, refresh, logout and revocation (C/M/N)

**Trigger/actors:** an existing active verified user signs in. Preconditions are a stored password hash, ACTIVE account, and non-null verified timestamp. `POST auth/login` normalizes email, performs bounded Argon2 verification (dummy hash for unknown accounts), then locks/rechecks identity and creates a seven-day session and digest-only refresh token. Response includes a short bearer and refresh credential. Next.js stores them in separate HttpOnly cookies and returns only `{ok:true}` to browser JavaScript.

Refresh consumes the old refresh token atomically under the session lock and issues a new one with the same absolute session expiry. Reusing a consumed valid token commits session revocation and its audit before returning 401. A lost successful refresh response can therefore require a new sign-in. The root UI coordinates refresh across tabs with Web Locks; it does not transparently refresh every failed API request.

Logout accepts bearer or refresh credentials and revokes that session. Admin disable revokes all active target sessions, while current role/grant changes invalidate connected sockets and affect subsequent REST calls. Protected writes hold actor/session locks through commit; a revocation that wins first prevents the write. Missed socket invalidation is checked periodically (15 seconds plus bounded recheck deadline). A database failure closes protected socket access rather than preserving unverified subscriptions. No SMTP or general event notification participates in this workflow.

**Failure/recovery:** invalid or disabled users receive neutral 401; throttles return 429; DB outages prevent protected actions. Reauthenticate after expiry/replay; use the original idempotency key for a timed-out business write, not a fresh one. Auth token issuance/rotation itself has its own transactional logic rather than `Commands.run`.

```mermaid
sequenceDiagram
    participant Browser
    participant BFF as Next.js handlers
    participant API as NestJS
    participant DB as PostgreSQL
    Browser->>BFF: Login with exact Origin
    BFF->>API: POST auth/login
    API->>DB: Recheck identity, create session + refresh digest
    API-->>BFF: Bearer + refresh pair
    BFF-->>Browser: Secure HttpOnly cookies; ok only
    Browser->>BFF: Business write + CSRF + idempotency key
    BFF->>API: Allowlisted path + bearer
    API->>DB: Lock identity/session, authorize, mutate + audit + retry outcome
    API-->>Browser: Safe response through BFF
```

### 8.2 Publish a package and preserve terms (C/M/N)

Admin creates an active session type; Admin or independently granted Staff creates a package draft with code, name, description, decimal SAR price, TIME/SESSION kind, validity days, optional session allowance, and eligible type IDs. A SESSION package requires positive allowance; TIME requires null allowance. Publication requires at least one active type, the exact expected draft revision, and expected current issued version (explicit null for first issue). Only Admin may publish a zero price.

The service locks package, draft, and sorted session-type rows; publication supersedes the prior current version and freezes the new one. SQL triggers preserve issued fields and eligibility; a partial unique index permits only one current issued version per package. Later changes create another draft/version; editing an issued version fails. Archival is terminal and prevents new acceptance/public listing while retaining history. State, audit, and replay outcome commit together. A stale revision/current-version conflict leaves prior published data intact; reload and obtain a new intentional command rather than resubmitting different payload under the same key.

### 8.3 Agree a purchase, record receipt, verify, allocate and activate

**Actors/preconditions:** Admin; existing Client profile, exact eligible public version, signed-agreement reference or recorded verbal evidence, nonblank purpose. M paid acceptance requires ACTIVE Client; N extends active-Client safeguards to complimentary acceptance/activation. C's earlier paths do not uniformly impose those guards.

1. Formal acceptance locks the Client identity and exact package/version. Purchase freezes code/version/name/description/price/currency/kind/validity/allowance/session types. `PurchaseAcceptance` records method/evidence/purpose. A paid purchase initially has no membership. A complimentary purchase creates one `PENDING_ACTIVATION` membership and no payment.
2. Admin or granted Staff records a manual receipt with unique caller-retained `intakeId`, positive SAR amount, method and past/current explicit-offset time; optional external reference/evidence. This creates `UNVERIFIED` Payment and audit, with no purchase funding or service effect.
3. Admin verifies with an empty body and idempotency key. Only verifier/status/time changes. Current implementation has no separate final `payment.authorize` step or cash-backed lot.
4. Admin explicitly allocates verified money to a same-Client purchase. Several receipts can fund one purchase; one receipt can split across purchases. PostgreSQL trigger serializes by Payment and caps cumulative receipt allocation. M/N API also locks Purchase and caps positive-price target funding. C can overfund a target; funding then fails closed with `PURCHASE_OVERFUNDED`.
5. Admin reads frozen-price funding. `remaining = purchasePrice - sum(allocations)`. A verified but unallocated receipt contributes zero. A free purchase with zero due is `FULLY_FUNDED`, not evidence of a cash receipt.
6. Admin explicitly activates the purchase. Full funding/free basis uses normal confirmation. Any positive balance, including completely unfunded, requires `override:true` and a nonblank reason containing a letter/number. This is real implemented behavior; the separate legacy exception endpoint remains disabled. It needs reconciliation with older “general exception pending” prose before production, not a silent implementation change.
7. Under purchase/membership locks, activation creates/updates the one Membership, stores approval instant, Riyadh inclusive validity dates and initial allowance, and appends immutable audit evidence of evaluated funding/override. N optionally accepts `startsOn` today/future. It never creates payment or allocates money automatically.

**Transitions/data:** Payment UNVERIFIED → VERIFIED; funding derived UNFUNDED/PARTIALLY_FUNDED/FULLY_FUNDED; membership absent/pending → ACTIVE persistence with derived expiry (and N scheduled/lifecycle views). Purchase and acceptance facts remain insert-only for runtime. There is no finance-event/usage posting, email confirmation, or job triggered here. Successful retries return original identifiers or activation evidence even if later state changes. Audit failure rolls back the mutation and retry claim. Different-key repeated acceptance is rejected by Client/version/type partial uniqueness. Renegotiation/repeat renewal policy is not solved by generating another key.

```mermaid
flowchart TD
    Offer[Current issued public version] --> Accept[Admin acceptance + frozen agreement]
    Accept --> Paid[Positive-price Purchase]
    Accept --> Free[SAR 0 Purchase + pending Membership]
    Record[Receipt recorded UNVERIFIED] --> Verify[Admin verification]
    Verify --> Allocate[Explicit same-Client allocation]
    Paid --> Funding[Purchase funding read]
    Allocate --> Funding
    Funding --> Approval[Independent Admin activation]
    Free --> Approval
    Approval --> Membership[Validity + initial allowance + immutable audit]
    Membership --> Booking[Exact-Membership booking]
```

### 8.4 Schedule and manage participant bookings (C/M/N)

Admin configures duration, nonnegative post-session buffer and group capacity per active type. Individual capacity is one. Admin selects active verified Coach/profile and explicit-offset future start. ScheduledSession snapshots end, buffer and capacity. PostgreSQL GiST exclusion denies overlap of the same Coach's noncancelled half-open `[start,end+buffer)` intervals. Adjacent intervals can touch. Revisions protect edit/cancel; ordinary edits/cancellations stop once service starts. Changes to type defaults affect new sessions only.

Admin opens `/bookings` (or its link from Scheduling), chooses a scheduled session, searches Clients, and chooses the exact eligible membership. Creation locks Membership then ScheduledSession, samples DB time after waiting, checks a future uncancelled session, ownership, ACTIVE/valid membership for the whole half-open service interval, frozen type eligibility, capacity and session-package headroom. It creates PENDING. Pending records hold **no seat or commitment**, despite being rejected if currently full.

Approval reacquires/rechecks the same locks and latest state and changes only PENDING → CONFIRMED. Confirmation consumes a seat and commitment headroom, with no membership allowance mutation, finance effect, or attendance debit. Reject requires a reason; cancel allows pending or confirmed with reason. Rejected/cancelled records persist; a new active booking can subsequently be created if eligible. Confirmations from past sessions continue counting against a session membership until that booking or scheduled session is cancelled. This is the pre-ledger commitment model, not remaining consumed units.

Session cancellation preserves booking statuses but removes their occupancy/commitments and blocks approval. Moving a session preserves confirmed seats; `requiresReview` highlights coverage mismatch. A pending booking is checked against the moved session at approval. No automatic move request, replacement hold, client overlap/weekly limit, unavailability approval, waitlist or participant reschedule workflow exists.

**Concurrency/failure:** final seat and final membership headroom are serialized; duplicate active Client/session is constrained by partial uniqueness. A failed/stale approval leaves PENDING. Audit errors roll back status/retry together. Retry same input/key after a transient timeout; refresh on a business conflict. No notification is sent.

```mermaid
stateDiagram-v2
    [*] --> PENDING: Admin-assisted creation
    PENDING --> CONFIRMED: Admin approval + fresh checks
    PENDING --> REJECTED: Admin reason
    PENDING --> CANCELLED: Admin reason
    CONFIRMED --> CANCELLED: Admin reason
    REJECTED --> [*]
    CANCELLED --> [*]
```

### 8.5 Attendance submission, Admin return and Coach reaffirmation (M/N only)

The assigned Coach opens their session/roster; Admin can inspect but cannot submit as Coach. An uncancelled confirmed participant, matching expected schedule/participant revision, time at/after scheduled start, and programmatic `attendanceCaptureForTesting:true` are required for writes. `loadConfig` does not expose an environment switch for this test gate. Normal startup therefore leaves capture closed, including on N.

Initial submission accepts only ATTENDED and an explicit participant list. Under session lock, it snapshots served Coach/start/type once, creates participant links and immutable revision 1, and audits each entry atomically. No email, unit deduction, verification or service-held result occurs.

Admin can return the latest pending revision with mandatory reason and exact expected revisions. One immutable review decision belongs to that revision. Coach reads the exact return and explicitly reaffirms ATTENDED with `reviewedReturnId`; this appends revision +1 and returns the participant to Pending Review. It is not an editable correction form or an alternative outcome. Stale return/schedule/revision, cancelled booking/session, wrong Coach or no longer confirmed participant blocks transitions. Existing evidence remains readable within current/served scope. Audit failure rolls back the whole command.

**Important:** O-09-A–G and ledger approval remain unresolved. Proposed 24-hour/48-hour deadlines in an owner brief are not runtime policy. There is no Admin verification endpoint, accepted-charge record, EntitlementEntry, or attendance-driven debit. Read [M attendance implementation](https://github.com/Strength-studio/strength-studio-backend/blob/1fb9c220a4f234f3eb21d87019376b95b7635c7a/docs/milestone-3-attendance-return-reaffirmation.md) before changing the gate.

### 8.6 Invite, verify email and set credentials (N only)

Admin creates a fixed-role Client invitation, or fixed-role Staff/Coach invitation through Team. Current Admin/user.manage authority and strict DTOs prevent caller-chosen Admin creation or grants. SQL functions create identity + matching profile + onboarding case; no password/session/purchase is created. The initial manual SETUP link is disclosed once. Same-key replay returns stable IDs/status/expiry without redisclosing the capability. Lost initial disclosure requires explicit reasoned reissue, not a debug reveal route.

The recipient explicitly accepts the SETUP proof (24 hours, single-use), which moves the account to PENDING_VERIFICATION and queues a separately encrypted EMAIL proof. Email proof (24 hours) records ownership and issues a separate 15-minute PASSWORD authorization. The browser stores password authority in a Secure HttpOnly cookie with a nonsecret per-tab flow ID. Only completing password setup (12–256 characters, bounded Argon2 hashing) makes the intended identity ACTIVE. Email verification alone is insufficient; password setup creates no automatic sign-in.

Reissue/revoke commands require expected onboarding revision, Admin authority, reason and key. Replacement cooldown is 60 seconds; `canReplace` caps five replacement challenges per recipient/purpose in the preceding hour (initial issuance is not a replacement). Duplicate identities are not linked/overwritten or repaired; public acknowledgements are neutral. Wrong-purpose, expired, revoked, consumed, superseded or disabled states fail generically. Proof consumption/password writes/audit are atomic and defensively checked by narrow SQL functions. Separate proof stages mean a lost password-authority response needs a supported fresh-proof path, not reusable email verification.

N has encrypted delivery intent, leases, retries and fake transport integration. It has **no real sender or scheduled dispatcher**: a user cannot be promised a working production email journey merely because the page exists. Private acceptance harnesses are operator/test tools, not product inboxes.

### 8.7 Registration, account recovery and Team relationships (N only)

Admin can enable self-registration through versioned policy with expected revision and reason; default is closed. Starts/resends serialize with closure. Closing blocks new starts/resends while already issued valid email/password proofs can finish (M1-D01). Public registration always creates only a Client, acknowledges neutrally and never changes an existing cross-role identity. Admin invitations are independent of public rollout.

Recovery is for verified ACTIVE Client/Admin accounts with an existing password. All public requests acknowledge neutrally, including missing/disabled/unfinished/unsupported accounts. An eligible request queues encrypted proof with 30-minute TTL, 60-second cooldown and five/hour ceiling. Completion atomically consumes/invalidate proofs, replaces password, revokes all sessions, and audits; sockets invalidate after commit. Audit failure retains prior password/sessions and leaves retryable proof state. No recovery creates a session, changes email/role, enables a disabled account, provisions the first Admin or supports Staff/Coach recovery.

Admin manages Staff/Coach names and the five effective Staff grants in Team. Explicit assignments require active verified Client and Coach with profiles, reason and key. Several Coaches may be current for one Client; a partial unique index permits only one current record per particular pair. Ending one relationship is reasoned and permanent; a later relationship creates a new row. Disabling an account does not silently rewrite relationships. Coach sees only their own current Client IDs/names. These relationships do not assign a session Coach, grant booking rights, or require a paid membership (M1-D02).

### 8.8 Membership lifecycle and confirmed-booking safeguards (N only)

Admin uses Memberships queues/detail/history and exact lifecycle revision. Each write requires reason, key and current Admin `membership.manage`. Original activation/validity/allowance persist; lifecycle event records freeze command results for replay.

| Operation | Preconditions and transition | Database effect / failure recovery |
|---|---|---|
| Future activation | Active eligible Client and accepted purchase; optional valid `startsOn` today/future | Preserves approval time; persists ACTIVE with future validFrom; derived SCHEDULED prevents early use |
| Extend | Activated, not terminated; new date later than effective expiry and not past | Changes `effectiveValidThrough`, increments lifecycle revision, appends event; may restore expired validity prospectively; grants no units |
| Suspend | Activated, not terminated; start today/future within validity; optional later resume; no competing current/future suspension | Adds retained half-open date interval and current projection; validity keeps running |
| Resume | Effective open-ended suspension, within usable validity | Closes interval at current Riyadh date; no extension; automatic end-dated resumption is derived from dates, not a worker |
| Terminate | Effective ACTIVE or SUSPENDED before expiry | Sets terminal timestamp/event; never refunds/cancels purchase/returns sessions or automatically cancels bookings |

Before suspend/terminate, lock Membership then affected sessions and inspect upcoming/in-progress CONFIRMED bookings on noncancelled sessions. If the proposed change invalidates any, return `CONFIRMED_BOOKINGS_REQUIRE_DECISION` and commit nothing. Admin follows explicit booking links, makes independent booking decisions, then intentionally retries lifecycle with current state (M1-D03). Pending approvals recheck lifecycle coverage later. Past suspension intervals remain relevant to covered service. Expiry/termination override resumption; history cannot be reopened or rewritten. Refund and financial/service adjustment policies remain separate.

## 9. System architecture

### Actual executable architecture

```mermaid
flowchart LR
    Browser[Browser] --> UI[Next.js App Router pages and client workspaces]
    UI --> BFF[Same-origin session handlers and finite API relay]
    BFF -->|Bearer over HTTP locally, HTTPS intended| API[NestJS modular monolith]
    API --> Guard[Current session/action/resource checks]
    Guard --> Domain[Catalog / Clients / Purchases / Payments / Scheduling / Bookings]
    Domain --> Command[Commands + database transaction + audit + retry outcome]
    Command --> PG[(PostgreSQL)]
    API -->|Auth tickets and revocation| Socket[Socket.IO on same HTTP server]
    Browser -.->|Direct ticket-authenticated connection supported| Socket
    Later[Additional M/N modules] --> Domain
    Later --> A[Attendance M; Onboarding / Accounts / Membership lifecycle N]
    A --> PG
    A --> Delivery[Encrypted proof-delivery persistence N]
    Delivery -.->|Explicit caller-supplied transport; no default sender| Fake[Isolated fake transport]
```

This is a **modular monolith**, not microservices or separate domain/application/infrastructure projects. Domain folders group controller/DTO/service files; the one `createApp` DI composition registers them. Services use Prisma/SQL directly through `Database`; there is no repository abstraction, mediator, message broker, GraphQL, CQRS framework, or separate business worker today. Next.js server code calls NestJS; it does not connect to PostgreSQL. Flutter/Redis/SMTP/Nginx/Vercel appear in the target architecture, not this executable graph.

### Transaction and data flow

`Commands.run` validates a 1–128 character `[A-Za-z0-9._-]` key, computes SHA-256 of JSON command args, enters a short READ COMMITTED transaction, locks current actor/session (and optional target identities), and authorizes. It inserts/claims `(actor,operation,key)`; duplicate insertion waits on PostgreSQL uniqueness. It rechecks current authority and optional resource scope on both new and replay paths. Matching completed outcomes replay for 24 hours; changed input or expired key conflicts; an incomplete committed result is not accepted. Audit and success record share the domain transaction. Successful replay itself does not duplicate domain audit.

`Database.command` sets lock timeout 2 seconds and statement timeout 4 seconds; Prisma maxWait 3 seconds and transaction timeout 8 seconds. It makes at most two attempts on recognized transient Prisma/PostgreSQL lock/serialization/timeout errors, then returns 503 `RETRY_TRANSACTION`. Cross-row validations use explicit locks plus fresh statements. `databaseTime()` uses `clock_timestamp()` so lock waiting does not preserve a stale transaction-start time. Idempotency records have an expiry index but no cleanup job; automatic cleanup/retention is not implemented.

Lock details vary by domain: identity locks sort User/Session IDs; catalog locks parent before draft/type rows; allocation locks Payment then Purchase on M; activation locks Purchase then Membership; booking locks Membership then Session; attendance serializes by Session; N lifecycle uses Membership then affected Sessions. [Shared business transaction contract](business-rules.md#shared-command-transaction) gives the broader intended order. Do not assume every future entity/lock in that contract exists or that arbitrary cross-domain lock composition is already safe.

### Strengths, limits and improvement points

Strengths supported by implementation/tests: strict DTOs and response projection, current authorization through writes/replays, explicit business decisions, SQL-level immutability/privileges, group-seat and Coach-overlap race controls, traceable migration/backfill history, and no browser-visible bearer/refresh tokens.

Limits: one API process and in-memory throttle/revocation emitter; no cross-process invalidation adapter; no typed generated frontend/mobile clients; much of the contract lives in hand-maintained DTOs/projections; a large Foundation integration file with shared fixtures/rate counters; broad planning docs mixed with later delivery records; partial commercial/lifecycle policies. N's proof delivery is narrower than general reliable notifications and requires operational scheduling/provider work. Improvements should address measured gaps without introducing service decomposition for its own sake (AD-01).

## 10. Technology stack

Versions below are exact manifest declarations unless noted. A dependency being installed does not establish a configured external service.

| Technology | Version | Purpose / location | Notes |
|---|---|---|---|
| Node.js | `>=20.19.0`; CI major `22` | Runtime/root manifest and workflow | Fresh handover run used 20.19.5; historical N evidence used 22.23.5; CI patch floats |
| pnpm | `10.34.9` | Workspace/packageManager | Host default was 11.25.0; checks explicitly used pinned pnpm via npm exec |
| TypeScript | `5.9.3` | Both app devDependencies | Backend ES2022/CommonJS/decorator metadata; frontend strict bundler/noEmit |
| NestJS common/core/platform-express | `11.2.8` each | Backend application/DI/HTTP | One Express-based app |
| Express / types | `5.2.1` / `5.0.6` | Backend transport/TS | 16 KiB JSON body limit |
| NestJS JWT | `11.0.2` | Session signing/verification | HS256; fixed issuer/audience |
| NestJS Swagger | `11.4.8` | Offline OpenAPI metadata generation | No Swagger UI route is installed by `main.ts` |
| NestJS throttler | `6.5.0` | Global and auth request rate limits | In-memory; not a distributed limiter |
| Prisma CLI/client | `6.19.3` each | Backend schema/generated client/migrations | SQL supplements ORM models |
| PostgreSQL | Compose `17.10-bookworm` | Local durable database | Not running in handover environment; no production DB version verified |
| `btree_gist` | PostgreSQL extension; no separately pinned version | Scheduling migration | Required for Coach/range exclusion |
| `@node-rs/argon2` | `2.2.2` | Password hashing | Argon2id, 19 MiB memory, 2 iterations, parallelism 1 |
| `class-validator` | `0.14.3` | DTO validation | Global forbid unknown fields |
| `class-transformer` | `0.5.1` | DTO/query conversion | Some inputs explicitly trim/normalize |
| Helmet | `8.1.0` | API security headers | Separate Next.js/reverse-proxy hardening still needs review |
| `reflect-metadata` | `0.2.2` | Nest/decorator runtime | Imported at app entry |
| RxJS | `7.8.2` | NestJS runtime dependency | No separate reactive application architecture inferred |
| Socket.IO / test client | `4.8.3` each | Authenticated realtime connections | No domain delivery/notification feed implemented |
| Next.js | `16.4.5` | Dashboard App Router/build | Turbopack used by fresh build |
| React / React DOM | `19.3.1` each | Dashboard UI | Local hooks/state; no Redux/query/form framework |
| React / React DOM TS types | `19.2.17` / `19.2.3` | Dashboard compile | Manifest pins |
| Node TS types | `20.19.37` | Both apps | Types pin does not pin runtime |
| CSS and inline SVG | Repository-owned | `globals.css`, catalog UI icons | No Tailwind/UI component library or remote font dependency |
| Node test runner/assert | Runtime built-in | `*.unit.test.cjs`, `*.integration.test.cjs` | No Jest/Vitest/Playwright dependency |
| Chrome/Chromium + CDP/WebSocket | Local executable, version not pinned | Dashboard `test/chrome.cjs` | Path supplied by `STUDIO_TEST_CHROME`; Node 20 browser harness needs experimental WebSocket flag |
| GitHub Actions | checkout@v4, pnpm/action-setup@v4, setup-node@v4 | `.github/workflows/foundation.yml` | Build/test/OpenAPI; no deployment |
| Docker Compose | v2 prerequisite, no exact version | `compose.dev.yml` | Database only; Docker absent in this inspection host |
| Dependency overrides | multer `2.5.0`; deepmerge-ts `8.0.0` | `pnpm-workspace.yaml` | Scoped overrides for Nest platform/Prisma config; original rationale not separately recorded |
| Flutter | No SDK/application pin | Mobile README | Planned interface, not installed app requirement |
| Redis/BullMQ | No application dependency/version | Architecture proposals | No runtime service/worker or config |
| Hostinger SMTP / KVM1, Vercel, Nginx | No deployed version/config verified | Intended architecture | Provider direction, not proof of purchased/configured assets |
| Node crypto / AES-256-GCM | Runtime built-in, N only | Onboarding/recovery security | Encrypted proof delivery with independently supplied key |

No AI API/inference dependency, external accounting integration, mobile push provider, analytics SDK, or production error-monitoring service was found. Request logging is custom structured stdout with redaction by omission.

## 11. Database architecture and migrations

### Actual C schema

PostgreSQL public schema contains the 22 Prisma models below. UUID identity defaults generally use `gen_random_uuid()`; profile PKs are User IDs, join tables use compound keys. `createdAt` normally maps to `timestamptz(6)`; membership validity is SQL `date`. Money is `numeric(19,4)` in storage with validated two-fractional-digit SAR input/output and limit below 10^15. Never calculate money using JavaScript floats. Application-role immutability is enforced through column privileges and selected triggers, not a universal event-sourcing layer.

| Model / actual table | Purpose and important fields | Keys / relationships / invariants |
|---|---|---|
| User / `app_user` | normalizedEmail, role, accountState, passwordHash?, emailVerifiedAt?, createdAt | UUID PK, unique normalized email; profile/session/token/grant/audit actors; runtime cannot generally insert credentials/identity |
| ClientProfile / `client_profile` | userId, displayName, createdAt | PK/FK User; Purchase/Payment/Booking owner; actual role compatibility checked by application |
| CoachProfile / `coach_profile` | userId, displayName, createdAt | PK/FK User; ScheduledSession Coach; role/active/verified eligibility checked by service |
| StaffGrant / `staff_grant` | staffUserId, permission, changedById, revokedAt? | Unique Staff+permission, actor FK/index; current grants filtered `revokedAt:null`; history of changes is audit |
| AuthSession / `auth_session` | userId, expiresAt, revokedAt? | Unique `(id,userId)` supports scoped token FK; user/revoked/expiry index |
| AuthToken / `auth_token` | userId, sessionId?, purpose, digest, expiresAt, consumedAt? | Unique digest; composite session/user FK; REFRESH/SOCKET require session, INVITE/VERIFY_EMAIL/PASSWORD_RESET are sessionless |
| StudioSettings / `studio_settings` | singletonKey=`studio`, activePolicyId? | Exactly named singleton; active policy composite FK belongs to same Studio |
| PolicyRevision / `policy_revision` | studioId, version, effectiveAt, approvedById, timezone, currency, rules JSON | Unique studio/version and id/studio; runtime append-only; initial active policy is null, not a seeded SAR policy |
| AuditLog / `audit_log` | actorId?, action, targetType/id, requestId?, reason?, redactedDetails JSON | Runtime SELECT/INSERT only; target/time, actor, request indexes; targetId is typed reference, not universal FK |
| IdempotencyKey / `idempotency_key` | actor, operation, key, requestDigest, expiresAt, resultStatus?, resultReference? | Unique actor/operation/key; only success 2xx or uncommitted null claim; expiry index; no cleanup daemon |
| Package / `package` | code, archivedAt? | Unique normalized code; terminal archival trigger; no private-owner field |
| PackageVersion / `package_version` | parent/base/version, name/description, price/SAR, kind, validityDays, sessionAllowance?, draftRevision, publishedAt?, supersededAt? | Unique parent/version and parent/id; same-parent base FK; partial unique current issued; SQL guards issued immutability and valid allowance/terms |
| SessionType / `session_type` | code, name, INDIVIDUAL/GROUP, archivedAt? | Unique code, terminal archive; historical eligibility retained |
| PackageVersionSessionType / `package_version_session_type` | packageVersionId, sessionTypeId | Compound PK, restrictive FKs, type index; issued eligibility immutable |
| Purchase / `purchase` | Client, exact version, type, acceptedBy/At, immutable terms JSON | Partial unique Client/version for each purchase type; insert-only runtime; one acceptance/optional membership; no PurchaseItem/Installment |
| PurchaseAcceptance / `complimentary_acceptance` | purchaseId, agreementMethod, agreementEvidence, purpose | Unique Purchase FK; actual legacy name supports paid AND free agreements; nonblank evidence/purpose checks |
| Membership / `membership` | purchaseId, status, activatedAt?, validFrom/Through?, initialSessionAllowance? | Unique Purchase, restrictive FK; pending/active shape check; only two persisted status enum values in C/M |
| Payment / `payment` | intakeId, Client, recorder, amount/SAR, method, status, received/created, reference/evidence?, verifier/time? | Unique global intake; immutable receipt columns; only UNVERIFIED→VERIFIED update; positive/precision/time/verification shape checks |
| PaymentAllocation / `payment_allocation` | Payment, Purchase, amount/SAR, allocatedBy, createdAt | Restrictive FKs/indexes, insert-only runtime; trigger locks Payment in READ COMMITTED, rechecks verification/Client/sum and stamps currency/time |
| SchedulingSettings / `scheduling_settings` | sessionTypeId, durationMinutes, bufferMinutes, groupCapacity? | PK/FK type; positive duration/capacity/nonnegative buffer; individual/group consistency also service-enforced |
| ScheduledSession / `scheduled_session` | type, Coach, start/end, frozen buffer/capacity, revision, updatedAt, cancellation time/reason | Restrictive FKs; finite positive interval/capacity/revision; GiST noncancelled Coach range exclusion; start/id and Coach/start indexes |
| Booking / `booking` | Client, ScheduledSession, Membership, PENDING/CONFIRMED/REJECTED/CANCELLED, timestamps | Partial unique active Client/session; immutable routing IDs via column grants; membership/status and session/status/history indexes; same-owner eligibility and aggregate capacity enforced in service |

`commission_private` exists with access revoked from PUBLIC and ordinary API/reporting/worker roles and restricted default table privileges. It has no implemented commission tables or private runtime connection in C/M/N. The migrator owns objects; do not confuse its powers with runtime protections. Most referenced records use restrictive deletion; there is no global `deletedAt` mechanism. Packages/types archive, grants/sessions revoke, bookings cancel, and N relationships/lifecycle retain terminal history.

```mermaid
erDiagram
    USER ||--o| CLIENT_PROFILE : profile
    USER ||--o| COACH_PROFILE : profile
    USER ||--o{ STAFF_GRANT : receives
    USER ||--o{ AUTH_SESSION : owns
    AUTH_SESSION ||--o{ AUTH_TOKEN : session_credentials
    STUDIO_SETTINGS ||--o{ POLICY_REVISION : revisions
    PACKAGE ||--o{ PACKAGE_VERSION : versions
    PACKAGE_VERSION ||--o{ PACKAGE_VERSION_SESSION_TYPE : eligibility
    SESSION_TYPE ||--o{ PACKAGE_VERSION_SESSION_TYPE : eligible_type
    CLIENT_PROFILE ||--o{ PURCHASE : agrees
    PACKAGE_VERSION ||--o{ PURCHASE : snapshots
    PURCHASE ||--o| PURCHASE_ACCEPTANCE : evidence
    PURCHASE ||--o| MEMBERSHIP : service
    CLIENT_PROFILE ||--o{ PAYMENT : receipts
    PAYMENT ||--o{ PAYMENT_ALLOCATION : funds
    PURCHASE ||--o{ PAYMENT_ALLOCATION : receives
    SESSION_TYPE ||--o| SCHEDULING_SETTINGS : defaults
    SESSION_TYPE ||--o{ SCHEDULED_SESSION : schedules
    COACH_PROFILE ||--o{ SCHEDULED_SESSION : assigned
    SCHEDULED_SESSION ||--o{ BOOKING : participants
    CLIENT_PROFILE ||--o{ BOOKING : holds
    MEMBERSHIP ||--o{ BOOKING : covers
    USER ||--o{ AUDIT_LOG : actor
    USER ||--o{ IDEMPOTENCY_KEY : command_scope
```

This diagram is the implemented core. Audit/reference/actor edges and same-parent version links are abbreviated; SQL/schema remain authoritative. The much larger [domain model](domain-model.md) and [data dictionary](data-dictionary.md) describe a proposed target, not additional live tables.

### Additional M and N persistence

| Baseline / model | Actual design and fields | Invariants / risks |
|---|---|---|
| M `SessionAttendance` / `session_attendance` | PK scheduledSessionId; servedCoachId, servedStartsAt, servedSessionTypeId | Frozen service attribution; one per session; not a verification |
| M `AttendanceParticipant` / `attendance_participant` | PK bookingId, scheduledSessionId | Links participant to served session; restrictive history |
| M `AttendanceRevision` / `attendance_revision` | UUID, bookingId, revision, outcome ATTENDED, submittedById/At | Unique participant/revision; append-only; no accepted charge |
| M `AttendanceReviewDecision` / `attendance_review_decision` | UUID, unique revisionId, Admin, RETURNED, reason, decidedAt | One return per revision; retained evidence; no verification row |
| M Client profile maintenance | Adds audit enum and profile-name UPDATE privilege | No new model; profile/email/role ownership preserved |
| N `ClientOnboarding` / `client_onboarding` | User PK, creator/origin provenance, revision, created/completed/revoked timestamps; verified timestamp stays on User | Name is historical: also used by Team onboarding; no automatic identity repair |
| N `OnboardingChallenge` / `onboarding_challenge` | UUID, User/case revision, SETUP/EMAIL/PASSWORD purpose, digest, TTL, consume/revoke timestamps | Unique digest; purpose/state/expiry guards and narrow security-definer credential functions |
| N `OnboardingDelivery` / `onboarding_delivery` | Challenge unique FK, ciphertext, attempts, available/lease/accepted/failed timestamps | Encrypted temporary proof copy, fenced lease, bounded attempts; not general notification outbox |
| N `StaffProfile` / `staff_profile` | User PK, displayName | Matching fixed-role profile; Staff still start with zero grants |
| N `ClientCoachAssignment` / `client_coach_assignment` | UUID, Client/Coach, assignedBy/time/reason, endedBy/time/reason? | Partial unique current pair; independently retained closures, nullable closure-shape checks and restrictive FKs |
| N `RecoveryDelivery` / `recovery_delivery` | Unique AuthToken FK, ciphertext, attempts, availability/lease/terminal timestamps | Uses sessionless PASSWORD_RESET token; separate proof purpose and revocation |
| N `MembershipLifecycleEvent` / `membership_lifecycle_event` | Membership, revision, EXTEND/SUSPEND/RESUME/TERMINATE, actor, reason, frozen result JSON | Unique Membership/revision; runtime insert-only and immutable replay outcome |
| N `MembershipSuspension` / `membership_suspension` | Membership, startsOn, resumeOn? | One open interval per membership; can close once, cannot reopen/rewrite prior interval |
| N Membership fields | effectiveValidThrough?, lifecycleRevision, suspendedFrom?, resumeOn?, terminatedAt? | Original activation/expiry/allowance protected once active; terminal state cannot change; future start >= approval Riyadh date |

Source: [M schema](https://github.com/Strength-studio/strength-studio-backend/blob/1fb9c220a4f234f3eb21d87019376b95b7635c7a/apps/backend/prisma/schema.prisma), [N schema](https://github.com/Strength-studio/strength-studio-backend/blob/e1bd6b48a55e5e61259a9c924a2ef0227f9f684b/apps/backend/prisma/schema.prisma). These additions were source-inspected; they were not migrated into the shared local database by this investigation.

### Ordered migration inventory

All entries are additive history to preserve, not files to regenerate from the final Prisma schema.

| Migration directory | Available | Purpose / compatibility |
|---|---|---|
| `20261104000100_foundation` | C/M/N | Identity, settings, audit, retry outcomes, ordinary grants and private schema denial |
| `20261110000100_public_catalog` | C/M/N | Public catalog, issued-version/eligibility guards and partial current-version uniqueness |
| `20261112000100_complimentary_acceptance` | C/M/N | Original agreement table and pending membership |
| `20261112000200_purchase_records` | C/M/N | Backfills Purchase snapshots, reparents legacy acceptance/membership while preserving IDs |
| `20261112000300_complimentary_purchase_uniqueness` | C/M/N | Replaces broad uniqueness with complimentary-only partial index |
| `20261112000400_positive_price_purchase_type` | C/M/N | Adds enum value |
| `20261112000500_positive_price_purchase_uniqueness` | C/M/N | Separate committed enum boundary before paid partial index |
| `20261112000600_payment_recording` | C/M/N | Immutable receipt/intake persistence |
| `20261113000100_payment_verification` | C/M/N | Verification metadata/state guard and narrow column grants |
| `20261113000200_payment_allocation` | C/M/N | Immutable allocation and source-balance trigger |
| `20261114000100_membership_activation` | C/M/N | Activation facts/shape and narrow `lock_purchase_for_activation` function |
| `20261114000200_scheduling_foundation` | C/M/N | Defaults, sessions, btree_gist exclusion |
| `20261116000100_booking_management` | C/M/N | Booking history, active uniqueness and column-scoped writes |
| `20261117000100_attendance_submission` | M/N | Served snapshots, participant links and revisions |
| `20261123000100_attendance_return_reaffirmation` | M/N | Immutable return decisions and reaffirmation history |
| `20261127000100_client_profile_maintenance` | M/N | Profile-edit audit/privilege |
| `20261127000200_client_onboarding` | N | Invitation/proof/delivery and fixed-scope identity/credential functions |
| `20261129090000_m1_account_operations` | N | Staff profile, Team creation, relationships, registration/account operations |
| `20261129093000_m1_account_recovery` | N | Recovery delivery/credential completion function |
| `20261129100000_m1_membership_lifecycle` | N | Lifecycle projections/events/intervals, original-history protection and future activation |

**Initialization:** Compose first creates the ordinary roles; migrations then initialize schema and singleton StudioSettings. There is no automatic business fixture/user/catalog/policy seed. `seed:local` explicitly creates an ACTIVE verified Admin only in development on loopback database `strength_studio`; it refuses to overwrite. Tests create their own actor/catalog/session fixtures. No production seed/bootstrap is provided.

**Management commands:** `pnpm db:generate`; `pnpm db:migrate` uses Prisma `migrate deploy` with `MIGRATION_DATABASE_URL`; schema validation/status commands are in section 16. There is no supported down migration. Review future diffs in a disposable development database; a newly generated migration must preserve all hand-written constraints, scoped privileges, triggers, historical IDs and replay references. `prisma db push`, reset, history edits, or replacing migration directories are not safe upgrade procedures. Enum changes sometimes deliberately span commits/migrations because PostgreSQL requires a new enum label committed before using it in an index.

### Requirements/model/API discrepancies to preserve explicitly

- No `FinanceAccount`, `FinanceEvent`, CreditLot, Refund, Installment, PurchaseItem, general EntitlementEntry, CoachAvailability, CoachReservation, BookingChange, Notification or general OutboxEvent exists in C/M/N. N proof-specific delivery is a smaller exception, not the entire proposed delivery domain.
- C/M persist only membership PENDING_ACTIVATION/ACTIVE; EXPIRED is derived. N derives SCHEDULED/SUSPENDED/TERMINATED using dates/fields, without expanding that enum. API view enums and DB enum are intentionally different.
- Real payment methods are a fixed enum, not Admin-configurable records. Verification is spendable through allocation, despite older target policy separating final authorization.
- Purchase acceptance currently freezes one version into JSON, not an arbitrary multi-item/discount/installment agreement. Only SIGNED_AGREEMENT and VERBAL_AGREEMENT are implemented.
- Some history is immutable by runtime grants rather than a trigger protecting all possible database users. Direct migrator writes can bypass application assumptions; preserve role separation and test it.
- The source receipt cap is database-enforced, but M/N paid purchase cap is an application guard; privileged/direct runtime SQL deserves separate integrity review before wider finance enablement. C permits target overfunding and then rejects summary/activation.

## 12. API contracts and conventions

The [API appendix](PROJECT_HANDOVER_API.md) contains all 57 C operations, seven M additions, 26 N additions, replaced contracts, and 98 distinct schema versions across those snapshots. It is a readable handover index of the committed contracts, not a substitute for DTO/service validation. The generated [OpenAPI snapshot](../packages/api-contract/openapi.json) is the machine contract. `openapi.ts` constructs metadata offline; it does not connect to the DB or register a Swagger UI in the running API.

| Family | Important implemented routes relative to `/api/v1` | Contract / caveat |
|---|---|---|
| Health | GET `/health`, `/health/ready` | Public, unthrottled; process liveness vs actual PostgreSQL query |
| Identity | POST `/auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/socket-ticket`; GET `/me` | Credential mechanism differs by action; refresh/logout are public handlers with explicit credential validation |
| Accounts | GET `/users/:id`; POST `/users/:id/disable`; PUT `/staff-grants/:id/:permission` | Current actions, restrictive scope, idempotency on mutations |
| Studio | GET/PUT `/studio-settings` | Admin; immutable policy revision, timezone/currency validation; no full settings UI on C |
| Catalog | GET/POST `/packages`, management/version/audit/publish/archive routes; session-type routes | Authenticated read/manage scopes, optimistic concurrency and publication-specific Admin checks |
| Clients | GET `/clients`, `/clients/:id`, `/me/client-profile`; M PATCH `/clients/:id` | Strict filtered cursors; Admin-only displayName edit requires expected old name |
| Commercial | POST `/purchases/complimentary`, `/positive-price`; POST `/payments`, `/:id/verify`, `/:id/allocations` | Separate commands; payments not automatically tied to a Purchase until allocation |
| Purchase service | GET `/purchases/:id/funding`, `/:id/membership`; POST `/:id/activate-membership`; M GET `/:id/audit` | Admin funding/activation/audit, exact frozen terms and retry evidence |
| Scheduling | GET `/scheduling/settings`, `/coaches`, `/sessions`, `/my-sessions`; POST/PATCH/cancel `/sessions` | Admin writes; own Coach read; explicit-offset instants/window filters |
| Booking | GET/POST `/bookings`; GET `/clients/:id/booking-memberships`; POST approve/reject/cancel | Admin only; exact selected membership and scoped history |
| Attendance M | `/attendance/sessions/:id`, participant history, submit/return/reaffirm | Own Coach/Admin scopes; test-only mutation gate; no verify route |
| Onboarding N | Admin invite/status/reissue/revoke; public accept/verify/setup/resend | Replaces old policy stubs; fixed-role/account/proof rules |
| Operations N | registration policy, recovery, Team, Coach assignments | Neutral public starts; independent Admin/own-Coach contracts |
| Lifecycle N | GET `/memberships`, `/:id`, `/:id/confirmed-bookings`; POST `/:id/lifecycle/:kind` | Admin queues/history and reasoned revision-controlled changes |
| Legacy stubs | POST `/memberships/:id/activate`, `/activate-exception`; GET `/admin/commissions` | Admin passes authorization then gets 409 `WORKFLOW_NOT_ENABLED`; not enabled by purchase activation |

### Input, response and error rules

- Versioning is a fixed global `api/v1` prefix and OpenAPI `1`, not negotiated versions. Nest uses strict whitelist/forbidNonWhitelisted/transform. UUID route/query fields, conditional DTO validators, trimmed names/reasons, exact decimal strings and allowed enums are checked. Unknown properties must not silently become mass assignment.
- Response schemas are uneven: newer endpoints have explicit response DTOs; early catalog/settings/account methods return selected projections with incomplete Swagger metadata. Response projection is explicit in services/BFF, not automatically inferred from a Prisma model. Never expose a full User/Payment/JSON audit object to fill a metadata gap.
- API errors use `{code,requestId}`; request IDs are fresh UUIDs also in `X-Request-Id`. Validation details, stack traces, secrets and raw ORM errors are suppressed. Common outcomes: 400 invalid shape/key, 401 invalid/current-session failure, 403 disallowed action, 404 absent/out-of-scope resource, 409 state/revision/business conflict, 413 body too large, 429 rate limit/busy hash, 503 dependency/transient failure. Some response annotations omit actual errors; read service tests.
- Cursor lists return `items,nextCursor`, but cursor encoding/order is domain-specific. Catalog uses UUID or version-derived anchors (20 default/100 max); Clients use base64url UUID with createdAt/id descending (20/100); scheduling uses startsAt/id ascending and required `[from,until)` start window (50/100); booking newest-first history per session (50/100); attendance participants UUID ascending/revision history descending (50/100); purchase audit newest-first (50 max); N Team/assignments/lifecycle have their own scoped cursor contracts. Do not share a cursor between filters/scopes.
- No generic sorting, page numbers, search language, uploads, generated clients or arbitrary BFF proxy exists. Query/body constraints differ intentionally; consult the appendix and `*.dto.ts`/relay helpers before extending them.

### Safe command examples

These are illustrative payload shapes, not new functionality or real fixture credentials. Send them through the documented bearer API or authenticated same-origin relay, retaining one idempotency key for the same intent.

```json
{
  "clientId": "<Client UUID>",
  "scheduledSessionId": "<ScheduledSession UUID>",
  "membershipId": "<that Client's exact Membership UUID>"
}
```

This is `CreateBookingDto` for `POST /api/v1/bookings`; a successful 201 response is `{bookingId,status:"PENDING"}`. Approval is a separate `POST /bookings/:id/approve` with no body or `{}`, returning 204 after fresh eligibility/capacity checks. Reject/cancel takes `{reason:"..."}`. Purchase activation is `POST /purchases/:id/activate-membership`, not either legacy Membership stub. N `startsOn` is a date-only field; service starts remain offset instants.

## 13. Frontend architecture and extension guide

### Structure and rendering

[Root layout](../apps/dashboard/app/layout.tsx) imports global CSS and the early Client history guard. [Root page](../apps/dashboard/app/page.tsx) is a client component owning sign-in, restore/logout and account state. Admin/Staff see the catalog dashboard, which has its own panel state rather than a `/catalog` page. Dedicated Client pages use server components and cookie-backed API reads. Scheduling, booking and funding use protected server page shells with client workspaces. Route params/searchParams/cookies use Next's asynchronous APIs.

State lives in React hooks and domain helper types; there is no global store, form engine, interceptor or query cache. `lib/session.ts` is the server credential adapter. `lib/catalog.ts` provides shared browser `get`, `newWrite`, `write`, capability probes and error presentation. Domain `lib/*` files constrain paths, queries, response fields and errors. Protected pages verify backend authority, not merely navigation visibility.

| Screen / route | Components and purpose | Backend interactions | Availability / current verification |
|---|---|---|---|
| `/` | `Home`, `CatalogDashboard`, catalog actions/ui | Session handlers, me, package/type/manage/audit commands | C/M/N; build verified, no DB-backed browser run here |
| `/clients` | Server directory, filters/paging, loading/UI boundary | GET clients | C/M/N; N includes invite entry |
| `/clients/:id` | Server detail, status and dates; M `profile-editor` | GET detail; M PATCH name and POST account disable; N onboarding admin status/control | C read-only; M/N enhanced |
| `/purchase-funding` | Funding viewer + explicit activation form | GET funding/membership; POST activate; N purchase query prefill/future start | C/M/N; enter exact Purchase UUID in C |
| `/scheduling` | Schedule workspace/settings/Coach picker/edit/cancel | Scheduling settings, Coaches, session range and mutations | C/M/N; booking navigation; M attendance navigation |
| `/bookings` | Session selector, Client search, membership selection, decisions/history | Scheduling/Client reads, membership choices and booking commands | C/M/N, Admin only |
| `/attendance` | Roster, participant history, Admin return/Coach reaffirmation | Scoped attendance and own/session reads | M/N only; normal writes disabled |
| `/commercial` | Complete paid purchase/payment/verify/allocate/history workflow | Catalog/Client reads, acceptance, receipt/verify/allocate, purchase funding/audit | M paid; N adds complimentary mode |
| `/clients/new` | Admin invitation form and once-disclosed setup link | users/invite | N only; role/actor binding and draft privacy |
| `/setup`, `/verify-email`, `/setup-password` | `onboarding-flow` + public relay | Purpose-specific proof APIs; password capability cookie | N only; real email path not commissioned |
| `/register`, `/recover`, `/reset-password` | Public registration/recovery forms | Public policy, neutral starts, proof completion | N only; registration default closed |
| `/team` | Team workspace, role invitations/name/grants/account history and Client–Coach relationships | Team, grants, onboarding, assignments, registration setting | N only, Admin |
| `/memberships` | Operational queues/detail/history/lifecycle + confirmed booking links | Membership read/lifecycle/booking-review APIs | N only, Admin |
| `/profile` | `OwnWorkspace`, current Client name/email display | GET me/client-profile | N only, read-only |
| `/my-clients` | `OwnWorkspace`, paged current Coach relationships | Own coach-assignments | N only, Coach; no full Client record/finance |

Source for M-only UI: [M dashboard tree](https://github.com/Strength-studio/strength-studio-backend/tree/1fb9c220a4f234f3eb21d87019376b95b7635c7a/apps/dashboard/app). Source for N-only UI: [N dashboard tree](https://github.com/Strength-studio/strength-studio-backend/tree/e1bd6b48a55e5e61259a9c924a2ef0227f9f684b/apps/dashboard/app).

### Forms, presentation and privacy

The CSS design is dark navy with shared custom-property colors, panels, tables, inline SVG icons, dialogs, status badges and buttons. It uses responsive breakpoints around 1050/720/560 px, narrow-screen data-label table layouts, a 280 px minimum body width, focus styles and reduced-motion support. These are inspected CSS provisions, not an accessibility certification or new device/visual acceptance pass. There is no i18n catalog/RTL framework; C root is `lang="en"` and business times format Asia/Riyadh.

Forms combine HTML constraints with domain validation; server validation remains authoritative. Draft revisions/current-version IDs or expected names detect stale edits. Browser writes retain `newWrite`'s serialized body/key across uncertain retries; changing intent needs a new key. Errors map safe machine codes to notices, distinguish session expiry/forbidden/not found/service unavailable, and include loading/busy/empty states. Most notices are inline `role=status/alert`, not a general toast/inbox system. M/N commercial operations guard initial loading and stale async responses; new features should follow those guards rather than reuse obsolete C-only variants.

Client history privacy is intentionally early: the head script conceals BFCache snapshots on pagehide if the server workspace or hydration marker exists, and reloads restored documents. The layout-effect marker also handles retained Next router data. Sign-in/logout reload the document to discard prior account route state; sensitive links disable prefetch where appropriate. N workspaces additionally bind drafts to actor identity, revalidate on relevant browser lifecycle events, and conceal data when access changes. Preserve server-rendered-before-hydration, back/forward, restored session, account-switch and revoked-grant tests.

### How to add a page, component, form or API integration

1. Start on the accepted current baseline, not C by habit. Inspect a comparable page: `app/bookings/page.tsx` for an Admin protected server shell and `workspace.tsx` for stateful commands. For N account operations, inspect `operations/workspace.tsx` and the domain relay first.
2. Add a file-based `app/<route>/page.tsx`, load cookies server-side and obtain the authorized actor through the API. Render explicit unauthenticated/forbidden/service-error states. UI hiding is supplementary.
3. Add a focused client component alongside the page, reusing `catalog/ui.tsx`/global tokens and appropriate domain helper. Keep credentials and server-only environment imports out of client bundles. Do not store personal records/proofs/tokens in localStorage.
4. Add only the exact approved backend route/method to the finite relay. Validate UUIDs, duplicate/unknown queries and bounded JSON, enforce write Origin/CSRF/key, and explicitly project success/error fields. Update a separate service/helper module rather than creating an unrestricted pass-through.
5. Model the form after existing command intents: capture expected version/revision, build one payload/key, disable during loading/submission, show stale-state conflicts with reload/review, and preserve the same intent after a network uncertainty. Handle 204 without attempting JSON parsing.
6. For permission-controlled behavior, probe the real permitted read/action as established by `capability()` or the domain shell. Backend action and scope checks must exist first. Add navigation only after the route is intentionally supported.
7. Add meaningful affected API/relay/browser coverage, especially denied role, stale actor/draft, retry and history restoration. Run build and the relevant isolated test group; update OpenAPI and the handover availability matrix.

No mobile extension instructions are executable yet. A later authorized Flutter app should reuse canonical backend scope/eligibility, secure refresh storage and single-flight refresh; do not duplicate business policy in Dart or infer Client booking permissions from Admin endpoints.

## 14. Backend architecture and extension guide

### Implementation conventions

[main.ts](../apps/backend/src/main.ts) validates config and calls `startApp`. [app.ts](../apps/backend/src/app.ts) registers controllers/services dynamically in one Nest module; `CONFIG` is an injected symbol. Global guards apply throttle and access checks. Express request context supplies request IDs/no-store/redacted logging; Helmet and bounded JSON precede validation/error handling. Shutdown closes DB/realtime resources. Only Realtime is attached to the HTTP server; there is no worker/cron entry point.

Controllers bind exact routes, UUID pipes, DTOs, action decorators, success codes and Swagger metadata. Domain services own business transitions, scoped queries, locks and audit. `Database extends PrismaClient` provides transaction/retry; `Transaction` types thread into helper functions so validations and writes stay in one transaction. Mapping is explicit object construction/selects, not AutoMapper or entity serialization. Raw SQL uses tagged templates/`Prisma.sql`/parameterization; the few unsafe statements in tests interpolate internally generated disposable database names, not request input.

No repository layer, application bus, domain events broker, upload subsystem, third-party payment SDK, SMTP implementation, external AI service, or general error-reporting provider exists. N adds injected proof-delivery services with explicit transport interfaces. Finance history is insert-only facts/allocations; not every current projection has a complete event ledger. N account/credential creation uses narrow SECURITY DEFINER functions, fixed search paths and revoked PUBLIC execute, preserving denial of generic User insert/password updates.

### A practical existing feature trace: Booking

This example tells the next developer how a feature is wired without creating a new feature in this handover.

1. **Entity:** `Booking` in Prisma binds ClientProfile, ScheduledSession and Membership, immutable routing IDs, status and timestamps. It is not the proposed `BookingParticipant`/BookingChange hierarchy.
2. **DTO:** [booking.dto.ts](../apps/backend/src/bookings/booking.dto.ts) defines `CreateBookingDto`, `BookingReasonDto`, query and response contracts; exact UUIDs and bounded reasons are validated. No financial fields belong in the roster response.
3. **Authorization:** [booking.controller.ts](../apps/backend/src/bookings/booking.controller.ts) maps read/assist/approve/cancel actions to exact routes. `hasAction` keeps them Admin-only even if persisted Staff enums exist.
4. **Service:** [booking.service.ts](../apps/backend/src/bookings/booking.service.ts) normalizes IDs, uses `Commands.run`, locks Membership then Session, rechecks current authorization/ownership/time/capacity, writes status and appends safe audit. Failed checks cause rollback; same intent replays once. List/choices use RepeatableRead snapshots for consistent projections rather than the write helper.
5. **Composition:** Add controller/provider to `createApp`; this repository does not auto-discover a new feature folder. Avoid splitting the app into new service deployments for one feature.
6. **Migration:** [booking migration](../apps/backend/prisma/migrations/20261116000100_booking_management/migration.sql) adds restrictive references, active uniqueness, read/insert and status-only update rights. SQL plus service locks, not Prisma alone, enforce behavior.
7. **Tests:** Foundation integration covers denied roles, stale/post-lock time, wrong Client/Membership, full validity boundary, terminal transitions, same/different key replay, audit rollback, direct DB privileges, final seat/allowance races and historical migration upgrades. Relevant tests start around `booking creation requires a scheduled start strictly after the database time`; find by name rather than line number after edits.
8. **Frontend/contract:** `lib/bookings.ts`, finite relay, protected page/workspace, scheduling links, safe errors and response projections. Regenerate OpenAPI after building; update the appendix only after checking semantic changes.

For a future feature: first identify actor/action/resource, state/effect matrix, mutable projection vs immutable history, existing approved policy and required locks. Reuse `Commands.run` for retryable authenticated writes; new domain posting identities may need to survive HTTP idempotency expiry. For cross-resource operations, enumerate/sort lock targets before acquiring them and reread after lock waits. Do not perform provider sends, manual payouts, or a slow external operation inside the domain transaction. Add denial/rollback/concurrency/upgrade tests that prove the new invariant; do not replace established race assertions with sleeps or weakened controls.

## 15. Authentication, security and configuration

### Security model and technical defaults

| Concern | Actual implementation / limitation |
|---|---|
| Bearer | HS256 JWT; issuer `strength-studio`, audience `strength-studio-api`; subject User UUID, session UUID claim and expiry; 300 seconds maximum |
| Refresh | 32-byte random base64url opaque secret (43 characters), digest-only persistence; rotation with consumed-token replay revocation; seven-day absolute session, not rolling extension |
| Password | Argon2id salted digest, 19 MiB memory/2 iterations/parallelism 1; at most two concurrent login hashes; login accepts 1–256 chars, seed/N new-password flows enforce 12–256 |
| Current access | DB account state/verified flag/session/revocation/current role/current grants checked; protected writes/replays guard actor/session through transaction |
| Browser storage | `__Host-ss_access` and `__Host-ss_refresh`; Secure, HttpOnly, SameSite=Lax, Path `/`, no Domain; no browser-visible raw pair |
| CSRF | Refresh-bound HMAC with independent key plus exact Origin/Host on authenticated writes; login Origin checked; N public onboarding/recovery uses separate pre-auth nonce flow |
| Socket | Single-use 30-second ticket, exact allowed browser origin at handshake/upgrade; max 128 sockets/8 in-flight handshakes, 4 KiB messages, 5-second connection timeout; current access revalidation and revocation disconnect |
| Rate limits | Default 120/minute; login 12/minute, refresh 40/minute, logout 20/minute, initial stub/public proof routes typically 10/minute; per-route overrides inspected in source. In-memory state is not durable/distributed |
| CORS | REST does not enable broad credentialed CORS; browser REST is same-origin through Next.js. Socket.IO has explicit origin controls; native clients still require valid ticket |
| Input/transport | 16 KiB API JSON, 4 KiB BFF login; bounded relay JSON, strict DTOs, fixed outbound API origin/no redirect following/5-second fetch timeout; API headers timeout 8 s/request timeout 15 s |
| Logging | Structured request ID/method/status/duration only; URL, headers, bodies, query, credential and SQL parameter logs omitted; global exception filter suppresses raw details |
| Audit | Append-only runtime writes with safe selected metadata/reasons; generic target IDs aren't polymorphic FKs; do not put proofs/passwords/private commission data in operational audit |
| Onboarding/recovery N | Purpose-bound digest-only proof persistence, separately AES-256-GCM encrypted delivery copy with random nonce and source-ID authenticated data; no default sender. Setup links/proofs are capabilities, not ordinary public URLs |
| Production controls | TLS/reverse proxy/backup key custody/Admin bootstrap/MFA/support access/retention not established by local application controls. Mandatory Admin MFA is explicitly deferred, not accidentally implemented |

### Environment configuration reference

No private values are included. Start with `.env.example` in a fresh local clone; its database passwords are illustrative local fixtures and auth/CSRF values are deliberately invalid placeholders. N adds a distinct delivery key. Do not reuse example credentials or another developer's local file for production.

| Variable | Purpose / consumer | Required | Example format | Safe to commit? |
|---|---|---|---|---|
| `NODE_ENV` | Runtime/local seed/tests/cookie-origin policy | Development/test for seed/test; production for deployed runtime | `development`, `test`, `production` | Nonsecret value yes; actual `.env` no |
| `API_HOST` | API listen address; default loopback | Optional | `127.0.0.1` local | Nonsecret yes |
| `API_PORT` | Integer 1–65535; default 3000 | Optional | `3000` | Nonsecret yes |
| `DATABASE_URL` | Ordinary `studio_api` Prisma connection | Yes for API; schema generation may also inspect env | `postgresql://<runtime-user>:<secret>@127.0.0.1:<port>/strength_studio?schema=public&connection_limit=4` | No credentials/real connection strings |
| `MIGRATION_DATABASE_URL` | Prisma direct/migrator URL, seed and disposable test control | Yes for migration/seed/tests; not a runtime credential requirement | Separate local owner URL, same host/database for tests | No |
| `AUTH_SIGNING_KEY` | API JWT signing, validated hex | Yes | 64 hex characters from 32 random bytes | No |
| `DASHBOARD_ORIGIN` | Exact trusted origin for BFF/socket; N link origin | Required for usable browser flow; API config accepts omission | `http://localhost:3001` local; exact HTTPS origin outside local development | Public hostname yes; actual env not committed |
| `API_BASE_URL` | Next server's outbound API origin | Yes for BFF/pages | `http://127.0.0.1:3000` local; HTTPS origin, no userinfo/path | Public origin yes; no credentials |
| `DASHBOARD_CSRF_KEY` | Refresh-bound HMAC, distinct from signing key | Yes for browser session mutations | Independent 64-character hex secret | No |
| `POSTGRES_PORT` | Compose loopback mapping; default 5434 | Optional for Compose | `5434` | Nonsecret yes |
| `POSTGRES_PASSWORD` | Local Compose owner password | Required by Compose | Separate local password, keep private | No |
| `STUDIO_API_PASSWORD` | Local role-init runtime password | Required on fresh Compose initialization | Separate runtime password matching DATABASE_URL | No |
| `LOCAL_ADMIN_EMAIL` | Explicit development seed account | Seed only | Chosen `.example` local fixture email | Avoid committing personal address |
| `LOCAL_ADMIN_PASSWORD` | Explicit development seed credential, 12–256 chars | Seed only | Read securely from terminal, unset afterward | No |
| `ONBOARDING_DELIVERY_KEY` | N encrypted onboarding/recovery delivery | N config optional; usable flows require it and origin, else 503 | Distinct 64-character hex secret | No |
| `STUDIO_TEST_CHROME` | Optional dashboard Chrome/CDP executable | Required to execute browser cases | `/usr/bin/google-chrome` | Path nonsecret, machine-specific |
| `NEXT_TELEMETRY_DISABLED` | Build/CI telemetry preference | Optional; CI sets `1` | `1` | Yes |

`socketRecheckMs` and `attendanceCaptureForTesting` are programmatic configuration, **not environment variables** in `loadConfig`. Do not invent `ATTENDANCE_ENABLED` or set a production test bypass. No live SMTP/Redis/payment-provider/commission connection variables exist in the inspected implementation. N proof dispatch requires an explicit adapter supplied by a caller in code, not merely an environment key.

### Security risks and secret findings

The local `.env` was checked through a script that printed only loopback/database-role/permission booleans and port, not credential values. It is ignored/untracked and 0600; no tracked `.env` history was found. No production credential was identified in the inspected source/configuration examples. This is a bounded repository review, not an independent penetration test, dependency-vulnerability audit, or certification that every historical/private artifact is clean. Keep real proof links and test-run secret files out of documentation/logs/screenshots; some historical reports reference private artifacts that are absent here.

Material risks are operational incompleteness, unresolved finance semantics, dormant permissions accidentally activated, future direct-DB paths bypassing application guards, and treating fake email/test capture as production readiness. Inference: horizontal scaling would require coordinated invalidation/throttles and reviewed connection budgets. A generic row-level-security model is not implemented; service scopes and restricted database roles are the current boundary.

## 16. Development environment and commands

### Initial setup in a fresh clone

Select the reviewed baseline first (section 5). Use Node >=20.19 (Node 22 matches CI's major), pnpm **10.34.9**, Docker + Compose v2, and optionally Chrome. The handover host has Node 20.19.5 and Chrome but no Docker/PostgreSQL server. Existing `node_modules` were sufficient for build/unit checks. A frozen install command is verified from scripts/CI but was not rerun in this investigation; no dependency or lockfile changed.

```sh
git clone https://github.com/Strength-studio/strength-studio-backend.git
cd strength-studio-backend
git status --short --branch
git log -5 --oneline

# Fresh clone only: do not overwrite an existing private configuration.
cp .env.example .env
chmod 600 .env
```

Replace placeholder signing/CSRF keys with independently generated values from `openssl rand -hex 32` using a private editor; configure the separate local owner/runtime URLs and matching Compose passwords. On N also generate an independent delivery key. Do not print/share the configured file. Verify both URLs point to an intentionally disposable/local environment before running migration/test commands.

```sh
pnpm install --frozen-lockfile
docker compose -f compose.dev.yml up -d --wait
pnpm db:generate
pnpm db:migrate
pnpm build
```

If the global pnpm version differs, replace each `pnpm` invocation with:

```sh
npm exec --yes --package=pnpm@10.34.9 -- pnpm <arguments>
```

Compose binds PostgreSQL only to loopback at default 5434 and creates `strength_studio`. Its init script creates `studio_api` LOGIN and `studio_reporting`/`studio_worker` NOLOGIN and revokes PUBLIC CREATE on the public schema. It runs only on a fresh database volume. For an existing disposable PG17 server, provision equivalent roles with the reviewed role script first; blindly rerunning it on an initialized cluster raises existing-role errors. Do not solve migration privilege errors by running the API as the owner.

### Development and local Admin

```sh
# Terminal 1: starts compiled API; rebuild after TypeScript changes.
pnpm dev:api

# Terminal 2: local Next development server; wrapper loads root .env.
pnpm dev:dashboard

curl -fsS http://127.0.0.1:3000/api/v1/health
curl -fsS http://127.0.0.1:3000/api/v1/health/ready
```

API defaults to `127.0.0.1:3000`; dashboard listens at `127.0.0.1:3001`. Open **`http://localhost:3001`** when that is the configured `DASHBOARD_ORIGIN`: `localhost` vs `127.0.0.1` are different origins even if they reach the same service. Secure host cookies must be exercised in a supported local browser; the prescribed regression harness tests local loopback behavior explicitly. Do not weaken cookie flags as a shortcut.

Fresh local Admin fixture (requires compiled backend/migrated local DB):

```sh
export LOCAL_ADMIN_EMAIL=admin@studio.example
read -rsp 'Local Admin password (12–256 characters): ' LOCAL_ADMIN_PASSWORD
printf '\n'
export LOCAL_ADMIN_PASSWORD
pnpm seed:local
unset LOCAL_ADMIN_PASSWORD LOCAL_ADMIN_EMAIL
```

The seed uses `MIGRATION_DATABASE_URL`, NODE_ENV=development, loopback host and exact database name checks. It does not create Clients/Coaches/catalog/policies or overwrite an existing Admin. It is not a production bootstrap or migration instruction. On C/M missing Client/Coach fixture creation is not solved by a UI; N invitations provide the reviewed flow once explicit delivery is configured for testing.

### Testing, build and contract commands

```sh
pnpm db:generate
pnpm build
pnpm test:unit
pnpm test:integration
pnpm verify
pnpm openapi
git diff --exit-code -- packages/api-contract/openapi.json

# Load root environment explicitly for direct Prisma commands.
node --env-file=.env apps/backend/node_modules/prisma/build/index.js validate --schema apps/backend/prisma/schema.prisma
node --env-file=.env apps/backend/node_modules/prisma/build/index.js migrate status --schema apps/backend/prisma/schema.prisma
```

`verify` runs generate → both builds → unit → backend integration. C/M root integration command targets only Foundation file; N changes it to all backend `*.integration.test.cjs` with test concurrency 1. None includes dashboard integration/Chrome automatically. No lint script, coverage threshold, or `pnpm start` production orchestration is configured. `openapi` uses compiled JS: build after source changes before regenerating.

Dashboard tests require a **fully migrated disposable `strength_studio` template** matching the selected branch, owner CREATE/DROP/TEMPLATE privileges and no sessions connected to the template while cloning. They create randomly named copies, seed them and drop those copies. Do not stop unknown user services; arrange a task-owned test cluster/template instead.

```sh
# C/M dashboard HTTP cases plus browser cases if STUDIO_TEST_CHROME is supplied.
node --env-file=.env --test apps/dashboard/test/catalog.integration.test.cjs

# C/M bounded Chrome groups; use a fresh process per group to avoid shared throttle windows.
STUDIO_TEST_CHROME=/usr/bin/google-chrome node --experimental-websocket --env-file=.env --test \
  --test-name-pattern='Client browser history' apps/dashboard/test/catalog.integration.test.cjs
STUDIO_TEST_CHROME=/usr/bin/google-chrome node --experimental-websocket --env-file=.env --test \
  --test-name-pattern='Purchase funding viewer|Membership activation in Chrome' apps/dashboard/test/catalog.integration.test.cjs
STUDIO_TEST_CHROME=/usr/bin/google-chrome node --experimental-websocket --env-file=.env --test \
  --test-name-pattern='Scheduling in Chrome|Booking management in Chrome' apps/dashboard/test/catalog.integration.test.cjs

# N complete reported regression shape, with explicit private loopback test env.
node --env-file=<private-test-env> --test --test-concurrency=1 \
  apps/backend/test/*.unit.test.cjs apps/backend/test/*.integration.test.cjs
STUDIO_TEST_CHROME=/usr/bin/google-chrome node --env-file=<private-test-env> --experimental-websocket \
  --test --test-concurrency=1 apps/dashboard/test/catalog.integration.test.cjs \
  apps/dashboard/test/m1-operations.integration.test.cjs apps/dashboard/test/onboarding.integration.test.cjs
```

The last two commands describe N source/report conventions and cannot run on C because those files do not exist there. `<private-test-env>` is a placeholder path, not literal shell syntax to execute. Point it at a privately prepared loopback test environment.

N also preserves the operator-only `scripts/s2a-acceptance.cjs` harness. Its documented invocation is `node --env-file=<private-test-env> scripts/s2a-acceptance.cjs --data-directory <absolute-disposable-PostgreSQL-directory>`. It requires explicit IPv4 loopback, a non-default PostgreSQL port, an empty migrated template and an exact match to the server's actual data directory. It clones only its random run database, starts isolated services, and writes private credentials/fake inbox/run evidence outside Git. Operator `deliver` uses the fake adapter; `quit`/signals clean that run and remove capability-bearing fixture content. It is not an application email inbox, production fixture or public debug route. This handover did not execute it. Review its cleanup and target guards before any later acceptance session.

### Debugging and common environment issues

| Symptom | Likely confirmed boundary | Useful next check |
|---|---|---|
| `pnpm` version mismatch | Host can have pnpm 11 despite manifest 10.34.9 | Use exact npm-exec wrapper; do not rewrite lockfile |
| API health 200, readiness 503 | Process starts without usable DB | Verify loopback server/port/roles; do not infer schema readiness from liveness |
| Missing Prisma model/build type errors | Client not regenerated for selected branch | `pnpm db:generate` then build; do not share incompatible generated client across branches |
| Permission/extension migration errors | Required ordinary roles or migrator rights absent | Review fresh-volume role script and btree_gist prerequisite |
| Sign-in denied | Account must be ACTIVE, verified, with hash | Use explicit local fixture/approved N setup; do not patch account state/credentials to bypass a broken workflow |
| Browser Origin/CSRF failure | Host/origin/key mismatch or stale refresh-bound challenge | Match configured origin exactly; get current CSRF; keep cookie flags |
| `next dev` rejects forwarded env flag | Next forwards Node flags to its child | Use root `dev:dashboard` wrapper (`process.loadEnvFile`) |
| Dashboard clone reports template in use | Tests clone base database | Use isolated template with no connected app; do not terminate unrelated sessions |
| Browser tests skipped | Chrome variable absent | Supply executable; zero skipped tests matters when claiming browser verification |
| Throttling/test login failures | Shared in-process counters and fixtures | Follow isolated groups/concurrency guidance; never weaken app limits to pass tests |
| Onboarding unavailable/queued forever N | Missing delivery key/origin or no explicit dispatcher/transport | Validate private config and isolated fake adapter; no default real sender exists |

For backend debugging use Node's inspector only on loopback in a separate local session. There is no committed IDE launch profile or watch/reload task. Be cautious that raw ORM/debug console logging can defeat current secret redaction. Production build succeeds via `pnpm build`; there is **no verified deployment command** to provide.

## 17. Testing strategy and verification matrix

### Fresh results from this handover investigation

Execution used Node **20.19.5**, explicitly pinned pnpm **10.34.9**, installed pinned dependencies, and C source. No shared database was migrated and no user/account fixture was written. Checks ran against existing dependencies; install, Docker parity, full browser tests and new-branch suites were not executed here.

| Check | Exact result on 29 Nov |
|---|---|
| `pnpm db:generate` through pinned wrapper | PASS, Prisma client 6.19.3 generated |
| `pnpm build` | PASS: backend TypeScript and dashboard Next.js 16.4.5 build, all declared C routes emitted |
| `pnpm test:unit` | PASS: **10 tests, 0 failures, 0 skips** |
| Direct Prisma `validate` with root env | PASS: schema valid |
| `pnpm openapi` + `git diff --exit-code` for snapshot | PASS: regeneration unchanged |
| `pnpm test:integration` | Exit 1: **77 tests reported failed, 0 passed/0 skipped**, all blocked by shared setup hook unable to connect to configured loopback PostgreSQL. This is not 77 independently diagnosed application regressions |
| DB TCP preflight | `ECONNREFUSED` at `127.0.0.1:5434` |
| Prisma `migrate status` | Failed, schema-engine connection environment unavailable; no migration success claimed |
| Ephemeral API startup/liveness/readiness | PASS startup and GET health **200 `{status:ok}`**; readiness **503 `DATABASE_UNAVAILABLE`**; process then shut down |
| Dashboard runtime/browser workflows | Not executed; build only. Browser executable exists but database prerequisite is absent |
| Docker/Compose | Commands unavailable on this host; no container started |
| Source/GitHub inspection | Live remote M/N SHA matched local refs; PRs/issues/CI queried; branch/code/schema differences inspected |

`pnpm verify` was not presented as passed; its constituent integration stage is blocked. Build/unit passes do not prove sign-in/financial/booking correctness in this host. Ephemeral integration/migration logs were written under `/tmp/strength-studio-handover-*.log`; those are machine-local diagnostics, not required handover inputs or durable acceptance evidence.

### Existing coverage and independent evidence

| Feature | Unit coverage | Integration / browser coverage in repository | Fresh handover result |
|---|---|---|---|
| Password/config/role grants | Argon2, independent grants, legacy denial/config | Login states, current sessions, origin/CSRF, credential redaction | Units pass; route suite setup blocked |
| Refresh/logout/socket invalidation | Role helpers | Rotation/replay audit, socket single use/origin, immediate/fallback invalidation, revocation-vs-write locks | Inspected, not rerun successfully |
| Catalog | Role rules | Draft/publish/archive/stale revision, zero-price authority, eligibility SQL/history and UI/relay | Build/metadata only fresh |
| Client reads/privacy | Shared helpers only | Owner/role/filter/cursor/unknown fields; HTTP relay; before-hydration/BFCache/logout/switch/revocation Chrome cases | Source inspected; DB/browser not rerun |
| Purchase acceptance | Permission helpers | Frozen terms, exact version, duplicate same/different keys, archive race, audit rollback, historical backfill/replay | Source inspected; setup blocked |
| Payments/allocation/funding | Verify/allocate role helpers | Immutable receipt/intake, positive amount/time, wrong Client, source cap, normalized replay, DB insertion, concurrency, funding integrity/overfund handling | Units pass; setup blocked |
| Membership activation | Riyadh boundary/out-of-range units | Full/partial/unfunded/free cases; override validation; competing activation/allocation; audit rollback; Chrome stale funding | Calendar units pass; runtime not reverified |
| Scheduling/booking | Role helpers | GiST ranges/buffer, revisions, final seat/headroom races, exact ownership/whole validity, post-lock start, session edit/cancel race and migration upgrades | Setup blocked; source/SQL inspected |
| Attendance M/N | Additional role unit | Served attribution, roster/participants, return/reaffirmation/stale return/concurrency/history/direct privileges and Chrome | Not present C; later CI/report evidence only |
| M profile/commercial | Shared role units | Name optimistic edit/denials/replay and commercial complete journey/privacy/aborts | M CI success confirmed; suites not rerun here |
| N onboarding | Dedicated proof security units | Purpose/expiry/consume/revoke, audit rollback, delivery lease/retry, cross-tab flow and real Chrome acceptance cases | N source/report/CI inspected; no local run |
| N account/lifecycle | Dedicated lifecycle units | Registration closure race, recovery revoke/rollback, Team grant/history/scope, pair uniqueness, booking-vs-lifecycle races, migration history and Chrome | N source/report/CI inspected; no local run |
| Full refunds/credit/usage/mobile/production | None implemented | Target acceptance tests in planning docs, not executable feature coverage | Not verified / not implemented |

GitHub live status corroborated [main Foundation run 45918264569](https://github.com/Strength-studio/strength-studio-backend/actions/runs/45918264569) at M and both N head checks: [push 46207993701](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46207993701) and [PR 46207998270](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46207998270), all completed/success. The workflow runs backend verification and OpenAPI comparison, **not dashboard/browser integration or deployment**.

N's pinned [delivery tracker](https://github.com/Strength-studio/strength-studio-backend/blob/e1bd6b48a55e5e61259a9c924a2ef0227f9f684b/docs/milestone-1-business-operations.md) reports **154 backend tests** and **64 dashboard tests** passing with no failures/skips, builds/type checks, fresh and historical 20-migration validation, and a targeted final 10-account-case SQL check. These are reported prior-run results, not reproduced here. Its private raw log directory is not present in this local handover environment. N acceptance docs record human H01–H10 and S01–S11 PASS, S11 qualified; optional X01–X05 incomplete; formal reviewer/product acceptance pending.

### Known reliability limits and missing tests

The Client history test timing defect was reproduced and fixed on newer M code; C's historical test lacks that hydration wait (section 20). Foundation tests share fixture sessions/counters and some migration-boundary Prisma defaults; N records bounded fixture repairs without weakening controls. Full-suite evidence must use the correct branch and isolated database, count skips, and preserve first failure. No code-coverage report/percentage, load/soak/chaos security certification, production backup restore, mobile suite, or comprehensive accessibility/localization verification exists here.

Before enabling full finance/usage/delivery, add tests proving real-world receipt identity, final-authorization/ledger reconciliation, reversal/refund uncertainty, source-linked grants, last-unit verification races, no double counting commitments and consumed units, prior accepted attendance correction delta, wrong-Membership source denial, and worker lease/Redis-loss recovery. Those tests require approved state/effect policies; writing a test from a proposal does not approve it.

## 18. Deployment, infrastructure and recovery

### What actually exists

Development PostgreSQL Compose, an initialization shell script, validated application environment, local seed, process/readiness endpoints, stdout request logs, and one CI workflow. No production Dockerfile/image pipeline/registry configuration, production Compose, VPS connection, Nginx/systemd service, TLS certificate config, Vercel project, DNS record, SMTP account/adapter, Redis instance, BullMQ worker, backup scheduler, monitoring dashboard, or deployment/rollback command was verified. No deployment was performed by this task. No OS/domain/IP/secret should be guessed from architecture examples.

### Intended architecture, not deployed state

[Architecture review](architecture-review.md#deployment-and-security) retains the direction: Next.js on Vercel; Nginx/TLS → NestJS/Socket.IO plus one future worker on Hostinger KVM1; PostgreSQL authoritative; Redis AOF and BullMQ for recoverable dispatch; replaceable Hostinger SMTP; encrypted off-server backups. Actual approved hostnames, accounts, region/OS version, infrastructure operator and credentials remain unverified.

The documented KVM1 planning envelope is 1 vCPU / 4 GB RAM / 50 GB NVMe. Proposed caps are Nginx 64 MiB, API 512 MiB, worker 384 MiB, PostgreSQL 1024 MiB, Redis 320 MiB (2304 MiB total) plus host reserve. These are **estimates**, not measured capacity. Connection/heap/database/queue settings require a real representative mixed-load trial and release thresholds. Root API config bounds its ordinary pool to 1–4 connections; no private connection/worker pool is implemented yet.

### CI and release boundaries

The Foundation workflow runs on push and PR with read-only contents permission, ubuntu-latest, 15-minute timeout, Node major 22, pinned pnpm from manifest, frozen install, generated ephemeral keys, Compose migration setup, `pnpm verify`, OpenAPI no-diff, and database cleanup. It has no deploy, environment approval, secret commissioning, backup/restore or browser suite. Mutable action major tags/Node major/runner do not pin a full host image. Passing checks are development evidence only.

Initial production go-live requires separate authorization (O-14), a named bootstrap operator and first/last Admin continuity rules (O-02), and designated technical ownership (O-13). After initial production authorization, the recorded policy permits the designated Technical Administrator to deploy routine updates with person/version/time/outcome logging; it does not confer business permissions. Temporary emergency alternate access requires Admin authorization, scope, expiry, revocation and audit. Actual tooling to enforce those access policies is not established.

### Approved recovery policy and work still required

Daily encrypted PostgreSQL backup, at least one off-VPS copy, **30 daily / 12 weekly / 12 monthly** retention, maximum **24-hour RPO**, target **8-hour RTO**, monitored failure alert to Admin and designated Technical Administrator are recorded policy (O-12). No backup job, selected storage provider, key custody, restore cadence or achieved RPO/RTO was verified.

The intended restore procedure must restore into an isolated DB with external delivery disabled, verify checksums/migrations/grants/extensions/constraints, invalidate recovered sessions, reconcile receipts/allocations/payout uncertainty and service state since the snapshot, rebuild due delivery work from PostgreSQL, and only then reopen operations. Restoring old secrets/sessions/jobs blindly can resurrect revoked access and resend already acted-on instructions. An application rollback must be tested separately for schema compatibility; there are no down migrations to promise. A reviewed forward migration or separately authorized restore is required for history-bearing schema changes. None of these runbook steps is claimed as executed.

### Operational gaps

Safe request logs and liveness/readiness exist. General telemetry, TLS expiry/external checks, disk/WAL pressure, DB waits, delivery backlog, backup freshness and alerts remain planned. Socket outages have fail-closed revalidation; general notification loss recovery is a future design. Do not “complete deployment docs” by inventing real servers, credentials or a working backup. Record measured evidence when infrastructure is commissioned.

## 19. Decision register

“Confirmed” below means recorded policy/direction or inspected implementation, not independent access to the original owner's conversation. Proposed alternatives in older technical reviews are not accepted decisions. Pending business areas must not be silently settled by a developer.

| ID / decision | Status | Context and decision / rationale | Alternatives / impact | Revisit conditions / evidence |
|---|---|---|---|---|
| AD-01 modular monolith | Confirmed direction, implemented | One studio; keep one Nest API and domain modules. Recorded reason: no service/branch decomposition needed | Microservices not selected; one future worker shares release direction | Measured operational need; [AD register](architecture-decisions.md) |
| AD-02 PostgreSQL/Prisma + SQL | Confirmed, implemented | Authoritative durable state; reviewed SQL supplies constraints/privileges beyond ORM | Pure ORM-only enforcement insufficient for cross-writer protections | ORM/DB upgrade must preserve exclusions/grants/partial uniqueness |
| AD-08 browser BFF / native bearer | Confirmed, implemented browser/backend | Next same-origin cookies/CSRF; Nest owns sessions/tickets | Flutter direct bearer planned; no direct browser DB/session authority | Any new client or auth transport needs threat/compatibility review |
| AD-10 guarded commands | Confirmed contract, implemented core | Atomic mutation/audit/replay and current authority across lock waits | Returning success before audit or detached replay cache rejected by invariant | New writers/locks/posting sources; [Commands](../apps/backend/src/platform/commands.ts) |
| O-01 locale/currency | Confirmed policy, partial implementation | SAR/Riyadh and manual methods; historical evidence external | Configurable methods still target; runtime fixed enum | Approve method identity/precision/time contracts before expanding |
| O-02 onboarding | Partially confirmed, N implemented limited flow | Admin-created Clients; separate manual setup/email/password, no identity linking; normal access only after completion | Old combined proof/password proposal superseded; MFA deferred | Production bootstrap/Admin lifecycle and real transport remain pending; N O-02 reports |
| O-02 proof durations | Confirmed recorded values; implementation details distinguished | Setup/email 24 h, cooldown 60 s, five per recipient/purpose/hour. N uses 15-min password authorization and 12–256 new-password range as recorded security choices | Do not mistake earlier proposed TTL options for current values | Security/policy review of any duration/credential change |
| O-03 payment authority | Confirmed target, partially implemented | Record/verify/final authorize distinct; Admin may self-handle stages; explicit purchase funding only | Current implementation omits final authorize/credit lots and permits VERIFIED allocation | Before wider finance rollout reconcile implemented transition and migration |
| Actual balance override | Confirmed implementation; older policy reconciliation pending | Explicit Admin reason allows partial OR zero funding activation | Separate legacy exception route disabled; no implicit Staff override | Owner traceability/production sign-off; service/tests/api-contract implemented section |
| O-04 allocation/credit | Confirmed core / pending details | Manual targets, no automatic oldest debt; nonexpiring credit and linked corrections direction | Conversion trigger/manual-credit cash-out source unresolved | Before credit/installment/reversal schema |
| O-05 refunds | Confirmed policy, designed only | Actual payout evidence/exception; reserve/claim/reconcile; receivable/service decisions separate | Automated payout retries not authorized | Formal source/effect matrix and refund workflow implementation |
| O-06 private offers | Confirmed core, pending scope | Own-Client visibility, immutable versions, optional expiry, Admin withdrawal reason | Staff withdrawal and offer reuse unresolved | Before private-owner schema/acceptance uniqueness |
| O-07 lifecycle | Confirmed direction; N implemented restricted lifecycle | Validity continues through suspension; explicit extension, no grace; independent termination; future start allowed | No implicit refund/new units or renewal | Booking/service/finance consequence proposals need separate review |
| O-08 booking Slice 1 | Confirmed limited implementation | Pending holds nothing; confirmations consume seat/headroom; per-type post-buffer snapshots | Broader timed-hold design was not implemented | Client limits/holds/reschedule/waitlist policy approval |
| O-09 served attendance | Confirmed limited slice | Own Coach ATTENDED; Admin return reason; explicit reaffirmation appends history | Verification/new outcomes/detail correction deferred | A–G owner answers + ledger review before enablement |
| O-09 deadlines/charges/etc. | Pending approval | A deadlines; B chargeability; C insufficient units; D recipients; E post-submission cancellation; F full corrections; G retention | 24/48-hour and no-show recommendations are proposals | [Pinned owner brief](https://github.com/Strength-studio/strength-studio-backend/blob/1fb9c220a4f234f3eb21d87019376b95b7635c7a/docs/milestone-3-o09-owner-decision-brief.md) |
| AD-06/07, O-10 commissions | Confirmed isolation; distribution pending | Admin-only including Coach recipient; private DB/audit/data paths | UI hiding alone insufficient; automatic calculations deferred | Recipient/reversal/cap rules and negative leakage tests before enabling |
| AD-09/O-11 delivery | Proposed broader mechanism; approved channels/provider direction | PostgreSQL durable intent + worker/Redis reconciliation; bilingual in-app/email, Hostinger replaceable transport | N implements only proof queues/adapters; push/SMS deferred | Categories/schedules/limits/sender/ops approval and reliable dispatcher |
| O-12 backup | Confirmed policy; provider/custody pending | Daily/offsite/encrypted retention and RPO/RTO in section 18 | Hostinger supplemental backup undecided | Real storage/key/alert/restore evidence |
| O-13/14 operations/release | Partially confirmed | 30-day in-scope warranty, designated technical authority, separate initial go-live | Costs/ongoing support/mobile targets/operator unverified | Named accountable owner and recorded cutover approval |
| O-15 activation authority | Confirmed, implemented | All activation paths Admin-only; legacy Staff enum confers no action | Earlier granted-Staff behavior superseded | Preserve compatibility/audit, never revive via dormant row |
| O-16 concurrent memberships | Confirmed, implemented | Independent purchase/validity/funding/headroom; exact membership selected for booking | One-active-membership rule not selected | Never add global single-active uniqueness casually |
| O-17 agreements/snapshots | Confirmed core; partial implementation | Formal evidence and immutable terms; free issuance has no fake revenue | In-app proof/price components/cancellation receivable rules pending | Before wider agreement/cancellation/renewal features |
| M1-D01 registration closure | Confirmed recorded answer; N implemented | Disabled by default; closing blocks starts/resends but valid issued proofs finish | Invalidating every issued proof on closure was not selected | Owner change requires state/race/API/UI/test changes |
| M1-D02 Coach relationships | Confirmed recorded answer; N implemented | Multiple current Coaches, permanent per-pair history, separate session assignment | Single-Coach overwrite not selected | Changes require owner policy and migration/history review |
| M1-D03 lifecycle/booking conflict | Confirmed recorded answer; N implemented | Reject invalidating lifecycle change until explicit booking decisions | Automatic booking cancellation not selected | Coordinate Membership/session locking and both UI journeys |
| Current exact dependency pins | Confirmed configuration | Manifests/lockfile pin versions and two overrides | Original choice/rationale for each library/override not separately verifiable | Upgrade with release notes, regenerated client/metadata and affected tests |

Historical `milestone-2-readiness-review.md` and AD-11 contain outdated runtime-reconciliation wording. The later implemented API sections/source resolve what exists; unresolved broader finance business choices remain unresolved. The N tracker states no approved S1–S4 coding work remains, while formal acceptance/real delivery/production are separate. Preserve both facts instead of relabeling the entire platform complete.

## 20. Problems, known issues and lessons learned

### Confirmed historical problems and resolutions

| Problem | Evidence / confirmed cause | Resolution and current state | Lesson / recurrence risk |
|---|---|---|---|
| Booking allowed session start to become stale while waiting | `487872d`/`ef4ef65`, create/approve tests and shared `requireAvailability` | Require `startsAt > databaseTime` sampled after locks; merged #1 | Browser time/transaction-start time is insufficient; preserve boundary/lock-wait tests |
| Broad original acceptance model could not represent paid purchases cleanly | Original complimentary schema vs `6b5fa0f` and successors | Backfilled Purchase and terms, retained acceptance IDs/table, introduced type-scoped uniqueness | Renaming model/table is not enough; preserve historical retry references and old migration boundaries |
| Funding accepted malformed price/type combinations | `d578889` and funding tests | Require exact SAR string shape and zero-price iff complimentary; malformed terms fail closed | Frozen JSON still needs integrity validation; don't coerce invalid values to zero |
| Legacy Staff activation contradicted Admin-only policy | Foundation tests/history vs `ee5cf7c`, current permission map | Admin-only checks, reject new dangerous grants, persisted legacy grants inert | Enum/storage vocabulary is not authority; test legacy rows, not only clean role fixtures |
| Client data could be restored before hydration | `f5071b7`, `b51f789`, actual head guard/layout | Early pagehide concealment checks SSR workspace as well as hydration marker; BFCache restoration reloads | React-only guards are too late for pre-hydration snapshots; preserve actual browser tests |
| Client history SPA regression was flaky under load | M readiness report: 12 runs/four workers, 4 pass/8 fail; failures showed missing hydration marker and full-document navigation | `d1c45d9` waits for existing marker before SPA-specific click and asserts document identity; same experiment 12/12 pass, recorded historical evidence | Test setup assumption, not established runtime privacy defect; no arbitrary sleeps, retries or assertion deletion |
| Funding UI mishandled expired session | `5ccdd06` source and browser error cases | 401 routes to session-expired state and reauthentication | Session failure must not look like missing business data |
| Multiple worktree copies looked like separate/missing projects | `ffd2131`, consolidation reports; squash ancestry differences | Source variants reconciled without replaying equivalent features or deleting historical refs; #3 merged | Compare patches/trees and refs, not directory names or ahead/behind counts alone |
| Positive-price purchase could be overfunded via API | C allocation source cap vs M `PaymentService.allocate` change in #4 | M/N lock Purchase and cap positive target; C summary/activation still fail on overfunding | Source cap and target cap are separate invariants; DB trigger still only supplies source/Client guard |
| Onboarding early password rejection skipped domain rejection audit | N acceptance review AR-01, onboarding preflight/consume code | Later S2-A correction records safe denial audit without creating success; targeted regression added | Cheap preflight/expensive-hash boundaries can bypass an audit hook; preserve generic errors and no secrets |
| Public setup forms could mix browser-wide password authority across tabs | N R01 design/tests; cookie scope and flow ID | Nonsecret per-tab correlation binds the form to the current HttpOnly capability; stale tab rejected without clearing newer flow | Never infer user authority from a browser-global cookie alone when a form can outlive it |
| Neutral resend acknowledgement could destroy useful local proof/form state | N R02 tests/source | Suppressed resend retains state; actual replacement invalidates previous backend capability | Non-enumerating acknowledgement cannot tell UI whether issuance occurred |
| Newer broad-suite fixtures interfered | N tracker: old migration defaults/current client, shared sessions/counters, synthetic Coach collisions, outage restoration, first-page/hydration assumptions | N records bounded fixture/test corrections and retained application limits/assertions | Treat test isolation as a test change; preserve first-run evidence and rerun affected scopes |

Earlier Milestone 0 A01–A06 were documentation audit findings (canonical actions, revocation, scoped ownership, atomic retries, shared lock/clock rules, commission isolation). Their documentary correction is not proof that every future workflow exists. B01–B09 still identify finance, onboarding, attendance, delivery, commission and release gates; later implementations close only their specific slices. The historical audit and readiness reports should remain dated evidence, not be rewritten as current production checks.

### Known issues register at handover

Severity here expresses development/release impact, not a claimed externally assessed vulnerability score.

| ID / category | Severity | Status / impact | Workaround | Next action |
|---|---|---|---|---|
| KH-01 baseline ambiguity / process debt | High | C is older; newer M and N must not be overwritten or mistaken as absent | Use section 5 and pinned refs | Review #8 against M; select accepted baseline and carry this handover through review |
| KH-02 unavailable DB / environment | High for local verification | No PostgreSQL 5434/Docker; backend integration hook cannot run | Fresh isolated PG17/Compose on prepared host or CI evidence | Provision disposable test environment and rerun correct baseline; no shared-data repair needed |
| KH-03 real email absent / operational gap | High for launching N access flows | Intent/adapter tested, but no default sender/provider/dispatcher | Explicit isolated fake transport for tests only | Commission bounded real provider/dispatch/ops after sender/key/domain approval |
| KH-04 full finance contract / design limitation | High before wider finance/release | VERIFIED used for allocation; no final authorize/strong source identity, credit/reversal/refund/installments | Stay within explicit limited manual workflow; reconcile receipt facts externally | Approve M2-T01/effect/source contracts and implement one complete slice at a time |
| KH-05 unfunded override vs older policy prose / documentation-policy gap | High before production | Actual reasoned Admin override accepts zero funding; old general-exception policy still says pending | Preserve current code/tests and document precise behavior | Obtain traceable current scope confirmation; update dated policy reconciliation, never silently narrow/expand |
| KH-06 no entitlement ledger / incomplete domain | High before verified usage | No debit, accepted charge, balance or reconciliation | Treat confirmed headroom as commitments; production attendance gate stays closed | Resolve O-09/ledger/backfill/commitment semantics before verification+debit |
| KH-07 repeat purchase cardinality / schema decision | Normal; potentially business-blocking | Same Client/version/type uniqueness prevents ordinary repurchase/renewal of unchanged version | No fabricated version/key workaround should be assumed approved | Confirm repeat-purchase policy and design compatible constraint/replay changes |
| KH-08 C overfunding / confirmed historical limitation | High on C | API can allocate above target price; funding/activation returns 409 | Use reviewed M/N API target cap | Continue from current merged baseline; review direct-write target invariant separately |
| KH-09 dormant grants / security maintenance risk | High if enabled casually | Stored enum/grant names may look effective | Keep explicit `hasAction` allowlist and denial tests | Review any new action end to end; preserve compatibility tombstones |
| KH-10 HA-UI-01 / confirmed cosmetic bug N | Low | After setup acceptance plus suppressed resend, identical neutral acknowledgement can appear twice; one proof/intent only | User can continue valid proof flow | Deduplicate displayed acknowledgement while preserving non-enumeration and live form/proof state |
| KH-11 S11 manual evidence qualification / verification gap N | Normal acceptance limitation | Staff identity/concealed draft observed, exact prior Admin logout→Staff login chronology not technically correlated | Existing automated R03/account-switch tests provide separate evidence | Reviewer can repeat/correlate exact sequence if needed; do not remove qualification |
| KH-12 production commissioning / infrastructure gap | Critical launch blocker | No approved initial bootstrap/deploy/restore/real delivery/operator evidence | Development/testing only | Close O-02/O-11–O-14 release gates, measure readiness, record go-live authorization |
| KH-13 planning drift / technical documentation debt | Normal | Old “ten models/no commerce” text and proposed ERD can mislead | Use C/M/N labels, actual schema and later trackers | Maintain evidence index; date/supersede claims without deleting history |
| KH-14 scale/reliability / architectural limitation | Normal until measured | In-memory throttle/invalidation, no general dispatcher/monitoring/load proof | Document single-process expectations; REST authority preserved | Measure intended workload and design coordination only if required |

No newly reproduced DB-backed product defect, dependency exploit, missing production backup incident, or failed real email was asserted by this investigation: those systems were unavailable or uncommissioned. “Suspected” concerns (for example multi-process behavior) are inferences to review, not silently promoted to confirmed bugs.

## 21. Current project status

### Repository and remote snapshot

- C HEAD: `487872d3287116c4ab5b7430cfab0b0573b0e292`, matching its remote branch; clean before documentation. This task adds only `docs/PROJECT_HANDOVER.md` and `docs/PROJECT_HANDOVER_API.md` as uncommitted documentation. No stash/tag found. No Git operation moved any existing branch/worktree.
- Live `git ls-remote` confirmed M `1fb9c220a4f234f3eb21d87019376b95b7635c7a` and N `e1bd6b48a55e5e61259a9c924a2ef0227f9f684b`. GitHub PR/issue/Actions queries succeeded. There were **no repository issues returned** by the all-state query at inspection; this does not mean there is no backlog (it lives mainly in docs).
- Main's latest changes are `1fb9c22` Admin Client profile maintenance (#5), `8d28031` paid commercial operations (#4), `beefbe0` consolidation (#3), with earlier attendance `62f8043`/`55e442b` and booking fix `ef4ef65`.
- N's latest checkpoint `e1bd6b4` adds Staff profile browser coverage/delivery record after runtime/schema implementation `971e5d3` and integration `a5ffb09`. It is an open Draft against M, not accepted or merged.

| PR | State observed | Source / head | Scope and implication |
|---|---|---|---|
| [#1](https://github.com/Strength-studio/strength-studio-backend/pull/1) | Merged 17 Nov | `fix/booking-future-session-validation` | C runtime patch already in main via squash |
| [#2](https://github.com/Strength-studio/strength-studio-backend/pull/2) | Merged 17 Nov | `codex/m3-s1-coach-attendance` | Capture foundation, later extended |
| [#3](https://github.com/Strength-studio/strength-studio-backend/pull/3) | Merged 24 Nov | consolidation | Provenance/readiness/test fix |
| [#4](https://github.com/Strength-studio/strength-studio-backend/pull/4) | Merged; Git commit local date 27 Nov | paid commercial | Full paid operational UI and stricter allocation |
| [#5](https://github.com/Strength-studio/strength-studio-backend/pull/5) | Merged 27 Nov | profile maintenance | Current main head |
| [#6](https://github.com/Strength-studio/strength-studio-backend/pull/6) | Open **Draft** | `af755f81a2f24385766b85d0bfec58cfd338841f` | Clean S2-A; included by #8; no formal acceptance inferred |
| [#7](https://github.com/Strength-studio/strength-studio-backend/pull/7) | Open **Draft** | `bde69eb17a4bfee25bdf00e023df7d8b014985bc` | Complimentary operations; included by #8 |
| [#8](https://github.com/Strength-studio/strength-studio-backend/pull/8) | Open **Draft** | `e1bd6b48a55e5e61259a9c924a2ef0227f9f684b` | Latest combined delivery; GitHub reported mergeable and empty reviewDecision, which is not approval |

### Implementation/build snapshot

| State | Contents |
|---|---|
| Completed engineering primitives in C | Auth/authorization/session/invalidation, settings, catalog, Client reads, acceptance/receipt/verify/allocation/funding/activation, scheduling/booking; build+units green, workflows not freshly reverified with DB |
| Additional merged M work | Served attendance capture/return/reaffirmation behind closed gate, paid commercial journey, purchase audit, Admin profile maintenance, readiness/provenance docs |
| Latest integrated N delivery | Onboarding + complimentary UI + registration/recovery + Team/multiple Coach relationships + membership lifecycle/future starts, with recorded regression/CI evidence |
| In review / acceptance | Drafts #6/#7/#8; N reviewer/product acceptance, S11 qualification and HA-UI-01 |
| Partial domains | Full finance, usage/attendance, general delivery/reporting, localization, release operations |
| Planned | Flutter, installments/credit/refunds, private offers, general inbox/reminders, commission records/distributions, measured release/recovery |
| Blocked by decisions/dependencies | O-09 verified usage/production capture, O-10 commissions, remaining finance branches and operational/production gates |
| Backend/frontend build | Both pass on C; latest branches have independent CI/reported evidence, not this local build |
| Tests | C units 10 pass; integration environment fails; browser not run. M/N CI green separately; N prior report 154/64 pass |
| Database migration/startup | Schema valid, DB migration status unavailable; API liveness works/readiness fails; no migrated application workflow claimed |
| Deployment | None verified or performed |

## 22. Outstanding work and prioritized roadmap

These are recommendations/dependencies, not new implementation authorization, delivery promises, or invented calendar estimates. Complexity is relative. “Blocked” applies only to the affected future feature, not this documentation task.

| Priority / horizon | Task | Description / dependencies | Risk | Complexity | Status |
|---|---|---|---|---|---|
| P0 / immediate | Establish accepted continuation baseline | Review M vs #8, review inclusion of #6/#7, preserve all refs, transfer this handover | Working from C can lose weeks of changes | Small–Medium | Pending reviewer/product acceptance |
| P0 / immediate | Reproduce current candidate with disposable DB | Node/pg/pnpm version parity, fresh migrations, full backend + dashboard/Chrome, stable OpenAPI, exact SHA | Local environment currently cannot verify workflows | Medium | Blocked here by missing DB/Docker; unblocked on prepared host |
| P0 / launch | Production account/delivery/recovery commissioning | First/last Admin policy, real sender/domain/transport/scheduler, key custody/alerts, go-live owner | Account access cannot rely on fake transport or dev seed | Large | Pending O-02/O-11–O-14 inputs/authorization |
| P1 / first bounded code task | HA-UI-01 neutral acknowledgement deduplication | After baseline selection, preserve valid proof/form/cookie and non-enumerating response | Avoid regressing security-critical proof state | Small | Confirmed low cosmetic bug; recommendation only |
| P1 / short term | Close acceptance with evidence | Review required flows/S11 qualification, record accepted/changes requested, reconcile overlapping Draft PRs | CI success is not product acceptance | Medium | Pending reviewer |
| P1 / short term | Reconcile finance/activation contract | Document actual override/final-authorization gap, strong receipt identity, target/source caps, repeat-purchase policy | Money/entitlement errors if target proposals are assumed implemented | Medium–Large | Partial policy/technical closure pending |
| P1 / short term | Real proof email delivery slice | Reuse N encrypted persistence/leases and explicit adapter; bounded dispatcher + provider outcomes/ops visibility after approval | Ambiguous sends, expiry and secrets | Medium–Large | Designed boundary, real provider/operations pending |
| P1 / policy first | O-09 A–G workshop + ledger design | Resolve deadlines/chargeability/insufficient units/cancellation/retention; decide canonical grants/backfill and commitments-vs-consumption | Double spending or changing historical evidence | Large | Pending business/design approval |
| P1 / medium term | Atomic attendance verification and exact-Membership usage | After prior row, decision+ledger+audit+replay in one transaction, no silent post-job debit | Last-unit races, prior accepted correction deltas | Large | Designed but not implemented |
| P2 / medium term | Membership/client service reporting | Explicit approved scopes, queues/reconciliation/exports; derive from canonical facts | Generic report leakage/double counting | Medium–Large | Partial operational views only |
| P2 / medium term | Installment contract and servicing | Immutable agreed plan, explicit allocation, audited due-date changes, preserve original obligation | Settlement/receivable double count | Large | Designed; M2-T01 closure needed |
| P2 / medium term | One correction/credit/refund journey | Choose narrow approved source/effect path, reserve/claim/reconcile uncertain payout; no automatic service effects | Duplicate cash payout, fabricated credit backing | Large | Designed; O-04/O-05/M2-T01/T04 pending branches |
| P2 / medium term | Private offer slice | Exact Client ownership/issued version, expiry/withdrawal and reuse decision, scoped negative tests | Private data leak/cancelled terms overwritten | Medium–Large | Designed but not implemented |
| P2 / medium term | Client own membership/booking API and Flutter shell | Authorize mobile scope, secure storage, own reads, O-08 request/limit policy, no Admin-route weakening | Cross-client entitlement and access errors | Large | Planned; no Flutter source |
| P2 / medium term | Coach Flutter journey | Reuse scoped schedule/attendance/reaffirmation, production deadline gate and privacy | Offline retry/stale assignment/incorrect outcome | Large | Planned |
| P2 / release | Infra/backup/restore/load/rollback runbooks | Actual operator/provider/DNS/TLS, restore drills and measured thresholds; independent go-live approval | Unrecoverable data/service disruption | Large | Planned, no live evidence |
| P3 / later | General inbox/reminders/bilingual UX | Approved category/recipient/budget defaults, reliable outbox/worker/Redis recovery, RTL/localization testing | Sensitive content/duplicate sends/cost | Large | Planned |
| P3 / later | Manual private commissions | O-10 recipient/distribution/reversal policy plus negative tests across DB/API/exports/logs | Confidentiality breach | Unknown–Large | Pending business confirmation |
| P3 / maintenance | Typed generated clients and test/document refactoring | Review OpenAPI coverage, measured suite isolation, preserve hard constraints/history | Contract drift/false confidence | Medium | Proposed; no unrelated rewrite required |
| Future/out of scope | Branches, online gateways, automatic commissions, push/SMS, ERP | Separate explicit product scope and architecture approval | Major new authority/reconciliation obligations | Unknown | Out of initial scope/deferred |

## 23. Recommended next step and delivery sequence

**First action is review and baseline selection, not rebuilding the latest features.** Obtain the incoming account's repository access, read this handover, inspect M and Draft #8, and reproduce its full suite with an isolated PG17 database. N reports no remaining approved S1–S4 implementation work; do not begin another onboarding/Team/lifecycle implementation based on C's absence. Record product acceptance and the chosen integration path without treating Draft/mergeable/green CI as consent to merge.

**Recommended first coding task once the accepted baseline is selected:** address N's existing **HA-UI-01** duplicate neutral acknowledgement in the setup flow. This is a concrete bounded defect with a documented reproduction and no need to invent finance/attendance policy. Inspect `app/onboarding-flow.tsx` and its onboarding integration cases on N, reproduce setup acceptance followed by a suppressed resend, and deduplicate presentation without clearing proof/form/password capability or revealing whether a message was issued. Add/update the affected browser assertion to show one acknowledgement, one proof/delivery intent, retained inputs, and successful continued use of the original valid authority. Run the affected onboarding backend/browser cases, both builds, and the broader relevant security regressions if flow state changes. Preserve R01 cross-tab binding, R02 suppression behavior and R03 identity/draft concealment. Document the result; do not use this small fix to redesign onboarding or activate real email.

After acceptance and that bounded improvement, propose the next release-oriented slice: real proof-delivery adapter/dispatch and operational setup using N's existing durable boundary, contingent on actual sender/provider/custody/alert decisions. In parallel, resolve O-09/ledger and wider finance contracts in documentation before code. For usage, implement one atomic verification-and-accounting journey only after its state/effect/backfill policy is reviewed; do not ship an accepted flag now and promise deduction later. For finance, choose one complete installment/correction/refund slice rather than an unbounded ledger rewrite.

No new production action, feature implementation, acceptance, merge, or owner decision was performed by this handover task.

## 24. First-day onboarding checklist

1. **Understand the project.** Read this document's baseline warning, executive/business scope, critical information, and status. Then read actual `README.md`, `api-contract.md`, `permission-matrix.md`, current schema and the selected baseline's latest delivery tracker. Treat the November 10 readiness review and large proposed ERD as historical/target documents.
2. **Prepare access/environment.** Clone canonical GitHub repository with the new account; inspect `git status --short --branch`, `git branch -avv`, `git worktree list`, `git log -10 --oneline`, and live PRs #6–#8. Use Node/pnpm versions from manifests/CI. Create a private fresh local environment and disposable PG17/Compose project with separate runtime/migrator roles. Never import old credentials or private proof files.
3. **Generate/build/run.** Execute the initial setup commands, migrate only the chosen disposable DB, generate Prisma and build. Create explicit local Admin fixture. Start compiled API/dashboard; check both health and readiness. Confirm expected origin/ports. On N, use an explicitly isolated fake transport/harness for proof tests until real email is separately commissioned.
4. **Explore architectural boundaries.** Inspect `app.ts` → `permissions.ts`/AccessGuard/Sessions → Commands/Database → Catalog/Purchase/Payment → Membership/Booking/Scheduling. On M/N inspect attendance served snapshots/revisions; on N inspect onboarding proof security/delivery, accounts registration/recovery/assignments, membership state/lifecycle and their SQL guards. Follow one feature into the finite Next relay and response projection.
5. **Verify functionality with fixtures.** Run units and correct branch's full backend suite; run dashboard HTTP and Chrome suites in isolated groups/concurrency. Manually inspect Admin catalog publication, exact-version paid/free agreement, receipt→verify→allocate→activate, future session→membership→pending→approve/cancel, denied Staff/Coach/Client actions. On N check invite→separate proof→password, registration closure, recovery revocation, multiple Coach relationships and lifecycle blocked by confirmed bookings. Attendance writes are test-gated, not normal production operation.
6. **Review delivery state.** Read #8 and included #6/#7 changes, CI links, reported suite counts vs actual new results, HA-UI-01, S11 qualification and open owner decisions. Record accepted baseline/head/test tool versions and any pending product acceptance. Do not merge overlapping branches independently by default.
7. **Begin bounded work.** Propose/reproduce HA-UI-01 on the accepted baseline, implement only within the new task's scope, retain existing security/transaction rules and run relevant tests. Update this handover and the dated tracker with real outcomes and uncertainty. Avoid touching production, ledger/attendance charge rules or initial Admin setup without their required decisions.

# CONTINUATION INSTRUCTIONS FOR THE NEXT CODEX AGENT

## 25. Context, rules and preservation

You are continuing **Strength Studio**, a single-studio Saudi/SAR/Riyadh management platform. Its executable architecture is NestJS + Prisma/PostgreSQL + Next.js finite same-origin BFF; Flutter and broad Redis/BullMQ/SMTP infrastructure are future work. The working directory may be a preserved old branch. This handover was written on `fix/booking-future-session-validation` at `487872d`, while merged main was `1fb9c22` and the latest combined delivery was Draft #8 at `e1bd6b4`. Verify every ref/status again; never infer current implementation from this directory's name.

### Required working rules

1. Read this handover before significant changes, then inspect actual repository/branch/status/history before assuming it is current. Recheck applicable repository/skill instructions at task start; no project-owned AGENTS.md was found in the inspected source tree during this investigation.
2. Verify existing implementation before implementing a feature. Check M/N and open PRs, not just this historical checkout; avoid duplicate onboarding/commercial/lifecycle work.
3. Preserve confirmed business decisions: Admin-only financial/service/booking authority; five effective Staff grants; exact independent Membership per booking; immutable terms/history; pending bookings reserve nothing; no usage deduction before accepted verification; private commissions remain Admin-only.
4. Do not silently change business rules or convert proposed options into policy. Record uncertainty and consult dated owner decisions. Keep actual implementation, engineering validation, product acceptance, production enablement and merge status separate.
5. Maintain the modular-monolith boundary unless there is a concrete justified requirement. Use existing domain folders, Nest DI, strict DTOs, explicit projections, Commands/Database and SQL invariants. No arbitrary parallel copy of the business logic in frontend/mobile.
6. Identify affected controller/action/DTO/service/SQL/migration/audit/retry/BFF/UI/test/document layers before coding. `RequireAction(a,b)` is OR; conjunctive requirements need separate checks. A persisted enum/grant is not sufficient authority.
7. For retryable protected writes, retain current actor/session/resource authorization through commit and on replay. Follow sorted lock order, fresh READ COMMITTED reads and post-lock DB time. Business mutation, safe audit and retry outcome must commit atomically. Do not perform provider sends or manual payouts inside those transactions.
8. Preserve historical migrations/IDs/replay references. Prisma schema omits some SQL-only protections. New migrations must review partial indexes, exclusions, checks, narrow grants, fixed-search-path functions, history immutability and old→new upgrade behavior. Do not use reset/db-push/history rewrite as an upgrade strategy.
9. Follow TypeScript strict mode, backend PascalCase DTO/service classes and existing domain file names, mapped snake_case DB names and dotted action vocabulary. Normalize UUID/email/amounts exactly as the relevant service expects; changing digest normalization changes retry compatibility. Use exact decimal strings/Prisma.Decimal and distinct date-only vs instant types.
10. Frontend: preserve cookie-only credentials, finite relay allowlists/projections, Origin/CSRF/body limits, actor/draft revalidation, loading/conflict/session states, early history concealment and same-key uncertain retry. Reuse CSS/components. Do not add localStorage secrets or a debug proof-reveal endpoint.
11. Add/update meaningful tests for new invariants and affected behavior, including denied role/scope, rollback/replay/concurrency and upgrade when relevant. Run relevant existing tests; count skips and keep first failures. Do not loosen throttles, extend timeouts blindly, add arbitrary sleeps or remove race assertions to get green.
12. Never mark an unexecuted workflow tested because its tests exist or a previous report passed. Record exact SHA/tool versions/check command/results and environment blockers. C's handover integration run was blocked by no PostgreSQL; it was not a passed full verification.
13. Document breaking API/DB/behavior changes and update OpenAPI after a fresh build. Keep this handover and availability/decision/issue records current when implementation changes. Never assume feature completion because a requirement/API stub/model enum mentions it.
14. Keep all credentials/passwords/tokens/private URLs and external acceptance artifacts out of source/logs/docs. Use fresh secrets supplied securely by the accountable owner. Technical/migration access does not confer business authority or permission to expose commission data.
15. Review Git status before editing, preserve unrelated user work, use normal `codex/` branches for new tasks, and keep changes focused. Avoid destructive Git operations without explicit approval; no reset/rebase/delete/worktree removal or unrelated refactor is justified by this handover. Do not merge/publish/deploy merely because this document recommends a sequence.
16. Maintain continuity by recording source-backed findings and decisions in tracked documentation, not relying on a particular developer's ChatGPT/Codex account. Keep historical records dated and explain supersession instead of erasing them.

### What the next account does and does not inherit

A Git clone transfers committed source/history and whatever documentation is actually committed/pushed. This handover is initially an uncommitted local file until delivered through review. It cannot transfer the previous developer's private chat reasoning, unsaved decisions, account/plugin permissions, credentials, private test-run logs/screenshots, purchased infrastructure access, or files outside the repository. The next agent must not pretend to remember those conversations. Reconstruct facts from code/Git/PRs/dated records and ask the accountable owner only for material gaps that cannot be recovered there.

Some documents cite private original reports/diagrams and owner statements that are not attached originals. The N tracker also records that a previously untracked temporary sensitive file's preservation could not be asserted during an earlier delivery; do not search for or redistribute capabilities to fill that historical gap. Existing private artifact paths in reports are historical evidence locations, not portable inputs or permission to read arbitrary unrelated files. This handover compensates with pinned refs, actual workflows/contracts, decision boundaries, test provenance and a concrete next task.

## 26. Critical information that must not be lost

> **Baseline warning:** this worktree predates merged attendance/commercial/profile work and the latest combined Draft candidate. Preserve branches/worktrees and select the reviewed baseline before implementation.

1. **Money, agreement, funding, activation and service use are separate.** Verified receipt alone is not purchase funding; unapplied funds do not count. Current limited VERIFIED→allocation behavior differs from future final-authorization/ledger design. Actual explicit balance override includes zero funding; do not silently change it based on stale prose.
2. **Admin authority is enforced in the backend.** No Staff activation/verify/allocation/booking, no Coach verification, no Client/Staff commissioning. Dormant grant rows must remain inert. Admin cannot submit as an assigned Coach simply by having the top role.
3. **Concurrent memberships are intentional.** Every booking and future attendance usage retains the exact original membership. Do not implement “use the client's current membership,” automatic substitution, one-active-only uniqueness, or cross-membership borrowing.
4. **Immutable history is deliberate.** Published catalog terms/eligibility, accepted Purchase snapshots, agreement evidence, receipts/allocations, attendance revisions/returns, and N lifecycle/relationship history must not be overwritten. `complimentary_acceptance` contains paid and free agreements; preserve IDs and old retries.
5. **Booking headroom is not a usage balance.** Pending occupies nothing. Confirmations—including past confirmations—count until cancellation. There is no consumed-unit ledger or verification. Later deduction must prevent double counting reservations and actual consumption.
6. **Production attendance is closed.** Test-only programmatic capture is not a launch switch; recommendations for deadlines/outcomes/charges are unapproved. Return/reaffirmation does not establish held/verified attendance or debit.
7. **Riyadh calendar rules apply.** Entire final valid day is included; half-open session ending at next midnight can fit. User/host Cairo timezone and arbitrary settings examples must not change contract dates. N preserves original expiry separately from extensions and original approval separately from future starts.
8. **N policy answers have specific scope.** Registration closure leaves valid issued proofs finishable; multiple current Coach relationships are allowed; invalidating membership lifecycle changes reject until separate confirmed-booking decisions. No automatic cancellation/refund/new units follows lifecycle.
9. **Proof stages are distinct.** Manual invitation link is not email ownership proof; verified email alone is not sign-in; password setup is not auto-login. No automatic linking, role/email replacement, disabled reactivation or production Admin creation. Once-disclosed proof and per-tab password-authority binding must survive retries/privacy fixes.
10. **No real email exists yet.** N durable encrypted proof-delivery/fake adapter is bounded test infrastructure. Do not expose fake inboxes, raw proof URLs or a test endpoint to users, and do not promise real recovery/setup delivery until commissioned.
11. **Commissions stay private.** Empty restricted schema and disabled Admin route are not a product. Generic profiles/reports/logs/inbox/sockets/workers must never carry commission data. Technical operator/DB privileges need explicit production review.
12. **Local development is not production.** No actual DNS/TLS/VPS/Vercel/SMTP/backup/restore/go-live evidence. The local seed is deliberately development-only. CI is not product acceptance, browser verification or deployment.
13. **Do not discard test qualifications.** C integration failed because the DB was absent; N's 154/64 passes are prior reports; current CI covers backend only; S11 remains qualified and optional X cases incomplete. HA-UI-01 is a confirmed low cosmetic issue, not duplicate issuance.

## 27. Known information gaps and confidence

| Gap | What is known / unavailable | Consequence / owner follow-up |
|---|---|---|
| Original conception, motivations and meetings | Earliest retained Git commit 4 Nov; original report/blueprint cited, originals not supplied | This information could not be verified from the available repository history or documentation. Do not invent dates/quotes/rationale |
| Named stakeholders/operators/contracts | Roles and 30-day warranty direction recorded; names/costs/launch metrics absent | Obtain accountable product/technical/backup/go-live owner and support boundary |
| Private conversation approval trace | Dated repository records summarize owner answers; no independent full chat | Preserve recorded scope; missing/unresolved decisions require owner response, not assumed memory |
| Pending policy | O-09 A–G, O-10, financial branches/private reuse/price/cancellation, production bootstrap/ops | Gates in sections 19/22 remain; N closes only its named answers |
| Current full runtime verification | C build/units/metadata pass, no DB; M/N code+CI/prior reports | Reproduce selected baseline on fresh isolated database/browser before acceptance |
| Raw historical acceptance artifacts | Some logs/screenshots/run manifests referenced outside Git, absent locally | Do not claim independent review of those raw files; portable summaries/CI links only |
| Production assets/security/dependency audit | No verified infra/provider/accounts/backup/load test; no new SCA/pen-test run | No readiness/security certification or accurate deploy command possible |
| Full user/mobile UX | README placeholder only; dashboard functional slices, not completed bilingual/mobile experience | Separate interface scope/SDK/launch target and own APIs required |
| Git publication of handover | New files local to old branch until review/commit/push | Ensure recipient actually receives these docs; GitHub pinned links need repository access |
| Discarded/untracked history | No stash/tag/dirty worktree now; private unsaved/removed artifacts not reconstructible | Git cannot prove no abandoned work or lost off-repo file existed |

**Confidence:** high in the described C/M/N source boundaries, branch/PR snapshot, core architecture, current schema/migration inventory and fresh build/unit/OpenAPI results; moderate in completeness of reconstructed historical rationale and prior manual validation, because original conversations/reports/private artifacts are absent. Production readiness is unverified. This is a comprehensive evidence-based handover for the discovered repository, not a claim to recover information that never entered it.

## 28. Glossary

| Term | Project meaning |
|---|---|
| C / M / N | Current historical checkout / merged main / newest integrated Draft #8 candidate, at pinned SHAs in metadata |
| Foundation | Original 4 Nov security/settings/audit/API baseline; distinct from later 29 Nov “Milestone 1” business mission |
| Public catalog | Current packages visible to authorized Clients; not anonymous access |
| Package / PackageVersion | Stable catalog identity / frozen issued terms or editable draft revision |
| Purchase | Accepted agreement with one exact version and immutable terms snapshot; not a payment |
| PurchaseAcceptance | Evidence/purpose record mapped to legacy SQL `complimentary_acceptance` for both paid/free |
| Payment / intakeId | Reported manual receipt / durable caller-generated UUID for intake deduplication; not guaranteed real-world transaction identity |
| Allocation | Explicit portion of verified receipt assigned to an exact same-Client Purchase; not new cash collected |
| Funding | Frozen Purchase price vs sum of allocations; free zero-due is FULLY_FUNDED without cash |
| Membership | Purchase-linked service validity/allowance, independently activated by Admin; concurrent memberships permitted |
| Commitment/headroom | Capacity promised by confirmed bookings against initial allowance; not accepted usage debit |
| ScheduledSession / Booking | Shared Coach/time/type/capacity instance / one Client participant with exact Membership |
| Served snapshot | Frozen Coach/start/type recorded with first attendance submission, preserving attribution |
| Return / reaffirmation | Admin reasoned immutable return / Coach's explicit new ATTENDED revision after reviewing that return |
| Verification / entitlement ledger | Future accepted Admin service decision / source-linked signed unit history; not implemented |
| BFF / relay | Next.js same-origin server handlers mediating browser cookies to a finite bearer API allowlist |
| Idempotency key | Actor+operation+key transaction outcome for safe repeated same intent; not permission or universal receipt deduplication |
| Proof / capability | Secret authority for one purpose/stage, stored as digest; raw possession matters and must not leak |
| O-xx / AD-xx / M1-Dxx | Owner decision / architecture decision / later Milestone 1 explicit owner clarification IDs |
| RPO / RTO | Maximum acceptable backup data-loss window / recovery-time target, not achieved measurements |
| Technical Administrator | Separate infrastructure responsibility; no application business or private commission authority by title |

## 29. Evidence index and maintenance

### Existing documentation and how to use it

| Document | Value and caution |
|---|---|
| [README](../README.md) | Local commands/implemented slices; title/intro and some scope text lag later features |
| [Architecture review](architecture-review.md), [decisions](architecture-decisions.md) | Approved direction and intended infrastructure; target diagram is not deployed reality |
| [Business rules](business-rules.md), [permissions](permission-matrix.md) | Business invariants/lock conventions; broad future rows must be reconciled with effective action map |
| [API contract](api-contract.md), [snapshot](../packages/api-contract/openapi.json) | Implemented sections plus proposed families; generated snapshot includes disabled stubs and incomplete older metadata |
| [Domain model](domain-model.md), [data dictionary](data-dictionary.md) | Proposed broad schema/ownership design, not actual table inventory |
| [Decision index](open-decisions.md), [owner register](milestone-2-decision-register.md) | Owner policy, open subquestions and later updates by ref/date |
| [M2 implementation plan](milestone-2-implementation-plan.md), [technical contracts](milestone-2-technical-contracts.md), [readiness review](milestone-2-readiness-review.md) | Historical target finance/closure contracts, not current implementation report |
| [Milestone 0 audit](milestone-0-final-readiness-audit.md), [roadmap](implementation-roadmap.md) | Original A/B/C findings and staged dependencies; later features only close their own gates |
| [This API appendix](PROJECT_HANDOVER_API.md) | Detailed cross-baseline endpoint/schema/handler reference; update when source changes |

### Pinned later records essential to transfer

These files are absent from C; pinned links intentionally preserve the evidence snapshot. After integrating an accepted newer baseline, consider local links while retaining historical SHA provenance.

- M [consolidation report](https://github.com/Strength-studio/strength-studio-backend/blob/1fb9c220a4f234f3eb21d87019376b95b7635c7a/docs/consolidation/final-consolidation-report.md) and [worktree inventory](https://github.com/Strength-studio/strength-studio-backend/blob/1fb9c220a4f234f3eb21d87019376b95b7635c7a/docs/consolidation/worktree-inventory.md): same-repository proof, patch/tree equivalence, history preservation and prior parity checks.
- M [attendance return/reaffirmation](https://github.com/Strength-studio/strength-studio-backend/blob/1fb9c220a4f234f3eb21d87019376b95b7635c7a/docs/milestone-3-attendance-return-reaffirmation.md), [technical readiness](https://github.com/Strength-studio/strength-studio-backend/blob/1fb9c220a4f234f3eb21d87019376b95b7635c7a/docs/milestone-3-technical-readiness.md), [owner brief](https://github.com/Strength-studio/strength-studio-backend/blob/1fb9c220a4f234f3eb21d87019376b95b7635c7a/docs/milestone-3-o09-owner-decision-brief.md), [next slices](https://github.com/Strength-studio/strength-studio-backend/blob/1fb9c220a4f234f3eb21d87019376b95b7635c7a/docs/milestone-3-next-slices.md): served evidence, closed production gate, reproduced history-test defect and future verification/ledger policy.
- N [O-02 decision review](https://github.com/Strength-studio/strength-studio-backend/blob/e1bd6b48a55e5e61259a9c924a2ef0227f9f684b/docs/o02-onboarding-decision-review.md) and [follow-up closure](https://github.com/Strength-studio/strength-studio-backend/blob/e1bd6b48a55e5e61259a9c924a2ef0227f9f684b/docs/o02-b-onboarding-decision-closure.md): original owner-answer/technical-proposal separation; later authorized implementation supersedes earlier “not ready” planning status only for its scope.
- N [S2-A implementation](https://github.com/Strength-studio/strength-studio-backend/blob/e1bd6b48a55e5e61259a9c924a2ef0227f9f684b/docs/s2a-onboarding-implementation.md), [acceptance review](https://github.com/Strength-studio/strength-studio-backend/blob/e1bd6b48a55e5e61259a9c924a2ef0227f9f684b/docs/s2a-acceptance-review.md), [human session](https://github.com/Strength-studio/strength-studio-backend/blob/e1bd6b48a55e5e61259a9c924a2ef0227f9f684b/docs/s2a-human-acceptance-session.md), [clean PR preparation](https://github.com/Strength-studio/strength-studio-backend/blob/e1bd6b48a55e5e61259a9c924a2ef0227f9f684b/docs/s2a-clean-pr-preparation.md): proof/credential/delivery/security corrections and explicit human-evidence qualifications.
- N [complimentary operations](https://github.com/Strength-studio/strength-studio-backend/blob/e1bd6b48a55e5e61259a9c924a2ef0227f9f684b/docs/s1c-complimentary-operations.md), [Milestone 1 authoritative tracker](https://github.com/Strength-studio/strength-studio-backend/blob/e1bd6b48a55e5e61259a9c924a2ef0227f9f684b/docs/milestone-1-business-operations.md), [operational guide](https://github.com/Strength-studio/strength-studio-backend/blob/e1bd6b48a55e5e61259a9c924a2ef0227f9f684b/docs/milestone-1-operations.md): latest integrated approved S1–S4 implementation and reported validation, pending acceptance/production boundaries.
- N [updated decision register](https://github.com/Strength-studio/strength-studio-backend/blob/e1bd6b48a55e5e61259a9c924a2ef0227f9f684b/docs/milestone-2-decision-register.md): M1-D01–D03 updates; remaining finance/attendance/production questions are not implicitly closed.

### Investigation method and verification limits

Read repository manifests, entry points, all C domain controllers/DTOs/services, security/session/relay boundaries, all C migrations/schema and relevant tests/docs; inspected M differences/attendance/profile/commercial code and N operations/proof/recovery/lifecycle code, SQL/model/contract deltas and dated delivery/acceptance records. Enumerated all tracked refs/worktrees/migrations/models/HTTP contracts, recent and earliest history/merges/reverts/tags/stashes, live remote heads/PRs/all-state issues and recent Actions. No personal account conversation was used as a hidden source of requirements. No connected database, production host or private external test artifact was independently inspected.

Useful reproducible read-only snapshot commands (GitHub requires the new developer's own access):

```sh
git status --short --branch
git rev-parse HEAD
git remote -v
git branch -avv
git worktree list
git log --all --date=iso-strict --format='%h %ad %d %s'
git log --all --merges --oneline
git log --all --grep=revert -i --oneline
git tag -n
git stash list
git ls-remote origin refs/heads/main refs/heads/codex/milestone1-business-operations-20261129
gh pr list --repo Strength-studio/strength-studio-backend --state all --limit 100
gh issue list --repo Strength-studio/strength-studio-backend --state all --limit 100
gh run list --repo Strength-studio/strength-studio-backend --limit 15
```

When maintaining this reference: update metadata/ref/status and affected domain/API/schema/decision/test/roadmap entries together. Link new evidence, preserve dated superseded records, state what actually ran and what remains unknown, and verify local/pinned links. Do not copy secrets or raw capability-bearing results into appendices. The recipient should finish reading with an identified accepted baseline, reproducible verification path, explicit policy gates and a bounded next implementation task.

### Final handover verification

The final documentation check confirmed all 29 numbered major sections and the dedicated continuation title; all 90 unique backend method/path pairs across C/M/N are represented. It checked 56 local file/directory links, 27 pinned GitHub source links against the corresponding Git objects, and 165 Markdown fragment links, with no missing target. Markdown rendering parsed the tables/headings/fences, and whitespace/table-column checks passed. Private local signing/CSRF/database secret values were compared against both output files without printing them; no match was found. Tracked application/config/schema/test/contract files remained unchanged; the only repository additions are these two handover documents. This document validation does not change the failed database prerequisite or elevate historical/CI evidence into newly executed workflow verification.
