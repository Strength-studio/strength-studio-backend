# App Store preparation checklist

**Public distribution: BLOCKED. No submission, TestFlight build, account/device registration or signed IPA has been produced.** The studio owns Apple accounts, identifiers, listings and signing assets; the technical team uses delegated access only.

| Requirement | Current status / owner action |
|---|---|
| Build SDK/toolchain | Repository CI explicitly selects Xcode26.3 and gates SDK26+; the [final result and manifest](FINAL-READINESS-REPORT.md) record PASS for unsigned qualification. Apple minimum upload floor is separate from min iOS15 deployment target. |
| Developer Program / App Store Connect roles | BLOCKED — studio supplies membership and delegated access securely |
| Final Bundle ID/team and app record | BLOCKED — owner confirmation/registration; provisional project ID is not ownership evidence |
| Version/build/review scope | Pending owner release numbering and final accepted source/artifact hashes |
| Distribution certificate/profile/APNs capability | BLOCKED — owner-provided assets; no automatic provisioning |
| Signed archive / exported IPA | NOT_TESTED — unsigned compile/archive evidence is separate |
| Push | BLOCKED — provider deliberately unselected; mandatory first-release channel. Native SDK/token lifecycle, APNs, real delivery and preference acceptance are not passed. |
| SMTP | BLOCKED for real sender/inbox/bounce acceptance; local SMTP tests prove transport behavior only |
| Privacy declaration | Repository manifest corrected; owner must approve the actual identity, financial/purchase, fitness-session attendance, evidence/user-content and interaction map, processor disclosures, retention/deletion policy and SDK aggregate report |
| Privacy policy / support contact/URL | BLOCKED — studio-owned URLs/contact; Admin first contact, technical team escalation; no invented SLA |
| Account deletion | BLOCKED — Apple requires account-creating apps to offer in-app deletion initiation. In-app request initiation and Admin receipt acknowledgement now exist. Actual erasure remains disabled: define retention/identity/evidence treatment and implement/accept processing before claiming compliance; acknowledgement or account disablement is insufficient. [Apple guideline](https://developer.apple.com/app-store/review/guidelines/). |
| Reviewer access/instructions | Owner supplies synthetic review accounts, credentials through approved secure review channel and instructions for Client/Coach/commission/evidence/push flows; no customer accounts |
| Screenshots, descriptions, age rating and localization | Owner-approved EN/AR screenshots on supported sizes, final icon/name and actual feature descriptions |
| Commerce declarations | Describe real in-person studio services/manual payments accurately; no gateway or automated commission engine is claimed. Owner/reviewer classification remains an explicit store input. |
| Export compliance | Review actual standard TLS/secure-storage behavior and current plist declaration with owner before submission; do not fabricate answers or certificates |
| Accessibility / files / privacy / EN-AR-RTL | NOT_TESTED on physical devices; use the device acceptance matrix |
| Production origin / KVM1 | BLOCKED — final domain/TLS and separately authorized deployment/provider commissioning; CI origin is invalid for distribution |
| Upload/TestFlight/App Store approval | NOT_TESTED and not authorized by this assignment |

After repository qualification and all external gates, a separately authorized publisher reviews the signed artifact/entitlements, native dependency/privacy report, device/provider acceptance and store answers. A completed checklist describes evidence; it never grants merge, deployment or publication authorization.
