# Strength Studio
# Attendance & Booking Policy Specification

**Document type:** Approved Business Requirements  
**Scope:** Attendance, booking, cancellations, verification, entitlement handling, disputes, notifications and auditability  
**Status:** Approved policy baseline — pending repository gap analysis and implementation  
**Version:** 1.0

---

## 1. Purpose and implementation principles

This document consolidates the attendance and booking policy decisions approved during the Strength Studio policy workshop.

It serves as the business requirements baseline for implementation and validation.

### Core principles

1. Attendance submission and attendance verification are separate operations.
2. A session is not considered held until an authorized reviewer verifies its attendance record.
3. Session entitlement is not deducted before verification.
4. Coaches cannot verify their own attendance submissions.
5. Admin exceptions must be explicit, justified and auditable.
6. Client entitlement must not be changed automatically because of missing, late or disputed attendance information.
7. Historical attendance and financial records must remain traceable after corrections.
8. Configurable policies must be managed through authorized configuration rather than hardcoded assumptions.
9. Unspecified edge cases should follow safe defaults without creating unnecessary workflows.
10. The backend is the authoritative enforcement layer. UI restrictions alone are insufficient.

---

# 2. Attendance submission

## 2.1 Supported attendance outcomes

Every Coach attendance submission must use one of these outcomes:

| Status | Meaning |
|---|---|
| `COMPLETED` | The session took place |
| `NO_SHOW` | The Client did not attend |
| `CANCELLED` | The session was cancelled |
| `COACH_ABSENT` | The Coach did not attend |

Each submission must identify the relevant scheduled session, Client, Coach, session date and attendance outcome.

## 2.2 Required submission information

| Outcome | Required information |
|---|---|
| `COMPLETED` | Actual start time and actual end time |
| `NO_SHOW` | Confirmation that the Client did not attend |
| `CANCELLED` | Cancellation reason and who initiated it |
| `COACH_ABSENT` | Explanation of the Coach's absence |

A notes field must be available for every outcome. Notes are optional and must not prevent submission when left empty.

The system must retain both scheduled and actual session times.

## 2.3 Submission deadline

- Coaches must submit attendance within **48 hours after the scheduled session start**.
- Submission is allowed on or after the scheduled start time.
- A submission after the 48-hour deadline is still permitted.
- Late submissions require a mandatory explanation.
- Late submissions must be flagged and require explicit Admin approval before normal verification.
- A late submission must never be automatically approved.

## 2.4 Reminder schedule

The system must automatically remind Coaches about outstanding attendance submissions:

| Timing | Action |
|---|---|
| 24 hours after scheduled start | First reminder |
| 48 hours after scheduled start | Deadline reminder |

Reminders stop when the Coach submits attendance.

## 2.5 Missed submission deadline

If no submission exists after 48 hours:

- Mark the attendance submission as `OVERDUE`.
- Notify the Coach.
- Notify the Admin.
- Keep the record unresolved.
- Do not automatically create a `NO_SHOW` outcome.
- Do not deduct or alter Client entitlement.
- Preserve the ability to submit late, subject to the late-submission approval process.

No automatic disciplinary action or automatic attendance outcome is introduced by this policy.

---

# 3. Actual session timing and duration

## 3.1 Actual start and end times

For every completed session:

- Record the actual start time.
- Record the actual end time.
- Preserve the originally scheduled start and end times.
- Calculate actual duration for operational reporting.

## 3.2 Early completion

If a session finishes earlier than its scheduled end time:

- The Coach must provide an explanation.
- The actual completion time must be recorded.
- The record is subject to the configured minimum-duration rule.

## 3.3 Late start

- Record the actual start time.
- If the session starts more than **15 minutes** after its scheduled start, the Coach must provide an explanation.
- The 15-minute threshold must be Admin-configurable.
- A delayed start does not automatically change the attendance outcome or entitlement deduction.

## 3.4 Minimum session duration

- Admin must configure a minimum duration separately for each session type.
- A session below its configured minimum must be flagged for Admin review.
- No fractional session deduction is applied by default.
- Package-specific overrides are not supported in this policy.
- Changes to duration configuration must not retroactively change previously recorded attendance decisions.

