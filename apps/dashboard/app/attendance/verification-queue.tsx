'use client';
import { Actor, useOperations } from '../operations/workspace';
import { useEffect, useState } from 'react';
import {
  CatalogError,
  CatalogWrite,
  dateTime,
  get,
  newWrite,
  write,
} from '../../lib/catalog';
type Row = {
  bookingId: string;
  clientDisplayName: string;
  membershipId: string;
  sessionId: string;
  sessionTypeName: string;
  coachDisplayName: string;
  startsAt: string;
  scheduleRevision: number;
  revision: number;
  submittedAt: string;
  reviewStatus: string;
  balance: number | null;
  ineligibleReason: string | null;
  verification: { adminId: string; verifiedAt: string } | null;
};
export function VerificationQueue({ actor }: { actor: Actor }) {
  const ops = useOperations(actor);
  const [rows, setRows] = useState<Row[]>([]),
    [next, setNext] = useState<string | null>(null),
    [enabled, setEnabled] = useState(false),
    [status, setStatus] = useState('PENDING_REVIEW'),
    [clientId, setClientId] = useState(''),
    [coachId, setCoachId] = useState(''),
    [membershipId, setMembershipId] = useState(''),
    [from, setFrom] = useState(''),
    [until, setUntil] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [retry, setRetry] = useState<CatalogWrite>();
  async function load(after?: string) {
    setBusy(true);
    setMessage('');
    try {
      const q = new URLSearchParams({
        status,
        limit: '50',
        ...(clientId ? { clientId } : {}),
        ...(coachId ? { coachId } : {}),
        ...(membershipId ? { membershipId } : {}),
        ...(from ? { from: from + 'T00:00:00+03:00' } : {}),
        ...(until ? { until: until + 'T00:00:00+03:00' } : {}),
        ...(after ? { after } : {}),
      });
      const p = await ops.read('attendance/verification-queue?' + q);
      setRows((old) => [...(after ? old : []), ...p.items]);
      setNext(p.nextCursor);
      setEnabled(p.verificationEnabled);
    } catch (e) {
      setRows([]);
      setMessage(
        e instanceof CatalogError ? e.code : 'Attendance queue unavailable.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function verify(intent?: CatalogWrite) {
    setBusy(true);
    setMessage('');
    try {
      const result = await ops.send(
        intent?.path,
        intent ? JSON.parse(intent.body) : undefined,
      );
      if (!result) return;
      setRetry(undefined);
      await load();
      setMessage(
        'Attendance verified. The exact membership was updated atomically.',
      );
    } catch (e) {
      if (e instanceof CatalogError && e.status === 401)
        window.location.replace('/?session=expired');
      setRetry(intent);
      setMessage(
        e instanceof CatalogError
          ? e.code +
              ' · No partial verification or debit was committed. Refresh to review the current state.'
          : 'The result could not be confirmed. Retry the same request.',
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (ops.ready) void load();
  }, [ops.ready]);
  if (ops.denied) return <p role="alert">Access changed. Sign in again.</p>;
  if (!ops.ready) return <p role="status">Checking access…</p>;
  return (
    <section
      className="panel m1-operations"
      aria-label="Attendance verification queue"
    >
      <h2>Attendance verification queue</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <label>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option>PENDING_REVIEW</option>
            <option>RETURNED</option>
            <option>VERIFIED</option>
          </select>
        </label>
        <label>
          Client ID
          <input
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
          />
        </label>
        <label>
          Coach ID
          <input value={coachId} onChange={(e) => setCoachId(e.target.value)} />
        </label>
        <label>
          Membership ID
          <input
            value={membershipId}
            onChange={(e) => setMembershipId(e.target.value)}
          />
        </label>
        <label>
          From Riyadh date
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          Before Riyadh date
          <input
            type="date"
            value={until}
            onChange={(e) => setUntil(e.target.value)}
          />
        </label>
        <button disabled={busy || ops.busy}>Filter attendance</button>
      </form>
      {(message || ops.message) && (
        <p role="status">{message || ops.message}</p>
      )}
      {busy && <p role="status">Loading…</p>}
      {!enabled && (
        <p>
          Attendance verification remains closed outside the authorized test
          instance.
        </p>
      )}
      {ops.pending && (
        <button disabled={busy || ops.busy} onClick={() => void verify()}>
          Retry the same verification
        </button>
      )}
      <ul>
        {rows.map((r) => (
          <li key={r.bookingId} data-booking-id={r.bookingId}>
            <h3>
              {r.clientDisplayName} · {r.sessionTypeName}
            </h3>
            <p>
              {r.coachDisplayName} · {dateTime(r.startsAt)} · {r.reviewStatus}
            </p>
            <p>
              Membership {r.membershipId} ·{' '}
              {r.balance === null
                ? 'Time membership, no debit'
                : `Balance ${r.balance}; verification consumes one session`}
            </p>
            <p>
              Coach revision {r.revision} · submitted {dateTime(r.submittedAt)}
            </p>
            <a href={'/attendance?scheduledSessionId=' + r.sessionId}>
              Review submission, return and reaffirmation history
            </a>{' '}
            · <a href="/entitlements">Membership ledger</a>
            {r.ineligibleReason && (
              <p role="note">
                Blocked: {r.ineligibleReason}. Resolve through a separate
                approved Membership or entitlement decision, then refresh.
              </p>
            )}
            {r.verification && (
              <p>
                Verified by {r.verification.adminId} ·{' '}
                {dateTime(r.verification.verifiedAt)}
              </p>
            )}
            {r.reviewStatus === 'PENDING_REVIEW' && (
              <button
                disabled={
                  !enabled ||
                  !!r.ineligibleReason ||
                  busy ||
                  ops.busy ||
                  ops.pending
                }
                onClick={() => {
                  if (
                    window.confirm(
                      `Verify ATTENDED for ${r.clientDisplayName}? ${r.balance === null ? 'This time membership has no numerical debit.' : 'Exactly one unit will be consumed from membership ' + r.membershipId + '.'}`,
                    )
                  )
                    void verify(
                      newWrite(
                        'attendance/sessions/' +
                          r.sessionId +
                          '/participants/' +
                          r.bookingId +
                          '/verify',
                        {
                          membershipId: r.membershipId,
                          expectedScheduleRevision: r.scheduleRevision,
                          expectedRevision: r.revision,
                        },
                      ),
                    );
                }}
              >
                Verify attended
              </button>
            )}
          </li>
        ))}
      </ul>
      {!busy && !rows.length && (
        <p>No attendance records match these filters.</p>
      )}
      {next && (
        <button disabled={busy || ops.busy} onClick={() => void load(next)}>
          Load more attendance
        </button>
      )}
    </section>
  );
}
