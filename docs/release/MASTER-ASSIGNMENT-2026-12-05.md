# STRENGTH STUDIO — MASTER INTEGRATION, iOS COMPLETION & KVM1 READINESS ASSIGNMENT

## 1. Mission

You are taking responsibility for the next major engineering phase of Strength Studio.

This is not an isolated feature-development task. Your responsibility is to consolidate the existing development history into one coherent application, complete iOS release readiness, reconcile all approved business requirements with the implementation, and prepare the complete system for its next stage: connection to the studio's Hostinger KVM1 VPS.

The final objective is:

**One integrated, tested, documented, secure and release-ready Strength Studio application, with Android and iOS prepared and the backend infrastructure ready for an explicitly authorized KVM1 deployment.**

Work sequentially through the stages below. Do not skip ahead while foundational integration issues remain unresolved.

---

# 2. Mandatory authorization and safety boundaries

These restrictions override all implementation objectives.

### GitHub and PR restrictions

- Inspect all currently open Strength Studio PRs, including PRs #6–#20 and any additional PRs discovered.
- Do not assume that their current status, base branches, head commits or review states remain unchanged.
- Preserve existing PRs, review history, comments, CI evidence and commit history.
- Do not merge, close, convert, delete or otherwise change the state of existing PRs without explicit authorization.
- Do not force-push, rewrite published history, reset, clean, stash, discard or overwrite user work.
- Never silently remove functionality to resolve a conflict.
- Never commit credentials, private keys, certificates, tokens or production configuration.

You may create dedicated integration branches and isolated worktrees. Make all changes traceable and reversible.

### Production and infrastructure restrictions

The studio has purchased a Hostinger KVM1 VPS. This is the intended deployment infrastructure.

However:

- Do not access or modify the live VPS.
- Do not modify DNS, domains, firewall rules, TLS configuration or production services.
- Do not connect to production databases.
- Do not use production credentials or customer data.
- Do not perform production migrations.
- Do not deploy containers or application binaries to the VPS.
- Do not perform a live cutover or claim deployment success.
- Do not create production resources or incur paid external-provider costs.

Prepare documentation, scripts, configurations, deployment artifacts and isolated validation procedures only.

### Apple and Google restrictions

- Do not submit applications to Google Play or App Store.
- Do not publish TestFlight builds.
- Do not register owner devices.
- Do not use another person's Apple or Google credentials.
- Do not create signing identities or commit signing secrets.
- Do not claim physical-device testing without actual evidence.

You may prepare signing instructions, build configurations, unsigned artifacts, release archives where possible, and store-submission documentation.

### Evidence integrity

- Distinguish local tests, hosted CI, simulator builds, real-device tests, provider delivery and production acceptance.
- A passing CI pipeline is not deployment approval.
- A successful iOS compile is not proof of App Store readiness.
- A successful SMTP test is not proof of external inbox delivery.
- A successful backup test against a disposable database is not proof of a production restore.
- Never fabricate test results, provider acceptance, physical-device testing or infrastructure verification.

---

# 3. Establish the authoritative project baseline

Before changing code:

1. Inspect all relevant repositories and branches.
2. Inspect the current GitHub PR inventory.
3. Inspect the latest commits and exact head/base SHAs.
4. Read the existing handover documentation, milestone reports, architectural documentation, policies and qualification records.
5. Identify the actual state of:
   - Backend
   - Admin Dashboard
   - Client mobile application
   - Coach mobile application
   - Database and migrations
   - Authentication and authorization
   - Notifications
   - Payments and memberships
   - Attendance and booking
   - Backup and restore
   - Docker and deployment configuration
6. Identify all existing automated tests and their ownership.
7. Record the actual current state of PRs #6–#20 and any newer PRs.
8. Identify the latest qualified baseline and distinguish it from unqualified local or branch changes.

Previously recorded reference points:

