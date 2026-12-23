"use client";
import { FormEvent, useEffect, useState } from "react";
import { Actor, useOperations } from "../operations/workspace";
import { dateTime } from "../../lib/catalog";
type Row = {
  id: string;
  coachId: string;
  coachName: string;
  revision: number;
  amount: string;
  paidAmount: string;
  outstandingAmount: string;
  periodStart: string;
  periodEnd: string;
  notes: string;
  status: string;
  createdAt: string;
  payments: Payment[];
  history: Revision[];
  paymentsNextCursor: string | null;
  historyNextCursor: string | null;
};
type Payment = {
  id: string;
  amount: string;
  paidAt: string;
  recordedAt: string;
  reference: string;
  notes: string;
  reversedAt: string | null;
};
type Revision = {
  id: string;
  revision: number;
  amount: string;
  periodStart: string;
  periodEnd: string;
  notes: string;
  recordedAt: string;
};
export function CommissionWorkspace({ actor }: { actor: Actor }) {
  const ops = useOperations(actor),
    [rows, setRows] = useState<Row[]>([]),
    [next, setNext] = useState<string | null>(null),
    [selected, setSelected] = useState<Row>(),
    [filter, setFilter] = useState(""),
    [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false),
    [notice, setNotice] = useState(""),
    [review, setReview] = useState<
      {
        id: string;
        sessionId: string;
        bookingId: string;
        outcome: string;
        servedStartsAt: string;
        verifiedAt: string;
      }[]
    >([]),
    [reviewNext, setReviewNext] = useState<string | null>(null),
    [reviewCoach, setReviewCoach] = useState("");
  const disabled = !loaded || busy || ops.busy || ops.pending;
  async function load(after?: string) {
    setBusy(true);
    try {
      const q = new URLSearchParams({
        limit: "25",
        ...(filter ? { coachId: filter } : {}),
        ...(after ? { after } : {}),
      });
      const data = await ops.read("admin/commissions?" + q);
      setRows((old) => [...(after ? old : []), ...data.items]);
      setNext(data.nextCursor);
      setLoaded(true);
    } catch (e) {
      ops.setMessage(
        e instanceof Error ? e.message : "Could not load commissions.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function open(id: string) {
    if (ops.pending) return;
    setBusy(true);
    try {
      setSelected(await ops.read("admin/commissions/" + id));
    } catch (e) {
      ops.setMessage(
        e instanceof Error ? e.message : "Could not load distribution.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function send(path?: string, body?: object) {
    setBusy(true);
    try {
      const result = await ops.send(path, body);
      if (result) {
        setNotice("Commission record saved.");
        setSelected(undefined);
        setSelected(
          await ops.read("admin/commissions/" + result.distributionId),
        );
        await load();
      }
    } catch (e) {
      ops.setMessage(
        e instanceof Error
          ? e.message
          : "Could not refresh the recorded commission. Refresh distributions to review its result.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function reviewAttendance(after?: string) {
    if (!reviewCoach) {
      ops.setMessage("Enter a Coach ID to review verified attendance.");
      return;
    }
    setBusy(true);
    try {
      const data = await ops.read(
        "admin/commissions/verified-attendance?" +
          new URLSearchParams({
            coachId: reviewCoach,
            limit: "25",
            ...(after ? { after } : {}),
          }),
      );
      setReview((old) => [...(after ? old : []), ...data.items]);
      setReviewNext(data.nextCursor);
    } catch (e) {
      ops.setMessage(
        e instanceof Error ? e.message : "Could not review attendance.",
      );
    } finally {
      setBusy(false);
    }
  }
  function submit(
    e: FormEvent<HTMLFormElement>,
    path: string,
    fixed: object = {},
  ) {
    e.preventDefault();
    if (disabled) return;
    const body = Object.fromEntries(new FormData(e.currentTarget));
    void send(path, { ...body, ...fixed });
  }
  async function more(kind: "payments" | "history") {
    if (!selected) return;
    const cursor =
      kind === "payments"
        ? selected.paymentsNextCursor
        : selected.historyNextCursor;
    if (!cursor) return;
    setBusy(true);
    try {
      const page = await ops.read(
        "admin/commissions/" +
          selected.id +
          "/" +
          kind +
          "?limit=50&after=" +
          cursor,
      );
      setSelected((old) =>
        old
          ? {
              ...old,
              [kind]: [...old[kind], ...page.items],
              [kind === "payments"
                ? "paymentsNextCursor"
                : "historyNextCursor"]: page.nextCursor,
            }
          : old,
      );
    } catch (e) {
      ops.setMessage(
        e instanceof Error ? e.message : "Could not load commission history.",
      );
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
        <p role="status">Checking commission access…</p>
      </main>
    );
  const terms = (row?: Row) => (
    <>
      <label>
        Assigned amount (SAR)
        <input
          required
          name="amount"
          inputMode="decimal"
          pattern="(?:0|[1-9][0-9]*)(?:[.][0-9]{1,2})?"
          defaultValue={row?.amount}
        />
      </label>
      <label>
        Period start
        <input
          required
          type="date"
          name="periodStart"
          defaultValue={row?.periodStart}
        />
      </label>
      <label>
        Period end
        <input
          required
          type="date"
          name="periodEnd"
          defaultValue={row?.periodEnd}
        />
      </label>
      <label>
        Notes visible to this Coach
        <textarea name="notes" maxLength={2000} defaultValue={row?.notes} />
      </label>
      <label>
        Private Admin audit reason
        <textarea required name="reason" maxLength={500} />
      </label>
    </>
  );
  return (
    <main className="content m1-operations">
      <a href="/">Dashboard</a> ·{" "}
      <a href="/attendance">Verified attendance review</a> ·{" "}
      <a href="/finance">Collection summaries</a>
      <h1>Manual Coach commissions</h1>
      {!loaded && <p role="status">Loading commission records…</p>}
      <p>
        Admin determines amounts manually. Recording payment documents an actual
        payment performed outside the application. No formula or automatic
        transfer is applied.
      </p>
      {ops.message && <p role="status">{ops.message}</p>}
      {notice && <p role="status">{notice}</p>}
      {ops.pending && (
        <button disabled={ops.busy} onClick={() => void send()}>
          Retry original commission request
        </button>
      )}
      <section>
        <h2>Verified attendance reference</h2>
        <p>
          Each row is a current participant verification. Several rows may refer
          to one session. These records do not calculate a commission amount.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void reviewAttendance();
          }}
        >
          <fieldset disabled={disabled}>
            <label>
              Coach ID
              <input
                required
                value={reviewCoach}
                onChange={(e) => setReviewCoach(e.target.value)}
              />
            </label>
            <button>Review verified attendance</button>
          </fieldset>
        </form>
        <ul>
          {review.map((v) => (
            <li key={v.id}>
              Session {v.sessionId} · Participant booking {v.bookingId} ·{" "}
              {v.outcome} · Served {dateTime(v.servedStartsAt)} · Verified{" "}
              {dateTime(v.verifiedAt)}
            </li>
          ))}
        </ul>
        {reviewNext && (
          <button
            disabled={disabled}
            onClick={() => void reviewAttendance(reviewNext)}
          >
            Load more verified attendance
          </button>
        )}
      </section>
      <form onSubmit={(e) => submit(e, "admin/commissions")}>
        <fieldset disabled={disabled}>
          <legend>Assign commission distribution</legend>
          <label>
            Coach ID
            <input required name="coachId" />
          </label>
          {terms()}
          <button>Assign distribution</button>
        </fieldset>
      </form>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setSelected(undefined);
          void load();
        }}
      >
        <fieldset disabled={busy || ops.busy || ops.pending}>
          <label>
            Filter by Coach ID
            <input value={filter} onChange={(e) => setFilter(e.target.value)} />
          </label>
          <button>Refresh distributions</button>
        </fieldset>
      </form>
      <ul>
        {rows.map((row) => (
          <li key={row.id}>
            <button disabled={disabled} onClick={() => void open(row.id)}>
              {row.coachName} · {row.periodStart}–{row.periodEnd} · {row.status}
            </button>{" "}
            · Assigned {row.amount} SAR · Paid {row.paidAmount} SAR ·
            Outstanding {row.outstandingAmount} SAR
          </li>
        ))}
      </ul>
      {next && (
        <button disabled={disabled} onClick={() => void load(next)}>
          Load more distributions
        </button>
      )}
      {selected && (
        <section key={selected.id + ":" + selected.revision}>
          <h2>Selected distribution</h2>
          <p>
            {selected.coachName} · {selected.status} · Assigned{" "}
            {selected.amount} SAR · Paid {selected.paidAmount} SAR · Outstanding{" "}
            {selected.outstandingAmount} SAR · Recorded{" "}
            {dateTime(selected.createdAt)}
          </p>
          <p>{selected.notes}</p>
          <form
            onSubmit={(e) =>
              submit(e, "admin/commissions/" + selected.id + "/revisions", {
                expectedRevision: selected.revision,
              })
            }
          >
            <fieldset disabled={disabled}>
              <legend>Revise distribution terms</legend>
              {terms(selected)}
              <button>Save revised distribution</button>
            </fieldset>
          </form>
          <form
            onSubmit={(e) =>
              submit(e, "admin/commissions/" + selected.id + "/payments", {
                expectedRevision: selected.revision,
              })
            }
          >
            <fieldset disabled={disabled || selected.status === "PAID"}>
              <legend>Record actual payment</legend>
              <label>
                Amount (SAR)
                <input required name="amount" inputMode="decimal" />
              </label>
              <label>
                Actual payment timestamp, including timezone
                <input
                  required
                  name="paidAt"
                  placeholder="YYYY-MM-DDTHH:mm:ss+03:00"
                />
              </label>
              <label>
                Coach-visible payment reference
                <input required name="reference" maxLength={240} />
              </label>
              <label>
                Coach-visible notes
                <textarea name="notes" maxLength={2000} />
              </label>
              <label>
                Private Admin audit reason
                <textarea required name="reason" maxLength={500} />
              </label>
              <button>Record payment</button>
            </fieldset>
          </form>
          <h3>Payment history</h3>
          <ul>
            {selected.payments.map((p) => (
              <li key={p.id}>
                {p.amount} SAR · Paid {dateTime(p.paidAt)} · {p.reference} ·{" "}
                {p.notes}
                {p.reversedAt ? (
                  <strong> · Reversed {dateTime(p.reversedAt)}</strong>
                ) : (
                  <form
                    onSubmit={(e) =>
                      submit(
                        e,
                        "admin/commissions/" +
                          selected.id +
                          "/payments/" +
                          p.id +
                          "/reversal",
                        { expectedRevision: selected.revision },
                      )
                    }
                  >
                    <fieldset disabled={disabled}>
                      <label>
                        Reason for reversing this payment record
                        <textarea required name="reason" maxLength={500} />
                      </label>
                      <button>Reverse payment record</button>
                    </fieldset>
                  </form>
                )}
              </li>
            ))}
          </ul>
          {selected.paymentsNextCursor && (
            <button disabled={disabled} onClick={() => void more("payments")}>
              Load more payments
            </button>
          )}
          <h3>Distribution history</h3>
          <ol>
            {selected.history.map((h) => (
              <li key={h.id}>
                Revision {h.revision} · {h.amount} SAR · {h.periodStart}–
                {h.periodEnd} · {h.notes} · {dateTime(h.recordedAt)}
              </li>
            ))}
          </ol>
          {selected.historyNextCursor && (
            <button disabled={disabled} onClick={() => void more("history")}>
              Load more revisions
            </button>
          )}
        </section>
      )}
    </main>
  );
}
