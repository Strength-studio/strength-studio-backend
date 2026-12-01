# S17-C1 Remediation Report — Mobile/Backend Contract & Authentication Reliability

**Slice:** `S17-C1`  
**Findings Addressed:** `F-01` (BLOCKER), `F-05` (HIGH), Partial `F-19` (MEDIUM — authentication/session reliability)  
**Base Candidate SHA:** `fdd1f2fe5b51daa15bcb54b78d544ad50c2f31af`  
**Branch:** `codex/s17-c1-mobile-contract-auth`  
**Verdict:** **PARTIAL** *(Implementation and backend unit/build/OpenAPI/dashboard validation complete; live PostgreSQL 17 integration test execution and Flutter SDK `analyze`/`test` execution are BLOCKED in this sandbox host and must run on a PG17 + Flutter host before marking F-01/F-05/auth-F-19 `VERIFIED`.)*

---

## 1. Root Causes Verified

1. **`F-01` (Timestamp Contract Failure):**
   - `apps/mobile/lib/client.dart:32, 357` and `apps/mobile/lib/client_views.dart:447-448, 515` serialized `DateTime.now().toUtc().toIso8601String()` directly into `from`/`until` query parameters for `GET /api/v1/client-workflows/sessions`. On Dart VM (Android/iOS), `DateTime.now()` includes microseconds (6 fractional digits), whereas `apps/backend/src/scheduling/scheduling.dto.ts:6` enforced `(?:\.\d{1,3})?` (max 3 fractional digits), causing HTTP 400 `INVALID_INPUT` ~99.9% of the time.
   - `apps/mobile/test/client_experience_test.dart:185` mocked `client-workflows/sessions` without validating `from`/`until`, hiding the failure.
2. **`F-05` (Mobile Logout Server Revocation Failure):**
   - `apps/mobile/lib/api.dart:335-359` sent `Authorization: Bearer <access>` and omitted `refreshToken` whenever `_access != null`.
   - `apps/backend/src/identity/identity.controller.ts:36-41` checked `req.headers.authorization` first and threw `401 UNAUTHENTICATED` via `parseAccess()` once the 300-second access JWT expired, without falling back to `dto.refreshToken`. Users idle >=5 minutes remained logged in on the server for up to 7 days.
   - Repeated `logout()` calls when already signed out sent an unauthenticated `POST auth/logout` request and set `logoutUnconfirmed = true`.
3. **Partial `F-19` (Mobile Auth Reliability):**
   - `_clear()` (`api.dart:149-161`) did not clear `_refreshFlight`, allowing a newly logged-in account (Account B) to join Account A's stale in-flight refresh if logout/login occurred mid-refresh.
   - `login()` (`api.dart:176-177`) persisted the refresh token in `_accept()` before calling `_loadActor()`, leaving orphaned tokens in memory and `SecureCredentials` (and an active server session) if `GET /me` failed.
   - `_send()` (`api.dart:91-103`) left `followRedirects` enabled (default `true`) and `_request()`/`login()` did not fail closed on `3xx` redirects or map login `5xx` to `SERVER_UNAVAILABLE`.

---

## 2. Fixes Implemented

- **Backend `apps/backend/src/scheduling/scheduling.dto.ts`:** Exported `offsetInstant` and widened fractional seconds from `(?:\.\d{1,3})?` to `(?:\.\d{1,6})?` (matching PostgreSQL `timestamptz(6)` and RFC 3339 microsecond timestamps) while keeping strict `@IsISO8601({ strict: true, strictSeparator: true })`, `T` separator, explicit `Z` or `±HH:MM` offset, and rejecting >6 fractional digits and invalid calendar dates.
- **Backend `apps/backend/src/identity/identity.controller.ts`:** Updated `AuthController.logout()` so a `401` from an expired/invalid Bearer JWT falls back to `sessions.logoutWithRefresh(dto.refreshToken, req.requestId)` when `dto.refreshToken` is supplied, while preserving non-401 error propagation (e.g. `503`) and strict `401` on invalid/revoked/missing credentials.
- **Mobile `apps/mobile/lib/api.dart`:**
  - Added canonical `formatApiInstant(DateTime value)` producing UTC millisecond ISO-8601 (`YYYY-MM-DDTHH:MM:SS.mmmZ`, zero microseconds).
  - Updated `logout()` to prefer `refreshToken` (with Bearer fallback on 401 when both exist), preserve truthful `logoutUnconfirmed` without sending spurious HTTP requests on repeated logout, and always wipe local memory & secure storage first.
  - Added `_refreshEpoch` and cleared `_refreshFlight = null` in `_clear()` and `login()`, preventing cross-account/cross-epoch flight sharing.
  - Added `_rollbackSession(epoch)` and `_revokeCredentials()` so any post-login `/me` failure clears all in-memory & stored credentials and revokes the server session; also revokes/clears any previous session on direct account switch via `login()`.
  - Set `followRedirects = false` and `maxRedirects = 0` in `_send()`, and rejected `3xx` redirects as `SERVER_UNAVAILABLE` in `_request()` and `login()` (plus mapping login `5xx` to `SERVER_UNAVAILABLE`).
