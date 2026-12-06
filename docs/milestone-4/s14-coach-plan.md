# S14 Coach experience

Continue after S13's 46 passing Flutter tests and compiled visual review. Retain the
three Coach destinations and existing exact submission/return authority. No finance,
commission, Client-directory or Membership authority is introduced.

- Schedule: today/upcoming/history query windows in studio (Riyadh) dates, paginated
  assigned sessions, clear server cancellation/status and roster actions. No global
  pending/returned count is fabricated: schedule responses contain no attendance
  aggregate. Explain that participant actions are reviewed inside an assigned roster.
- Own current Client assignments: minimal names/assignment dates, clear empty states;
  no private finance or unsupported profile link.
- Roster: typed source/session attribution, booking/review status, capture/server-time
  gates unchanged, clear pending/returned/verified states, exact ATTENDED confirmation.
- History: latest return reason highlighted once, explicit exact-return acknowledgement,
  preserved revision and reviewedReturnId, immutable paginated history and visible
  history-page failure/retry. Coach submission never implies Admin verification.
- Inbox: safe own unread count and read status, finite navigation to own schedule;
  preserve email choice for locale updates and paused external delivery.

Dependencies: `scheduling/my-sessions` indexes current scheduled Coach assignment.
It is not an index of every historical served/reassigned session. Attendance APIs
allow an authorized assigned/served roster by exact ID, but there is no global served-
only/mobile attention summary endpoint. Notification resource IDs have category-
dependent source types, so no guessed per-session deep link is added.

Run existing exact-revision/return/privacy cases plus new status/gate/pagination/
error/RTL checks, analysis and web compile. Capture real synthetic Coach screens.
Keep slice independently committed; full final inherited CI follows all M4 code.
