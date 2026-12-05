# Attendance policy v1 — API and operator workflow

Approved rules: [business specification](attendance-booking-policy-v1.md). API prefix `/api/v1`; Dashboard BFF prefix `/api/studio/v1`. All routes require the current authenticated account. Every POST requires a stable `Idempotency-Key`; keep the same key and identical payload after an ambiguous response. Business references remain stable on retry. Command replay is retained for24 hours; after expiry, inspect immutable history/results before creating a new intent. Database verification/ledger uniqueness still prevents duplicate consumption. Dashboard writes additionally require its existing origin/CSRF/current-actor controls. No query/header carries onboarding proof tokens.

## Configuration and capture

`GET attendance-policy/configuration` returns the current immutable policy version, defaults, evidence limits and channel availability. `POST attendance-policy/configuration` is Admin-only (`studio.configure`), with `{policy, reason}`. Supply the complete policy, including per-session-type UUID → minimum-minute mapping. Unknown fields and unsafe bounds are rejected. The first-release defaults are 48h submission, reminders24/48h, 48h review,14-day verification grace and >15m late-start explanation. Missing minimums require explicit Admin resolution; zero is not assumed. Before the first saved version (`id:null`), studio charging choices remain pending: no-show/cancellation verification is flagged `CHARGING_POLICY_NOT_CONFIGURED` and needs an explicit audited Admin exception/treatment. Clients can request cancellation approval without a debit until direct cancellation is configured. Internal no-charge fallbacks are not an approved studio charging policy.

Assigned Coaches POST `attendance-policy/submissions`:

```json
{
  "bookingId": "BOOKING_UUID",
  "expectedScheduleRevision": 1,
  "expectedRevision": 0,
  "outcome": "COMPLETED",
  "actualStart": "2026-12-05T09:00:00.000Z",
  "actualEnd": "2026-12-05T10:00:00.000Z",
  "notes": ""
}
```

Both actual times must carry a timezone; end must follow start and cannot be in the future. Omit actual times for other outcomes. `NO_SHOW` requires `noShowConfirmed:true`; `CANCELLED` requires `cancellationReason` and `cancellationInitiator` (`CLIENT|COACH|ADMIN|STUDIO`); `COACH_ABSENT` requires `coachAbsenceReason`. Early completion, late start and late submission require their respective reason fields when applicable. Notes remain optional. The service freezes scheduled/actual timing, duration and policy; capture never alters entitlement.

Existing roster/detail/history routes under `attendance/sessions/:sessionId` remain scoped. Their production submit/reaffirm/verify paths enforce the approved policy. Retired `ATTENDED`/`RETRACTED` outcomes are historical values, not new production inputs. The roster exposes the submission deadline and overdue flag without inventing a revision.

## Review, withdrawal and correction

`GET attendance-policy/queue?sessionId=UUID&after=UUID` returns bounded reviewer records, captured policy/times, failures/blocks, current balance, review deadline, late/withdrawal state and unsubmitted overdue records. Admin and Staff with `ATTENDANCE_VERIFY` can read/review; only Admin can approve lateness or authorize exceptions. The API permission string for grant administration is `attendance.verify`; `/me` returns the effective enum `ATTENDANCE_VERIFY` used by Dashboard navigation. Coaches never verify.

POST `attendance-policy/reviews` with the three selection fields above, `action` and mandatory `reason`. Actions: `RETURNED`, `WITHDRAWAL_REQUESTED`, `WITHDRAWAL_APPROVED`, `WITHDRAWAL_DECLINED`, `LATE_APPROVED`. Withdrawal requests belong to the submitting Coach and cannot target verified records; decisions must name the exact `requestId`. An approved withdrawal appends a return decision. Resubmission includes the exact `reviewedReturnId`, complete corrected fields and the current revision; the review SLA restarts.

POST `attendance-policy/verifications` with `bookingId`, `expectedRevision`, `expectedScheduleRevision`. Normal verification checks the actual served date/interval, type/validity/suspension, snapshot duration/grace, balance, outstanding withdrawal, late approval and self restrictions. Failures remain pending; `ADMIN_EXCEPTION_REQUIRED` leads to a reasoned Admin decision, never an implied debit. An exception supplies `exceptionReason` and explicit `treatment: CHARGE_ONE|NO_CHARGE`. A no-show/cancellation override also needs a reason. Negative balances, TIME unit consumption and Coach-absent charges remain prohibited. Admin self-verification additionally requires `selfVerification:true` and `selfReason`; Staff self-verification is prohibited.

