# Final integrated release-readiness report

Date: 2026-12-05 (Africa/Cairo). **NO-GO for production/public/store launch. Repository qualification PASS; next authorized step is owner review and secure infrastructure/provider planning.** No live VPS, production DB, DNS/firewall/TLS change, PR merge/state change, signing identity, device registration, TestFlight or store publication occurred.

Continuation, 2026-12-06: owner confirms no approved erasure/retention policy. Actual erasure is **BLOCKED — OWNER POLICY REQUIRED**. [Retention preparation](../privacy/RETENTION-DESIGN.md) adds a metadata-only 71-table/545-field/184-FK inventory, seven PENDING OWNER APPROVAL classifications, an offline non-executable matrix review and populated preservation regressions. No application runtime/schema or erasure capability is changed. The exact-source 585-test qualification below remains historical evidence for `43a3f15`; new preparation checks are recorded separately in [RETENTION-PREPARATION-RESULTS.md](RETENTION-PREPARATION-RESULTS.md): **593 unique tests and all five jobs passed at `361bd96c8ff916113e23df47015cb417fcbf3c21`** in [run 47659496422](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47659496422). The following reporting commit changes documentation/evidence only.

## Exact integrated baseline and preservation

Qualified application/infrastructure source: **`43a3f15ddcf2a85363a4dcb6ae80db890c76c9cc`**, branch `codex/master-integration-release-20261205`, repository `Strength-studio/strength-studio-backend`. [Foundation run 47564744384](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47564744384) passed all five jobs on that exact commit. The reporting commit contains documentation/evidence only and has this qualified source as its direct parent; it is not presented as a separately executed application/native build. Compare it to this qualified SHA: only repository documentation/evidence changes are permitted after qualification.

The isolated worktree is `/home/kraken/Programming/Projects/Strength Studio Master Integration`. Existing user worktrees were preserved. [PR integration register](PR-INTEGRATION-REGISTER.md), [strategy](INTEGRATION-STRATEGY.md), [inventory](PR-INVENTORY-20261205.json) and [baseline](CONSOLIDATED-BASELINE.md) record provenance: PRs1–5 were historically merged; current PRs6–20 are still open drafts, their heads were already included in S18 ancestry, and no replay merge/state change was needed. No new open PR was discovered. Final read-only state/head/base/review count checks were unchanged. The original six-file S18 continuation remains byte-identical (`8ade909f30d81b0d4f9b015c74520a5ea4a684323decbacce739ac09fa9901a4`); its copied changes were committed on integration without discarding the original work. [Preservation evidence](evidence/preservation-check.json).

Architecture is NestJS 11/Prisma 6/PostgreSQL 17, Next.js 16/React 19 and Flutter 3.50.1/Dart 3.14. Historical ASP.NET/mobile-placeholder/commission-exclusion descriptions are superseded by the master assignment. Supported Node 22 is used in CI/images. Current contract has 161 paths/179 operations and 43 ordered forward migrations, ending `20261205131000_account_deletion_requests`.

## Complete regression and build results

These are unique tests in one final full run. Focused reruns and historical totals are not added.

| Suite | Passed | Failed | Result |
|---|---:|---:|---|
| Backend unit | 47 | 0 | PASS |
| Backend real PostgreSQL integration | 294 | 0 | PASS |
| Dashboard HTTP/Chrome integration | 106 | 0 | PASS |
| Flutter unit/widget/security/lifecycle | 104 | 0 | PASS |
| Encrypted backup Python | 18 | 0 | PASS |
| Build retry Python | 4 | 0 | PASS |
| Private preflight Python | 4 | 0 | PASS |
| Release origin/server/Android helpers | 8 | 0 | PASS |
| **Total unique tests** | **585** | **0** | **PASS** |

Additional gates are not counted as individual tests: frozen pnpm/Flutter installs; Prisma generation; production Backend/Dashboard builds; clean Flutter analysis; release web; exact OpenAPI snapshot; clean/populated 16→43 migration upgrade with runtime boot; encrypted empty pre-schema and populated evidence/commission/account backup restoration; synthetic production-scope sanitized restore; runtime ACLs and pre-backup proof rejection; Compose topology/Nginx syntax/fault-injection/redaction; five-image source/user/schema/package verification; built-image vulnerability scan; disposable production installation/one-time bootstrap/HTTPS BFF/restart/readiness; Android debug/release APK and unsigned AAB; iOS simulator debug/device-target release/no-codesign archive.

