# S18 mobile release handoff

Compilation is not a signed release, a store review or physical-device acceptance. Do not upload or install without separate owner authorization. The CI jobs build Android debug/release APKs and iOS simulator debug/device release without signing; the Android release APK is intentionally unsigned when owner signing is absent.

## Android

Build toolchain: Flutter 3.50.1, Gradle 9.5.0, Android Gradle Plugin 9.3.2 and JDK 17. AGP 9.3.2 fixes the Java 17 lint `List.removeLast()` parser crash exposed by the file-selector dependency ([official release notes, issue 522845800](https://developer.android.com/build/releases/agp-9-3-0-release-notes)). Release lint and R8/resource shrinking remain enabled.

The current application ID/namespace/MainActivity package is `com.strengthstudio.strength_studio`. Confirm ownership and final ID before first Play submission. Release has R8/resource shrinking and a ProGuard rule set; no fallback to the debug key. Cleartext traffic and OS cloud/device-transfer backup are disabled; local debug overrides are separate. Confirm notification/secure-storage/lifecycle behavior on actual minimum/current Android devices in EN and AR/RTL.

The owner supplies a Play Console account, permanent upload keystore+alias+private passwords, Play App Signing decision, version code/name, real HTTPS API origin, icons/screenshots/content/privacy and data-safety declarations. Store keystore outside the repository. Supply `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` using private build secrets (or ignored `android/key.properties`). Partial credentials must be treated as missing. Require signing explicitly:

```sh
ORG_GRADLE_PROJECT_requireReleaseSigning=true flutter build appbundle --release \
  --dart-define=API_BASE_URL=https://OWNER_DOMAIN/api/v1/
```

Gradle's [project-property environment convention](https://docs.gradle.org/current/userguide/project_properties.html) carries the signing requirement through Flutter. This command must fail when signing inputs are incomplete. Verify the final AAB/APK signing certificate and package ID against the owner's chosen upload key before any authorized distribution. Back up the key/password separately with access/recovery ownership assigned; losing the key can block future updates.

## iOS

The current bundle ID is `com.strengthstudio.strengthStudio`. No Development Team or provisioning profile is supplied. The owner supplies Apple Developer/App Store Connect access, final registered bundle ID, team, distribution certificate/profile, version/build numbers, App Store metadata/screenshots/privacy policy/support URL, and accurate privacy/export-compliance answers. `PrivacyInfo.xcprivacy` is included in Resources and declares the app's UserDefaults reason; review generated dependency manifests and actual data practices, not just this template. `ITSAppUsesNonExemptEncryption=false` is a template declaration for platform/TLS use, not legal/store approval.

The build check is `flutter build ios --release --no-codesign` with the real API define only on the separately authorized release machine. Archive/export/upload needs the owner's real signing assets and release approval. CI's no-codesign build cannot establish TestFlight eligibility or device behavior. Physical QA must include fresh install/reinstall and Keychain sentinel behavior, background/resume/offline recovery, expired/replayed token handling, safe account switching, Arabic/English/RTL and server-certificate trust.

## Release acceptance gate

Record exact source SHA, Flutter/dependency lockfile, build number, API origin, artifact hash, signing identity (never private key), device/OS results and owner acceptance. Email proof links currently open the HTTPS dashboard verification/recovery flow; native universal/app links are not configured or claimed. Do not call a browser verification page a native deep-link acceptance test. Admins use the dashboard; mobile login remains Client/Coach scoped.


## Attendance policy v1 additions

- [ ] Review file/image/document collection and private dispute evidence in privacy/store disclosures; no audio/video is supported.
- [ ] Verify actual start/end inputs, mandatory reasons, optional notes, exact-return correction and withdrawal on physical Android/iPhone in EN/AR/RTL.
- [ ] Verify private PNG/JPEG/PDF file selection, five-file/5 MiB limits, authenticated download and user-initiated PDF open/save on physical devices. File-picker/share-sheet package compilation does not prove this acceptance.
- [ ] Select and commission Push/SMS providers and native configuration/consent/token lifecycle before enabling delivery. Current preferences/jobs remain visibly paused; in-app/SMTP are the implemented channels.
- [ ] Confirm Client full history, independent disputes, public explanations and absence of internal reviewer notes under account switching/offline/background conditions.
