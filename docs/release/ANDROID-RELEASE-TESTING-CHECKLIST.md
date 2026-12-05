# Android release testing checklist

Repository status: CI builds/analyzes/tests Flutter, release web, debug APK, R8-shrunk unsigned release APK and unsigned AAB. Qualification verifies source/lock/artifact hashes, provisional ID/min24/target36 from APK metadata, unsigned release/debug signing states, APK zipalign -P16 and 64-bit ELF LOAD alignment in APK/AAB. Final exact-source results belong in FINAL-READINESS-REPORT.md. No physical Android acceptance, Play test track, owner signing or provider delivery has occurred.

| Test area | Repository coverage | Physical/provider acceptance |
|---|---|---|
| Install/launch/icon/splash/responsive layout | Native build and widget tests | NOT_TESTED on API24/modern devices and density/theme sizes |
| Registration/verify/recovery | Native request flow, backend/BFF browser email-completion handoff | NOT_TESTED real mailbox/browser return/sign-in; no Android verified App Link intent filter |
| Client purchase/membership/payment/booking | Backend contract/security and Flutter interactions | NOT_TESTED complete real-device authorized journey |
| Cancellation/request/approval/charging | Policy snapshot/idempotency/verification integration tests | NOT_TESTED real UI with owner-configured values |
| Coach attendance and commissions | Widgets/API plus own-Coach isolation/backend manual partial/full payment | NOT_TESTED real device/resume; no Staff/other-Coach access |
| Dispute/evidence/PDF | Private access/digest tests, file_selector/share_plus compiled | NOT_TESTED native picker cancel, large/rejected file, PDF share/open/cancel; no broad media permission |
| Secure token persistence/logout/revocation | Flutter concurrency/session tests; OS secure-storage dependency; backup disabled | NOT_TESTED process death/reboot/key invalidation/biometric changes/device restore |
| Arabic/RTL/accessibility | EN/AR localized widgets/semantics | NOT_TESTED screen reader/text scale/keyboard/numeric input in release on device |
| Offline/server timeout/retry | Saved idempotent command and safe refresh/resume tests | NOT_TESTED airplane mode, background/resume, lost acknowledgement across physical interruption |
| Upgrade | API/schema compatibility and stable secure-storage key scheme | NOT_TESTED signed old-to-new install with same ID/cert and increasing versionCode; never uninstall as an upgrade test |
| Release optimization | R8/resources enabled; native build check | NOT_TESTED installed release crash/obfuscation behavior; preserve mapping/symbols privately |
| 16 KiB compatibility | Static 64-bit ELF + APK ZIP alignment | NOT_TESTED boot/run on 16 KiB emulator/device; alignment is not runtime acceptance |
| In-app/email notifications | Backend outbox/inbox/retry/SMTP sandbox tests | NOT_TESTED real SMTP inbox/bounce/rate failure |
| Native push | Disabled provider boundary; enrollment rejected | BLOCKED provider unselected; no FCM/service/POST_NOTIFICATIONS permission; foreground/background/terminated/token refresh/revoke acceptance required after selection |
| Account deletion | Request, status and Admin acknowledgement tests | BLOCKED actual erasure/retention policy, processor and outside-app deletion URL |

Future authorized operator must record source, public API, signing certificate fingerprint, versionCode, device/model/OS/page size, locale, step/result, redacted evidence and defect for each case. Test Client and Coach isolation with separate synthetic identities; exercise Staff/Admin-only denial. No customer data in screenshots or reviewer fixtures. Do not mark NOT_TESTED rows passed based on CI.

Primary references: [Flutter Android deployment](https://docs.flutter.dev/deployment/android), [Android 16 KiB support](https://developer.android.com/guide/practices/page-sizes), [zipalign](https://developer.android.com/tools/zipalign), [Play target API](https://developer.android.com/google/play/requirements/target-sdk).
