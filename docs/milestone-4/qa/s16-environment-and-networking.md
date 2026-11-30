# S16 environment inventory and nonproduction networking

30 November 2026. Owner confirmed no approved nonproduction API or connected Android/
iOS acceptance devices. Proceed with all independent preparation; leave device/iOS
acceptance pending. No SDK, emulator, AVD, packages, kernel/group settings, firewall,
production service or system configuration was installed/changed by this inspection.

## Read-only Ubuntu preflight

Latest sample: 30 November 2026, 20:04 UTC; free memory/disk are time-dependent.
Private raw evidence: `/home/kraken/strength-studio-m4-s16-20261130/logs/ubuntu-preflight.log`.

| Item | Observed result | Interpretation |
|---|---|---|
| OS / architecture | Ubuntu 24.04.3 LTS / x86_64 | Compatible architecture for the Linux emulator tooling |
| CPU virtualization flag | vmx/svm present | Hardware feature visible; not proof an AVD boots |
| `/dev/kvm` | Present, current user read/write access | Acceleration is a plausible option; emulator `-accel-check` still not run |
| Memory at inspection | 7.4 GiB total; 1.7 GiB available | Resource-constrained; software compilation already uses substantial memory |
| Swap at inspection | 8.0 GiB total; 7.0 GiB used | Avoid assuming an additional emulator will perform acceptably |
| Free workspace disk | About 176 GiB | Enough apparent space; actual SDK/image requirements still need review |
| Java | OpenJDK 21.0.13.1 | Present; current CI validates Java 17 for native builds; do not change alternatives automatically |
| adb/emulator/avdmanager/sdkmanager | Not on PATH; known SDK directories absent | No local Android device/emulator execution was possible |
| ANDROID_HOME / ANDROID_SDK_ROOT | Not configured | No configured SDK |
| Physical devices / test API | None approved/configured, per owner | External acceptance dependency |
| iOS | Linux host; no Xcode or approved iOS device | Native physical iOS testing requires a separate Mac/device environment |