- E3 qualified baseline: `072e9a6475ddc5502d6095d71c2cb42441875e45`
- S18 PR #20: `https://github.com/Strength-studio/strength-studio-backend/pull/20`
- S18 branch previously used: `codex/s18-launch-candidate-readiness`
- Previously reported PR #20 head: `afd825f1ffc2282b934e93d3c41c5e07b3971c5c`

These are historical references, not permission to assume they remain the latest state.

The latest December 5 local continuation reported changes after the earlier hosted CI attestation. Those changes included:

- Admin configuration for explicit charging and cancellation choices.
- All session-type pages being loaded.
- A Chrome regression using 102 synthetic session types.
- Backend enforcement for unconfigured no-show/cancellation treatment.
- Preservation of historical policy snapshots.
- Dispute-list pagination and cursor validation improvements.
- Backend tests: 326/326.
- Dashboard tests: 101/101.
- Backend TypeScript compilation and production Dashboard build passed.

These local changes were not included in the earlier hosted CI attestation.

Locate and verify their actual current status before deciding what to integrate.

Produce an initial baseline report containing:

- Repository and branch inventory.
- PR inventory and status.
- Qualified and unqualified commits.
- Existing implementation by application component.
- Outstanding defects and conflicts.
- Missing requirements.
- Recommended integration order.

Do not begin large-scale integration until the baseline is understood.

---

# 4. Stage One — Consolidate all pending PRs

## Objective

Bring all valid milestone work together into one coherent, maintainable project without losing approved functionality, security protections, migrations, historical evidence or reviewability.

### 4.1 Inspect every pending PR

For every PR, record:

- Number and title.
- Source and target branch.
- Exact head and base SHA.
- Open/closed/merged state.
- Draft or ready-for-review state.
- Review status and unresolved comments.
- CI status and exact tested commit.
- Changed applications and components.
- Database migrations.
- Dependencies on other PRs.
- Conflicts and duplicated implementations.
- Whether it is superseded by a later implementation.

Include PRs #6–#20 where present and all additional outstanding PRs.

Do not blindly merge every PR.

### 4.2 Build a dependency and integration matrix

Determine:

- Which PRs must precede others.
- Which PRs contain shared schema or API changes.
- Which PRs contain overlapping mobile/dashboard/backend implementations.
- Which changes have already been incorporated into newer branches.
- Which PRs require revision before integration.
- Which PRs should remain preserved but be identified as superseded.

Explain every proposed disposition.

### 4.3 Integration strategy

Create a dedicated integration branch from the most appropriate verified baseline.

Use a controlled integration order based on dependencies, not PR numbering alone.

Preserve:

- All valid functionality.
- Security controls.
- API compatibility.
- Database migration ordering.
- Historical data compatibility.
- Entitlement and financial ledger invariants.
- Authentication and authorization boundaries.
- Audit records.
- Backup and restore compatibility.

Resolve conflicts deliberately.

If two implementations conflict, identify the intended business behavior and use the latest approved requirement. Never choose a destructive shortcut merely to obtain a clean merge.

### 4.4 Cross-application integration

Validate that the following components work as one system:

1. ASP.NET backend.
2. PostgreSQL database and migrations.
3. Admin Dashboard.
4. Flutter Client application.
5. Flutter Coach application.
6. Authentication, roles and permissions.
7. Notification infrastructure.
8. Payment and membership workflows.
9. Booking and attendance.
10. Coach financial and commission records.
11. Reporting and administrative operations.
12. Backup and restore.

Check that mobile API contracts, dashboard BFF contracts and backend authorization rules agree.

### 4.5 Consolidated qualification

After integration:

- Run every applicable backend test.
- Run Dashboard tests and production build.
- Run all Flutter tests.
- Run Flutter static analysis.
- Run Android and iOS build checks.
- Run database migration tests from the qualified baseline.
- Test populated database upgrades.
- Test security and authorization boundaries.
- Test backup and restore.
- Test API contract compatibility.
- Test the complete integrated application.

Use disposable databases and synthetic data.

Record the exact integrated commit SHA and every qualification result.

### 4.6 Stage One deliverables

Produce:

