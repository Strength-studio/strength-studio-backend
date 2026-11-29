# Milestone 1 operations

The implementation status and validation record live in [the authoritative tracker](milestone-1-business-operations.md). This guide describes the operational contracts. The dated owner decisions M1-D01–D03 are recorded there and in the decision register.

## Accounts and registration

Admin uses **Clients → Invite Client** for Client records, or **Team and assignments** for Staff and Coaches. These fixed-role commands create an invited identity and the matching profile, never an Admin or a password. The initial manual setup link is disclosed once. A successful idempotent retry identifies the original invitation without redisclosing its capability. Admin can review setup state, reissue an unused invitation after its cooldown, revoke unfinished onboarding, correct a display name, or explicitly disable the account.

The recipient opens the manual link, requests a separate verification email, proves ownership of that email, and then sets a password of 12–256 characters. Opening an invitation alone does not enable authentication. Email proofs last 24 hours; password authorization lasts 15 minutes. The Dashboard retains the password authorization in a Secure HttpOnly cookie with a nonsecret per-tab correlation ID. These boundaries also apply to Staff and Coach provisioning. Staff receive no permissions by default.

Self-registration at `/register` is closed by default. Admin opens or closes it in **Team → Self-registration**, with a reason and the expected current policy revision. Unrelated studio-settings publication preserves registration rules. Starts and resends serialize with closure. Closing prevents new self-registration starts and self-registration resends; valid issued email/password proofs may finish. Admin invitations are independent of this setting. Public registration always acknowledges generically and never links, overwrites or repairs an existing identity, including cross-role collisions.

Client and Admin account recovery at `/recover` requires a currently verified ACTIVE account with existing credentials. The public acknowledgement is identical for missing, disabled, unfinished and unsupported accounts. Recovery does not reactivate disabled accounts, change roles/email, link identities or create a session. A recovery proof lasts 30 minutes, can be used once, and is superseded by an eligible replacement. Issuance has a 60-second cooldown and at most five requests per account per hour, in addition to HTTP throttles. Successful credential replacement, proof invalidation, all-session revocation and audit commit atomically. Socket access is revoked after commit. A failed audit leaves the proof reusable and the previous credentials/sessions intact.

Both email flows use encrypted pending payloads and the explicit transport boundary already used by S2-A. No real provider, default sender or worker is activated. The isolated tests supply a fake transport. A production email adapter and its operational approval remain outside this mission; a fake inbox or proof-reveal API is never exposed to users.

## Team, permissions and Coach assignments

Only Admin provisions Team members, edits profiles, disables accounts, changes Staff grants and manages Client–Coach assignments. Profile edits preserve identity/email/role and require the expected current name. The Team directory and individual histories support scoped pagination.

The effective delegated Staff actions remain exactly `client.manage`, `catalog.read`, `catalog.manage`, `audit.read` and `payment.record`. The UI offers these explicit grants only. Existing dormant grant records are preserved without acquiring authority. Admin-only membership, booking, verification, allocation, provisioning and commission boundaries remain enforced at API/action level. Permission changes are audited and live socket access is invalidated.

Admin explicitly selects an active verified Client and an active verified Coach with matching profiles, then supplies an assignment reason. Several Coaches may be current for a Client. One current assignment per individual Client–Coach pair is allowed; concurrent duplicates cannot create two. Ending one assignment requires a reason and closes that record permanently. A new later relationship creates a new record, leaving earlier history intact. Disabling an account does not silently reassign or erase its relationships.

Assignment does not select the Coach of a scheduled session, change booking authority, grant finance access or alter a Membership. No purchase or paid Membership is required merely to establish an account-level coaching relationship. Coaches can read only their own current assigned Client IDs/names through **My Clients**; cross-Coach filters and Client-history access are rejected. Admin can inspect individual assignment history and account/grant audit history.

## Membership activation and lifecycle

Paid and complimentary commercial operations retain their distinct purchase, evidence, funding, verification, allocation and activation steps. Complimentary issuance never creates a fabricated payment. Activation requires an eligible active Client and current purchase funding, or the existing explicit reasoned balance override. Approval time and initial allowance are recorded once. Admin may choose today or a future Riyadh start date; future-start membership is displayed as scheduled and cannot cover a service before its start. A retry returns original activation evidence.

The **Memberships** workspace lists operational queues, links the Client/purchase and displays original and effective expiration, current suspension/termination and immutable lifecycle events. It also shows the initial session allowance and a paginated list of upcoming/in-progress confirmed bookings, with direct links to explicit booking decisions. The purchase link prefills its exact ID in the funding viewer. Pagination makes older records accessible. All lifecycle writes require Admin, a reason, an idempotency key and the expected lifecycle revision.

