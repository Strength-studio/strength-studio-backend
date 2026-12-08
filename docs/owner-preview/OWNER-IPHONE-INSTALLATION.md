# Strength Studio — Developer Guide: Owner iPhone Preview Build & Installation

> **GATE 1 STOP NOTICE:** Do **NOT** execute build archival, signing, TestFlight upload, or owner invitation on candidate `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228`. Workstream A Adversarial Review returned **`FAIL`** (`ADV-01`, `ADV-02`, `ADV-03`). Follow the **Mandatory Pre-Build Checklist (Section 1)** first.

---

## 1. Precise Next-Step Checklist (Required Before Any iOS Archive)

Signing and physical-device distribution **cannot** be completed from the current Linux workstation (`Ubuntu 24.04 x86_64`, no Flutter/Xcode/macOS, no Apple Developer credentials, no isolated preview backend). Complete these exact steps in order:

1. **Close Gate 1 Engineering Blockers (`ADV-01`, `ADV-02`, `ADV-03` + recommended `ADV-04`–`ADV-10`):**
   - Implement the remediation plan in [`docs/qualification/S17-WAVE-D-INDEPENDENT-ADVERSARIAL-REVIEW.md`](../qualification/S17-WAVE-D-INDEPENDENT-ADVERSARIAL-REVIEW.md) §21.
   - Verify 5/5 hosted GitHub Actions CI jobs (`verify`, `c4-requalification`, `staging-assets`, `mobile`, `ios-compile`) pass with `0` failures and `0` skips.
   - Obtain a `PASS` (or accepted `PASS WITH CONDITIONS`) re-review verdict.
2. **Create Dedicated Preview Branch (Only After Gate 1 Clears):**
   - Branch `codex/s17-owner-iphone-preview` from the re-qualified SHA.
   - Apply minimal non-invasive preview identity changes if approved (e.g., `Strength Studio — Owner Preview` display label and optional preview bundle ID suffix so it never collides with production).
3. **Provision an Isolated HTTPS Preview Backend (Human / Infra Authorized):**
   - Stand up an isolated non-production HTTPS endpoint ending in `/api/v1/` (valid public TLS cert — iOS ATS enforces HTTPS).
   - Configure `APP_ENV=staging`, `EMAIL_TRANSPORT=sandbox`, `STAGING_EMAIL_SANDBOX_MODE=file` (zero live SMTP, zero production data/credentials).
   - Seed synthetic catalog, Client, and Coach fixtures via `staging-bootstrap.js` and verify `GET https://<preview-host>/api/v1/health/ready` returns `200`.
4. **Provision macOS Build Host & Apple Developer Prerequisites (Human Apple Account Required):**
   - macOS workstation with Xcode (matching iOS 15.0+ SDK), pinned **Flutter `3.50.1`** (`stable`), and authorized Apple Developer Program team access.
   - Never commit `.p12`, `.cer`, `.mobileprovision`, App Store Connect API keys, or `ExportOptions.plist` credentials to Git.

---

## 2. Preferred Route — Apple TestFlight (Internal Testing)

Steps marked **`[HUMAN APPLE ACCOUNT]`** require an authorized human signed into the Studio Owner's Apple Developer / App Store Connect account.

1. **`[HUMAN APPLE ACCOUNT]` Apple Developer Program Prerequisite:**
   - Confirm active Apple Developer Program membership (Organization or Individual) with Team ID ready.
2. **`[HUMAN APPLE ACCOUNT]` Register Bundle Identifier:**
   - In Apple Developer Portal → *Certificates, Identifiers & Profiles → Identifiers*, register the approved bundle ID (currently `com.strengthstudio.strengthStudio`, or a dedicated preview ID such as `com.strengthstudio.strengthStudio.preview` if preferred).
3. **`[HUMAN APPLE ACCOUNT]` Create App Store Connect Record:**
   - In App Store Connect → *My Apps → New App*, create the iOS app record linked to the registered bundle ID (`SKU`, Primary Language `English` or `Arabic`).