- `docs/release/INTEGRATION-STRATEGY.md`
- `docs/release/PR-INTEGRATION-REGISTER.md`
- `docs/release/INTEGRATION-RESULTS.md`
- `docs/release/CONSOLIDATED-BASELINE.md`

The final report must identify:

- What was integrated.
- What was revised.
- What was already included elsewhere.
- What remains unmerged.
- What remains blocked.
- Which tests passed or failed.
- The exact consolidated commit.

Existing PR states remain unchanged until explicit authorization.

---

# 5. Stage Two — Complete iOS readiness

## Objective

Determine the real iOS readiness of the Flutter application and complete every repository-side requirement needed to produce a signed, testable and distributable iOS application.

Do not assume that successful simulator compilation means the iOS release is complete.

## 5.1 iOS project audit

Inspect:

- Flutter version and dependencies.
- Xcode project and workspace.
- CocoaPods configuration.
- Deployment target.
- Swift and native plugin compatibility.
- Build settings.
- App icon and launch screen.
- Bundle identifier.
- Display name.
- URL schemes and deep links.
- Background capabilities.
- Entitlements.
- Privacy permission descriptions.
- Network security configuration.
- File-provider and sharing integration.
- Secure storage.
- Push notification configuration.

Identify obsolete or incompatible plugins and resolve actual problems without unnecessary dependency upgrades.

Preserve reproducible builds.

## 5.2 Signing and Apple account readiness

Prepare the project for studio-owned Apple publishing.

Required external inputs must be documented:

- Apple Developer Program membership.
- App Store Connect access.
- Final Bundle ID.
- Distribution certificate.
- Provisioning profiles.
- APNs configuration.
- Signing permissions and ownership.

Do not fabricate certificates or attempt to bypass signing.

Prepare a secure signing guide explaining how the studio owner supplies the required assets and how the authorized developer configures them.

Signing secrets must remain outside Git.

## 5.3 Production API configuration

Ensure the iOS application supports a clear separation between development, testing, staging and production.

Requirements:

- No hardcoded localhost API URLs in release configuration.
- No development-only endpoints in production builds.
- Configurable production API base URL.
- HTTPS enforced for production.
- No insecure certificate bypass.
- Correct handling of authentication tokens.
- Secure session persistence.
- Correct logout and credential cleanup.
- Network failure and retry behavior.
- Background/foreground recovery.

The production URL must remain an explicit deployment configuration input until the studio authorizes the KVM1 domain.

## 5.4 iOS functionality

Validate the actual application workflows:

### Client

- Registration.
- Email verification.
- Login and recovery.
- Profile management.
- Membership and package information.
- Booking and cancellation.
- Attendance history.
- Attendance disputes.
- Private evidence attachment.
- Notification preferences.
- In-app notifications.
- Push notifications.

### Coach

- Login and profile.
- Assigned Clients.
- Session schedules.
- Attendance submission.
- Attendance correction and withdrawal.
- Client/package information within authorized boundaries.
- Financial profile.
- Assigned commission distributions.
- Commission payment history.
- Admin-provided commission notes.

Coach financial information must be read-only and restricted to the authenticated Coach's own records.

### Arabic and English

Test:

- English layout.
- Arabic layout.
- RTL alignment.
- Date and number formatting.
- Validation messages.
- Notification content.
- Navigation and dialogs.
- Long text and smaller screens.

### Files and evidence

Test native:

- Image selection.
- PDF selection.
- Upload validation.
- Authenticated download.
- PDF opening.
- Sharing.
- File size/type restrictions.
- Error recovery.

Preserve private evidence access rules.

## 5.5 Push notifications on iOS

Push is required for the first public release.

Inspect and complete:

- APNs integration.
- Provider selection and adapter integration.
- Device token registration.
- Token refresh and invalidation.
- Permission requests.
- Notification categories.
- Deep-link handling.
- Foreground/background behavior.
- Logout and account switching.
- Multi-device handling.
- Retry and failure evidence.
- User preference enforcement.
- Mandatory transactional notification behavior.

Never report a push notification as delivered unless provider evidence supports it.

