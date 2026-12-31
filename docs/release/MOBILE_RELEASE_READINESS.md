# Strength Studio — Mobile Release Readiness

**Date:** 2027-01-01  
**Repository:** `Strength-studio/strength-studio-app-`  
**Local Directory:** `/home/kraken/Programming/Projects/Strength Studio Mobile`  
**Authoritative `main` SHA:** `7f2995269c9279fd78d5df2f0b8fa024f28ec0d2`  
**OpenAPI Parity:** `SHA-256: 53081959a0f3e7a86cefcb28579f67d020d001e8dae0f92e15d91d06a318e6ca` (byte-identical to backend)

## 1. Verified Engineering Status

- **CI Run [#52651489295](https://github.com/Strength-studio/strength-studio-app-/actions/runs/52651489295):** **3/3 GREEN** (`analyze-test-contract`, `android-build`, `ios-compile`).
- **Automated Tests:** `104/104` Flutter tests passing, `flutter analyze` 0 issues, `dart format` 0 changes.
- **Open PRs:** `0` (repository is clean and synchronized with `origin/main`).

## 2. Signing & Build Instructions (Owner Execution)

### Android (Google Play `.aab`)
1. Follow `docs/release/ANDROID-SIGNING-GUIDE.md` to generate `upload-keystore.jks` and configure `android/key.properties` (never commit either file).
2. Build the signed App Bundle pointing to the live HTTPS API:
   ```bash
   cd "/home/kraken/Programming/Projects/Strength Studio Mobile"
   flutter build appbundle --release --dart-define=API_BASE_URL=https://<PROD_SERVER_NAME>
   ```
3. Complete Google Play Console setup & Data Safety form (`PLAY-CONSOLE-SETUP-CHECKLIST.md`, `ANDROID-DATA-SAFETY-INPUTS.md`).

### iOS (App Store / TestFlight)
1. On a macOS host with Xcode and Apple Developer Program credentials, follow `docs/release/IOS-SIGNING-GUIDE.md` to configure the Distribution Certificate and App Store Provisioning Profile.
2. Build and archive:
   ```bash
   flutter build ipa --release --dart-define=API_BASE_URL=https://<PROD_SERVER_NAME>
   ```
3. Upload via Xcode Organizer / Transporter to TestFlight and complete `IOS-APP-STORE-CHECKLIST.md`.

## 3. Physical-Device QA Checklist (Before Store Submission)

Execute on at least one physical Android device and one physical iPhone against the live HTTPS API (`ANDROID-RELEASE-TESTING-CHECKLIST.md`, `IOS-DEVICE-ACCEPTANCE.md`):
- [ ] Client & Coach login, token refresh, and logout over HTTPS.
- [ ] Active membership display, session balance, booking creation, and cancellation flow.
- [ ] Coach attendance submission and Admin verification sync.
- [ ] Arabic (RTL) and English (LTR) layout verification across primary screens.
- [ ] Offline/timeout error handling and recovery.
