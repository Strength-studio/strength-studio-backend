# S16 controlled mobile acceptance handoff

Prepared 30 November 2026. **No approved nonproduction API or connected Android/iOS
acceptance devices are available**, confirmed by the owner. Complete independent
preparation; do not call unexecuted device cases passed. Every device-result cell
below starts **PENDING**. Widget/MockClient/browser/compile evidence is separate.

Use [environment inventory and networking](s16-environment-and-networking.md) for
actual Ubuntu findings, toolchain/identity versions, approved staging/local API
configuration, emulator/USB forwarding and remaining installation approvals.
The [M4 report](../../milestone-4-implementation-report.md) and Draft #11 record exact
executed commands/counts, commits, captures and final CI links.

## Acceptance ownership and evidence

Assign a test coordinator, API/fixture operator, Android tester, iOS tester and final
reviewer. Record code SHA, build name/number, exact approved API/environment, device
model/OS/logical size, language/text scale, case ID, timestamp, actual/expected result,
redacted evidence and defect link. Never attach passwords, refresh/access tokens,
proofs, private Admin notes or production data. Test accounts and reset instructions
are distributed privately. Use only dedicated test devices/profiles; no production
app/data overwrite or uninstall is part of this handoff.

For each case mark PASS/FAIL/BLOCKED only after executing it on the named environment.
Failures need reproduction and triage; a blocked case stays pending. Do not infer
real TLS, keychain/keystore, radio, OS/process or screen-reader acceptance from a
MockClient response, browser screenshot or successful native compile.

## Fixture inventory

- Verified active Client A and B; active Coach A and B; separate Admin coordinator.
  Include invalid credentials, disabled account and unsupported Admin/Staff mobile roles.
- SESSION/TIME packages; concurrent exact Memberships, active/scheduled/expired/
  suspended/terminated and historical review-required cases. Distinct initial ledger,
  consumed/adjusted/reversed entries and more than one page of history.
- Sessions in past/today/future, cancelled/reassigned, empty/full and more than one
  availability page; own and another account's Bookings, pending/confirmed/rejected/
  cancelled/change-pending/history and exact reschedule targets on later pages.
- Purchase with installments/due revisions/allocations spanning pages; unknown frozen
  price; manual and cash-backed credit sources, holds, payments and each refund state.
  No real cash/payment provider is used. Refund scenarios are source/evidence fixtures.
- Coach assigned/served roster with unsubmitted/pending/returned/verified revisions,
  exact latest and older return IDs/reasons, stale revisions and paginated participants.
- Own safe inbox categories/read states/preferences, including more than one page and
  another account's notification IDs. In-app delivery/capture harness gates are explicit;
  external email stays paused and no production dispatch is enabled.

## Client acceptance

| ID | Steps / expected outcome | Device result |
|---|---|---|
| C01 | Home shows own account/Membership summaries and server unread count. No partial-page sum is called an account balance or global next session. | PENDING |
| C02 | SESSION remaining/used/usable values match server; expired/suspended ledger balance is not advertised as usable access. | PENDING |
| C03 | TIME Membership shows validity and no numerical session allowance/consumption. | PENDING |
| C04 | Concurrent Memberships remain distinct; exact selection is explicit, including equal package labels/dates. | PENDING |
| C05 | Membership detail/ledger pages retain original entries, no duplicate/reset on successful load-more; temporary page failure retries its cursor. | PENDING |
| C06 | Availability window, Coach display, dates and seats match server. Empty/error/loading states give truthful recovery. | PENDING |
| C07 | Request exact Membership, review no-seat/no-unit reservation disclosure, confirm once; result is pending Admin review. No waitlist/hold/auto-approval. | PENDING |
| C08 | Server rejects ineligible/stale/full/conflicting request according to current policy; no optimistic confirmation or local eligibility substitution. | PENDING |
| C09 | Own history shows pending/confirmed/rejected/cancelled and verification state. No other Client's records. | PENDING |
| C10 | Cancellation requires reason; no unrelated availability fetch is necessary. Confirmed Booking remains unchanged pending Admin decision. | PENDING |
| C11 | Rescheduling validates reason/target, can select later pages, retains original exact Membership and leaves original active until Admin approval. | PENDING |
| C12 | Decline final review and keep editable draft; explicit/system Back offers discard/keep for nonempty reason/amount. No request before confirmation. | PENDING |
| C13 | Change history displays correct source/target time and decision. Rejection/conflict does not silently cancel or substitute a Booking. | PENDING |
| C14 | Per-purchase original/obligation/settled/outstanding/overdue values match canonical server positions. Unknown prices are unavailable, not zero. | PENDING |
| C15 | Installments show original/current due dates and server statuses; allocation cursor does not repeat installments. Recent bounded due history is not claimed complete. | PENDING |
| C16 | Receipts, credit source balance/available/held and financial postings retain exact SAR strings/signs. No partial-page aggregate or private Admin notes. | PENDING |
| C17 | Refund input validates positive exact decimal/reason, including Arabic numerals; only existing unapplied-payment request scope is offered. | PENDING |
| C18 | Requested/approved/held/actual payout remain distinct; request never claims money moved or changes Membership/entitlement. No manual-credit cashout control. | PENDING |
| C19 | Read/unread/filter/unreadCount match server; finite category navigation opens only own supported lists, not guessed IDs/arbitrary URLs. | PENDING |
| C20 | Inbox locale preference preserves emailEnabled. UI acknowledges paused external delivery; no email is actually sent. | PENDING |
| C21 | Profile reads only own name/email; unsupported self-edit is absent. Language/recovery/logout work without exposing credentials. | PENDING |