The studio must own the Apple and push-provider accounts.

## 5.6 iOS automated and manual qualification

Run:

- Flutter analysis.
- Flutter tests.
- iOS simulator builds.
- Device-target compilation.
- Archive validation where available.
- Native dependency checks.
- Privacy and entitlement checks.
- Release configuration checks.

Clearly identify which checks require:

- macOS.
- Xcode.
- Apple Developer account.
- Signing certificates.
- A physical iPhone.
- Authorized owner-device testing.

Do not claim physical-device acceptance from simulator evidence.

## 5.7 iOS deliverables

Produce:

- `docs/release/IOS-READINESS-AUDIT.md`
- `docs/release/IOS-SIGNING-GUIDE.md`
- `docs/release/IOS-DEVICE-ACCEPTANCE.md`
- `docs/release/IOS-APP-STORE-CHECKLIST.md`

Report the exact status of signed archive/IPA generation and what external input remains.

---

# 6. Stage Three — Reconcile all approved business requirements

This section is authoritative for product behavior.

If older documents, PR descriptions or previous requirements contradict these latest decisions, identify the contradiction and apply the latest explicit business approval.

## 6.1 Session types and session configuration

Admin creates and manages session types.

The system must not depend on hardcoded session types.

Admin must be able to:

- Create session types.
- Set name and description.
- Define scheduled duration.
- Define minimum session duration.
- Configure other relevant attributes.
- Edit session types.
- Deactivate session types without destroying historical records.

Each session type has its own minimum duration.

Rules:

- Missing minimum duration requires Admin review before normal completed-session verification.
- Sessions below the configured minimum are flagged.
- No fractional entitlement deduction by default.
- Changes are not retroactive.
- Historical policy snapshots remain preserved.

## 6.2 Attendance policy

Preserve the approved Attendance & Booking Policy v1.

Supported outcomes:

- `COMPLETED`
- `NO_SHOW`
- `CANCELLED`
- `COACH_ABSENT`

Rules include:

- Coach submission deadline: 48 hours after scheduled start.
- Admin/authorized Staff verification SLA: 48 hours after submission.
- Late submission requires explanation and explicit Admin approval.
- Overdue attendance remains unresolved; no automatic NO_SHOW.
- Actual start and end are recorded for completed sessions.
- Late starts beyond the configured threshold require explanation.
- Early completion requires explanation.
- No entitlement deduction before verification.
- Session eligibility is evaluated against the session date.
- Default post-expiry verification grace: 14 days.
- Beyond-grace processing requires explicit Admin exception.
- Negative entitlement balances are not created by default.
- Corrections are Admin-controlled and audited.
- Corrections recalculate entitlement through immutable ledger operations.
- Coach cannot verify their own submission.
- Staff cannot verify their own submission.
- Admin self-verification requires mandatory reason and explicit audit flag.
- Staff verification requires `ATTENDANCE_VERIFY`.
- Bulk verification must preserve eligibility restrictions and per-record results.

Preserve all other approved dispute, correction, withdrawal, evidence and notification rules from the current policy source.

## 6.3 No-show charging

Admin configures whether a verified NO_SHOW:

- Consumes one session.
- Does not consume a session.

No deduction before verification.

Admin can override an individual case with mandatory reason, explicit entitlement treatment and audit evidence.

## 6.4 Cancellation charging

Admin configures:

- No cancellation charge.
- Always charge.
- Charge only within a configurable short-notice period.

Admin can override an individual case with mandatory reason and audit evidence.

No deduction merely because cancellation was requested, approved or processed.

## 6.5 Client cancellation mode

Admin selects:

1. Direct cancellation.
2. Cancellation request requiring Admin or authorized Staff approval.

Rules:

- Pending request leaves booking `CONFIRMED`.
- Approval cancels the booking and applies the captured policy.
- Rejection leaves booking `CONFIRMED`.
- A NO_SHOW while cancellation is pending follows the configured no-show policy.
- All decisions are audited.
- Captured cancellation policy snapshots remain stable.

## 6.6 Staff permissions

