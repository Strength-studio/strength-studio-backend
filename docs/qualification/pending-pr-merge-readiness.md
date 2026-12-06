# Strength Studio — Pending PR Merge-Readiness Audit (`strength-studio-backend`)

**Audit Date:** 2026-12-06
**Default Branch (`main`):** `faacb156291a7f9270b4fd267ee3504b5dc23970` (includes merged PRs `#1`–`#7`; PR `#6` `9a085b4` and PR `#7` `faacb15` were squash-merged onto `main` after PR `#8` branched from `1fb9c220a4`).
**Latest Integrated Branch (no open PR):** `codex/master-integration-release-20261205` @ `be37a8a550f5723828d3e7a53409e3b7465752ea` (qualified code commit `361bd96` — 5/5 green CI; preceded by `43a3f15ddcf2a85363a4dcb6ae80db890c76c9cc` — 5/5 green CI; 20 commits ahead of PR `#20`).
**Authorization Boundary:** Engineering assessment only. Zero PRs merged, approved, converted, closed, rebased, or modified.

## 1. Stacked Dependency Graph & Root Cause of Conflicts

```text
main (faacb156: PR #5 -> squash #6 S2-A -> squash #7 S1-C)
  ^-- [DIVERGED at 1fb9c220 (PR #5): 19–28 textual conflicts with main]
  |
  +-- PR #8  (e1bd6b48 -> main)                       [BLOCKED_BY_CONFLICT — 19 conflicts vs main]
       +-- PR #9  (c2cfab84 -> #8)                    [BLOCKED_BY_DEPENDENCY — in #20 & master-integration]
            +-- PR #10 (5ba3e8cc -> #9)               [BLOCKED_BY_DEPENDENCY — in #20 & master-integration]
                 +-- PR #11 (d091c306 -> #10)         [BLOCKED_BY_DEPENDENCY — in #20 & master-integration]
                      +-- PR #12 (fdd1f2fe -> #11)    [BLOCKED_BY_DEPENDENCY — in #20 & master-integration]
                           +-- PR #13 (d546467d -> #12) [BLOCKED_BY_DEPENDENCY]
                                +-- PR #14 (3bbcd091 -> #13) [BLOCKED_BY_DEPENDENCY]
                                     +-- PR #15 (3699cd8b -> #14) [BLOCKED_BY_DEPENDENCY]
                                          +-- PR #16 (68ca2cde -> #15) [BLOCKED_BY_DEPENDENCY]
                                               +-- PR #17 (cf6103e1 -> #16) [BLOCKED_BY_DEPENDENCY]
                                                    +-- PR #18 (041fca0f -> #17) [BLOCKED_BY_DEPENDENCY]
                                                         +-- PR #19 (072e9a64 -> #18) [BLOCKED_BY_DEPENDENCY]
                                                              +-- PR #20 (afd825f1 -> #19) [BLOCKED_BY_DEPENDENCY]
                                                                   +-- codex/master-integration-release-20261205 (be37a8a5, +20 commits, NO open PR)
```

### Semantic Conflict Analysis (`origin/main` vs. PR `#8`–`#20` / `master-integration`)

- `git merge-base origin/main origin/codex/milestone1-business-operations-20261129` = `1fb9c220a4` (PR `#5`).
- `origin/main` advanced by 2 squash-merge commits: `9a085b4` (PR `#6`, S2-A onboarding) and `faacb15` (PR `#7`, S1-C complimentary purchases).
- PR `#8` (`e1bd6b48`) had already incorporated the earlier S2-A and S1-C branches before `#6`/`#7` were squash-merged into `main`, causing 19 `add/add` and `content` merge conflicts when simulating `git merge-tree origin/main e1bd6b48` (growing to 28 conflicts at PR `#20` / `master-integration`).
- **Zero files on `origin/main` are missing from `codex/master-integration-release-20261205`** (`comm -23` on full file trees = 0 files). All S2-A and S1-C functionality is semantically present and further hardened in `#8`–`#20` and `codex/master-integration-release-20261205`.
- **Therefore:** Merging PR `#8`–`#20` one-by-one into `main` is blocked by the diverged base on `#8` and would also omit the 20 newer qualification/security commits on `codex/master-integration-release-20261205` (`be37a8a5`).

## 2. Complete Open PR Inventory & Classification

