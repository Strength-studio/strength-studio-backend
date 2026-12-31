# Strength Studio — Repository Integration & PR Status

**Date:** 2027-01-01

## 1. Backend & Dashboard (`Strength-studio/strength-studio-backend`)

- **Local Worktree:** `/home/kraken/Programming/Projects/Strength Studio Release`
- **Default Branch (`main`):** `cf01766ed5bde9729bc625c5476f51348f490e2f` (local `main` fast-forwarded to `origin/main`).
- **PR #25:** **MERGED** (`3ce1cb6d2a9f747c4cf8133fd034885fda89ba87` → `main` via merge commit `cf01766ed5bde9729bc625c5476f51348f490e2f`).
  - Pre-merge CI: 6/6 GREEN (Push [#53039399696](https://github.com/Strength-studio/strength-studio-backend/actions/runs/53039399696), PR [#53039406844](https://github.com/Strength-studio/strength-studio-backend/actions/runs/53039406844)).
  - Post-merge `main` CI: Run [#53048400252](https://github.com/Strength-studio/strength-studio-backend/actions/runs/53048400252) on `cf01766e` — **3/3 GREEN** (`verify`, `c4-requalification`, `staging-assets`).
- **Open PRs:** **0** (all historical PRs `#8`–`#25` are merged or closed).
- **Branch Protection:** `main` currently has no GitHub branch protection rules configured (HTTP 404 on `/branches/main/protection`). Recommended post-launch: enable required status checks (`verify`, `c4-requalification`, `staging-assets`) on `main`.
- **Pending Documentation Branch (Local Only):** `docs/release-closure-handover` (branched from `cf01766e`, awaiting owner authorization to push and open a docs-only PR).

## 2. Mobile (`Strength-studio/strength-studio-app-`)

- **Local Directory:** `/home/kraken/Programming/Projects/Strength Studio Mobile`
- **Default Branch (`main`):** `7f2995269c9279fd78d5df2f0b8fa024f28ec0d2` (clean working tree, synchronized with `origin/main`).
- **Open PRs:** **0**
- **CI Status (3/3 GREEN):** Run [#52651489295](https://github.com/Strength-studio/strength-studio-app-/actions/runs/52651489295) (`analyze-test-contract`, `android-build`, `ios-compile`).

## 3. Cross-Repository Contract Parity

- **Backend OpenAPI:** `packages/api-contract/openapi.json`
- **Mobile OpenAPI Snapshot:** `api-contract/openapi.json`
- **SHA-256:** `53081959a0f3e7a86cefcb28579f67d020d001e8dae0f92e15d91d06a318e6ca` (**BYTE-IDENTICAL**).
