# M4 S12 mobile UI/UX audit

30 November 2026. Inspection base: M3 `5ba3e8cce1170f2076bf148eaca969a060132de2`.
M1/M2/M3 Draft PRs #8/#9/#10 are open and unmerged; verified against live GitHub.
Original worktree remains on `487872d` with two untracked historical handovers.
M4 branch `codex/milestone-4-mobile-foundation-20261130` has a separate worktree.
No applicable AGENTS.md was found in the project or its ancestors.

## Evidence and architecture

Read the dated M2/M3 implementation report, original developer/API handovers,
current API contract, all six mobile library files, all four existing test files,
Dashboard workspace conventions and the supplied 16-page visual identity guide.
The historical handovers predate M2/M3: their missing-mobile statements are historical,
not the current implementation. Current source and verified M3 CI are authoritative.

Flutter 3.50.1/Dart 3.14, material_ui, http and flutter_secure_storage; no state/router
framework. `StudioApp` observes lifecycle and API identity. `StudioApi` owns HTTPS
configuration, memory access tokens, secure refresh storage, single-flight rotation,
epoch fencing, sign-out and immutable pending command retry. `main.dart` (1,077 lines)
contains login and Client shell/dialogs, `coach.dart` (609) Coach shell/roster/history,
`records.dart` (103) shared bounded pagination, `strings.dart` (142) bilingual labels,
error/status text and Riyadh display time. Four test files contain 20 API/widget cases.

## Screen and capability inventory

| Surface | Existing behavior | Foundation issue / later work |
|---|---|---|
| Missing API configuration | Safe neutral message; no default server or private data | Bare centered text; use branded information state |
| Session restore | Credential restore and semantic progress | Bare spinner; shared loading state |
| Login / recovery | Email/password, language, verified-account guidance, enumeration-safe recovery, offline logout caveat | No official logo; teal/dark seed; password cannot be revealed; sparse focus/spacing/status hierarchy |
| Client Home | Own email, Membership summaries and recent Bookings | Long repeated records/refresh controls; detailed hierarchy S13 |
| Client Memberships | Exact own SESSION balance/usage or TIME without units, validity/status, review flags | Primitive fields/IDs and plain status text; detail layout S13 |
| Membership/ledger dialog | Paginated source history; server values | Large generic scroll dialog; preserve behavior, polish S13 |
| Client Bookings | Upcoming 30-day sessions, exact eligible Membership, pending request confirmation, own history and separate change requests | Dense cards and multiple lists; available-session target pagination only first 100 in change picker; S13 dependency |
| Booking/change dialogs | Exact selection, explicit no-hold policy, cancellation/rescheduling reason, Admin review | Repeated confirmations/validation; full journey S13 |
| Client Finances | Purchase/installments, payments, credit, refunds, own history and unapplied refund request | Repeated money/date strings and generic cards; no local balance logic; S13 |
| Client Inbox | Own safe messages, read/unread, locale preserving email choice, paused delivery disclosure | No unread overview/category navigation; API returns unreadCount but UI does not use it; S13 |
| Coach Schedule | Assigned window, earlier/later navigation, paginated server sessions | Plain range/rows; overview and schedule treatment S14 |
| Coach My Clients | Own current assignments only | Minimal list; fuller safe roster context S14 |
| Coach Inbox | Own messages/read state/preferences | Repeated inbox widgets; consolidate journey S14 |
| Coach roster route | Assigned/served exact session and participant revisions, server capture gate, ATTENDED command | Pending/returned/verified text lacks shared status treatment; S14 |
| Coach history/return dialog | Immutable paginated history, exact latest return reason acknowledgement and reaffirmation | Dense generic dialog; keep authority and exact revision assertions |

## Navigation and security-sensitive state

Client bottom navigation: Home, Memberships, Bookings, Inbox, Finances. Coach: My
schedule, My Clients, Inbox. Client shell dispatches to CoachHome only for COACH;
StudioApi rejects unsupported roles. Coach roster uses a pushed MaterialPageRoute;
details and commands use dialogs. No custom deep links or independent router.
Identity-keyed MaterialApp removes pushed routes on logout/account switch; whole
Navigator is covered while lifecycle is inactive. These controls must remain.

Root tabs have no explicit Android back-to-first-destination behavior. No tablet rail.
Each shell duplicates top actions/navigation. Destination labels are crowded with
five entries at narrow widths, especially Arabic. Language changes rebuild shell
labels but pushed-route Copy is captured; live language switching within pushed
routes is future S15 work. No new profile/settings destination should be invented
in S12. App currently shows own email; profile editing is not a completed mobile API
journey and must remain an explicit S13 dependency.

## Design, localization and accessibility findings

Teal/dark generated Material palette conflicts with the supplied white, charcoal,
magenta/plum identity. No bundled brand assets/fonts or centralized space/radius,
elevation/icon tokens. 8/12/16/20/24 values repeat across widgets. Cards, headers,
errors and loading indicators are duplicated. Material widgets supply some semantics,
but state announcements, password visibility, touch-target/small-screen/large-text
checks and component-specific accessibility tests are absent. Empty states are
plain lines; no shared error/retry/success/info panels, skeleton, status chip or sheet.

Arabic/English strings and Material localization delegates already exist; directional
layouts largely rely on inherited Directionality. Raw enums can fall back to English;
several detail keys remain untranslated. Dates use server-domain Riyadh +03 display,
not the user's device timezone; preserve this business convention. SAR strings must
remain exact; no floating-point formatting/recalculation. Long IDs should retain
selectability and explicit LTR presentation when wrapped by shared components.

Records shows existing rows while loading/retrying; a changed-path in-flight read is
not fenced, so an older response may replace a new selection. Fix bounded request
generation within the shared foundation and test actual overlapping requests.
API identity/refresh fencing remains untouched. Existing command handlers plus API
pending intent prevent fresh duplicate commands; do not replace them with optimistic
success. Network error text must remain safe local copy, not provider payloads.

## Test baseline and debt

Existing tests cover HTTPS/scope validation, refresh single-flight/ambiguity/storage
failure, logout/late results, immutable command body/key retry, Client exact Membership,
inbox locale/email preservation, Coach exact submission/latest-return acknowledgement
and pushed-roster logout privacy. There are no representative visual captures or
foundation overflow/tap-target/contrast/back/role-switch-with-dialog tests.

S12: central theme/tokens and official logo/font provenance; common components and
shared role-aware adaptive scaffold; adopt these on login, shell chrome, cards,
confirmations and Records states. Preserve destination order, API calls and commands.
S13/S14: full Client/Coach journey redesign and deep localization. S15: exhaustive
reliability/keyboard/persistent language/draft/session-expiry UX. S16: physical devices,
secure storage integration, app identity/icon/splash/signing requirements and controlled
acceptance. Native compile is not physical-device or production acceptance.