[Machine-readable exact-source results](evidence/qualification-evidence.json) include job IDs and timings. Android/iOS artifact manifests record source, lock hash, public CI origin and archive/binary hashes. Source filenames and job logs remain available in the linked run. Full raw image reports and native binaries are GitHub artifacts with limited retention, not permanent signing/distribution assets. The final iOS manifest additionally records selected Xcode 26.3, current SDK 26+ and the matching archive SDK; a regression gate rejects the old Xcode 16.4/SDK 18.5 runner default.

## Approved workflow reconciliation

| Journey/control | Evidence scope | Result |
|---|---|---|
| Client self-registration/Admin invitation/email verification/password setup/recovery | Backend onboarding/account tests, Dashboard browser completion, Flutter native registration/API tests | PASS repository flows; real email/browser-to-device acceptance NOT_TESTED |
| Membership purchase/installments/payments/authorization/activation | Real DB financial/entitlement and launch-journey tests, Dashboard Chrome, Flutter Client tests | PASS |
| Manual Coach assignment/scheduling/booking | Backend scope/concurrency and Dashboard/native regressions | PASS |
| Client cancellation/direct or approval mode | Versioned configurable policy; pending/rejection stays CONFIRMED, approval CANCELLED; audited snapshots; no immediate debit | PASS; initial values BLOCKED pending Admin configuration |
| Coach attendance/revision/late review/dispute | Attendance policy integration and Flutter Coach/Client tests | PASS |
| Admin/authorized Staff verification/no-show/cancellation charging | Per-type minima/review, reasoned overrides, snapshot stability, whole-unit verification-only debit, independent explicit grants | PASS; no default charge/duration selected |
| Private evidence upload/access | Content/digest/size/authorization and encrypted restore/ACL regressions | PASS mechanics; physical picker/PDF handoff NOT_TESTED |
| Admin commission distribution/partial/full payment/reversal | Manual exact-money records, immutable revision/payment/audit, current verified served-Coach reference and DB concurrency tests | PASS; no automatic formula/transfer |
| Coach own financial profile | Own-only API projections and EN/AR native history; Staff/Client/other-Coach denial | PASS; physical device NOT_TESTED |
| Role/object/session isolation | Backend/BFF/Flutter RBAC, CSRF, cross-account denial, credential rotation/revocation/expiry, stale-response/retry fences | PASS |
| In-app notification | Durable inbox/outbox/preferences/retry and Client/Coach UI regressions | PASS |
| Email notification | Strict TLS/STARTTLS transport, queue/retry tests and synthetic mail acceptance | PASS implementation; real provider/inbox/bounce commissioning BLOCKED |
| Native push | Explicit user-approved provider-unselected disabled boundary; no SDK/token registry/false delivery; enrollment refused | BLOCKED for mandatory public push; no provider invented |
| Account deletion | Own audited request and reasoned Admin acknowledgement/status/retry | PASS request boundary; actual erasure/retention implementation and store acceptance BLOCKED |

[Detailed business reconciliation](BUSINESS-REQUIREMENTS-RECONCILIATION.md), [Staff scope](STAFF-PERMISSION-RECONCILIATION.md), [commission policy](../policies/manual-coach-commissions-v1.md) and the [acceptance register](ACCEPTANCE-REGISTER.md) are authoritative. Configuration capabilities are implemented; pending initial studio values are not unresolved architecture. Verified history never changes retrospectively with later policy edits. Support contact/targets and retention durations are intentionally not invented.

## Platform and infrastructure status

