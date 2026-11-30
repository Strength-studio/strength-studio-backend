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
type Entry = {
  id: string;
  kind: string;
  units: number;
  createdAt: string;
  verificationId: string | null;
  reversesId: string | null;
};
type Membership = {
  id: string;
  purchaseId: string;
  packageName: string;
  kind: string;
  status: string;
  validFrom: string | null;
  validThrough: string | null;
  allowance: number | null;
  balance: number | null;
  usedSessions: number | null;
  usableSessions: number | null;
  requiresGrantReview: boolean;
};
type Detail = Membership & { entries: Entry[]; nextCursor: string | null };
export function EntitlementsWorkspace({ actor }: { actor: Actor }) {
  const ops = useOperations(actor),
    admin = actor.role === 'ADMIN';
  const [rows, setRows] = useState<Membership[]>([]),
    [next, setNext] = useState<string | null>(null),
    [detail, setDetail] = useState<Detail>(),
    [clientId, setClientId] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [retry, setRetry] = useState<CatalogWrite>(),
    [units, setUnits] = useState(''),
    [reason, setReason] = useState('');
  const root = 'entitlements/memberships';
  function error(e: unknown) {
    if (e instanceof CatalogError) {
      if (e.status === 401) window.location.replace('/?session=expired');
      return e.code === 'ENTITLEMENT_BALANCE_CHANGED'
        ? 'The balance changed. Refresh and review before retrying.'
        : e.code === 'INSUFFICIENT_ENTITLEMENT'
          ? 'This change would leave insufficient units.'
          : e.code;
    }
    return 'The request could not be confirmed.';
  }
  async function load(after?: string) {
    setBusy(true);
    setMessage('');
    try {
      const q = new URLSearchParams({
        limit: '50',
        ...(admin && clientId ? { clientId } : {}),
        ...(after ? { after } : {}),
      });
      const p = await ops.read(root + '?' + q);
      setRows((old) => [...(after ? old : []), ...p.items]);
      setNext(p.nextCursor);
    } catch (e) {
      setRows([]);
      setDetail(undefined);
      setMessage(error(e));
    } finally {
      setBusy(false);
    }
  }
  async function open(id: string, after?: string) {
    setBusy(true);
    try {
      const p = await ops.read(
        root + '/' + id + '?limit=50' + (after ? '&after=' + after : ''),
      );
      setDetail((old) => ({
        ...p,
        entries: [
          ...(after && old?.id === id ? old.entries : []),
          ...p.entries,
        ],
      }));
    } catch (e) {
      setDetail(undefined);
      setMessage(error(e));
    } finally {
      setBusy(false);
    }
  }
  async function save(intent?: CatalogWrite) {
    setBusy(true);
    setMessage('');
    try {
      const result = await ops.send(
        intent?.path,
        intent ? JSON.parse(intent.body) : undefined,
      );
      if (!result) return;
      setRetry(undefined);
      setUnits('');
      setReason('');
      setMessage('Entitlement change recorded.');
      if (detail) await open(detail.id);
      await load();
    } catch (e) {
      setRetry(intent);
      setMessage(error(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (ops.ready) void load();
  }, [ops.ready]);
  if (ops.denied)
    return (
      <main>
        <p role="alert">Access changed. Sign in again.</p>
        <a href="/">Dashboard</a>
      </main>
    );
  if (!ops.ready)
    return (
      <main>
        <p role="status">Checking access…</p>
      </main>
    );
  return (
    <main className="content m1-operations">
      <a href="/">Dashboard</a>
      <h1>{admin ? 'Session entitlements' : 'My memberships and sessions'}</h1>
      {admin && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setDetail(undefined);
            void load();
          }}
        >
          <label>
            Client ID (optional)
            <input
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
            />
          </label>
          <button disabled={busy || ops.busy}>Filter memberships</button>
        </form>
      )}
      {(message || ops.message) && (
        <p role="status">{message || ops.message}</p>
      )}
      {busy && <p role="status">Loading…</p>}
      {ops.pending && (
        <button disabled={busy || ops.busy} onClick={() => void save()}>
          Retry the same entitlement request
        </button>
      )}
      <button disabled={busy || ops.busy} onClick={() => void load()}>
        Refresh memberships
      </button>
      <ul>
        {rows.map((m) => (
          <li key={m.id} data-membership-id={m.id}>
            <button disabled={busy || ops.busy} onClick={() => void open(m.id)}>
              {m.packageName}
            </button>{' '}
            · {m.status} · {m.validFrom} – {m.validThrough}
            <p>
              {m.kind === 'TIME'
                ? 'Time membership · no session units'
                : `Original allowance ${m.allowance ?? 'pending'} · used ${m.usedSessions ?? 0} · ledger balance ${m.balance ?? 0} · usable ${m.usableSessions ?? 0}`}
            </p>
            {m.requiresGrantReview && (
              <p>Initial grant requires Admin review. Units are unavailable.</p>
            )}
          </li>
        ))}
      </ul>
      {!busy && !rows.length && <p>No memberships found.</p>}
      {next && (
        <button disabled={busy || ops.busy} onClick={() => void load(next)}>
          Load more memberships
        </button>
      )}
      {detail && (
        <section className="panel">
          <h2>{detail.packageName} · Session history</h2>
          <p>Membership {detail.id}</p>
          <p>
            Current ledger balance:{' '}
            {detail.balance ?? 'No numerical entitlement'}
          </p>
          <ol>
            {detail.entries.map((e) => (
              <li key={e.id}>
                {e.kind} · {e.units > 0 ? '+' : ''}
                {e.units} · {dateTime(e.createdAt)}
                {e.verificationId && (
                  <span> · Verified attendance {e.verificationId}</span>
                )}
                {e.reversesId && <span> · Reverses {e.reversesId}</span>}
                {admin &&
                  e.kind !== 'REVERSAL' &&
                  !detail.entries.some((r) => r.reversesId === e.id) && (
                    <button
                      disabled={
                        busy || ops.busy || ops.pending || !reason.trim()
                      }
                      onClick={() => {
                        if (
                          window.confirm(
                            'Reverse this exact entry? This is a separate service decision.',
                          )
                        )
                          void save(
                            newWrite(
                              root +
                                '/' +
                                detail.id +
                                '/entries/' +
                                e.id +
                                '/reverse',
                              { reason },
                            ),
                          );
                      }}
                    >
                      Reverse entry with reason below
                    </button>
                  )}
              </li>
            ))}
          </ol>
          {!detail.entries.length && <p>No session entries.</p>}
          {detail.nextCursor && (
            <button
              disabled={busy || ops.busy}
              onClick={() => void open(detail.id, detail.nextCursor!)}
            >
              Load earlier entries
            </button>
          )}
          {admin && detail.balance !== null && !detail.requiresGrantReview && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (
                  window.confirm('Record this signed entitlement adjustment?')
                )
                  void save(
                    newWrite(root + '/' + detail.id + '/adjustments', {
                      kind: 'ADJUSTMENT',
                      units: Number(units),
                      expectedBalance: detail.balance,
                      reason,
                    }),
                  );
              }}
            >
              <h3>Separate Admin entitlement decision</h3>
              <label>
                Signed session units
                <input
                  required
                  type="number"
                  min="-2147483647"
                  max="2147483647"
                  step="1"
                  value={units}
                  onChange={(e) => setUnits(e.target.value)}
                />
              </label>
              <label>
                Reason
                <textarea
                  required
                  maxLength={1000}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              <button
                disabled={
                  busy ||
                  ops.busy ||
                  ops.pending ||
                  !Number(units) ||
                  !reason.trim()
                }
              >
                Record adjustment
              </button>
            </form>
          )}
        </section>
      )}
    </main>
  );
}
