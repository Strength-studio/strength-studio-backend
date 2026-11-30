# Milestone 4 — mobile UI/UX implementation report

30 November 2026. **S12–S15 device-independent implementation is complete; S16 QA and
release preparation is ready for handoff.** Full M4 acceptance remains pending the
approved nonproduction API, Android/iOS environments and manual acceptance below.
No production connection, system SDK installation, signing, submission, merge or
release was performed. [Draft #11](https://github.com/Strength-studio/strength-studio-backend/pull/11)
remains stacked on the unchanged M3 Draft.

Current handoff:

- [S16 QA checklist](milestone-4/qa/s16-qa-handoff.md): Client, Coach, session/storage,
  account switching, network/retry, navigation, RTL, states and accessibility cases.
- [Required infrastructure and networking procedure](milestone-4/qa/s16-environment-and-networking.md):
  read-only Ubuntu findings, exact toolchain, API build configuration, local/staging
  operation, emulator and USB networking.
- [Release preparation](milestone-4/qa/s16-release-preparation.md): reviewable official
  icon/splash candidates, identities/versioning, unsigned/test build procedure,
  future signing requirements, privacy and release checklist.

The dated sections preserve checkpoint evidence. Earlier S12/S13/S14 test counts
and next-slice notes are historical; final verification appears at the end.

## Verified baseline and repository

M3 head `5ba3e8cce1170f2076bf148eaca969a060132de2` is the authorized integration base.
Live GitHub verified M1 Draft #8, M2 Draft #9 and M3 Draft #10 open/unmerged at
`e1bd6b4`, `c2cfab8` and `5ba3e8c` respectively. Their branches, PR descriptions and
acceptance state are unchanged by M4. Original worktree remains on
`fix/booking-future-session-validation` at `487872d`, preserving its two untracked
handover documents. M4 uses branch `codex/milestone-4-mobile-foundation-20261130`
in sibling worktree `Strength Studio Milestone 4`. No applicable AGENTS.md found.

Audit/design checkpoint: `e5aadf4`. The S12 feature and closeout commits follow;
exact final head and Draft PR are recorded in the PR description/delivery message.
No history rewrite, PR merge, protected-branch change, deployment, production access,
real cash/email, signing or store submission was performed.

## Audit and scope

[Detailed audit](milestone-4/mobile-ui-audit.md) inventories every existing screen,
Client/Coach capabilities, navigation, reusable widgets, localization, RTL,
accessibility, tests, security boundaries and debt. It reconciles the historical
handover with current source: mobile workflows are implemented on M3, rather than
missing as older handover snapshots state. Existing API contracts remain authoritative.

The initial audit found an unrelated teal/dark theme, unbundled identity, duplicated
shells/cards/confirmations, bare status states, crowded phone labels, no tablet rail
or root back-to-first-tab behavior, no foundation accessibility/layout tests and an
unfenced overlapping shared-list response. No domain workflow was removed to resolve
these issues. Full Client/Coach information architecture and content polish are S13/S14.

## Design and implemented foundation

[Design specification](milestone-4/design-system.md) describes the official RGB
magenta #A42875, plum #7F2668 and accent #D1208C, white surfaces, charcoal text,
29LT Adir typography, spacing/radius/elevation/icon/touch-target tokens and component
contracts. Brand gray is reserved for borders/decorative use, not small body text.
Semantic state colors include icon/text. Shared components accept localized copy,
use directional alignment and preserve system text scaling.

The supplied horizontal logo is exported from the original PDF, preserving its
artwork and proportions; the supplied Adir Light/Bold files are bundled. Provenance
and checksums are in `apps/mobile/assets/brand/README.md`. No replacement/generated
mark, photos, new dependency or store icon/signing configuration was introduced.

| File / area | Change |
|---|---|
| `lib/design_system.dart` | Central tokens/theme; official logo, section/card/button/field/password/search primitives; notice/error/retry/success, empty/loading/skeleton/status, summary, exact SAR/date, shared confirmation and safe scrollable sheet |
| `lib/navigation.dart` | Explicit Client/Coach destinations and shared responsive shell; phone navigation / wide labeled rail; native pop on pushed routes and root back to first tab |
| `lib/main.dart` | Branded login/fields/errors and shared Client chrome/cards/confirmations; initial device/explicit Arabic locale; role included in Navigator identity; offstage whole-Navigator privacy cover |
| `lib/coach.dart` | Shared Coach shell/confirmations; wrapping window controls and explicitly LTR Riyadh dates within RTL layout; existing roster and command bodies retained |
| `lib/records.dart` | Shared localized loading/error/retry/empty states; request generation fencing; clear old selection on path/API changes; escaped opaque cursor |
| `pubspec.yaml`, assets | Register the official logo and two supplied font weights; dependency lock unchanged |
| `test/foundation_test.dart` | Twelve behavior/accessibility/layout/privacy/race regressions in addition to the unchanged original twenty tests |
| `tool/preview.dart` | Separate synthetic visual-review entry point; fake HTTP and memory-only credentials, no real transport; never imported by production main |
| Documentation/evidence | Audit, design spec, this report, six rendered screenshots, preview instructions |

The shared shell retains all five Client destinations (Home, Memberships, Bookings,
Inbox, Finances) and three Coach destinations (My schedule, My Clients, Inbox).
Unselected phone destinations retain semantic labels/tooltips; very large text uses
icon-only phone labels while keeping destination names accessible. Wide views use a
labeled rail. Language and logout stay available; no Admin/Staff or cross-role screen
is added. Root Back returns to the first destination; existing pushed roster/dialog
Back behavior remains native.

The Navigator remains keyed by identity and now role as well. Same-ID role changes,
account switches, logout and invalidated sessions discard private routes/dialogs.
Inactive lifecycle keeps the route state offstage and under an opaque cover, hiding
painting, semantics and interaction; resume restores the same route. API HTTPS,
secure refresh storage, rotation, epoch fencing and immutable same-key/body retry
implementation are unchanged. Existing exact Membership, no-hold/Admin-review and
Coach latest-return/revision assertions remain intact.

## Historical S12 verification

Flutter 3.50.1 / Dart 3.14 on Linux, no production environment configured.

| Command / check | Result |
|---|---|
| `flutter pub get --enforce-lockfile` | Passed; dependency lock unchanged |
| Baseline `flutter test` before implementation | 20 passed, 0 failed/skipped |
| Final `flutter analyze` | No issues |
| Final `flutter test` | 32 passed, 0 failed/skipped |
| `flutter test test/foundation_test.dart` | 12 passed, 0 failed/skipped |
| `flutter build web --release --dart-define=API_BASE_URL=https://studio.example.invalid/api/v1/` | Passed |
| Isolated preview release compile | Passed; local CanvasKit resources, no external network needed |
| Chrome visual review | Six actual rendered Flutter screens; synthetic data; runtime exceptions 0 |
| `git diff --check`, scoped secret/diff review | Passed before commit |
| Backend/relay regression | No API/schema/relay/backend changes; not rerun locally for this UI-only slice. Inherited full CI is reported on the M4 Draft PR |
| Physical Android/iOS/device storage | Not run; local host lacks Android SDK/Xcode/connected devices. Native CI compiles are not physical-device acceptance |

New cases cover brand text/action contrast, localized password visibility, labeled
Android touch targets, 320px/large Arabic text and keyboard scrolling, five-destination
large-text navigation, Client back behavior, wide Coach role isolation, lifecycle
route preservation/concealment, account switch with a pending private dialog,
same-ID role switch and session invalidation, late filtered read, safe retry/cursor
pagination and RTL exact-money/date/sheet content. They caught a large-Arabic-text
Coach control overflow, now fixed by wrapping rather than clipping. No old security
assertion was weakened or skipped. Font/rendered device/screen-reader testing remains
broader S16 acceptance, not established by software semantics checks.

## Visual evidence

Representative captures are from the compiled Flutter preview at loopback, with
clearly labeled synthetic records, not a live studio account or backend session.
The preview entry point cannot make real HTTP requests. These are implementation
screenshots, not generated mockups.

- [English login](milestone-4/evidence/login-en-390.png)
- [Arabic login](milestone-4/evidence/login-ar-390.png)
- [Client foundation](milestone-4/evidence/client-en-390.png)
- [Arabic Coach foundation](milestone-4/evidence/coach-ar-390.png)
- [Arabic reusable states](milestone-4/evidence/components-ar-390.png)
- [Wide Coach rail](milestone-4/evidence/coach-en-1100.png)

Reproduce using `apps/mobile/tool/README.md`. Private build/test/browser logs remain
outside the repository under `/home/kraken/strength-studio-m4-20261130/logs`.
No credentials, private brand archive or original mockup photographs are committed.

## Historical S12 limitations and next slices

S12 is ready for design/code review; do not begin the full Client redesign until
this foundation is reviewed, as the kickoff specifies. S13 must refine Client Home,
Membership/ledger, Booking/change history, finance, inbox/unread overview and profile
capabilities without inventing unsupported writes. The current reschedule picker
uses only its first bounded session page; full target pagination is a known S13 task.
Some domain text still uses raw detail keys/enum fallback and inline date/money
strings; the shared primitives exist, but complete adoption is part of journey work.

S14 must refine Coach home/overview, schedule, roster and immutable returned history
without adding finance/commission authority. S15 covers exhaustive failure/draft/
keyboard/long-text behavior and persisted language/live language propagation into
already-pushed routes; current route copy is captured when pushed. S16 requires
approved physical-device/network/secure-storage acceptance and app identity/icon/
splash/version/environment/signing/privacy release preparation, with no signing or
store submission authorized here. Production SMTP, attendance timing, off-VPS recovery
and M1/M2/M3 formal acceptance remain their existing gates.

## Historical S12 review handoff

Draft PR: [#11 — branded mobile foundation](https://github.com/Strength-studio/strength-studio-backend/pull/11),
stacked on M3 Draft #10; it is deliberately not merged. Feature commit:
`2cbe1356ffcc0d4083df490da755e42751b0854b`. The final documentation/evidence commit
follows it; exact current head and CI run links are maintained in the Draft PR.
The final local analysis reported zero issues; all 32 tests passed; the final main
web release compile completed in 65.8 seconds. All six screenshots were inspected
at their native dimensions, including Arabic date ordering and wide rail layout.
The browser capture completed successfully with an empty runtime exception list.

```sh
git -C "/home/kraken/Programming/Projects/Strength Studio Milestone 4" status --short
git -C "/home/kraken/Programming/Projects/Strength Studio Milestone 4" rev-parse HEAD
git -C "/home/kraken/Programming/Projects/Strength Studio Milestone 4" log --oneline 5ba3e8c..HEAD
git -C "/home/kraken/Programming/Projects/Strength Studio Milestone 4" diff --stat 5ba3e8c...HEAD
gh pr view 11 --repo Strength-studio/strength-studio-backend
```

Review the audit and design specification first, then the reusable components and
navigation/privacy changes, then the unchanged workflow tests plus new foundation
cases. S12 design/code review is the next handoff; S13–S16 are not started by this
execution. Native CI evidence is separate from physical-device acceptance.

## S13 Client continuation — 30 November 2026

Owner instruction: check where work stopped and carry on after the concrete S12
handoff. Verified S12 HEAD `641b2d7`, clean worktree, open Draft #11 and both final CI
runs green before continuing. Scope/API plan: [S13](milestone-4/s13-client-plan.md).

Client UI is extracted into `client.dart` and typed detail/form/profile widgets in
`client_views.dart`; `main.dart` retains authentication/lifecycle/role dispatch.
The existing five destinations remain. Home provides own account actions, server
unread count, exact Membership summaries and recent Booking history. SESSION balances,
usage and usable-now values come from the server; TIME has no session units. Own ledger
uses paginated `entries`. Booking sections separate availability, own history and
change history. Availability dates stay fixed for the current view. Exact eligible
Membership selection and original request/confirmation bodies remain. Cancellation
no longer depends on an unrelated availability request; rescheduling supports every
bounded target page. Validated reason/target forms keep the original Membership and
leave confirmed Bookings unchanged until Admin decision.

Finance now distinguishes per-purchase obligation/settlement/outstanding/overdue,
installment due/status/recent revisions and separately paginated allocation history.
The purchase nextCursor paginates allocations, not installments: this fixes the old
repeated-installment behavior. Credit is per-source balance/available/held, not an
invented account total. Refund requested/approved/actual payout are distinct. Refund
input supports Arabic numeral normalization with exact decimal strings and no
floating-point conversion; positive format/reason validation precedes explicit
confirmation. Server authority/headroom and unchanged immutable command retry remain
final. No success is shown for an ambiguous result; new writes stay blocked until
same-key/body retry resolves it. Unknown historical prices remain unavailable.

Inbox uses authoritative unreadCount, all/unread filters, read/unread and finite
category navigation to own lists. Locale updates preserve the current email choice;
external email remains paused. Profile GET `me/client-profile` displays only own name/
email and adds language, neutral recovery and logout; no self-edit API is invented.
Shared Records supports safe snapshot headers/typed collections and retries a failed
pagination request with its original cursor while retaining loaded history. Navigation
scroll contexts are keyed to their view/filter within the identity-scoped Navigator.

Executed: Flutter analysis zero issues; **46/46 Flutter tests passed**, zero failures/
skips; main web release compile **58.2s**, separate synthetic preview compile **57.2s**.
Fourteen new cases cover server balances/TIME, Membership history/logout privacy,
correct purchase/allocation pagination, unknown prices, cancellation validation/no
availability dependency, second-page rescheduling, Arabic refund amount validation/
ambiguous same-body/key retry, credit/refund distinctions, own inbox navigation,
read-only profile/language/recovery, small Arabic/large-text layouts, failed-page
cursor retry and safe profile failure/retry. All 32 prior cases remain; the original
Client booking test adds scrolling to the new layout and preserves every authority/
body/idempotency assertion. Backend/API/relay/schema and StudioApi are unchanged;
no additional local backend regression is needed for this UI-only slice. Final
inherited full CI will run at the final continuation head.

Seven actual compiled Flutter captures with synthetic records are in
`docs/milestone-4/s13-evidence`: English Home (phone/wide), Arabic Memberships,
Booking availability, inbox/profile and English finance. Visual review checked
hierarchy, exact values, date direction and account actions. They are not physical-
device or live-backend acceptance. Private evidence: `/home/kraken/strength-studio-m4-s13-20261130`.

Dependencies remain explicit: no global next-Booking index or Client aggregate credit/
debt endpoint; do not derive those from a partial page. Full due-date history and
refund entries exceed currently bounded API payloads and are not claimed complete.
Self-profile editing is unsupported. S14/S15/S16 continue separately; the pending
real-device/API access question does not authorize production access or signing.

## S14 Coach continuation — 30 November 2026

[S14 plan](milestone-4/s14-coach-plan.md) records scope and API limits. Coach keeps
three destinations with scoped today/upcoming/history schedule windows in Riyadh
calendar dates, explicit assignment/history guidance, current Client assignments and
own inbox/unread/preferences. The schedule cannot provide a global attendance count
or every historically served/reassigned record; neither is fabricated. Notification
category actions open own assigned-session lists rather than guessing source IDs.

Roster separates source/session attribution, booking and review status, loaded-page
participant count, cancelled/closed/future gates and exact ATTENDED confirmation.
Coach evidence is explicitly distinct from Admin verification. Pending and verified
records remain read-only. Return history highlights the latest exact reason once,
places explicit acknowledgement beside that reason and preserves schedule revision,
participant revision and reviewedReturnId. History-page errors appear inside the
dialog and retry the same cursor; closing a pending history read drops late UI
updates. Roster pagination retains safe loaded data on transient failures, disables
stale writes, and conceals participants after authorization loss. No finance,
commission or new authority is exposed.

Executed: analysis zero issues; **55/55 Flutter tests passed**, zero failures/skips;
main web release compile **50.9s** and separate preview compile passed. Nine added
Coach cases cover own Riyadh windows, future/closed/cancelled/verified gates, scope
loss, roster/history page retry, exact-return acknowledgement after older history,
dialog close/late response and small Arabic/large-text role isolation. All prior
Client/security cases pass. No original Coach assertion was removed or weakened.

Six actual synthetic Flutter captures were inspected under `milestone-4/s14-evidence`:
phone/wide schedule, Arabic assignments/roster/return dialog and own inbox. The return
capture uses the actual enabled semantic button (rather than its noninteractive
parent container). Runtime/browser console error list is empty. These are not
physical-device or live-backend acceptance. Backend/relay/schema/API protocol and
StudioApi remain unchanged at this checkpoint; final inherited CI follows remaining
M4 code. Private logs: `/home/kraken/strength-studio-m4-s14-20261130`.

The owner explicitly confirmed no approved test API/devices, instructed continuation
through remaining M4 work, requested complete S16 independent QA preparation and a
read-only Ubuntu emulator investigation, and prohibited unapproved system changes.
Physical and iOS acceptance therefore remain external dependencies rather than a
reason to stop development. The S16 handoff will retain them as pending.

## S15 cross-app reliability

Device-independent implementation is complete. UI language is a separate device
preference, with ordered writes and protection against a late stored value replacing
an explicit user choice. Failures leave authentication untouched and failed saves
show nonblocking feedback. Loaded Client detail/profile and Coach roster routes
translate live without changing the identity/role Navigator key.

Session clearing now carries only a safe local reason code. Expiry returns to sign-in
with guidance; explicit logout does not report expiry. Incomplete offline/storage
sign-out does not claim complete local/server revocation. Token rotation, consumption
before refresh, secure persistence-before-acceptance, single-flight refresh, epoch
fencing, ownership and immutable retry identity remain unchanged.

Booking Membership selection, cancellation/reschedule reasons and refund amounts/
reasons stay mounted behind final review. Returning to edit keeps the draft; Back
asks before discarding nonempty unsent changes. Repeated review is guarded. Reviewed
bodies are captured before confirmation; financial drafts remain memory-only and
identity-scoped. Confirmed requests use render-time localized success copy and do
not claim a later status read succeeded. Enabled input boundaries meet 3:1 contrast.

Validation: **66/66** Flutter tests (55 prior + 11 reliability cases), no skips;
analysis clean; main web release including Wasm dry run passed against the reserved
`.invalid` URL. Reliability tests cover ordered preference writes/late reads/failures,
live Client/Coach pushed-route locale, draft review/keep/discard/native-pop simulation,
repeated review, expiry while private details are open, incomplete storage logout,
small Arabic refund form with keyboard/large text, and actual theme boundary contrast.
Existing exact request/revision/ownership/authentication assertions remain in force;
one existing success-copy expectation changed to the new truthful message.

Private logs: `/home/kraken/strength-studio-m4-s15-20261130/logs/`.
The resource-constrained host slowed concurrent compiles; the preview compile was
stopped and rerun serially with `--no-wasm-dry-run`. The main release build completed
successfully with its default dry run. No system settings or packages were changed.

## Final S16 independent handoff and verification

The owner explicitly authorized continued development without devices and prohibited
production access or system installation without approval. All independent QA and
release preparation is complete. [The handoff](milestone-4/qa/s16-qa-handoff.md)
contains **58 pending manual cases** (21 Client, 12 Coach, 15 session/network/isolation,
10 usability/platform). It specifies fixtures, evidence custody and exact acceptance
gates. No device-result cell is marked passed.

[The environment inventory](milestone-4/qa/s16-environment-and-networking.md) records
read-only Ubuntu 24.04/x86_64 findings: virtualization/KVM access, 7.4 GiB physical
memory, no configured Android SDK/AVD/device tools and no approved test API. A local
emulator is plausible but unproven/resource-constrained; no SDK, AVD, package, kernel,
group, firewall or Java configuration was installed/changed. The document supplies
approved local/staging API setup prerequisites, debug-only emulator/USB networking,
HTTPS restrictions, fixture/gated-harness requirements and separate iOS prerequisites.

[Release preparation](milestone-4/qa/s16-release-preparation.md) inventories current
provisional identifiers/version/build settings and provides official-vector icon/
splash SVG/PNG review candidates, repeatable compile commands, future Android/iOS
signing requirements, privacy/security and release checklists. Native launch assets
remain provisional until design/platform approval; these candidates are not native
launch acceptance. No signing key/certificate, registration, store upload or release
was performed.

| Executed independent check | Result / practical limit |
|---|---|
| Flutter analysis, final source | Clean, zero issues |
| Full Flutter API/widget/layout suite, final source `cb0dbb2` | **68 passed**, zero failures/skips (20 original + 12 foundation + 14 Client + 9 Coach + 13 reliability) |
| Environment contract tests | HTTPS accepted; HTTP rejected except explicit debug loopback/10.0.2.2; missing/wrong prefix/user-info/query/fragment/arbitrary LAN rejected |
| Main web release | Passed at S15 `f492960`, including default Wasm dry run and `.invalid` build-time API URL; final exact-head main compile/native regressions are recorded by hosted CI in Draft #11 |
| Final synthetic preview release | Passed at `cb0dbb2`, local CanvasKit resources, `--no-wasm-dry-run`; main and preview were run serially after resource contention |
| Chrome evidence | Live English→Arabic Client detail and Coach roster plus 320px Arabic change validation, using synthetic data only; inspected PNGs in `s15-evidence` |
| Identity candidates | Original PDF vector paths retained; SVG parsed and browser-rendered opaque PNG exports inspected |
| Ubuntu emulator readiness | Read-only preflight; SDK/AVD absent; no emulator was booted |
| Diff/secret review | No backend/schema/relay/package-lock/native signing change, no private credentials, production default endpoint or private fixture data introduced |
| Hosted regression/native compilation | Exact final documentation head and final CI run/job results are maintained in [Draft #11](https://github.com/Strength-studio/strength-studio-backend/pull/11); these compiles do not establish physical acceptance |

Visual review exposed a missing synthetic detail response. The isolated preview now
has a real-shaped synthetic Membership detail. A defensive display regression also
ensures an unknown Membership kind is shown as unavailable, not inferred TIME access.
This adds two checks beyond the earlier 66-test S15 checkpoint. Existing exact-body,
idempotency, ownership and auth assertions remain intact.

Not executed: local emulator (no approved installation/SDK/AVD, limited resources),
physical Android (no device/test API), physical iOS/keychain/VoiceOver (no approved
Mac/device/signing/test API), real radio/USB/ATS/TLS faults, hardware storage and
manual screen-reader/keyboard/app-switcher/process-death acceptance. CI simulator
compile and software mocks are not substitutes. Production DB/API/credentials,
SMTP/payment, deployment, signing and store actions were not accessed/performed.

Exact remaining gates are the six numbered items in the handoff: approved isolated
API/fixtures/harness; approved emulator preparation if chosen; Android and separate
Mac/iOS devices; execution/remediation and named acceptance of pending cases; final
identity/launch/privacy/signing/release approvals; independent review and existing
M1/M2/M3 integration/acceptance. Full M4 acceptance remains pending these gates.
Original worktree and M3 worktree are unchanged. Drafts #8/#9/#10 remain open/unmerged;
M4 Draft #11 is not merged or deployed.
