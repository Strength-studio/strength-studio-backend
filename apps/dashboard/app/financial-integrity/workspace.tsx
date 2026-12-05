"use client";
import { canOperate } from "../../lib/staff-access";
import { useEffect, useState } from "react";
import { Actor, useOperations } from "../operations/workspace";
type Row = Record<string, any>;
type Field = {
  name: string;
  label: string;
  required?: boolean;
  options?: string[];
  type?: string;
};
const amount: Field = { name: "amount", label: "Amount (SAR)", required: true };
const reason: Field = { name: "reason", label: "Reason", required: true };
const purchase: Field = {
  name: "purchaseId",
  label: "Exact purchase ID",
  required: true,
};
const installment: Field = {
  name: "installmentId",
  label: "Installment ID (required for a scheduled purchase)",
};
const proof: Field[] = [
  { name: "evidenceRef", label: "External evidence reference" },
  {
    name: "evidenceExceptionReason",
    label: "Evidence exception and review reason (if no reference)",
  },
];
function title(key: string) {
  return key
    .replace(/([A-Z])/g, " $1")
    .replaceAll("_", " ")
    .replace(/^./, (s) => s.toUpperCase());
}
function Evidence({ data }: { data: Row }) {
  return (
    <dl className="terms">
      {Object.entries(data)
        .filter(
          ([k, v]) =>
            !["claimToken"].includes(k) &&
            (typeof v === "string" ||
              typeof v === "boolean" ||
              typeof v === "number"),
        )
        .map(([k, v]) => (
          <div key={k}>
            <dt>{title(k)}</dt>
            <dd>{String(v)}</dd>
          </div>
        ))}
    </dl>
  );
}
function ActionForm({
  label,
  fields,
  disabled,
  submit,
}: {
  label: string;
  fields: Field[];
  disabled: boolean;
  submit: (body: Row) => Promise<unknown>;
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if(disabled)return;
        const form = e.currentTarget;
        const values = Object.fromEntries(
          [...new FormData(form)]
            .filter(([, v]) => String(v).trim())
            .map(([k, v]) => [k, String(v).trim()]),
        );
        if (
          !window.confirm(
            label + "? Review the exact sources and amounts before confirming.",
          )
        )
          return;
        void submit(values).then((result) => {
          if (result) form.reset();
        });
      }}
    >
      <h3>{label}</h3>
      <fieldset disabled={disabled}>
        {fields.map((f) => (
          <label key={f.name}>
            {f.label}
            {f.options ? (
              <select name={f.name} required={f.required}>
                {f.options.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            ) : (
              <input
                name={f.name}
                required={f.required}
                type={f.type ?? "text"}
                maxLength={
                  f.name === "reason" || f.name === "evidenceExceptionReason"
                    ? 1000
                    : 200
                }
              />
            )}
          </label>
        ))}
        <button>{label}</button>
      </fieldset>
    </form>
  );
}
export function FinancialWorkspace({ actor }: { actor: Actor }) {
  const ops = useOperations(actor),
    admin = actor.role === "ADMIN",
    staff = actor.role === "STAFF" && !canOperate(actor,"finance.read");
  const [tab, setTab] = useState("payments"),
    [clientId, setClientId] = useState(""),
    [rows, setRows] = useState<Row[]>([]),
    [next, setNext] = useState<string | null>(null),
    [selected, setSelected] = useState<Row>(),
    [busy, setBusy] = useState(!staff),
    [report, setReport] = useState<Row>();
  const disabled = busy || ops.busy || ops.pending;
  async function load(after?: string) {
    setBusy(true);
    try {
      const q = new URLSearchParams({
        limit: "25",
        ...(admin && clientId && tab !== "receipt-namespaces"
          ? { clientId }
          : {}),
        ...(after ? { after } : {}),
      });
      const result = await ops.read("finance/" + tab + "?" + q);
      setRows((old) => [...(after ? old : []), ...result.items]);
      setNext(result.nextCursor);
    } catch (e) {
      setRows([]);
      ops.setMessage(
        e instanceof Error ? e.message : "Could not read financial history.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function open(id: string) {
    if (ops.pending && id !== selected?.id) return;
    setBusy(true);
    try {
      setSelected(await ops.read("finance/" + tab + "/" + id));
    } catch (e) {
      setSelected(undefined);
      ops.setMessage(e instanceof Error ? e.message : "Could not read source.");
    } finally {
      setBusy(false);
    }
  }
  async function change(path?: string, body?: Row) {
    const result = await ops.send(path, body);
    if (result && !staff) {
      await load();
      if (selected && tab !== "history" && tab !== "receipt-namespaces")
        await open(selected.id);
      setReport(undefined);
    }
    return result;
  }
  useEffect(() => {
    setSelected(undefined);
    setRows([]);
    if (ops.ready && !staff) void load();
  }, [ops.ready, tab]);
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
        <button onClick={() => location.reload()}>Reload access check</button>
      </main>
    );
  const form = (
    label: string,
    fields: Field[],
    path: string | ((body: Row) => { path: string; body: Row }),
    fixed: Row = {},
  ) => (
    <ActionForm
      key={label}
      label={label}
      fields={fields}
      disabled={disabled}
      submit={(body) => {
        const command =
          typeof path === "function"
            ? path(body)
            : { path, body: { ...body, ...fixed } };
        return change(command.path, command.body);
      }}
    />
  );
  const corrections = (
    <>
      {form(
        staff
          ? "Request a financial correction"
          : "Initiate a financial correction",
        [
          {
            name: "kind",
            label: "Correction type",
            required: true,
            options: [
              "UNALLOCATE",
              "REVERSE_ENTRY",
              "REVERSE_PAYMENT",
              "RECEIVABLE_ADJUSTMENT",
              "PAYMENT_ADJUSTMENT",
            ],
          },
          {
            name: "allocationId",
            label: "Original allocation ID (unallocation only)",
          },
          { name: "entryId", label: "Original entry ID (exact reversal only)" },
          {
            name: "paymentId",
            label: "Payment ID (receipt correction or reversal only)",
          },
          {
            name: "purchaseId",
            label: "Purchase ID (receivable adjustment only)",
          },
          installment,
          { ...amount, required: false },
          {
            name: "direction",
            label: "Principal correction direction (payment adjustment only)",
            options: ["", "DECREASE", "INCREASE"],
          },
          ...proof,
          reason,
        ],
        staff ? "finance/correction-requests" : "finance/corrections",
      )}
      <p>
        Supply only the source fields for the selected type. Unallocation and
        receivable reductions use a positive requested amount; exact entry and
        payment reversals derive their amount from the source. A request changes
        no balance. Admin approval posts the compensation atomically.
      </p>
    </>
  );
  return (
    <main className="content m1-operations">
      <a href="/">Dashboard</a>
      {!staff && (
        <>
          {" · "}
          <a href="/finance">Receivables and installments</a>
        </>
      )}
      <h1>
        {admin
          ? "Financial integrity"
          : staff
            ? "Financial correction requests"
            : "My financial history and refunds"}
      </h1>
      <p>
        All amounts are SAR. Financial decisions and Membership service
        decisions are separate.
      </p>
      {ops.message && <p role="status">{ops.message}</p>}
      {ops.pending && (
        <button disabled={ops.busy} onClick={() => void change()}>
          Retry the same financial request
        </button>
      )}
      {staff ? (
        corrections
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSelected(undefined);
              void load();
            }}
          >
            <fieldset disabled={disabled}>
              <label>
                History
                <select value={tab} onChange={(e) => setTab(e.target.value)}>
                  {[
                    "payments",
                    "credit-lots",
                    "refunds",
                    "history",
                    ...(admin ? ["corrections", "receipt-namespaces"] : []),
                  ].map((t) => (
                    <option key={t} value={t}>
                      {title(t)}
                    </option>
                  ))}
                </select>
              </label>
              {admin && (
                <label>
                  Client ID filter
                  <input
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                  />
                </label>
              )}
              <button>Refresh financial records</button>
            </fieldset>
          </form>
          <table>
            <caption>{title(tab)} · persisted records</caption>
            <thead>
              <tr>
                <th>Record</th>
                <th>Status / kind</th>
                <th>Amount / available</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.id}</td>
                  <td>{r.status ?? r.kind ?? r.code}</td>
                  <td>
                    {r.amount ?? r.requestedAmount ?? r.balanceAmount ?? "—"}
                    {r.availableAmount !== undefined
                      ? " / " + r.availableAmount
                      : ""}
                  </td>
                  <td>
                    {!["history", "receipt-namespaces"].includes(tab) ? (
                      <button
                        disabled={disabled}
                        onClick={() => void open(r.id)}
                      >
                        Open financial record
                      </button>
                    ) : admin && tab === "receipt-namespaces" ? (
                      form(
                        "Disable receipt identity scope",
                        [reason],
                        "finance/receipt-namespaces/" + r.id + "/disable",
                      )
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p>No records in this page and filter.</p>}
          {next && (
            <button disabled={disabled} onClick={() => void load(next)}>
              More financial records
            </button>
          )}
          {selected && (
            <section key={selected.id}>
              <h2>Selected {title(tab)}</h2>
              <Evidence data={selected} />
              {canOperate(actor,"payment.authorize") && tab === "payments" && (
                <>
                  {!selected.authorized &&
                    form(
                      "Authorize verified receipt",
                      [
                        {
                          name: "evidenceExceptionReason",
                          label:
                            "Provisional receipt evidence and duplicate-source review reason (unless a controlled identity is attached)",
                        },
                      ],
                      "payments/" + selected.id + "/authorize",
                    )}
                  {admin && selected.authorized &&
                    form(
                      "Convert selected unapplied payment to credit",
                      [amount, reason],
                      "finance/payments/" + selected.id + "/convert-credit",
                    )}
                </>
              )}
              {tab === "payments" &&
                selected.authorized &&
                Number(selected.availableAmount) > 0 &&
                form(
                  "Request an unapplied payment refund",
                  [amount, reason],
                  "finance/refunds",
                  { paymentId: selected.id, bucket: "UNAPPLIED" },
                )}
              {admin && tab === "credit-lots" && (
                <>
                  {form(
                    "Apply selected credit to purchase",
                    [purchase, installment, amount, reason],
                    "finance/credit-lots/" + selected.id + "/apply",
                  )}
                  {form(
                    "Decrease available credit",
                    [amount, reason],
                    "finance/credit-lots/" + selected.id + "/decrease",
                  )}
                  {selected.kind === "CASH" &&
                    form(
                      "Request a cash-backed credit refund",
                      [amount, reason],
                      "finance/refunds",
                      {
                        paymentId: selected.paymentId,
                        creditLotId: selected.id,
                        bucket: "CREDIT",
                      },
                    )}
                </>
              )}
              {admin && tab === "corrections" && (
                <>
                  {selected.status === "REQUESTED" &&
                    form(
                      "Initiate requested correction",
                      [reason],
                      "finance/corrections/" + selected.id + "/initiate",
                    )}
                  {["REQUESTED", "INITIATED"].includes(selected.status) &&
                    form(
                      "Decide correction",
                      [
                        {
                          name: "decision",
                          label: "Decision",
                          required: true,
                          options: ["REJECTED", "APPROVED"],
                        },
                        reason,
                      ],
                      "finance/corrections/" + selected.id + "/decision",
                    )}
                  {selected.initiation && (
                    <Evidence data={selected.initiation} />
                  )}{" "}
                  {selected.decision && <Evidence data={selected.decision} />}
                </>
              )}
              {tab === "refunds" && (
                <>
                  {(admin || actor.role === "STAFF") && (
                    <>
                      {canOperate(actor,"refund.decide") && selected.status === "REQUESTED" &&
                        form(
                          "Decide refund reservation",
                          [
                            {
                              name: "decision",
                              label: "Decision",
                              required: true,
                              options: ["REJECTED", "APPROVED"],
                            },
                            { ...amount, required: false },
                            reason,
                          ],
                          "finance/refunds/" + selected.id + "/decision",
                        )}
                      {canOperate(actor,"refund.execute") && selected.status === "APPROVED" &&
                        form(
                          "Claim external payout execution",
                          [
                            {
                              name: "method",
                              label: "Payout method",
                              required: true,
                              options: [
                                "CASH",
                                "BANK_TRANSFER",
                                "MADA",
                                "STC_PAY",
                              ],
                            },
                            reason,
                          ],
                          "finance/refunds/" + selected.id + "/execution",
                        )}
                      {canOperate(actor,"refund.reconcile") && ["APPROVED", "EXECUTION_CLAIMED", "UNCERTAIN"].includes(
                        selected.status,
                      ) &&
                        form(
                          "Reconcile actual external payout",
                          [
                            {
                              name: "state",
                              label: "Observed outcome",
                              required: true,
                              options: [
                                "UNCERTAIN",
                                "UNPAID",
                                "VOIDED",
                                "PARTIAL",
                                "PAID",
                              ],
                            },
                            {
                              name: "actualAmount",
                              label: "Actual amount (PAID or PARTIAL only)",
                            },
                            {
                              name: "payoutAt",
                              label:
                                "Actual payout timestamp with timezone (PAID or PARTIAL only)",
                            },
                            {
                              name: "payoutNamespace",
                              label:
                                "Reliable payout identity scope (optional)",
                            },
                            ...proof,
                            reason,
                          ],
                          "finance/refunds/" + selected.id + "/resolution",
                        )}
                      {canOperate(actor,"refund.reconcile") && ["PAID", "PARTIAL"].includes(selected.status) &&
                        form(
                          "Record returned payout cash",
                          [
                            amount,
                            {
                              name: "returnedAt",
                              label: "Actual return timestamp with timezone",
                              required: true,
                            },
                            ...proof,
                            reason,
                          ],
                          "finance/refunds/" + selected.id + "/returned",
                        )}
                      <p>
                        The application records an execution claim; the Admin
                        performs and checks the external payment. An uncertain
                        result retains its hold until reconciled.
                      </p>
                    </>
                  )}
                  {selected.resolutions?.map((r: Row) => (
                    <Evidence key={r.id} data={r} />
                  ))}
                  {selected.entries?.map((r: Row) => (
                    <Evidence key={r.id} data={r} />
                  ))}
                </>
              )}
            </section>
          )}
          {admin && (
            <section>
              <h2>Explicit financial operations</h2>
              {form(
                "Grant manual noncash credit",
                [
                  { name: "clientId", label: "Client ID", required: true },
                  amount,
                  reason,
                ],
                (body) => {
                  const { clientId, ...dto } = body;
                  return {
                    path: "finance/clients/" + clientId + "/credit",
                    body: dto,
                  };
                },
              )}
              {corrections}
              {form(
                "Reallocate an original payment allocation",
                [
                  {
                    name: "allocationId",
                    label: "Original allocation ID",
                    required: true,
                  },
                  purchase,
                  installment,
                  amount,
                  reason,
                ],
                (body) => {
                  const { allocationId, ...dto } = body;
                  return {
                    path: "finance/allocations/" + allocationId + "/reallocate",
                    body: dto,
                  };
                },
              )}
              {form(
                "Register a reviewed receipt identity scope",
                [
                  {
                    name: "code",
                    label: "Unique uppercase scope code",
                    required: true,
                  },
                  {
                    name: "label",
                    label:
                      "Issuer, receiving account or controlled receipt-series identity",
                    required: true,
                  },
                  {
                    name: "method",
                    label: "Method",
                    required: true,
                    options: ["CASH", "BANK_TRANSFER", "MADA", "STC_PAY"],
                  },
                ],
                "finance/receipt-namespaces",
                { identityVerified: true },
              )}
              <button
                disabled={disabled}
                onClick={() => {
                  void ops
                    .read("finance/reconciliation")
                    .then(setReport)
                    .catch((e) => ops.setMessage(e.message));
                }}
              >
                Run source reconciliation
              </button>
              {report && (
                <>
                  <h3>Reconciliation · SAR</h3>
                  <Evidence data={report} />
                  {report.issues?.map((r: Row, i: number) => (
                    <Evidence key={i} data={r} />
                  ))}
                  <p>
                    Issues are reported for review. This action creates no
                    balancing entries.
                  </p>
                </>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