For verified corrections, authorized reviewers submit a new revision with `correctionOfVerificationId` naming the current immutable verification and a mandatory `correctionReason`. A returned correction also needs the exact `reviewedReturnId`. Another reviewer verifies Staff submissions; Admin self-review uses the explicit exception above. Originals remain available. Charge changes append a linked reversal/new consumption; unchanged charges do not consume another unit. Existing membership/renewal conflicts must be resolved through the authorized existing workflow.

Bulk: POST `attendance-policy/batches` with `{selections:[...]}` (1–50 unique exact records). Read the saved preview/exclusions/whole-session effects and confirm through `POST attendance-policy/batches/:id/execute` with `{confirm:true}`. The preview expires after5 minutes unless execution has begun. Execution uses only saved records, rechecks each and records VERIFIED/EXCLUDED/FAILED results. Retry the original confirmation to recover results; never infer that every selected record succeeded.

## Client history, disputes and evidence

`GET attendance-policy/history` paginates the account's full booking/attendance history; `history/:bookingId` gives the selected record's immutable revisions, outcomes/status, scheduled/actual timing and current balance (null for TIME). Clients do not receive internal notes/reviewer details. History is independent of notification preferences.

POST `attendance-policy/disputes` with `{bookingId,verificationId,reason,explanation}`. Reasons: `OUTCOME_INCORRECT|TIMING_INCORRECT|ENTITLEMENT_INCORRECT|OTHER`. Each genuine request has its own key/ID; repeated identical retries retain one ID. Clients have14 days after the referenced verification. An Admin may authorize a late exceptional case on the Client's behalf with `lateExceptionReason`.

`GET attendance-policy/disputes?after=UUID` returns oldest submissions first, with UUID as a deterministic timestamp tie-breaker and a bounded 50-record page. Cursor anchors must belong to the current Client scope (or reviewer scope); foreign and nonexistent anchors both return `400 INVALID_ATTENDANCE_CURSOR`. It returns independent histories, public explanations, due/overdue state and private evidence metadata. POST `disputes/:id/actions` with `expectedEventId`, `action`, `explanation` and optional reviewer-only `internalNotes`. Reviewers use the same `ATTENDANCE_VERIFY` permission and FIFO. `ASSIGN` moves to review; the only decisions are `ACCEPTED`, `REJECTED` (public explanation required), `MORE_INFORMATION_REQUIRED`. Clients use `RESPOND` after an information request or `WITHDRAW` while unresolved, with a reason. Rejected/withdrawn/superseded cases cannot reopen. Acceptance creates a correction request; only completed verified correction changes attendance/ledger and supersedes other open disputes.

Optional evidence: POST raw binary to `disputes/:id/evidence`, with the exact Content-Type `image/png`, `image/jpeg` or `application/pdf`. Maximum5 MiB/file and five files/dispute. The authenticated owner Client uploads; the Client and authorized reviewers download through `GET attendance-policy/evidence/:id`. No public URL, filename/path input, audio/video or inline PDF execution is introduced. Content/type/container/size and hash are checked server-side; downloads are private/no-store attachments with nosniff/sandbox. Upload/download are audited. The encrypted PostgreSQL backup includes bytes and verifies their SHA-256 after restore.

## Notifications and acceptance

Configure `notifications/preferences` with locale, emailEnabled and optional inAppEnabled/pushEnabled/smsEnabled. Existing mandatory alerts remain enforced. Verified/corrected attendance, entitlement changes and dispute status changes notify Clients; routine pending/return/resubmission does not. Missing submission/review and dispute deadlines trigger idempotent Coach/Admin alerts, never automatic outcomes/approval/debit/reassignment. Push/SMS provider integration remains unavailable and visibly paused; stored preferences do not prove delivery. SMTP acceptance does not prove receipt in an external mailbox.

The [acceptance register](../qualification/ATTENDANCE-BOOKING-POLICY-V1-ACCEPTANCE.md) records implementation evidence and actual owner/provider/host/device gates. Readiness compares the executable schema contract with the database; configured flags are not live operational acceptance.