Admin controls granular Staff permissions.

Requirements:

- Explicit permission grants and revocations.
- API-side authorization.
- No reliance on frontend hiding.
- Audit sensitive actions.
- Enforce permissions on every relevant endpoint and operation.

Preserve approved permissions for:

- Client records.
- Payments and installments.
- Booking management.
- Attendance verification.
- Disputes.
- Membership operations.
- Payment verification and refunds.
- Other explicitly authorized actions.

Admin retains full control.

## 6.7 Evidence and dispute management

Evidence access is limited to:

- The Client who submitted it.
- Admin.
- Staff explicitly authorized to review attendance/disputes.

Preserve:

- Private storage.
- Server-side type and size validation.
- Authenticated downloads.
- Access auditing.
- Encrypted backup inclusion.
- Existing evidence integrity checks.
- Dispute workflow and immutable history.

Retention must be configurable or governed by an explicit owner-approved policy.

Do not invent a retention duration.
Do not introduce automatic deletion without an approved policy.

## 6.8 Support ownership

Studio Admin is the first point of contact for Client and Coach support.

Technical issues are escalated to the technical team.

Prepare support contact, escalation and operational documentation.

Do not invent response-time commitments.

## 6.9 Coach commissions — IMPORTANT UPDATED BUSINESS DECISION

Commission management IS INCLUDED in the first release.

Older documents may state that commissions are excluded or that Coach visibility is prohibited. Those statements are superseded by the latest explicit business decision.

### Admin workflow

Admin exclusively controls:

- Commission assignment.
- Commission amounts.
- Distribution periods.
- Distribution notes.
- Payment records.
- Partial payments.
- Final paid status.

Admin may review:

- Verified sessions held by each Coach.
- Relevant collection summaries.

Commission amounts are manually determined by Admin.

No automatic percentage or formula-based commission engine is required for the first release.

Admin can add explanatory notes, including distribution points and calculation details.

### Coach financial profile

Each Coach can view only their own:

- Commission distributions.
- Assigned amounts.
- Relevant periods.
- Distribution dates.
- Payment status.
- Payment history.
- Admin-provided notes.

Statuses:

- `PENDING`
- `PARTIALLY_PAID`
- `PAID`

Coaches cannot create, edit, approve or distribute commissions.

Staff cannot access commission management unless a future explicit permission decision authorizes it.

Commission data must never leak through other Coach endpoints, reports, exports or shared dashboard responses.

Implement authorization server-side.

Add tests for cross-Coach data isolation and financial-data confidentiality.

## 6.10 Notifications

First-release policy:

| Channel | Requirement |
|---|---|
| In-app | Mandatory |
| Email | Mandatory |
| Push | Mandatory |
| SMS | Optional; not a launch blocker |

Email and push must be operationally commissioned before claiming production readiness.

Preserve:

- Arabic and English.
- Role-specific notification behavior.
- Client preferences where applicable.
- Mandatory transactional notifications.
- Retry and failure evidence.
- Idempotency.
- Separation between notification failure and business-state mutation.

The system must not falsely report paused or suppressed push jobs as delivered.

## 6.11 Studio ownership

The studio owns:

- Email sending domain.
- SMTP provider account.
- Google Play Console account.
- Apple Developer account.
- App identities.
- Store listings.
- Signing assets and credentials.
- Push-provider account and credentials.

The technical team integrates and configures these services through delegated access.

---

# 7. Stage Four — Prepare backend and application for Hostinger KVM1

## Objective

Prepare a complete, reproducible deployment package and configuration model for the studio's existing Hostinger KVM1 VPS.

Do not access the live server.

## 7.1 Architecture audit

Inspect the actual current architecture and determine the correct production deployment model for:

- ASP.NET backend.
- PostgreSQL.
- Dashboard.
- Mobile API.
- Background workers.
- Email and push integrations.
- File/evidence storage.
- Backup and restore.
- Reverse proxy.
- TLS.
- Logging and monitoring.

Use the actual repository implementation rather than inventing a new architecture.

