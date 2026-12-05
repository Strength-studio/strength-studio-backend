"use client";
import { useEffect, useState } from "react";
import { Actor, useOperations } from "../operations/workspace";
type Row = Record<string, any>;
const date = (value: string) =>
  new Date(value).toLocaleString("en-GB", { timeZone: "Asia/Riyadh" });
export function BookingWorkflowWorkspace({ actor }: { actor: Actor }) {
  const ops = useOperations(actor),
    admin = actor.role === "ADMIN" || actor.role === "STAFF",
    [rows, setRows] = useState<Row[]>([]),
    [changes, setChanges] = useState<Row[]>([]),
    [sessions, setSessions] = useState<Row[]>([]),
    [choices, setChoices] = useState<Row[]>([]),
    [sessionId, setSession] = useState(""),
    [sessionNext, setSessionNext] = useState<string | null>(null),
    [windowBounds] = useState(() => ({
      from: new Date().toISOString(),
      until: new Date(Date.now() + 30 * 86400000).toISOString(),
    })),
    [membershipId, setMembership] = useState(""),
    [next, setNext] = useState<string | null>(null),
    [changeNext, setChangeNext] = useState<string | null>(null),
    [busy, setBusy] = useState(false),[cancellationMode,setCancellationMode]=useState<string|null>(null);
  const disabled = busy || ops.busy || ops.pending||!admin&&cancellationMode===null;
  async function load(after?: string) {
    setBusy(true);
    try {
      const data = await ops.read(
        "client-workflows/" +
          (admin ? "pending-changes" : "bookings") +
          "?limit=25" +
          (after ? "&after=" + after : ""),
      );
      setRows((old) => [...(after ? old : []), ...data.items]);
      setNext(data.nextCursor);
    } catch (e) {
      setRows([]);
      ops.setMessage(
        e instanceof Error ? e.message : "Booking requests unavailable",
      );
    } finally {
      setBusy(false);
    }
  }
  async function loadChanges(after?: string) {
    try {
      const data = await ops.read(
        "client-workflows/changes?limit=25" + (after ? "&after=" + after : ""),
      );
      setChanges((old) => [...(after ? old : []), ...data.items]);
      setChangeNext(data.nextCursor);
    } catch (e) {
      ops.setMessage(
        e instanceof Error ? e.message : "Change history unavailable",
      );
    }
  }
  async function loadSessions(after?: string) {
    const q = new URLSearchParams({
      ...windowBounds,
      limit: "100",
      ...(after ? { after } : {}),
    });
    try {
      const data = await ops.read("client-workflows/sessions?" + q);
      setSessions((old) => [...(after ? old : []), ...data.items]);
      setSessionNext(data.nextCursor);
    } catch (e) {
      ops.setMessage(e instanceof Error ? e.message : "Sessions unavailable");
    }
  }
  useEffect(() => {
    if (ops.ready) {
      void load();
      if (!admin) {
        void ops.read("attendance-policy/configuration").then(p=>setCancellationMode(p.policy.clientCancellation)).catch(e=>ops.setMessage(e.message));
        void loadChanges();
        void loadSessions();
      }
    }
  }, [ops.ready]);
  async function choose(id: string) {
    setSession(id);
    setMembership("");
    setChoices([]);
    if (!id) return;
    setBusy(true);
    try {
      const data = await ops.read(
        "client-workflows/sessions/" + id + "/memberships",
      );
      setChoices(data.items);
    } catch (e) {
      ops.setMessage(
        e instanceof Error ? e.message : "Memberships unavailable",
      );
    } finally {
      setBusy(false);
    }
  }
  async function send(path?: string, body?: object) {
    if (await ops.send(path, body)) {
      await load();
      if (!admin) {
        await loadChanges();
        await loadSessions();
      }
    }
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
        <a href="/booking-workflows">Reload</a>
      </main>
    );
  return (
    <main className="content m1-operations">
      <a href="/">Dashboard</a>
      <h1>{admin ? "Booking change review" : "My bookings and requests"}</h1>
      <p>
        Times are shown in Riyadh. Requests reserve no seats or session units. A
        change leaves the original booking untouched until Admin approval.
      </p>
      {ops.message && <p role="status">{ops.message}</p>}
      {ops.pending && (
        <button disabled={ops.busy} onClick={() => void send()}>
          Retry the same booking request
        </button>
      )}
      <button disabled={disabled} onClick={() => void load()}>
        Refresh bookings
      </button>
      {!admin && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (
              window.confirm(
                "Request this session using the selected exact Membership? It remains pending until Admin approves.",
              )
            )
              void send("client-workflows/bookings", {
                scheduledSessionId: sessionId,
                membershipId,
              });
          }}
        >
          <fieldset disabled={disabled}>
            <legend>Request a session</legend>
            <label>
              Available sessions · next 30 days
              <select
                name="scheduledSessionId"
                required
                value={sessionId}
                onChange={(e) => void choose(e.target.value)}
              >
                <option value="">Choose a session</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.sessionTypeName} · {date(s.startsAt)} · {s.coachName} ·{" "}
                    {s.availableSeats} seats
                  </option>
                ))}
              </select>
            </label>
            <label>
              Exact Membership
              <select
                name="membershipId"
                required
                value={membershipId}
                onChange={(e) => setMembership(e.target.value)}
              >
                <option value="">Choose an eligible Membership</option>
                {choices.map((m) => (
                  <option
                    key={m.membershipId}
                    value={m.membershipId}
                    disabled={!m.eligible}
                  >
                    {m.packageLabel} · {m.validFrom}–{m.validThrough} ·{" "}
                    {m.eligible ? "Eligible" : "Not eligible"} ·{" "}
                    {m.membershipId}
                  </option>
                ))}
              </select>
            </label>
            <button>Review booking request</button>
          </fieldset>
        </form>
      )}
      {!admin && sessionNext && (
        <button
          disabled={disabled}
          onClick={() => void loadSessions(sessionNext)}
        >
          More available sessions
        </button>
      )}
      {rows.map((r) => (
        <article className="panel" key={r.id} data-booking-record={r.id}>
          <h2>
            {admin
              ? r.kind === "CANCEL"
                ? "Cancellation request"
                : "Rescheduling request"
              : r.sessionTypeName}
          </h2>
          {admin ? (
            <>
              <p>
                <a href={"/clients/" + r.clientId}>
                  {r.clientDisplayName ?? r.clientId}
                </a>{" "}
                · Membership {r.membershipId}
              </p>
              <p>
                Original session {date(r.sourceStartsAt)}
                {r.targetStartsAt
                  ? " → Requested " + date(r.targetStartsAt)
                  : ""}
              </p>
              <p>Client reason: {r.reason}</p>
              <a href={"/bookings?scheduledSessionId=" + r.sourceSessionId}>
                Review original booking context
              </a>
              {r.targetSessionId && (
                <a href={"/bookings?scheduledSessionId=" + r.targetSessionId}>
                  Review target session capacity
                </a>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = Object.fromEntries(
                    new FormData(e.currentTarget),
                  );
                  if (
                    window.confirm(
                      "Apply this explicit Admin decision? Approval rechecks eligibility and capacity atomically.",
                    )
                  )
                    void send(
                      "client-workflows/changes/" + r.id + "/decision",
                      data,
                    );
                }}
              >
                <fieldset disabled={disabled}>
                  <label>
                    Decision
                    <select name="decision">
                      <option value="REJECTED">Reject</option>
                      <option value="APPROVED">Approve</option>
                    </select>
                  </label>
                  <label>
                    Admin decision reason
                    <input name="reason" required maxLength={500} />
                  </label>
                  <button>Confirm change decision</button>
                </fieldset>
              </form>
            </>
          ) : (
            <>
              <p>
                {date(r.startsAt)} · {r.coachName} · {r.status} ·{" "}
                {r.attendanceStatus === "VERIFIED"
                  ? r.attendanceOutcome === "NO_SHOW"
                    ? "Attendance verified · No show"
                    : r.attendanceOutcome === "RETRACTED"
                      ? "Attendance verified · Retracted"
                      : r.attendanceOutcome === "COMPLETED"
                        ? "Attendance verified · Completed"
                        : r.attendanceOutcome === "COACH_ABSENT"
                          ? "Attendance verified · Coach absent"
                          : r.attendanceOutcome === "CANCELLED"
                            ? "Attendance verified · Cancelled"
                            : r.attendanceOutcome === "ATTENDED"
                              ? "Attendance verified · Completed (legacy)"
                              : "Attendance verified"
                  : "Attendance not yet verified"}
              </p>
              {!r.sessionCancelled &&
                ["PENDING", "CONFIRMED"].includes(r.status) &&
                r.attendanceStatus !== "VERIFIED" && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const data = Object.fromEntries(
                        [...new FormData(e.currentTarget)].filter(([, v]) => v),
                      );
                      if (data.kind === "CANCEL") delete data.targetSessionId;
                      if (
                        window.confirm(
                          data.kind==="CANCEL"&&cancellationMode==="DIRECT"?"Cancel this booking now? Entitlement consequences require attendance verification.":"Send this change request? Your original booking stays unchanged until Admin decides.",
                        )
                      )
                        void send(
                          "client-workflows/bookings/" + r.id + "/changes",
                          data,
                        );
                    }}
                  >
                    <fieldset disabled={disabled}>
                      <legend>{cancellationMode==="DIRECT"?"Change or cancel booking":"Request a change"}</legend>
                      <label>
                        Change
                        <select name="kind">
                          <option value="CANCEL">Cancellation</option>
                          <option value="RESCHEDULE">Rescheduling</option>
                        </select>
                      </label>
                      <label>
                        New session (for rescheduling)
                        <select name="targetSessionId">
                          <option value="">Choose if rescheduling</option>
                          {sessions
                            .filter((s) => s.id !== r.scheduledSessionId)
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.sessionTypeName} · {date(s.startsAt)} ·{" "}
                                {s.coachName}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        Reason
                        <input name="reason" required maxLength={500} />
                      </label>
                      <button>Review change request</button>
                    </fieldset>
                  </form>
                )}
            </>
          )}
        </article>
      ))}
      {!rows.length && !busy && <p>No records in this view.</p>}
      {next && (
        <button disabled={disabled} onClick={() => void load(next)}>
          More booking records
        </button>
      )}
      {!admin && (
        <section>
          <h2>My change request history</h2>
          {changes.map((r) => (
            <p key={r.id}>
              {r.kind === "CANCEL" ? "Cancellation" : "Rescheduling"} ·{" "}
              {r.status} · {r.reason}
            </p>
          ))}
          {changeNext && (
            <button
              disabled={disabled}
              onClick={() => void loadChanges(changeNext)}
            >
              More change history
            </button>
          )}
        </section>
      )}
    </main>
  );
}
