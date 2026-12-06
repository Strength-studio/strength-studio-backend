# S13 Client mobile experience

Continuation from reviewed S12 artifact `641b2d7` following the owner's instruction
to carry on. M4 remains on its existing separate branch/Draft #11, stacked on M3;
no prior milestone branch or acceptance state is changed.

## Scope and API evidence

Retain the five Client destinations and all existing actions. Separate Client code
from app authentication/Coach dispatch so the Client journey remains reviewable.
Use the S12 theme/components, paginated server reads, exact decimal strings, explicit
request confirmation and unchanged StudioApi immutable retry/identity fencing.

- Home: account actions, server Membership summaries, own unread count and recent
  Booking records. Booking list is ordered by creation, not next-session date;
  global next-Booking summary is unsupported. Do not call the first page the next
  session. Each Booking displays its actual server session time.
- Membership: SESSION ledger/used/usable values from server, TIME without units,
  lifecycle/validity/review flags and paginated own ledger details.
- Bookings: separate availability/history/change-request views; stable availability
  window; exact Membership selection; reasoned cancellation without requiring an
  availability read; paginated rescheduling targets, no local eligibility/seat hold.
- Finance: per-purchase original/obligation/settled/outstanding/overdue values,
  installment dates/status and recent due history; allocation pagination follows
  `allocations` (the detail nextCursor does not paginate installments). Own receipts,
  credit sources/held/available balances, refund status/history and posted history.
  No aggregate Client credit/debt endpoint exists: do not sum a page into a balance.
- Inbox: authoritative unreadCount, all/unread filtering, read/unread, existing locale
  preference preserving email choice. Finite category actions navigate to own lists,
  never arbitrary resource URLs. External email remains paused.
- Profile/settings: GET `me/client-profile` supports id/displayName/email only.
  Show read-only profile, language, recovery and logout; no self-profile write API.

## Validation and acceptance

Shared safe detail page with loading/error/retry/empty/pagination. Forms require
reason/exact target and positive canonical SAR input; normalize Arabic numeral input
without floating-point conversion. Validation is data entry only; server decides
eligibility/capacity/refund authority. Success only follows confirmed API completion;
ambiguous commands keep same key/body, block new writes and expose explicit retry.

Preserve all 32 tests; add Client tests for each journey, TIME/null money, exact-body
retry, pagination including second-page reschedule, validation and account privacy,
Arabic/English and small/large text. Run analyze, tests, web release build, inspect
real synthetic Flutter captures, scan diff/secrets, document and commit S13. Backend,
API and relay contracts stay unchanged; inherited full CI still runs.

S14 Coach polish, S15 exhaustive reliability/localization and S16 physical-device/
release preparation remain distinct slices. No production, delivery, cash movement,
signing, store submission or PR merge is authorized by this continuation.