## Coach acceptance

| ID | Steps / expected outcome | Device result |
|---|---|---|
| H01 | Today/upcoming/history windows use Riyadh dates and own assigned server schedule; paging and earlier/later stay scoped. | PENDING |
| H02 | No fabricated global pending/returned counts or complete served/reassigned-history index. Open authorized rosters for participant evidence. | PENDING |
| H03 | Only current Client assignments and relevant minimal roster data; no finance, commissions, Client directory or Admin controls. | PENDING |
| H04 | Session/served attribution, dates, cancellation and booking/review status match source. Loaded participant count is not a global total. | PENDING |
| H05 | Closed/future/cancelled capture cannot submit. Server time/gates stay authoritative; refresh after start if needed. | PENDING |
| H06 | ATTENDED review/confirm sends exact schedule and participant revision once. Success means Coach evidence submitted, not Admin verification. | PENDING |
| H07 | Pending and verified revisions are read-only; Coach cannot verify/debit/change Memberships. | PENDING |
| H08 | Latest Admin return reason is distinct from older history. Reaffirm disabled until exact reason acknowledgement. No auto-ack or latest-ID substitution. | PENDING |
| H09 | Reaffirm sends exact reviewedReturnId/revision; stale changes fail safely and require refreshed review. | PENDING |
| H10 | History/participant pagination failures are visible/retryable and preserve safe loaded data; close during pending read causes no late overlay/data leak. | PENDING |
| H11 | Loss of assigned/served authorization conceals cached participants. Another Coach/session ID cannot be accessed. | PENDING |
| H12 | Coach inbox uses own safe messages/read count/preferences and supported schedule navigation. No guessed category resource deep link. | PENDING |

## Authentication, isolation and failure acceptance

| ID | Steps / expected outcome | Device result |
|---|---|---|
| A01 | No API define shows neutral configuration state; no invented server, token or private data. Approved URL has correct HTTPS/API prefix and no embedded credentials. | PENDING |
| A02 | Correct Client/Coach login and wrong/disabled/unsupported-role handling; password clears after attempt, visibility is deliberate and localized. | PENDING |
| A03 | Access token remains memory-only; refresh uses platform secure storage scoped to API. Inspect only approved test data and redact tokens. | PENDING |
| A04 | Multiple protected failures join one refresh; rotated refresh is persisted/consumed before resuming. No duplicate refresh authority. | PENDING |
| A05 | Lose refresh response/kill app after consumption: previous single-use refresh is never replayed; explicit sign-in is required. | PENDING |
| A06 | Expiry/revocation while a detail/roster/dialog is visible clears private routes and gives safe sign-in guidance. | PENDING |
| A07 | Online logout clears local state/refresh and removes all pushed pages/dialogs; Back does not reveal private data. | PENDING |
| A08 | Offline/storage-failure logout reports incomplete confirmation truthfully; memory UI clears immediately. Do not hand a shared device over until full sign-out/storage is verified. | PENDING |
| A09 | Client A to B, Coach A to B and role changes never retain prior rows, dialogs, selection, drafts or pending intent. | PENDING |
| A10 | Background/inactive/app-switcher screenshots conceal the entire private Navigator, including dialogs; resume restores the same authorized view. | PENDING |
| A11 | Drop command response after server commit; UI says unconfirmed and blocks new writes. Explicit retry uses identical path/body/key and creates no duplicate. | PENDING |
| A12 | Definite validation/conflict failure offers corrected fresh review; no success before server acknowledgement. Failure of a follow-up read does not pretend the confirmed command failed. | PENDING |
| A13 | Airplane mode/slow/lost connections on reads show loading/error/retry, no raw provider body. Late old-filter/account responses cannot replace current data. | PENDING |
| A14 | Process death does not auto-replay private drafts/commands. In-memory ambiguous intent is not persistent recovery: after restart check own history/studio before creating a new request. | PENDING |
| A15 | UI language restores independently of auth, persists device choice and reports save failure without weakening session security. Inbox language remains explicit/separate. | PENDING |