## 3.5 Sessions exceeding scheduled duration

A session that exceeds its scheduled duration:

- Still counts as one normal session.
- Does not incur an additional or fractional entitlement deduction.
- Retains its actual duration for Coach workload and operational reporting.
- Does not require Admin approval solely because it exceeded its scheduled duration.

---

# 4. Attendance verification

## 4.1 Verification authority

The Admin retains full attendance verification authority.

Admin may grant selected staff the dedicated permission:

`ATTENDANCE_VERIFY`

This permission must be enforced at the API/action level.

Rules:

- Coaches cannot verify attendance submissions.
- Coaches cannot verify their own submissions.
- Staff without `ATTENDANCE_VERIFY` cannot verify attendance.
- Authorized staff may verify eligible submissions.
- Admin may verify any eligible submission.

## 4.2 Self-verification restrictions

Staff must not verify their own submissions.

Admin may verify their own submission only with:

- A mandatory reason.
- An explicit self-verification audit flag.
- Identification of the Admin.
- A timestamp.

## 4.3 Admin verification deadline

- The verification deadline is **48 hours after Coach submission**.
- Records awaiting review remain pending when the deadline passes.
- No automatic approval is permitted.
- No entitlement deduction occurs merely because the verification deadline expires.

## 4.4 Verification validation

Before normal verification, the system must validate:

1. Package/session-type eligibility.
2. Package validity on the actual session date.
3. Remaining session entitlement where applicable.
4. Applicable grace-period rules.
5. Relevant attendance policy requirements.

If validation fails:

- Normal verification must be blocked.
- No entitlement deduction may occur.
- The record must be flagged for Admin resolution.

## 4.5 Insufficient entitlement

If a Client has insufficient remaining session entitlement:

- Normal verification is blocked.
- Negative entitlement balances are not allowed by default.
- Admin may explicitly authorize an exception.
- The exception requires a mandatory reason and audit record.
- The resulting entitlement treatment must be explicitly resolved.
- An exception must not automatically create a negative balance.

## 4.6 Admin exceptions

Admin may explicitly authorize an exception when normal validation fails.

The system must preserve:

- Original validation failure.
- Exception reason.
- Authorizing Admin identity.
- Authorization timestamp.
- Resulting entitlement treatment.

An exception must not silently bypass validation or automatically imply a deduction.

## 4.7 Verification queue

The verification workflow must support:

- Individual verification.
- Controlled bulk verification.
- Eligibility checks before approval.
- Confirmation summaries before bulk actions.
- Auditable batch operations.
- Individual results for each record.

The following records must be excluded from normal bulk verification:

- Returned submissions.
- Records with unresolved withdrawal requests.
- Late submissions awaiting approval.
- Submissions that violate self-verification restrictions.
- Records with unresolved validation failures.

Partial bulk-operation failures must not silently approve unrelated records.

---

# 5. Submission correction and withdrawal

## 5.1 Return for correction

When a reviewer finds an incorrect submission:

- The reviewer returns it to the Coach.
- A mandatory explanation must be provided.
- The Coach corrects and resubmits the record.
- The verification SLA restarts from the resubmission time.
- Every event must be recorded in the audit history.

## 5.2 Correction attempts

There is no fixed limit on correction attempts.

## 5.3 Withdrawal during review

A Coach cannot directly edit a submitted attendance record.

While a record is pending review, the Coach may request withdrawal.

The reviewer may approve or decline the request.

If approved:

- The record returns to the Coach for correction/resubmission.
- The original submission remains preserved.
- The withdrawal request and reviewer decision are retained.
- The replacement submission is linked to the previous record history.

A verified record cannot use this withdrawal workflow. It must use the separate verified-record correction process.

## 5.4 Correction of verified attendance

Admin may reopen or correct a verified attendance record.

Requirements:

- Mandatory correction reason.
- Preservation of original values.
- Preservation of the previous verification event.
- Complete audit history.
- Identification of the responsible Admin or authorized staff member.
- Recalculation of entitlement based on the corrected record.

Historical records must never be silently overwritten.

---

