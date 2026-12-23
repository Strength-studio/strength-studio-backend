# Milestones 2 and 3 implementation report

30 November 2026. S5–S11 implementation is complete within the authorized internal-test
scope. Formal milestone acceptance, independent human review and production/release
readiness remain separate gates. Dated checkpoints below retain historical evidence;
the closeout records the final regression and review state.

## Authorized baseline and review structure

The owner authorized PR #8's unmerged head `e1bd6b48a55e5e61259a9c924a2ef0227f9f684b`
as the integration base, with one worktree and Draft PR per milestone. M1 formal
acceptance remains pending. Main is `1fb9c220a4f234f3eb21d87019376b95b7635c7a`.
M2: `codex/milestone-2-integrity-20261129`, worktree `Strength Studio Milestone 2`,
stacked on M1. M3: `codex/milestone-3-platform-20261129`, worktree
`Strength Studio Milestone 3`, stacked on the completed M2 checkpoint.
Draft PRs are #9 and #10 respectively; both remain unmerged.
Original branches, worktrees and untracked handover files are preserved.

## Decision dependency matrix

The implementation mission supersedes historical planning-only statements for
its explicit approved scope; it does not approve proposals in old owner briefs.

| Decision | Effective boundary / dependency | Gated behavior |
|---|---|---|
| O-01 | SAR exact decimal strings; Asia/Riyadh dates, database clock | New currencies/method-provider identity assumptions |
| O-02, M1-D01 | Retain M1 separate proof/password setup, closed-by-default registration, current-session checks | Real email, production bootstrap, disabled-account reactivation |
| O-03 | Preserve receipt/verification evidence; explicit Admin authorization and allocation; separate activation | Delegated verification, self-verification policy for Staff, unfunded general exception |
| O-04 | Explicit allocation, due-date history, non-expiring source-linked manual credit and reasoned adjustments | Automatic/excess-to-credit conversion and manual-credit cash refund source |
| O-05 | Reasoned Admin cash-backed refunds, reservations, external payout evidence/reconciliation; separate receivable and service decisions | External money movement by application |
| O-06 | Preserve current public catalog and purchase snapshots | Private-offer cardinality/delegation, unrelated offer implementation |
| O-07 | Retain M1 lifecycle and original validity; ledger grant matches activation evidence | Automatic grace, automatic service effect of finance |
| O-08, M1-D03 | Exact Membership, pending requests reserve nothing, Admin confirmation, capacity/commitment locks; lifecycle rejects affected confirmations | Waitlist, timed/replacement holds, unapproved Client cancellation/rescheduling rules |
| O-09 | Mission authorizes ATTENDED verification only, one unit for SESSION, no units for TIME; insufficient/ineligible/currently expired/suspended/terminated fails atomically | Production capture; deadlines, new outcomes, full attendance correction, cancelled-record transitions, notification recipients, retention |
| O-10 | Preserve strict Admin-only private commission boundary | Distribution/calculation and Coach commission views |
| O-11 | Durable inbox/outbox infrastructure, bilingual templates, paused external transport | Actual SMTP sender/credentials, mandatory-category list and reminder schedules/limits |
| O-12 | Daily encrypted backup preparation, off-VPS copy, 30 daily/12 weekly/12 monthly, RPO 24h/RTO target 8h; isolated restore evidence | Production jobs/storage, custody/alerts/provider/cadence without owner setup |
| O-13 | Separate technical/business authority | Production access/designee, mobile release targets and support commitments |
| O-14 | Local disposable implementation/testing only | Deployment, initial go-live, production migrations |
| O-15 | Admin-only activation, no legacy Staff authority | Implicit grants |
| O-16 | Independent concurrent Memberships; no unit/fund transfer across Clients/Memberships | Automatic substitution/borrowing |
| O-17 | Preserve agreed purchase terms and original receivable; explicit adjustments only | Pricing rules, cancellation debt assumptions, repeat-purchase cardinality M3-N02 |
| M1-D02 | Multiple current Coaches per Client, independent scheduled assignment | Expanded historical Coach/finance access |

## Slice plan and acceptance gates

