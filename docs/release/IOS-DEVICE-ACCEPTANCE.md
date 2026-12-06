# iOS physical-device acceptance

Status: **NOT_TESTED** for all rows below. No owner device was registered, installed or controlled. The [58-case S16 matrix](../milestone-4/qa/s16-qa-handoff.md) remains applicable; do not add overlapping rows to automated test totals.

An authorized operator must record source SHA, artifact hash, signing identity public fingerprint, Bundle ID/version/build, device/OS/screen size, approved nonproduction API/TLS, locale and synthetic account. Never use customer data or store raw refresh/proof/device tokens in evidence. Screenshots must redact account/evidence content. Studio Admin is first support contact; escalate technical defects to the technical team without inventing a response deadline.

| Case | Physical assertion | Status |
|---|---|---|
| IOS01 | Fresh install/login and correct API identity; invalid/untrusted TLS rejected | NOT_TESTED |
| IOS02 | English/Arabic/RTL on compact and larger iPhone screens; long text, dates, amounts and dialogs | NOT_TESTED |
| IOS03 | Registration, email proof, password setup and browser/native return match the implemented flow | NOT_TESTED |
| IOS04 | Enumeration-safe recovery, changed password, revoked old sessions and used-proof rejection | NOT_TESTED |
| IOS05 | Offline cold start retains only permitted credentials and offers recovery without stale data | NOT_TESTED |
| IOS06 | Background/resume refresh and `/me` revalidation; privacy blur hides app-switcher content | NOT_TESTED |
| IOS07 | Logout/reinstall/Keychain sentinel; no earlier account appears after account switch | NOT_TESTED |
| IOS08 | Client profile/membership/package/ledger and TIME allowance semantics | NOT_TESTED |
| IOS09 | Booking, direct/request cancellation, pending/rejected CONFIRMED state and explicit policy | NOT_TESTED |
| IOS10 | Coach own assignments, schedule pagination and participant scope; another Coach inaccessible | NOT_TESTED |
| IOS11 | Four attendance outcomes, actual times, reasons, late/returned/withdrawal flows in EN/AR | NOT_TESTED |
| IOS12 | Verification/history reflects integer entitlement effects and preserves original corrections | NOT_TESTED |
| IOS13 | Independent FIFO disputes, deadlines, public explanations and no internal notes | NOT_TESTED |
| IOS14 | System image/PDF selection, upload type/5 MiB/five-file rejection, cancellation and retry | NOT_TESTED |
| IOS15 | Authenticated private image/PDF download, iPad share anchor if supported, open/save/share and account switch while picker/share sheet is open | NOT_TESTED |
| IOS16 | Own-Coach commission distribution/partial/full/reversed payment history and notes; read-only UI and cross-Coach denial | NOT_TESTED |
| IOS17 | Inbox/unread/preferences independent of history; mandatory versus optional categories | NOT_TESTED |
| IOS18 | Disabled push boundary requests no OS permission, stores no device token and reports unavailable honestly | NOT_TESTED |
| IOS19 | After provider selection only: permission allow/deny, APNs token readiness, refresh/invalidation, logout/account switch and multi-device delivery | NOT_TESTED |
| IOS20 | After provider selection only: foreground/background/terminated taps, safe scoped destinations, retry/invalid-token evidence, opt-out and provider acceptance versus device receipt | NOT_TESTED |
| IOS21 | Actual external onboarding/recovery/notification email receipt and bounce behavior | NOT_TESTED |
| IOS22 | Account-deletion initiation and approved retention handling; access disablement must not be presented as completed deletion | NOT_TESTED |
| IOS23 | Signed upgrade from prior approved version preserves safe account state and does not duplicate commands | NOT_TESTED |
| IOS24 | Accessibility focus, larger text, VoiceOver labels and keyboard/error recovery | NOT_TESTED |

Record each executed result as PASS/FAIL/BLOCKED with actual observed evidence and defect reference. Blocked provider/signing/policy rows stay BLOCKED; a simulator build cannot convert these rows to PASS. Repeat affected cases after a fix and retain prior failures. Do not publish or register a physical device as part of this document's preparation.
