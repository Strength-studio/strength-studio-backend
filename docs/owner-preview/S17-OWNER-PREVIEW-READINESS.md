# Strength Studio — S17 Owner iPhone Preview Readiness Report

**Date:** 2026-12-01  
**Reviewed Candidate:** PR #16 (`codex/s17-wave-d-unified-remediation`) @ `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228`  
**Workstream A Adversarial Review Verdict:** **`FAIL`** (see [`S17-WAVE-D-INDEPENDENT-ADVERSARIAL-REVIEW.md`](../qualification/S17-WAVE-D-INDEPENDENT-ADVERSARIAL-REVIEW.md))  
**Owner Preview Readiness Verdict:** **`NOT READY — BLOCKERS REMAIN`**

> **Gate 1 Enforcement Notice:** Per Workstream A Gate 1, **no distributable iOS build was packaged** and **no `codex/s17-owner-iphone-preview` branch was created** from `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228`. Three confirmed HIGH findings (`ADV-01`, `ADV-02`, `ADV-03`) affecting core Membership, Entitlement, Attendance, and Financial database invariants must be remediated and re-qualified first. In addition, physical iPhone distribution requires human Apple Developer signing on macOS and an isolated HTTPS preview backend.

---

## 1. Summary Status Matrix

| Dimension | Current Verified State |
|---|---|
| Review Verdict | **`FAIL`** (0 CRITICAL, 3 HIGH, 8 MEDIUM, 3 LOW, 1 INFO) |
| Candidate SHA | `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228` (code SHA `7376388280932636fb90993c33e0e57bd8f81aa3`) |
| Build SHA | **None packaged for Owner Preview** (halted by Gate 1; CI compile-only check ran on `68ca2cd` using placeholder URL `https://studio.example.invalid/api/v1/`) |
| Environment Target | Dedicated isolated HTTPS Owner Preview environment (**not yet provisioned**; must NOT point to production) |
| Build Method | Local Linux host cannot build iOS (no macOS, Xcode, CocoaPods, or Flutter installed); CI `ios-compile` runs unsigned `macos-15-intel` Simulator debug compile only (`--simulator --debug --no-codesign`) |
| Build Result | **No installable physical-device IPA produced** (Simulator compile passed in CI run `46730445992` job `142940024811`, which is NOT installable on a physical iPhone) |
| Signing Status | **UNCONFIGURED** — `CODE_SIGN_STYLE = Automatic`, no `DEVELOPMENT_TEAM`, no distribution certificate, no provisioning profile, no `.entitlements`, no `ExportOptions.plist` |
| Physical-Device Installability | **NOT INSTALLABLE** (blocked by Gate 1 defects, missing Apple signing on macOS, and missing isolated HTTPS backend) |
| TestFlight Readiness | **NOT READY** (requires Apple Developer Program enrollment, App Store Connect app record, signed archive upload on macOS, and Gate 1 remediation) |
| Backend Prerequisites | **NOT PROVISIONED** (no live isolated HTTPS preview backend exists; staging Compose & bootstrap tooling exist in repo but have not been deployed) |
| Synthetic-Data Status | Automated synthetic staging bootstrap exists (`apps/backend/src/staging-bootstrap.ts`), not yet run against a live isolated preview server |
| Physical-Device S16 QA | **`NOT PERFORMED`** (`0 / 58` cases) |

---

## 2. Existing iOS Build & Project Setup Inspection (B1)

Verified directly from `apps/mobile/` at `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228`:

| Component | Inspected Configuration |
|---|---|
| Flutter & Dart SDK | Flutter `3.50.1` (`stable`, pinned in `.github/workflows/foundation.yml`), Dart `^3.14.0` (`pubspec.yaml`) |
| Bundle Identifier | `com.strengthstudio.strengthStudio` (`RunnerTests`: `com.strengthstudio.strengthStudio.RunnerTests`) |
| Display Name & Version | `CFBundleDisplayName = Strength Studio`, `CFBundleName = strength_studio`, `version: 1.0.0+1` (`MARKETING_VERSION = 1.0`) |
| iOS Deployment Target | `IPHONEOS_DEPLOYMENT_TARGET = 15.0`, `SWIFT_VERSION = 5.0` |
| CocoaPods / Native Deps | No checked-in `ios/Podfile`; Flutter 3.50.1 builds `flutter_secure_storage ^11.2.0` cleanly on `macos-15-intel` |
| Xcode Signing | `CODE_SIGN_STYLE = Automatic`, `CODE_SIGN_IDENTITY[sdk=iphoneos*] = "iPhone Developer"`, **no `DEVELOPMENT_TEAM`**, **zero signing secrets/profiles/certificates in repo** |
| Entitlements & Permissions | No `.entitlements` file; no camera/photos/location/push `NS*UsageDescription` keys (none needed by current app) |
| App Transport Security (ATS) | Default strict iOS ATS (`Info.plist` has no `NSAppTransportSecurity` exception — HTTPS strictly required on physical iPhone) |
| API Environment Configuration | Compile-time `--dart-define=API_BASE_URL=https://<host>/api/v1/`; `StudioApi` rejects empty/non-HTTPS/invalid URLs (loopback HTTP allowed only in `kDebugMode`); zero hardcoded production endpoints |
| Build Flavors | None configured (single `Runner` scheme; `Debug.xcconfig` & `Release.xcconfig` include only `Generated.xcconfig`) |
| App Icon & Launch Screen | Provisional Flutter assets in `ios/Runner/Assets.xcassets/AppIcon.appiconset` and `LaunchScreen.storyboard`; official artwork candidates staged in `docs/milestone-4/qa/release-candidates/` pending owner approval |
| Localization | `CFBundleLocalizations = [en, ar]` (`Info.plist`), Flutter `supportedLocales: [en, ar]`, custom `StudioAdir` Arabic/English font bundled |
| Deep Links & Push | None configured (no `CFBundleURLTypes`, no Associated Domains, no APNs/FCM) |
| Secure Storage & Privacy | `flutter_secure_storage ^11.2.0` (refresh token only; access token memory-only), `AppDelegate.swift` fresh-install Keychain cleanup, `SceneDelegate.swift` `UIVisualEffectView(.systemMaterial)` privacy blur wired via `UIApplicationSceneManifest` |

