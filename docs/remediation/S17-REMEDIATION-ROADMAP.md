# Strength Studio — S17 Remediation Roadmap

- **Baseline Candidate SHA:** `fdd1f2fe5b51daa15bcb54b78d544ad50c2f31af`
- **Authoritative Qualification Report:** `docs/qualification/M5-S17-B-INTEGRATION-QUALIFICATION.md`
- **Tracker:** `docs/remediation/S17-REMEDIATION-TRACKER.md`

---

## Program Structure & Execution Sequence

| Order | Slice | Priority | Findings Covered | Core Objective | Hard Dependencies | Gate Impact |
|---|---|---|---|---|---|---|
| 1 | **S17-C1** | **P0 (Staging Blocker)** | `F-01`, `F-05`, Auth `F-19` | Fix Mobile-Backend timestamp contract (`ScheduleWindowDto` + `formatApiInstant`), expired-JWT mobile logout revocation with cryptographic session-ownership binding, `_refreshEpoch` cleanup, post-login `/me` rollback, async credential fencing, and `followRedirects: false`. | None | Unblocks live Mobile <-> Backend contract & session security |
| 2 | **S17-C2** | **P0 (Staging Blocker)** | `F-02` | Explicit staging-safe runtime workflow toggles (keeping safe prod defaults), bounded notification/delivery worker loop with clean shutdown, and allowlisted sandbox SMTP adapter. | `S17-C1` | Unblocks staging onboarding, recovery, attendance & inbox E2E |
| 3 | **S17-C3** | **P0 (Staging Blocker)** | `F-03`, Partial `F-15`, `F-20.5`, `F-20.9` | Non-prod idempotent staging bootstrap, Express `trust proxy` + BFF per-actor rate-limit isolation, startup fail-fast config validation, Dashboard `next.config` security headers, BFF method cleanup, Nginx/systemd/Docker templates, and staging-safe backup script. | `S17-C2` | Unblocks safe isolated staging deployment |
| 4 | **S17-C4** | **P0 (Staging Gate)** | `F-04` | Integrated candidate qualification across stacked PRs #8–#12 + S17-C1..C3 with zero-skip live PG17 migrations, 230+ backend, 76+ Dashboard Chrome, 68+ Flutter, OpenAPI, audit, and encrypted restore rehearsal. | `S17-C1`..`S17-C3`, PG17/Flutter/Chrome CI/host, PR review | **M6 Isolated Staging Gate** |
| 5 | **S17-D1** | **P1 (Pre-Beta)** | `F-06`, `F-07`, `F-14`, `F-18` | Coherent Booking -> Attendance -> Entitlement -> Membership lifecycle integrity (block post-verify cancel, prevent stranded queues, historical verification eligibility, commitment-aware adjustments, `ACTIVE` client check, target session validation, orphaned change cleanup, `SCHEDULED` termination). | `S17-C4`, **O-09** owner approval for `F-07`/`F-14` | Pre-Beta Domain Integrity |
| 6 | **S17-D2** | **P1 (Pre-Beta)** | `F-08`, `F-09`, `F-11`, `F-20.1` | Remove exclusive `FOR UPDATE` from read-only finance GETs, restore `RefundResolution.state` in BFF, reconcile `FinanceService.detail()` settlement lines, and implement approved package renewal cardinality. | `S17-C4`, **O-17/KH-07** owner approval for `F-11` | Pre-Beta Financial Integrity |
| 7 | **S17-D3** | **P1 (Pre-Beta)** | `F-10`, `F-12`, `F-17`, `F-20.10` | Unblock delegated Staff `payment.record` & `payment.correction.request` navigation in Dashboard, reject 11 phantom Staff grants, enforce `X-Studio-Actor` on legacy BFF writes, revoke prior session on account switch, and add Staff/Coach password recovery. | `S17-C4`, **O-02** owner approval for `F-12` | Pre-Beta Access & RBAC Integrity |
| 8 | **S17-D4** | **P1 (Pre-Beta)** | `F-13`, `F-20.2`, `F-20.3`, `F-20.7`, `F-20.8` | Deduplicate compound booking-change notifications, stop `NOTIFICATION_PAUSED` pollution when `emailEnabled=false`, fix `complete()` disabled-user classification, migrate 5 feeds from UUIDv4 to chronological cursor ordering, fix Riyadh TZ in Notifications UI. | `S17-C2` | Pre-Beta Notification & Feed Reliability |
| 9 | **S17-D5** | **P1 (Pre-Beta)** | `F-15` (full), backup parts of `F-21` | Full O-12 off-VPS encrypted backup, key custody/rotation runbook, manifest MAC verification in retention, memory-verified GCM decryption, post-restore session revocation & outbox suppression runbook, timed restore drill. | `S17-C3`, **O-12** owner decisions | Pre-Beta Disaster Recovery |
| 10 | **S17-D6** | **P2 (Pre-Beta)** | `F-16` | Narrow `studio_api` UPDATE privileges on 4 Foundation tables, `staff_profile` role trigger, fix `notification_outbox` CHECKs & UPDATE guard, guard `guard_correction_source()` cast, add 8 missing FK indexes, reconcile `schema.prisma` drift. | `S17-C4` | Pre-Beta DB Hardening |
| 11 | **S17-D7** | **P2 (Pre-Beta)** | Remaining `F-19`, mobile `F-20.8` | Offline cold-start review, Android `FLAG_SECURE`, iOS `SceneDelegate` blur & `CFBundleLocalizations`, resume `/me` check, ~14 localized error strings, and execution of 58-case S16 physical Android & iOS QA checklist. | `S17-C1`, live staging API, Android/iOS hardware | Pre-Beta Mobile QA |
| 12 | **S17-D8** | **P3 (Polish)** | `F-21`, `F-20.4`, `F-20.6` | Deduplicate `HA-UI-01`, type 54 untyped OpenAPI 2xx responses, Coach RTL chevron, client login/refund-cap validation, `logoutWithRefresh` `consumedAt` check, SQL `search_path`/`REVOKE PUBLIC`, dead retry cleanup, `/studio-settings` reconciliation. | `S17-C4` | Beta Polish & Hygiene |

---

## Branch & PR Convention

- Every slice uses a dedicated branch off its predecessor (starting from `fdd1f2fe5b51daa15bcb54b78d544ad50c2f31af`), never rewriting history and never modifying PRs #8–#12 in place.
- Branches: `codex/s17-c1-mobile-contract-auth`, `codex/s17-c2-staging-runtime-delivery`, `codex/s17-c3-staging-bootstrap-proxy`, `codex/s17-c4-integrated-qualification`, `codex/s17-d1-...` through `codex/s17-d8-...`.
- No PR is merged and no deployment/VPS action is taken without explicit authorization.