# 6. Package validity and entitlement

## 6.1 Validity evaluation

Package validity is evaluated against the **actual session date**, not the date on which attendance is verified.

Therefore, delayed verification is permitted if the package was valid on the date the session occurred, subject to the configured grace period.

## 6.2 Post-expiry verification grace period

- The default post-expiry verification grace period is **14 days**.
- The grace period is configurable by the studio.
- Pending attendance within this period may proceed through normal validation and verification.

After the grace period:

- The record remains pending.
- It is flagged as overdue/outside the permitted window.
- It requires an explicit Admin exception for further processing.
- It is not automatically rejected.
- It is not automatically verified.
- No automatic entitlement deduction occurs.

## 6.3 Entitlement deduction

For session-based packages:

- Deduction occurs only after successful verification.
- No deduction occurs on Coach submission.
- No deduction occurs on booking.
- No deduction occurs on pending or overdue attendance.
- Corrections to verified attendance trigger the appropriate entitlement recalculation.

For time-based memberships, entitlement follows the membership's own validity and eligibility rules rather than session-count deduction.

---

# 7. Client attendance history and notifications

## 7.1 Client attendance history

Clients can view their full attendance history, including:

- Completed sessions.
- No-shows.
- Cancelled sessions.
- Coach-absent sessions.
- Verification status.
- Remaining entitlement.

Internal reviewer notes and private staff discussions must not be exposed to Clients.

## 7.2 Attendance notifications

Clients receive notifications for meaningful attendance changes:

- Attendance verified.
- Verified attendance corrected.
- Entitlement changed.

Routine internal workflow events such as pending review, return for correction and Coach resubmission do not trigger Client attendance notifications.

## 7.3 Notification channels

Attendance notifications follow the Client's configured notification preferences:

- In-app.
- Push.
- Email.
- SMS.

Attendance history remains accessible in the application regardless of notification preferences.

Transactional notification requirements and existing mandatory-alert rules remain applicable.

---

# 8. Client attendance disputes

## 8.1 Dispute submission

Clients may submit a formal dispute against a specific attendance record.

Each dispute must contain:

- A reference to the attendance record.
- A selected reason.
- A written explanation.
- Optional supporting image/document attachments.

Audio and video evidence are not supported by this policy.

Attachments must:

- Use restricted file types and sizes.
- Be validated server-side.
- Be stored privately.
- Be accessible only to the Client and authorized reviewers.
- Follow the applicable retention and audit requirements.

## 8.2 Dispute submission deadline

- A Client may submit a dispute within **14 days after attendance verification**.
- The deadline applies separately to each attendance record.
- Late exceptional disputes require an Admin exception.
- A dispute submitted within the deadline remains active until resolved, even after the submission window closes.

## 8.3 Dispute permissions

Dispute resolution uses the existing:

`ATTENDANCE_VERIFY`

permission.

No separate `ATTENDANCE_DISPUTE_RESOLVE` permission is introduced.

Every dispute decision must be audited.

## 8.4 Dispute outcomes

Exactly three outcomes are supported:

| Outcome | Meaning |
|---|---|
| `ACCEPTED` | The dispute is valid; an attendance correction workflow is initiated |
| `REJECTED` | The original attendance remains unchanged; a mandatory explanation is provided |
| `MORE_INFORMATION_REQUIRED` | The Client is asked to provide further explanation or evidence |

No fourth escalation outcome is introduced.

Overdue disputes are escalated to Admin separately.

## 8.5 Dispute resolution deadline

The dispute resolution SLA is **48 hours after submission**.

## 8.6 Overdue disputes

If the dispute is not resolved within 48 hours:

- Notify/escalate to Admin.
- Keep the dispute open.
- Do not automatically reassign it.
- Preserve the original reviewer's identity and history.
- Do not automatically accept or reject the dispute.

## 8.7 Multiple disputes against one attendance record

Multiple disputes are permitted against the same attendance record.

Each dispute must have:

- Its own unique ID.
- Independent evidence.
- Independent status.
- Independent review history.
- Its own audit trail.

Disputes are processed FIFO by submission time.