Document all required services and dependencies.

## 7.2 Docker and deployment readiness

Prepare or revise:

- Production Dockerfiles.
- Docker Compose production configuration.
- Health checks.
- Restart policies.
- Persistent storage.
- Network isolation.
- Service dependencies.
- Database readiness.
- Migration execution strategy.
- Background worker lifecycle.
- Resource limits appropriate to KVM1.
- Log handling and rotation.
- Backup integration.

Ensure the production configuration is secure by default.

No development credentials or sample passwords may be used as production defaults.

## 7.3 KVM1 resource awareness

The KVM1 VPS is a constrained environment.

Assess:

- RAM consumption.
- CPU usage.
- Disk consumption.
- PostgreSQL memory settings.
- Container resource usage.
- Dashboard hosting strategy.
- Worker concurrency.
- Backup resource requirements.
- Log growth.

Do not assume a larger VPS.

Provide an evidence-based resource estimate and explain which workloads may require adjustment.

Do not introduce unnecessary services that consume resources without a clear benefit.

## 7.4 Environment configuration

Create a complete production environment variable reference.

For every setting document:

- Name.
- Purpose.
- Required/optional status.
- Example format using non-secret placeholders.
- Service using it.
- Whether it is safe to expose publicly.

Cover:

- Database.
- Authentication and signing keys.
- Application environment.
- API origins.
- Dashboard origin.
- SMTP.
- Push provider.
- File/evidence storage.
- Backup encryption.
- Logging.
- CORS.
- Rate limiting.
- Health endpoints.

Never put real secrets in example files.

## 7.5 Domain and HTTPS readiness

Prepare documentation for:

- Domain/subdomain mapping.
- Reverse proxy.
- HTTPS.
- Certificate provisioning and renewal.
- Secure headers.
- CORS.
- Mobile API connectivity.
- Redirects.
- Health endpoints.

The actual domain remains an explicit owner input.

Do not alter DNS or live certificates.

## 7.6 Database and migrations

Prepare a safe first-deployment migration procedure.

Requirements:

- Verify migration ordering.
- Verify clean installation.
- Verify populated database upgrade.
- Verify schema compatibility.
- Ensure migration failure is detectable.
- Avoid silent data loss.
- Document backup-before-migration.
- Document recovery and rollback.
- Document release/schema compatibility.

Use isolated PostgreSQL instances and synthetic data for qualification.

Never execute migrations against production.

## 7.7 Backup and restore

Preserve and verify the existing encrypted backup/restore implementation.

Prepare:

- Encrypted backups.
- Off-host backup destination configuration.
- Independent encryption key custody.
- Retention configuration.
- Backup verification.
- Restore procedure.
- Sanitized restore procedure.
- Evidence integrity verification.
- Recovery runbook.

Document how the studio will establish RPO and RTO through an actual authorized restore rehearsal.

Do not invent achieved RPO/RTO measurements.

## 7.8 Security and operations

Review:

- Authentication.
- Authorization.
- Rate limiting.
- Secrets management.
- TLS.
- Database access.
- Container isolation.
- File uploads.
- Evidence access.
- Audit logging.
- Error handling.
- Health endpoints.
- Dependency vulnerabilities.
- Logging of sensitive information.
- Backup key security.

Prepare operational procedures for:

- Startup.
- Shutdown.
- Restart.
- Health verification.
- Log inspection.
- Database migration.
- Backup.
- Restore.
- Rollback.
- Incident response.

Do not expose sensitive diagnostic details to public endpoints.

## 7.9 KVM1 deliverables

Produce:

- `docs/deployment/KVM1-ARCHITECTURE.md`
- `docs/deployment/KVM1-DEPLOYMENT-RUNBOOK.md`
- `docs/deployment/KVM1-ENVIRONMENT-REFERENCE.md`
- `docs/deployment/KVM1-RESOURCE-ASSESSMENT.md`
- `docs/deployment/KVM1-DATABASE-MIGRATION.md`
- `docs/deployment/KVM1-BACKUP-RESTORE.md`
- `docs/deployment/KVM1-ROLLBACK.md`
- `docs/deployment/KVM1-SECURITY-CHECKLIST.md`
- `docs/deployment/KVM1-OWNER-INPUTS.md`