| Slice | Implementation plan | Acceptance / migration / recovery |
|---|---|---|
| S5 | Extend existing attendance, immutable verification + exact Membership ledger in one command; initial grant on activation and evidence-checked backfill; Admin queue, own Client views, adjustments/reversals; ledger-aware commitments | Fresh/upgrade reconciliation, append-only/FK/role checks, last-unit and replay races, all lifecycle/role/scope denials, browser review. Additive migration; roll forward and retain history; no capture enablement |
| S6 | Immutable full purchase installment schedule, separate date revisions, explicit allocation attribution, own/Admin receivable views and overdue queue | Exact total, original terms preserved, partial/full concurrent settlement, Riyadh dates, audit/replay/permissions. Additive migration; never delete settled schedule |
| S7 | Extend existing payment sources into one canonical typed projection; explicit authorization, source-linked correction/reversal, manual credit, reserved cash-backed refunds and independent reconciliation | Source/target caps under finance lock, immutable postings, no duplicate cash/debt/service effects, uncertainty retains holds, migration preserves legacy provenance. No external cash transfer |
| S8 | Transactional recipient inbox/outbox, fenced workers, backoff/terminal failure/replay, bilingual safe templates/preferences and failure visibility | Crash/duplicate/provider-loss tests; paused production transport; no invented essential categories |
| S9 | Flutter secure authentication and own Membership/ledger/financial/inbox workflows; use scoped server booking contracts only within approved policy | SDK analysis/tests/build and ownership/replay/error/RTL evidence; explicitly gate unsupported booking changes |
| S10 | Assigned Coach schedule/roster/history with existing submission/reaffirmation and S5 status; no finance/commission authority | Wrong-Coach/reassignment denials and role/browser/mobile regression |
| S11 | Persisted operational queues/reports/reconciliation, narrow Admin export/audit, readiness distinctions, safe backup/restore preparation | Scoped totals/export/audit/commission denials and isolated restore checks; no claim of production backup readiness |

Shared lock order: identity/session/idempotency, finance account where needed,
payment, purchase/installment/refund, Membership, scheduled session, Booking,
attendance/revision. Re-read after locks and use database wall clock. Durable
source uniqueness supplements HTTP idempotency. No independent mutable balances.

## Evidence and limitations

Baseline remote fetch/PR/worktree investigation completed; PR #8 remains open/Draft
at the authorized head, both remote verify checks successful. Existing PRs #6/#7
are included in M1 and remain intact. No local test result is asserted yet.
Implementation/test/CI results, migrations, API/UI/mobile/security changes,
remaining work and exact review commands will be appended at each checkpoint.

No deployment, merge, real delivery, production connection or migration is
authorized. Production attendance stays closed. Historical milestone evidence
remains intact; this dated report records the new program separately.

## Additional explicit owner decisions during implementation

- **M23-D01 / O-08 (S9):** Approve Client booking requests that reserve nothing
  until Admin approval, and cancellation/rescheduling requests that leave confirmed
  Bookings unchanged until Admin decides. Waitlists and timed holds stay disabled.
- **M23-D02 / O-04 (S7):** Approve only a separate explicit Admin conversion of
  excess authorized payment to credit. Manual-credit cash refunds remain disabled
  until the original-source policy is decided. No automatic conversion.
- **M23-D03 / O-11 (S8):** Approve internal-test in-app notifications to own Clients
  for Membership lifecycle, booking decisions, installment changes and verified
  attendance, and to assigned Coaches for schedule changes/attendance returns.
  Real email and production delivery stay disabled. These recipient/category
  approvals do not settle reminder schedules, retention, mandatory category
  configuration or external delivery credentials.

## S5 checkpoint

Implemented the existing-Coach-submission → Admin review/confirmation → exact
Membership verification/debit → own Client ledger journey. Initial grants carry
Client, Membership, frozen allowance, activation audit, actor, timestamp, policy
and durable source. SESSION balance is ledger-derived, including linked consumption
reversals; TIME never receives numerical units. Confirmed commitments exclude
verified Bookings, avoiding a double subtraction. Missing legacy activation
sources stay quarantined rather than acquiring invented grants.

Database: additive `20261129110000_m2_entitlement_verification`, two immutable
tables, restrictive same-source FKs, one grant/use/inverse, typed source shapes,
nonnegative serialized balances and deferred decision/debit pairing. Reviewed
fresh migration and historical adoption/replay; originals remain unchanged.
Application rollback must drain new writers and retain the schema/evidence. An
older booking binary is unsafe after usage/adjustment postings because it uses
initial allowance; disable booking writes before any rollback to such a binary.
Do not remove entries, revert migrations or restore obsolete allowance accounting.

Security: Admin-only verification/adjustment; Client-own field-limited reads;
existing Coach assignment/history and Staff denials preserved. New Dashboard
commands bind Origin/Host, CSRF, current actor and immutable retry key/body;
identity changes conceal the workspace. UI has explicit individual confirmation,
ineligible reasons, exact Membership/history, same-key retry and conflict states.
No bulk action or production capture is enabled. Mobile consumes the documented
scoped API in S9; no Flutter implementation is claimed at this checkpoint.