Idempotency protection must prevent accidental duplicate retries without preventing genuine separate disputes.

## 8.8 Client withdrawal of disputes

A Client may withdraw their own dispute while it is pending.

- A mandatory withdrawal reason is required.
- Resolved disputes cannot be withdrawn.
- Withdrawn disputes cannot be reopened.
- A Client wishing to raise the issue again must submit a new dispute, subject to the applicable deadline and multiple-dispute rules.
- The withdrawn dispute remains in the audit history.

## 8.9 Dispute notifications

Clients are notified of all dispute status changes:

- Received.
- Assigned/moved to review.
- More information requested.
- Accepted.
- Rejected.
- Withdrawn.

Notifications follow Client preferences.

Internal reviewer notes are never exposed.

## 8.10 Rejected disputes

A rejected dispute must include:

- A clear explanation visible to the Client.
- The decision date.
- The original attendance outcome unchanged.

Internal notes remain private.

Rejection is final. There is no appeal or reconsideration workflow.

A Client may submit a new dispute under the existing multiple-dispute policy, provided the applicable submission deadline permits it. A new dispute is not an appeal or reopening of the rejected dispute.

## 8.11 Accepted disputes

Acceptance does not directly modify attendance or entitlement.

Instead:

1. The system initiates the existing attendance correction workflow.
2. Admin or authorized staff processes the correction.
3. The corrected outcome is reviewed and verified.
4. Entitlement is recalculated as appropriate.
5. The correction is linked to the accepted dispute.
6. The original attendance and dispute history remain preserved.

## 8.12 Multiple open disputes after correction

If one dispute is accepted and its resulting correction is completed:

- Other open disputes against the same attendance record are automatically closed as `SUPERSEDED`.
- Affected Clients are notified with an explanation.
- The original disputes remain available in history.
- Superseding a dispute does not independently change entitlement.

---

# 9. Booking and cancellation policy

## 9.1 Booking eligibility

For session-based packages:

- A Client with zero remaining sessions cannot create a new session booking.
- A Client with negative entitlement is also ineligible.
- This restriction must be enforced by the backend.
- Existing bookings remain unaffected by this restriction.
- Historical and pending attendance records remain unaffected.

Time-based memberships follow their own eligibility rules.

## 9.2 Package expiry and existing bookings

When a package expires:

- Existing future bookings are preserved.
- New bookings are not allowed after expiry.
- Existing bookings retain their relationship to the original package.
- Preserving a booking does not extend package validity.
- Preserving a booking does not guarantee entitlement deduction if the actual session occurs after package expiry.

Attendance eligibility is still evaluated using the session date and applicable grace/exception rules.

## 9.3 Client cancellation permissions

Admin configures whether Clients:

- May cancel bookings directly; or
- Must submit cancellation requests requiring approval.

Cancellation notice periods and entitlement consequences are configured separately.

All cancellation actions and decisions must be audited.

## 9.4 Pending cancellation requests

While a cancellation request is awaiting approval:

- The booking remains `CONFIRMED`.
- The Client is expected to attend.
- If the request is rejected, the booking remains confirmed.
- If the request is approved, the booking is cancelled and the configured cancellation policy is applied.
- The request, reviewer, decision and timestamp are audited.

## 9.5 Client absent while cancellation is pending

If the Client does not attend while a cancellation request is pending:

- The Coach may submit `NO_SHOW`.
- The normal configurable no-show policy applies.
- The pending cancellation request is preserved.
- Admin may review the circumstances.
- No entitlement deduction occurs before attendance verification.

---

# 10. No-show, cancellation and Coach absence policies

## 10.1 Client no-show

- The studio's no-show charging policy is configurable.
- Admin may override an individual case.
- Every override requires a mandatory reason.
- The configured policy is applied through the attendance verification process.
- No deduction occurs before verification.

## 10.2 Cancellation

- Cancellation notice periods are configurable.
- Cancellation charging rules are configurable.
- Admin may override an individual case.
- Every override requires a mandatory reason.
- Cancellation requests and decisions must be auditable.

## 10.3 Coach absence

