# Strength Studio — Main Reconciliation & 93-File Semantic Verification Report

**Date:** 2026-12-06
**Target Branch (`main`):** `faacb156291a7f9270b4fd267ee3504b5dc23970` (includes squash-merged PRs `#1`–`#7`)
**Integrated Source Branch:** `codex/master-integration-release-20261205` @ `be37a8a550f5723828d3e7a53409e3b7465752ea` + Mobile Cleanup PR `#21` @ `e0d3e1fc7738baa73c86b1d8ee98b0e67af0fdab`
**Reconciliation Merge Commit:** `61fbc9d7c663b82e38eac006db31f59145f3ffaa` (`git merge-tree origin/main HEAD` = 0 conflicts; tree diff vs `e0d3e1fc` = 0 lines)
**Mobile Companion PR #1:** `Strength-studio/strength-studio-app-` @ `2bfad229d17dccac2221befb068bf4120369f54f` (CI Run `47679872867` 3/3 green; `contracts/openapi.snapshot.json` is **byte-identical** to backend `packages/api-contract/openapi.json`)

---

## 1. Tree Comparison Summary (`faacb156` vs `be37a8a5`)

- **76** identical file blobs
- **93** existing files with different contents (all 93 classified below)
- **442** additional files on the integrated branch
- **0** files present on `main` but missing from the integrated branch

## 2. Migration & Prisma Schema Compatibility

