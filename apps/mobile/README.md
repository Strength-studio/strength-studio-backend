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

Current independent evidence is in the [M4 implementation report](../../docs/milestone-4-implementation-report.md):
analysis clean, 68 API/widget/layout tests passing and main/preview web release
compiles passing. Final exact-head hosted Android debug, unsigned iOS simulator and
backend/dashboard regression results are maintained in [Draft #11](https://github.com/Strength-studio/strength-studio-backend/pull/11).
Physical Android/iOS, hardware storage and manual accessibility acceptance remain
pending approved devices and a nonproduction API. No native release, signing,
deployment or store submission is claimed.

Primary package/setup documentation: [HTTP](https://pub.dev/packages/http),
[secure storage](https://pub.dev/packages/flutter_secure_storage),
[Flutter CI setup](https://github.com/subosito/flutter-action).

Coach scope: assigned schedule windows and pagination, current Client assignments,
minimal assigned/served roster, ATTENDED submission and immutable history, exact
returned-reason acknowledgement/reaffirmation and own inbox. Coach navigation has no
Client finance/Membership or Admin decision controls.

M4 S12–S15 implement the official identity, shared adaptive navigation, supported
Client/Coach journeys and cross-app reliability. Device-only UI language persists
separately from inbox locale and refresh credentials; pushed routes translate live.
Request drafts remain in memory behind final review and require explicit discard;
ambiguous command retry retains the same body/key. Safe session-end and incomplete
sign-out messages do not imply hardware acceptance.

S16 device-independent QA and release preparation is ready. Start with the
[58-case handoff](../../docs/milestone-4/qa/s16-qa-handoff.md),
[device/infrastructure inventory and local/staging API networking procedure](../../docs/milestone-4/qa/s16-environment-and-networking.md),
and [release/identity/signing/privacy preparation](../../docs/milestone-4/qa/s16-release-preparation.md).
All manual device rows are pending; no SDK/emulator or system configuration was
installed. Native launcher/splash resources remain provisional; official review
candidates are prepared. See also the [design system](../../docs/milestone-4/design-system.md)
and [synthetic visual preview](tool/README.md). Full M4 acceptance remains pending
its explicit environment, platform, review and prior-milestone gates.