Prepare scripts and configuration for an authorized deployment, but do not perform it.

---

# 8. Stage Five — Android release readiness

Although Android already has CI build coverage, inspect the complete release pipeline after integration.

Validate:

- Package/application ID.
- App name.
- App icon and launch screen.
- Production API configuration.
- Signing configuration.
- Keystore ownership and secure handling.
- Android permissions.
- Notification permissions.
- FCM integration.
- Deep links.
- File selection and PDF sharing.
- Secure token storage.
- Arabic and RTL.
- Network/background recovery.
- Release shrinking and optimization.
- App upgrade compatibility.

Generate a signed Android App Bundle only if the required authorized signing assets are provided.

Otherwise generate the appropriate unsigned/debug validation artifacts and document the remaining owner action.

Prepare:

- Android signing guide.
- Play Console setup checklist.
- Store listing checklist.
- Data Safety declaration inputs.
- Release testing checklist.

Do not upload or publish.

---

# 9. Stage Six — Complete cross-platform release readiness

After integration, business reconciliation, iOS readiness and Android readiness, validate the complete application.

## 9.1 End-to-end user journeys

Validate the complete approved user journeys across backend, Dashboard and mobile.

Include:

- Client self-registration.
- Admin-created Client.
- Email verification.
- Authentication and recovery.
- Membership purchase and activation.
- Installments and payment records.
- Manual Coach assignment.
- Booking and cancellation.
- Coach attendance submission.
- Admin/Staff attendance verification.
- No-show and cancellation charging.
- Dispute submission and resolution.
- Evidence upload and access.
- Coach financial profile.
- Admin commission distribution.
- Commission partial and full payment.
- In-app, email and push notification journeys.

Use synthetic users and test data.

## 9.2 Security and isolation

Test:

- Role boundaries.
- Client isolation.
- Coach isolation.
- Staff permissions.
- Admin-only operations.
- Commission confidentiality.
- Evidence access.
- Session handling.
- Token persistence.
- Unauthorized requests.
- Cross-account object access.
- Sensitive endpoint behavior.

## 9.3 Regression and reliability

Run complete suites for:

- Backend.
- PostgreSQL integration.
- Dashboard.
- Flutter.
- Android.
- iOS.
- Backup/restore.
- Migration compatibility.
- Security and authorization.

Run clean production builds.

Record exact test totals and commit SHAs.

Do not combine focused reruns into inflated full-suite totals.

---

# 10. External dependencies and owner-input register

Create a clear list separating engineering work from studio-owner and external-provider actions.

At minimum, identify:

### Business-owner inputs

- Initial session type configuration.
- Minimum duration for each active session type.
- No-show charging selection.
- Cancellation charging selection.
- Cancellation notice period.
- Direct cancellation versus approval mode.
- Staff permission assignments.
- Evidence retention policy approval.
- Support contact and response targets.
- Studio ownership and access delegation.

### Commission requirements

- Confirm Admin users who manage commission distributions.
- Confirm that Coaches receive read-only access to their own financial information.
- No automated calculation rates required.

### External-provider inputs

- SMTP provider and sending domain.
- SPF, DKIM and DMARC configuration.
- Push provider selection.
- Android Firebase/FCM configuration.
- Apple APNs configuration.
- Provider credentials and billing ownership.
- Delivery and bounce/retry acceptance tests.

### Apple and Google inputs

- Apple Developer Program account.
- App Store Connect access.
- Google Play Console account.
- Final Bundle ID.
- Final Android application ID.
- Signing assets.
- Store descriptions and images.
- Privacy policy.
- Support URL/contact.
- Reviewer accounts and instructions.
- Store privacy/data declarations.

### Infrastructure inputs

- KVM1 access supplied through an authorized secure process.
- Domain and DNS ownership.
- TLS/domain configuration.
- Off-host backup destination.
- Backup encryption key custody.
- Approved maintenance window.
- Authorized physical Android and iOS test devices.