- `COACH_ABSENT` never deducts Client entitlement.
- The record must be reviewed and verified by an authorized reviewer.
- Admin arranges the appropriate resolution.
- The Coach's absence explanation is required.

---

# 11. Notifications and operational visibility

The system must support the attendance-related notifications defined in this specification.

The following events must be available to the relevant users:

| Event | Recipient |
|---|---|
| Attendance reminder at 24 hours | Coach |
| Attendance deadline at 48 hours | Coach |
| Attendance overdue | Coach and Admin |
| Client attendance verification | Client |
| Verified attendance correction | Client |
| Entitlement change | Client |
| Dispute status changes | Client |
| Dispute overdue | Admin |

Notifications must follow applicable channel preferences and mandatory transactional-alert rules.

Notification failure must not silently change attendance, booking or entitlement state.

---

# 12. Audit and data integrity requirements

The system must preserve a traceable history for all significant attendance and booking actions.

At minimum, audit records must identify:

- Actor.
- Actor role and relevant permission.
- Action.
- Affected record.
- Previous and resulting values where applicable.
- Reason where required.
- Timestamp.
- Related attendance, booking or dispute identifiers.
- Relevant verification or exception decision.

The audit history must cover:

- Coach submissions.
- Late submissions.
- Reviewer returns.
- Coach correction/resubmission.
- Withdrawal requests and decisions.
- Individual and bulk verification.
- Self-verification exceptions.
- Entitlement exceptions.
- Verified attendance corrections.
- Cancellation requests and decisions.
- No-show/cancellation overrides.
- Dispute creation and status changes.
- Dispute withdrawal.
- Dispute decisions.
- Superseded disputes.
- Entitlement recalculations.

Original verified records must not be silently overwritten or deleted.

Financial and entitlement effects must remain traceable to the attendance or correction event that caused them.

---

# 13. Configuration ownership

The following policy values must be configurable by Admin:

| Configuration | Default/approved value |
|---|---|
| Coach submission deadline | 48 hours |
| Coach reminders | 24 hours and 48 hours |
| Admin verification deadline | 48 hours |
| Post-expiry attendance verification grace | 14 days |
| Late-start explanation threshold | More than 15 minutes |
| Minimum session duration | Per session type |
| No-show charging policy | Configurable |
| Cancellation notice period | Configurable |
| Cancellation charging policy | Configurable |
| Client cancellation permission | Configurable |
| Minimum duration | Per session type |

Changes to policy configuration must be authorized and auditable.

Historical decisions must not be retroactively changed merely because a configuration value changes.

---

# 14. Explicitly excluded or deferred behavior

To avoid scope expansion, the following are not introduced by this policy:

- Automatic attendance approval.
- Automatic `NO_SHOW` creation when a Coach misses the deadline.
- Automatic entitlement deduction for unverified attendance.
- Default negative session balances.
- Fractional session deductions.
- Separate `ATTENDANCE_DISPUTE_RESOLVE` permission.
- Dispute appeals or reconsideration.
- Reopening withdrawn disputes.
- A fourth dispute outcome for escalation.
- Audio/video dispute attachments.
- Automatic reassignment of overdue disputes.
- Automatic acceptance or rejection of overdue disputes.
- Additional mandatory supporting attachments for routine Coach attendance submissions.

The optional Coach notes field is sufficient for routine attendance context. Client dispute attachments remain supported under the dispute evidence policy.

Unspecified exceptional cases should be handled through existing authorized Admin workflows and safe defaults. New workflows should require an explicit business decision.

---

# 15. Implementation acceptance criteria

The implementation is acceptable only when the repository demonstrates the following behavior.

## A. Attendance lifecycle

- [ ] Coach can submit all four supported outcomes.
- [ ] Required fields are validated by outcome.
- [ ] Optional notes can be left empty.
- [ ] Actual start/end times are recorded for completed sessions.
- [ ] Early completion and late-start explanations are enforced.
- [ ] Late submission requires explanation and Admin approval.
- [ ] Overdue attendance is flagged and Coach/Admin are notified.
- [ ] Missing attendance never automatically becomes `NO_SHOW`.

## B. Verification and permissions

