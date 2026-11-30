# S15 cross-app reliability and UX completion

After S14's supported Coach workflows, complete device-independent cross-app review.
Preserve all existing auth/token/ownership/command assertions. No API/server business
contract changes or new third-party dependency.

- Live Arabic/English copy in pushed detail/roster/profile screens and dialogs; keep
  Navigator identity/role key independent of language. Persist a device-only UI
  language preference separately from refresh credentials, with serialized writes,
  late-restore fencing and safe nonblocking failure feedback. Inbox locale remains
  its separate explicit backend preference preserving email choice.
- Add local session-end reason metadata to StudioApi clearing paths so expired/failed
  refresh shows safe sign-in guidance. Explicit logout must not falsely claim expiry.
  Do not alter token rotation, secure persistence-before-send, single-flight refresh,
  epoch fencing, server scope or pending command identity.
- Keep reason/amount drafts when backing out of final review; ask before discarding
  nonempty forms through explicit Back/system Back. No cross-account or disk-persisted
  financial draft. Capture reviewed body before confirmation and preserve same-key
  retry after ambiguous transport. Block repeated confirmation/submission.
- Localize command-success messages at render time. A confirmed command is distinct
  from a failed follow-up read; do not claim status refreshed when it is unavailable.
- Review safe validation, error/retry/empty/loading/success, keyboard behavior,
  long text, controls/contrast/touch labels, native Back and small/large RTL layouts.
  Shared field boundaries need accessible contrast; disabled controls stay noninteractive.

Tests: existing full suite plus language restore/write races/failure, live pushed-route
locale, session expiry while viewing private details vs explicit logout, review-back
and discard/keep draft, no write before confirmation, duplicate review and phone
keyboard/large-text behavior. Run analysis, all tests, web compile and final captures.
Physical platform storage, TalkBack/VoiceOver, actual radio faults and native Back/
process death remain S16 acceptance cases, not software-test claims.