- **Mobile `apps/mobile/lib/client.dart`, `client_views.dart`, `coach.dart`:** Switched all `from`/`until` API query serializations to `formatApiInstant(...)`.

---

## 3. Regression Tests Added

- **Backend Unit (`apps/backend/test/s17-c1-contract-auth.unit.test.cjs` — NEW):**
  - Real NestJS `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })` against `ScheduleWindowDto`: 6 fractional digits, real `formatApiInstant` `.mmmZ`, no fractional seconds, 1–2 fractional digits, UTC `Z`, `+03:00`, `-05:00`, year boundary (`2026-12-31T23:59:59.999999Z`), leap-day boundary (`2028-02-29T23:59:59.999999+03:00`), and 10 invalid/extra-field rejection cases.
  - Real `AuthController.logout` + `JwtService` signed expired JWT fallback: 8 scenarios (expired JWT + valid refresh, valid JWT, clock-skew 401 fallback, 503 non-swallowing, expired JWT without refresh, already-revoked refresh, refresh-only, no credentials).
- **Backend Integration (`apps/backend/test/client-booking.integration.test.cjs`):**
  - Live HTTP `GET /api/v1/client-workflows/sessions` verifying 6-digit microseconds, milliseconds, no-fractional, `+03:00`, `-05:00`, and 5 invalid timestamps.
  - Live HTTP `POST /api/v1/auth/logout` with signed expired HS256 JWT + valid `refreshToken` verifying `204`, DB `revokedAt != null`, `401` on subsequent `/auth/refresh`, and `401` on repeated `/auth/logout`.
- **Mobile Tests (`apps/mobile/test/api_test.dart`, `client_experience_test.dart`):**
  - `formatApiInstant` precision, UTC conversion, and leap/year boundary tests.
  - `logout()` expired-access revocation via `refreshToken`, already-revoked session handling, and repeated logout no-op behavior.
  - Post-login `/me` failure credential wipe & server revocation.
  - Account switch mid-refresh `_refreshFlight` isolation test.
  - `followRedirects == false` / `maxRedirects == 0` and `302`/`307` rejection tests.
  - `ClientFixture` now enforces strict backend `offsetInstant` regex on `client-workflows/sessions` (no mock bypass).

---

## 4. Validation Matrix

| Validation | Result | Command | Evidence |
|---|---|---|---|
| Prisma validate & generate | **PASS** | `prisma validate && prisma generate` | Valid schema (58 models / 18 enums); Prisma Client `6.19.3` generated |
| Backend TypeScript build | **PASS** | `tsc -p tsconfig.json` | Exit 0, zero errors |
| Backend unit tests (S17-C1 + existing runnable) | **PASS** | `node --test test/{membership-activation,membership-lifecycle,onboarding,security,s17-c1-contract-auth}.unit.test.cjs` | **18 passed, 0 failed, 0 skipped** (includes 3/3 new S17-C1 suites) |
| Backend `effect-advisory` unit test | **BLOCKED** | `node --test test/effect-advisory.unit.test.cjs` | Sandbox copied `effect@3.21.0` from `487872d`; `pnpm`/network unavailable |
| Backend integration syntax | **PASS** | `node --check test/client-booking.integration.test.cjs` | Exit 0 |
| Backend integration execution | **BLOCKED** | `pnpm test:integration` | PostgreSQL 17 / Docker absent in sandbox |
| OpenAPI drift check | **PASS** | `node dist/openapi.js && git diff --exit-code -- packages/api-contract/openapi.json` | Exit 0, zero contract drift (142 ops) |
| Dashboard typecheck & build | **PASS** | `tsc --noEmit && NEXT_TELEMETRY_DISABLED=1 next build` | Exit 0, 29 routes compiled cleanly |
| Flutter `analyze` & `flutter test` | **BLOCKED** | `flutter analyze && flutter test` | Flutter/Dart SDK absent in sandbox |
| Whitespace / diff hygiene | **PASS** | `git diff --check` | Exit 0 |

---

## 5. Remaining Risks & Reviewer Verification

- **Must execute on a PG17 + Flutter + pnpm host (or CI):**
  1. `pnpm install --frozen-lockfile && pnpm verify` (runs all 19 backend unit tests incl. `effect-advisory` + all 232+ backend integration tests incl. the 2 new S17-C1 live HTTP tests).
  2. `cd apps/mobile && flutter pub get --enforce-lockfile && flutter analyze && flutter test` (runs all 74+ Flutter tests incl. the 6 new S17-C1 tests + strict `ClientFixture` contract enforcement).
- **Zero migration impact:** No SQL migrations or Prisma schema changes in S17-C1.
- **Zero unrelated business-rule changes:** Booking, financial, attendance, and permission policies are untouched.
