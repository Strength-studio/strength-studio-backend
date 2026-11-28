# S1-C Admin complimentary purchase operations

28 November 2026. Implemented under the owner mission authorizing a next approved vertical slice after preparing S2-A Draft PR #6.

## Selection and branch boundary

Source inspection verified the proposed Existing Client → positive-price purchase → receipt → verification → allocation → explicit activation journey already exists in main through S1-A. Rebuilding it would duplicate completed work. The documented remaining S1 gap was the SAR 0 entry UI. O-17 approves complimentary issuance with agreement evidence and a reason/purpose, normal Membership terms and no artificial payment/revenue. O-15/O-07 retain separate Admin activation; existing backend services implement those boundaries. Wider O-02/O-08/O-09 and finance/lifecycle decisions are not needed for this gap and remain deferred.

Branch `codex/s1c-complimentary-operations-20261128` starts from verified main `1fb9c220a4f234f3eb21d87019376b95b7635c7a`. It has no S2-A code or ancestry dependency; S2-A remains in separate Draft PR #6. The internal boundary/acceptance criteria were recorded before coding.

## Implemented journey

1. Admin opens Purchase operations, searches/selects an existing active Client and chooses **Complimentary (SAR 0)**.
2. The paginated package picker offers published SAR 0 versions only. Changing type clears an incompatible package selection.
3. Admin records signed/verbal agreement evidence and mandatory complimentary purpose, then issues the Purchase once.
4. The workspace shows the Purchase reference and authoritative zero-price funding plus its pending Membership. No payment form, receipt, verification or allocation is created.
5. Admin explicitly opens/confirms activation through the existing component/API. The pending Membership is activated once with existing Riyadh validity/terms; issuance alone does not activate it.
6. Scoped history displays this Purchase's complimentary acceptance and Membership activation without private agreement/audit details.

## Architecture and contracts

- Reuses `CommercialWorkspace`, commercial relay, `PurchaseAcceptanceService`, funding/Membership reads, `MembershipActivation` and purchase history. No parallel workflow/service or new authority.
- Adds `purchaseId` to the existing complimentary response, alongside unchanged acceptance/Membership IDs and issuance status. This provides the exact reference needed by funding/activation/history. Replay after activation still reports original issuance status; current Membership state comes from its authoritative read.
- Extends the existing scoped audit relationship to the exact persisted complimentary acceptance. Cursor ownership and conjunctive funding/audit permissions remain intact.
- Strict exact-path POST relay, Origin/Host, refresh-bound CSRF, Admin role, body limits/field allowlist, UUIDs and immutable idempotency are retained. Backend package locks, published/current/unarchived/SAR 0 eligibility, duplicate guard and transactional audit are unchanged.
- Acknowledged issuance survives a failed read and is refreshed without repeating the write. Lost issuance/activation responses replay the original body/key. Authorization loss removes private details and stops the workflow.
- No schema/migration, dependency, configuration or permission change. OpenAPI documents the additive response property.

## Acceptance and verification

Final executed results on this branch are recorded below. New tests cover the exact zero-payment journey, unchanged Membership identity, lost responses, read recovery, role loss, CSRF/Origin/input/method/route denial, stale/paid package rejection, duplicate/changed-key handling and purchase-scoped history/cursors. Existing paid, partial-funding, activation and Client regression suites are retained.

## Limitations and deferred work

The UI continues to select existing active Clients; it does not provision Clients or change the backend's existing complimentary eligibility rules. Agreement/receipt drafts remain in memory and are not restored after navigation; keep the workflow open and retain returned identifiers if interrupted. Repeated issuance of the same version for the same Client remains prohibited by existing policy.

No installments, credit, refunds, cancellation, delegated Staff, renewal, Membership lifecycle, attendance/ledger, real delivery or production work was introduced. Existing partial-funding activation behavior was reused and regression-tested rather than redefined. S2-A's formal acceptance, S11 qualification, optional human cases and HA-UI-01 remain solely in its separate record; this slice changes none of them. This engineering implementation/test record is not formal product acceptance or production approval.


## Executed verification

| Check | Result |
|---|---|
| Pinned frozen offline install and Prisma generation | PASS; lockfile/dependencies unchanged |
| Backend and Dashboard production builds | PASS |
| Backend units + full Foundation integration | **119 passed**, zero failed/skipped (11 units, 108 integrations) |
| New S1-C relay/Chrome tests | **3 passed**, zero failed/skipped |
| Existing S1-A commercial regressions | **7 passed**, zero failed/skipped; includes paid/partial funding, interrupted commands, stale state and authority loss |
| Existing Purchase funding / Membership activation regressions | **6 passed**, zero failed/skipped |
| Existing S1-B1 Client regressions | **7 passed**, zero failed/skipped |
| Both TypeScript programs, no emit | Zero diagnostics |
| Prisma schema validation | PASS |
| OpenAPI generation and repeat comparison | Additive `purchaseId` field only; repeat generation byte-identical |
| Secret, link, staged-scope and whitespace checks | PASS |

Total final selection: **119 backend + 23 Dashboard tests**, with no failures/skips. Separate processes give the existing shared login throttle a fresh window. Unselected Dashboard/history/onboarding groups were not run on this independent main-based branch; the S2-A clean branch has its own verification.

Commands used the pinned toolchain and private loopback test environment: `pnpm install --frozen-lockfile --offline`; Prisma generate/validate; `pnpm build`; backend `node --test --test-concurrency=1` over all unit/integration files; separate Chrome Dashboard filters `S1-C`, `S1-A`, `Purchase funding|Membership activation`, and `S1-B1`; both TypeScript programs with `noEmit`; `node apps/backend/dist/openapi.js`; and `git diff --check`. Each suite creates/drops only its own disposable database and stops its own services. No existing template or production migration was executed.

Initial test runs are retained externally rather than omitted: the first backend run passed 117/119 and the second 118/119 while strict legacy replay expectations were updated to include the additive Purchase ID and the new case was moved before existing session-invalidation tests. All prior fields/state/uniqueness assertions remain intact. The initial new Chrome group passed 2/3; the authority-loss test was corrected to wait for its actual Client/package choices before submitting. Final reruns passed all 119/119 and 3/3. No test was skipped, deleted or weakened to obtain the result.

The original S2-A branch and its clean Draft PR branch remain untouched. Delivery of this independent branch uses a separate commit/push/Draft PR, with no merge, deployment, production migration/configuration or unrelated cleanup.