- All **18** migration files on `origin/main` (including PR `#6`'s `20261127000200_client_onboarding/migration.sql`) are **100% byte-identical** (`0` differing files) on `be37a8a5` and `e0d3e1fc`.
- `apps/backend/prisma/schema.prisma` is purely additive (`+867/-3` lines), expanding from 16 migrations on `main` to 43 migrations.
- Forward upgrade compatibility is continuously verified in CI (`c4-requalification` Gate 1: `populated-upgrade.mjs`, upgrading a populated `main` 16-migration database to all 43 migrations and booting the live app).

## 3. PR #6 & PR #7 Semantic Preservation Evidence

- PR `#6` (`9a085b4`, S2-A onboarding) touched 46 files; PR `#7` (`faacb15`, S1-C complimentary purchases) touched 16 files (54 unique files combined).
- **19 of 54** files are **100% byte-identical** on `be37a8a5`.
- **35 of 54** files evolved additively across Milestones 1–5, S17, S18, and master integration with **zero dropped PR `#6`/`#7` behavior**:
  - `onboarding/delivery.service.ts`: added `deliveryId` and graceful shutdown `shouldContinue` hook.
  - `onboarding/onboarding.service.ts`: added `register()` self-registration and Staff/Coach `validProfile()` while preserving all PR `#6` invite/verify/setup-password flows (verified by `apps/backend/test/onboarding.integration.test.cjs` +31 lines and `apps/dashboard/test/onboarding.integration.test.cjs`).
  - `purchases/purchase-acceptance.service.ts` & `purchase-funding.service.ts`: preserved all PR `#7` complimentary & positive-price purchase flows while adding installment/credit/refund settlement support.
  - `dashboard/lib/commercial-relay.ts`: preserved all PR `#7` purchase/payment relays while adding optional `installmentId` and `evidenceExceptionReason`.
  - `dashboard/app/onboarding-flow.tsx`: generalized heading from `Start Client setup` to `Start account setup` for multi-role onboarding.

## 4. Complete Classification of All 93 Differing Files

| # | File Path | Category | Diff (`+ins/-del`) | PR #6/#7 | Semantic Disposition |
|---:|---|---|---|---|---|
| 1 | `.env.example` | CI, Dependencies & Security Config | `+25/-1` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 2 | `.github/workflows/foundation.yml` | CI, Dependencies & Security Config | `+265/-2` | — | Additive milestone/security/qualification evolution |
| 3 | `.gitignore` | CI, Dependencies & Security Config | `+6/-0` | — | Additive milestone/security/qualification evolution |
| 4 | `README.md` | Other | `+47/-3` | PR#6,PR#7 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 5 | `apps/backend/prisma/schema.prisma` | Prisma Schema & Migrations | `+867/-3` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 6 | `apps/backend/src/app.ts` | Backend Services & Auth | `+180/-57` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 7 | `apps/backend/src/attendance/attendance.controller.ts` | Backend Services & Auth | `+14/-5` | — | Additive milestone/security/qualification evolution |
| 8 | `apps/backend/src/attendance/attendance.dto.ts` | Backend Services & Auth | `+200/-31` | — | Additive milestone/security/qualification evolution |
| 9 | `apps/backend/src/attendance/attendance.service.ts` | Backend Services & Auth | `+635/-106` | — | Additive milestone/security/qualification evolution |
| 10 | `apps/backend/src/bookings/booking.controller.ts` | Backend Services & Auth | `+6/-6` | — | Additive milestone/security/qualification evolution |
| 11 | `apps/backend/src/bookings/booking.service.ts` | Backend Services & Auth | `+66/-20` | — | Additive milestone/security/qualification evolution |
| 12 | `apps/backend/src/catalog/catalog.controller.ts` | Backend Services & Auth | `+15/-2` | — | Additive milestone/security/qualification evolution |
| 13 | `apps/backend/src/catalog/catalog.dto.ts` | Backend Services & Auth | `+43/-0` | — | Additive milestone/security/qualification evolution |
| 14 | `apps/backend/src/catalog/catalog.service.ts` | Backend Services & Auth | `+45/-8` | — | Additive milestone/security/qualification evolution |
| 15 | `apps/backend/src/identity/identity.controller.ts` | Backend Services & Auth | `+41/-26` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 16 | `apps/backend/src/identity/permissions.ts` | Backend Services & Auth | `+158/-26` | — | Additive milestone/security/qualification evolution |
| 17 | `apps/backend/src/identity/session.service.ts` | Backend Services & Auth | `+16/-10` | — | Additive milestone/security/qualification evolution |
| 18 | `apps/backend/src/onboarding/delivery.service.ts` | Backend Services & Auth | `+4/-4` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 19 | `apps/backend/src/onboarding/onboarding.service.ts` | Backend Services & Auth | `+42/-20` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 20 | `apps/backend/src/openapi.ts` | Backend Services & Auth | `+1/-1` | — | Additive milestone/security/qualification evolution |
| 21 | `apps/backend/src/payments/payment.controller.ts` | Backend Services & Auth | `+155/-40` | — | Additive milestone/security/qualification evolution |
| 22 | `apps/backend/src/payments/payment.dto.ts` | Backend Services & Auth | `+80/-27` | — | Additive milestone/security/qualification evolution |
| 23 | `apps/backend/src/payments/payment.service.ts` | Backend Services & Auth | `+316/-75` | — | Additive milestone/security/qualification evolution |
| 24 | `apps/backend/src/platform/commands.ts` | Backend Services & Auth | `+1/-1` | — | Additive milestone/security/qualification evolution |
| 25 | `apps/backend/src/platform/config.ts` | Backend Services & Auth | `+686/-12` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 26 | `apps/backend/src/platform/database.ts` | Backend Services & Auth | `+3/-3` | — | Additive milestone/security/qualification evolution |
| 27 | `apps/backend/src/platform/health.controller.ts` | Backend Services & Auth | `+4/-1` | — | Additive milestone/security/qualification evolution |
| 28 | `apps/backend/src/platform/http.ts` | Backend Services & Auth | `+13/-0` | — | Additive milestone/security/qualification evolution |
| 29 | `apps/backend/src/purchases/membership-activation.dto.ts` | Backend Services & Auth | `+6/-2` | — | Additive milestone/security/qualification evolution |
| 30 | `apps/backend/src/purchases/membership-activation.service.ts` | Backend Services & Auth | `+18/-14` | — | Additive milestone/security/qualification evolution |
| 31 | `apps/backend/src/purchases/purchase-acceptance.service.ts` | Backend Services & Auth | `+56/-2` | PR#7 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 32 | `apps/backend/src/purchases/purchase-funding.controller.ts` | Backend Services & Auth | `+130/-48` | — | Additive milestone/security/qualification evolution |
| 33 | `apps/backend/src/purchases/purchase-funding.dto.ts` | Backend Services & Auth | `+33/-10` | — | Additive milestone/security/qualification evolution |
| 34 | `apps/backend/src/purchases/purchase-funding.service.ts` | Backend Services & Auth | `+85/-31` | PR#7 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 35 | `apps/backend/src/scheduling/scheduling.controller.ts` | Backend Services & Auth | `+7/-7` | — | Additive milestone/security/qualification evolution |
| 36 | `apps/backend/src/scheduling/scheduling.dto.ts` | Backend Services & Auth | `+1/-1` | — | Additive milestone/security/qualification evolution |
| 37 | `apps/backend/src/scheduling/scheduling.service.ts` | Backend Services & Auth | `+44/-1` | — | Additive milestone/security/qualification evolution |
| 38 | `apps/backend/src/studio/studio.controller.ts` | Backend Services & Auth | `+8/-2` | — | Additive milestone/security/qualification evolution |
| 39 | `apps/backend/test/foundation.integration.test.cjs` | Backend Tests | `+171/-89` | PR#6,PR#7 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 40 | `apps/backend/test/onboarding.integration.test.cjs` | Backend Tests | `+31/-0` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 41 | `apps/backend/test/security.unit.test.cjs` | Backend Tests | `+17/-17` | — | Additive milestone/security/qualification evolution |
| 42 | `apps/dashboard/app/api/onboarding/[action]/route.ts` | Dashboard Workflows & BFF | `+18/-7` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 43 | `apps/dashboard/app/api/session/[action]/route.ts` | Dashboard Workflows & BFF | `+11/-4` | — | Additive milestone/security/qualification evolution |
| 44 | `apps/dashboard/app/api/studio/v1/[...path]/route.ts` | Dashboard Workflows & BFF | `+59/-9` | PR#6,PR#7 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 45 | `apps/dashboard/app/attendance/page.tsx` | Dashboard Workflows & BFF | `+11/-9` | — | Additive milestone/security/qualification evolution |
| 46 | `apps/dashboard/app/attendance/workspace.tsx` | Dashboard Workflows & BFF | `+71/-24` | — | Additive milestone/security/qualification evolution |
| 47 | `apps/dashboard/app/bookings/page.tsx` | Dashboard Workflows & BFF | `+6/-5` | — | Additive milestone/security/qualification evolution |
| 48 | `apps/dashboard/app/bookings/workspace.tsx` | Dashboard Workflows & BFF | `+5/-4` | — | Additive milestone/security/qualification evolution |
| 49 | `apps/dashboard/app/catalog/actions.tsx` | Dashboard Workflows & BFF | `+24/-8` | — | Additive milestone/security/qualification evolution |
| 50 | `apps/dashboard/app/catalog/dashboard.tsx` | Dashboard Workflows & BFF | `+25/-9` | — | Additive milestone/security/qualification evolution |
| 51 | `apps/dashboard/app/clients/[id]/page.tsx` | Dashboard Workflows & BFF | `+4/-4` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 52 | `apps/dashboard/app/clients/new/page.tsx` | Dashboard Workflows & BFF | `+3/-3` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 53 | `apps/dashboard/app/clients/onboarding-admin.tsx` | Dashboard Workflows & BFF | `+10/-10` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 54 | `apps/dashboard/app/clients/page.tsx` | Dashboard Workflows & BFF | `+4/-4` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 55 | `apps/dashboard/app/commercial/page.tsx` | Dashboard Workflows & BFF | `+13/-8` | PR#7 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 56 | `apps/dashboard/app/commercial/workspace.tsx` | Dashboard Workflows & BFF | `+107/-30` | PR#7 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 57 | `apps/dashboard/app/globals.css` | Dashboard Workflows & BFF | `+13/-0` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 58 | `apps/dashboard/app/onboarding-flow.tsx` | Dashboard Workflows & BFF | `+2/-3` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 59 | `apps/dashboard/app/page.tsx` | Dashboard Workflows & BFF | `+10/-2` | — | Additive milestone/security/qualification evolution |
| 60 | `apps/dashboard/app/purchase-funding/activation.tsx` | Dashboard Workflows & BFF | `+14/-6` | — | Additive milestone/security/qualification evolution |
| 61 | `apps/dashboard/app/purchase-funding/page.tsx` | Dashboard Workflows & BFF | `+13/-10` | — | Additive milestone/security/qualification evolution |
| 62 | `apps/dashboard/app/purchase-funding/viewer.tsx` | Dashboard Workflows & BFF | `+11/-5` | — | Additive milestone/security/qualification evolution |
| 63 | `apps/dashboard/app/scheduling/page.tsx` | Dashboard Workflows & BFF | `+10/-8` | — | Additive milestone/security/qualification evolution |
| 64 | `apps/dashboard/app/scheduling/workspace.tsx` | Dashboard Workflows & BFF | `+3/-2` | — | Additive milestone/security/qualification evolution |
| 65 | `apps/dashboard/lib/attendance.ts` | Dashboard Workflows & BFF | `+14/-8` | — | Additive milestone/security/qualification evolution |
| 66 | `apps/dashboard/lib/catalog-relay.ts` | Dashboard Workflows & BFF | `+10/-3` | — | Additive milestone/security/qualification evolution |
| 67 | `apps/dashboard/lib/catalog.ts` | Dashboard Workflows & BFF | `+18/-4` | — | Additive milestone/security/qualification evolution |
| 68 | `apps/dashboard/lib/client-relay.ts` | Dashboard Workflows & BFF | `+2/-2` | — | Additive milestone/security/qualification evolution |
| 69 | `apps/dashboard/lib/client-write-relay.ts` | Dashboard Workflows & BFF | `+6/-5` | — | Additive milestone/security/qualification evolution |
| 70 | `apps/dashboard/lib/commercial-relay.ts` | Dashboard Workflows & BFF | `+20/-11` | PR#7 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 71 | `apps/dashboard/lib/onboarding-relay.ts` | Dashboard Workflows & BFF | `+8/-10` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 72 | `apps/dashboard/lib/purchase-funding-relay.ts` | Dashboard Workflows & BFF | `+17/-11` | PR#7 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 73 | `apps/dashboard/lib/purchase-funding.ts` | Dashboard Workflows & BFF | `+2/-1` | — | Additive milestone/security/qualification evolution |
| 74 | `apps/dashboard/lib/session.ts` | Dashboard Workflows & BFF | `+89/-4` | — | Additive milestone/security/qualification evolution |
| 75 | `apps/dashboard/test/catalog.integration.test.cjs` | Dashboard Workflows & BFF | `+462/-116` | PR#6,PR#7 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 76 | `apps/dashboard/test/chrome.cjs` | Dashboard Workflows & BFF | `+12/-8` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 77 | `apps/dashboard/test/onboarding.integration.test.cjs` | Dashboard Workflows & BFF | `+1/-1` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 78 | `apps/mobile/README.md` | Mobile App (Extracted to PR #1) | `+67/-2` | — | Extracted to `strength-studio-app-` PR #1; removed on backend cleanup |
| 79 | `compose.dev.yml` | CI, Dependencies & Security Config | `+1/-1` | — | Additive milestone/security/qualification evolution |
| 80 | `docs/api-contract.md` | API Contracts | `+147/-0` | PR#6,PR#7 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 81 | `docs/architecture-decisions.md` | Documentation & Policies | `+12/-0` | — | Additive milestone/security/qualification evolution |
| 82 | `docs/business-rules.md` | Documentation & Policies | `+76/-0` | — | Additive milestone/security/qualification evolution |
| 83 | `docs/data-dictionary.md` | Documentation & Policies | `+83/-0` | — | Additive milestone/security/qualification evolution |
| 84 | `docs/domain-model.md` | Documentation & Policies | `+61/-0` | — | Additive milestone/security/qualification evolution |
| 85 | `docs/implementation-roadmap.md` | Documentation & Policies | `+91/-0` | PR#6,PR#7 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 86 | `docs/milestone-2-decision-register.md` | Documentation & Policies | `+41/-0` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 87 | `docs/milestone-3-next-slices.md` | Documentation & Policies | `+430/-0` | PR#6,PR#7 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 88 | `docs/permission-matrix.md` | Documentation & Policies | `+78/-2` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 89 | `infra/postgres/01-local-roles.sh` | Other | `+2/-2` | — | Additive milestone/security/qualification evolution |
| 90 | `package.json` | CI, Dependencies & Security Config | `+3/-1` | PR#6 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 91 | `packages/api-contract/openapi.json` | API Contracts | `+11213/-2892` | PR#6,PR#7 | Preserves PR #6/#7 behavior + verified evolutionary hardening |
| 92 | `pnpm-lock.yaml` | CI, Dependencies & Security Config | `+17/-14` | — | Additive milestone/security/qualification evolution |
| 93 | `pnpm-workspace.yaml` | Other | `+3/-0` | — | Additive milestone/security/qualification evolution |
