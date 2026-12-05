# Manual Coach commissions v1

Authority: the 2026-12-05 master assignment, section 6.9. This decision supersedes historical commission exclusions and blanket denial of Coach commission visibility. Historical reports remain evidence of their original scope, not current product requirements.

Admin alone assigns distributions, chooses positive SAR amounts and period dates, writes Coach-visible explanatory notes, revises terms, records actual partial/final payments and reverses an incorrectly recorded payment with a mandatory private audit reason. No percentage, collection attribution, rate, payment schedule or automatic transfer is invented. The existing platform currency contract is SAR. Payment recording documents an external event; it does not send money.

| Derived status | Condition |
|---|---|
| PENDING | No unreversed payment amount |
| PARTIALLY_PAID | Paid amount is positive and less than assigned amount |
| PAID | Paid amount equals assigned amount |

Assignments and payments use exact decimal strings and PostgreSQL numeric arithmetic. Outstanding amounts cannot be negative. Revisions cannot reduce assignment below unreversed payments. Concurrent decisions lock the distribution and require its current revision. Payment history is immutable; full record reversals preserve the original payment and reasoned audit. Lost-response retries retain the exact original command key/body and acknowledge the same record IDs, even after later distribution changes.

A Coach can read only their own distributions, amounts, periods, creation dates, payment status/history and Admin-provided notes. Own scope is determined from the current authenticated identity; no Coach/user selector is accepted. Coaches cannot write, approve or distribute commissions. Staff and Clients have no commission access. Admin audit reasons and internal actor/audit IDs are excluded from Coach projections. Inactive account sessions cannot read history; Admin can still settle an existing historical distribution. New distributions require an active, verified Coach.

Storage remains in the sealed commission_private schema. API/reporting/worker roles have no schema usage or direct table access. Narrow public functions have fixed pg_catalog search paths, revoked PUBLIC execute, explicit role/ownership checks and Admin audit provenance for writes; only studio_api can execute them. Generic reports, exports, shared Coach/Client responses and notification payloads do not acquire commission data. Distribution and event histories are cursor-paginated with bounded page sizes.

Admin can review current verified participant attendance attributed to the captured served Coach, including actual times where captured. Rows are explicitly participant verifications: several can refer to one scheduled session. Superseded verifications and non-completed outcomes are excluded; legacy ATTENDED is supported without inventing actual timestamps. Studio collection summaries remain separate Client-ledger facts and do not automatically calculate or attribute Coach earnings.

Backend routes: Admin /admin/commissions (list/assign), /:id (detail), /:id/revisions, /:id/payments, /:id/payments/:paymentId/reversal, /:id/payments and /:id/history (paginated reads); /verified-attendance (Admin reference). Coach /coach/commissions and the corresponding detail/payment/history reads are read-only. Browser relays use finite paths, explicit response projections, current actor/role, origin, CSRF and idempotency validation. The bilingual native Coach Financial profile has no write controls or cross-Coach selectors and clears sensitive data on session invalidation.

Encrypted backups include private tables, exact assigned/net-paid totals, source counts and private ACL verification. Sanitized restores preserve commissions while revoking sessions/tokens and pausing delivery. The isolated staging qualification seeds a distribution, payments and a reversal, restores them, checks derived amounts/history and verifies direct runtime access remains denied. Commission recording never changes Client receivables, funding, membership status or entitlement units.

Owner inputs: initial Admin identities/delegation and actual manually determined distributions. Coach own read-only access is already approved and implemented; automated calculation rates are not required. Store/device/provider/production acceptance remains separate.
