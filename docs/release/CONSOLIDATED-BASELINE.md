# Consolidated baseline

This is the historical Stage One record. Current consolidated source, full qualification and launch blockers are in [FINAL-READINESS-REPORT.md](FINAL-READINESS-REPORT.md);later approved commissions, account lifecycle and43-migration release work supersede earlier scope exclusions.

Starting verified source: `afd825f1ffc2282b934e93d3c41c5e07b3971c5c` (S18). New branch: `codex/master-integration-release-20261205`; [initial baseline](INITIAL-BASELINE-REPORT.md), [PR register](PR-INTEGRATION-REGISTER.md), [integration strategy](INTEGRATION-STRATEGY.md). This start includes every open PR6–20 head by ancestry and36 migrations.

Integrated candidate: `57dd00f589cc9448af6ad9c0f25dc157daca1745`, with all PR6–20 ancestry and the local continuation committed. Consolidation/regression status is **PASS_WITH_EXTERNAL_DEPENDENCIES**; Android build qualification is **BLOCKED** by repeated Maven Central429 responses. Four hosted jobs passed, including iOS compile; the five-job gate is not passed. See [actual results](INTEGRATION-RESULTS.md). Do not substitute earlier S18/E3 CI or local uncommitted evidence for the new commit. Manual commissions and operational push remain missing under the current release assignment; release go/no-go is BLOCKED until engineering and external gates are evidenced. Existing PRs stay OPEN/Draft/unmerged.


## Latest qualified consolidated engineering source

**`d0b123802ef07c76e72719b206590dc83c46b4cf` — PASS**, [five-job run47527956111](https://github.com/Strength-studio/strength-studio-backend/actions/runs/47527956111). This source preserves all pending PR6–20 ancestry, the six-file local continuation and bounded Gradle download retry/cache support. See the results register for543 distinct tests and native/migration/restore evidence. The preceding57dd00f attempt remains historical failed-download evidence. No production/device/provider/store acceptance or PR merge is implied. Later repository changes are unqualified until their own exact-source checks pass.
