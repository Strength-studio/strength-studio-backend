# API contract strategy

This is the documentation contract. The [OpenAPI snapshot](../packages/api-contract/openapi.json) lists implemented API routes. Generated clients and later route families are deferred. The [permission matrix](permission-matrix.md) is the source of truth for action and resource scope. A listed route does not enable a pending workflow.

## Routing and credentials

Next.js pages and browser session/API handlers use the approved dashboard hostname. Use same-origin `/api/session/*` for browser session actions and `/api/studio/v1/*` for an allowlisted relay. The relay forwards over certificate-validated HTTPS to `/api/v1/*` on the approved API hostname with a NestJS-issued user bearer credential. Flutter calls the API host directly. Browser and Flutter sockets connect directly to `/socket.io/`. Actual hostnames and DNS targets are unconfirmed.

Browser access and refresh credentials use separate host-only Secure, HttpOnly, SameSite=Lax cookies with Path=/ and no Domain attribute. The VPS does not accept dashboard cookies. Personalized responses use no-store. Cookie-authenticated writes require exact Origin and a session-bound CSRF header. Check Origin on login. Consume account-link challenges by POST. Browser REST needs no broad credentialed CORS. Keep Vercel previews isolated from production data.

Flutter keeps the access token in memory and the refresh token in OS-backed secure storage. Use single-flight refresh, including coordination across dashboard tabs. A lost successful refresh response can require sign-in.

## Authorization and revocation

