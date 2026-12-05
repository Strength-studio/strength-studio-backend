# Studio-owned iOS signing guide

**Prepared procedure only. Signing/archive export remains NOT_TESTED and blocked by owner assets.** Do not sign, register devices, create identities/profiles, enable provisioning updates, export/upload an IPA or access Apple accounts under this assignment. Existing CI uses `--no-codesign` only.

## Owner inputs and custody

The studio supplies its Apple Developer Program membership and App Store Connect access through delegated roles, final Bundle ID, authorized team, owner-created distribution certificate/private key, matching provisioning profile and APNs/provider configuration when selected. Secrets stay in the owner's approved vault/private release machine; never in Git, GitHub comments, chat, CI artifacts or shell arguments. Use an owner-approved private temporary keychain/import process; certificate public fingerprint, profile UUID/team/expiry are evidence, private key/password are not. Keep access/revocation ownership with the studio.

The committed identifier is provisional. Before registration/signing, update Runner and test identifiers consistently, confirm version/build numbers, app name/icon and support/privacy/store metadata. Do not register a new ID or generate signing identities automatically. A macOS/Xcode host with the pinned Flutter SDK and resolved native dependencies is required. Final API origin remains an explicit approved HTTPS input; never use CI's `.invalid` origin for distribution.

## Current SDK qualification

[Apple requires Xcode26 and iOS26 SDK or later for uploads since April28,2026](https://developer.apple.com/support/upcoming-requirements/requirement-20260428a/). The previous runner default Xcode16.4/SDK18.5 was compile evidence only. CI now selects installed Xcode26.3 explicitly, records the SDK and rejects archives below26 or inconsistent with the selected SDK. This still performs no signing/upload and does not approve distribution. Confirm the current floor again before a separately authorized release. iOS deployment target15 remains distinct from build SDK.

## Reproducible unsigned qualification

On an isolated macOS build machine without Apple credentials:

```sh
export DEVELOPER_DIR=/Applications/Xcode_26.3.app/Contents/Developer
flutter --version
xcodebuild -version
xcrun --sdk iphoneos --show-sdk-version
flutter pub get --enforce-lockfile
flutter analyze
flutter test
flutter build ios --simulator --debug --no-codesign --dart-define=API_BASE_URL=https://studio.example.invalid/api/v1/
flutter build ios --release --no-codesign --dart-define=API_BASE_URL=https://studio.example.invalid/api/v1/
flutter build ipa --release --no-codesign --dart-define=API_BASE_URL=https://studio.example.invalid/api/v1/
```

The last command creates an unsigned qualification archive and skips IPA export. It is not installable distribution evidence. Repository CI records selected Xcode/SDK/Swift/Flutter versions and packages only the unsigned archive with source SHA, bundle/version/build, dependency-lock and artifact hashes. Inspect any SwiftPM `Package.resolved` produced by macOS; local-path plugins are already selected through the Flutter lockfile. Preserve additional resolved external native versions if a future provider introduces them.

## Separately authorized signing and export

1. Confirm source/native qualification, final approved API, store identity, retention/privacy/support policy, provider commissioning and physical-test authorization. The current provider-open boundary blocks public release.
2. On the delegated private release machine, import only owner-provided signing assets using secure OS tools. Configure manual signing for the approved team/profile. Do not use automatic provisioning or `-allowProvisioningUpdates`/`-allowProvisioningDeviceRegistration` as a shortcut.
3. Build with explicit approved API and unique build number. Review the archive in Xcode Organizer, select the studio's distribution profile, and validate/export only after separate release authorization. [Flutter's signing/export instructions](https://docs.flutter.dev/deployment/ios) describe `flutter build ipa` and archive locations; signing is an external owner operation here.
4. Verify the resulting app's Bundle ID/team, embedded profile, entitlements, release API define, version/build, privacy manifest and certificate trust. Record artifact SHA256, public certificate fingerprint and profile UUID/expiry in a private acceptance record.
5. Execute the authorized device matrix and gather actual provider acceptance/receipt evidence. Store upload/TestFlight/App Store submission requires a separate explicit authorization; none occurred here.

Remove temporary imported private credentials/keychains according to studio custody policy after handoff. Do not revoke or rotate owner certificates without authorization. A signed binary alone does not establish working push, external inbox delivery, account deletion, device acceptance or approval to deploy KVM1.