Executed validation so far (private logs under
`/home/kraken/strength-studio-m23-20261129/logs`): baseline both builds and 154 backend
cases passed; S5 both builds, TypeScript through builds, Prisma schema validation,
20 final targeted backend cases and 8 targeted Dashboard/Chrome cases passed,
zero failures/skips in those final runs. Repeated OpenAPI generation is byte-stable;
source/contract diff and whitespace review passed. Full backend/Dashboard regression
completion and checkpoint commit are recorded below when available. Earlier failed
fixture/deferred-route expectations were corrected to assert the new implemented
contract; no test or business assertion was removed to bypass a failing rule.

S5 regression closeout: the full backend run completed **172/173 passing**, with
one historical M1 fixture failure caused by host `current_date` after Riyadh
midnight. The fixture now uses one materialized database timestamp converted to
Asia/Riyadh; the complete affected lifecycle suite passed **7/7** unchanged business
assertions. The final S5 source-integrity suite passed **20/20**. Full Dashboard
regression completed **65/66 passing**; one existing Attendance Chrome filter was
submitted before initial loading/hydration completed. Waiting for its enabled
control fixed the test; its full attendance/account-switch case passed **1/1**.
The earlier targeted Booking/Attendance/S5 suite passed **8/8**. No failure remains
unexplained or bypassed; final cross-milestone regression will repeat both suites.
The inspected Client ledger screenshot is in private evidence. Schema validation,
byte-stable OpenAPI, whitespace/source review and changed-file credential scan
passed. No mobile build applies to this API/Dashboard slice. New CI has not yet run.

## S6 implementation and review boundary

S6 preserves immutable agreed purchase terms and records a separately evidenced,
complete installment plan before allocation. One plan per positive purchase;
original amounts/dates never update. A funded, unscheduled purchase must first
resolve its existing allocation through the separate S7 correction workflow; S6
does not guess how to distribute historical funds. Due-date changes append
reasoned, revision-checked Admin records. Receivables/overdue derive from the
backend Riyadh clock, original obligations and exact allocations. Client reads
are own-only and exclude agreement evidence, internal reasons and Admin identities.

Migration `20261129120000_m2_installments` adds plan/installment/due history and an
optional installment target to the existing allocation source. It introduces no
second settlement balance/ledger. Restrictive target FKs, full-schedule deferred
checks, per-target/payment/purchase caps and append-only runtime privileges protect
writes. SAR 0 purchases reject positive allocation, closing the old overfunding
exception. Historical defensive-overfunding tests now import their deliberately
corrupt fixture with the isolated owner and restore the trigger before exercising
the unchanged API rejection assertions. Original allocation sources are retained.

API/UI: `/finance` supports Admin agreed schedule entry, original/revised date
history, reasons, receipt/verification and explicit installment allocation, overdue
filters and allocation history; Clients have own safe summaries/details/history.
List/detail/history are bounded and paginated. Current actor/Origin/Host/CSRF,
current-session authorization and immutable retry intents are retained.

At first targeted verification, both builds and **9 S6 backend tests** passed;
the S6 Dashboard relay + Chrome journey passed **2/2**. Added concurrent-schedule
and historical migration preservation coverage are included in the broader run.
Final checks/commit and S7 authorization cutover evidence follow below. Production
migrations, mobile release and real cash movement are not part of this checkpoint.