---

## 3. Distribution Method Evaluation (B2)

- **Preferred Route: Apple TestFlight (Internal Testing)**
  - Requires active Apple Developer Program membership, App Store Connect app record for the chosen bundle ID, macOS Xcode Archive with Apple Distribution signing, and uploading the build to App Store Connect (human Apple-account actions only).
  - **Why Preferred:** No device UDID registration required, automatic over-the-air updates when new preview fixes land, built-in Apple TestFlight crash/feedback delivery, clean expiry/revocation, and zero provisioning profile churn.
- **Alternative Route: Ad Hoc Distribution**
  - Requires collecting the owner's iPhone UDID, registering the device in Apple Developer Portal, generating an Ad Hoc provisioning profile, exporting a signed `.ipa`, and installing via Xcode / Apple Configurator / trusted HTTPS manifest.
  - **Why Less Convenient:** Manual UDID collection, manual re-installation for every update, strict 100-device annual limit, and extra operational friction for a non-technical owner.

---

## 4. Preview Environment Isolation & App Identity Requirements (B3–B4)

Before any Owner Preview build is archived after Gate 1 clears:

1. **Dedicated Isolated HTTPS Preview Backend:**
   - Must run on an isolated preview host/subdomain (e.g., `https://preview-api.<domain>/api/v1/`) with valid public TLS certificate (required by iOS ATS).
   - Must use a dedicated disposable preview PostgreSQL database (`APP_ENV=staging`, `EMAIL_TRANSPORT=sandbox`, `STAGING_EMAIL_SANDBOX_MODE=file` or `memory`, no real SMTP relay, no real payment gateway).
   - Must be seeded exclusively with synthetic test data via `staging-bootstrap.js` plus dedicated preview Client and Coach test accounts (never real client PII, real phones/emails, or production credentials).
2. **Clear Preview App Identity (Non-Invasive):**
   - Once Gate 1 passes and a dedicated `codex/s17-owner-iphone-preview` branch is authorized, pass a compile-time preview flag (e.g., `--dart-define=APP_ENV_LABEL="Owner Preview"` and a preview `CFBundleDisplayName` / bundle ID suffix like `com.strengthstudio.strengthStudio.preview` if coexisting with future production installs) to render a subtle, persistent **`Strength Studio — Owner Preview`** banner without altering production configs.

---

## 5. Security Restrictions & Owner Testing Scope (B10)

### In Scope for Owner Overview Testing (Once Unblocked)
- Visual presentation, layout, typography, branding, and first impression
- Navigation clarity across Client (and optionally Coach) tabs
- Arabic (RTL) and English (LTR) readability, translations, and text overflow checks
- Basic happy-path user flows (login, dashboard overview, membership view, available sessions, booking request, session history, notifications, profile/logout)
- Confusing wording, missing actions, empty/loading states, and obvious UX bugs

### Explicitly Out of Scope for Owner Overview Testing
- Financial ledger math, refund reconciliation, or real payments
- Security penetration testing, permission enforcement, or database trigger integrity
- Concurrency/race conditions, backup/restore, or disaster recovery
- Formal 58-case S16 physical-device QA sign-off
- Production infrastructure, live email/SMS delivery, or App Store submission

---

## 6. Remaining Blockers

| # | Blocker | Owner / Responsible Party | Required Action |
|---|---|---|---|
| 1 | **Gate 1 Code Defects (`ADV-01`, `ADV-02`, `ADV-03`)** (+ recommended `ADV-04`–`ADV-10`) | Engineering | Implement remediation plan from `S17-WAVE-D-INDEPENDENT-ADVERSARIAL-REVIEW.md` §21, add regression tests, pass 5/5 hosted CI jobs, and pass re-review |
| 2 | **Isolated HTTPS Preview Backend** | Infrastructure / Authorized Operator | Provision isolated non-production HTTPS API + disposable PostgreSQL DB + synthetic test fixtures (`EMAIL_TRANSPORT=sandbox`) |
| 3 | **Apple Developer Account & App Store Connect** | Studio Owner / Account Holder | Active Apple Developer Program membership, finalized bundle ID, App Store Connect app record, and Internal TestFlight access |
| 4 | **macOS Signing & Archive Machine** | Authorized iOS Release Operator | Run `flutter build ipa` / Xcode Archive on macOS with Apple Distribution signing pointing to the isolated preview `API_BASE_URL` |
| 5 | **Owner Policy Decisions (`O-02`, `O-09`, `O-11`–`O-14`, `O-17`)** | Studio Owner | Required before staging/beta/production release gates (not blocking UI-only preview once Blocker #1–#4 clear) |

---

## 7. Final Readiness Verdict

**`NOT READY — BLOCKERS REMAIN`**

- Do **NOT** package or distribute `68ca2cde8997bbc8b80fdb7c7e3fb935fa95d228` to the studio owner's iPhone.
- Re-run Workstream B build preparation on a clean `codex/s17-owner-iphone-preview` branch only after `ADV-01`, `ADV-02`, and `ADV-03` are fixed, re-verified in CI, and an isolated HTTPS preview backend + Apple Developer signing workflow are ready.
