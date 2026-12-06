# Studio configuration and external acceptance register

Date: 2026-12-06 (Africa/Cairo). Values below are intentionally pending. No production duration, charge, notice window, cancellation permission, commission rate, retention period, response target or provider is silently selected. Admin configuration capabilities are implemented. `BLOCKED` here names an unfulfilled live/store gate; it does not mean architecture implementation is waiting for business numbers.

| ID | Required input or acceptance | Responsible party | Current status / evidence needed |
|---|---|---|---|
| ABP-01 | Initial active session types, names/descriptions/modes and scheduled durations | Studio Admin | BLOCKED for live use;configure through Catalog/Scheduling;no seeded business durations |
| ABP-02 | Minimum attendance duration separately for each active type | Studio Admin | BLOCKED for normal eligible verification;unconfigured values remain null/review-required;no universal fallback |
| ABP-03 | Whether verified no-show consumes one whole session | Studio Admin | BLOCKED for automatic normal charging;choose explicit policy;reasoned case override supported |
| ABP-04 | Cancellation charging: no charge/always/short notice | Studio Admin | BLOCKED for normal cancellation charging;choose explicitly |
| ABP-05 | Notice period when short-notice charging is chosen | Studio Admin | BLOCKED if applicable;no invented notice duration |
| ABP-06 | Direct Client cancellation or approval-required requests | Studio Admin | BLOCKED until configured;pending request remains CONFIRMED |
| STAFF-01 | Initial Staff grants per person and Admins authorized to manage them | Studio Admin | BLOCKED for delegated live operations;no automatic new grants;dormant historical rows need explicit reapproval |
| COMM-01 | Admin identities who manage manual distributions and actual amounts/periods/notes | Studio Admin | BLOCKED for production entry only;Admin-only product capability implemented;no rate/formula input required |
| COMM-02 | Coach own read-only access | Approved business decision | PASS implementation;not an unresolved permission decision;Staff remains denied |
| RET-01 | Evidence retention and lawful operational handling policy | Studio Owner or explicitly designated privacy authority | **BLOCKED — OWNER POLICY REQUIRED**; proposed inventory/classifications prepared on 2026-12-06; evidence stays private, duration/holds/copy handling unapproved; no automatic expiry |
| RET-02 | Complete account retention matrix, durations, exceptions, authorization and actual erasure | Studio Owner/designated privacy authority approves; Admin processes only within approved policy | **BLOCKED — OWNER POLICY REQUIRED**; request/acknowledgement preserved; [71-table inventory and disabled retention design](../privacy/RETENTION-DESIGN.md) prepared. All classifications PENDING OWNER APPROVAL; actual erasure and irreversible anonymization disabled; Admin cannot independently override retention; future policy-dependent processor/acceptance required |
| SUPPORT-01 | Published Studio Admin contact and support URL | Studio owner | BLOCKED;Admin is first contact;no dummy public contact published |
| SUPPORT-02 | Technical escalation contact, coverage and response targets | Studio owner + technical team | BLOCKED for operations acceptance;no SLA promised |
| MAIL-01 | Studio-owned sending domain, SMTP provider/account and delegated access | Studio owner | BLOCKED;secrets through approved secure process only |
| MAIL-02 | SPF/DKIM/DMARC, verified sender, TLS/authentication and external inbox/bounce/retry acceptance | Owner + technical team/provider | BLOCKED;synthetic SMTP fixtures prove protocol/application handling only, not real inbox delivery |
| PUSH-01 | Provider selection | Studio owner | BLOCKED;explicit user instruction: keep open, prepare disabled boundary. No Firebase/APNs service or SDK selected |
| PUSH-02 | Selected-provider server/native adapter, token lifecycle, platform configuration and secure credentials | Technical team + owner/provider | BLOCKED pending PUSH-01;disabled boundary and follow-up contract prepared;not falsely represented as completed delivery |
| PUSH-03 | APNs/Android native delivery, permission/rotation/logout/account-switch/background acceptance | Authorized devices + provider | NOT_TESTED;must prove real delivery/failure evidence for mandatory push |
| SMS-01 | Optional future SMS provider | Optional owner decision | NOT_TESTED;not a first-release blocker |
| APPLE-01 | Studio Apple Developer/Connect ownership and delegated access | Studio owner | BLOCKED;no credentials requested in chat, no identity/device registration performed |
| APPLE-02 | Final Bundle ID/team/capabilities/profiles/signing assets | Studio owner + authorized release operator | BLOCKED;current ID provisional;unsigned builds/archives only |
| APPLE-03 | Physical iPhone/iPad acceptance | Authorized devices/operator | NOT_TESTED;see IOS-DEVICE-ACCEPTANCE.md;device-target compile is not a device test |
| APPLE-04 | Privacy policy/support URL, privacy declarations, screenshots/listing, review account/instructions and deletion flow | Studio owner + release operator | BLOCKED;no submission/TestFlight/publication authorized |
| PLAY-01 | Studio Play Console ownership and delegated access/account verification | Studio owner | BLOCKED;no Play upload/publication performed |
| PLAY-02 | Final application ID, upload key custody and signing arrangement | Studio owner + authorized release operator | BLOCKED;current ID provisional;no owner release signing assets supplied |
| PLAY-03 | Account-specific testing requirements, physical Android acceptance, release/shrink/install/upgrade evidence | Owner + authorized devices/operator | NOT_TESTED;CI/debug/unsigned builds do not satisfy physical/store testing |
| PLAY-04 | Privacy policy, Data Safety, listing/screenshots/content declarations/reviewer access | Studio owner + release operator | BLOCKED;actual declarations must match final selected-provider/native data behavior |
| HOST-01 | Confirm purchased KVM1 resources/OS, secure access and explicit deployment authorization | Studio owner | BLOCKED;live VPS never accessed;resource figures are planning ceilings/assumptions, not measurements |
| HOST-02 | Owner domain/DNS mapping, API/Dashboard HTTPS origins and certificate/renewal ownership | Studio owner + authorized operator | BLOCKED;no DNS/TLS changes performed;mobile distribution must use the final public HTTPS API |
| HOST-03 | Protected production environment/secrets, SMTP, worker enablement and CORS/proxy configuration | Authorized operator | BLOCKED;repository examples contain placeholders only |
| HOST-04 | Off-host encrypted backup destination/quota/access and independent encryption-key custody | Studio owner + authorized operator | BLOCKED;no off-host production acceptance claimed |
| HOST-05 | Backup/evidence/log retention, monitoring/alert ownership and capacity thresholds | Studio owner + authorized operator | BLOCKED;choose explicit values;no achieved retention/RPO/RTO invented |
| HOST-06 | Approved maintenance/rollback window, recovery targets and authorized real restore rehearsal | Studio owner + authorized operator | BLOCKED;isolated synthetic restore is qualified separately |
| RELEASE-01 | Final exact-source complete CI/migration/backup/native qualification | Technical team | PASS for preparation source `361bd96c8ff916113e23df47015cb417fcbf3c21`;593 unique tests and all five jobs passed in [run47659496422](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47659496422). Runtime/schema/native/infrastructure remain identical to prior `43a3f15`; see [preparation results](RETENTION-PREPARATION-RESULTS.md); actual erasure remains blocked |
| SECURITY-01 | Review/remediate/explicitly accept remaining built-image OS vulnerabilities | Technical security reviewer + studio owner | BLOCKED;fixed HIGH/CRITICAL gate passed, but unfixed scanner findings remain unaccepted;see IMAGE-SECURITY-FINDINGS.md |
| RELEASE-02 | Explicit merge/deploy/store authorization after reviewing final package | Studio owner | BLOCKED;engineering qualification never supplies this authorization |

Already-approved cancellation policy choices, manual commissions, Coach own visibility and Staff configuration are implemented capabilities. Owner initial values belong here. Confidential credentials, keys, certificates, customer data and production configuration never belong in this register, GitHub comments or chat.