S6 broader regression completed **184/185 passing**, with the one remaining legacy
corrupt-overfunding import subsequently updated to the isolated-owner fixture helper.
The original defensive rejection assertion is preserved. Final affected regression
results are appended at checkpoint. [S7's exact source/effect contract](milestone-2-financial-contract.md)
defines the next migration's canonical projection, lock order, compatibility,
correction and payout reservation/reconciliation controls before implementation.

S6 checkpoint validation: final affected backend run passed **14/14** (including
all 11 installment cases, migration replay/preservation, concurrent scheduling and
legacy funding regression), zero failures/skips. Both builds and schema validation
passed; S6 relay/Chrome passed **2/2**; repeated OpenAPI generation was identical.
The original 185-case broader run's sole fixture failure is resolved and retested.
No source/application assertion was weakened. Bounded-history review, diff review
and whitespace checks passed. The final program regression will rerun all suites.


## S7 resumed checkpoint — 30 November 2026

Recovered the interrupted S7 implementation in the existing M2 worktree. Prior
backend regression evidence is 213/213; prior Dashboard evidence was 69/70. The
failed credit browser case exposed shared focus revalidation remounting uncontrolled
form drafts. Revalidation now conceals the workspace while retaining same-actor
drafts; a changed identity still clears access and pending intent. Financial
commands capture their body before the confirmation dialog. The browser regression
now explicitly checks draft preservation across focus and lost-response same-key
recovery. Current run results and review SHA follow when complete.

S7 adds explicit Admin payment authorization (verification alone is nonspendable),
reviewed physical receipt namespaces and global source claims, immutable compensating
postings, Staff-granted correction requests with separate Admin initiation/decision,
manual and cash-backed credit, explicit reallocation, reserved refunds with a single
execution claim, uncertainty/partial payout reconciliation and evidenced returns.
`financial_posting` normalizes original sources without duplicating a writable
balance. `/financial-integrity` provides Admin actions and own Client safe history;
`/finance` integrates eligible funding and preserves malformed historical purchases
as requires-review rows with unknown amounts, leaving valid purchases accessible.
No external payout or entitlement/lifecycle change occurs as a finance side effect.

Migration `20261129130000_m2_financial_integrity` preserves original sources and
legacy allocations, quarantines absent historical authorization, protects exact
source/target caps, source-linked compensation, append-only privileges, audit pairing
and durable identities. Review the financial contract before applying it. Roll
forward; drain writers before a binary rollback and retain all evidence. The local
test template is preserved; migrations run only against isolated disposable clones.

CI previously ran only Foundation integration. The integration script now includes
all backend integration files serially, and CI additionally runs the Dashboard HTTP
and Chrome suites. CI results remain pending until a remote run completes.

S7 resumed verification: both production builds (including TypeScript) and Prisma
validation passed. Complete backend units/integration passed **213/213**, complete
Dashboard HTTP/Chrome passed **70/70**, zero failures/skips. After the malformed
purchase amount display/type change, affected S6/S7 Dashboard cases passed **4/4**.
The Client credit screenshot was inspected. OpenAPI was regenerated; final stable
hash, whitespace/credential review, commit and Draft PR are recorded at closeout.
Source integrity cases include fresh migrations, historical schema construction,
concurrent allocation/credit/refund/correction races, immutable originals, scoped
Client reads, Staff/Coach denials and transactional audit rollback. No remote CI
pass is claimed before an actual run. M3 begins only from this M2 checkpoint.

Exact resumed commands use Node 22.23.5 and the existing private disposable PG17
configuration at `/home/kraken/strength-studio-m23-20261129/test.env` (never commit it):

```sh
pnpm build
node --env-file=/path/to/test.env --test --test-concurrency=1 apps/backend/test/*.unit.test.cjs apps/backend/test/*.integration.test.cjs
STUDIO_TEST_CHROME=/path/to/chrome node --env-file=/path/to/test.env --experimental-websocket --test --test-concurrency=1 apps/dashboard/test/*.integration.test.cjs
STUDIO_TEST_CHROME=/path/to/chrome node --env-file=/path/to/test.env --experimental-websocket --test --test-name-pattern='S6|S7' apps/dashboard/test/catalog.integration.test.cjs
pnpm openapi
```

Final S7 closeout: the network-failed identity recheck conceals data and offers a
reload on the financial workspace; successful same-actor rechecks retain drafts.
After this final UI guard change, affected S6/S7 and M1 Chrome workflows passed
**10/10**, zero failures/skips; both builds passed. Repeated OpenAPI SHA-256 is
`544fb4c575eec8aeea376a0e480bfbc74338ed61786fa48803d8c7962f9c91da`.
Staged whitespace and changed-file credential-pattern review passed. The M2
implementation is internally verified; formal owner acceptance remains pending.


M2 delivery: Draft PR #9 is stacked on unmerged Draft #8 at `0d4bd13`. The first
remote PR verify run passed; the simultaneous push run passed all backend tests
and 69/70 Dashboard cases, failing only the initial cold Chrome process launch
(6-second DevTools port timeout before application interaction). The browser helper
now gives process startup 30 seconds while retaining all 6-second application
assertion waits. This does not retry or weaken any application/security assertion.
The changed startup helper is checked with the affected Client history case.


## S8 checkpoint — 30 November 2026

M3 branch `codex/milestone-3-platform-20261129` advanced without rewriting history
from M2 `2a8bdc3`. Durable recipient outbox insertion is transactional with approved
source audit events. PostgreSQL `SKIP LOCKED` leases, fenced acknowledgements,
expired-lease recovery, capped retry/backoff and explicit terminal failure preserve
work across worker failure. Inbox insertion and delivery acknowledgement are atomic
and unique per recipient/source/channel. No Redis dependency is introduced: this
uses the same PostgreSQL delivery boundary already present in onboarding, so Redis
loss cannot discard its authoritative jobs. A future queue may carry wake-up hints.

`20261130100000_m3_notifications` adds outbox, own inbox and preferences with
restrictive FKs, source uniqueness, immutable runtime source columns and no delete
privileges. No historical event backfill or arbitrary payload copying occurs.
Approved recipients/categories are M23-D03 only; templates contain generic safe
Arabic/English text and version 1. Internal reasons, money, proof/token material,
commission and unrelated identities are excluded. Own read/unread and locale/email
preferences are scoped/current-session checked. No mandatory category policy or
reminder cadence is invented; operational inbox messages cannot be disabled.

`/notifications` provides inbox pagination, unread count, language/preferences and
Admin paused/failure inspection with reasoned, audited internal-job replay. The
finite relay preserves Origin/Host, CSRF, current actor, body/query bounds and same-key
retry. RTL applies to Arabic messages. All external email jobs remain PAUSED; only
an explicitly supplied isolated-test transport can exercise email behavior. No
production dispatch timer, SMTP credentials, real adapter or public dispatch route
exists. This completes the approved internal-test boundary; live email setup remains
blocked by sender/provider/custody/mandatory-category decisions and authorization.

Executed checks: both builds passed; **12/12** focused backend integration cases
passed, including actual domain-audit/outbox rollback, source uniqueness, concurrent
claim, stale lease acknowledgement, capped transport failures, safe bilingual fake
email, default pause, disabled-recipient suppression, own-only read/unread/cursors,
Admin replay and runtime mutation/delete denial. Dashboard HTTP/Chrome cases passed
**2/2**, including own inbox, read persistence, Arabic preference and no private-note
leakage. New-schema clone upgrade ran in the fixtures; fresh/full program regression
and remote CI follow at final closeout. No exactly-once external delivery claim.

S8 closeout: Prisma schema validation and repeated OpenAPI generation passed
(stable SHA-256 `0d97611488cdcb3adeb5def3cf134e0cbc019b3fc7d41b1761a026f2bb120fdc`).
The final source-uniqueness fixture rerun passed 12/12; the final Dashboard build
passed after explanatory copy cleanup. RTL screenshot inspected; staged whitespace
and credential-pattern scans passed. Both M2 remote verify runs at `2a8bdc3` now
passed, including all backend and Dashboard/Chrome checks. Production gates remain.


## S9 Client checkpoint — 30 November 2026

Implemented own Client session availability, exact-Membership choices and PENDING
Booking requests using the existing BookingService eligibility/locks. Requests
reserve no seats or units; separate Admin approval remains mandatory. New immutable
cancellation/rescheduling requests preserve the original Booking until an explicit
Admin decision. Approval rechecks source state, verification absence, database time,
lifecycle/allowance and target capacity; cancellation and same-Membership replacement
commit atomically with the decision/audits/notifications. Failed target validation
rolls everything back. Rejection preserves service state and own history excludes
Admin notes. Waitlist, timed holds and automatic substitution remain absent.

Migration `20261130110000_m3_client_booking` adds source-linked immutable request and
decision evidence, restrictive FKs, guarded active-Client requests and deferred exact
replacement pairing. Runtime cannot edit/delete either history. No existing Booking,
Membership, grant or financial history is backfilled or rewritten. Roll forward;
disable new change writers before any binary rollback and retain evidence.

`/booking-workflows` provides scoped Client request/history forms and Admin change
review with original/target context, reasons, explicit confirmation, same-key lost
result recovery and conflict feedback. Lists paginate; the relay has finite exact
paths, field/query bounds, current actor, Origin/Host and CSRF. Booking decisions
also use S8 approved safe notifications.

The Flutter placeholder is replaced with a Client application: secure-storage
refresh authority scoped to the configured HTTPS API, access in memory, single-flight
rotation, consumed-token persistence before refresh, late-result fencing and safe
logout; explicit same-body/key retry for ambiguous commands; Arabic/English/RTL and
accessible loading/empty/error states; own Membership/ledger history pagination,
used/remaining units (none for TIME), own installment/payment/credit/refund views,
unapplied refund requests, own inbox/read status/preferences and exact Membership
booking/change requests. Recovery uses the existing public enumeration-safe API and
does not claim email was delivered. Public registration stays closed. Android storage
backup is disabled; release signing is deliberately unconfigured. Provisional bundle
identities are development-only. No native release or deployment is claimed.

Executed checks: both application builds/TypeScript passed; **11/11** Client booking
integration cases and **2/2** Dashboard HTTP/Chrome cases passed after final query/UI
changes; Flutter analysis has zero issues, **17/17** API/widget tests passed, including
concurrent refresh, refresh ambiguity, logout races, source-preserving retry, exact
Membership selection, language preference preservation and RTL. Web release compile
passed (Flutter 3.50.1 / Dart 3.14.0). Android debug compile was attempted locally and
blocked by no Android SDK; Linux cannot run the iOS/Xcode compile. The public
repository CI now includes analysis/tests/web and native Android debug/iOS unsigned
simulator compile jobs on prepared runners; those results remain pending. Device,
secure-storage integration and owner release acceptance remain separate.

S9 closeout: final affected backend 11/11 and Dashboard 2/2 passed, zero failures/skips.
Prisma validation and repeated OpenAPI generation passed (stable SHA-256
`4ead1ab1071f7e59eea0ad2af8e406e048a62474c051c655e4d3a01e5bdc93c1`).
All 17 final mobile API/widget cases passed and analysis reported no issues; web
release compile passed. Staged whitespace and credential-pattern scans passed.
CI adds prepared Linux Android and macOS unsigned simulator compiles to resolve
native-toolchain validation without connecting to production or store accounts.
Native results remain pending. A code-native studio monogram replaces scaffold icons.

## S10 checkpoint — 30 November 2026

Flutter Coach accounts now have their own assigned schedule, current Client-assignment
list and inbox navigation. Assigned/served session roster and immutable history reuse
the existing scoped API, including safe Client display, Booking status and
unsubmitted/pending/returned/verified evidence. ATTENDED submission uses exact server
schedule/participant revisions and the server capture/time boundary. Reaffirmation
shows the exact latest return reason and requires explicit acknowledgement of that
return ID before a new ATTENDED revision. Neither action grants verification,
Membership, Booking decision, finance or commission authority. Availability requests
remain absent because their policy is unapproved. Dashboard Coach attendance gains
inbox navigation; existing operational pages are retained.

Shared mobile record pagination was extracted for Client/Coach use. Account identity
now keys the Navigator: logout/account change removes all pushed pages and dialogs.
A lifecycle overlay conceals the entire Navigator rather than only its home route.
The new privacy regression proves a pushed roster disappears on logout.

Executed: both application builds/TypeScript passed, existing affected entitlement/
role backend regression **22/22** and Attendance/inbox Dashboard regression **6/6**
passed. Mobile analysis has zero issues; all **20/20** API/widget tests passed,
including exact Coach submission, required latest-return acknowledgement and pushed-
route logout privacy. Flutter web release compile passed. Prior S9 remote Android
debug and unsigned iOS simulator compile jobs passed; complete S10 native reruns and
program regression follow. No schema/API/business-policy change is introduced by S10.

One simultaneous M3 CI verify run passed; the other exhausted the 30-second overall
browser case envelope during its initial cold Chrome launch. Startup now disables
first-run/background/component-network work and has a 60-second overall case envelope
matching the already bounded 30-second launch allowance plus application interaction.
All 6-second application condition waits and security assertions are unchanged. The
final full Dashboard regression and remote CI will verify this harness adjustment.

## S11 checkpoint — 30 November 2026

The Admin operations center now provides bounded, filtered persisted queues for
Booking/change review, pending/returned Attendance, expired/suspended Memberships,
receipt verification, authorized unapplied funds, overdue installments, refund
review/uncertainty, financial corrections and failed/paused notifications. Links
open existing decision workflows. Reports use canonical sources in one SQL snapshot,
exact SAR strings, explicit invalid-price exclusions and separate receipt,
authorization, settlement, credit, hold, payout and debt totals. Ledger totals cover
all statuses and are labeled accordingly. Operational audit uses explicit action
and primitive-field allowlists. Admin reasoned JSON exports preserve their original
immutable bounded snapshot and require the current exporting Admin to download.
Readiness exposes safe migration metadata while marking production backup
UNATTESTED, email PAUSED and deployment NOT_AUTHORIZED.

The encrypted recovery harness accepts only disposable loopback test databases.
It streams a PostgreSQL custom dump into AES-256-GCM ciphertext, authenticates the
manifest with a separate derived MAC key, and authenticates ciphertext before
creating a fresh restore target. External keys/files have private permissions.
It compares 17 source counts plus canonical financial/ledger totals and restores
runtime append-only privileges. Wrong keys and altered ciphertext fail before
creating any database. Retention only proposes the union of 30 daily/12 ISO-week/
12 monthly selections; no archive is deleted. Production daily/off-VPS jobs,
key custody, alerts and RPO/RTO remain owner setup gates.

Executed S11 targeted regression: **9/9 backend** and **2/2 Dashboard HTTP/Chrome**
passed; encrypted nonempty backup/restore and **3/3 Python unit checks** passed.
The final restored fixture contained 26 migrations, 19 audits, 6 users, 1 Booking,
1 Membership, 1 ledger entry, 4 receipts, 2 purchases, 1 allocation, 1 credit lot,
1 authorization, 1 financial posting, 1 refund, 4 outbox rows and 3 exports.
Restored ledger units 5, credit 10.0000, receivable 180.0000 and settlement 20.0000
matched the idle source. Runtime append-only privilege verification passed.
This local rehearsal does not attest production backup availability or RTO.

## Program closeout and acceptance limits

| Slice | Implemented outcome | Internal-test acceptance |
|---|---|---|
| S5 | Attendance verification and atomic entitlement ledger | Backend and browser regression |
| S6 | Installments, due revisions and receivables | Backend and browser regression |
| S7 | Financial integrity, corrections, credits and refund reservation/reconciliation | Backend and browser regression; no external cash movement |
| S8 | Transactional outbox and scoped bilingual inbox | Leases/retries/redaction/browser regression; email paused |
| S9 | Own Client booking/change requests and Flutter workflows | Backend, browser and mobile tests; native CI compiles |
| S10 | Assigned Coach attendance/return workflows | Scope/revision and mobile tests; native CI rerun |
| S11 | Admin queues/report/audit/export and recovery rehearsal | Backend/browser and encrypted isolated restore |

Final local backend verification passed **15/15 unit and 230/230 integration** cases,
including fresh/upgrade migration and encrypted restore. Flutter analysis has no
issues and all **20/20** API/widget tests passed. Python backup checks passed **3/3**.
The initial full Dashboard run passed 75/76 and exposed the S7 initial-loading
window; its bounded fix passed both affected cases. Complete corrected Dashboard
regression is recorded in the closeout below. Current remote CI evidence is linked
on Draft PR #10 and summarized in its final description.

All work stays in reviewable commits and stacked Draft PRs. No production database,
real delivery, external payment, protected branch, PR merge, deployment, store
signing or store submission was performed. Implementer review is complete for the
changed authority/immutability/redaction paths; independent human review is still
pending and is not represented as performed. Formal M1 acceptance, production
attendance timing, SMTP/provider/sender/mandatory notification policies, backup
storage/custody/monitoring and real-device/native release acceptance remain open.
S7 browser follow-up — 30 November 2026: initialize Client finance loading as busy
and refuse submissions while disabled. Browser acceptance now clicks an enabled
submit button, preserving real browser disabled-field semantics. This closes the
initial-effect timing window that could otherwise omit form fields. Both affected
S7 HTTP/Chrome cases passed; duplicate-credit and identical retry assertions remain.


Final schema validation passed. Two OpenAPI regenerations were byte-identical
(SHA-256 `2533f813dae8ad18cfe548a7a5335b5bb86ada28a4bbbcda532578c458ebd6ff`).
The second prior S9 iOS CI job was never acquired by a hosted runner (GitHub macOS
capacity annotation); it ran no build steps. The first S9 iOS simulator compile
passed. Final S10/S11 native CI is a fresh run, with no signing or store access.

CI runner follow-up: pin Linux to Ubuntu 24.04 for the documented PostgreSQL/Android
toolchain. Use the supported `macos-15-intel` simulator runner after observed hosted
arm64 capacity failures; this is unsigned compiler validation, with no release
architecture/device claim. Runner label source:
https://github.com/actions/runner-images/issues/13045 .


## Final delivery inventory

| Slice | Status | Backend | Database | Dashboard | Mobile | Tests | Documentation |
|---|---|---|---|---|---|---|---|
| S5 | Internal-test complete | Exact ATTENDED verification and entitlement commands | Immutable source-linked grants/consumption/inverses | Attendance and own ledger | Client ledger and Coach submission integrated in S9/S10 | Integration/concurrency/Chrome | API, rules, schema, report |
| S6 | Internal-test complete | Agreed installments and receivables | Schedule/due-date/allocation sources | Finance journey | Own installment history | Integration/Chrome | API, financial contracts |
| S7 | Internal-test complete | Authorization, compensation, credit, reserved refunds, reconciliation | Conserved canonical postings and append-only sources | Explicit reasoned finance workflows | Own safe credit/refund views | Integration/concurrency/Chrome | Financial source/effect contract |
| S8 | Internal-test complete | Transactional outbox/leases/retries/inbox | Additive outbox/inbox/preferences migration | Own inbox/Admin failures | Bilingual own inbox | Lease/failure/redaction/Chrome | Notification contract |
| S9 | Internal-test complete | Exact own Booking/change requests and Admin decisions | Immutable change request/decision | Client/Admin request review | Flutter Client workflows | Integration/concurrency/Chrome/API/widgets | Client contract/mobile guide |
| S10 | Internal-test complete | Existing assigned Coach authority reused | No new migration | Existing attendance plus inbox | Coach schedule/roster/return workflow | Scoped backend/Chrome/API/widgets | Coach contract |
| S11 | Internal-test complete | Persisted queues/report/audit/export/readiness | Immutable export and safe migration metadata | Admin operations center | Existing mobile scope retained | Integration/Chrome/encrypted restore/Python | Operations/recovery contracts |

Final local commands (Node 22.23.5, isolated PostgreSQL 17; private `.env` and
external backup key/toolchain configuration, never production):

- `pnpm verify`: database generation, backend/Dashboard builds, **15 passed / 0 failed /
  0 skipped unit**, **230 passed / 0 failed / 0 skipped integration**.
- `pnpm test:dashboard`: full corrected HTTP/Chrome run **76 passed / 0 failed /
  0 skipped** (158.94 seconds).
- `flutter analyze` in `apps/mobile`: zero issues.
- `flutter test` in `apps/mobile`: **20 passed / 0 failed / 0 skipped**.
- `flutter build web --release --dart-define=API_BASE_URL=https://studio.example.invalid/api/v1/`:
  passed at S10; subsequent mobile changes are documentation only.
- `python -m unittest discover -s infra/backup` with pinned cryptography 50.0.2:
  **3 passed / 0 failed / 0 skipped**.
- `node --env-file=.env apps/backend/node_modules/prisma/build/index.js validate --schema apps/backend/prisma/schema.prisma`:
  passed. `pnpm openapi` twice: unchanged stable snapshot hash above.
- `git diff --check` and tracked-file comparison against actual private configured
  signing/CSRF keys: passed, zero credential matches.

Local Android debug compilation was attempted but no SDK is installed. Local iOS
compilation was not run because this host is Linux; prepared CI performs unsigned
simulator compilation and Android debug compilation. Real device/keychain integration,
SMTP delivery, actual payouts, production restore/RPO/RTO and store acceptance were
not run because they require the explicitly gated infrastructure/owner acceptance.

Repository review state: M1 base `e1bd6b48a55e5e61259a9c924a2ef0227f9f684b` remains
Draft #8; M2 final code `c2cfab8438b67743098ebe86ea0c219d42876ef4` is Draft #9;
M3 merges that M2 history and contains S8 `69e255b`, S9 `9c8bbbd`, S10 `1464fa4`,
S11 `b33918d`, integration merge `86a8669` and runner pin `32f364f`.
The final documentation commit follows those code checkpoints. Exact current HEAD
is available through `git rev-parse HEAD` and the Draft PR head. Both milestone trees
are clean at delivery; the original worktree retains its original two untracked
handover files and original branch/HEAD.

Review without changing any branch or database:

```sh
git -C "/home/kraken/Programming/Projects/Strength Studio Milestone 2" status --short
git -C "/home/kraken/Programming/Projects/Strength Studio Milestone 2" log --oneline e1bd6b4..HEAD
git -C "/home/kraken/Programming/Projects/Strength Studio Milestone 2" diff --stat e1bd6b4...HEAD
git -C "/home/kraken/Programming/Projects/Strength Studio Milestone 3" rev-parse HEAD
git -C "/home/kraken/Programming/Projects/Strength Studio Milestone 3" log --oneline c2cfab8..HEAD
git -C "/home/kraken/Programming/Projects/Strength Studio Milestone 3" diff --stat c2cfab8...HEAD
gh pr view 9 --repo Strength-studio/strength-studio-backend
gh pr view 10 --repo Strength-studio/strength-studio-backend
```

Review [Draft #9](https://github.com/Strength-studio/strength-studio-backend/pull/9)
first, then [Draft #10](https://github.com/Strength-studio/strength-studio-backend/pull/10).
These commands do not authorize merging either PR.

Remaining risks and next work: the large stacked change needs independent human
review and formal M1 business acceptance before any integration decision. Mobile
bundle identities/signing and physical-device secure-storage/lifecycle acceptance
remain release work. The local recovery rehearsal uses an idle fixture; it does
not prove production off-VPS storage, consistent comparison during live writes,
key custody, monitoring or recovery duration. PostgreSQL outbox dispatch remains
explicit internal-test infrastructure without a production scheduler or SMTP
provider. Bounded JSON exports are snapshots, not unbounded accounting statements.
Historical invalid purchase terms stay quarantined for explicit review.

Owner next actions: review/accept the M1 baseline and M2/M3 business behavior, assign
an independent reviewer, decide production attendance deadlines and notification
provider/sender/mandatory/reminder policies, approve backup storage/key custody and
mobile bundle/release targets. Next developer: address review findings, run real
device acceptance with approved nonproduction API, configure/rehearse approved
external delivery and off-VPS recovery with production actions still disabled, then
prepare a separately authorized deployment/release plan. No additional production
authority is inferred from this internal-test implementation.


Corrected full Dashboard closeout: **76/76 passed**, zero failures, cancellations or
skips. This run included S7 loading/credit retry, S8 inbox, S9 Booking changes,
S11 operations/export/readiness and all prior authentication/role/CSRF/relay cases.
Private test logs and encrypted rehearsal artifacts remain outside the repository
under `/home/kraken/strength-studio-m23-20261129`; signing/CSRF keys and database
credentials are not part of the handoff or commit history.
