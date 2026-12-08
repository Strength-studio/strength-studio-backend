# S17-C1 Remediation & Verification Handoff Report

- **Slice:** `S17-C1` — Mobile/Backend Contract & Authentication Reliability
- **Findings Addressed:** `F-01` (BLOCKER), `F-05` (HIGH), Partial `F-19` (MEDIUM — authentication/session reliability)
- **Base Candidate SHA:** `fdd1f2fe5b51daa15bcb54b78d544ad50c2f31af` (PR #12 `codex/m5-s17a-effect-advisory-20261201`)
- **C1 Branch & HEAD SHA:** `codex/s17-c1-mobile-contract-auth` at `d546467d44da787ae3db697bf4351a8c484c08ad`
- **Pull Request:** [Draft PR #13](https://github.com/Strength-studio/strength-studio-backend/pull/13) (`OPEN`, `DRAFT`, stacked on `codex/m5-s17a-effect-advisory-20261201`)
- **CI Runs (Exact HEAD `d546467`):**
  - `pull_request`: [46644511886](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46644511886) — **SUCCESS** (`verify`, `mobile`, `ios-compile` all green)
  - `push`: [46644501915](https://github.com/Strength-studio/strength-studio-backend/actions/runs/46644501915) — **SUCCESS**
- **Verdict:** **COMPLETE & VERIFIED** (all 12 S17-C1 acceptance criteria satisfied; 406 automated tests passed, 0 failed, 0 skipped; ready to begin S17-C2)

---

## 1. Commit Ancestry & Scope Verification

Three clean, narrowly scoped commits on top of `fdd1f2fe5b51daa15bcb54b78d544ad50c2f31af`:
1. `69624dc` — `fix(s17-c1): align mobile/backend timestamp contract and harden mobile logout/auth reliability`
2. `4dacb31` — `fix(s17-c1): enforce logout session ownership binding and harden async credential fencing` (review corrections `C1-R1`..`C1-R4`)
3. `d546467` — `style(s17-c1): use Dart 3.14 null-aware map elements in logout payload` (CI `flutter analyze` lint fix)

Zero schema/migration changes, zero OpenAPI contract drift, zero edits to PRs #8–#12, zero unrelated business-rule modifications.

---

## 2. Review Corrections Applied During Focused Verification

1. **C1-R1 (Cryptographic Session-Ownership Binding on Expired-JWT Logout Fallback):**
   - `Sessions.parseAccess(header, { ignoreExpiration: true })` validates HS256 cryptographic signature, `issuer`, `audience`, `sub` UUID, `sid` UUID, and `exp` integer before any fallback is permitted. Forged/malformed `Authorization` headers fail `401` immediately with zero fallback.
   - `Sessions.logoutWithRefresh(value, requestId, expected)` enforces `candidate.userId === expected.userId && candidate.sessionId === expected.sessionId`, rejecting cross-user or cross-session `refreshToken` fallback attempts with `401`.
2. **C1-R2 (Async Credential Fencing in `apps/mobile/lib/api.dart`):**
   - `restore()` reads `credentials.read()` into a local variable and checks `epoch != _epoch` before mutating `_refresh`, preventing a slow restore from overwriting a newer account's `_refresh`.
   - `_accept()` checks `await credentials.read() == refresh` before deleting stale storage on `epoch != _epoch`, preventing a stale login/refresh from deleting a newer account's refresh token.
   - `login()` routes all `200` responses through `_accept()` even if `epoch != _epoch`, ensuring a concurrent `logout()` during `POST auth/login` revokes the newly minted server session rather than leaking it.
   - `_request()` rejects `<200` in addition to `300..399` and `>=500` as `SERVER_UNAVAILABLE`.
3. **C1-R3 (Dart 3.14 Lint Compliance):** Replaced `if (refresh != null) 'refreshToken': refresh` with `'refreshToken': ?refresh` at `lib/api.dart:139, 442` (`use_null_aware_elements`).

---

## 3. Exact Hosted CI Results (`d546467d44da787ae3db697bf4351a8c484c08ad`)

| Job | Status | Duration | Exact Checks & Counts |
|---|---|---|---|
| **`verify`** (ID `142632064970`) | **PASS** | 4m 5s | PG17 26 migrations PASS; Python backup unittest **3 passed / 0 failed / 0 skipped**; Backend unit tests **19 passed / 0 failed / 0 skipped** (incl. `effect-advisory` on `3.22.1` + 3 C1 suites); Backend PG17 integration **232 passed / 0 failed / 0 skipped** (incl. 2 new live HTTP C1 suites); Dashboard HTTP + Chrome **76 passed / 0 failed / 0 skipped**; OpenAPI 0 diff. |
| **`mobile`** (ID `142632064800`) | **PASS** | 4m 35s | `flutter pub get --enforce-lockfile` PASS; `flutter analyze` **`No issues found!`**; `flutter test` **76 passed / 0 failed / 0 skipped** (68 baseline + 8 C1 tests + strict `ClientFixture` `offsetInstant` check); `flutter build web --release` PASS; `flutter build apk --debug` PASS. |
| **`ios-compile`** (ID `142632064498`) | **PASS** | 8m 15s | `flutter build ios --simulator --debug --no-codesign` PASS on `macos-15-intel`. |

**Grand Total:** **406 passed / 0 failed / 0 skipped.**

---

## 4. Final S17-C1 Acceptance Checklist

- [x] **F-01 fixed & verified** (`scheduling.dto.ts` + `formatApiInstant` + 232/232 live PG17 integration + 76/76 Flutter tests).
- [x] **F-05 fixed & verified** (cryptographic session-ownership-bound logout fallback + mobile `refreshToken`-first logout + live PG17 & Flutter tests).
- [x] **Relevant F-19 auth defects fixed & verified** (`_refreshEpoch`, `_refreshFlight` cleanup, post-login `/me` rollback & server revocation, `followRedirects: false` & `3xx` rejection, async `restore()`/`_accept()`/`login()` fencing).
- [x] **Regression tests added** across backend unit (3 suites), backend live PG17 integration (2 suites), and Flutter (8 tests + strict `ClientFixture` contract).
- [x] **Backend integration test verifies real timestamp contract** (no mock bypass).
- [x] **Flutter analysis & tests pass** (`No issues found!`, 76/76 PASS, 0 skips).
- [x] **No auth tokens remain after failed login/session cleanup** (verified in `api_test.dart`).
- [x] **Server session revocation verified** (DB `revokedAt != null`, 401 on refresh/repeat logout, 401 on forged & cross-session Bearer).
- [x] **Backend & Dashboard builds pass** (local + CI).
- [x] **Zero unrelated business logic modified.**

**Remaining Out-of-C1 Blockers (Not C1 Defects):** Staging blockers `F-02` (`S17-C2`), `F-03` (`S17-C3`), `F-04` (`S17-C4`), plus physical Android/iOS S16 QA (`S17-D7`). **Safe to proceed to S17-C2 stacked on `d546467d44da787ae3db697bf4351a8c484c08ad`.**