Every protected REST request checks the current user, active session, action, and resource scope. Bearer role claims are not permission grants. Reads check current scope before loading the result. Writes recheck under the [transaction guard](business-rules.md#shared-command-transaction) and keep it through commit. Recheck expiry against current database time after waiting for locks. Role and staff grant changes acquire an exclusive lock on the affected user. Session revocation and refresh acquire an exclusive lock on the affected session. If revocation wins, deny the write. If the authorized write commits first, revocation applies to subsequent requests.

Rotate refresh credentials atomically. Store digests. Consumed-token replay revokes the session and commits that revocation **before** returning the replay error. Logout accepts a bearer or a refresh credential and revokes its own session without rotation. Disablement revokes the applicable sessions. Password reset will revoke sessions when recovery is enabled. O-02 approves Admin-created accounts, Admin-controlled self-registration, verified email and Admin recovery through verified email. Invitation and post-verification enablement still need policy and implementation.

Sockets use short-lived, single-use tickets minted through authenticated REST. Bind each digest to session and purpose, consume it atomically, and check the exact allowed browser origin at handshake and upgrade. A native client still needs a ticket. The server assigns subscriptions. After revocation or a role or grant change, invalidate affected connections after commit. For missed invalidation, revalidate protected connections within 30 seconds or earlier at session expiry. Close protected subscriptions when authorization cannot be checked. Socket messages are invalidation hints, never business writes or commission events. Reconnect with a fresh ticket and refetch through REST.

## Route families

All paths below are relative to `/api/v1`. The named actions are the permission-matrix actions. The implemented commercial routes include the public catalog, purchase acceptance and funding, payment recording, verification and allocation, and purchase-scoped membership activation. Other commercial bindings are proposals. No unlisted route inherits access from a parent route.

| Family | Endpoint and action |
|---|---|
| Identity | Public, rate-limited: registration, login, email verification, and reset. Refresh and logout use their respective session credentials. `GET /me` and socket-ticket issuance use `account.self` and require an active session. `POST /users/invite` uses Admin-only `user.manage` and creates Client only; Staff retain existing reads. Reject role and grant fields. Other account administration uses `user.manage`, and `/staff-grants` uses `staff.grant.manage`. |
| Studio and catalog | Studio settings writes use `studio.configure`. Package and version reads use `catalog.read`. Public management uses `catalog.manage`. Private issuance and management use dedicated `catalog.private.manage` and exact client/version scope. Admin withdrawal of an unaccepted offer requires a reason and a proposed separate action. |
| Purchases and installments | Client intent uses `purchase.request` and does not accept a purchase. Own in-app terms confirmation records agreement evidence separately. `purchase.read` and `purchase.review` cover scoped reads and intent review. Formal acceptance and recording use proposed dedicated `purchase.accept_record`, requiring evidence, exact eligible version and immutable snapshot. Installments use `finance.read` or `installment.manage`. Admin-only purchase cancellation and installment due-date revisions use separate proposed actions. |
| Purchase funding | `GET /purchases/{purchaseId}/funding` uses Admin-only `purchase.funding.read`. |
| Payments and credit | Record with `payment.record`, verify with Admin-only `payment.verify`, and allocate with Admin-only `payment.allocate`. The proposed `payment.authorize` action is Admin-only and separate from verification. Reallocation, credit application and adjustment, and correction initiation/authorization are Admin-only. Individually authorized Staff may request correction. Read with scoped `finance.read`. See the [proposed routes](milestone-2-implementation-plan.md#payments-allocations-credit-and-financial-reads). |
| Refunds | `POST /refunds` uses `refund.request` and checks original receipt ownership. Admin-only credit cash-out uses the same formal workflow. Record actual payout reference or reasoned Admin exception. Keep receivable adjustments separate. Reads use `finance.read`. Approve or reject uses `refund.decide`. Begin execution, post, and reconcile use `refund.execute`, `refund.post`, and `refund.reconcile`, respectively. All four decision/execution actions are Admin-only. |
| Membership and entitlement | `GET /memberships/{id}` uses `membership.read` and returns a summary. `GET /memberships/{id}/entitlement-entries` uses `entitlement.read`. `POST /memberships/{id}/activate` uses Admin-only `membership.activate` in the target contract and checks explicitly allocated payment and credit for the purchase, or the SAR 0 basis. Record the activation instant and optional future Riyadh start date. Reject exception and funding override fields. `POST /memberships/{id}/activate-exception` uses Admin-only `membership.activate_exception` and requires a reason. Suspend, manually reinstate, terminate, and extend use Admin-only `membership.manage`. Scheduled reactivation is a system transition. Use explicit Admin extension for any exception after expiry. Entitlement review and adjustment use `entitlement.adjust`. |
| Scheduling | Slot reads and writes use `schedule.read` and `schedule.manage`. Own unavailability requests use `availability.request`. Decisions use `availability.decide`. Booking reads and client requests use `booking.read` and `booking.request`. Assisted requests use `booking.assist`. Approve or reject a booking with `booking.approve`. Resolve a cancellation or reschedule with its own `booking.cancel.decide` or `booking.reschedule.decide` action, determined by the stored change kind. Promotion uses `booking.waitlist.promote` only if enabled. |
| Attendance | Assigned Coach submission/reaffirmation uses `attendance.submit` / `attendance.reaffirm`; Admin return uses `attendance.return`. Writes remain gated by O-09. Reads use `attendance.read`. Admin verification and full correction remain deferred. |
| Reports and delivery | Inbox reads use `notification.read`. Operational reports, exports, and audit use `report.read`, `report.export`, and `audit.read`. Export also requires the relevant read scope. Private commission routes use the corresponding `commission.*` action, including an Admin check on generation and download. Private responses and exports are no-store and never go through the ordinary worker. |

Use strict DTOs, decimal strings with currency, UTC instants and separate business dates, cursor pagination, request IDs, and stable errors. Examples include 409 SLOT_FULL, HOLD_EXPIRED, BOOKING_LIMIT_REACHED, and INSUFFICIENT_LOT_FUNDS. Use a consistent 403/404 policy for private resources. Generate TypeScript and Dart clients from reviewed OpenAPI and check breaking changes in CI.

## Implemented public catalog

| Method and route | Access |
|---|---|
| GET `/packages`, `/packages/{packageId}/versions/{versionId}`, `/session-types` | `catalog.read`. Signed-in Clients can read current public offers and active session types. Staff need the named grant. |
| GET `/packages/management`, `/packages/{packageId}/management` | `catalog.manage`. Staff need the named grant for drafts and historical versions. |
| GET `/packages/{packageId}/management/audit` | Both `catalog.manage` and `audit.read`. History is scoped to that package. |
| POST `/packages`, `/packages/{packageId}/versions`; PATCH `/packages/{packageId}/versions/{versionId}` | `catalog.manage`. For a successor send `terms: null` to clone the expected current version, or supply full terms. Edits require `expectedDraftRevision`. |
| POST `/packages/{packageId}/versions/{versionId}/publish`, `/packages/{packageId}/archive` | `catalog.manage`. Only Admin can publish a SAR 0 version. Publish requires the expected draft revision and current version ID. Archive requires the expected current version ID. Use explicit null when no version is issued. |
| POST `/session-types`, `/session-types/{sessionTypeId}/archive` | Admin only. Archived types remain in issued history and cannot be used for new publication. |

Use `Idempotency-Key` for all catalog writes. List responses use `items` and `nextCursor`. Pass `nextCursor` as `after` for the next page. The dashboard relays the listed methods and routes with the session bearer credential. Catalog writes require trusted Origin and session-bound CSRF, and the relay forwards bounded JSON and the idempotency key.

## Implemented Client reads

| Method and route | Access and response |
|---|---|
| GET `/clients` | Admin or Staff with `client.manage`. Returns `{ items, nextCursor }`. Items contain `id`, `displayName`, `email`, `accountState`, `emailVerified`, and `createdAt`. |
| GET `/clients/{id}` | Same management authority. Returns the directory item plus nullable `emailVerifiedAt`. |
| GET `/me/client-profile` | Authenticated Client only. Returns `id`, `displayName`, and `email` for the session owner. |

All three require both a Client-role user and a matching Client profile. Missing authority returns `403`. A missing or out-of-scope profile returns `404 CLIENT_NOT_FOUND`. The profile's creation timestamp is returned as `createdAt`.

The directory accepts integer `limit` (default 20, maximum 100), opaque `after`, optional `q` (trimmed, 1–120 characters, case-insensitive literal name or email prefix), `accountState`, and `emailVerified` (`true` or `false`). Results are newest profile first, with descending ID as the tie-breaker. Use the returned `nextCursor` with the same filters. Restart from the first page if the cursor is no longer in scope. Both detail routes accept no query parameters.

The dashboard relays these three GET routes with the current session bearer and sends no-store responses. The directory and detail pages require successful API authorization. Slice 1 covers reads. Onboarding remains gated by O-02.

## Implemented complimentary acceptance

`POST /purchases/complimentary` requires Admin, a bearer credential, and `Idempotency-Key`. Send `clientId`, `packageId`, `packageVersionId`, `agreementMethod`, `agreementEvidence`, and `purpose`. Use `SIGNED_AGREEMENT` with the signed agreement reference or `VERBAL_AGREEMENT` with a supporting note. Evidence and purpose must be nonblank and are limited to 2,000 and 240 characters respectively.

The exact version must belong to the selected package and be published, current, unarchived, and priced at SAR 0. A successful request returns `201` with `purchaseId`, `acceptanceId`, `membershipId`, and `status: "PENDING_ACTIVATION"`. The Purchase retains the exact Catalog version and a snapshot of its accepted terms and eligible session types. The agreement and pending membership both link to the Purchase. No financial postings or usable entitlement are issued.

The additive `purchaseId` links directly to the existing funding, Membership-state, activation and scoped-audit reads. `status` describes issuance, including replay after activation; use the Membership-state read for current status. An authorized same-key replay returns the original IDs. A new key cannot repeat acceptance for the same Client and version. Missing Clients or package/version pairs return `404`. Ineligible versions and duplicate acceptances return `409`. Agreement evidence and purpose are stored on the acceptance and excluded from Catalog responses.

## Implemented positive-price acceptance

`POST /purchases/positive-price` requires Admin, a bearer credential, and `Idempotency-Key`. It accepts the same fields and agreement methods as complimentary acceptance. The exact public version must be published, current, unarchived, and priced above zero. Price and currency come from the Catalog version.

Success returns `201` with `{ purchaseId }`. The Purchase records the accepted terms, agreement evidence, Admin, and timestamp. Acceptance creates no membership, financial posting, or entitlement. An authorized same-key replay returns the original Purchase ID. Another key for the same Client and version returns `409 POSITIVE_PRICE_ACCEPTANCE_EXISTS`. Missing Clients and package/version pairs return `404`, and ineligible versions return `409 CATALOG_VERSION_NOT_ELIGIBLE`.

## Implemented purchase funding

`GET /purchases/{purchaseId}/funding` requires an Admin bearer credential and a Purchase UUID. A successful response contains `purchaseId`, `currency: "SAR"`, `purchasePrice`, `allocatedAmount`, `remainingAmount`, and `fundingStatus`. All amounts are decimal strings with exactly two fractional digits.

The price comes from the frozen terms at acceptance. The allocated amount is the sum of existing allocations for the Purchase. The remaining amount is the frozen price minus that sum. Verification alone contributes no funding.

- `UNFUNDED` applies to a positive-price Purchase with zero allocations.
- `PARTIALLY_FUNDED` applies when the allocated amount is positive and below the price.
- `FULLY_FUNDED` applies when allocations equal the price, including a complimentary SAR 0 Purchase with zero allocations.

An invalid UUID returns `400 INVALID_INPUT`. An unknown Purchase returns `404 PURCHASE_NOT_FOUND`. If allocations exceed the frozen price, the API returns `409 PURCHASE_OVERFUNDED`. Malformed frozen terms return `500 INTERNAL_ERROR`. This read creates no audit event, writes no financial records, and never activates a Membership.

## Implemented membership activation

`GET /purchases/{purchaseId}/membership` requires Admin access and returns `membershipId` and `status`. A positive-price accepted Purchase awaiting membership creation returns `NOT_CREATED`. A complimentary Purchase issued with a pending Membership returns `PENDING_ACTIVATION`. The read also reports `ACTIVE`, `EXPIRED`, or `INELIGIBLE`.

`POST /purchases/{purchaseId}/activate-membership` requires the Admin-only `membership.activate` action and an `Idempotency-Key`. Send an empty JSON object for a fully funded or complimentary Purchase. For a positive-price Purchase with a balance due, send `override: true` and an `overrideReason` with up to 500 characters. The command uses the current Purchase Funding calculation under lock. If funding became complete before approval, it proceeds without recording an override.

Activation reuses the pending complimentary Membership or creates the single Membership for a positive-price Purchase. The Riyadh date of approval is the first day of the frozen validity period. `validThrough` includes the entire final Riyadh day. A session package gets its frozen initial allowance once. The audit event records the Admin, Purchase, Membership, approval instant, funding, and any override used. Activation and audit commit together. A same-key retry with the original payload returns the original activation response even if funding or eligibility later changes.

Success returns `200` with the activated `membership`, `purchaseType`, `fundingStatus`, and `overrideUsed`, plus `overrideReason` when applied. A balance due without an override returns `409 ACTIVATION_OVERRIDE_REQUIRED`. A missing or blank reason for an explicit override returns `400 ACTIVATION_OVERRIDE_REASON_REQUIRED`. An already activated Membership returns `409 MEMBERSHIP_ALREADY_ACTIVATED`. An ineligible Purchase or Membership returns `409 MEMBERSHIP_NOT_ELIGIBLE`. Changed input with an existing key returns `409 IDEMPOTENCY_KEY_REUSED`. Funding integrity errors use the funding read's error codes.

## Implemented Scheduling Foundation

Paths below are relative to `/api/v1/scheduling`. Admin reads use `schedule.read` and writes use `schedule.manage`. Each write requires an `Idempotency-Key`. The Coach endpoint uses `schedule.read_own` and takes the coach ID from the authenticated session.

| Method and path | Behavior |
|---|---|
| GET `/settings` | List defaults for active session types. |
| PATCH `/settings/{sessionTypeId}` | Set positive integer `durationMinutes`, nonnegative integer `bufferMinutes`, and a positive integer `groupCapacity` for group types. Individual settings omit capacity or send null. Individual sessions have capacity one. Returns 204. |
| GET `/coaches` | List active, verified Coaches with a Coach profile. |
| GET `/sessions` | List sessions using an inclusive `from` and exclusive `until` start-time window, with optional `coachId`, `limit`, and `after` cursor. |
| GET `/my-sessions` | List the Coach’s own assigned sessions using the same window and pagination. |
| POST `/sessions` | Create with `sessionTypeId`, `coachId`, and `startsAt`. Returns 201 with `sessionId`. |
| PATCH `/sessions/{sessionId}` | Move or reassign an upcoming, uncancelled session with `coachId`, `startsAt`, and `expectedRevision`. Returns 204. |
| POST `/sessions/{sessionId}/cancel` | Cancel an upcoming session with `expectedRevision` and a nonblank `reason`. Returns 204. |

Supply timestamps with an explicit UTC offset. The Admin dashboard uses Riyadh dates and times. Sessions retain their applied duration, capacity, and buffer through moves and reassignments. A stale edit or cancellation returns `409 SCHEDULED_SESSION_CHANGED`. A conflict returns `409 COACH_SCHEDULE_CONFLICT`. The active protected interval runs from start inclusive to end plus post-session buffer exclusive. Cancelled sessions remain visible in the list and release their protected interval. Scheduling mutations and their audits commit together.

## Implemented Booking Management Slice 1

Paths are relative to `/api/v1`. All six routes require an Admin bearer credential. The dashboard uses the same-origin relay with its existing CSRF and session checks.

| Method and path | Permission | Request and success response |
|---|---|---|
| GET `/bookings` | `booking.read` | Required `scheduledSessionId` and optional `limit` (1–100, default 50) and `after` cursor. Returns 200 with `session`, newest-first `items`, and `nextCursor`. |
| GET `/clients/{clientId}/booking-memberships` | `booking.read` | Required `scheduledSessionId`. Returns 200 with the Client's membership choices, each with a package label and kind, Riyadh validity dates, eligibility, and a reason if ineligible. Session packages include the initial allowance, confirmed commitments, and remaining commitments. |
| POST `/bookings` | `booking.assist` | Send `clientId`, `scheduledSessionId`, and `membershipId`. Returns 201 with `{ bookingId, status: "PENDING" }`. |
| POST `/bookings/{id}/approve` | `booking.approve` | Omit the body or use an empty JSON object. Confirms a pending booking and returns 204. |
| POST `/bookings/{id}/reject` | `booking.approve` | Send a nonblank `reason` up to 500 characters. Rejects a pending booking and returns 204. |
| POST `/bookings/{id}/cancel` | `booking.cancel.decide` | Send a nonblank `reason` up to 500 characters. Cancels a pending or confirmed booking and returns 204. |

The session summary contains session and coach details, capacity, status, and `confirmedBookingCount`. Booking items contain the immutable Client, session, and membership IDs, Client display name, frozen package label, status, timestamps, and `requiresReview`. Financial and agreement data stay outside both booking reads. A history cursor belongs to its session. `nextCursor: null` marks the final page.

A pending booking holds no seat or commitment. Creation and approval require the session's current start to be strictly later than the database time sampled after locking the session. Both operations check that the Client owns the selected active membership through its Purchase. They check the frozen session types, current expiry, and coverage of the entire scheduled interval. Membership validity includes both its first and final Riyadh calendar days. A session may end at midnight immediately after the final day. Session packages must have a remaining confirmation commitment, including when confirmations are for past sessions. Past confirmed bookings remain visible and can still be cancelled. Time packages use validity and type eligibility without a commitment limit. Approval leaves the membership and financial records untouched.

Scheduled-session cancellation preserves existing booking statuses, blocks approval, and removes the cancelled session from occupancy and commitments. A moved session retains its confirmed bookings and their seats. `requiresReview` reflects whether the current scheduled interval or session type falls outside a confirmed booking's membership coverage. Pending bookings are evaluated against the current session when the Admin approves them.

All writes require `Idempotency-Key`. Successful retries use the original response, and a changed request within the same actor and operation returns `409 IDEMPOTENCY_KEY_REUSED`. The API returns `{ code, requestId }` for errors. Booking conflicts include `SCHEDULE_START_IN_PAST`, `SLOT_FULL`, `BOOKING_ALREADY_EXISTS`, `MEMBERSHIP_NOT_ELIGIBLE`, `SESSION_CANCELLED`, and `BOOKING_STATE_CONFLICT`. A failed approval leaves the booking pending. The booking status, retry outcome, and audit event commit together. The audit records the Admin, timestamp, previous and new statuses, and decision reason when required.

## Implemented attendance submission slice

The [O-09 owner brief](milestone-3-o09-owner-decision-brief.md) and
[next-slice roadmap](milestone-3-next-slices.md) are proposals only. They introduce
no route, DTO, status, outcome, deadline or entitlement behavior into this
implemented contract. Verification/debit APIs require separate policy/design
approval and implementation authorization. The published OpenAPI snapshot remains
the executable contract for the current gated implementation.

The attendance workspace reuses `GET /scheduling/my-sessions` for a Coach's schedule. The dashboard relay allowlists the Coach's date window and pagination filters. It obtains the Coach identity from the authenticated session.

- `GET /attendance/sessions/{sessionId}` uses `attendance.read` for Admin and the assigned Coach. It returns `{ session, serverTime, submissionEnabled, items, nextCursor }`. The session includes its revision, schedule and cancellation state, and the frozen Coach, start and session type after the first submission. Each item has a Booking ID, participant display name, Booking status, revision number, outcome, submitted time and review status. Current confirmed participants without a submission have revision 0 and status `UNSUBMITTED`. Submitted participants have status `PENDING_REVIEW`, including after Booking cancellation. A cancelled session exposes only previously submitted history. The response omits Membership and financial data. Use `limit` (default 50, range 1–100) and an optional visible Booking UUID `after` for pagination.
- `POST /attendance/sessions/{sessionId}/submit` uses `attendance.submit` for the current assigned Coach. Send `Idempotency-Key` and JSON `{ expectedScheduleRevision, entries: [{ bookingId, expectedRevision, outcome: "ATTENDED" }] }`. Select 1–50 distinct confirmed Bookings from this session. Use revision 0 for the first submission. Unselected participants remain unsubmitted. Success returns `204`. The API rechecks scope and compares database time with scheduled start under the session lock. It saves each revision, its audit event and the idempotency result atomically.

Wrong roles return `403`. Absent or out-of-scope sessions and Bookings return `404 SCHEDULED_SESSION_NOT_FOUND` or `404 BOOKING_NOT_FOUND`. Malformed requests and duplicate entries return `400 INVALID_INPUT`. An absent or invalid key returns `400 INVALID_IDEMPOTENCY_KEY`. A cursor outside this roster returns `400 INVALID_ATTENDANCE_CURSOR`. Domain conflicts return `409 SESSION_NOT_STARTED`, `SESSION_CANCELLED`, `SCHEDULED_SESSION_CHANGED`, `BOOKING_NOT_CONFIRMED`, `ATTENDANCE_REVISION_STALE`, or `ATTENDANCE_STATE_CONFLICT`. A same-key replay rechecks current scope. Changing the normalized request yields `409 IDEMPOTENCY_KEY_REUSED`. Existing key expiry and transient transaction retry rules apply.

Normal API startup keeps submission closed with `409 WORKFLOW_NOT_ENABLED` until the O-09 deadline is approved. Disposable integration instances enable capture through the programmatic test configuration. The deployed API has no environment override. A pending submission does not count as held attendance or deduct any entitlement.

The [Admin return and Coach reaffirmation slice](milestone-3-attendance-return-reaffirmation.md#implemented-contract) adds participant history at `GET /attendance/sessions/{sessionId}/participants/{bookingId}` and JSON/idempotent `POST` commands at that path plus `/return` (Admin only) or `/reaffirm` (assigned Coach only). Return requires `{ expectedScheduleRevision, expectedRevision, reason }`; reaffirmation requires `{ expectedScheduleRevision, expectedRevision, reviewedReturnId, outcome: "ATTENDED" }`. Both return `204` and retain the capture gate. History uses the same bounded `limit` / UUID `after` pagination, within the selected participant’s revisions. The roster adds `RETURNED` and `returnEnabled`. A return is attached to the exact latest pending revision. Coach acknowledges the exact return reason and appends a new ATTENDED revision; pending/unsubmitted participants cannot be reaffirmed. Wrong return acknowledgment yields `409 ATTENDANCE_RETURN_STALE`; stale revision/schedule and state conflicts retain the existing codes. Cancelled-record writes are blocked, and immutable history remains visible. No editable attendance detail, acceptance, verification or deduction is introduced.

## Implemented payment recording

`POST /payments` requires a bearer credential, `Idempotency-Key`, and Admin or the current Staff grant `payment.record`. Send `clientId`, `intakeId`, `amount`, `currency`, `method`, and `receivedAt`. The Client must have an existing Client profile. Use a positive decimal string with up to two fractional digits, `SAR`, and one of `CASH`, `BANK_TRANSFER`, `MADA`, or `STC_PAY`. Send a past or current ISO timestamp with an explicit offset and up to millisecond precision. Optional `reference` and `evidence` fields hold a transaction reference and a supporting note or external evidence reference.

Success returns `201` with `{ paymentId, status: "UNVERIFIED" }`. The record has no Purchase link and creates no financial postings or membership changes. A same-key replay with the same input returns the original recording response. Generate one intake UUID per reported receipt and retain it across retries, including retries with a new idempotency key. A reused intake UUID returns `409 PAYMENT_INTAKE_EXISTS` without disclosing the existing record. Reference numbers are evidence and carry no global uniqueness guarantee. The runtime role can update only the verification status and metadata during the verification transition.

## Implemented payment verification

`POST /payments/{paymentId}/verify` requires an Admin bearer credential, a UUID payment ID, and `Idempotency-Key`. Omit the body or send an empty JSON object. Success returns `200` with `{ paymentId, status: "VERIFIED" }`. The API records the authenticated Admin, database timestamp, and `PAYMENT_VERIFIED` audit event in the same transaction. Receipt information is immutable. Verification creates no allocation, purchase balance change, credit, or membership change.

A same-key replay for the same payment returns the original success. Reusing the key for another payment returns `409 IDEMPOTENCY_KEY_REUSED`. An ineligible status returns `409 PAYMENT_NOT_UNVERIFIED`, and an unknown UUID returns `404 PAYMENT_NOT_FOUND`.

## Implemented payment allocation

`POST /payments/{paymentId}/allocations` requires an Admin bearer credential, a UUID payment ID, and `Idempotency-Key`. Send a Purchase UUID as `purchaseId` and a positive decimal string with at most two fractional digits as `amount`. Success returns `201` with `{ allocationId, paymentId, purchaseId, amount, currency: "SAR" }`. The API formats the amount with two fractional digits.

The payment must be verified and the Purchase must belong to the same Client. An allocation uses up part or all of the payment's remaining amount. Each allocation records the Admin and database timestamp. The payment row lock, allocation insert, `PAYMENT_ALLOCATED` audit event, and retry outcome share one transaction. The allocation is an immutable assignment of funds. Applying funds to a Purchase balance and activating memberships are separate operations.

Same-key replays of the normalized request return the original allocation. A change to the payment ID, Purchase ID, or amount returns `409 IDEMPOTENCY_KEY_REUSED`. Missing records return `404 PAYMENT_NOT_FOUND` or `404 PURCHASE_NOT_FOUND`. Ineligible payments, cross-Client requests, and amounts above the available payment amount return `409 PAYMENT_NOT_VERIFIED`, `409 PAYMENT_PURCHASE_CLIENT_MISMATCH`, and `409 PAYMENT_ALLOCATION_EXCEEDS_AVAILABLE`, respectively.

## Write retries

A retryable command accepts an idempotency key. Scope it to actor and canonical operation, with a digest of normalized command input including target IDs. A successful command commits its replay outcome, state, audit, and outbox together. Recheck current authorization and resource scope before returning a recorded outcome. Same key and digest replays the committed success. A changed digest yields 409 IDEMPOTENCY_KEY_REUSED. A rollback stores no successful outcome. For a timeout or documented transient lock failure, retry with the same key and input. Do not retry a business conflict blindly. Domain posting keys outlive HTTP retry records. See [shared command transaction](business-rules.md#shared-command-transaction).

References: [OWASP CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html), [Socket.IO origin controls](https://socket.io/docs/v4/handling-cors).

## Foundation boundary

The API exposes liveness and PostgreSQL readiness, sign-in and token operations, scoped account reads, non-Admin disablement, staff grant changes, and studio settings. The dashboard relay allows `GET /me`, `POST /auth/socket-ticket` and the catalog routes above. It keeps tokens in host-only cookies and binds its CSRF header to the current refresh credential. Foundation technical defaults are five-minute access tokens, a seven-day absolute refresh session, and 30-second single-use socket tickets.

Registration and recovery remain `ONBOARDING_POLICY_PENDING` stubs. S2-A implements Admin invitation and separate Client email proof/password setup as documented below. Ordinary activation, the separate Admin exception, and commission reads return `WORKFLOW_NOT_ENABLED` after authorization and input checks. The API rejects new Staff activation grants and denies both stubs to Staff even when a legacy row exists. See [O-15](milestone-2-readiness-review.md#o-15-authorization-conflict). No membership or commission records are loaded or mutated. See [local setup](../README.md).

## S1-A Admin commercial operations

The Admin-only dashboard workspace `/commercial` supports existing active Client positive-price purchase acceptance, manual SAR receipt recording, Admin verification, explicit purchase allocation, funding review and separate Membership activation. It uses the existing command DTOs and idempotency rules; SAR 0 entry was added later by S1-C below; neither slice adds payment authority, automatic activation or production attendance. Positive-price acceptance now rejects inactive Clients with `CLIENT_NOT_ACTIVE` before writing.

The positive-price allocation API locks the receipt and purchase, rechecks current authorization and ownership, and rejects allocations above the frozen purchase's remaining price with `PAYMENT_ALLOCATION_EXCEEDS_PURCHASE_PRICE`. Different receipts competing for the same purchase serialize on the purchase lock. Existing receipt-availability checks remain authoritative. This is an API service check; the existing database trigger's receipt-limit/ownership checks and existing direct-database privileges remain unchanged. Defensive funding/activation checks still reject historical or direct-DB overfunded records.

`GET /purchases/{purchaseId}/audit` requires **both** `purchase.funding.read` and `audit.read`, checked separately because action arrays otherwise use OR semantics. It returns only acceptance, allocated-receipt recording/verification, that purchase's allocations and its Membership activation events. It omits arbitrary audit details, agreement/payment evidence and unrelated events. `limit` defaults to 50 (1–50); `after` is the previous `nextCursor`. Cursors must belong to the same scoped history or return `INVALID_PURCHASE_AUDIT_CURSOR`. Ordering uses descending `(created_at, id)` and retains database timestamp precision. No commission/private-schema access is introduced. Unallocated receipts have no purchase relationship and are not included.

Dashboard retries retain an immutable body/key for each command and checkpoint acknowledged stages, including stable receipt intake IDs. A lost response can be replayed without duplicate records; a later failed stage does not create another receipt. Only deterministic validation rejections reopen the corresponding input. The workflow keeps identifiers visible and does not persist agreement or receipt data after navigation. Leaving/reloading the page is not automatic workflow recovery; keep it open until completion and retain the displayed identifiers for Admin review if a conflict requires intervention.


## S1-C Admin complimentary commercial operations

At `/commercial`, Admin can choose **Complimentary (SAR 0)**, search/select an existing active Client, select an eligible published SAR 0 package, and record the existing agreement method/evidence plus mandatory complimentary purpose. Changing purchase type clears the selected package and shows only that type's eligible SAR versions. Existing paginated Client/package choices and empty/loading states are retained.

The exact `POST /api/studio/v1/purchases/complimentary` dashboard relay uses the existing Admin identity, Origin/Host, refresh-bound CSRF, bounded strict JSON and idempotency checks. It returns only the backend's Purchase, acceptance and Membership references and original issuance status. Ineligible or duplicate versions retain the existing bounded errors. Backend eligibility and duplication rules are unchanged; the dashboard continues selecting active Clients only.

Issuance creates the existing pending Membership. The workspace reads authoritative zero-price funding and Membership status without creating any receipt, verification, allocation or revenue. Admin must separately confirm activation through the existing `activate-membership` endpoint, which reuses the same Membership. The existing paid/partial-funding paths and reasoned override remain unchanged. A failed funding/Membership read exposes **Refresh funding and membership**, preserving the acknowledged Purchase ID; uncertain command responses retain their exact body/key for replay.

The existing purchase audit endpoint now also includes the exact Purchase's `COMPLIMENTARY_ACCEPTANCE` event via its persisted acceptance relationship. Its existing conjunctive funding/audit authority, field allowlist and per-Purchase cursor boundary remain unchanged. No agreement evidence or arbitrary audit details are exposed. The dashboard accepts that additional target type while retaining the same safe response projection. Authorization loss discards the private workflow.

No database/schema/migration change is required. OpenAPI adds the `purchaseId` response property. This independent slice starts from main and does not depend on the S2-A Draft PR. [Completion evidence](s1c-complimentary-operations.md) records decisions, implementation and executed checks.


## S1-B1 Admin Client profile maintenance

S1-B1 maintains existing Client identities. Admin can edit `displayName` and explicitly disable account access. Staff retain the existing `client.manage` reads; that grant does not confer mutation rights. Client creation, email/phone changes, self-registration, invitation delivery, verification, recovery and reactivation remain gated/excluded under O-02.

### Profile command

`PATCH /api/v1/clients/{id}` requires current Admin-only `user.manage`, `Idempotency-Key`, and a strict JSON object:

```json
{ "displayName": "Client name", "expectedDisplayName": "Previously read exact name" }
```

The new name is trimmed, must contain 1–120 characters and no control characters. `expectedDisplayName` is the exact stored string from the detail response, including any legacy whitespace; it is not normalized. Unexpected fields and query parameters are rejected. No email, role, account state, credentials, User/profile association or commercial fields can be changed.

The command locks the target identity and Client profile, rechecks current authorization, requires a Client-role User with a profile (`404 CLIENT_NOT_FOUND` otherwise), then compares the expected name. A stale name returns `409 CLIENT_PROFILE_CHANGED` without a successful idempotency record. The exact-value precondition does not detect an intervening change that subsequently restores the same name; no revision column is introduced in this slice.

Successful responses are `204`. Retry scope is `(actor, client.profile.update, key)` for 24 hours. The digest includes the Client UUID, normalized new name and exact expected name. Concurrent identical retries return the original result without another mutation or audit. Successful replay remains successful after another authorized name edit, while still checking current authority and target scope. Changed payloads or expired keys return the existing idempotency conflicts. A new key whose requested name already equals the expected/current name succeeds without a change event.

`CLIENT_PROFILE_UPDATED` is recorded transactionally with actor, target type `USER`, target Client/User UUID, request ID and timestamp. Redacted metadata is only `{ "fields": ["displayName"] }`; names and request bodies are not copied to audit metadata. Audit failure rolls back both the name change and retry outcome. There is no new audit-history endpoint or access grant.

The new migration adds the audit-action enum value and grants `studio_api` only `UPDATE(display_name)` on `client_profile`. It grants no INSERT/DELETE, identity reassignment, email or credential privileges. Apply it only in an independently approved environment; implementation verification uses a disposable loopback database.

### Application rollback and migration compatibility

For `20261127000100_client_profile_maintenance`, roll back the application while leaving the migration applied. It adds an audit enum value and a column privilege, without removing or changing the tables/columns used by the preceding application. The preceding S1-A application does not issue profile-maintenance writes or include `CLIENT_PROFILE_UPDATED` in its scoped Purchase audit query. Before rolling back any other version or consumer, verify that its audit readers can coexist with the additional action. Stop/drain S1-B1 instances and in-flight commands before completing the application rollback; keep the migration history intact.

The added `UPDATE(display_name)` grant can remain during application rollback; it does not enable a write endpoint in the older application. If the rollback also requires removing this unused runtime privilege, first verify that no running version or other authorized operation depends on it. A separately authorized database change can then revoke only that column grant (`REVOKE UPDATE (display_name) ON public.client_profile FROM studio_api`). Do not revoke existing table/identity/audit privileges. If the feature is later restored, explicitly restore and verify the column privilege through an authorized change: an already-applied Prisma migration will not automatically run again to restore a manually revoked grant. These are rollback instructions, not authorization to execute database changes.

Preserve every committed `CLIENT_PROFILE_UPDATED` audit row, its actor/target/request identifiers and timestamp, and the enum value needed to interpret that evidence. Do not delete audit rows, rewrite the enum type or edit/delete an applied migration to imitate an older schema. Destructive enum/evidence removal is unnecessary for application rollback and risks losing traceability or breaking readers and dependencies.

Any later database cleanup requires separate authorization, review of all stored values and schema/application/reporting dependencies, preservation of audit evidence under the approved retention requirements, verified backups/restore capability and rehearsal in an isolated disposable database. An application rollback alone is not a reason to perform that cleanup. No new migration or database cleanup is part of this follow-up.

### Dashboard

The existing `/clients/{id}` page adds Admin-only name editing, current-profile refresh and explicit account-disable confirmation. Disablement reuses `POST /api/v1/users/{id}/disable`, existing `ACCOUNT_DISABLED` auditing and session revocation. It does not cancel bookings, suspend Memberships or change financial records. There is no arbitrary status dropdown or reactivation action.

The same-origin relay permits only `PATCH clients/{uuid}` and `POST users/{uuid}/disable` as new writes. It requires exact configured Origin/Host, refresh-bound CSRF, a bounded JSON body, an idempotency key and an `X-Studio-Actor` matching the current Admin identity. The disable relay verifies that the target resolves through the existing Client detail scope before forwarding. Tokens remain in Secure HttpOnly cookies; only projected errors and no-content success cross the relay.

An uncertain write retains its immutable body/key, locks competing actions and offers an explicit same-request retry. Refresh does not discard an uncertain intent. Navigation/reload clears this in-memory checkpoint, so the UI instructs Admin to review the current record before a new submission. A successful confirmed refresh clears stale-edit conflicts. Account mismatch or authorization denial unmounts the profile workflow, aborts pending reads and discards old handlers/intents. Focus/visibility revalidation conceals the profile while checking. Existing Client history/BFCache protection remains enabled.

Automatic focus/visibility revalidation updates the server summary while preserving a dirty display-name draft and its original exact `expectedDisplayName`. It does not clear a conflict belonging to that draft. Explicit profile refresh requires confirmation before discarding unsaved input; cancelling preserves both the draft and its precondition. Only a successful confirmed refresh resets that draft/conflict to the saved name. A confirmed save resets the draft baseline to the acknowledged name before the follow-up read. An uncertain write remains immutable during either refresh path.

### Verification

Backend regression tests beginning `S1-B1` cover exact-name validation, current authority, object scope, runtime column privileges, concurrent edits/retries, audit rollback, retry expiry, S1-A funding/explicit activation and preservation of commercial records on disablement. Dashboard tests beginning `S1-B1` cover relay boundaries and Chrome interaction/retry/account-switch scenarios. Chrome tests require `STUDIO_TEST_CHROME` and run independently from Foundation CI.


## Implemented S2-A Admin Client onboarding

S2-A creates a new CLIENT User and ClientProfile with no credentials, issues a
single-use initial link for **manual** Admin sharing, then requires separate email
proof and a separate password-setup authorization. Email proof leaves account
PENDING_VERIFICATION; only successful password setup makes it ACTIVE. No purchase,
payment, Membership, booking, attendance, entitlement or commission operation occurs.
Registration, password recovery, reactivation, email/role correction and identity
merge remain excluded/gated. Existing records are never automatically linked.

All paths are relative to `/api/v1`. Admin commands use current `user.manage`, an
active Admin bearer and `Idempotency-Key`; Staff with any grants are denied writes.
Management DTOs reject extra fields/queries. Names are trimmed 1–120 without
controls; email is validated up to 254 and normalized with existing trim+lower
convention (no alias/dot/plus rewriting). Global unique email wins concurrent
creation; other-role/missing-profile identities conflict without repair.

| Method / endpoint | Request | Success |
|---|---|---|
| POST `/users/invite` | `{email, displayName}` | 201 `{clientId, challengeId, expiresAt, linkAvailable, setupLink?}`. Raw fragment-bearing link only on first execution. |
| GET `/clients/{id}/onboarding` | No query/body | Status projection: NOT_STARTED, INVITED, VERIFY_EMAIL, SET_PASSWORD, COMPLETED, REVOKED or DISABLED; optional revision/expiry/canReissueAt/delivery. No credentials. |
| POST `/users/{id}/onboarding/reissue` | `{expectedRevision, reason}` | 200 same disclosure projection; only unfinished INVITED Client. |
| POST `/users/{id}/onboarding/revoke` | `{expectedRevision, reason}` | 204; invalidate unfinished chain, retain records. No restart/reactivation or implicit disablement. |
| POST `/auth/accept-invitation` | `{token}` | Public 202 `{accepted:true}` after INVITE consume, pending state and encrypted EMAIL intent commit together. |
| POST `/auth/verify-email` | `{token}` | Public 200 `{token, expiresAt}` containing a distinct short-lived PASSWORD authorization; email is verified but access remains pending. |
| POST `/auth/setup-password` | `{token,password}` | Public 204; password authorization consume, Argon2id hash, ACTIVE, case completion, sibling invalidation and audit commit together. No automatic login. |
| POST `/auth/resend-verification` | `{email}` | Public generic 202 `{accepted:true}` for absent/ineligible/cooldown/eligible identities; only eligible pending case queues a proof. No account-state disclosure. |

Setup and EMAIL proofs expire after **24 hours** from DB issuance. Replacement
requires **60 seconds** since latest same-purpose issuance and permits at most
**5 replacement issuances per recipient/purpose in a rolling hour**; initial
issuance is excluded from the replacement count. Public suppression returns the
same acknowledgement. Delivery retries retain the same live proof and do not count
as new issuance or extend expiry. HTTP public endpoints also have 10-request/minute
per-IP per-route throttling; password hashing is bounded to two operations.
Generic resend uses a minimum 80ms normal-response budget to reduce simple timing
differences; this is not a constant-time/distributed-abuse guarantee.

Technical decisions within the authorized implementation: PASSWORD authorization
expires in **15 minutes**; new password is **12–256 characters**, unmodified and
hashed with the existing Argon2id helper. These extend the previous local seed
minimum for setup, without changing existing login validation. Proof/password
stages are separate commits. Opening links (GET) never consumes or sends email.
Expired/superseded/consumed/wrong-purpose/revoked/disabled proofs return generic
`400 CHALLENGE_INVALID_OR_EXPIRED`. Invalid password input does not consume a live
PASSWORD authorization. A lost proof-success response does not mint a ticket on
replay: request fresh email proof. No ordinary session is issued before ACTIVE.

Reissue/resend revokes unfinished descendants and increments case revision under
the exact User lock. Case revoke blocks the whole chain; account disablement also
blocks all consumption through the current User-state check. Old proofs never
revive; ACTIVE credentials cannot be overwritten through setup. A consumed initial
link may naturally expire while a legitimately issued next-stage proof remains
valid. Same-key Admin replay returns original IDs/expiry without redisclosing a
secret, even after later transitions, subject to current Admin/target authority.
The 24-hour command-retry window remains distinct from proof validity. An uncertain
first disclosure requires explicit reissue rather than duplicate Client creation.

Errors include `409 CLIENT_IDENTITY_CONFLICT`, `ONBOARDING_CHANGED`,
`ONBOARDING_NOT_ELIGIBLE`, `ONBOARDING_RATE_LIMITED`, existing idempotency conflicts,
strict 400 validation, 401/403 authority, 404 scoped target, 429 throttle/busy and
503 retry/unavailability. `ONBOARDING_DELIVERY_KEY` (independent 32-byte hex key) and
configured Dashboard origin are required; missing configuration returns
ONBOARDING_UNAVAILABLE before public recipient lookup. No real provider is enabled.

Audit uses existing append-only AuditLog with safe Client/challenge/revision/request
references and explicit actor attribution; public credential actions use null or
verified subject actor rather than fabricated authenticated sessions. New actions:
CLIENT_INVITED, SETUP_LINK_REISSUED, ONBOARDING_REVOKED, SETUP_LINK_CONSUMED,
EMAIL_CHALLENGE_ISSUED, EMAIL_VERIFIED, PASSWORD_SETUP_COMPLETED, ACCOUNT_ENABLED and
ONBOARDING_REJECTED. Rejected duplicate/proof events use ONBOARDING_REQUEST targets
and a separate bounded rejected-outcome transaction so domain rollback does not
invent a successful mutation. No email/name/password/raw token/digest/body appears
in audit metadata. Untrusted transport exception text is discarded.

The application-owned queue stores AES-256-GCM encrypted EMAIL delivery payloads
bound by challenge ID, separate from digest-only proofs. No initial SETUP link is
emailed. The replaceable transport interface includes bilingual subject/text and
verification URL; FakeVerificationTransport captures messages only in isolated
harness memory. OnboardingDeliveryService.dispatch is an explicit worker boundary;
there is no default provider or scheduled sender. Without an authorized adapter,
intents remain queued. Claims use 30-second fenced leases, bounded batches and up
to eight attempts with exponential 30-second–one-hour backoff, stopping at proof
expiry/invalidation. Payload is cleared on acceptance/expiry/invalidation; provider
acceptance does not prove inbox delivery or email ownership. An uncertain send may
produce duplicate copies of the same single-use proof, never a fresh credential.

Dashboard: Admin `/clients/new` and the existing Client detail onboarding panel
provide creation, status, one-time manual disclosure, reasoned replacement/revoke,
60-second cooldown and immutable retry handling. Ordinary profile/status reads
never disclose links; Staff retain their Client reads and S1-B1 restrictions.
Account/focus/visibility changes conceal the link and revalidate current Admin;
Client history/BFCache guards remain. Secret disclosure is memory-only and cleared
on navigation/refresh/hide; copying is an explicit Admin action.

Public `/setup`, `/verify-email` and `/setup-password` strip proof fragments before
API use and require deliberate POSTs. Their `/api/onboarding/*` allowlist enforces
exact Origin/Host, bounded JSON and a signed 15-minute pre-authentication nonce
cookie/header. This is separate from refresh-bound Dashboard CSRF. The browser
password authorization is Secure HttpOnly SameSite=Strict, never returned in browser
JSON. Verification returns browser-only `{verified:true, flowId}` with a random
non-secret correlation ID. The relay binds that ID to the HttpOnly authorization;
the password page receives it in a stripped fragment and retains only this ID in
its own history entry for reload. Browser password POST is exactly
`{password, flowId}`; the relay forwards the existing API-service `{token,password}`
only when that form's ID matches the cookie. A different tab's verification replaces
the single browser-wide password authorization; the older tab is rejected without
forwarding or clearing the newer credential. The old flow must obtain fresh email
proof. A flow ID alone grants no setup authority; passwords and authorization
secrets are never stored in history or browser-readable storage.

Generic resend acknowledgement is a neutral notice, not proof consumption or
completion. It preserves the current proof, password authorization and form draft,
including suppressed requests. The public body/status does not disclose whether
issuance occurred. An actual replacement still invalidates old credentials in the
backend, which rejects their subsequent use. The relay clears a matching password
authorization on successful completion or authoritative invalid/expired rejection,
not on resend acknowledgement or a different flow's mismatch.

Admin invitation name/email drafts remain in component memory through focus and
visibility revalidation; they are concealed while access is checked and cleared
on identity/access invalidation or successful invitation. Existing current-Admin
checks, actor binding and immutable command retry behavior remain enforced.

Completion does not create login cookies. Pages are no-store and conceal
password inputs on pagehide/BFCache restore. The API service response is for the
proof holder/relay, not an ordinary account access credential.

See [implementation, verification and rollback](s2a-onboarding-implementation.md).

## Implemented Business & Membership Operations — 29 November 2026

The [Milestone 1 operational contracts](milestone-1-operations.md) document the implemented registration-policy, self-registration, Client/Admin recovery, Team provisioning/profile/grant/history, Client–Coach assignment and Membership lifecycle routes. The generated [OpenAPI snapshot](../packages/api-contract/openapi.json) specifies their strict DTOs, conditional invitation disclosures, pagination and response shapes. This dated implementation supersedes earlier registration/recovery stubs while retaining initial Admin bootstrap and later finance/entitlement boundaries.

Admin Membership detail includes a scoped page of upcoming/in-progress confirmed bookings. `GET memberships/:id/confirmed-bookings` supports `after` and `limit` to reach further records. The UI links each to the existing explicit booking-decision screen. A lifecycle conflict returns `CONFIRMED_BOOKINGS_REQUIRE_DECISION`; it performs no booking mutation. Purchase review links prefill the exact Purchase ID in the existing funding viewer.

Activation accepts optional `startsOn` as a current/future Riyadh calendar date. Approval time and original validity are immutable. Derived states add `SCHEDULED`, `SUSPENDED` and `TERMINATED`; they never enable repeat activation. Activation also rechecks the Client’s current active state under its identity lock. Existing idempotency payload hashes remain compatible when `startsOn` is omitted.

Team invitation envelopes retain the established `clientId` identifier field for compatibility with the shared setup UI; on these fixed-role Team routes it identifies the newly provisioned Staff/Coach user. Reissue returns 200 with a once-disclosed invitation, and revoke returns 204 with no body. No setup/recovery secret appears in ordinary directory, history or public acknowledgement responses.

## Implemented S5 attendance verification and session ledger — 29 November 2026

`GET /attendance/verification-queue` is Admin-only (`attendance.verify`). Filters:
`status` (PENDING_REVIEW default, RETURNED, VERIFIED), Client/Coach/Membership UUID,
`from` inclusive / `until` exclusive UTC timestamps and `limit` 1–100 / scoped
`after` Booking cursor. It returns persisted revision/Booking/Membership context,
server-clock eligibility and balance, source history links and capture availability.

`POST /attendance/sessions/{sessionId}/participants/{bookingId}/verify` requires
Admin, JSON, Idempotency-Key, expected schedule/revision and exact `membershipId`.
Success 204 means decision, one SESSION debit (TIME: none), audit and retry result
committed together. Latest pending ATTENDED only. Returned/unsubmitted/stale,
cancelled, changed attribution, currently expired/suspended/terminated/scheduled,
invalid service interval/type, missing initial grant or insufficient units fails
atomically. No production configuration enables capture. Replaying the successful
key returns the original result under current authorization; a new key cannot
verify the same Booking twice. Return/reaffirmation history remains immutable;
verified revisions cannot be returned/reaffirmed through ordinary commands.

`GET /entitlements/memberships` and `GET /entitlements/memberships/{id}` use
`entitlement.read`: Admin or own Client. List accepts optional Admin `clientId`
and scoped cursor/limit. Detail paginates immutable entries and exposes original
allowance, net verified usage, ledger balance, usable balance, lifecycle/validity
and missing-grant review state. TIME has null numerical fields. Client responses
exclude internal reasons, audit, agreement and financial information.

`POST /entitlements/memberships/{id}/adjustments` requires Admin-only
`entitlement.adjust`, signed nonzero integer `units`, `expectedBalance`, kind
ADJUSTMENT/CORRECTION and reason. `POST .../{id}/entries/{entryId}/reverse`
requires a reason and appends one exact same-Membership inverse; no duplicate
or negative resulting balance. These are separate explicit service decisions,
never automatic financial or attendance corrections. All writes require JSON,
no query and Idempotency-Key; adjustments return 201 `{entryId}`.

Dashboard `/attendance` provides the Admin queue, filters, immutable history,
individual explicit confirmation and same-key recovery. `/entitlements` provides
own Client views and Admin adjustments/reversals. No bulk verification is exposed.
New relay writes require exact Origin/Host, session CSRF and actor binding, bounded
JSON, exact path/method/query and current backend authorization. Account changes
conceal the workspace and deny further commands.

## Implemented S6 installments and receivables

`GET /finance/purchases` (`finance.read`: Admin or own Client) accepts optional
Admin `clientId`, `overdue=true|false`, limit/after. Returns bounded purchase summaries
and backend `businessDate` in Riyadh. `GET /finance/purchases/{id}` returns current
obligation/settlement/outstanding, at most 60 immutable installments with original
and effective dates, statuses, latest five date revisions and paginated allocation
history. `GET /finance/installments/{id}/history` provides complete cursor-paginated
date revisions. Client responses omit internal reasons/actors/agreement evidence.

Admin-only `installment.manage`: `POST /finance/purchases/{id}/installments`
accepts `{installments:[{amount,dueOn}], agreementEvidence}` (1–60 lines, positive
SAR strings, strict YYYY-MM-DD). Total must exactly match frozen positive price;
no prior plan or allocated funds. Success 201 `{id}` identifies the immutable plan.
`POST /finance/installments/{id}/due-date` accepts `{expectedRevision,dueOn,reason}`
and appends a revision (initial expectedRevision 0). All writes require JSON,
Idempotency-Key and no query; reasons are mandatory. No original value is updated.

Existing `POST /payments/{id}/allocations` accepts optional `installmentId`.
Scheduled purchases require it, and it must belong to the exact purchase. Receipt,
purchase and installment caps serialize under receipt → purchase → installment
locks; installment settlement is counted once in purchase funding. Positive
allocation to a SAR 0 purchase is rejected. No automatic allocation, due-date
change, Membership activation or service effect occurs. Overdue begins only when
the effective due date precedes the backend Riyadh date and an amount remains.

## Implemented M2 financial integrity (30 November 2026)

Bearer/current-session rules apply. Every POST requires JSON, no query parameters
and `Idempotency-Key`. Money is a positive exact SAR string; reasons are trimmed
nonblank text up to 1,000 characters. See `integrity.dto.ts` and the generated
OpenAPI for exact request fields; see the financial contract for source/effect rules.

- `POST /payments/:id/authorize`: independent Admin receipt authorization;
  `evidenceExceptionReason` is required for provisional identity.
- `GET /finance/{payments,credit-lots,history,corrections,refunds}` and `/:id`:
  bounded UUID cursor pages (`after`, `limit` up to 100, optional Admin `clientId`);
  Clients receive own safe fields only; corrections are Admin-only.
- `GET/POST /finance/receipt-namespaces`, `POST /:id/disable`: Admin identity scopes.
- `POST /finance/clients/:id/credit`, `/payments/:id/convert-credit`,
  `/credit-lots/:id/{apply,decrease}` and `/allocations/:id/reallocate`: explicit
  Admin source-linked financial operations.
- `POST /finance/correction-requests`: independently granted Staff requests;
  `/corrections`, `/:id/initiate`, `/:id/decision`: separate Admin authority.
- `POST /finance/refunds`, `/:id/{decision,execution,resolution,returned}`:
  request/reserve/claim/reconcile/returned-cash journey; manual-credit cashout denied.
- `GET /finance/reconciliation`: Admin-only independent source discrepancies/totals.

The finite Dashboard relay projects safe response fields; its writes additionally
require Origin/Host, CSRF and the exact current `X-Studio-Actor`. No external payout
is initiated by these routes. Malformed historical purchase terms show
`requiresReview:true` with null amounts; no value is invented.

## M3 notification API (internal-test boundary)

`GET /notifications` accepts bounded `after`, `limit` and optional `unread=true/false`
and returns own safe `items,nextCursor,unreadCount`. `POST /notifications/:id/read`
sets `{read:boolean}` with current session and retry key. `GET/POST
/notifications/preferences` reads/sets `{locale:ar|en,emailEnabled:boolean}`.
`GET /notifications/failures` is Admin-only; `POST /notifications/:id/replay`
requires Admin, a reason and a failed IN_APP job in the explicitly enabled isolated
test instance. Default dispatch and replay return NOTIFICATION_DELIVERY_PAUSED.
Every POST requires JSON, no query fields, and Idempotency-Key. No external
dispatch endpoint exists. Email remains paused. See the notification contract.

## M3 own Client booking requests

`GET /client-workflows/sessions` requires offset `from,until` (at most 90 days),
bounded `limit,after`, and returns upcoming safe session capacity/Coach display
without roster. `GET /client-workflows/sessions/:id/memberships` returns only the
current Client's eligibility choices. `GET/POST /client-workflows/bookings` reads own
history/requests a PENDING booking with exact `scheduledSessionId,membershipId`.
`POST /client-workflows/bookings/:id/changes` accepts `kind:CANCEL|RESCHEDULE`,
reason and exact `targetSessionId` for rescheduling only. `GET /client-workflows/changes`
is own safe history. Admin alone reads `/pending-changes` and posts
`/changes/:id/decision` with APPROVED/REJECTED and reason. Every POST requires JSON,
no query parameters and retry key. Change approval uses the original exact Membership
and commits all service/audit effects or none. See the Client booking contract.

## M3 Admin operations center

`GET /api/v1/operations/queues` accepts finite `kind`, canonical queue-scoped `after`
and `limit` (1–100). `GET /operations/report` returns one persisted snapshot with SAR
strings, lifecycle counts and visibly excluded invalid frozen purchase prices.
`GET /operations/audit` exposes only allowlisted operational events/primitive fields;
`GET /operations/readiness` distinguishes process/schema availability from paused
external delivery and unattested production recovery. All require active Admin
`operations.read`; explicit Staff grants do not activate these surfaces.

`POST /operations/exports` requires Admin `operations.export`, Idempotency-Key,
`type` (REPORT/QUEUES/AUDIT), reason and bounded query fields where applicable.
The immutable audited JSON snapshot is returned by `GET /operations/exports/:id`
only to the current exporting Admin. Retries return the original export. Dashboard
`/operations-center` uses a finite same-origin relay and private attachment download.
See [operations contract](milestone-3-operations-contract.md).