- [ ] Admin can verify eligible attendance.
- [ ] Authorized staff with `ATTENDANCE_VERIFY` can verify eligible attendance.
- [ ] Unauthorized staff and Coaches cannot verify.
- [ ] Coaches cannot verify their own submissions.
- [ ] Staff cannot verify their own submissions.
- [ ] Admin self-verification requires reason and explicit audit flag.
- [ ] Verification SLA is 48 hours.
- [ ] No automatic approval occurs after SLA expiry.
- [ ] Bulk verification applies all eligibility restrictions and records individual outcomes.

## C. Entitlement integrity

- [ ] No entitlement deduction before verification.
- [ ] Package eligibility is evaluated against session date.
- [ ] The 14-day post-expiry grace rule is enforced.
- [ ] Outside-grace processing requires Admin exception.
- [ ] Insufficient entitlement blocks normal verification.
- [ ] Negative balances are not created by default.
- [ ] Authorized exceptions record the reason and entitlement treatment.
- [ ] Corrections trigger appropriate entitlement recalculation.
- [ ] Time-based memberships do not use session-count deduction.

## D. Corrections and disputes

- [ ] Reviewer can return incorrect submissions with mandatory explanation.
- [ ] Coach can correct and resubmit returned records.
- [ ] Coach can request withdrawal while a record is pending.
- [ ] Reviewer can approve or decline withdrawal.
- [ ] Verified attendance uses a separate correction workflow.
- [ ] Client can view full attendance history.
- [ ] Client can submit a dispute within 14 days of verification.
- [ ] Disputes support the three approved outcomes.
- [ ] Dispute resolution SLA is 48 hours.
- [ ] Overdue disputes notify/escalate to Admin without automatic resolution.
- [ ] Multiple disputes can exist independently against one attendance record.
- [ ] Client can withdraw a pending dispute with a mandatory reason.
- [ ] Rejected disputes have a visible explanation and no appeal workflow.
- [ ] Accepted disputes initiate the existing correction process.
- [ ] Other open disputes become `SUPERSEDED` after a correction is completed.

## E. Booking and cancellation

- [ ] Zero/negative session entitlement blocks new session-based bookings.
- [ ] Existing bookings survive package expiry.
- [ ] New bookings are blocked after package expiry.
- [ ] Client cancellation permissions are configurable.
- [ ] Pending cancellation leaves booking confirmed.
- [ ] Approved cancellation applies the configured policy.
- [ ] Rejected cancellation leaves booking confirmed.
- [ ] No-show while cancellation is pending follows the normal no-show policy.
- [ ] Coach absence never deducts Client entitlement.

## F. Notifications and audit

- [ ] Coach reminders occur at 24 and 48 hours.
- [ ] Overdue attendance notifies Coach and Admin.
- [ ] Client notifications follow the approved event rules.
- [ ] Dispute notifications cover all approved status changes.
- [ ] Notification failure does not mutate business state.
- [ ] Every sensitive action is auditable.
- [ ] Original records and correction history remain traceable.
- [ ] Audit and permission checks are enforced server-side.

---

# 16. Repository implementation instructions

Before implementation, the engineering team must:

1. Inspect the current backend, Admin Dashboard and mobile application.
2. Identify existing attendance, booking, entitlement, notification and dispute workflows.
3. Compare actual behavior against every requirement in this document.
4. Classify each requirement as:
   - Implemented and verified.
   - Partially implemented.
   - Missing.
   - Conflicting with an existing workflow.
   - Blocked by an unresolved external dependency.
5. Avoid duplicating existing functionality.
6. Preserve existing business and financial integrity rules.
7. Implement backend authorization and validation before relying on frontend behavior.
8. Add automated tests for positive cases, negative cases, permission boundaries, retries, corrections and concurrent operations.
9. Update the Admin Dashboard, Coach app and Client app consistently.
10. Document any genuine blocker instead of silently changing the approved policy.

### Final implementation principle

**The approved policy is the source of business truth. The repository is the source of implementation truth.**

Codex must not claim a requirement is implemented merely because it is documented, nor change an approved business rule to accommodate an existing implementation without identifying the discrepancy and obtaining approval.

---

**End of specification**