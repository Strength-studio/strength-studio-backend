# Attendance & booking policy v1 — baseline gap analysis

Baseline: `046ded10614a3998f18233d932b695df21a91555` (S18). Approved specification: `docs/policies/attendance-booking-policy-v1.md`. This inventory was prepared before implementation. Existing behavior is verified by the S18 exact-SHA CI and source review; new policy requirements must acquire their own API/UI/SQL evidence.

| Requirement | Baseline classification | Actual implementation / gap |
|---|---|---|
| 2.1 Supported attendance outcomes | Conflicting with existing workflow | ATTENDED/NO_SHOW/RETRACTED conflict with approved four outcomes; retain legacy records, require new inputs. |
| 2.2 Required submission information | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 2.3 Submission deadline | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 2.4 Reminder schedule | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 2.5 Missed submission deadline | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 3.1 Actual start and end times | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 3.2 Early completion | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 3.3 Late start | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 3.4 Minimum session duration | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 3.5 Sessions exceeding scheduled duration | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 4.1 Verification authority | Partially implemented | Admin verification exists; dedicated Staff grant is dormant/unimplemented. |
| 4.2 Self-verification restrictions | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 4.3 Admin verification deadline | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 4.4 Verification validation | Partially implemented | Eligibility/balance evaluated against served scheduled interval; actual times/grace/policy checks absent. |
| 4.5 Insufficient entitlement | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 4.6 Admin exceptions | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 4.7 Verification queue | Partially implemented | Individual queue exists; no controlled preview/execute bulk workflow. |
| 5.1 Return for correction | Partially implemented | Append-only returns/reaffirmation exist; new fields and configurable SLA need integration. |
| 5.2 Correction attempts | Partially implemented | Unlimited return/reaffirm loops already possible; correction fields incomplete. |
| 5.3 Withdrawal during review | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 5.4 Correction of verified attendance | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 6.1 Validity evaluation | Partially implemented | Served interval rather than verification date used; actual interval not captured. |
| 6.2 Post-expiry verification grace period | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 6.3 Entitlement deduction | Partially implemented | Deduction only on verification, integer append-only ledger, TIME balance null; corrections still missing. |
| 7.1 Client attendance history | Partially implemented | Client own-booking outcomes exist but history/actual timing/corrections incomplete. |
| 7.2 Attendance notifications | Partially implemented | Verified notification exists; correction/entitlement event distinctions missing. |
| 7.3 Notification channels | Blocked by external dependency (Push/SMS delivery); in-app/email partial | In-app/email exist; Push/SMS adapters absent. Preferences need extending and unavailable adapters must fail closed. |
| 8.1 Dispute submission | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 8.2 Dispute submission deadline | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 8.3 Dispute permissions | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 8.4 Dispute outcomes | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 8.5 Dispute resolution deadline | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 8.6 Overdue disputes | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 8.7 Multiple disputes against one attendance record | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 8.8 Client withdrawal of disputes | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 8.9 Dispute notifications | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 8.10 Rejected disputes | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 8.11 Accepted disputes | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 8.12 Multiple open disputes after correction | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |
| 9.1 Booking eligibility | Implemented and verified | BookingService checks balance/commitments under Membership lock; no debit on booking. |
| 9.2 Package expiry and existing bookings | Implemented and verified | Confirmed bookings are retained; new choices enforce served validity. |
| 9.3 Client cancellation permissions | Partially implemented | Approval-only requests exist; direct cancellation/notice/charging configuration absent. |
| 9.4 Pending cancellation requests | Implemented and verified | Booking change requests preserve CONFIRMED until approval; audited decisions. |
| 9.5 Client absent while cancellation is pending | Partially implemented | Pending request does not change booking; NO_SHOW supported with fixed zero charge. |
| 10.1 Client no-show | Partially implemented | NO_SHOW always zero, not configurable; no reasoned per-case override. |
| 10.2 Cancellation | Partially implemented | Cancellation audited but notice/charging configurable rules absent. |
| 10.3 Coach absence | Missing | No complete backend + Dashboard + mobile + acceptance evidence for this approved requirement. |

## Implementation constraints

- Extend existing attendance revisions, verification, Commands idempotency and entitlement ledger; do not create a second attendance system. Preserve historical ATTENDED/RETRACTED and previous verification events.
- Add forward-only policy/configuration, correction, withdrawal, dispute/evidence, reminder and batch records. Maintain Membership → session → booking lock order and indexed foreign keys.
- Normal new production submissions use the four approved outcomes; compatibility for explicitly isolated legacy regression fixtures must never bypass production validation.
- Safe unconfigured defaults: no no-show/cancellation charge, approval-required Client cancellation, no implicit exception or negative balance. A missing per-type minimum must be shown as a validation failure requiring configuration or explicit Admin resolution.
- File limits/default retention are technical safe defaults: private PNG/JPEG/PDF,5MiB/file,5 files/dispute, no audio/video, no automatic evidence deletion. Production retention duration requires owner approval. Evidence bytes are stored privately in PostgreSQL and included in the encrypted backup; restore verifies their SHA-256 hashes.
- Push/SMS transport delivery requires real providers; store preferences/jobs but never claim unavailable channels delivered.
- No merges, deployments, VPS/customer-data access, signing/store/device actions. Preserve S18 branch/PR20 and E3 baseline.

The final acceptance register is in [ATTENDANCE-BOOKING-POLICY-V1-ACCEPTANCE.md](ATTENDANCE-BOOKING-POLICY-V1-ACCEPTANCE.md).

## Cross-cutting baseline requirements

| Specification section | Baseline classification | Gap |
|---|---|---|
| 1 Principles | Partially implemented | Submission/verification separation, append-only grants and permission checks existed; exceptions, self restrictions and approved outcomes did not. |
| 11 Notifications/visibility | Partially implemented; Push/SMS externally blocked | Existing transactional inbox/email and bounded worker reused; attendance/dispute deadlines and additional channel preferences missing. |
| 12 Audit/integrity | Partially implemented | Append-only revisions, audit and ledger existed; correction, withdrawal, exception, batch and dispute sources missing. |
| 13 Configuration ownership | Missing | No complete approved policy version/snapshot configuration. |
| 14 Exclusions | Partially implemented | No automatic debit or approval existed; new workflows must preserve every exclusion, use the same Staff grant, and avoid appeals/audio/video. |
| 15 Acceptance criteria | See atomic register | Every supplied checkbox is listed separately in the final acceptance register. |
| 16 Implementation instructions | Applied | Repository/backend/UI inspection preceded implementation; the core attendance/ledger/Commands/notification paths are reused. |
