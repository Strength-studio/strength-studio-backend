# Integration results — Stage One

This is the historical Stage One record. Current consolidated source, full qualification and launch blockers are in [FINAL-READINESS-REPORT.md](FINAL-READINESS-REPORT.md);later approved commissions, account lifecycle and43-migration release work supersede earlier scope exclusions.

Status: **PASS_WITH_EXTERNAL_DEPENDENCIES** for source consolidation and completed regressions; **BLOCKED** for Android build qualification after two Maven Central HTTP429 dependency-download failures. The five-job release gate is not passed. Repository/PR inventory is complete and the valid work is consolidated without replaying already incorporated PRs.

- Verified published start: `afd825f1ffc2282b934e93d3c41c5e07b3971c5c`.
- Inventory/strategy commit: `060fd76`.
- Local continuation integration commit: `77af903` (six files,317 additions/25 removals); original S18 binary diff remains unchanged, SHA256 `8ade909f30d81b0d4f9b015c74520a5ea4a684323decbacce739ac09fa9901a4`.
- Every PR head6–20 remains an ancestor of the integration branch. Existing PRs remain OPEN/Draft, unmerged, untargeted and unmodified. No duplicate migrations or conflicting older implementations were replayed.
- Local continuation now resides in a traceable forward commit: explicit initial setup choices, per-type minimum loading across all pages, unconfigured charging guard including cancellation snapshots, FIFO dispute listing and scoped cursors, regression tests and acceptance evidence.
- Original historical/untracked files and all20 pre-existing worktrees are preserved. No production, server, DNS, store, signing or real-device action occurred.

## Exact integrated candidate and evidence

Candidate `57dd00f589cc9448af6ad9c0f25dc157daca1745`; [hosted run47526286755](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47526286755), with failed attempt1 retained and a same-source mobile-only retry in attempt2. Four jobs passed: verify, staging-assets, C4 requalification, ios-compile. Mobile failed in both attempts while resolving Kotlin artifacts after Maven Central returned429, before Android compilation. No dependency/version downgrade, lint suppression, signing relaxation or third-party mirror was used. Provider/network failure is not a successful Android build and is not counted as a source defect.

| Evidence | Status | Actual result |
|---|---|---|
| Backend units | PASS |45/45, zero failures/skips |
| PostgreSQL/API integration | PASS |281/281, zero failures/skips |
| Dashboard HTTP/Chrome | PASS |101/101, zero failures/skips; production build passed |
| Python backup units | PASS |14/14 |
| Flutter analysis/tests/web | PASS |No analysis issues;98/98 tests; web release compiled |
| iOS simulator / device target | PASS |Simulator debug and device-target release compiled without signing on macOS; not an archive/IPA/device/store claim |
| OpenAPI | PASS |Generated snapshot has no drift |
| Populated migration | PASS |16→36 with live app startup |
| Encrypted restore | PASS |Staging and synthetic production scope, manifest/tamper/parity/ACL/hash/session-proof sanitation/live boot |
| Compose/runtime security | PASS |Synthetic install/migrate/bootstrap/HTTPS/restart, DB/backend faults and no secret leaks |
| Android debug/release | BLOCKED |Dependency resolution429 in both attempts; release step not executed |
| Physical devices/provider/live KVM1 | NOT_TESTED |No authorization/assets/provider selected; no live operations |

Distinct full-suite test count is539 (45+281+101+14+98); rerun duplicates are excluded. This does not pass the Android gate. Local verification separately passed45 backend units,14 Python tests,98 Flutter tests, clean analysis, both application builds and Flutter web. The earlier complete326/101 local continuation evidence is historical, not a new local integration run.

No code integration conflict remains. The remaining foundational qualification issue is an external artifact download block; keep it open while independent repository-side iOS/business preparation proceeds. Prepare a documented dependency cache, retain failure evidence, and retry native builds on the final source once the service permits downloads. Manual commissions, expanded requirements and disabled push preparation remain later ordered work, not silently represented as delivered features.


## Final Stage One qualification

**PASS** for the consolidated engineering baseline `d0b123802ef07c76e72719b206590dc83c46b4cf`. [Run47527956111](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47527956111) completed successfully with all five jobs: verify, mobile, ios-compile, staging-assets, C4 requalification. Android debug and unsigned release now compiled with original lint/R8 checks intact. The forward CI change adds Gradle dependency caching and a bounded three-attempt wrapper that retries only an explicit Gradle HTTP429 artifact-download failure; compile failures are not retried and exhausted downloads remain nonzero. Four unit tests verify those outcomes. This success does not prove that caching caused the remote service to permit requests; earlier rate-limit failures remain recorded.

Exact-head application suites passed45 backend units,281 PostgreSQL integrations,101 Dashboard HTTP/Chrome,98 Flutter and14 Python backup tests; the new CI wrapper adds4 separate Python tests. **543 distinct full-suite tests** in this run, with no failed/skipped required tests. Builds, restore/upgrade/Compose rehearsals and repeated runs are not extra test cases. Flutter analysis, OpenAPI drift, Android debug/release, iOS simulator/device-target no-codesign builds, populated16→36 upgrade and isolated encrypted restore/runtime/security gates passed.

All original PRs remain unmerged drafts; no PR was created for the integration branch. This is the completed Stage One baseline only. Later iOS/business/deployment changes require their own final-source qualification. Signing, physical devices, real provider delivery and live KVM1 remain outside this engineering pass. Public release is still BLOCKED by current commission/push/store/owner requirements, not authorized by CI.
