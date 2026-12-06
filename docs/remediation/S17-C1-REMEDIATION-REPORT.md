# S17-C1 Remediation Report — Mobile/Backend Contract & Authentication Reliability

- **Slice:** `S17-C1`
- **Findings Addressed:** `F-01` (BLOCKER), `F-05` (HIGH), Partial `F-19` (MEDIUM — authentication/session reliability)
- **Base Candidate SHA:** `fdd1f2fe5b51daa15bcb54b78d544ad50c2f31af` (PR #12 `codex/m5-s17a-effect-advisory-20261201`)
- **Branch:** `codex/s17-c1-mobile-contract-auth`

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

## 2. Fixes Implemented (Initial C1 + Focused Review Corrections C1-R1..R4)

### Initial S17-C1 Fixes
- **Backend `apps/backend/src/scheduling/scheduling.dto.ts`:** Exported `offsetInstant` and widened fractional seconds from `(?:\.\d{1,3})?` to `(?:\.\d{1,6})?` (matching PostgreSQL `timestamptz(6)` and RFC 3339 microsecond timestamps) while keeping strict `@IsISO8601({ strict: true, strictSeparator: true })`, `T` separator, explicit `Z` or `±HH:MM` offset, and rejecting >6 fractional digits and invalid calendar dates.
- **Mobile `apps/mobile/lib/api.dart`, `client.dart`, `client_views.dart`, `coach.dart`:**
  - Added canonical `formatApiInstant(DateTime value)` producing UTC millisecond ISO-8601 (`YYYY-MM-DDTHH:MM:SS.mmmZ`, zero microseconds) and applied it to all `from`/`until` API queries.
  - Updated `logout()` to prefer `refreshToken` (with Bearer fallback on 401 when both exist), preserve truthful `logoutUnconfirmed` without sending spurious HTTP requests on repeated logout, and wipe local memory & secure storage first.
  - Added `_refreshEpoch` and cleared `_refreshFlight = null` in `_clear()` and `login()`, preventing cross-account/cross-epoch flight sharing.
  - Added `_rollbackSession(epoch)` and `_revokeCredentials()` so any post-login `/me` failure clears all in-memory & stored credentials and revokes the server session; also revokes/clears any previous session on direct account switch via `login()`.
  - Set `followRedirects = false` and `maxRedirects = 0` in `_send()`, rejected `<200`, `3xx`, and `>=500` responses as `SERVER_UNAVAILABLE` in `_request()` and `login()`.

### Focused Review Corrections (C1-R1 – C1-R4)
- **C1-R1 (Cryptographic Session Ownership on Expired-JWT Logout Fallback — `session.service.ts` + `identity.controller.ts`):**
  - Added `options?: { ignoreExpiration?: boolean }` to `Sessions.parseAccess()` and optional `expected?: { userId: string; sessionId: string }` to `Sessions.logoutWithRefresh()`.
  - When `Authorization` is present on `POST /auth/logout`, `AuthController.logout()` first verifies cryptographic HS256 signature, issuer, audience, and UUID claims (forged/malformed headers fail `401` immediately with zero fallback) and binds any expired-JWT fallback strictly to `{ userId: verified.userId, sessionId: verified.sessionId }` so a cross-user or cross-session `refreshToken` is rejected `401`.
- **C1-R2 (Async Credential Fencing in `apps/mobile/lib/api.dart`):**
  - `restore()` reads `credentials.read()` into a local variable and checks `epoch != _epoch` before assigning `_refresh`, preventing a slow restore from overwriting a newer account's `_refresh`.
  - `_accept()` checks `await credentials.read() == refresh` before deleting stale credentials when `epoch != _epoch`, preventing a stale login/refresh from deleting a newer account's refresh token.
  - `login()` routes all `200` responses through `_accept()` even when `epoch != _epoch` so a concurrent `logout()` during `POST auth/login` revokes the newly minted server session instead of leaking it.
- **C1-R3 (Regression Tests):** Added forged-Bearer & cross-session expired-Bearer logout tests (unit + integration) and concurrent login-logout & slow-restore race tests (`api_test.dart`).
- **C1-R4 (Hygiene & Tracker):** Removed trailing markdown whitespace (`git diff --check` clean) and updated tracker statuses to distinguish `IMPLEMENTED`, `UNIT-TESTED`, `INTEGRATION-TESTED`, `VERIFIED`, and `BLOCKED`.

---

## 3. Regression Tests Added

- **Backend Unit (`apps/backend/test/s17-c1-contract-auth.unit.test.cjs` — NEW):**
  - Real NestJS `ValidationPipe` against `ScheduleWindowDto` (6-digit microseconds, `formatApiInstant` `.mmmZ`, no fractional, 1–2 fractional digits, UTC `Z`, `+03:00`, `-05:00`, year & leap-day boundaries, 10 invalid/extra-field rejections).
  - Real `AuthController.logout` + `JwtService` signed JWT fallback (10 scenarios incl. forged signature rejection and cross-session mismatch rejection).
- **Backend Integration (`apps/backend/test/client-booking.integration.test.cjs`):**
  - Live HTTP `GET /api/v1/client-workflows/sessions` timestamp matrix.
  - Live HTTP `POST /api/v1/auth/logout` testing forged Bearer (401, session kept), cross-user expired Bearer + CLIENT refresh (401, session kept), matching expired Bearer + same-session refresh (204, revoked), and post-revocation refresh/logout refusal (401).
- **Mobile (`apps/mobile/test/api_test.dart`, `client_experience_test.dart`):**
  - 8 new unit tests covering `formatApiInstant`, expired-access logout revocation, already-revoked & repeated logout, post-login `/me` rollback, mid-refresh account-switch `_refreshFlight` isolation, `followRedirects: false` & `3xx` rejection, concurrent logout during login revocation, and slow `restore()` fencing.
  - `ClientFixture` enforces strict backend `offsetInstant` regex on `client-workflows/sessions`.
