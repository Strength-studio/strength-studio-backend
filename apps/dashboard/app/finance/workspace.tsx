"use client";
import { canOperate } from "../../lib/staff-access";
import { useEffect, useState } from "react";
import { Actor, useOperations } from "../operations/workspace";
import { dateTime } from "../../lib/catalog";
type Installment = {
  id: string;
  sequence: number;
  originalDueOn: string;
  effectiveDueOn: string;
  dueRevision: number;
  scheduledAmount: string;
  obligationAmount?: string;
  paidAmount: string;
  outstandingAmount: string;
  status: string;
  dueHistory: {
    id: string;
    revision: number;
    dueOn: string;
    createdAt: string;
    reason?: string;
    actorId?: string;
  }[];
};
type Purchase = {
  clientDisplayName: string;
  id: string;
  clientId: string;
  packageName: string;
  currency: string;
  originalAmount: string | null;
  obligationAmount: string | null;
  settledAmount: string | null;
  outstandingAmount: string | null;
  overdueAmount: string | null;
  requiresReview?: boolean;
  planId: string | null;
  installments: Installment[];
};
type Detail = Purchase & {
  allocations: {
    id: string;
    amount: string;
    installmentId: string | null;
    createdAt: string;
  }[];
  settlementAdjustments?: {
    id: string;
    kind: string;
    amount: string;
    installmentId?: string | null;
    reason?: string | null;
    createdAt: string;
  }[];
  settlementAdjustmentsHasMore?: boolean;
  nextCursor: string | null;
};
export function FinanceWorkspace({ actor }: { actor: Actor }) {
  const ops = useOperations(actor),
    admin = actor.role === "ADMIN",
    installments = canOperate(actor, "installment.manage");
  const [rows, setRows] = useState<Purchase[]>([]),
    [next, setNext] = useState<string | null>(null),
    [detail, setDetail] = useState<Detail>(),
    [clientId, setClientId] = useState(""),
    [overdue, setOverdue] = useState(""),
    [businessDate, setBusinessDate] = useState(""),
    [busy, setBusy] = useState(false),
    [lastPayment, setLastPayment] = useState<{
      paymentId: string;
      status: string;
    }>(),
    [notice, setNotice] = useState("");
  async function load(after?: string) {
    setBusy(true);
    try {
      const q = new URLSearchParams({
        limit: "50",
        ...(clientId && admin ? { clientId } : {}),
        ...(overdue ? { overdue } : {}),
        ...(after ? { after } : {}),
      });
      const page = await ops.read("finance/purchases?" + q);
      setRows((old) => [...(after ? old : []), ...page.items]);
      setNext(page.nextCursor);
      setBusinessDate(page.businessDate);
    } catch (e) {
      setRows([]);
      ops.setMessage(
        e instanceof Error ? e.message : "Could not load receivables.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function open(id: string, after?: string) {
    if (ops.pending && detail?.id !== id) return;
    if (detail?.id !== id) setLastPayment(undefined);
    setBusy(true);
    setNotice("");
    try {
      const page = await ops.read(
        "finance/purchases/" +
          id +
          "?limit=50" +
          (after ? "&after=" + after : ""),
      );
      setDetail((old) => ({
        ...page,
        allocations: [
          ...(after && old?.id === id ? old.allocations : []),
          ...page.allocations,
        ],
      }));
    } catch (e) {
      setDetail(undefined);
      ops.setMessage(
        e instanceof Error ? e.message : "Could not load purchase.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function change(path?: string, body?: object) {
    const result = await ops.send(path, body);
    if (result) {
      if (result.paymentId) setLastPayment(result);
      if (detail) await open(detail.id);
      await load();
      setNotice(
        "Financial history updated. Membership decisions remain separate.",
      );
    }
    return result;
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
  const disabled = busy || ops.busy || ops.pending;
  return (
    <main className="content m1-operations">
      <a href="/">Dashboard</a> ·{" "}
      <a href="/financial-integrity">Credit, refunds and financial history</a>
      <h1>
        {admin
          ? "Receivables and installments"
          : "My payments and installments"}
      </h1>
      <p>Currency SAR · Riyadh business date {businessDate}</p>
      {ops.message && <p role="status">{ops.message}</p>}
      {notice && <p role="status">{notice}</p>}
      {ops.pending && (
        <button disabled={ops.busy} onClick={() => void change()}>
          Retry the same financial request
        </button>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setDetail(undefined);
          void load();
        }}
      >
        {admin && (
          <label>
            Client ID
            <input
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
            />
          </label>
        )}
        <label>
          Receivable filter
          <select value={overdue} onChange={(e) => setOverdue(e.target.value)}>
            <option value="">All purchases</option>
            <option value="true">Overdue installments</option>
            <option value="false">No overdue installments</option>
          </select>
        </label>
        <button disabled={disabled}>Refresh receivables</button>
      </form>
      {busy && <p role="status">Loading…</p>}
      <ul>
        {rows.map((p) => (
          <li key={p.id} data-purchase-id={p.id}>
            <button disabled={disabled} onClick={() => void open(p.id)}>
              {p.packageName}
            </button>
            <p>
              {admin && <span>{p.clientDisplayName} · </span>}
              {p.requiresReview ? (
                "Requires Admin review of frozen purchase terms. Amounts unavailable."
              ) : (
                <>
                  Agreed {p.originalAmount} · Paid/allocated {p.settledAmount} ·
                  Outstanding {p.outstandingAmount} · Overdue {p.overdueAmount}{" "}
                  SAR
                </>
              )}
            </p>
          </li>
        ))}
      </ul>
      {!busy && !rows.length && <p>No purchases match these filters.</p>}
      {next && (
        <button disabled={disabled} onClick={() => void load(next)}>
          Load more receivables
        </button>
      )}
      {detail && (
        <section className="panel" aria-label="Purchase installment details">
          <h2>{detail.packageName}</h2>
          <p>Purchase {detail.id}</p>
          <p>
            {detail.requiresReview ? (
              "Requires Admin review of frozen purchase terms. Amounts unavailable."
            ) : (
              <>
                Original agreement {detail.originalAmount} SAR · Current
                obligation {detail.obligationAmount} SAR · Outstanding{" "}
                {detail.outstandingAmount} SAR
              </>
            )}
          </p>
          {admin && (
            <a href={"/purchase-funding?purchaseId=" + detail.id}>
              Admin funding and service review
            </a>
          )}
          {detail.installments.length ? (
            <ol>
              {detail.installments.map((i) => (
                <li key={i.id} data-installment-id={i.id}>
                  <h3>
                    Installment {i.sequence} · {i.status}
                  </h3>
                  <p>
                    Original due {i.originalDueOn} · Effective due{" "}
                    {i.effectiveDueOn}
                  </p>
                  <p>
                    Scheduled {i.scheduledAmount}
                    {i.obligationAmount &&
                      i.obligationAmount !== i.scheduledAmount && (
                        <> · Obligation {i.obligationAmount}</>
                      )}{" "}
                    · Paid {i.paidAmount} · Outstanding {i.outstandingAmount}{" "}
                    SAR
                  </p>
                  {i.dueHistory.length > 0 && (
                    <ul>
                      {i.dueHistory.map((r) => (
                        <li key={r.revision}>
                          Due date revision {r.revision}: {r.dueOn} ·{" "}
                          {dateTime(r.createdAt)}
                          {r.reason && <span> · {r.reason}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                  {i.dueHistory.length >= 5 && (
                    <InstallmentHistory id={i.id} read={ops.read} />
                  )}
                  {installments && (
                    <DueForm
                      key={i.id + ":" + i.dueRevision}
                      installment={i}
                      disabled={disabled}
                      change={change}
                    />
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p>No installment schedule has been recorded.</p>
          )}
          {installments && !detail.planId && Number(detail.originalAmount) > 0 && (
            <ScheduleForm
              purchase={detail}
              disabled={disabled}
              change={change}
            />
          )}
          <h3>Allocation history</h3>
          <ul>
            {detail.allocations.map((a) => (
              <li key={a.id}>
                {a.amount} SAR ·{" "}
                {a.installmentId
                  ? "Installment " + a.installmentId
                  : "Purchase allocation"}{" "}
                · {dateTime(a.createdAt)}
              </li>
            ))}
          </ul>
          {!detail.allocations.length && (
            <p>No payments have been allocated.</p>
          )}
          {detail.nextCursor && (
            <button
              disabled={busy}
              onClick={() => void open(detail.id, detail.nextCursor!)}
            >
              Load earlier allocations
            </button>
          )}
          {detail.settlementAdjustments &&
            detail.settlementAdjustments.length > 0 && (
              <>
                <h3>Settlement adjustments</h3>
                <ul>
                  {detail.settlementAdjustments.map((adj) => (
                    <li key={adj.id}>
                      {adj.kind} · {adj.amount} SAR · {dateTime(adj.createdAt)}
                      {adj.reason ? " · " + adj.reason : ""}
                    </li>
                  ))}
                </ul>
                {detail.settlementAdjustmentsHasMore && (
                  <p>
                    Additional settlement adjustments exist. Review complete
                    history in{" "}
                    <a href="/financial-integrity">Financial integrity</a>.
                  </p>
                )}
              </>
            )}
          {(admin || ["payment.record", "payment.verify", "payment.allocate"].some(p => canOperate(actor,p))) && !detail.requiresReview && (
            <ReceiptAndAllocation
              key={detail.id}
              purchase={detail}
              lastPayment={lastPayment}
              disabled={disabled}
              change={change}
            />
          )}
        </section>
      )}
    </main>
  );
}
type Change = (path?: string, body?: object) => Promise<any>;
function ScheduleForm({
  purchase,
  disabled,
  change,
}: {
  purchase: Detail;
  disabled: boolean;
  change: Change;
}) {
  const [lines, setLines] = useState([
      { amount: "", dueOn: "" },
      { amount: "", dueOn: "" },
    ]),
    [evidence, setEvidence] = useState("");
  return (
    <form
      aria-label="Installment schedule"
      onSubmit={(e) => {
        e.preventDefault();
        if (
          window.confirm(
            "Record this agreed schedule? Original amounts and dates will be immutable.",
          )
        )
          void change("finance/purchases/" + purchase.id + "/installments", {
            installments: lines,
            agreementEvidence: evidence,
          });
      }}
    >
      <h3>Record an agreed installment schedule</h3>
      <p>
        The schedule must total {purchase.originalAmount} SAR. Record it before
        allocating funds. Existing allocations require separate explicit
        financial decisions.
      </p>
      {lines.map((line, index) => (
        <fieldset key={index} disabled={disabled}>
          <legend>Installment {index + 1}</legend>
          <label>
            Amount (SAR)
            <input
              required
              inputMode="decimal"
              name={"amount-" + index}
              value={line.amount}
              onChange={(e) =>
                setLines((old) =>
                  old.map((x, j) =>
                    j === index ? { ...x, amount: e.target.value } : x,
                  ),
                )
              }
            />
          </label>
          <label>
            Original due date
            <input
              required
              type="date"
              name={"due-" + index}
              value={line.dueOn}
              onChange={(e) =>
                setLines((old) =>
                  old.map((x, j) =>
                    j === index ? { ...x, dueOn: e.target.value } : x,
                  ),
                )
              }
            />
          </label>
          {lines.length > 1 && (
            <button
              type="button"
              onClick={() =>
                setLines((old) => old.filter((_, j) => j !== index))
              }
            >
              Remove installment
            </button>
          )}
        </fieldset>
      ))}
      <button
        type="button"
        disabled={disabled || lines.length >= 60}
        onClick={() => setLines((old) => [...old, { amount: "", dueOn: "" }])}
      >
        Add installment
      </button>
      <label>
        Agreement reference or supporting evidence
        <textarea
          required
          maxLength={2000}
          name="scheduleEvidence"
          value={evidence}
          disabled={disabled}
          onChange={(e) => setEvidence(e.target.value)}
        />
      </label>
      <button
        disabled={
          disabled || !evidence.trim() || Number(purchase.settledAmount) !== 0
        }
      >
        Record installment schedule
      </button>
    </form>
  );
}
function DueForm({
  installment: i,
  disabled,
  change,
}: {
  installment: Installment;
  disabled: boolean;
  change: Change;
}) {
  const [dueOn, setDueOn] = useState(i.effectiveDueOn),
    [reason, setReason] = useState("");
  return (
    <form
      aria-label={"Revise installment " + i.sequence + " due date"}
      onSubmit={(e) => {
        e.preventDefault();
        if (
          window.confirm(
            "Record a reasoned due-date revision? The original due date will remain in history.",
          )
        )
          void change("finance/installments/" + i.id + "/due-date", {
            dueOn,
            expectedRevision: i.dueRevision,
            reason,
          });
      }}
    >
      <label>
        Revised due date
        <input
          type="date"
          required
          name="dueOn"
          value={dueOn}
          disabled={disabled}
          onChange={(e) => setDueOn(e.target.value)}
        />
      </label>
      <label>
        Reason
        <textarea
          required
          maxLength={500}
          name="dueReason"
          value={reason}
          disabled={disabled}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <button disabled={disabled || !reason.trim()}>Revise due date</button>
    </form>
  );
}
function ReceiptAndAllocation({
  purchase,
  lastPayment,
  disabled,
  change,
}: {
  purchase: Detail;
  lastPayment?: { paymentId: string; status: string };
  disabled: boolean;
  change: Change;
}) {
  const [paymentId, setPaymentId] = useState(""),
    [recorded, setRecorded] = useState(false),
    [verified, setVerified] = useState(false),
    [authorized, setAuthorized] = useState(false),
    [review, setReview] = useState(""),
    [amount, setAmount] = useState(""),
    [allocationAmount, setAllocationAmount] = useState(""),
    [target, setTarget] = useState(""),
    [method, setMethod] = useState("CASH"),
    [reference, setReference] = useState(""),
    [namespaceId, setNamespaceId] = useState(""),
    [identifier, setIdentifier] = useState(""),
    [receivedAt, setReceivedAt] = useState("");
  useEffect(() => {
    if (lastPayment) {
      setPaymentId(lastPayment.paymentId);
      setRecorded(true);
      setVerified(["VERIFIED", "AUTHORIZED"].includes(lastPayment.status));
      setAuthorized(lastPayment.status === "AUTHORIZED");
    }
  }, [lastPayment]);
  return (
    <section>
      <h3>Manual payment and explicit allocation</h3>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const result = await change("payments", {
            clientId: purchase.clientId,
            intakeId: crypto.randomUUID(),
            amount,
            currency: "SAR",
            method,
            receivedAt: new Date(receivedAt + "+03:00").toISOString(),
            ...(reference ? { reference } : {}),
            ...(namespaceId || identifier
              ? {
                  receiptNamespaceId: namespaceId,
                  receiptIdentifier: identifier,
                }
              : {}),
          });
          if (result?.paymentId) {
            setPaymentId(result.paymentId);
            setRecorded(true);
            setVerified(false);
            setAuthorized(false);
          }
        }}
      >
        <label>
          Receipt amount (SAR)
          <input
            required
            value={amount}
            disabled={disabled}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <label>
          Method
          <select
            value={method}
            disabled={disabled}
            onChange={(e) => setMethod(e.target.value)}
          >
            {["CASH", "BANK_TRANSFER", "MADA", "STC_PAY"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Received at (Riyadh)
          <input
            required
            type="datetime-local"
            step="1"
            value={receivedAt}
            disabled={disabled}
            onChange={(e) => setReceivedAt(e.target.value)}
          />
        </label>
        <label>
          External evidence reference
          <input
            maxLength={200}
            value={reference}
            disabled={disabled}
            onChange={(e) => setReference(e.target.value)}
          />
        </label>
        <label>
          Controlled receipt namespace ID (optional)
          <input
            value={namespaceId}
            disabled={disabled}
            onChange={(e) => setNamespaceId(e.target.value)}
          />
        </label>
        <label>
          Exact physical receipt identifier (with namespace)
          <input
            value={identifier}
            maxLength={200}
            disabled={disabled}
            onChange={(e) => setIdentifier(e.target.value)}
          />
        </label>
        <button disabled={disabled}>Record receipt</button>
      </form>
      <label>
        Payment ID
        <input
          value={paymentId}
          disabled={disabled}
          onChange={(e) => {
            setPaymentId(e.target.value);
            setRecorded(false);
            setVerified(false);
            setAuthorized(false);
          }}
        />
      </label>
      {recorded && (
        <p>Receipt recorded. Verification and allocation remain separate.</p>
      )}
      <button
        disabled={disabled || !paymentId || verified}
        onClick={async () => {
          const r = await change("payments/" + paymentId + "/verify", {});
          if (r) setVerified(true);
        }}
      >
        Verify receipt
      </button>
      {verified && (
        <p>
          Receipt verified. Review its evidence before separate spending
          authorization.
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (
            window.confirm(
              "Authorize this verified receipt after the recorded duplicate-source and evidence review?",
            )
          )
            void change("payments/" + paymentId + "/authorize", {
              evidenceExceptionReason: review,
            }).then((r) => {
              if (r) setAuthorized(true);
            });
        }}
      >
        <label>
          Evidence and duplicate-source review
          <input
            name="authorizationReason"
            required
            maxLength={1000}
            value={review}
            disabled={disabled}
            onChange={(e) => setReview(e.target.value)}
          />
        </label>
        <button disabled={disabled || !paymentId || authorized}>
          Authorize verified receipt
        </button>
      </form>
      {authorized && <p>Receipt authorized for explicit allocation.</p>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (
            window.confirm(
              "Allocate this exact amount from the selected payment?",
            )
          )
            void change("payments/" + paymentId + "/allocations", {
              purchaseId: purchase.id,
              amount: allocationAmount,
              ...(target ? { installmentId: target } : {}),
            });
        }}
      >
        <label>
          Amount to allocate (SAR)
          <input
            required
            value={allocationAmount}
            disabled={disabled}
            onChange={(e) => setAllocationAmount(e.target.value)}
          />
        </label>
        <label>
          Allocation target
          <select
            required={!!purchase.planId}
            value={target}
            disabled={disabled}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="">
              {purchase.planId ? "Select installment" : "Purchase balance"}
            </option>
            {purchase.installments.map((i) => (
              <option key={i.id} value={i.id}>
                Installment {i.sequence} · Due {i.effectiveDueOn} · Outstanding{" "}
                {i.outstandingAmount} SAR
              </option>
            ))}
          </select>
        </label>
        <button disabled={disabled || !paymentId || !authorized}>
          Allocate payment
        </button>
      </form>
    </section>
  );
}

function InstallmentHistory({
  id,
  read,
}: {
  id: string;
  read: (path: string) => Promise<any>;
}) {
  const [rows, setRows] = useState<Installment["dueHistory"]>([]),
    [next, setNext] = useState<string | null>(),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  async function load(after?: string) {
    setBusy(true);
    try {
      const page = await read(
        "finance/installments/" +
          id +
          "/history?limit=50" +
          (after ? "&after=" + after : ""),
      );
      setRows((old) => [...(after ? old : []), ...page.items]);
      setNext(page.nextCursor);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "History unavailable");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <p>{message}</p>
      <button disabled={busy} onClick={() => void load()}>
        Read complete due-date history
      </button>
      <ul>
        {rows.map((r) => (
          <li key={r.id}>
            Revision {r.revision} · {r.dueOn} · {dateTime(r.createdAt)}
            {r.reason && " · " + r.reason}
          </li>
        ))}
      </ul>
      {next && (
        <button disabled={busy} onClick={() => void load(next)}>
          Earlier due-date revisions
        </button>
      )}
    </section>
  );
}
