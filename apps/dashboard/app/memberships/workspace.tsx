'use client';
import { canOperate } from '../../lib/staff-access';
import { useEffect, useState } from 'react';
import { dateTime } from '../../lib/catalog';
import {
  Actor,
  OperationsNavigation,
  useOperations,
} from '../operations/workspace';
type Membership = {
  id: string;
  clientId: string;
  purchaseId: string;
  clientName: string;
  packageName: string | null;
  status: string;
  revision: number;
  validFrom: string | null;
  originalValidThrough: string | null;
  effectiveValidThrough: string | null;
  suspendedFrom: string | null;
  resumeOn: string | null;
  terminatedAt: string | null;
  initialSessionAllowance: number | null;
};
type History = {
  id: string;
  kind: string;
  revision: number;
  actorId: string;
  reason: string;
  createdAt: string;
  result: Membership;
};
type ConfirmedBookings = {
  items: {
    id: string;
    scheduledSessionId: string;
    startsAt: string;
    endsAt: string;
    sessionTypeName: string;
  }[];
  total: number;
  nextCursor: string | null;
};
export function MembershipWorkspace({ actor }: { actor: Actor }) {
  const ops = useOperations(actor),
    [items, setItems] = useState<Membership[]>([]),
    [selected, setSelected] = useState<Membership>(),
    [history, setHistory] = useState<History[]>([]),
    [bookings, setBookings] = useState<ConfirmedBookings>(),
    [kind, setKind] = useState('extend'),
    [filter, setFilter] = useState(''),
    [loaded, setLoaded] = useState(false),
    [next, setNext] = useState<string | null>(null);
  async function load(after?: string) {
    try {
      const result = await ops.read(
        'memberships?limit=200' + (after ? '&after=' + after : ''),
      );
      setItems((previous) =>
        after ? [...previous, ...result.items] : result.items,
      );
      setNext(result.nextCursor);
      setLoaded(true);
    } catch (e) {
      ops.setMessage(
        e instanceof Error ? e.message : 'Could not load Memberships.',
      );
    }
  }
  async function detail(id: string) {
    try {
      const result = await ops.read('memberships/' + id);
      setSelected(result.membership);
      setHistory(result.history);
      setBookings(result.confirmedBookings);
    } catch (e) {
      ops.setMessage(
        e instanceof Error ? e.message : 'Could not load history.',
      );
    }
  }
  async function moreBookings() {
    if (!selected || !bookings?.nextCursor) return;
    try {
      const page = await ops.read(
        'memberships/' +
          selected.id +
          '/confirmed-bookings?after=' +
          bookings.nextCursor,
      );
      setBookings((previous) => ({
        ...page,
        items: [...(previous?.items ?? []), ...page.items],
      }));
    } catch {
      ops.setMessage(
        'Could not load confirmed bookings. Refresh the Membership to retry.',
      );
    }
  }
  useEffect(() => {
    if (ops.ready && canOperate(actor,'membership.manage')) {
      void load();
      if (selected) void detail(selected.id);
    }
  }, [ops.ready]);
  if (ops.denied)
    return (
      <main className="entry">
        <p role="alert">Access changed. Sign in again.</p>
        <a href="/">Sign in</a>
      </main>
    );
  if (!ops.ready)
    return (
      <main className="entry">
        <p role="status">Checking access… {ops.message}</p>
      </main>
    );
  const blocked = ops.busy || ops.pending;
  async function refreshed() {
    await load();
    if (selected) await detail(selected.id);
  }
  return (
    <main className="content m1-operations">
      <OperationsNavigation />
      <h1>Membership lifecycle</h1>
      {canOperate(actor,'membership.activate') && <form onSubmit={e => {
        e.preventDefault(); const data=new FormData(e.currentTarget); const id=String(data.get('purchaseId')).trim();
        if (!/^[0-9a-f-]{36}$/i.test(id)) {ops.setMessage('Enter a valid purchase ID.');return;}
        void ops.send('purchases/'+id+'/activate-membership',{}).then(result=>{if(result)ops.setMessage('Membership activated.');});
      }}><fieldset disabled={ops.busy||ops.pending}><legend>Activate a fully funded purchase</legend>
      <label>Purchase ID<input required name="purchaseId" /></label><button>Activate Membership</button>
      <p>Underfunded activation requires a separate Admin exception.</p></fieldset></form>}

      <p>
        Validity dates use Asia/Riyadh. Suspension keeps the expiration date.
        Extension, booking decisions and financial reviews are separate actions.
      </p>
      {ops.message && (
        <p role="status">
          {ops.message === 'CONFIRMED_BOOKINGS_REQUIRE_DECISION'
            ? 'This change affects upcoming or in-progress confirmed bookings. Make explicit booking decisions first, then retry. No booking was cancelled.'
            : ops.message}
        </p>
      )}
      {ops.pending && (
        <button
          disabled={ops.busy}
          onClick={() =>
            void ops.send().then((result) => {
              if (result) void refreshed();
            })
          }
        >
          Retry original request
        </button>
      )}
      <button disabled={ops.busy} onClick={() => void refreshed()}>
        Refresh Memberships
      </button>
      <label>
        Operational queue
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All loaded Memberships</option>
          {[
            'PENDING_ACTIVATION',
            'SCHEDULED',
            'ACTIVE',
            'SUSPENDED',
            'EXPIRED',
            'TERMINATED',
          ].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      {!loaded ? (
        <p role="status">Loading Memberships…</p>
      ) : !items.filter((m) => !filter || m.status === filter).length ? (
        <p>No Memberships in this queue.</p>
      ) : (
        <ul>
          {items
            .filter((m) => !filter || m.status === filter)
            .map((m) => (
              <li key={m.id}>
                <button
                  className="text-button"
                  onClick={() => void detail(m.id)}
                >
                  {m.clientName} — {m.packageName ?? m.id}
                </button>{' '}
                — {m.status}, through{' '}
                {m.effectiveValidThrough ?? 'not activated'}
              </li>
            ))}
        </ul>
      )}
      {next && (
        <button disabled={blocked} onClick={() => void load(next)}>
          Load more Memberships
        </button>
      )}
      {selected && (
        <section className="panel" key={selected.id}>
          <h2>
            {selected.clientName}: {selected.packageName}
          </h2>
          <p>
            Status: {selected.status}. Revision {selected.revision}.
          </p>
          <p>
            Original validity: {selected.validFrom ?? '—'} through{' '}
            {selected.originalValidThrough ?? '—'}. Effective expiration:{' '}
            {selected.effectiveValidThrough ?? '—'}.
          </p>
          {selected.suspendedFrom && (
            <p>
              Latest suspension: {selected.suspendedFrom}, resumes{' '}
              {selected.resumeOn ?? 'by explicit Admin action'}.
            </p>
          )}
          {selected.terminatedAt && (
            <p>
              Terminated: {dateTime(selected.terminatedAt)}.
            </p>
          )}
          <p>
            <a href={'/purchase-funding?purchaseId=' + selected.purchaseId}>
              Review purchase and activation
            </a>{' '}
            · <a href={'/clients/' + selected.clientId}>Client profile</a> ·{' '}
            <a href="/bookings">Booking decisions</a>
          </p>
          {!['PENDING_ACTIVATION', 'TERMINATED'].includes(selected.status) && (
            <form
              key={selected.revision + ':' + kind}
              onSubmit={async (e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget),
                  body: Record<string, unknown> = {
                    expectedRevision: selected.revision,
                    reason: data.get('reason'),
                  };
                if (kind === 'extend')
                  body.validThrough = data.get('validThrough');
                if (kind === 'suspend') {
                  body.startsOn = data.get('startsOn');
                  body.resumeOn = data.get('resumeOn') || null;
                }
                const result = await ops.send(
                  'memberships/' + selected.id + '/lifecycle/' + kind,
                  body,
                );
                if (result) await refreshed();
              }}
            >
              <label>
                Lifecycle operation
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value)}
                  disabled={blocked}
                >
                  <option value="extend">Extend validity</option>
                  <option value="suspend">Suspend</option>
                  <option value="resume">Resume open-ended suspension</option>
                  <option value="terminate">Terminate now</option>
                </select>
              </label>
              {kind === 'extend' && (
                <label>
                  New expiration date
                  <input
                    name="validThrough"
                    type="date"
                    required
                    disabled={blocked}
                  />
                </label>
              )}
              {kind === 'suspend' && (
                <>
                  <label>
                    Suspension starts on
                    <input
                      name="startsOn"
                      type="date"
                      required
                      disabled={blocked}
                    />
                  </label>
                  <label>
                    Resume on (leave empty for manual resumption)
                    <input name="resumeOn" type="date" disabled={blocked} />
                  </label>
                  <p>
                    End-dated suspension resumes at the start of the selected
                    date. It does not extend validity.
                  </p>
                </>
              )}
              {kind === 'terminate' && (
                <p>
                  Termination is final. Review remaining sessions and any
                  financial consequences separately. No refund or purchase
                  cancellation is created.
                </p>
              )}
              <label>
                Reason
                <input
                  name="reason"
                  required
                  maxLength={500}
                  disabled={blocked}
                />
              </label>
              <label>
                <input
                  name="confirm"
                  type="checkbox"
                  required
                  disabled={blocked}
                />
                I reviewed this operation and its booking and financial context.
              </label>
              <button disabled={blocked}>Confirm lifecycle change</button>
            </form>
          )}
          <h3>
            Upcoming or in-progress confirmed bookings ({bookings?.total ?? 0})
          </h3>
          {selected.initialSessionAllowance !== null && (
            <p>
              Initial session allowance: {selected.initialSessionAllowance}.
              Review attendance and session use separately.
            </p>
          )}
          {bookings?.items.length ? (
            <ul>
              {bookings.items.map((booking) => (
                <li key={booking.id}>
                  <a
                    href={
                      '/bookings?scheduledSessionId=' +
                      booking.scheduledSessionId
                    }
                  >
                    {booking.sessionTypeName} —{' '}
                    {new Date(booking.startsAt).toLocaleString('en', {
                      timeZone: 'Asia/Riyadh',
                    })}{' '}
                    (Riyadh)
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p>No upcoming or in-progress confirmed bookings.</p>
          )}
          {bookings?.nextCursor && (
            <button disabled={blocked} onClick={() => void moreBookings()}>
              Load more confirmed bookings
            </button>
          )}
          <h3>Immutable lifecycle history</h3>
          {history.length ? (
            <ol>
              {history.map((event) => (
                <li key={event.id}>
                  <p>
                    {event.kind} — revision {event.revision},{' '}
                    {dateTime(event.createdAt)}, Admin{' '}
                    {event.actorId}
                  </p>
                  <p>
                    {event.reason}. Result: {event.result.status}; effective
                    expiration {event.result.effectiveValidThrough}.
                  </p>
                </li>
              ))}
            </ol>
          ) : (
            <p>No lifecycle changes. Original activation dates remain above.</p>
          )}
        </section>
      )}
    </main>
  );
}
