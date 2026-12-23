# API Contract Ownership & Cross-Repository Consumption

## 1. Contract Ownership

- **Owner:** `Strength-studio/strength-studio-backend`
- **Canonical Artifact:** `packages/api-contract/openapi.json`
- **Generation Command:**
  ```bash
  pnpm --filter @strength-studio/backend build
  pnpm --filter @strength-studio/backend openapi
  git diff --exit-code -- packages/api-contract/openapi.json
  ```
- **Backend CI Gate:** `.github/workflows/foundation.yml` (`verify` job) enforces zero drift between compiled NestJS controllers/DTOs and `packages/api-contract/openapi.json`.

## 2. Mobile Consumption Workflow (`strength-studio-app-`)

- `strength-studio-app-` stores a versioned snapshot at `contracts/openapi.snapshot.json` paired with `contracts/SOURCE.json` (recording the exact 40-character backend commit SHA and branch).
- `strength-studio-app-` CI runs `python3 scripts/ci/verify_api_contract.py` on every commit and PR to verify:
  1. Every REST path referenced in `lib/*.dart` exists in `contracts/openapi.snapshot.json`.
  2. Zero forbidden Admin-only operational/commission paths (`/api/v1/admin/commissions`, `/api/v1/operations/*`) or direct PostgreSQL URLs exist in mobile code.

## 3. Compatibility & Versioning Policy

- **Additive Changes (Non-Breaking):** New optional response fields, new endpoints, or new optional query parameters are backward-compatible. Sync `contracts/openapi.snapshot.json` in `strength-studio-app-` when mobile adopts them.
- **Breaking Changes:** Renaming/removing routes, changing required DTO fields, changing canonical `SAR` money string formatting (`"0.00"`), changing `Asia/Riyadh` date/ISO-8601 offset formats, or altering error/permission codes (`401`/`403`/`404`/`409`/`429`) MUST be versioned or coordinated across paired PRs in both repositories before deployment.
- **Core Preserved Semantics:**
  - Single-flight JWT + refresh token rotation and session-bound logout (`POST /api/v1/auth/logout`).
  - `Idempotency-Key` preservation across network retries on all state-changing mobile requests.
  - Opaque cursor pagination (`limit`, `after`, `nextCursor`) with no client-fabricated server aggregates.
  - Strict role isolation (Client own-only; Coach assigned-clients/own-schedule/own-commissions-only; Admin/Staff operational endpoints server-blocked `403` for mobile roles).