| Area | Status | Practical boundary |
|---|---|---|
| Backend/database | PASS | Exact-source regression/build/schema/upgrade qualification; no production data |
| Dashboard | PASS | Production build and 106 HTTP/Chrome tests including actual scoped workflows |
| Flutter shared code | PASS | Clean analysis and 104 tests; native plugin mocks do not prove hardware behavior |
| Android repository/build | PASS_WITH_EXTERNAL_DEPENDENCIES | Debug + unsigned release APK/AAB; API 36/min 24, R8, ZIP and 64-bit ELF 16 KiB static checks passed; provisional ID/invalid CI API |
| iOS repository/build | PASS_WITH_EXTERNAL_DEPENDENCIES | Simulator/device-target compile and unsigned .xcarchive; no signed archive/IPA/provisioning/TestFlight |
| Physical Android/iOS/16KiB runtime/upgrade | NOT_TESTED | Use explicit device matrices; no fabricated device evidence |
| Push delivery | BLOCKED | Provider deliberately open; platform credentials/native integration and physical delivery still required |
| Real transactional email | BLOCKED | Studio provider/domain/DNS credentials and recipient/bounce/retry acceptance pending |
| Account erasure/store privacy gate | BLOCKED | Request acknowledgement is not completed deletion; policy-dependent processor still required |
| KVM1 configuration/isolated procedures | PASS_WITH_EXTERNAL_DEPENDENCIES | Nine docs, five-image package, source/env guard, explicit migrations, encrypted restore and disposable stack qualified |
| Live KVM1 capacity/host hardening/cutover | NOT_TESTED | Resource figures are ceilings/assumptions; host never accessed |
| Production image risk acceptance | BLOCKED | Fixed-HIGH/CRITICAL gate passed; unfixed OS findings remain visible, unaccepted |
| Signing/store publication | BLOCKED | Studio-owned identities/assets/accounts/reviewer/listing/privacy and separate authorization pending |

Android details: [signing](ANDROID-SIGNING-GUIDE.md), [Play setup](PLAY-CONSOLE-SETUP-CHECKLIST.md), [listing](ANDROID-STORE-LISTING-CHECKLIST.md), [Data Safety](ANDROID-DATA-SAFETY-INPUTS.md), [release/device checklist](ANDROID-RELEASE-TESTING-CHECKLIST.md), [manifest](evidence/android-qualification-manifest.json). iOS: [audit](IOS-READINESS-AUDIT.md), [signing](IOS-SIGNING-GUIDE.md), [device matrix](IOS-DEVICE-ACCEPTANCE.md), [App Store](IOS-APP-STORE-CHECKLIST.md), [manifest](evidence/ios-qualification-manifest.json). Qualification artifacts use `https://studio.example.invalid/api/v1/` and cannot be distributed.

KVM1: [architecture](../deployment/KVM1-ARCHITECTURE.md), [runbook](../deployment/KVM1-DEPLOYMENT-RUNBOOK.md), [environment](../deployment/KVM1-ENVIRONMENT-REFERENCE.md), [resource assessment](../deployment/KVM1-RESOURCE-ASSESSMENT.md), [migrations](../deployment/KVM1-DATABASE-MIGRATION.md), [backup/restore](../deployment/KVM1-BACKUP-RESTORE.md), [rollback](../deployment/KVM1-ROLLBACK.md), [security](../deployment/KVM1-SECURITY-CHECKLIST.md), [owner inputs](../deployment/KVM1-OWNER-INPUTS.md). Four steady containers have 2752 MiB total ceilings on the planned 4 GB KVM1; no larger host/throughput/RPO/RTO claim. Restore cap defaults 1 GiB and rejects oversize before allocation/plaintext. Startup never migrates/builds; PostgreSQL initialization reads its role password from the environment inside psql, without a password command-line argument. Off-host copy/key recovery and actual load/restore timings remain pending.

## Security findings and intermediate failures

Production and full installed-workspace npm audits returned zero findings after engine.io 6.6.13/ws 8.23.0 overrides. Five built-image scans passed the **fix-available** high/critical gate. Full per-image counts, 35 unique remaining advisory IDs and critical Debian vendor triage are in [IMAGE-SECURITY-FINDINGS.md](IMAGE-SECURITY-FINDINGS.md). No zero-OS-vulnerability claim, ignore suppression, blanket exception or owner risk acceptance is made. PostgreSQL 17.10→17.12 existing physical data additionally requires review of btree_gist index remediation; logical restore/reindex guidance is explicit.

Preserved intermediate evidence:

| Source/run | Result and resolution |
|---|---|
| d0b123802ef07c76e72719b206590dc83c46b4cf / [47527956111](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47527956111) | Initial integration all-five-job PASS; earlier Maven429 failures retained and narrowly retried, no disabled shrinking/lint |
| fe261347da5857a7a54ac42c5966dc8c04dc31fe / [47529399686](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47529399686) | iOS archive/disabled-push stage all-five-job PASS |
| 9ad359fd93f3671fe7813d400de5233c745f7865 / [47534892835](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47534892835) | Mobile lint failure; corrected braces, no assertion weakening |
| d6205b46c82fe5b3d75153e3b031fd33035bff62 / [47556307626](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47556307626) | Corrected commission stage all-five-job PASS |
| f8fd20e9d49e4c8754d61f3d65444d275cd626fd / [47561816453](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47561816453) | Regression/native/scan passed; disposable bootstrap failed because dropped capabilities removed root bypass for a host-owned private fixture |
| d16fca81b51687f2d773001e685b5f022b741a85 / [47562221886](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47562221886) | Android unsigned artifacts/alignment passed; same pre-fix harness bootstrap failure |
| 02b9126687bb2770ec944403e8bb9818dceeed0c / [47562463159](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47562463159) | Harness now uses the fixture's actual UID/GID; production capability restrictions retained; corrected stack PASS |
| bb65344f62734baf06206d59a8470b6f01bd2319 / [47562548142](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47562548142) | All-five-job PASS (584 tests); final review identified old default Xcode 16.4/SDK 18.5 as below the current upload floor, corrected in the next candidate |
| 915765956700ac415279de309ce2c2ae6a3b7807 / [47563820868](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47563820868) | All-five-job PASS (585 tests), including explicit Xcode 26.3/iOS26.2 SDK and unsigned archive metadata gate |
| 43a3f15ddcf2a85363a4dcb6ae80db890c76c9cc / [47564744384](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47564744384) | Final complete all-five-job PASS, including current Xcode 26.3/SDK 26+ archive qualification, fitness-data privacy declaration and every release gate listed above |

No currently known failing qualified test remains. Unfinished actual erasure, provider selection/integration, physical/runtime acceptance and unresolved image security review are material limitations, not passed tests. Manual commission calculation/transfer automation and SMS are not claimed or required by the approved scope.

## Reviewable artifacts and next authorized action

| Artifact | Bytes | Expiry (UTC) |
|---|---:|---|
| [ios-unsigned-qualification-43a3f15ddcf2a85363a4dcb6ae80db890c76c9cc](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47564744384/artifacts/15952785049) | 43875978 | 2026-12-19T20:40:25Z |
| [server-security-43a3f15ddcf2a85363a4dcb6ae80db890c76c9cc](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47564744384/artifacts/15952185734) | 820004 | 2026-12-19T20:25:37Z |
| [android-qualification-43a3f15ddcf2a85363a4dcb6ae80db890c76c9cc](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47564744384/artifacts/15951428480) | 167868435 | 2026-12-19T20:25:24Z |

The server image bundle was streamed, hashed and verified in CI; the large temporary image archive was removed after verification, while its source/image/schema manifest and complete security reports were preserved. Recreate on a clean approved build machine using the committed packaging procedure, preserve that exact image set and verify against independent trusted evidence. This is a package qualification, not an actual host deployment or registry publication.

Outstanding studio actions: configure active types/minimums/no-show/cancellation notice/permission mode, assign Staff/commission Admins, approve retention/erasure/support policies and initial values. Provider actions: owner SMTP/domain/SPF/DKIM/DMARC and inbox/bounce/retry acceptance; selected push service/platform ownership/native implementation/token lifecycle/device delivery. Store/device actions: final IDs, signing/key custody/accounts/listings/privacy/deletion URL/reviewer access and physical EN/AR/RTL/offline/picker/share/secure-storage/upgrade/16KiB acceptance. Infrastructure actions: explicit authorization, host/domain/TLS/secure secret delivery, independent off-host backup/key restore, monitoring/resource measurements/maintenance/rollback and security risk resolution. See the register for owners/status.

Proceed with repository review and secure planning for the next separately authorized step. **Do not merge protected PRs, connect/deploy to KVM1, enable public workflows, sign/register/upload/publish, or claim launch readiness from this qualification.**
