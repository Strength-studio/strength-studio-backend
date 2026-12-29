# Strength Studio — Final Test Evidence

**Date:** 2026-12-30

## 1. Authoritative Integrated `main` CI Runs

| Repository | Branch | Exact Commit SHA | Workflow Run | Result |
|---|---|---|---|---|
| `Strength-studio/strength-studio-backend` | `main` | `4a42cf94c943283f8fc739425d5fb0f513cf87f4` | [Run #51205700473](https://github.com/Strength-studio/strength-studio-backend/actions/runs/51205700473) | **PASS (3/3 GREEN)** (`verify`, `c4-requalification`, `staging-assets`) |
| `Strength-studio/strength-studio-app-` | `main` | `c261c87a23550cf0ee1ccd8d53a348114237d748` | [Run #51205841271](https://github.com/Strength-studio/strength-studio-app-/actions/runs/51205841271) | **PASS (3/3 GREEN)** (`analyze-test-contract`, `android-build`, `ios-compile`) |

## 2. Detailed Verification Summary
- **Backend Unit & Integration Tests:** `47/47` unit tests + full PostgreSQL 17 integration suite (`pnpm verify`) — **PASS (0 failures, 0 skipped)**.
- **Database Migrations:** Populated upgrade from `main` baseline to all **44 additive migrations** (including `#44 20261223000000_coach_cancel_own_decision_guard`) + live app boot — **PASS**.
- **Dashboard:** Production build + HTTP & Chrome browser regression tests — **PASS**.
- **Backup, Restore & Fault Injection:** Encrypted AES-256-GCM staging & production-scope backup, sanitized restore + live boot, and isolated Docker Compose runtime fault injection — **PASS**.
- **Security & Container Scans:** `pnpm audit --prod --audit-level high` — **PASS**; Trivy scan across all 5 release images (`backend`, `dashboard`, `migrator`, `postgres`, `nginx`) — **PASS (0 fixable High/Critical CVEs)**.
- **Mobile Flutter Suite:** `dart format` (0 changes), `flutter analyze` (0 issues), `104/104` Flutter unit & widget tests — **PASS**.
- **Mobile Qualification Builds:** Unsigned Android debug/release qualification build & iOS no-codesign simulator compile — **PASS** (*not* store-signed production artifacts).
- **OpenAPI Byte Parity:** `packages/api-contract/openapi.json` == `contracts/openapi.snapshot.json` (`SHA-256: 53081959a0f3e7a86cefcb28579f67d020d001e8dae0f92e15d91d06a318e6ca`) — **PASS**.
- **Not Yet Executed (Requires Live Infrastructure / Hardware):** Live KVM1 production smoke test, live SMTP delivery test, store-signed Android AAB / iOS TestFlight archive, and physical iOS/Android device QA.
