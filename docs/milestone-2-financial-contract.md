# S7 financial source and posting contract

29 November 2026. Implementation design under the authorized M2/M3 mission;
M23-D02 approves explicit Admin conversion only. This closes technical choices
for the bounded implementation, not remaining business/production decisions.

## Canonical sources and compatibility

Keep immutable Purchase, receipt, verification and allocation records. A canonical
`financial_posting` read view normalizes each original charge, explicit payment
authorization, allocation and new compensating/credit/refund event exactly once.
Do not copy historical allocation amounts to another writable ledger or maintain
an independent balance. New entries identify Client/SAR, exact typed source,
actor/time, audit, durable posting identity and reason where required.

Verification becomes nonspendable until a separate explicit Admin authorization.
One immutable authorization per receipt preserves the verifier separately. Existing
allocations survive the migration unchanged. Missing historic authorization is
reported for explicit review; migration must not invent an Admin decision. Such
sources cannot fund new allocation, conversion or refund until reviewed. Historical
Membership activation evidence remains unchanged. New eligible funding includes
only authorized explicit cash or credit settlement to the exact purchase.

Known physical identifiers use a reviewed immutable issuer/receiving-account or
controlled receipt-series namespace and exact identifier, globally unique across
Clients. Preserve case, zeroes and separators. Provisional intake UUIDs remain;
ambiguous receipts require explicit reasoned Admin review before authorization.
New namespace configuration in internal tests does not establish a real issuer's
production uniqueness guarantee. Identity claims survive correction/reversal.

## Posting effects

Amounts use exact SAR Decimal strings; a reversal uses the exact negative original
amount and copies source/target/provenance. No arbitrary negative posting or
cross-Client transfer is accepted.

| Effective kind | Unapplied | Credit | Purchase settlement | Contract obligation | Cash evidence |
|---|---:|---:|---:|---:|---:|
| PURCHASE_CHARGE | 0 | 0 | 0 | + | 0 |
| PAYMENT_ORIGIN (explicit authorization) | + | 0 | 0 | 0 | + |
| ALLOCATION | − | 0 | + | 0 | 0 |
| UNALLOCATION (exact original allocation) | + | 0 | − | 0 | 0 |
| CREDIT_GRANT (manual provenance) | 0 | + | 0 | 0 | 0 |
| CREDIT_CONVERT (cash-backed provenance) | − | + | 0 | 0 | 0 |
| CREDIT_APPLY | 0 | − | + | 0 | 0 |
| CREDIT_DECREASE | 0 | − | 0 | 0 | 0 |
| RECEIVABLE_ADJUSTMENT (approved reduction) | 0 | 0 | 0 | − | 0 |
| PAYMENT_ADJUSTMENT (reasoned authorized receipt-principal correction) | Signed delta | 0 | 0 | 0 | Signed delta |
| PAYMENT_REVERSAL (authorized source correction) | − | 0 | 0 | 0 | − |
| REFUND_PAID, source UNAPPLIED | − | 0 | 0 | 0 | − |
| REFUND_PAID, source CREDIT | 0 | − | 0 | 0 | − |
| REFUND_RETURNED | Restore exact source bucket | Restore exact source bucket | 0 | 0 | + |
| REVERSAL | Exact inverse of permitted original effect | Exact inverse | Exact inverse | Exact inverse | Exact inverse |

Cash-backed credit decreases move value to a separately reported restricted
residual; they do not imply a payout, reopen unapplied funds or lose cash
provenance. Manual credit remains separately identified and non-expiring. Generic
reversal of actual payout/return is forbidden; actual returned cash requires its
own external evidence and capped compensating posting. No reversal of a reversal.

Per-purchase outstanding = original obligation + net receivable adjustments − net
explicit settlement. Installment-targeted settlement counts once at purchase level.
For a scheduled purchase, receivable reductions require the exact installment and
preserve original scheduled amounts. Never reduce an obligation below settlement.

Per-receipt conservation: authorized principal − source correction − net payout =
unapplied + cash-backed credit + cash-backed settlement + restricted residual.
Holds reduce spendable availability, not ledger totals. Manual credit is reconciled
as its own provenance class. Reconciliation reports discrepancy; it never repairs it.

## Transactions and corrections

Every balance writer takes the same Client/SAR finance-account lock, then payment,
sorted purchase/installment/refund locks. Re-read after locks; use database wall
clock. Account locks are guards, not balances. Membership activation keeps the
existing purchase lock for consistent eligible funding and never acquires a finance
lock after it. Source/reference constraints, nonnegative/capped projections,
permanent posting keys and append-only runtime grants supplement application locks.

A specifically granted Staff correction request moves no balances. Admin must
explicitly initiate/review and authorize or reject the source-linked correction.
Authorization, compensating event, audit and retry result commit together. Resolve
allocations, credit and refund dependencies before reversing a payment. Atomic
reallocation releases identified old funds and assigns the selected new target;
failed validation preserves the original allocation. No automatic oldest-debt rule.

## Refund workflow

Request → Admin approve/reserve or reject → one execution claim → actual external
payout → recorded resolution/posting. All cash movement happens outside the app
transaction. Approval alone changes only spendable reservation, never cash or debt.
An uncertain execution retains its hold and cannot create a second payout claim.
Admin reconciliation fixes a proven PAID/PARTIAL/UNPAID result; release only the
resolved unpaid remainder. Terminal payout posts once with original payment and
actual payout reference/issuer identity, or an explicit reasoned evidence exception.
Returned cash appends a capped same-source restoration with new evidence.

A refund may require a separate unallocation, which increases outstanding by
reducing settlement. A separate receivable decision alone reduces contractual debt.
No refund, credit, correction or reallocation changes service entitlement, Booking,
attendance, Membership status or commissions. Those remain separate Admin decisions.
Manual-credit cash refunds remain disabled pending O-04 source policy.

## Verification and recovery

Require fresh/legacy migration preservation, nonspendable verification, physical
identity races across Clients, concurrent source/target caps, credit provenance,
refund hold/spend/claim races, uncertain and partial payout, exact-once posting,
source-linked reversals/corrections, authorization/replay/audit rollback and
independent conservation/receivable reconciliation tests. Bounded scoped reads,
functional Admin/Client workflows and browser confirmation/retry tests accompany
the migration. Roll forward or drain financial writers before rollback; never
remove source records, posting history or applied migration evidence.

Receipt-principal corrections preserve the original reported amount and physical
identity root. A source-linked Admin-initiated/authorized correction records a
signed delta and reviewed external evidence/reference or explicit reasoned
exception. It never edits the original receipt, verification or authorization and
never performs an external refund. The effective authorized principal, cash and
unapplied projections use that delta. Reject reductions that would consume funds
already allocated/converted/refunded/reserved; those dependencies need separate
explicit resolution first. An exact source-linked reversal restores the original
effect once. New effective principal stays within positive SAR precision/caps.
This is a financial-posting correction, not an editable receipt-facts workflow.
