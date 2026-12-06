# Android signing guide

Date: 2026-12-05 (Africa/Cairo). No owner keystore, signing identity, Play upload or publication has been used or created. CI builds a debug-signed APK and **unsigned** release APK/AAB with a reserved invalid API hostname. None is a distributable studio release.

Current provisional application ID/namespace: `com.strengthstudio.strength_studio`; label Strength Studio; pubspec version `1.0.0+1`. Confirm the permanent owner-controlled ID before the first Play registration. Changing it later creates a different Android app and secure-storage namespace. Flutter 3.50.1 supplies compile/target API 36, min API 24, NDK 28.2.13676358; Gradle 9.5.0/AGP 9.3.2, Java 17 in CI. R8/resource shrinking remain enabled.

Gradle reads ignored `android/key.properties` or `ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. A complete quartet is required to configure release signing. No debug fallback exists for release. Key path is resolved relative to the Android root; prefer an absolute private path outside Git. An authorized operator can create the protected file using this format without real values in documentation:

```properties
storeFile=/private/studio-upload-key.jks
storePassword=<secret supplied privately>
keyAlias=<owner upload alias>
keyPassword=<secret supplied privately>
```

Keep the file/keystore 0600 and parent 0700; do not put passwords in command arguments/history or CI output. Existing ignores cover key.properties, *.jks and *.keystore; never rely on ignores alone for secret custody. Studio must select Play App Signing ownership, upload-key custody/backups/recovery and authorized release users. Generating/importing owner signing assets is outside current authorization. Preserve signing certificate fingerprints privately in release records as appropriate; never export the private key into artifacts.

For a future authorized build with studio-owned assets, validate the final real HTTPS API through the origin checker and resolve every acceptance blocker. From `apps/mobile`, the operator can require release signing explicitly:

```sh
ORG_GRADLE_PROJECT_requireReleaseSigning=true flutter build appbundle --release --dart-define=API_BASE_URL=https://<owner-host>/api/v1/
```

Do not execute the literal placeholder command. Missing signing inputs must fail, rather than emit an unsigned production candidate. Verify bundle signature/certificate against owner-approved upload certificate, version code, final ID/API, R8 behavior, 16 KiB ELF/ZIP compatibility, and locally installed APK from equivalent signed code. Run full qualification and preserve exact SHA + SHA-256 + toolchain + public certificate identity. A signed AAB still requires authorized Play testing/review and is not proof of device acceptance.

CI archive manifests explicitly mark unsigned status, invalid API origin, provisional ID, source and lock hash, target/min SDK, artifact hashes and native alignment. Artifact retention is 14 days; retrieve through authorized repository access if needed. CI uploads to GitHub artifacts only, never to Play. Do not install an unsigned release APK as a device test.