| PR | Branch -> Base | Draft | Head SHA (Exact) | Commits / Files | vs Base (Behind/Ahead) | Merge vs Target / vs `main` | CI on Exact Head SHA | Reviews / Unresolved | Classification |
|---|---|---|---|---|---|---|---|---|---|
| [#8](https://github.com/Strength-studio/strength-studio-backend/pull/8) | `codex/milestone1-business-operations-20261129` -> `main` | Draft | `e1bd6b48a5` | 5 / 108 (+16538/-2640) | `2/5` | CONFLICT (19) / CONFLICT (19) | verify:success | 0 / 0 | `BLOCKED_BY_CONFLICT` |
| [#9](https://github.com/Strength-studio/strength-studio-backend/pull/9) | `codex/milestone-2-integrity-20261129` -> `codex/milestone1-business-operations-20261129` | Draft | `c2cfab8438` | 5 / 79 (+17912/-2786) | `0/5` | CLEAN / CONFLICT (19) | verify:success | 0 / 0 | `BLOCKED_BY_DEPENDENCY` |
| [#10](https://github.com/Strength-studio/strength-studio-backend/pull/10) | `codex/milestone-3-platform-20261129` -> `codex/milestone-2-integrity-20261129` | Draft | `5ba3e8cce1` | 8 / 140 (+11490/-18) | `0/8` | CLEAN / CONFLICT (20) | ios-compile:success, verify:success, mobile:success | 0 / 0 | `BLOCKED_BY_DEPENDENCY` |
| [#11](https://github.com/Strength-studio/strength-studio-backend/pull/11) | `codex/milestone-4-mobile-foundation-20261130` -> `codex/milestone-3-platform-20261129` | Draft | `d091c306f0` | 12 / 61 (+6802/-1159) | `0/12` | CLEAN / CONFLICT (20) | verify:success, mobile:success, ios-compile:success | 0 / 0 | `BLOCKED_BY_DEPENDENCY` |
| [#12](https://github.com/Strength-studio/strength-studio-backend/pull/12) | `codex/m5-s17a-effect-advisory-20261201` -> `codex/milestone-4-mobile-foundation-20261130` | Draft | `fdd1f2fe5b` | 1 / 4 (+158/-4) | `0/1` | CLEAN / CONFLICT (20) | mobile:success, ios-compile:success, verify:success | 0 / 0 | `BLOCKED_BY_DEPENDENCY` |
| [#13](https://github.com/Strength-studio/strength-studio-backend/pull/13) | `codex/s17-c1-mobile-contract-auth` -> `codex/m5-s17a-effect-advisory-20261201` | Draft | `d546467d44` | 3 / 14 (+936/-34) | `0/3` | CLEAN / CONFLICT (20) | verify:success, mobile:success, ios-compile:success | 0 / 0 | `BLOCKED_BY_DEPENDENCY` |
| [#14](https://github.com/Strength-studio/strength-studio-backend/pull/14) | `codex/s17-c2-staging-runtime-delivery` -> `codex/s17-c1-mobile-contract-auth` | Draft | `3bbcd0918e` | 4 / 13 (+2334/-98) | `0/4` | CLEAN / CONFLICT (21) | ios-compile:success, mobile:success, verify:success | 0 / 0 | `BLOCKED_BY_DEPENDENCY` |
| [#15](https://github.com/Strength-studio/strength-studio-backend/pull/15) | `codex/s17-c3-staging-bootstrap-deployment` -> `codex/s17-c2-staging-runtime-delivery` | Draft | `3699cd8b2c` | 8 / 38 (+3230/-137) | `0/8` | CLEAN / CONFLICT (22) | mobile:success, ios-compile:success, staging-assets:success, verify:success | 0 / 0 | `BLOCKED_BY_DEPENDENCY` |
| [#16](https://github.com/Strength-studio/strength-studio-backend/pull/16) | `codex/s17-wave-d-unified-remediation` -> `codex/s17-c3-staging-bootstrap-deployment` | Draft | `68ca2cde89` | 18 / 72 (+5030/-451) | `0/18` | CLEAN / CONFLICT (23) | ios-compile:success, c4-requalification:success, mobile:success, verify:success, staging-assets:success | 0 / 0 | `BLOCKED_BY_DEPENDENCY` |
| [#17](https://github.com/Strength-studio/strength-studio-backend/pull/17) | `codex/s17-wave-e-adversarial-remediation` -> `codex/s17-wave-d-unified-remediation` | Draft | `cf6103e1b6` | 6 / 43 (+2520/-135) | `0/6` | CLEAN / CONFLICT (23) | c4-requalification:success, staging-assets:success, ios-compile:success, verify:success, mobile:success | 0 / 0 | `BLOCKED_BY_DEPENDENCY` |
| [#18](https://github.com/Strength-studio/strength-studio-backend/pull/18) | `codex/s17-wave-e2-remediation` -> `codex/s17-wave-e-adversarial-remediation` | Draft | `041fca0fd8` | 6 / 25 (+2322/-159) | `0/6` | CLEAN / CONFLICT (23) | ios-compile:success, c4-requalification:success, mobile:success, verify:success, staging-assets:success | 0 / 0 | `BLOCKED_BY_DEPENDENCY` |
| [#19](https://github.com/Strength-studio/strength-studio-backend/pull/19) | `codex/s17-wave-e3-review-remediation` -> `codex/s17-wave-e2-remediation` | Draft | `072e9a6475` | 3 / 62 (+1584/-278) | `0/3` | CLEAN / CONFLICT (27) | ios-compile:success, mobile:success, verify:success, staging-assets:success, c4-requalification:success | 0 / 0 | `BLOCKED_BY_DEPENDENCY` |
| [#20](https://github.com/Strength-studio/strength-studio-backend/pull/20) | `codex/s18-launch-candidate-readiness` -> `codex/s17-wave-e3-review-remediation` | Draft | `afd825f1ff` | 6 / 114 (+13476/-478) | `0/6` | CLEAN / CONFLICT (28) | staging-assets:success, verify:success, mobile:success, c4-requalification:success, ios-compile:success | 0 / 0 | `BLOCKED_BY_DEPENDENCY` |

> **Note on PRs `#6` and `#7`:** Both were already squash-merged into `main` (`9a085b4` and `faacb15`) and are closed. No other open PRs exist in `strength-studio-backend`.

## 3. Technical, Business-Rule & Security Assessment

- **CI Integrity:** All 13 open PRs (`#8`–`#20`) have 100% green CI check-runs on their exact current `headRefOid`. However, PRs `#8`–`#15` ran earlier workflow definitions prior to the `c4-requalification` (DB upgrade, encrypted backup/restore, Docker Compose fault injection) and KVM1 production Compose gates added in `#16`–`#20`.
- **Review & Governance:** All 13 PRs are `Draft` with 0 formal owner approvals and 0 unresolved inline review threads.
- **Business Rules & Security:** Verified through `#20` (`afd825f1`) and `codex/master-integration-release-20261205` (`361bd96` / `be37a8a5`): Admin-only activation, Admin-only attendance verification before entitlement deduction, append-only financial/entitlement/audit ledgers, least-privilege Staff grants, Coach client/financial isolation, private manual commissions + own Coach read-only financial profile (`9ad359f`), PostgreSQL password-out-of-argv hardening (`43a3f15`), and privacy retention inventory/preservation gates (`361bd96`).
- **Supersession:** Every commit in PRs `#8`–`#19` is an ancestor of PR `#20` (`afd825f1`), and every commit in PRs `#8`–`#20` is an ancestor of `codex/master-integration-release-20261205` (`be37a8a5`). Merging `#8`–`#19` individually would be redundant and still leave `main` behind `#20` and `master-integration`.

## 4. Recommended Merge Order (Owner Decision Required)

1. **Do NOT merge PRs `#8`–`#20` individually in their current state** (PR `#8` has 19 conflicts against `main`, and `#9`–`#20` are stacked on `#8`).
2. **Preferred single-integration path:** Rebase or merge-reconcile `origin/main` (`faacb156`) cleanly into a single consolidated integration PR (incorporating `codex/master-integration-release-20261205` @ `be37a8a5` + the mobile-extraction cleanup PR `codex/audit-pr-readiness-and-extract-mobile`), verify 100% green CI against `main`, obtain owner approval, merge once into `main`, and then close superseded Draft PRs `#8`–`#20` with provenance links.
3. **Cross-repository order:** Merge the mobile repository extraction PR in `strength-studio-app-` (`codex/initial-mobile-repository-extraction` -> `main`) **before** merging the backend mobile-removal PR (`codex/audit-pr-readiness-and-extract-mobile`) so the Flutter app is never absent from both `main` branches.