## Usability, platform and release-candidate acceptance

| ID | Steps / expected outcome | Device result |
|---|---|---|
| U01 | Arabic/English across home, pushed routes, dialogs and validation; correct RTL/LTR, unmirrored logo, exact money and Riyadh date ordering. | PENDING |
| U02 | Small phone, large phone/tablet/rail, portrait/landscape, safe areas/notches and keyboard; all content/actions scroll without clipping. | PENDING |
| U03 | Large system text/long names/reasons/IDs do not hide decisions; navigation names remain accessible when phone labels are hidden. | PENDING |
| U04 | TalkBack and VoiceOver: reading order, headings/status announcements, meaningful action/password/retry labels, focus and adequate touch targets. | PENDING |
| U05 | Contrast/color independence, enabled/disabled/focus feedback, loading/empty/error/success distinctions and reduced-motion behavior. No color-only status. | PENDING |
| U06 | Android system Back returns first tab/pops native routes and protects nonempty drafts; keyboard Back does not accidentally send/discard a command. | PENDING |
| U07 | Keystore/keychain on real hardware, lock/unlock, process recreation/restart, backup exclusion and failure paths; mock secure storage is insufficient. | PENDING |
| U08 | Approved app/bundle identity, version/build number, icon/splash/light/dark/launch/rotation appearance on each target. Candidates are not store acceptance. | PENDING |
| U09 | Staging/local networking/TLS/ATS and environment isolation verified; no production host/data or CORS/TLS bypass. | PENDING |
| U10 | Confirm target architecture/native installation and supported OS/device coverage. CI unsigned simulator/debug compile is not physical iOS/Android acceptance. | PENDING |

## What has and has not been executed

Executed independent evidence is in the dated M4 report/PR: source/diff review,
Flutter analysis/API/widget/layout/privacy tests, main/preview web compiles, synthetic
Chrome captures, native CI compiles and inherited backend/browser regression where
reported. Ubuntu preflight was read-only. Final automated results must be recorded
against the final exact code head; historical checkpoints are not substituted.

Not executed: local Android emulator (SDK/AVD absent, resource/installation approval
pending); physical Android (no approved device/API); physical iOS/keychain/VoiceOver
(no approved Mac/device/signing/test API); actual radio/USB/ATS/TLS environment faults;
manual accessibility/keyboard/app-switcher/process-death acceptance; production backup,
SMTP/payment/store/signing/deployment. The latter production/release actions remain
unauthorized, not missing silent test steps.

## Exact remaining gates

1. Owner-approved test URL/operator, isolated QA data/accounts and test-only capture/
   in-app delivery instance or explicit blocked-case list for unavailable gates.
2. Approved SDK/emulator preparation (if chosen), sufficient host resources and a
   successfully booted/validated AVD; no installation was authorized/performed here.
3. Dedicated Android device(s) and separate approved Mac/iOS simulator/physical device
   setup, development-device authorization and secure private evidence custody.
4. Execute all applicable pending cases; resolve failures, repeat affected regression
   and obtain named Client/Coach/business, accessibility and platform acceptance.
5. Approve final identities, branding launch assets, version/build scheme, privacy/
   distribution rights and signing/release plan. No store signing/submission or live
   environment work follows automatically from passing QA.
6. Independent code/design review and existing M1/M2/M3 integration/acceptance gates;
   Draft PRs remain unmerged. M4 device-independent implementation/readiness can be
   complete while real-device/iOS/full milestone acceptance remains explicitly pending.
