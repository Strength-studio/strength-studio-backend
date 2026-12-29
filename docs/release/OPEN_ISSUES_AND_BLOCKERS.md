# Strength Studio — Open Issues and Blockers

**Date:** 2026-12-30

## 1. Engineering Tasks
- **None (0 P0 / 0 P1 blockers remaining).** Minor P2 polish items (shared process-wide Argon2id semaphore, `IP_ONLY_PATHS` for `/auth/refresh` & `/auth/logout`, dedicated `schedule.cancel_own` permission name) are non-blocking and deferred post-launch.

## 2. Infrastructure / IT Administrator Blockers (`BLOCKED BY INFRASTRUCTURE`)
| Blocker | Affected Component | Required Action | Responsible Party | Blocks |
|---|---|---|---|---|
| Hostinger KVM1 SSH access | VPS (`Ubuntu 24.04.5 LTS`) | Provide SSH key access to KVM1 host | Owner / Infra Admin | Production Deployment |
| Production DNS & TLS | `infra/nginx/production.conf.template` | Point `api.<domain>` and `dashboard.<domain>` A-records to KVM1 IP and issue Let's Encrypt certs | Owner / Infra Admin | Production Deployment |
| Production `.env` & Backup Key Custody | `compose.production.yml`, `studio_backup.py` | Provision `/etc/strength-studio/.env.production` and off-VPS encrypted backup key custody | Owner / Infra Admin | Production Deployment |

## 3. External Provider Blockers (`BLOCKED BY EXTERNAL PROVIDER`)
| Blocker | Affected Component | Required Action | Responsible Party | Blocks |
|---|---|---|---|---|
| Live SMTP Provider (`SS-02`) | `SmtpEmailTransport` | Supply production `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` and run live delivery test | Owner | Production Deployment |
| Push Notification Provider | `apps/backend/src/notifications/push-boundary.ts` | Select FCM/APNs provider and supply credentials if push is required at launch (`PUSH_TRANSPORT=disabled` today) | Owner | Public Launch (if push required) |

## 4. Business-Owner Decisions (`BLOCKED BY OWNER DECISION`)
See `OWNER_DECISIONS_REQUIRED.md` for all 8 required business decisions (minimum session duration, no-show/cancel charging, direct vs approval client cancel, retention/erasure policy, push provider, SMTP credentials, notification schedules, plus `SS-11`/`SS-12`/`APP-12`/`APP-13`).

## 5. Physical-Device & Store Publication Blockers
| Blocker | Affected Component | Required Action | Responsible Party | Blocks |
|---|---|---|---|---|
| Android Release Keystore (`SS-14`) | `strength-studio-app-/android/key.properties` | Provision release keystore and build with `-PrequireReleaseSigning=true` | Owner | Public Launch |
| Apple Developer & TestFlight (`SS-14`) | `strength-studio-app-/ios/` | Configure Apple Team, provisioning profiles, signed IPA, and TestFlight | Owner | Public Launch |
| Physical iOS & Android QA | Live KVM1 + Mobile | Execute physical-device acceptance checklist on real devices | Owner / QA | Public Launch |
