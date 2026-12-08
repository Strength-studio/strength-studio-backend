# Strength Studio handover — API appendix

Companion to [PROJECT_HANDOVER.md](PROJECT_HANDOVER.md). Investigated 29 November 2026. All backend paths below have prefix `/api/v1`. **C** = checkout `487872d`; **M** = merged `1fb9c22`; **N** = Draft PR #8 `e1bd6b4`. A schema or route is not proof of production enablement.

This catalog transcribes committed OpenAPI and reconciles authorization with inspected controllers/services/`hasAction`. Swagger metadata has omissions: undocumented success bodies are identified below, class-wide error annotations can appear on public endpoints, and schemas do not express every `class-validator`, SQL, cross-resource or state rule. Service checks and the primary handover qualify them. Every protected route also requires a current ACTIVE verified identity/session. General 400/401/403/429/500/503 errors can apply even if absent from annotations.

## Navigation

- [C: 57 operations](#checkout-operations)
- [M: seven additions and behavior changes](#merged-main-additions)
- [N: 26 additions and replaced contracts](#draft-candidate-additions)
- [Schema and DTO inventory](#schema-and-dto-inventory)
- [Browser handlers and relay](#browser-handlers-and-relay)

<a id="checkout-operations"></a>

## Checkout operations

[C OpenAPI](https://github.com/Strength-studio/strength-studio-backend/blob/487872d3287116c4ab5b7430cfab0b0573b0e292/packages/api-contract/openapi.json) · [controller composition](https://github.com/Strength-studio/strength-studio-backend/blob/487872d3287116c4ab5b7430cfab0b0573b0e292/apps/backend/src/app.ts).

| Method | Endpoint | Purpose / source operation | Authentication | Authorization | Request / query | Response / HTTP codes | Status |
|---|---|---|---|---|---|---|---|
| GET | `/health` | Liveness (`HealthController_liveness`) | Public | None | No DTO body | 200: `{status:ok}`; documented codes 200 | Implemented; runtime not fully reverified here |
| GET | `/health/ready` | Readiness (`HealthController_readiness`) | Public | None | No DTO body | 200: `{status:ready}`; 503 on DB failure; documented codes 200 | Implemented; runtime not fully reverified here |
| POST | `/auth/login` | Login (`AuthController_login`) | Public | Active verified account credentials | [LoginDto](#c-logindto) | 200: [TokenPairDto](#c-tokenpairdto); documented codes 200 | Implemented; runtime not fully reverified here |
| POST | `/auth/refresh` | Refresh (`AuthController_refresh`) | Refresh token | Current own session; rotation/replay checks | [RefreshDto](#c-refreshdto) | 200: [TokenPairDto](#c-tokenpairdto); documented codes 200 | Implemented; runtime not fully reverified here |
| POST | `/auth/logout` | Logout (`AuthController_logout`) | Bearer or refresh | Own session | [LogoutDto](#c-logoutdto) | 204: empty; documented codes 204 | Implemented; runtime not fully reverified here |
| POST | `/auth/socket-ticket` | Ticket (`AuthController_ticket`) | Bearer | All roles: `account.self` | No DTO body | 200: `{ticket,expiresAt}`; documented codes 200 | Implemented; runtime not fully reverified here |
| POST | `/auth/register` | Register (`AuthController_register`) | Public | 409 policy stub | No DTO body | 409 disabled boundary; documented codes 409 | Stub / workflow disabled |
| POST | `/auth/verify-email` | Verify email (`AuthController_verifyEmail`) | Public | 409 policy stub | No DTO body | 409 disabled boundary; documented codes 409 | Stub / workflow disabled |
| POST | `/auth/reset-password` | Reset password (`AuthController_resetPassword`) | Public | 409 policy stub | No DTO body | 409 disabled boundary; documented codes 409 | Stub / workflow disabled |
| GET | `/me` | Me (`AccountsController_me`) | Bearer | All roles: `account.self` | No DTO body | 200: `{id,email,role}`; documented codes 200 | Implemented; runtime not fully reverified here |
| GET | `/users/{id}` | User (`AccountsController_user`) | Bearer | Admin `user.manage` OR Staff `client.manage`; Staff Client targets only | No DTO body | 200: `{id,email,role,accountState}`; documented codes 200 | Implemented; runtime not fully reverified here |
| POST | `/users/invite` | Invite (`AccountsController_invite`) | Bearer | Admin/Staff `client.manage`; 409 policy stub | [InviteClientDto](#c-inviteclientdto) | 409 disabled boundary; documented codes 409 | Stub / workflow disabled |
| POST | `/users/{id}/disable` | Disable (`AccountsController_disable`) | Bearer | Admin `user.manage`; non-Admin target only | No DTO body; key required | 204: empty; documented codes 204 | Implemented; runtime not fully reverified here |
| PUT | `/staff-grants/{id}/{permission}` | Grant (`AccountsController_grant`) | Bearer | Admin `staff.grant.manage`; Staff target only | [GrantDto](#c-grantdto); key required | 204: empty; documented codes 204 | Implemented; runtime not fully reverified here |
| GET | `/studio-settings` | Get (`StudioController_get`) | Bearer | Admin `studio.configure` | No DTO body | 200: `{activePolicy: policy or null}`; documented codes 200 | Implemented; runtime not fully reverified here |
| PUT | `/studio-settings` | Publish (`StudioController_publish`) | Bearer | Admin `studio.configure` | [StudioSettingsDto](#c-studiosettingsdto); key required | 200: Policy fields: id/version/effectiveAt/timezone/defaultCurrency; documented codes 200 | Implemented; runtime not fully reverified here |
| POST | `/memberships/{id}/activate` | Activate (`DeferredController_activate`) | Bearer | Admin only; 409 disabled | No DTO body | 409 disabled boundary; documented codes 409 | Stub / workflow disabled |
| POST | `/memberships/{id}/activate-exception` | Activate exception (`DeferredController_activateException`) | Bearer | Admin only; 409 disabled | [ExceptionDto](#c-exceptiondto) | 409 disabled boundary; documented codes 409 | Stub / workflow disabled |
| GET | `/admin/commissions` | Commissions (`DeferredController_commissions`) | Bearer | Admin only; 409 disabled | No DTO body | 409 disabled boundary; documented codes 409 | Stub / workflow disabled |
| GET | `/packages` | List public (`CatalogController_listPublic`) | Bearer | Admin or granted Staff `catalog.read`; Clients allowed | No DTO body; query `limit` optional, `after` optional | 200: untyped metadata; inspect controller/service; documented codes 200 | Implemented; runtime not fully reverified here |
| POST | `/packages` | Create package (`CatalogController_createPackage`) | Bearer | Admin or granted Staff `catalog.manage` | [CreatePackageDto](#c-createpackagedto); key required | 201: `{packageId}`; documented codes 201 | Implemented; runtime not fully reverified here |
| GET | `/packages/management` | List management (`CatalogController_listManagement`) | Bearer | Admin or granted Staff `catalog.manage` | No DTO body; query `limit` optional, `after` optional | 200: untyped metadata; inspect controller/service; documented codes 200 | Implemented; runtime not fully reverified here |
| GET | `/packages/{packageId}/versions/{versionId}` | Public version (`CatalogController_publicVersion`) | Bearer | Admin or granted Staff `catalog.read`; Clients allowed | No DTO body | 200: untyped metadata; inspect controller/service; documented codes 200 | Implemented; runtime not fully reverified here |
| PATCH | `/packages/{packageId}/versions/{versionId}` | Edit version (`CatalogController_editVersion`) | Bearer | Admin or granted Staff `catalog.manage` | [EditVersionDto](#c-editversiondto); key required | 204: empty; documented codes 204 | Implemented; runtime not fully reverified here |
| GET | `/packages/{packageId}/management` | Management (`CatalogController_management`) | Bearer | Admin or granted Staff `catalog.manage` | No DTO body; query `limit` optional, `after` optional | 200: untyped metadata; inspect controller/service; documented codes 200 | Implemented; runtime not fully reverified here |
| GET | `/packages/{packageId}/management/audit` | Package audit (`CatalogController_packageAudit`) | Bearer | Admin or Staff with BOTH `catalog.manage` AND `audit.read` | No DTO body; query `limit` optional, `after` optional | 200: untyped metadata; inspect controller/service; documented codes 200 | Implemented; runtime not fully reverified here |
| POST | `/packages/{packageId}/versions` | Create version (`CatalogController_createVersion`) | Bearer | Admin or granted Staff `catalog.manage` | [CreateVersionDto](#c-createversiondto); key required | 201: `{versionId}`; documented codes 201 | Implemented; runtime not fully reverified here |
| POST | `/packages/{packageId}/versions/{versionId}/publish` | Publish version (`CatalogController_publishVersion`) | Bearer | Admin or granted Staff `catalog.manage`; SAR 0 publication Admin only | [PublishVersionDto](#c-publishversiondto); key required | 204: empty; documented codes 204, 409 | Implemented; runtime not fully reverified here |
| POST | `/packages/{packageId}/archive` | Archive package (`CatalogController_archivePackage`) | Bearer | Admin or granted Staff `catalog.manage` | [ArchivePackageDto](#c-archivepackagedto); key required | 204: empty; documented codes 204 | Implemented; runtime not fully reverified here |
| GET | `/session-types` | List session types (`CatalogController_listSessionTypes`) | Bearer | Admin or granted Staff `catalog.read`; Clients allowed | No DTO body; query `limit` optional, `after` optional | 200: untyped metadata; inspect controller/service; documented codes 200 | Implemented; runtime not fully reverified here |
| POST | `/session-types` | Create session type (`CatalogController_createSessionType`) | Bearer | Admin only (`catalog.manage` + role) | [CreateSessionTypeDto](#c-createsessiontypedto); key required | 201: untyped metadata; inspect controller/service; documented codes 201 | Implemented; runtime not fully reverified here |
| POST | `/session-types/{sessionTypeId}/archive` | Archive session type (`CatalogController_archiveSessionType`) | Bearer | Admin only (`catalog.manage` + role) | [ArchiveSessionTypeDto](#c-archivesessiontypedto); key required | 204: empty; documented codes 204 | Implemented; runtime not fully reverified here |
| GET | `/clients` | List Client profiles (`ClientController_list`) | Bearer | Admin or Staff `client.manage` | No DTO body; query `limit` optional, `after` optional, `q` optional, `accountState` optional, `emailVerified` optional | 200: [ClientPageDto](#c-clientpagedto); documented codes 200, 400, 401, 403 | Implemented; runtime not fully reverified here |
| GET | `/clients/{id}` | Read a Client profile for management (`ClientController_detail`) | Bearer | Admin or Staff `client.manage` | No DTO body | 200: [ClientDetailDto](#c-clientdetaildto); documented codes 200, 400, 401, 403, 404 | Implemented; runtime not fully reverified here |
| GET | `/me/client-profile` | Read your Client profile (`ClientController_ownProfile`) | Bearer | Client owner only (`account.self`) | No DTO body | 200: [ClientSelfProfileDto](#c-clientselfprofiledto); documented codes 200, 400, 401, 403, 404 | Implemented; runtime not fully reverified here |
| POST | `/purchases/complimentary` | Accept a published SAR 0 version for an existing Client (`ComplimentaryController_accept`) | Bearer | Admin `purchase.accept_record` | [AcceptComplimentaryPackageDto](#c-acceptcomplimentarypackagedto); key required | 201: [ComplimentaryAcceptanceDto](#c-complimentaryacceptancedto); documented codes 201, 400, 401, 403, 404, 409 | Implemented; runtime not fully reverified here |
| POST | `/purchases/positive-price` | Accept a published positive-price version for an existing Client (`PositivePriceController_accept`) | Bearer | Admin `purchase.accept_record` | [AcceptPositivePricePackageDto](#c-acceptpositivepricepackagedto); key required | 201: [PositivePriceAcceptanceDto](#c-positivepriceacceptancedto); documented codes 201, 400, 401, 403, 404, 409 | Implemented; runtime not fully reverified here |
| POST | `/payments` | Record a reported SAR payment (`PaymentController_record`) | Bearer | Admin or Staff `payment.record` | [RecordPaymentDto](#c-recordpaymentdto); key required | 201: [RecordedPaymentDto](#c-recordedpaymentdto); documented codes 201, 400, 401, 403, 404, 409 | Implemented; runtime not fully reverified here |
| POST | `/payments/{paymentId}/verify` | Verify a recorded payment (`PaymentController_verify`) | Bearer | Admin `payment.verify` | empty object; key required | 200: [VerifiedPaymentDto](#c-verifiedpaymentdto); documented codes 200, 400, 401, 403, 404, 409 | Implemented; runtime not fully reverified here |
| POST | `/payments/{paymentId}/allocations` | Allocate verified payment funds to a purchase (`PaymentController_allocate`) | Bearer | Admin `payment.allocate` | [AllocatePaymentDto](#c-allocatepaymentdto); key required | 201: [PaymentAllocationDto](#c-paymentallocationdto); documented codes 201, 400, 401, 403, 404, 409 | Implemented; runtime not fully reverified here |
| GET | `/purchases/{purchaseId}/funding` | Read purchase funding (`PurchaseFundingController_summary`) | Bearer | Admin `purchase.funding.read` | No DTO body | 200: [PurchaseFundingDto](#c-purchasefundingdto); documented codes 200, 400, 401, 403, 404, 409, 500 | Implemented; runtime not fully reverified here |
| GET | `/purchases/{purchaseId}/membership` | Read membership activation state (`PurchaseFundingController_membership`) | Bearer | Admin `purchase.funding.read` | No DTO body | 200: [MembershipActivationStateDto](#c-membershipactivationstatedto); documented codes 200, 400, 401, 403, 404 | Implemented; runtime not fully reverified here |
| POST | `/purchases/{purchaseId}/activate-membership` | Activate the membership for a purchase (`PurchaseFundingController_activate`) | Bearer | Admin `membership.activate` | [ActivateMembershipDto](#c-activatemembershipdto); key required | 200: [MembershipActivationDto](#c-membershipactivationdto); documented codes 200, 400, 401, 403, 404, 409, 500, 503 | Implemented; runtime not fully reverified here |
| GET | `/scheduling/settings` | List scheduling settings for active session types (Admin only) (`SchedulingController_settings`) | Bearer | Admin `schedule.read` | No DTO body | 200: array of [SchedulingSettingsViewDto](#c-schedulingsettingsviewdto); documented codes 200, 401, 403 | Implemented; runtime not fully reverified here |
| PATCH | `/scheduling/settings/{sessionTypeId}` | Set scheduling defaults for a session type (Admin only) (`SchedulingController_setSettings`) | Bearer | Admin `schedule.manage` | [SchedulingSettingsDto](#c-schedulingsettingsdto); key required | 204: empty; documented codes 204, 400, 401, 403, 404, 409 | Implemented; runtime not fully reverified here |
| GET | `/scheduling/coaches` | List eligible coaches (Admin only) (`SchedulingController_coaches`) | Bearer | Admin `schedule.read` | No DTO body | 200: array of [EligibleCoachDto](#c-eligiblecoachdto); documented codes 200, 401, 403 | Implemented; runtime not fully reverified here |
| GET | `/scheduling/sessions` | List scheduled sessions by time window and optional coach (Admin only) (`SchedulingController_list`) | Bearer | Admin `schedule.read` | No DTO body; query `from` required, `until` required, `limit` optional, `after` optional, `coachId` optional | 200: [SchedulePageDto](#c-schedulepagedto); documented codes 200, 400, 401, 403 | Implemented; runtime not fully reverified here |
| POST | `/scheduling/sessions` | Schedule a session and assign a coach (Admin only) (`SchedulingController_create`) | Bearer | Admin `schedule.manage` | [CreateScheduledSessionDto](#c-createscheduledsessiondto); key required | 201: [ScheduledSessionCreatedDto](#c-scheduledsessioncreateddto); documented codes 201, 400, 401, 403, 404, 409 | Implemented; runtime not fully reverified here |
| GET | `/scheduling/my-sessions` | List the current Coach’s assigned sessions (`SchedulingController_own`) | Bearer | Coach own `schedule.read_own` | No DTO body; query `from` required, `until` required, `limit` optional, `after` optional | 200: [SchedulePageDto](#c-schedulepagedto); documented codes 200, 400, 401, 403 | Implemented; runtime not fully reverified here |
| PATCH | `/scheduling/sessions/{sessionId}` | Move or reassign an upcoming session (Admin only) (`SchedulingController_edit`) | Bearer | Admin `schedule.manage` | [EditScheduledSessionDto](#c-editscheduledsessiondto); key required | 204: empty; documented codes 204, 400, 401, 403, 404, 409 | Implemented; runtime not fully reverified here |
| POST | `/scheduling/sessions/{sessionId}/cancel` | Cancel an upcoming session with a reason (Admin only) (`SchedulingController_cancel`) | Bearer | Admin `schedule.manage` | [CancelScheduledSessionDto](#c-cancelscheduledsessiondto); key required | 204: empty; documented codes 204, 400, 401, 403, 404, 409 | Implemented; runtime not fully reverified here |
| GET | `/bookings` | List booking history and current capacity for a scheduled session (Admin only) (`BookingController_list`) | Bearer | Admin `booking.read` | No DTO body; query `scheduledSessionId` required, `limit` optional, `after` optional | 200: [BookingPageDto](#c-bookingpagedto); documented codes 200, 400, 401, 403, 404 | Implemented; runtime not fully reverified here |
| POST | `/bookings` | Create a pending booking for an explicitly selected membership (Admin only) (`BookingController_create`) | Bearer | Admin `booking.assist` | [CreateBookingDto](#c-createbookingdto); key required | 201: [BookingCreatedDto](#c-bookingcreateddto); documented codes 201, 400, 401, 403, 404, 409 | Implemented; runtime not fully reverified here |
| GET | `/clients/{clientId}/booking-memberships` | List a Client’s membership choices and eligibility for the selected session (Admin only) (`BookingController_choices`) | Bearer | Admin `booking.read` | No DTO body; query `scheduledSessionId` required | 200: array of [BookingMembershipDto](#c-bookingmembershipdto); documented codes 200, 400, 401, 403, 404 | Implemented; runtime not fully reverified here |
| POST | `/bookings/{id}/approve` | Revalidate and confirm a pending booking (Admin only) (`BookingController_approve`) | Bearer | Admin `booking.approve` | empty object; key required | 204: empty; documented codes 204, 400, 401, 403, 404, 409 | Implemented; runtime not fully reverified here |
| POST | `/bookings/{id}/reject` | Reject a pending booking with a reason (Admin only) (`BookingController_reject`) | Bearer | Admin `booking.approve` | [BookingReasonDto](#c-bookingreasondto); key required | 204: empty; documented codes 204, 400, 401, 403, 404, 409 | Implemented; runtime not fully reverified here |
| POST | `/bookings/{id}/cancel` | Cancel a pending or confirmed booking with a reason (Admin only) (`BookingController_cancel`) | Bearer | Admin `booking.cancel.decide` | [BookingReasonDto](#c-bookingreasondto); key required | 204: empty; documented codes 204, 400, 401, 403, 404, 409 | Implemented; runtime not fully reverified here |

<a id="merged-main-additions"></a>

## Merged main additions

[M OpenAPI](https://github.com/Strength-studio/strength-studio-backend/blob/1fb9c220a4f234f3eb21d87019376b95b7635c7a/packages/api-contract/openapi.json). Main has 64 total operations; C entries still exist subject to these changes.

| Method | Endpoint | Purpose / source operation | Authentication | Authorization | Request / query | Response / HTTP codes | Status |
|---|---|---|---|---|---|---|---|
| PATCH | `/clients/{id}` | Update an existing Client display name (`ClientController_update`) | Bearer | Admin `user.manage` | [UpdateClientProfileDto](#m-updateclientprofiledto); key required | 204: empty; documented codes 204, 400, 401, 403, 404, 409 | Implemented; runtime not fully reverified here |
| GET | `/purchases/{purchaseId}/audit` | Read audit history for a Purchase and its funding records (`PurchaseFundingController_audit`) | Bearer | Admin `purchase.funding.read` AND `audit.read` | No DTO body; query `limit` optional, `after` optional | 200: [PurchaseAuditPageDto](#m-purchaseauditpagedto); documented codes 200, 400, 401, 403, 404 | Implemented; runtime not fully reverified here |
| GET | `/attendance/sessions/{sessionId}` | Read the confirmed roster and submitted attendance (Admin or assigned Coach) (`AttendanceController_detail`) | Bearer | Admin or assigned/served Coach `attendance.read` | No DTO body; query `limit` optional, `after` optional | 200: [AttendanceDetailDto](#m-attendancedetaildto); documented codes 200, 400, 401, 403, 404 | Implemented; runtime not fully reverified here |
| GET | `/attendance/sessions/{sessionId}/participants/{bookingId}` | Read immutable participant submissions and Admin return decisions (Admin or assigned Coach) (`AttendanceController_history`) | Bearer | Admin or assigned/served Coach `attendance.read` | No DTO body; query `limit` optional, `after` optional | 200: [AttendanceHistoryDto](#m-attendancehistorydto); documented codes 200, 400, 401, 403, 404 | Implemented; runtime not fully reverified here |
| POST | `/attendance/sessions/{sessionId}/participants/{bookingId}/return` | Return the latest pending participant revision with a mandatory reason (Admin only) (`AttendanceController_returnForCorrection`) | Bearer | Admin `attendance.return`; test gate | [ReturnAttendanceDto](#m-returnattendancedto); key required | 204: empty; documented codes 204, 400, 401, 403, 404, 409 | Test-only implementation; production disabled |
| POST | `/attendance/sessions/{sessionId}/participants/{bookingId}/reaffirm` | Reaffirm ATTENDED after reviewing the latest return reason (assigned Coach only) (`AttendanceController_reaffirm`) | Bearer | Own Coach `attendance.reaffirm`; test gate | [ReaffirmAttendanceDto](#m-reaffirmattendancedto); key required | 204: empty; documented codes 204, 400, 401, 403, 404, 409 | Test-only implementation; production disabled |
| POST | `/attendance/sessions/{sessionId}/submit` | Submit attendance for explicitly selected confirmed participants (assigned Coach only) (`AttendanceController_submit`) | Bearer | Own Coach `attendance.submit`; test gate | [SubmitAttendanceDto](#m-submitattendancedto); key required | 204: empty; documented codes 204, 400, 401, 403, 404, 409 | Test-only implementation; production disabled |

Additional behavior changes on existing routes: paid acceptance requires ACTIVE Client; Admin allocation locks receipt then Purchase and rejects target overfunding with `PAYMENT_ALLOCATION_EXCEEDS_PURCHASE_PRICE`; `/commercial` exposes the complete paid entry journey; scoped purchase audit requires both funding/audit permission. Attendance writes require `attendanceCaptureForTesting:true` programmatically; normal `loadConfig` never enables it. Client profile PATCH is Admin-only and changes displayName with `expectedDisplayName`, never email/role/credentials.

<a id="draft-candidate-additions"></a>

## Draft candidate additions

[N OpenAPI](https://github.com/Strength-studio/strength-studio-backend/blob/e1bd6b48a55e5e61259a9c924a2ef0227f9f684b/packages/api-contract/openapi.json). These routes are absent from C and M. N has 90 total operations, not 90 additions. Public proof flows have a separate pre-auth CSRF browser boundary; there is no real email provider/default sender.

| Method | Endpoint | Purpose / source operation | Authentication | Authorization | Request / query | Response / HTTP codes | Status |
|---|---|---|---|---|---|---|---|
| GET | `/clients/{id}/onboarding` | Status (`OnboardingController_status`) | Bearer | Admin `user.manage`; fixed Client target | No DTO body | 200: [OnboardingStatusDto](#n-onboardingstatusdto); documented codes 200, 400, 403, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/users/{id}/onboarding/reissue` | Reissue (`OnboardingController_reissue`) | Bearer | Admin `user.manage`; fixed Client target | [OnboardingCommandDto](#n-onboardingcommanddto); key required | 200: [InvitationDto](#n-invitationdto); documented codes 200, 400, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/users/{id}/onboarding/revoke` | Revoke (`OnboardingController_revoke`) | Bearer | Admin `user.manage`; fixed Client target | [OnboardingCommandDto](#n-onboardingcommanddto); key required | 204: empty; documented codes 204, 400, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/auth/accept-invitation` | Accept (`OnboardingController_accept`) | Public proof | Purpose-bound single-use proof or neutral resend | [ProofDto](#n-proofdto) | 202: [AcceptedDto](#n-accepteddto); documented codes 202, 400, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/auth/setup-password` | Password (`OnboardingController_password`) | Public proof | Purpose-bound single-use proof or neutral resend | [PasswordSetupDto](#n-passwordsetupdto) | 204: empty; documented codes 204, 400, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/auth/resend-verification` | Resend (`OnboardingController_resend`) | Public proof | Purpose-bound single-use proof or neutral resend | [ResendProofDto](#n-resendproofdto) | 202: [AcceptedDto](#n-accepteddto); documented codes 202, 400, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/auth/request-password-reset` | Request reset (`OperationsController_requestReset`) | Public | Neutral policy/eligibility/proof rules; no Admin assignment | [ResendProofDto](#n-resendproofdto) | 202: [AcceptedDto](#n-accepteddto); documented codes 202, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| GET | `/auth/registration-policy` | Policy (`OperationsController_policy`) | Public | Neutral policy/eligibility/proof rules; no Admin assignment | No DTO body | 200: [PublicRegistrationPolicyView](#n-publicregistrationpolicyview); documented codes 200, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| GET | `/studio-settings/onboarding` | Settings (`OperationsController_settings`) | Bearer | Admin `studio.configure` | No DTO body | 200: [RegistrationPolicyView](#n-registrationpolicyview); documented codes 200, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| PUT | `/studio-settings/onboarding` | Publish (`OperationsController_publish`) | Bearer | Admin `studio.configure` | [RegistrationPolicyDto](#n-registrationpolicydto); key required | 200: [RegistrationPolicyView](#n-registrationpolicyview); documented codes 200, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| GET | `/team` | Team (`OperationsController_team`) | Bearer | Admin `user.manage`; fixed/scoped Team or assignment target | No DTO body; query `q` optional, `after` optional, `limit` optional | 200: [TeamPageView](#n-teampageview); documented codes 200, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| GET | `/team/{id}` | Member (`OperationsController_member`) | Bearer | Admin `user.manage`; fixed/scoped Team or assignment target | No DTO body | 200: [TeamMemberView](#n-teammemberview); documented codes 200, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| PATCH | `/team/{id}` | Name (`OperationsController_name`) | Bearer | Admin `user.manage`; fixed/scoped Team or assignment target | [TeamNameDto](#n-teamnamedto); key required | 204: empty; documented codes 204, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| GET | `/team/{id}/history` | History (`OperationsController_history`) | Bearer | Admin `user.manage`; fixed/scoped Team or assignment target | No DTO body; query `after` optional | 200: [TeamHistoryPageView](#n-teamhistorypageview); documented codes 200, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/team/staff` | Staff (`OperationsController_staff`) | Bearer | Admin `user.manage`; fixed/scoped Team or assignment target | [InviteDto](#n-invitedto); key required | 201: [InvitationDto](#n-invitationdto); documented codes 201, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/team/coaches` | Coach (`OperationsController_coach`) | Bearer | Admin `user.manage`; fixed/scoped Team or assignment target | [InviteDto](#n-invitedto); key required | 201: [InvitationDto](#n-invitationdto); documented codes 201, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| GET | `/team/{id}/onboarding` | Status (`OperationsController_status`) | Bearer | Admin `user.manage`; fixed/scoped Team or assignment target | No DTO body | 200: [OnboardingStatusDto](#n-onboardingstatusdto); documented codes 200, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/team/{id}/onboarding/reissue` | Reissue (`OperationsController_reissue`) | Bearer | Admin `user.manage`; fixed/scoped Team or assignment target | [OnboardingCommandDto](#n-onboardingcommanddto); key required | 200: [InvitationDto](#n-invitationdto); documented codes 200, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/team/{id}/onboarding/revoke` | Revoke (`OperationsController_revoke`) | Bearer | Admin `user.manage`; fixed/scoped Team or assignment target | [OnboardingCommandDto](#n-onboardingcommanddto); key required | 204: empty; documented codes 204, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| GET | `/coach-assignments` | Assignments (`OperationsController_assignments`) | Bearer | Admin `user.manage` OR own Coach `coach.clients.read` | No DTO body; query `after` optional, `clientId` optional, `coachId` optional, `limit` optional | 200: [CoachAssignmentPageView](#n-coachassignmentpageview); documented codes 200, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/coach-assignments` | Assign (`OperationsController_assign`) | Bearer | Admin `user.manage`; fixed/scoped Team or assignment target | [AssignmentDto](#n-assignmentdto); key required | 201: [CoachAssignmentView](#n-coachassignmentview); documented codes 201, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/coach-assignments/{id}/end` | End (`OperationsController_end`) | Bearer | Admin `user.manage`; fixed/scoped Team or assignment target | [ReasonDto](#n-reasondto); key required | 204: empty; documented codes 204, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| GET | `/memberships` | List (`MembershipController_list`) | Bearer | Admin `membership.manage` | No DTO body; query `after` optional, `clientId` optional, `limit` optional | 200: [MembershipPageView](#n-membershippageview); documented codes 200, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| GET | `/memberships/{id}` | Detail (`MembershipController_detail`) | Bearer | Admin `membership.manage` | No DTO body | 200: [MembershipDetailView](#n-membershipdetailview); documented codes 200, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| GET | `/memberships/{id}/confirmed-bookings` | Confirmed bookings (`MembershipController_confirmedBookings`) | Bearer | Admin `membership.manage` | No DTO body; query `after` optional, `limit` optional | 200: [ConfirmedMembershipBookingsView](#n-confirmedmembershipbookingsview); documented codes 200, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/memberships/{id}/lifecycle/{kind}` | Change (`MembershipController_change`) | Bearer | Admin `membership.manage` | [LifecycleDto](#n-lifecycledto); key required | 200: [MembershipChangeView](#n-membershipchangeview); documented codes 200, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |

### Replaced or extended existing contracts on N

| Method | Endpoint | Purpose / source operation | Authentication | Authorization | Request / query | Response / HTTP codes | Status |
|---|---|---|---|---|---|---|---|
| POST | `/users/invite` | Admin creates a Client and discloses its manual setup link once (`OnboardingController_invite`) | Bearer | Admin `user.manage`; fixed Client target | [InviteDto](#n-invitedto); key required | 201: [InvitationDto](#n-invitationdto); documented codes 201, 400, 403, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/auth/verify-email` | Verify (`OnboardingController_verify`) | Public proof | Purpose-bound single-use proof or neutral resend | [ProofDto](#n-proofdto) | 200: [PasswordAuthorizationDto](#n-passwordauthorizationdto); documented codes 200, 400, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/purchases/complimentary` | Accept a published SAR 0 version for an existing Client (`ComplimentaryController_accept`) | Bearer | Admin `purchase.accept_record` | [AcceptComplimentaryPackageDto](#c-acceptcomplimentarypackagedto); key required | 201: [ComplimentaryAcceptanceDto](#n-complimentaryacceptancedto); documented codes 201, 400, 401, 403, 404, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/purchases/{purchaseId}/activate-membership` | Activate the membership for a purchase (`PurchaseFundingController_activate`) | Bearer | Admin `membership.activate` | [ActivateMembershipDto](#n-activatemembershipdto); key required | 200: [MembershipActivationDto](#c-membershipactivationdto); documented codes 200, 400, 401, 403, 404, 409, 500, 503 | Draft #8; unmerged; not locally rerun |
| POST | `/auth/reset-password` | Reset (`OperationsController_reset`) | Public proof | Neutral policy/eligibility/proof rules; no Admin assignment | [PasswordSetupDto](#n-passwordsetupdto) | 204: empty; documented codes 204, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |
| POST | `/auth/register` | Register (`OperationsController_register`) | Public | Neutral policy/eligibility/proof rules; no Admin assignment | [InviteDto](#n-invitedto) | 202: [AcceptedDto](#n-accepteddto); documented codes 202, 400, 401, 403, 409 | Draft #8; unmerged; not locally rerun |

N `/me/client-profile` remains read-only; the new `/profile` screen asks the user to contact the studio for corrections. `POST /memberships/{id}/activate` and `activate-exception` remain disabled legacy routes. Use the purchase-scoped activation command. N adds `startsOn` to activation; fully funded/free and reasoned balance-override behavior remains. `POST users/invite` now requires Admin `user.manage`, replacing C/M client.manage policy stub.

<a id="schema-and-dto-inventory"></a>

## Schema and DTO inventory

Each table is the exact declared property inventory for that snapshot version. Repeated names appear only when their schema changes between baselines. “Required” reflects OpenAPI, not a guarantee that every condition is encoded. See DTO/service files for trimming, control-character rejection, conditionals, empty-body checks, ownership, state, post-lock time and SQL enforcement. References link to the applicable schema version. No real credentials, proofs, or tokens are included.

<a id="c-logindto"></a>

### C — LoginDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `email` | Yes | string (email) | maxLength=254 |
| `password` | Yes | string (password) | maxLength=256; writeOnly=true |

<a id="c-tokenpairdto"></a>

### C — TokenPairDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `accessToken` | Yes | string | No additional metadata |
| `refreshToken` | Yes | string | No additional metadata |
| `expiresIn` | Yes | number | No additional metadata |
| `refreshExpiresAt` | Yes | string (date-time) | No additional metadata |

<a id="c-refreshdto"></a>

### C — RefreshDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `refreshToken` | Yes | string | writeOnly=true |

<a id="c-logoutdto"></a>

### C — LogoutDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `refreshToken` | No | string | writeOnly=true |

<a id="c-inviteclientdto"></a>

### C — InviteClientDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `email` | Yes | string (email) | maxLength=254 |
| `displayName` | Yes | string | maxLength=120 |

<a id="c-grantdto"></a>

### C — GrantDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `enabled` | Yes | boolean | No additional metadata |

<a id="c-studiosettingsdto"></a>

### C — StudioSettingsDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `timezone` | Yes | string | No additional metadata |
| `defaultCurrency` | Yes | string | No additional metadata |

<a id="c-exceptiondto"></a>

### C — ExceptionDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `reason` | Yes | string | maxLength=500 |

<a id="c-createpackagedto"></a>

### C — CreatePackageDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `name` | Yes | string | maxLength=120 |
| `description` | Yes | string | maxLength=2000 |
| `price` | Yes | string | Nonnegative SAR amount with at most two decimal places |
| `kind` | Yes | `TIME / SESSION` | No additional metadata |
| `validityDays` | Yes | number | minimum=1 |
| `sessionAllowance` | No | number | minimum=1; nullable=true |
| `sessionTypeIds` | Yes | array of string | maxItems=50 |
| `code` | Yes | string | No additional metadata |

<a id="c-packagetermsdto"></a>

### C — PackageTermsDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `name` | Yes | string | maxLength=120 |
| `description` | Yes | string | maxLength=2000 |
| `price` | Yes | string | Nonnegative SAR amount with at most two decimal places |
| `kind` | Yes | `TIME / SESSION` | No additional metadata |
| `validityDays` | Yes | number | minimum=1 |
| `sessionAllowance` | No | number | minimum=1; nullable=true |
| `sessionTypeIds` | Yes | array of string | maxItems=50 |

<a id="c-createversiondto"></a>

### C — CreateVersionDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `expectedCurrentVersionId` | Yes | string (uuid) | No additional metadata |
| `terms` | Yes | [PackageTermsDto](#c-packagetermsdto) | nullable=true; Send null to clone the current version |

<a id="c-editversiondto"></a>

### C — EditVersionDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `name` | No | string | maxLength=120 |
| `description` | No | string | maxLength=2000 |
| `price` | No | string | Nonnegative SAR amount with at most two decimal places |
| `kind` | No | `TIME / SESSION` | No additional metadata |
| `validityDays` | No | number | minimum=1 |
| `sessionAllowance` | No | number | minimum=1; nullable=true |
| `sessionTypeIds` | No | array of string | maxItems=50 |
| `expectedDraftRevision` | Yes | number | minimum=1 |

<a id="c-publishversiondto"></a>

### C — PublishVersionDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `expectedCurrentVersionId` | Yes | string (uuid) | nullable=true |
| `expectedDraftRevision` | Yes | number | minimum=1 |

<a id="c-archivepackagedto"></a>

### C — ArchivePackageDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `expectedCurrentVersionId` | Yes | string (uuid) | nullable=true |
| `reason` | No | string | maxLength=240 |

<a id="c-createsessiontypedto"></a>

### C — CreateSessionTypeDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `code` | Yes | string | No additional metadata |
| `name` | Yes | string | maxLength=120 |
| `mode` | Yes | `INDIVIDUAL / GROUP` | No additional metadata |

<a id="c-archivesessiontypedto"></a>

### C — ArchiveSessionTypeDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `reason` | No | string | maxLength=240 |

<a id="c-clientdirectoryitemdto"></a>

### C — ClientDirectoryItemDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `displayName` | Yes | string | No additional metadata |
| `email` | Yes | string (email) | No additional metadata |
| `accountState` | Yes | `INVITED / PENDING_VERIFICATION / ACTIVE / DISABLED` | No additional metadata |
| `emailVerified` | Yes | boolean | No additional metadata |
| `createdAt` | Yes | string (date-time) | No additional metadata |

<a id="c-clientpagedto"></a>

### C — ClientPageDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `items` | Yes | array of [ClientDirectoryItemDto](#c-clientdirectoryitemdto) | No additional metadata |
| `nextCursor` | Yes | string | nullable=true |

<a id="c-clientdetaildto"></a>

### C — ClientDetailDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `displayName` | Yes | string | No additional metadata |
| `email` | Yes | string (email) | No additional metadata |
| `accountState` | Yes | `INVITED / PENDING_VERIFICATION / ACTIVE / DISABLED` | No additional metadata |
| `emailVerified` | Yes | boolean | No additional metadata |
| `createdAt` | Yes | string (date-time) | No additional metadata |
| `emailVerifiedAt` | Yes | string (date-time) | nullable=true |

<a id="c-clientselfprofiledto"></a>

### C — ClientSelfProfileDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `displayName` | Yes | string | No additional metadata |
| `email` | Yes | string (email) | No additional metadata |

<a id="c-acceptcomplimentarypackagedto"></a>

### C — AcceptComplimentaryPackageDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `clientId` | Yes | string (uuid) | No additional metadata |
| `packageId` | Yes | string (uuid) | No additional metadata |
| `packageVersionId` | Yes | string (uuid) | No additional metadata |
| `agreementMethod` | Yes | `SIGNED_AGREEMENT / VERBAL_AGREEMENT` | No additional metadata |
| `agreementEvidence` | Yes | string | minLength=1; maxLength=2000; Reference to a signed agreement or a supporting note for a verbal agreement, according to agreementMethod. |
| `purpose` | Yes | string | minLength=1; maxLength=240; Purpose of complimentary issuance. |

<a id="c-complimentaryacceptancedto"></a>

### C — ComplimentaryAcceptanceDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `acceptanceId` | Yes | string (uuid) | No additional metadata |
| `membershipId` | Yes | string (uuid) | No additional metadata |
| `status` | Yes | `PENDING_ACTIVATION` | No additional metadata |

<a id="c-acceptpositivepricepackagedto"></a>

### C — AcceptPositivePricePackageDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `clientId` | Yes | string (uuid) | No additional metadata |
| `packageId` | Yes | string (uuid) | No additional metadata |
| `packageVersionId` | Yes | string (uuid) | No additional metadata |
| `agreementMethod` | Yes | `SIGNED_AGREEMENT / VERBAL_AGREEMENT` | No additional metadata |
| `agreementEvidence` | Yes | string | minLength=1; maxLength=2000; Reference to a signed agreement or a supporting note for a verbal agreement, according to agreementMethod. |
| `purpose` | Yes | string | minLength=1; maxLength=240; Purpose of accepting the package. |

<a id="c-positivepriceacceptancedto"></a>

### C — PositivePriceAcceptanceDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `purchaseId` | Yes | string (uuid) | No additional metadata |

<a id="c-recordpaymentdto"></a>

### C — RecordPaymentDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `clientId` | Yes | string (uuid) | No additional metadata |
| `intakeId` | Yes | string (uuid) | Stable, caller-generated receipt intake ID. Reuse it when retrying the same reported payment. |
| `amount` | Yes | string | Positive decimal string with at most two fractional digits. |
| `currency` | Yes | `SAR` | No additional metadata |
| `method` | Yes | `CASH / BANK_TRANSFER / MADA / STC_PAY` | No additional metadata |
| `receivedAt` | Yes | string (date-time) | Receipt timestamp with an explicit UTC offset and at most millisecond precision. |
| `reference` | No | string | minLength=1; maxLength=200 |
| `evidence` | No | string | minLength=1; maxLength=2000; Supporting note or reference to evidence held outside the app. |

<a id="c-recordedpaymentdto"></a>

### C — RecordedPaymentDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `paymentId` | Yes | string (uuid) | No additional metadata |
| `status` | Yes | `UNVERIFIED` | No additional metadata |

<a id="c-verifiedpaymentdto"></a>

### C — VerifiedPaymentDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `paymentId` | Yes | string (uuid) | No additional metadata |
| `status` | Yes | `VERIFIED` | No additional metadata |

<a id="c-allocatepaymentdto"></a>

### C — AllocatePaymentDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `purchaseId` | Yes | string (uuid) | No additional metadata |
| `amount` | Yes | string | Positive decimal string with at most two fractional digits. |

<a id="c-paymentallocationdto"></a>

### C — PaymentAllocationDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `allocationId` | Yes | string (uuid) | No additional metadata |
| `paymentId` | Yes | string (uuid) | No additional metadata |
| `purchaseId` | Yes | string (uuid) | No additional metadata |
| `amount` | Yes | string | No additional metadata |
| `currency` | Yes | `SAR` | No additional metadata |

<a id="c-purchasefundingdto"></a>

### C — PurchaseFundingDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `purchaseId` | Yes | string (uuid) | No additional metadata |
| `currency` | Yes | `SAR` | No additional metadata |
| `purchasePrice` | Yes | string | Frozen purchase price with two fractional digits. |
| `allocatedAmount` | Yes | string | Total of existing allocations with two fractional digits. |
| `remainingAmount` | Yes | string | Amount still due with two fractional digits. |
| `fundingStatus` | Yes | `UNFUNDED / PARTIALLY_FUNDED / FULLY_FUNDED` | FULLY_FUNDED includes complimentary purchases with zero due. |

<a id="c-membershipactivationstatedto"></a>

### C — MembershipActivationStateDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `membershipId` | Yes | string (uuid) | nullable=true |
| `status` | Yes | `NOT_CREATED / PENDING_ACTIVATION / ACTIVE / EXPIRED / INELIGIBLE` | No additional metadata |

<a id="c-activatemembershipdto"></a>

### C — ActivateMembershipDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `override` | No | boolean | Explicit approval to activate a positive-price purchase with a balance due. |
| `overrideReason` | No | string | maxLength=500; Reason for proceeding with a balance due. Required when override is true. |

<a id="c-activatedmembershipdto"></a>

### C — ActivatedMembershipDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `purchaseId` | Yes | string (uuid) | No additional metadata |
| `status` | Yes | `ACTIVE` | No additional metadata |
| `activatedAt` | Yes | string (date-time) | No additional metadata |
| `validFrom` | Yes | string (date) | First validity date in Asia/Riyadh. |
| `validThrough` | Yes | string (date) | Last validity date in Asia/Riyadh, inclusive. |
| `initialSessionAllowance` | Yes | number | minimum=1; nullable=true |

<a id="c-membershipactivationdto"></a>

### C — MembershipActivationDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `membership` | Yes | [ActivatedMembershipDto](#c-activatedmembershipdto) | No additional metadata |
| `purchaseType` | Yes | `COMPLIMENTARY / POSITIVE_PRICE` | No additional metadata |
| `fundingStatus` | Yes | `UNFUNDED / PARTIALLY_FUNDED / FULLY_FUNDED` | No additional metadata |
| `overrideUsed` | Yes | boolean | No additional metadata |
| `overrideReason` | No | string | maxLength=500 |

<a id="c-schedulingsettingsviewdto"></a>

### C — SchedulingSettingsViewDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `durationMinutes` | Yes | integer | minimum=1 |
| `bufferMinutes` | Yes | integer | minimum=0; Post-session buffer, in minutes. |
| `groupCapacity` | Yes | integer | minimum=1; nullable=true; Required for group types. Omit or use null for individual types. |
| `sessionTypeId` | Yes | string (uuid) | No additional metadata |

<a id="c-schedulingsettingsdto"></a>

### C — SchedulingSettingsDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `durationMinutes` | Yes | integer | minimum=1 |
| `bufferMinutes` | Yes | integer | minimum=0; Post-session buffer, in minutes. |
| `groupCapacity` | No | integer | minimum=1; nullable=true; Required for group types. Omit or use null for individual types. |

<a id="c-eligiblecoachdto"></a>

### C — EligibleCoachDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `displayName` | Yes | string | No additional metadata |

<a id="c-scheduledsessiondto"></a>

### C — ScheduledSessionDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `sessionTypeId` | Yes | string (uuid) | No additional metadata |
| `sessionTypeName` | Yes | string | No additional metadata |
| `coach` | Yes | [EligibleCoachDto](#c-eligiblecoachdto) | No additional metadata |
| `startsAt` | Yes | string (date-time) | No additional metadata |
| `endsAt` | Yes | string (date-time) | No additional metadata |
| `bufferMinutes` | Yes | number | No additional metadata |
| `capacity` | Yes | number | No additional metadata |
| `revision` | Yes | number | No additional metadata |
| `status` | Yes | `SCHEDULED / CANCELLED` | No additional metadata |
| `cancelledAt` | Yes | string (date-time) | nullable=true |

<a id="c-schedulepagedto"></a>

### C — SchedulePageDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `items` | Yes | array of [ScheduledSessionDto](#c-scheduledsessiondto) | No additional metadata |
| `nextCursor` | Yes | string (uuid) | nullable=true |

<a id="c-createscheduledsessiondto"></a>

### C — CreateScheduledSessionDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `coachId` | Yes | string (uuid) | No additional metadata |
| `startsAt` | Yes | string (date-time) | Start instant with an explicit UTC offset. |
| `sessionTypeId` | Yes | string (uuid) | No additional metadata |

<a id="c-scheduledsessioncreateddto"></a>

### C — ScheduledSessionCreatedDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `sessionId` | Yes | string (uuid) | No additional metadata |

<a id="c-editscheduledsessiondto"></a>

### C — EditScheduledSessionDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `coachId` | Yes | string (uuid) | No additional metadata |
| `startsAt` | Yes | string (date-time) | Start instant with an explicit UTC offset. |
| `expectedRevision` | Yes | integer | minimum=1 |

<a id="c-cancelscheduledsessiondto"></a>

### C — CancelScheduledSessionDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `expectedRevision` | Yes | integer | minimum=1 |
| `reason` | Yes | string | minLength=1; maxLength=500 |

<a id="c-bookingsessiondto"></a>

### C — BookingSessionDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `sessionTypeId` | Yes | string (uuid) | No additional metadata |
| `sessionTypeName` | Yes | string | No additional metadata |
| `coach` | Yes | [EligibleCoachDto](#c-eligiblecoachdto) | No additional metadata |
| `startsAt` | Yes | string (date-time) | No additional metadata |
| `endsAt` | Yes | string (date-time) | No additional metadata |
| `status` | Yes | `SCHEDULED / CANCELLED` | No additional metadata |
| `capacity` | Yes | integer | No additional metadata |
| `confirmedBookingCount` | Yes | integer | No additional metadata |

<a id="c-bookingitemdto"></a>

### C — BookingItemDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `clientId` | Yes | string (uuid) | No additional metadata |
| `clientDisplayName` | Yes | string | No additional metadata |
| `scheduledSessionId` | Yes | string (uuid) | No additional metadata |
| `membershipId` | Yes | string (uuid) | No additional metadata |
| `packageLabel` | Yes | string | nullable=true |
| `status` | Yes | `PENDING / CONFIRMED / REJECTED / CANCELLED` | No additional metadata |
| `createdAt` | Yes | string (date-time) | No additional metadata |
| `updatedAt` | Yes | string (date-time) | No additional metadata |
| `requiresReview` | Yes | boolean | A confirmed booking whose current scheduled session falls outside its membership coverage. |

<a id="c-bookingpagedto"></a>

### C — BookingPageDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `session` | Yes | [BookingSessionDto](#c-bookingsessiondto) | No additional metadata |
| `items` | Yes | array of [BookingItemDto](#c-bookingitemdto) | No additional metadata |
| `nextCursor` | Yes | string (uuid) | nullable=true |

<a id="c-bookingmembershipdto"></a>

### C — BookingMembershipDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `membershipId` | Yes | string (uuid) | No additional metadata |
| `packageLabel` | Yes | string | nullable=true |
| `packageKind` | Yes | `TIME / SESSION` | nullable=true |
| `validFrom` | Yes | string (date) | nullable=true |
| `validThrough` | Yes | string (date) | nullable=true |
| `eligible` | Yes | boolean | No additional metadata |
| `reason` | Yes | `SESSION_CANCELLED / MEMBERSHIP_INACTIVE / MEMBERSHIP_EXPIRED / OUTSIDE_VALIDITY / SESSION_TYPE_NOT_ALLOWED / ALLOWANCE_EXHAUSTED` | nullable=true |
| `initialSessionAllowance` | Yes | integer | nullable=true |
| `confirmedCommitments` | Yes | integer | nullable=true |
| `remainingCommitments` | Yes | integer | nullable=true |

<a id="c-createbookingdto"></a>

### C — CreateBookingDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `scheduledSessionId` | Yes | string (uuid) | No additional metadata |
| `clientId` | Yes | string (uuid) | No additional metadata |
| `membershipId` | Yes | string (uuid) | No additional metadata |

<a id="c-bookingcreateddto"></a>

### C — BookingCreatedDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `bookingId` | Yes | string (uuid) | No additional metadata |
| `status` | Yes | `PENDING` | No additional metadata |

<a id="c-bookingreasondto"></a>

### C — BookingReasonDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `reason` | Yes | string | minLength=1; maxLength=500 |

<a id="m-updateclientprofiledto"></a>

### M — UpdateClientProfileDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `displayName` | Yes | string | minLength=1; maxLength=120; Trimmed display name; control characters are not accepted |
| `expectedDisplayName` | Yes | string | Exact displayName read from the Client detail; never trimmed or normalized |

<a id="m-purchaseauditeventdto"></a>

### M — PurchaseAuditEventDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `createdAt` | Yes | string (date-time) | No additional metadata |
| `actorId` | Yes | string (uuid) | nullable=true |
| `action` | Yes | string | No additional metadata |
| `targetType` | Yes | string | No additional metadata |
| `targetId` | Yes | string (uuid) | No additional metadata |
| `requestId` | Yes | string (uuid) | nullable=true |
| `reason` | Yes | string | nullable=true |

<a id="m-purchaseauditpagedto"></a>

### M — PurchaseAuditPageDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `items` | Yes | array of [PurchaseAuditEventDto](#m-purchaseauditeventdto) | No additional metadata |
| `nextCursor` | Yes | string (uuid) | nullable=true |

<a id="m-servedattributiondto"></a>

### M — ServedAttributionDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `coachId` | Yes | string (uuid) | No additional metadata |
| `coachDisplayName` | Yes | string | No additional metadata |
| `startsAt` | Yes | string (date-time) | No additional metadata |
| `sessionTypeId` | Yes | string (uuid) | No additional metadata |
| `sessionTypeName` | Yes | string | No additional metadata |

<a id="m-attendancesessiondto"></a>

### M — AttendanceSessionDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `sessionTypeId` | Yes | string (uuid) | No additional metadata |
| `sessionTypeName` | Yes | string | No additional metadata |
| `coach` | Yes | [EligibleCoachDto](#c-eligiblecoachdto) | No additional metadata |
| `startsAt` | Yes | string (date-time) | No additional metadata |
| `endsAt` | Yes | string (date-time) | No additional metadata |
| `revision` | Yes | number | No additional metadata |
| `cancelledAt` | Yes | string (date-time) | nullable=true |
| `served` | Yes | [ServedAttributionDto](#m-servedattributiondto) | nullable=true |

<a id="m-attendanceitemdto"></a>

### M — AttendanceItemDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `bookingId` | Yes | string (uuid) | No additional metadata |
| `clientDisplayName` | Yes | string | No additional metadata |
| `bookingStatus` | Yes | `CONFIRMED / CANCELLED` | No additional metadata |
| `revision` | Yes | number | No additional metadata |
| `outcome` | Yes | `ATTENDED` | nullable=true |
| `reviewStatus` | Yes | `UNSUBMITTED / PENDING_REVIEW / RETURNED` | No additional metadata |
| `submittedAt` | Yes | string (date-time) | nullable=true |

<a id="m-attendancedetaildto"></a>

### M — AttendanceDetailDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `session` | Yes | [AttendanceSessionDto](#m-attendancesessiondto) | No additional metadata |
| `serverTime` | Yes | string (date-time) | No additional metadata |
| `submissionEnabled` | Yes | boolean | No additional metadata |
| `returnEnabled` | Yes | boolean | No additional metadata |
| `items` | Yes | array of [AttendanceItemDto](#m-attendanceitemdto) | No additional metadata |
| `nextCursor` | Yes | string (uuid) | nullable=true |

<a id="m-attendancereturndto"></a>

### M — AttendanceReturnDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `adminId` | Yes | string (uuid) | No additional metadata |
| `decision` | Yes | `RETURNED` | No additional metadata |
| `reason` | Yes | string | No additional metadata |
| `decidedAt` | Yes | string (date-time) | No additional metadata |

<a id="m-attendancehistoryitemdto"></a>

### M — AttendanceHistoryItemDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `revision` | Yes | number | No additional metadata |
| `outcome` | Yes | `ATTENDED` | No additional metadata |
| `submissionKind` | Yes | `ORIGINAL / REAFFIRMATION` | No additional metadata |
| `submittedById` | Yes | string (uuid) | No additional metadata |
| `submittedAt` | Yes | string (date-time) | No additional metadata |
| `reviewDecision` | Yes | [AttendanceReturnDto](#m-attendancereturndto) | nullable=true |

<a id="m-attendancehistorydto"></a>

### M — AttendanceHistoryDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `bookingId` | Yes | string (uuid) | No additional metadata |
| `items` | Yes | array of [AttendanceHistoryItemDto](#m-attendancehistoryitemdto) | No additional metadata |
| `nextCursor` | Yes | string (uuid) | nullable=true |

<a id="m-returnattendancedto"></a>

### M — ReturnAttendanceDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `expectedScheduleRevision` | Yes | integer | minimum=1; maximum=2147483647 |
| `expectedRevision` | Yes | integer | minimum=1; maximum=2147483647 |
| `reason` | Yes | string | minLength=1; maxLength=1000; Mandatory Admin reason, trimmed before validation. |

<a id="m-reaffirmattendancedto"></a>

### M — ReaffirmAttendanceDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `expectedScheduleRevision` | Yes | integer | minimum=1; maximum=2147483647 |
| `expectedRevision` | Yes | integer | minimum=1; maximum=2147483647 |
| `reviewedReturnId` | Yes | string (uuid) | Acknowledges reviewing the reason on this exact return decision. |
| `outcome` | Yes | `ATTENDED` | No additional metadata |

<a id="m-submissionentrydto"></a>

### M — SubmissionEntryDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `bookingId` | Yes | string (uuid) | No additional metadata |
| `expectedRevision` | Yes | integer | minimum=0; maximum=2147483647; Use zero for the first submission. |
| `outcome` | Yes | `ATTENDED` | No additional metadata |

<a id="m-submitattendancedto"></a>

### M — SubmitAttendanceDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `expectedScheduleRevision` | Yes | integer | minimum=1; maximum=2147483647 |
| `entries` | Yes | array of [SubmissionEntryDto](#m-submissionentrydto) | minItems=1; maxItems=50 |

<a id="n-invitedto"></a>

### N — InviteDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `email` | Yes | string (email) | maxLength=254 |
| `displayName` | Yes | string | minLength=1; maxLength=120 |

<a id="n-invitationdto"></a>

### N — InvitationDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `clientId` | Yes | string (uuid) | No additional metadata |
| `challengeId` | Yes | string (uuid) | No additional metadata |
| `expiresAt` | Yes | string (date-time) | No additional metadata |
| `linkAvailable` | Yes | boolean | No additional metadata |
| `setupLink` | No | string | writeOnly=true |

<a id="n-onboardingstatusdto"></a>

### N — OnboardingStatusDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `status` | Yes | `NOT_STARTED / INVITED / VERIFY_EMAIL / SET_PASSWORD / COMPLETED / REVOKED / DISABLED` | No additional metadata |
| `revision` | No | number | No additional metadata |
| `expiresAt` | No | string (date-time) | nullable=true |
| `canReissueAt` | No | string (date-time) | nullable=true |
| `delivery` | No | `QUEUED / ACCEPTED / FAILED / None` | nullable=true |

<a id="n-onboardingcommanddto"></a>

### N — OnboardingCommandDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `expectedRevision` | Yes | number | minimum=1 |
| `reason` | Yes | string | minLength=1; maxLength=500 |

<a id="n-proofdto"></a>

### N — ProofDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `token` | Yes | string | minLength=43; maxLength=43; writeOnly=true |

<a id="n-accepteddto"></a>

### N — AcceptedDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `accepted` | Yes | boolean | No additional metadata |

<a id="n-passwordauthorizationdto"></a>

### N — PasswordAuthorizationDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `token` | Yes | string | writeOnly=true |
| `expiresAt` | Yes | string (date-time) | No additional metadata |

<a id="n-passwordsetupdto"></a>

### N — PasswordSetupDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `token` | Yes | string | minLength=43; maxLength=43; writeOnly=true |
| `password` | Yes | string | minLength=12; maxLength=256; writeOnly=true |

<a id="n-resendproofdto"></a>

### N — ResendProofDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `email` | Yes | string (email) | maxLength=254 |

<a id="n-complimentaryacceptancedto"></a>

### N — ComplimentaryAcceptanceDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `purchaseId` | Yes | string (uuid) | Exact Purchase for funding review and separate activation. |
| `acceptanceId` | Yes | string (uuid) | No additional metadata |
| `membershipId` | Yes | string (uuid) | No additional metadata |
| `status` | Yes | `PENDING_ACTIVATION` | No additional metadata |

<a id="n-membershipactivationstatedto"></a>

### N — MembershipActivationStateDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `membershipId` | Yes | string (uuid) | nullable=true |
| `status` | Yes | `NOT_CREATED / PENDING_ACTIVATION / ACTIVE / EXPIRED / SUSPENDED / TERMINATED / SCHEDULED / INELIGIBLE` | No additional metadata |

<a id="n-activatemembershipdto"></a>

### N — ActivateMembershipDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `startsOn` | No | string (date) | Optional current or future Riyadh start date; defaults to today. |
| `override` | No | boolean | Explicit approval to activate a positive-price purchase with a balance due. |
| `overrideReason` | No | string | maxLength=500; Reason for proceeding with a balance due. Required when override is true. |

<a id="n-publicregistrationpolicyview"></a>

### N — PublicRegistrationPolicyView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `registrationEnabled` | Yes | boolean | No additional metadata |

<a id="n-registrationpolicyview"></a>

### N — RegistrationPolicyView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `registrationEnabled` | Yes | boolean | No additional metadata |
| `policyId` | Yes | string (uuid) | nullable=true |

<a id="n-registrationpolicydto"></a>

### N — RegistrationPolicyDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `reason` | Yes | string | maxLength=500 |
| `registrationEnabled` | Yes | boolean | No additional metadata |
| `expectedPolicyId` | Yes | object (uuid) | nullable=true |

<a id="n-object"></a>

### N — Object

No named properties in this schema; inspect its composition/controller.

<a id="n-teammemberview"></a>

### N — TeamMemberView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `email` | Yes | string (email) | No additional metadata |
| `role` | Yes | `STAFF / COACH` | No additional metadata |
| `accountState` | Yes | `INVITED / PENDING_VERIFICATION / ACTIVE / DISABLED` | No additional metadata |
| `emailVerified` | Yes | boolean | No additional metadata |
| `displayName` | Yes | string | nullable=true |
| `permissions` | Yes | array of string | Effective explicit delegated actions only; no implicit Staff authority. |

<a id="n-teampageview"></a>

### N — TeamPageView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `items` | Yes | array of [TeamMemberView](#n-teammemberview) | No additional metadata |
| `nextCursor` | Yes | string (uuid) | nullable=true |

<a id="n-teamhistoryeventview"></a>

### N — TeamHistoryEventView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `action` | Yes | string | No additional metadata |
| `actorId` | Yes | string (uuid) | nullable=true |
| `createdAt` | Yes | string (date-time) | No additional metadata |
| `reason` | Yes | string | nullable=true |
| `redactedDetails` | Yes | object | Redacted operational evidence; no proof or credentials. |

<a id="n-teamhistorypageview"></a>

### N — TeamHistoryPageView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `items` | Yes | array of [TeamHistoryEventView](#n-teamhistoryeventview) | No additional metadata |
| `nextCursor` | Yes | string (uuid) | nullable=true |

<a id="n-teamnamedto"></a>

### N — TeamNameDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `reason` | Yes | string | maxLength=500 |
| `displayName` | Yes | string | maxLength=120 |
| `expectedName` | Yes | object | maxLength=120; nullable=true |

<a id="n-namedprofileview"></a>

### N — NamedProfileView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `displayName` | Yes | string | No additional metadata |

<a id="n-coachassignmentview"></a>

### N — CoachAssignmentView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `clientId` | Yes | string (uuid) | No additional metadata |
| `client` | Yes | [NamedProfileView](#n-namedprofileview) | No additional metadata |
| `assignedAt` | Yes | string (date-time) | No additional metadata |
| `coachId` | No | string (uuid) | Admin-only assignment history field. |
| `coach` | No | [NamedProfileView](#n-namedprofileview) | No additional metadata |
| `assignedBy` | No | string (uuid) | No additional metadata |
| `reason` | No | string | No additional metadata |
| `endedAt` | No | string (date-time) | nullable=true |
| `endedBy` | No | string (uuid) | nullable=true |
| `endReason` | No | string | nullable=true |

<a id="n-coachassignmentpageview"></a>

### N — CoachAssignmentPageView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `items` | Yes | array of [CoachAssignmentView](#n-coachassignmentview) | No additional metadata |
| `nextCursor` | Yes | string (uuid) | nullable=true |

<a id="n-assignmentdto"></a>

### N — AssignmentDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `reason` | Yes | string | maxLength=500 |
| `clientId` | Yes | string (uuid) | No additional metadata |
| `coachId` | Yes | string (uuid) | No additional metadata |

<a id="n-reasondto"></a>

### N — ReasonDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `reason` | Yes | string | maxLength=500 |

<a id="n-membershipview"></a>

### N — MembershipView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `purchaseId` | Yes | string (uuid) | No additional metadata |
| `clientId` | Yes | string (uuid) | No additional metadata |
| `clientName` | Yes | string | No additional metadata |
| `packageName` | Yes | string | nullable=true |
| `status` | Yes | `PENDING_ACTIVATION / SCHEDULED / ACTIVE / SUSPENDED / EXPIRED / TERMINATED` | No additional metadata |
| `revision` | Yes | number | minimum=0 |
| `activatedAt` | Yes | string (date-time) | nullable=true |
| `validFrom` | Yes | string (date) | nullable=true |
| `originalValidThrough` | Yes | string (date) | nullable=true |
| `effectiveValidThrough` | Yes | string (date) | nullable=true |
| `suspendedFrom` | Yes | string (date) | nullable=true |
| `resumeOn` | Yes | string (date) | nullable=true |
| `terminatedAt` | Yes | string (date-time) | nullable=true |
| `initialSessionAllowance` | Yes | number | nullable=true |

<a id="n-membershippageview"></a>

### N — MembershipPageView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `items` | Yes | array of [MembershipView](#n-membershipview) | No additional metadata |
| `nextCursor` | Yes | string (uuid) | nullable=true |

<a id="n-confirmedmembershipbookingview"></a>

### N — ConfirmedMembershipBookingView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `scheduledSessionId` | Yes | string (uuid) | No additional metadata |
| `startsAt` | Yes | string (date-time) | No additional metadata |
| `endsAt` | Yes | string (date-time) | No additional metadata |
| `sessionTypeName` | Yes | string | No additional metadata |

<a id="n-confirmedmembershipbookingsview"></a>

### N — ConfirmedMembershipBookingsView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `items` | Yes | array of [ConfirmedMembershipBookingView](#n-confirmedmembershipbookingview) | No additional metadata |
| `total` | Yes | number | No additional metadata |
| `nextCursor` | Yes | string (uuid) | nullable=true |

<a id="n-membershiphistoryview"></a>

### N — MembershipHistoryView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `id` | Yes | string (uuid) | No additional metadata |
| `revision` | Yes | number | No additional metadata |
| `kind` | Yes | `EXTEND / SUSPEND / RESUME / TERMINATE` | No additional metadata |
| `actorId` | Yes | string (uuid) | No additional metadata |
| `reason` | Yes | string | No additional metadata |
| `createdAt` | Yes | string (date-time) | No additional metadata |
| `result` | Yes | [MembershipView](#n-membershipview) | No additional metadata |

<a id="n-membershipdetailview"></a>

### N — MembershipDetailView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `confirmedBookings` | Yes | [ConfirmedMembershipBookingsView](#n-confirmedmembershipbookingsview) | No additional metadata |
| `membership` | Yes | [MembershipView](#n-membershipview) | No additional metadata |
| `history` | Yes | array of [MembershipHistoryView](#n-membershiphistoryview) | No additional metadata |

<a id="n-lifecycledto"></a>

### N — LifecycleDto

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `reason` | Yes | string | maxLength=500 |
| `expectedRevision` | Yes | number | minimum=0 |
| `validThrough` | No | string (date) | No additional metadata |
| `startsOn` | No | string (date) | No additional metadata |
| `resumeOn` | No | object (date) | nullable=true |

<a id="n-membershipchangeview"></a>

### N — MembershipChangeView

| Field | Required | Type / reference | Declared constraints / purpose |
|---|---|---|---|
| `eventId` | Yes | string (uuid) | No additional metadata |
| `revision` | Yes | number | No additional metadata |
| `kind` | Yes | `EXTEND / SUSPEND / RESUME / TERMINATE` | No additional metadata |
| `membership` | Yes | [MembershipView](#n-membershipview) | No additional metadata |

<a id="browser-handlers-and-relay"></a>

## Browser handlers and relay

| Browser handler | Behavior | Security / contract |
|---|---|---|
| `GET /api/session/csrf` | Refresh-bound HMAC challenge | Requires refresh cookie; returns CSRF only, never bearer/refresh |
| `POST /api/session/login` | API login and cookie storage | Exact Origin/Host; bounded 4 KiB JSON with exactly email/password |
| `POST /api/session/refresh` | Rotation and new cookies | Exact Origin/Host, refresh-bound CSRF; tab coordination in UI |
| `POST /api/session/logout` | Own session revocation and clear cookies | CSRF if refresh present; absent session clears safely |
| `/api/studio/v1/[...path]` | Finite domain relay, not generic proxy | Access cookie to bearer; writes also refresh cookie/CSRF/Origin/key; bounded bodies/queries and explicit response projection |
| N `/api/onboarding/[action]` | Public setup/proof/password/registration/recovery bridge | Pre-auth nonce/Origin, fragment proof consumption, HttpOnly password authority and per-tab correlation; inspect action allowlist |

C relay supports me, socket-ticket, catalog, Client reads, purchase funding/membership/activation, scheduling and booking. C has no payment/acceptance relay or entry UI. M adds commercial, purchase audit, Client write and attendance routes. N adds operational/onboarding domains. Many backend routes (for example general studio/grant primitives on C) are intentionally absent from the browser allowlist. Unknown path/method/query combinations return 404/405/400 before forwarding; handler-specific HEAD/OPTIONS behavior must not be generalized.

No backend Swagger UI is registered. Generate snapshot after building with `pnpm openapi`, then verify the diff. The contract has a fixed `/api/v1` prefix and OpenAPI version `1`, with no implemented negotiation/deprecation framework or generated client package. Global errors are `{code,requestId}`. Amounts are decimal strings, service instants have offsets, and business dates use `YYYY-MM-DD`. Lists are cursor-based; do not invent page-number/offset or sort parameters. See primary document for each list’s scope and ordering.

### Early responses whose Swagger metadata is untyped

These are inspected service projections, not invented response DTO class names. Their fields are explicitly selected in [CatalogService](../apps/backend/src/catalog/catalog.service.ts) and the [catalog relay](../apps/dashboard/lib/catalog-relay.ts). Clients must not assume every Prisma field is returned.

| Response / operation | Actual JSON shape |
|---|---|
| Public version projection | `id, packageId, version, name, description, price, currency, kind, validityDays, sessionAllowance, publishedAt, sessionTypes`; each type has `id,code,name,mode`. Public list/detail also includes package `code`. Price has exactly two fractional digits. |
| GET packages | `{items:[public version projection], nextCursor}`; only current issued versions of unarchived packages |
| GET exact public version | One public version projection; superseded/draft/archived version is not returned through this route |
| GET packages/management | `{items:[{id,code,archivedAt,currentVersion}],nextCursor}`; currentVersion is null or `{id,version}` |
| GET package/management | `{id,code,archivedAt,items:[management version projection],nextCursor}`; management projection adds `draftRevision,basedOnVersionId,supersededAt` to version fields, without the public `code` addition |
| GET package/management/audit | `{items:[{id,createdAt,actorId,action,requestId,reason,details}],nextCursor}`; details allow only version/base/previous-version identifiers, version/draft revision, effectiveAt and changedFields; unavailable fields may be omitted |
| GET session-types | `{items:[{id,code,name,mode}],nextCursor}`; active types only |
| Create package/version/session type | Respectively `{packageId}`, `{versionId}`, `{sessionTypeId}` with 201; other catalog mutations return 204 empty |
| GET me / user | Respectively `{id,email,role}` / `{id,email,role,accountState}`; no password/grants/tokens/profiles are serialized |
| GET studio-settings | `{activePolicy:null}` initially, or `{activePolicy:{id,version,effectiveAt,timezone,defaultCurrency}}` |
| PUT studio-settings | `{id,version,effectiveAt,timezone,defaultCurrency}` for the published immutable revision |
| POST socket-ticket | `{ticket,expiresAt}`; ticket is a single-use secret intended for the immediate socket handshake, not a log/debug field |

The global error filter supplies 503 DATABASE_UNAVAILABLE for failed readiness despite its early Swagger success-only annotation. Catalog/identity rows similarly omit some global errors from metadata; that omission does not exempt them from authentication, validation or dependency failures.
