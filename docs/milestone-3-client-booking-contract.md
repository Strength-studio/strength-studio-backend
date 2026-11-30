# S9 Client booking and mobile contract

30 November 2026. M23-D01 authorizes own pending Booking requests and cancellation/
rescheduling requests that leave active Bookings untouched until Admin decision.
Pending requests reserve no seat or units. Exact Membership is mandatory; a change
request retains that original Membership and never substitutes another one.

Reuse BookingService eligibility, database clock and Membership/session lock order.
Read only own bookings and field-limited session availability/choices. A cancellation
or rescheduling request is immutable and unique while undecided for its Booking.
Admin rejection changes no service state. Approval atomically rechecks the latest
original Booking, future session, absence of verification, lifecycle, allowance and
capacity. Cancellation releases the original; rescheduling cancels the original and
creates the approved replacement on the same Membership, all or nothing. Concurrent
capacity or lifecycle conflict preserves the original and undecided request. Original
and decision/audit history remain. No waitlist, timed hold, automatic confirmation,
financial effect, entitlement debit, deadline/grace assumption or production gate change.

Flutter stores refresh authority through platform secure storage; access stays in
memory. One refresh flight, generation fencing, safe local logout and persisted
rotation precede resuming requests. A lost/ambiguous refresh never reuses its previous
single-use token. Commands retain the same key and body on ambiguous transport failure.
API remains authoritative. Arabic/English and RTL, accessible loading/error/empty states,
own Membership/ledger, installments, credit/refunds, inbox, booking and change requests
are provided. Password recovery links to the approved existing browser flow; registration
stays closed by policy. Android/iOS source targets need native toolchains and owner release
identities/signing; a web compile is verification, not native release acceptance.

Tests: scope/injection/roles, pending no-reservation, duplicate/replay, last-seat races,
atomic cancellation/rescheduling and rollback, exact Membership, stale lifecycle/session,
SQL append-only/decision pairing; browser retry and Admin decision; mobile secure rotation,
concurrent 401/refresh, logout races, scoped paths, draft retry, errors and RTL.