4. **`[HUMAN APPLE ACCOUNT]` Configure Signing in Xcode (macOS Only, Local Uncommitted Team Selection or CI Secret):**
   - Open `apps/mobile/ios/Runner.xcworkspace` in Xcode on macOS.
   - Under *Runner → Signing & Capabilities*, select the authorized Apple Developer **Team** with **Automatically manage signing** (or supply managed Distribution certificate + App Store provisioning profile).
   - Verify **no secrets or private keys** are written into tracked repository files.
5. **Build & Archive Signed Preview IPA (macOS):**
   ```bash
   cd apps/mobile
   flutter pub get --enforce-lockfile
   flutter analyze
   flutter test
   flutter build ipa --release \
     --build-name=1.0.0 \
     --build-number=<INCREMENTING_BUILD_NUMBER> \
     --dart-define=API_BASE_URL=https://<ISOLATED_PREVIEW_HOST>/api/v1/
   ```
   - Record exact Git SHA, Flutter/Dart/Xcode versions, `API_BASE_URL` host, build number, and `shasum -a 256 build/ios/ipa/*.ipa` in private release notes.
6. **`[HUMAN APPLE ACCOUNT]` Upload to App Store Connect:**
   - Upload the `.ipa` / `.xcarchive` via **Xcode Organizer** or Apple **Transporter** (or `xcrun altool` / `App Store Connect API` on an authorized release workstation).
   - Answer Export Compliance in App Store Connect (standard HTTPS/TLS + Apple Keychain encryption only; confirm exempt/standard encryption declaration with legal/owner).
7. **`[HUMAN APPLE ACCOUNT]` Configure Internal Testing Group:**
   - In App Store Connect → *TestFlight → Internal Testing*, create an **Owner Preview** internal group (Internal Testing skips External Beta App Review for up to 100 App Store Connect team users).
8. **`[HUMAN APPLE ACCOUNT]` Add Owner as Tester:**
   - Add the studio owner's Apple ID under *Users and Access* (if using Internal Testing) and assign them to the **Owner Preview** TestFlight group.
9. **`[HUMAN APPLE ACCOUNT]` Send Invitation:**
   - Enable the uploaded build for the group; Apple emails the TestFlight invitation to the owner.
10. **Owner Installation:**
    - Owner installs TestFlight from the App Store, accepts the invite, and installs **Strength Studio — Owner Preview** following [`STRENGTH-STUDIO-OWNER-IPHONE-OVERVIEW-TESTING.md`](STRENGTH-STUDIO-OWNER-IPHONE-OVERVIEW-TESTING.md).
11. **Update Procedure:**
    - Increment `--build-number`, archive from the new verified SHA, and upload; TestFlight notifies the owner automatically to tap **Update**.
12. **Removal / Expiry Procedure:**
    - In App Store Connect → *TestFlight*, click **Expire Build** and remove the tester from the group; TestFlight builds also expire automatically after 90 days. Tear down or reset the isolated preview database after testing concludes.

---

## 3. Alternative Route — Ad Hoc Distribution (Not Recommended)

Use Ad Hoc only if TestFlight is unavailable:

1. **`[HUMAN APPLE ACCOUNT]`** Collect the studio owner's physical iPhone **UDID** (Finder/Music on macOS or Apple Configurator).
2. **`[HUMAN APPLE ACCOUNT]`** Register the UDID under *Apple Developer Portal → Devices*.
3. **`[HUMAN APPLE ACCOUNT]`** Create an **Ad Hoc** provisioning profile binding the registered Bundle ID, Apple Distribution certificate, and the owner's device UDID.
4. Build on macOS with `flutter build ipa --release --export-method ad-hoc --dart-define=API_BASE_URL=https://<ISOLATED_PREVIEW_HOST>/api/v1/`.
5. Transfer the `.ipa` securely and install onto the owner's iPhone via Xcode *Devices and Simulators* or Apple Configurator (requires USB connection or an HTTPS Enterprise/OTA manifest).

### Why Ad Hoc Is Less Convenient Than TestFlight
- Requires collecting and registering each tester's hardware UDID in advance.
- Consumes slots from Apple's 100-iPhone annual registration cap.
- Every bug-fix update requires manual re-export, re-transfer, and manual re-installation instead of one-tap TestFlight updates.
- Lacks TestFlight's built-in tester feedback/crash reporting and one-click build expiration.