| Operation | Required state and boundary | Result |
|---|---|---|
| Extend | Activated, not terminated. New date strictly later than current effective expiration and not already past | Preserves original expiration, activation and initial allowance. May restore an expired Membership prospectively. No purchase/payment or new session grant |
| Suspend | Activated, not terminated; start today or later within validity. Optional resumption date strictly later. No competing pending/current suspension | Use blocked over the half-open Riyadh date interval. Validity continues. End-dated resumption is evaluated directly from authoritative dates |
| Resume | Effective open-ended suspension within validity | Explicitly closes that interval on the current Riyadh date; preserves interval and event history. Does not extend validity |
| Terminate | Effective active or suspended Membership before expiry | Final termination now, retaining all history. No automatic refund, purchase cancellation or session adjustment |

Expiration and termination override resumption. Ordinary lifecycle commands cannot reactivate a terminal Membership, alter original activation/validity or issue initial entitlement again. Suspensions are date-based: a configured resumption date is the first usable date, at Riyadh midnight. Previous intervals remain available to booking coverage after later changes.

Suspension or termination is rejected if it would invalidate any upcoming or in-progress confirmed booking on a noncancelled session. Admin must make separate explicit booking decisions first. There is no automatic booking cancellation. The writer locks the Membership in the same order as booking creation/approval, then affected sessions, and samples database time after waiting. Pending bookings remain pending, and later approval rechecks lifecycle coverage. Financial consequences and the future entitlement ledger remain independent. Existing scheduled-session edits retain their explicit Admin workflow and booking review indicator; the owner’s M1-D03 rejection rule applies to lifecycle commands. No rescheduling or financial decision is made implicitly by a lifecycle change.

## API and database contracts

All routes are under `/api/v1`; the Dashboard uses a finite same-origin relay allowlist. Management writes require Origin/Host checks, refresh-bound CSRF, current Admin identity and an actor header bound to that identity. Public writes require a separate pre-auth CSRF nonce. Bearer email/recovery proofs are removed from URL fragments before use, never returned in public acknowledgements, persisted to browser storage or written to request/audit logs.

| Route | Purpose |
|---|---|
| `GET auth/registration-policy`, `POST auth/register` | Public availability and neutral Client registration |
| `GET/PUT studio-settings/onboarding` | Admin versioned rollout setting |
| `POST auth/request-password-reset`, `POST auth/reset-password` | Neutral recovery request and proof-bound credential update |
| `GET team`, `GET/PATCH team/:id`, `GET team/:id/history` | Admin directory/profile and scoped account/grant history |
| `POST team/staff`, `POST team/coaches` | Fixed-role invitation |
| `GET team/:id/onboarding`, `POST team/:id/onboarding/:kind` | Setup status, explicit reissue/revoke |
| `PUT staff-grants/:id/:permission`, `POST users/:id/disable` | Existing Admin grant and disable commands; Dashboard Team disable relay scopes the target before forwarding |
| `GET/POST coach-assignments`, `POST coach-assignments/:id/end` | Admin assignment/history; scoped current Coach reads |
| `GET memberships`, `GET memberships/:id`, `GET memberships/:id/confirmed-bookings` | Admin operational queue, immutable lifecycle history and scoped confirmed-booking review |
| `POST memberships/:id/lifecycle/:kind` | `extend`, `suspend`, `resume`, `terminate` |
| `POST purchases/:id/activate-membership` | Existing explicit activation; optional `startsOn` Riyadh date |

The generated OpenAPI snapshot specifies request validation and response shapes. List cursors are scoped to their current query; using another Client/Coach scope is rejected. Unknown fields, invalid dates, wrong methods and unsupported operations remain rejected.

Three additive migrations follow the 17-migration integrated baseline: account operations, account recovery and Membership lifecycle. Existing onboarding cases retain Admin Client provenance. Existing identities, grants, purchases, activation facts and audit records remain. New relations have restrictive foreign keys, scoped indexes and current-pair uniqueness. Application privileges remain narrow: fixed-role creation and credential updates use reviewed SECURITY DEFINER functions with fixed search paths and no PUBLIC execute privilege. General identity insertion/password/verified-email updates remain denied. Assignment closures and suspension history cannot be rewritten/reopened, and lifecycle events/audit are append-only to the runtime role.

Validation creates/upgrades only randomly named loopback test databases, including clones of the unchanged local template and historical migration-boundary fixtures. No production migration or data operation is authorized. There is no destructive down migration: recovery from an interrupted deploy is forward migration/retry or a separately reviewed database restore, preserving newly recorded history.
