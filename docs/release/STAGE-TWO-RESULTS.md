# Stage Two — repository-side iOS and disabled push preparation

Date: 2026-12-05. Repository preparation status: **PASS_WITH_EXTERNAL_DEPENDENCIES**. Public distribution status: **BLOCKED**. The user explicitly kept provider selection open; selected-provider SDK/transport/device enrollment is not claimed.

Inspected Flutter/native projects, SwiftPM/plugin minima, identifiers/assets/launch screen, privacy, secure storage, API/redirect/TLS policy, foreground/background handling, native file/share code and the actual Client/Coach workflow gaps. Corrected the empty iOS collected-data declaration against actual account/financial/evidence/interaction data, with no tracking integration. Added an offline release/API/configuration checker that fails distribution requests while required external gates remain open.

Prepared all four requested iOS deliverables: audit, secure signing guide, physical acceptance matrix, App Store checklist. Added the typed authenticated disabled push capability/admission boundary, no-token-storage/paused-delivery enforcement, configuration fail-fast, BFF safe capability read and SMS-optional wording. No provider, SDK, device enrollment, APNs credential or real delivery was enabled. The provider/lifecycle follow-up contract is explicit in [PUSH-INTEGRATION-BOUNDARY.md](PUSH-INTEGRATION-BOUNDARY.md).

CI now records native tool versions and prepares a no-codesign `.xcarchive` plus exact-source/hash manifest. Packaging rejects provisioning profiles, a signed main app, an IPA or a nonqualification API define; the upload action is pinned to its verified release commit. Hosted run [47529399686](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47529399686) at exact source `fe261347da5857a7a54ac42c5966dc8c04dc31fe` passed all five jobs, including this unsigned archive and manifest. No signed archive/IPA or actual Apple operation occurred.

| Local validation | Actual result |
|---|---|
| Backend compilation / unit suite | PASS;47/47 units |
| Notification PostgreSQL/API suite | PASS;13/13 (scoped suite, not entire backend total) |
| Focused Dashboard HTTP/Chrome/BFF suite | PASS;9/9 (scoped suite, not entire Dashboard total) |
| Dashboard production build | PASS |
| Flutter analyze / full Flutter tests | PASS;clean analysis,98/98 |
| Offline release-origin tests | PASS;3/3 |
| CI retry tests | PASS;4/4 |
| Offline manifest/localization/icon/TLS/backup checks | PASS_WITH_EXTERNAL_DEPENDENCIES;distributionReady=false |
| Workflow syntax / diff hygiene / OpenAPI generation | PASS;five jobs retained, typed new operations generated |
| macOS simulator/device-target compilation and unsigned archive | PASS at `fe261347`;physical devices and native provider delivery remain NOT_TESTED |

Local tests used synthetic disposable PostgreSQL17 on loopback55437; no customer/production database. Earlier Stage1 source `d0b123802ef07c76e72719b206590dc83c46b4cf` passed all five jobs and is the qualified foundation; those results do not automatically qualify these later changes. Focused repeats are not added to unique full-suite totals.

Unresolved/external: final domain/API and app IDs, studio Apple/Play/signing/provider accounts/assets, physical iPhone/Android acceptance, real SMTP/Push commissioning, store privacy/support/retention/deletion policy and reviewer assets. Account-deletion initiation/native onboarding gaps remain explicitly tracked for business/store reconciliation. Next safe step: reconcile session types, exact Staff actions and private manual commissions across API/DB/BFF/Coach mobile, then requalify the final source. No merge, deployment, publication, signing or real-device action is authorized by these local results.
