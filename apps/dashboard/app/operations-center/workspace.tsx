"use client";
import { useEffect, useRef, useState } from "react";
import { dateTime } from "../../lib/catalog";
import { Actor, useOperations } from "../operations/workspace";
type Row = Record<string, any>;
const names: Record<string, string> = {
  BOOKING_REVIEW: "Pending bookings",
  BOOKING_CHANGE: "Booking change requests",
  ATTENDANCE_REVIEW: "Attendance verification",
  ATTENDANCE_RETURNED: "Returned attendance",
  MEMBERSHIP_EXPIRED: "Expired Memberships",
  MEMBERSHIP_SUSPENDED: "Suspended Memberships",
  PAYMENT_REVIEW: "Receipt verification",
  UNAPPLIED_FUNDS: "Authorized unapplied funds",
  INSTALLMENT_OVERDUE: "Overdue installments",
  REFUND_REVIEW: "Refund requests",
  REFUND_UNCERTAIN: "Uncertain refunds",
  FINANCIAL_CORRECTION: "Financial corrections",
  NOTIFICATION_FAILED: "Failed notifications",
  NOTIFICATION_PAUSED: "Paused notification delivery",
};
const labels: Record<string, string> = {
  recordedReceipts: "Recorded receipts",
  verifiedReceipts: "Verified receipts",
  authorizedPrincipal: "Authorized payment principal",
  netPurchaseSettlement: "Net purchase settlement",
  spendableUnapplied: "Spendable unapplied funds",
  creditBalance: "Credit balance",
  refundHolds: "Approved refund holds",
  actualRefundPayout: "Actual refund payout",
  returnedPayout: "Returned refund funds",
  outstandingReceivable: "Outstanding receivable",
  overdueInstallments: "Overdue installment amounts",
  purchasesRequiringReview: "Purchases requiring review",
  ledgerUnitsAllStatuses: "Ledger units across all statuses",
  grantCount: "Initial grants",
  consumptionCount: "Verified consumption entries",
  submittedRevisions: "Submitted attendance revisions",
  verifiedParticipants: "Verified participants",
};
function title(key: string) {
  const plain = /^[A-Z_]+$/.test(key)
    ? key.toLowerCase().replaceAll("_", " ")
    : key.replace(/([A-Z])/g, " $1");
  return labels[key] ?? plain.trim().replace(/^./, (s) => s.toUpperCase());
}
function values(data: Row) {
  return (
    <dl className="terms">
      {Object.entries(data)
        .filter(
          ([, v]) =>
            ["string", "number", "boolean"].includes(typeof v) || v === null,
        )
        .map(([k, v]) => (
          <div key={k}>
            <dt>{title(k)}</dt>
            <dd>{v === null ? "Not attested" : String(v)}</dd>
          </div>
        ))}
    </dl>
  );
}
function destination(r: Row) {
  return r.kind === "BOOKING_REVIEW"
    ? "/bookings?scheduledSessionId=" + r.sourceSessionId
    : r.kind === "BOOKING_CHANGE"
      ? "/booking-workflows"
      : r.kind.startsWith("ATTENDANCE")
        ? "/attendance?scheduledSessionId=" + r.sourceSessionId
        : r.kind.startsWith("MEMBERSHIP")
          ? "/memberships"
          : r.kind.startsWith("NOTIFICATION")
            ? "/notifications"
            : r.kind === "INSTALLMENT_OVERDUE"
              ? "/finance"
              : "/financial-integrity";
}
export function OperationsWorkspace({ actor }: { actor: Actor }) {
  const ops = useOperations(actor),
    [tab, setTab] = useState("queues"),
    [kind, setKind] = useState(""),
    [rows, setRows] = useState<Row[]>([]),
    [snapshot, setSnapshot] = useState<Row>(),
    [next, setNext] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [exportId, setExport] = useState(""),
    [reconciliation, setReconciliation] = useState<Row>();
  const readGeneration = useRef(0);
  const disabled = busy || ops.busy || ops.pending;
  async function load(after?: string) {
    const generation = ++readGeneration.current;
    setBusy(true);
    if (!after) {
      setRows([]);
      setSnapshot(undefined);
    }
    try {
      const q = new URLSearchParams({
        limit: "50",
        ...(tab === "queues" && kind ? { kind } : {}),
        ...(after ? { after } : {}),
      });
      const result = await ops.read(
        "operations/" +
          tab +
          (["queues", "audit"].includes(tab) ? "?" + q : ""),
      );
      if (generation !== readGeneration.current) return;
      if (["queues", "audit"].includes(tab)) {
        setRows((old) => [...(after ? old : []), ...result.items]);
        setNext(result.nextCursor);
        setSnapshot(undefined);
      } else {
        setSnapshot(result);
        setRows([]);
        setNext(null);
      }
    } catch (e) {
      if (generation !== readGeneration.current) return;
      setRows([]);
      setSnapshot(undefined);
      ops.setMessage(e instanceof Error ? e.message : "Operations unavailable");
    } finally {
      if (generation === readGeneration.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (ops.ready) void load();
  }, [ops.ready, tab, kind]);
  async function send(path?: string, body?: object) {
    const result = await ops.send(path, body);
    if (result?.exportId) setExport(result.exportId);
  }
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
        <p role="status">{ops.message || "Checking access…"}</p>
        <a href="/operations-center">Reload</a>
      </main>
    );
  return (
    <main className="content m1-operations">
      <a href="/">Dashboard</a>
      <h1>Studio operations center</h1>
      <nav className="button-row">
        <a href="/attendance">Attendance decisions</a>
        <a href="/booking-workflows">Booking changes</a>
        <a href="/finance">Receivables</a>
        <a href="/financial-integrity">Financial decisions</a>
        <a href="/notifications">Notification operations</a>
      </nav>
      <p>
        Reports use persisted records. Financial amounts are SAR. Receipts,
        settlement, credit, refund holds and actual payout are separate;
        receipts are not revenue.
      </p>
      {ops.message && <p role="status">{ops.message}</p>}
      {ops.pending && (
        <button disabled={ops.busy} onClick={() => void send()}>
          Retry the same export request
        </button>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <fieldset disabled={disabled}>
          <label>
            View
            <select
              aria-label="Operations view"
              value={tab}
              onChange={(e) => setTab(e.target.value)}
            >
              <option value="queues">Operational queues</option>
              <option value="report">Persisted reports</option>
              <option value="audit">Operational audit</option>
              <option value="readiness">Readiness</option>
            </select>
          </label>
          {tab === "queues" && (
            <label>
              Queue
              <select
                aria-label="Queue filter"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                <option value="">All work</option>
                {Object.entries(names).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button>Refresh operations</button>
        </fieldset>
      </form>
      {busy && <p role="status">Loading operations…</p>}
      {tab === "queues" && (
        <table>
          <caption>
            Persisted work requiring review · page of at most 50
          </caption>
          <thead>
            <tr>
              <th>Queue</th>
              <th>Client / source</th>
              <th>Status</th>
              <th>SAR</th>
              <th>Review</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.kind + r.id}>
                <td>{names[r.kind]}</td>
                <td>
                  {r.label}
                  <br />
                  <small>{r.id}</small>
                </td>
                <td>{title(r.status)}</td>
                <td>{r.amount ?? "—"}</td>
                <td>
                  <a href={destination(r)}>Open workflow</a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {tab === "audit" && (
        <ol>
          {rows.map((r) => (
            <li key={r.id}>
              <h2>{title(r.action)}</h2>
              <p>
                {dateTime(r.createdAt)} · Actor {r.actorId} · {r.targetType} {r.targetId}
              </p>
              {r.reason && <p>{r.reason}</p>}
              <p>Request {r.requestId}</p>
              {values(r.details ?? {})}
            </li>
          ))}
        </ol>
      )}
      {["queues", "audit"].includes(tab) && !rows.length && !busy && (
        <p>No records in this view.</p>
      )}
      {next && (
        <button disabled={disabled} onClick={() => void load(next)}>
          More operational records
        </button>
      )}
      {snapshot && (
        <section>
          <h2>
            {tab === "report"
              ? "Persisted report snapshot"
              : "Operational readiness"}
          </h2>
          {values(snapshot)}
          {Object.entries(snapshot)
            .filter(([, v]) => v && typeof v === "object")
            .map(([k, v]) => (
              <section className="panel" key={k}>
                <h3>{title(k)}</h3>
                {values(v)}
              </section>
            ))}
        </section>
      )}
      <section className="panel">
        <h2>Independent financial reconciliation</h2>
        <p>
          Compare original sources and canonical postings. No balancing or
          repair is performed.
        </p>
        <button
          disabled={disabled}
          onClick={() =>
            void ops
              .read("finance/reconciliation")
              .then(setReconciliation)
              .catch((e) => ops.setMessage(e.message))
          }
        >
          Run financial reconciliation
        </button>
        {reconciliation && (
          <>
            {values(reconciliation)}
            {reconciliation.issues?.map((r: Row, i: number) => (
              <p key={i}>
                {r.code} · {r.id}
              </p>
            ))}
          </>
        )}
      </section>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget),
            type = String(data.get("type")),
            reason = String(data.get("reason"));
          const body = {
            type,
            reason,
            ...(type === "QUEUES"
              ? { limit: 50, ...(kind ? { kind } : {}) }
              : type === "AUDIT"
                ? { limit: 50 }
                : {}),
          };
          if (
            window.confirm(
              "Create this bounded JSON snapshot for your own Admin download?",
            )
          )
            void send("operations/exports", body);
        }}
      >
        <fieldset disabled={disabled}>
          <legend>Audited JSON export</legend>
          <label>
            Export
            <select name="type">
              <option value="REPORT">Current persisted report totals</option>
              <option value="QUEUES">
                First 50 records of selected queue filter
              </option>
              <option value="AUDIT">First 50 operational audit records</option>
            </select>
          </label>
          <label>
            Reason
            <input name="reason" required maxLength={500} />
          </label>
          <button>Create reviewed export</button>
        </fieldset>
      </form>
      {exportId && (
        <a download href={"/api/studio/v1/operations/exports/" + exportId}>
          Download my JSON snapshot
        </a>
      )}
    </main>
  );
}
