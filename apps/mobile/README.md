# Strength Studio mobile

Flutter 3.50.1 / Dart 3.14.0 Client and Coach application. Backend contracts and
permissions remain authoritative. Access tokens stay in memory; refresh credentials
use `flutter_secure_storage`, scoped to the configured API. Rotation is single-flight
and consumption is persisted before sending; ambiguous refresh requires sign-in.
Late responses are fenced after logout/account change. Ambiguous commands retain
their original body and key for explicit retry. No money/eligibility/entitlement
calculation is duplicated in the app.

```sh
flutter pub get --enforce-lockfile
flutter analyze
flutter test
flutter run --dart-define=API_BASE_URL=https://your-studio-api.example/api/v1/
flutter build web --release --dart-define=API_BASE_URL=https://your-studio-api.example/api/v1/
```

Configure the actual approved HTTPS API at build time; there is no default server.
Debug builds allow loopback/emulator HTTP only. Android release networking is enabled,
secure storage is excluded from backup, and release signing is deliberately unconfigured.
The generated bundle identifiers are development identifiers, not owner-approved store
identities. Keep signing keys and credentials outside the repository. No registration
or real email delivery is enabled. Recovery requests use the existing enumeration-safe
API and do not claim a message was delivered. Arabic/English and RTL are supported.
The web build is a compiler verification target; serve the API under the approved
origin/proxy or configure a reviewed web CORS policy before browser deployment.

Client scope: own Membership/ledger pagination and used/remaining sessions; own
bookings and explicit exact-Membership requests; separate cancellation/rescheduling
requests; own installment/payment/credit/refund history and unapplied refund requests;
own inbox, read/unread and locale preference preserving the existing email choice.
TIME Memberships show no numerical session allowance. Admin review is required for
booking changes; waitlists and holds are absent.

Local evidence is in the program report. Analysis and all 20 API/widget tests pass;
web release compile passes. Prepared CI Android debug and unsigned iOS simulator
compiles passed at the Client checkpoint; final Coach-integrated builds run in CI.
Local Linux lacks Android SDK/Xcode. Real-device, secure-storage integration and
owner release acceptance remain separate from compiler/widget checks. No native
release, deployment or store submission is claimed.

Primary package/setup documentation: [HTTP](https://pub.dev/packages/http),
[secure storage](https://pub.dev/packages/flutter_secure_storage),
[Flutter CI setup](https://github.com/subosito/flutter-action).

Coach scope: assigned schedule windows and pagination, current Client assignments,
minimal assigned/served roster, ATTENDED submission and immutable history, exact
returned-reason acknowledgement/reaffirmation and own inbox. Coach navigation has no
Client finance/Membership or Admin decision controls. Twenty API/widget cases now
pass; account changes clear pushed routes and lifecycle concealment covers overlays.
Initial prepared CI Android debug and unsigned iOS simulator builds passed for the
Client checkpoint; the final Coach-integrated native builds are rerun in CI.

M4 S12 adds the supplied official identity, centralized theme/components and shared
Client/Coach adaptive navigation. See the [M4 report](../../docs/milestone-4-implementation-report.md),
[design system](../../docs/milestone-4/design-system.md) and [synthetic visual preview](tool/README.md).
S13/S14 journey redesign and S16 physical-device/release acceptance remain separate.