A local **command-line** Android emulator can plausibly be prepared because x86_64
virtualization and KVM access are visible. This has not been installed, launched or
performance-tested. Google's published combined Android Studio + Emulator minimum is
16 GB RAM, above this host's physical memory. A standalone/headless setup avoids IDE
overhead but is not proven viable here; assess resources and a small dedicated AVD
or use another approved test host/physical device. See [Linux requirements](https://developer.android.com/studio/install)
and [KVM/acceleration checks](https://developer.android.com/studio/run/emulator-acceleration).

Separate approval is required before any local installation/configuration. Proposed
inventory: approved JDK/SDK command-line tools, platform-tools/adb, emulator, one reviewed
x86_64 system image and AVD, sufficient RAM/headroom, and accepted SDK licenses. Run
`emulator -accel-check` only after tooling is approved/installed. Kernel modules, BIOS,
KVM permissions/groups and system services were not changed. Do not blindly install
Android Studio or change system Java to solve this preparation task.

## Project toolchain and identity inventory

- Flutter 3.50.1 / Dart 3.14; dependency lock enforced. No new M4 package dependency.
- The pinned Flutter Gradle extension resolves compileSdk/targetSdk **36**, minSdk **24**,
  NDK **28.2.13676358**. Repository Gradle wrapper **9.5.0**, Java source/target **17**.
- Existing provisional Android namespace/application ID:
  `com.strengthstudio.strength_studio`.
- Existing provisional iOS bundle ID: `com.strengthstudio.strengthStudio`; project
  deployment target **iOS 15.0**. These are not approved store identities.
- Current version `1.0.0+1`; final naming/build-number policy and identity ownership
  require owner confirmation before release preparation is accepted.
- Current CI compiles Android debug and unsigned iOS simulator outputs; neither is
  physical-device, iOS keychain, signing or store acceptance.

## Required acceptance infrastructure

1. Named approved nonproduction API URL/operator with the current reviewed schema and
   API contracts; no production database, credentials, payment or email transport.
2. Isolated disposable QA database, source-preserving fixture/provisioning plan and
   private test accounts: Client A/B, Coach A/B and an Admin test coordinator.
3. Privacy-safe SESSION/TIME, concurrent and inactive Memberships, Bookings/changes,
   installments/receipts/credit/refunds, inbox and attendance/return/revision fixtures.
4. Approved internal-test API harness for capture and in-app dispatch scenarios.
   `attendanceCaptureForTesting`/`notificationsForTesting` are factory test options,
   not public environment switches. Normal `main.ts` leaves capture/delivery gated.
   Do not invent a mobile bypass or enable production delivery. Mark gated scenarios
   pending until the dedicated test harness is supplied.
5. Android test phone(s) covering the supported minimum/current APIs and small/large
   screens, USB/debugging access, platform-tools and optionally an approved emulator.
6. Separate Mac/Xcode + iOS simulator and physical iPhone/iPad environment. Physical
   development signing/team/device authorization is separate from unsigned CI compile;
   store signing/submission remain unauthorized.
7. Approved network-fault facility for response loss after commit and refresh ambiguity,
   private evidence capture/storage and named acceptance reviewer. Mock transport tests
   cover logic only, not real radio/TLS/platform behavior.

## Configuration contract (verified source and tests)

`lib/main.dart` reads compile-time `API_BASE_URL` with **no default server** and passes
`kDebugMode` to StudioApi. The base must be absolute, end in `/api/v1/`, and contain
no credentials, query or fragment. HTTPS is required; debug-only HTTP is restricted
to `localhost`, `127.0.0.1` and `10.0.2.2`. Release builds reject that HTTP exception.
Authenticated relative paths remain under the configured API prefix. Refresh storage
keys are scoped to that base; UI language has a separate nonsecret preference.

URL configuration is not proof that a server is approved/nonproduction. The test
coordinator must verify the exact hostname/environment before any sign-in. Never put
passwords/tokens/keys in Dart defines: compiled configuration is readable. Login uses
separately supplied test accounts through the app. No URL or credential is hardcoded
to make an unavailable environment appear operational.

After approval, from `apps/mobile`, choose **one** target and explicit test device:

```sh
# Set these to the approved nonproduction URL and dedicated test-device identifier.
# Values below are placeholders, not an available API or a connected device.
STUDIO_QA_API_URL='https://approved-qa.example.invalid/api/v1/'
STUDIO_QA_DEVICE='approved-test-device-id'
flutter pub get --enforce-lockfile
flutter analyze
flutter test
flutter run --debug -t lib/main.dart -d "$STUDIO_QA_DEVICE" --dart-define=API_BASE_URL="$STUDIO_QA_API_URL"
```

Do not use `tool/preview.dart` for backend/device acceptance: it deliberately uses
synthetic MockClient responses and memory credentials. Native test runs must use
`lib/main.dart`. Do not install over a production app/profile; use a dedicated test
device/profile and approved QA identity. Do not uninstall existing apps or erase data
as part of these steps without separate authorization.

## Running against a local development API

Provisioning is a prerequisite, not an action performed in this continuation. A
maintainer must verify a dedicated loopback test database and private QA config before
migrations or fixture creation. Do not point commands at the existing shared database.
The legacy `seed:local` script targets `/strength_studio` and creates only Admin; it is
**not** a Client/Coach disposable-QA bootstrap. Use reviewed isolated fixture patterns
from the integration suite, with test-only flags where approved. No shared database
or production migration is authorized by this procedure.

Once the approved isolated API/fixtures exist, start the current backend using its
private QA environment (repository root; config file kept outside Git):

```sh
pnpm install --frozen-lockfile
node --env-file=/private/path/studio-qa.env apps/backend/node_modules/prisma/build/index.js generate --schema apps/backend/prisma/schema.prisma
pnpm --filter @strength-studio/backend build
node --env-file=/private/path/studio-qa.env apps/backend/dist/main.js
```

The API defaults to `API_HOST=127.0.0.1`; use an approved local port (examples below:
3000). Confirm its startup log reports loopback and the intended port. A fixture-built
capture test instance uses its approved harness entry point instead of normal main;
normal main remains useful for proving the closed-gate UX. Backend start does not
create accounts or enable capture/email automatically.

### Android emulator on the same host

The emulator's `localhost` means the emulator itself. Use host loopback alias
`http://10.0.2.2:3000/api/v1/` **in debug mode only** after the approved AVD is ready:

```sh
flutter run --debug -t lib/main.dart -d "$STUDIO_QA_DEVICE" --dart-define=API_BASE_URL=http://10.0.2.2:3000/api/v1/
```

This alias is documented by [Android emulator networking](https://developer.android.com/studio/run/emulator-networking-address).
If the API is inside Docker/another VM, first ensure its approved test port is privately
forwarded to this emulator host's loopback. Do not expose the API/database to all
interfaces, change firewall rules or assume an unrelated VM's loopback is reachable.

### Approved Android USB device

After device authorization and SDK approval, reverse only the intended API port:

```sh
adb -s "$STUDIO_QA_DEVICE" reverse tcp:3000 tcp:3000
flutter run --debug -t lib/main.dart -d "$STUDIO_QA_DEVICE" --dart-define=API_BASE_URL=http://127.0.0.1:3000/api/v1/
# Remove only this test forwarding when finished.
adb -s "$STUDIO_QA_DEVICE" reverse --remove tcp:3000
```

No forwarding was run in this workspace. For a device on another host/network, prefer
an approved HTTPS staging endpoint or reviewed private development tunnel. Arbitrary
LAN-IP HTTP is intentionally rejected by the app; do not weaken the allowlist. Keep
TLS validation intact; do not use certificate-accept-all overrides.

### iOS / staging

iOS testing requires its separate approved Mac/device environment. Android's 10.0.2.2
alias is not an iOS networking recipe. Use approved HTTPS staging or a reviewed HTTPS
local development path accessible from that Mac/device. Host loopback on another
machine does not address this Ubuntu API. Keep ATS/TLS controls; do not enable global
arbitrary cleartext loads. Physical iOS install/signing is an external authorization
and toolchain dependency, not achieved by the unsigned simulator compile.

Native bearer requests do not require browser CORS changes. Flutter Web is currently
a compiler/visual verification target; real browser/API QA needs a reviewed same-origin
proxy/origin policy and separate storage acceptance. Do not broaden CORS to `*` to make
a test page work.
