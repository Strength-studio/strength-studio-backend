# iOS readiness audit

Date: 2026-12-05 (Africa/Cairo). Current authority: [master assignment](MASTER-ASSIGNMENT-2026-12-05.md) and [execution decisions](EXECUTION-DECISIONS.md). **Distribution readiness: BLOCKED. Repository preparation: PASS_WITH_EXTERNAL_DEPENDENCIES.** No Apple account, real signing asset, owner device or store was accessed.

## Project and native dependencies

| Area | Inspected evidence | Status / action |
|---|---|---|
| Flutter/Dart | Pinned CI3.50.1 / Dart3.14.0; committed `pubspec.lock`, `--enforce-lockfile` | PASS; no broad upgrade |
| Native project | Runner project/workspace and shared scheme, Flutter prepare pre-action; iOS15.0, Swift5 | PASS for inspected configuration |
| Dependency manager | Swift Package Manager; generated local plugin package; no Podfile | Intentional: Flutter uses SwiftPM from3.44. Do not add a competing CocoaPods setup without a real plugin requirement. [Flutter guidance](https://docs.flutter.dev/packages-and-plugins/swift-package-manager/for-app-developers). |
| Files/sharing | file_selector1.1.0 (iOS plugin0.5.3+7 requires15.0), share_plus13.3.1, secure-storage Darwin0.4.3 | Existing iOS15 target covers inspected plugin minima. Native file acceptance remains NOT_TESTED. |
| Identity | Display name Strength Studio; provisional `com.strengthstudio.strengthStudio`; version1.0.0+1 overridden by release build | Final Bundle ID/build numbering/team require studio ownership. No identity registered here. |
| Assets | Complete icon manifest; marketing icon1024×1024 RGB without alpha; launch storyboard/resources | Static PASS; owner brand/store review and physical presentation NOT_TESTED |
| API/security | No default API; explicit API_BASE_URL; HTTPS required outside debug loopback; redirects disabled; no certificate bypass | PASS in source/tests; final domain/TLS acceptance external |
| Credentials/lifecycle | Access token memory only; secure refresh, single-flight rotation, logout/replay fences, resume revalidation; iOS scene blur/fresh-install Keychain sentinel | Existing regression evidence; hardware/reinstall verification NOT_TESTED |
| Privacy | App manifest previously claimed an empty collected-data list; now maps account identity, purchase/financial history, image/document content, fitness-session attendance and operational interaction to app functionality, identity-linked, non-tracking | Corrected repository declaration; session attendance is treated as fitness/exercise data based on [Apple’s collected-data definitions](https://developer.apple.com/documentation/bundleresources/app-privacy-configuration/nsprivacycollecteddatatypes/nsprivacycollecteddatatype). No HealthKit/sensor access is introduced. Final SDK aggregate/privacy labels and owner policy review required. [Apple manifest guidance](https://developer.apple.com/documentation/technotes/tn3184-adding-data-collection-details-to-your-privacy-manifest). |
| Permissions | System file picker/share sheet; no camera/microphone/location use; no unnecessary permission descriptions added | Physical file/PDF/share-sheet behavior NOT_TESTED |
| Push | Provider left open by explicit user choice. Backend typed capability/admission boundary and paused transport; no SDK, APNs entitlement, permission request or device enrollment enabled | BLOCKED_PROVIDER_UNSELECTED. In-app/email remain supported; SMS optional. |
| Links/onboarding | HTTPS Dashboard verification/recovery already exists; native universal-link association is absent | Native Client registration request is now implemented and uses the secure email/Dashboard completion handoff. Universal-link association remains absent; real domain/device handoff acceptance remains NOT_TESTED. |
| Account deletion | Native/browser audited request and Admin receipt acknowledgement are implemented; actual erasure is disabled | BLOCKED for account-creating public distribution. Apple requires in-app deletion initiation; retention and treatment of immutable financial/audit evidence need an explicit studio policy. [Apple requirement](https://developer.apple.com/news/?id=12m75xbj). Do not claim that disabling an account deletes its data. |

## Workflow reconciliation

Client authentication/profile/membership/booking/cancellation/history/disputes/private evidence/preferences/inbox have API/widget coverage. Registration/verification/password setup use the existing HTTPS onboarding flow; native registration initiation now has EN/AR widget coverage, while real inbox/return remains unaccepted. Coach own assignment/schedule/roster/correction/withdrawal/inbox and own read-only commission history now exist; the later business-stage reports record their exact evidence. Every workflow needs physical EN/AR/RTL and network/storage testing before device acceptance. Tests using fake plugins do not prove native file or push delivery.

## Build and artifact evidence

Stage1 exact source `57dd00f589cc9448af6ad9c0f25dc157daca1745` passed simulator-debug and no-codesign device-release compilation in [run47526286755](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47526286755). This does not qualify later working-tree changes. Current CI additionally prepares a **no-codesign `.xcarchive`**, asserts no provisioning profile/signed main app/IPA, and preserves an exact-source artifact/hash manifest. Final exact-source `43a3f15ddcf2a85363a4dcb6ae80db890c76c9cc` passed all three native builds and unsigned archive packaging using explicitly selected Xcode26.3/iOS SDK26.2 in [run47564744384](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47564744384);the [qualification manifest](evidence/ios-qualification-manifest.json) records its SHA-256, identity and no-signing/no-distribution flags. The pinned Flutter tool's no-codesign archive path skips IPA export and provisioning updates.

Signed archive: **NOT_TESTED**. Signed/exported IPA: **NOT_TESTED**. TestFlight/App Store/physical iPhone: **NOT_TESTED**. `mobile_readiness.py --distribution` fails closed while push/signing/device gates remain open; static checks and environment flags do not grant go-live approval.

Next safe steps: review the [final readiness report](FINAL-READINESS-REPORT.md), resolve owner/provider/erasure/security gates, then have a separately authorized studio-owned signing operator follow the [signing guide](IOS-SIGNING-GUIDE.md) and [device matrix](IOS-DEVICE-ACCEPTANCE.md). No live/signing/store operation is authorized by this report.
