# Strength Studio — Two-Repository Architecture & Boundaries

Strength Studio operates as a clean two-repository architecture separating authoritative backend/operations responsibilities from the Flutter mobile application.

---

## 1. Repository Ownership Matrix

| Domain / Artifact | Authoritative Owner | Notes |
|---|---|---|
| **NestJS API (`apps/backend`)** | `strength-studio-backend` | All domain logic, RBAC, financial/entitlement ledgers, audit log |
| **PostgreSQL 17 Schema & Migrations (`apps/backend/prisma`)** | `strength-studio-backend` | Mobile NEVER connects to PostgreSQL |
| **Admin & Staff Web Dashboard (`apps/dashboard`)** | `strength-studio-backend` | Next.js BFF + operational UI |
| **Authoritative OpenAPI Contract (`packages/api-contract/openapi.json`)** | `strength-studio-backend` | Generated via `pnpm --filter @strength-studio/backend openapi` |
| **Hostinger KVM1 Infra, Docker, Nginx, Backups (`compose.*.yml`, `infra/`, `scripts/ops/`)** | `strength-studio-backend` | Production & staging deployment, encrypted backup/restore |
| **Data Privacy & Retention Gates (`docs/privacy/`, `scripts/privacy/`)** | `strength-studio-backend` | Server-side schema & retention inventory |
| **Backend & Dashboard CI (`.github/workflows/foundation.yml`)** | `strength-studio-backend` | No longer requires Flutter toolchain |
| **Flutter Mobile App (`lib/`, `test/`, `assets/`)** | `strength-studio-app-` | Client & Coach experiences, EN/AR RTL, secure device storage |
| **Android & iOS Native Configs (`android/`, `ios/`)** | `strength-studio-app-` | Gradle/R8, manifests, PrivacyInfo.xcprivacy, Xcode Runner |
| **Mobile CI & Release Qualification (`scripts/ci/`, `scripts/release/`, `.github/workflows/mobile-ci.yml`)** | `strength-studio-app-` | Flutter analyze/test, Web/Android/iOS builds, 16 KiB & archive checks |
| **Mobile QA & Store Checklists (`docs/qa/`)** | `strength-studio-app-` | Physical device acceptance, signing & store listing checklists |
| **Consumed OpenAPI Snapshot (`contracts/openapi.snapshot.json`)** | `strength-studio-app-` (consumer) | Exported from backend; verified automatically on every mobile PR |

---

## 2. Security & Authority Invariants

1. **Single Source of Truth:** `strength-studio-backend` enforces all authentication, session revocation, Staff permissions, Admin-only membership activation, Admin-only attendance verification before entitlement deduction, and financial ledger integrity.
2. **Contract-Driven Decoupling:** `strength-studio-app-` consumes REST `/api/v1/*` exclusively and validates every referenced endpoint against `contracts/openapi.snapshot.json`.
3. **Zero Cross-Repo Source Copying:** Backend TypeScript/Prisma models are never copied into the mobile repository, and Flutter source is no longer duplicated in `strength-studio-backend`.
