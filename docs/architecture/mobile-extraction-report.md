# Mobile Repository Extraction Report (`strength-studio-backend` -> `strength-studio-app-`)

## 1. Extraction Metadata

- **Source Repository:** `Strength-studio/strength-studio-backend`
- **Source Branch & Commit SHA:** `codex/master-integration-release-20261205` @ `be37a8a550f5723828d3e7a53409e3b7465752ea` (qualified code commit `361bd96` — 5/5 green CI)
- **Destination Repository:** `Strength-studio/strength-studio-app-`
- **Destination Branch:** `codex/initial-mobile-repository-extraction` (branched from `origin/main` @ `a3c28a7`)
- **History Preservation Method:** `git subtree split --prefix=apps/mobile` (`9706c18be4fd360f102c14ed2f09642a600c01d5`), preserving all **31 original mobile commits** with original authors, timestamps, and commit messages, merged onto `origin/main` (`150b5d6`), followed by independent CI/contract/docs setup (`9ef2c2a`) and lint polish (`2bfad229d17dccac2221befb068bf4120369f54f`).
- **Independent Destination CI Evidence:** Run [`47679872867`](https://github.com/Strength-studio/strength-studio-app-/actions/runs/47679872867) on `2bfad229d17dccac2221befb068bf4120369f54f` — **3/3 jobs green** (`analyze-test-contract`: success, `android-build`: success, `ios-compile`: success).

## 2. File Classification & Inventory

### Extracted to `strength-studio-app-` & Removed from Backend Cleanup Branch
1. **Flutter Application Source, Tests, Assets & Native Configs (106 files):** Complete `apps/mobile/` subtree (`lib/`, `test/`, `android/`, `ios/`, `assets/`, `tool/`, `web/`, `pubspec.yaml`, `pubspec.lock`, `analysis_options.yaml`, `.metadata`, `.gitignore`, `README.md`).
2. **Mobile CI & Release Qualification Scripts (9 files):**
   - `scripts/ci/android_build.py`, `scripts/ci/test_android_build.py`
   - `scripts/release/ios_toolchain.py`, `scripts/release/mobile_readiness.py`, `scripts/release/package_android_qualification.py`, `scripts/release/package_ios_qualification.py`, `scripts/release/test_ios_toolchain.py`, `scripts/release/test_mobile_readiness.py`, `scripts/release/test_package_android_qualification.py`
3. **Mobile CI Jobs Removed from `.github/workflows/foundation.yml`:** `mobile` and `ios-compile` jobs (now owned by `strength-studio-app-/.github/workflows/mobile-ci.yml`).

### Intentionally Retained in `strength-studio-backend`
- `packages/api-contract/openapi.json` (authoritative backend OpenAPI contract; exported as versioned snapshot into `strength-studio-app-/contracts/openapi.snapshot.json`).
- `apps/backend/` & `apps/dashboard/` (all NestJS APIs, Prisma schema/migrations, Dashboard BFF/UI, backend unit/integration tests including mobile-consumed endpoints).
- `apps/backend/test/privacy-schema-fixture.cjs`, `docs/privacy/*`, `scripts/privacy/*` (backend data privacy & retention schema).
- `compose.*.yml`, `infra/`, `scripts/ops/`, `scripts/qualification/` (infrastructure, staging/production packaging, encrypted backup/restore, qualification gates).
- Historical qualification/milestone reports (`docs/qualification/*`, `docs/milestone-*`, `docs/release/*`) preserved for historical provenance while active mobile QA checklists are now maintained in `strength-studio-app-/docs/qa/`.

## 3. Cross-Repository Integration Order

1. Review & merge `Strength-studio/strength-studio-app-` Draft PR (`codex/initial-mobile-repository-extraction` -> `main`).
2. Review & integrate the backend cleanup branch (`codex/audit-pr-readiness-and-extract-mobile`) together with the reconciled backend release baseline into `Strength-studio/strength-studio-backend` `main`.