Do not ask for secrets in GitHub comments, documentation or chat logs. Use an approved secret-delivery mechanism.

---

# 11. Final acceptance criteria

The assignment is complete only when the following evidence exists.

## A. Integrated project

- All PRs inspected.
- Integration strategy documented.
- Valid changes consolidated on a dedicated integration branch.
- Conflicts resolved and documented.
- Existing PR states preserved.
- One exact integrated baseline identified.
- Backend, Dashboard and mobile contracts validated.

## B. iOS

- iOS configuration audit completed.
- Native dependencies validated.
- Production configuration prepared.
- Push integration prepared and tested to the level supported by available credentials.
- Signing requirements documented.
- iOS simulator/device-target builds qualified.
- Physical-device limitations explicitly documented.
- App Store checklist complete.

## C. Android

- Release configuration validated.
- Signing requirements documented.
- FCM configuration prepared.
- Android release build qualified.
- Play Store checklist complete.

## D. Business functionality

- Approved attendance and booking rules implemented.
- Admin-configurable session types and attributes implemented.
- Configurable no-show/cancellation policies enforced.
- Staff permission enforcement verified.
- Dispute/evidence access controls verified.
- Coach commission distribution included.
- Coach financial profile implemented with read-only personal access.
- Notification channel behavior accurately represented.

## E. KVM1 readiness

- Production architecture documented.
- Docker/Compose configuration validated.
- Environment reference complete.
- Resource assessment complete.
- Migration procedure validated on disposable databases.
- Backup and restore procedure validated in isolation.
- Security and rollback procedures documented.
- No live infrastructure touched.

## F. Final release evidence

Produce a final report containing:

- Integrated commit SHA.
- PR integration register.
- Full CI links and tested SHAs.
- Test results by application.
- Android readiness.
- iOS readiness.
- Backend readiness.
- Dashboard readiness.
- Notification readiness.
- KVM1 readiness.
- Outstanding owner actions.
- Outstanding provider actions.
- Outstanding physical-device tests.
- Known defects and accepted limitations.
- Explicit go/no-go recommendation.

Use the statuses:

- `PASS`
- `PASS_WITH_EXTERNAL_DEPENDENCIES`
- `BLOCKED`
- `FAIL`
- `NOT_TESTED`

Never label a blocked item as passed.

---

# 12. Execution and reporting discipline

Work in ordered, independently reviewable sub-stages.

After each stage:

1. Summarize what was inspected.
2. Report changes made.
3. List tests executed and exact results.
4. Identify unresolved issues.
5. Identify external inputs required.
6. State the next safe step.

Do not stop merely because an external provider credential is unavailable. Complete all repository-side work possible, document the dependency, and continue with independent tasks.

Do not create unnecessary PRs or duplicate branches. Keep changes focused and traceable.

If an integration conflict requires a business decision not covered by the approved requirements, stop that specific decision-dependent change and document the exact question. Continue unrelated safe work.

Do not treat successful integration or qualification as permission to merge or deploy.

---

# 13. Definition of success

At the end of this assignment, Strength Studio should exist as one coherent project with:

1. A consolidated and traceable codebase.
2. A qualified backend and database.
3. A qualified Admin Dashboard.
4. A complete Client application.
5. A complete Coach application.
6. Coach financial profiles and Admin-controlled commissions.
7. Android release readiness.
8. iOS release readiness.
9. In-app, email and push notification readiness.
10. Documented external-provider and studio-owner dependencies.
11. Reproducible production deployment configuration.
12. A validated KVM1 deployment and operational runbook.
13. Tested migration, backup, restore and rollback procedures.
14. A final evidence-based release-readiness report.

**The final deliverable is a project ready for the next authorized step: connecting the consolidated application to the Hostinger KVM1 server.**

Do not deploy, publish, merge protected PRs or perform any production operation without separate explicit authorization.

Begin with the repository and PR inventory. Establish the actual current state before changing anything.