# Initial authoritative baseline — 2026-12-05

## Repository inventory

One GitHub organization repository was returned: [Strength-studio/strength-studio-backend](https://github.com/Strength-studio/strength-studio-backend). The local directories are20 linked historical worktrees, not separate applications/repositories; a21st isolated worktree was created for this assignment. Live `main` remains `1fb9c220a4f234f3eb21d87019376b95b7635c7a`. See [complete branches/worktrees](REPOSITORY-INVENTORY.txt). Original historical checkout contains untracked handover/review documents. Only S18 contains tracked local modifications (six files); all other pre-existing worktrees are clean. No stash, reset, clean, discarded change or worktree overwrite is used.

The actual backend is **NestJS11/TypeScript**, with Prisma6/PostgreSQL17. The dashboard is Next.js16/React19. Flutter3.50.1/Dart3.14 provides a single role-scoped Client/Coach application. No `.sln`, `.csproj` or ASP.NET source exists in the inspected tree. The assignment's ASP.NET wording contradicts executable evidence; its explicit instruction to retain actual architecture governs. No backend rewrite is proposed.

## Pull request inventory

[PR register](PR-INTEGRATION-REGISTER.md) records all15 open drafts6–20, exact bases/heads, review/comment state, CI and dispositions. All are ancestors of S18, including6/7 through their real merge into8. No additional open PR was returned; merged1–5 are historical. None was merged, closed, converted, retargeted or otherwise changed.

## Qualified versus unqualified source

- Independently qualified E3: `072e9a6475ddc5502d6095d71c2cb42441875e45`; exact-head five-job Actions runs [47318944312](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47318944312) and [47318954220](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47318954220), all successful on fresh lookup.
- Latest qualified published S18: `afd825f1ffc2282b934e93d3c41c5e07b3971c5c`; exact-head five-job [push47445421912](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47445421912) and [PR47445428989](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47445428989), all successful on fresh lookup. The prior attestation reports536 full-suite tests (45 backend units,279 PG integrations,100 Dashboard,98 Flutter,14 Python), distinct from builds and backup/migration rehearsals. These are historical hosted results, not a new execution.
- Six-file December5 continuation is **not hosted-qualified and not committed**. Exact binary diff is captured privately before integration; SHA256 `8ade909f30d81b0d4f9b015c74520a5ea4a684323decbacce739ac09fa9901a4`. It changes attendance-policy service/tests, Dashboard policy UI/tests, API guide and acceptance register. Prior local logs still show326 backend,101 Dashboard,21 final policy cases, all passing with no skips. Those logs are supplementary and will not replace qualification of the integration commit.
- New branch `codex/master-integration-release-20261205` starts at the verified S18 SHA. Initial report precedes application changes. New integration, native, commission, push and KVM1 work remains NOT_TESTED until actual results are recorded.

## Implementation by component

| Component | Existing implementation / evidence | Outstanding reconciliation |
|---|---|---|
| Backend / API | NestJS modular monolith,159 generated HTTP operations; current identity, catalog, commercial, finance, memberships, attendance/policy, notifications, operations services. | Manual commissions, session-type editing/description, expanded approved Staff grants, push transport/token lifecycle. |
| Database | Prisma and36 forward migrations; restricted runtime roles, SQL constraints/triggers/locks, immutable audit/ledger, schema-aware readiness. | New feature migrations must preserve historical checksums, data and restore ACLs. |
| Admin Dashboard | Finite BFF, Secure HttpOnly cookies, CSRF/current-actor fences, operational domain UIs, attendance policy/configuration/disputes/evidence. | Commission UI, session-type editing, current grant navigation, explicit local setup changes to integrate. |
| Client Flutter | Authentication, profile/finance/memberships, booking/requests, attendance history/disputes, native private file selection/share, preferences/inbox, EN/AR/RTL. | Push lifecycle; signing/provider/device acceptance; verify registration/recovery browser-to-native limits. |
| Coach Flutter | Own assignments, schedule/roster, attendance submit/correct/withdraw, bounded Client visibility, inbox, EN/AR/RTL. | Own read-only commission financial profile is absent. |
| Authentication / authorization | Argon2id, rotating refresh/replay revocation, secure mobile persistence, current authorization, granular seven-effective-Staff-grant set, actor/CSRF and object scope tests. | Latest commission scope explicitly supersedes prior all-Coach denial. Staff permission coverage needs action-by-action reconciliation; no implicit Staff authority. |
| Payments / memberships | Manual purchase/receipts, allocations, installment/credit/correction/refund reconciliation, explicit activation/lifecycle, immutable terms and integer entitlements. | Preserve all money, renewal and historical invariants; no online payment gateway is claimed. |
| Booking / attendance | Approved v1 outcomes/timing, Staff verification, exceptions, controlled batches, corrections, disputes/evidence, immutable snapshots and deferred debit. | Local unconfigured-charge and FIFO fixes; session-type management completeness. |
| Notifications | Durable inbox/outbox, encrypted proof delivery, bounded worker, real SMTP/TLS fixture coverage, preferences and paused Push/SMS. | Mandatory push missing; SMS now optional. External SMTP/Push commissioning and consent remain owner/provider inputs. |
| Backup / restore | AES-GCM encrypted PostgreSQL backups, authenticated manifests, restore parity/ACL/hash/proof sanitation, interruption/fault tests. | Extend parity and sanitation to new commission/push sources; off-host destination/key custody/real restore remain external. |
| Deployment | Production/staging Dockerfiles/Compose/nginx/systemd, migrator/bootstrap, readiness, KVM1 ops package with CI-only rehearsals. | Split/refresh required runbooks, complete environment reference, resource estimates and compatibility for final schema; no actual KVM1 access. |
| iOS / Android | CI simulator and no-codesign iOS release; Android debug/unsigned release, lint/R8; icons/privacy/secure-storage guards. | Apple/Google assets, native push, device/file/RTL acceptance, archives/store checklists. Successful compile is not signing or distribution acceptance. |

## Automated test ownership

Backend source owns12 `*.unit.test.cjs` files and17 PostgreSQL/API integration files under `apps/backend/test`; Dashboard owns7 real HTTP/Chrome integration files under `apps/dashboard/test`; mobile owns9 Dart test files under `apps/mobile/test`. Python backup tests belong to `infra/backup/test_studio_backup.py`. `scripts/qualification` owns populated upgrade, encrypted staging/production-scope restore, Compose install/restart and runtime fault/secret-leak gates. `.github/workflows/foundation.yml` owns five required jobs (verify, staging-assets, C4, mobile, ios-compile). No deployment job exists. Full file inventory is discoverable in the respective directories; source-file count is not test-case count.

## Defects, conflicts and missing requirements

1. No new textual integration conflict: all pending PR heads are already incorporated. Preserve6–20 as drafts and avoid replay.
2. Six local continuation files need explicit integration and exact-commit qualification.
3. Approved manual commissions and Coach own financial profile are absent. Historical commission denial tests must be revised only for the new scoped API; Staff/Client/other-Coach confidentiality remains mandatory.
4. Push is absent and now launch-required. SMS is optional and cannot block first release. Provider account/selection/configuration and real delivery remain externally dependent.
5. Session types support create/archive, scheduling duration settings and per-type minimum policy; description and editing are absent. No hardcoded type catalog is acceptable.
6. Effective Staff grants are intentionally narrower than the assignment's approval areas; record action-level gaps and implement approved delegation without widening commission access.
7. iOS signed archive/IPA, APNs, physical-device testing and store acceptance have not been evidenced. Linux cannot execute Xcode. Native CI must qualify exact new source.
8. Host resource values are assumptions/ceilings, not KVM1 measurements; production TLS/mail/offsite backups/signing/support contacts/retention remain external. No live infrastructure is touched.

## Recommended order

First preserve the verified S18 ancestry and apply only the captured local continuation in the isolated branch; qualify the exact integrated commit. Then finish repository-side iOS/push work and document signing/device limitations. Reconcile session types, granular Staff permissions and manual commissions across API/DB/BFF/mobile with forward migrations and isolation tests. Refresh KVM1 architecture/env/resource/migration/backup/rollback/security package against that implementation. Complete Android release checks, then perform final cross-platform full-suite/native/migration/restore/security qualification and publish exact-source evidence. External requirements stay explicit and do not halt independent repository work.
