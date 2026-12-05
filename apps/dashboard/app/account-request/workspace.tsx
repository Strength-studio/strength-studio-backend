"use client";
import { useEffect, useState } from "react";
import { Actor, useOperations } from "../operations/workspace";
import { dateTime } from "../../lib/catalog";
type Row = {
  id: string;
  createdAt: string;
  status: string;
  acknowledgedAt: string | null;
  displayName?: string;
  email?: string;
  role?: string;
};
export function AccountRequestWorkspace({ actor }: { actor: Actor }) {
  const ops = useOperations(actor),
    admin = actor.role === "ADMIN";
  const [rows, setRows] = useState<Row[]>([]),
    [request, setRequest] = useState<Row | null>(),
    [next, setNext] = useState<string | null>(null);
  async function load(after?: string) {
    try {
      const value = await ops.read(
        admin
          ? "admin/account-deletion-requests?limit=25" +
              (after ? "&after=" + after : "")
          : "me/account-deletion-request",
      );
      if (admin) {
        setRows((old) => [...(after ? old : []), ...value.items]);
        setNext(value.nextCursor);
      } else setRequest(value.request);
    } catch (e) {
      ops.setMessage(
        e instanceof Error ? e.message : "Could not load requests.",
      );
    }
  }
  async function send(path?: string, body?: object) {
    const result = await ops.send(path, body);
    if (result) await load();
  }
  useEffect(() => {
    if (ops.ready) void load();
  }, [ops.ready]);
  if (ops.denied)
    return (
      <main>
        <p>Access changed. Sign in again.</p>
        <a href="/">Dashboard</a>
      </main>
    );
  if (!ops.ready)
    return (
      <main>
        <p>Checking account access…</p>
      </main>
    );
  return (
    <main className="content m1-operations">
      <a href="/">Dashboard</a>
      <h1>
        {admin ? "Account deletion requests" : "Request account deletion"}
      </h1>
      <p>
        Studio Admin handles requests first and escalates technical work. A
        request or acknowledgement is not completed deletion. Processing and
        retained records require an approved studio policy; accounts and
        business records remain unchanged while this processor is disabled.
      </p>
      {ops.message && <p role="status">{ops.message}</p>}
      {ops.pending && (
        <button disabled={ops.busy} onClick={() => void send()}>
          Retry the same account request
        </button>
      )}
      {admin ? (
        <ul>
          {rows.map((r) => (
            <li key={r.id}>
              {r.displayName} · {r.email} · {r.role} · {r.status} ·{" "}
              {dateTime(r.createdAt)}
              {r.status === "REQUESTED" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const data = new FormData(e.currentTarget);
                    void send(
                      "admin/account-deletion-requests/" +
                        r.id +
                        "/acknowledge",
                      { reason: data.get("reason") },
                    );
                  }}
                >
                  <fieldset disabled={ops.busy || ops.pending}>
                    <label>
                      Private Admin receipt reason
                      <textarea required name="reason" maxLength={500} />
                    </label>
                    <button>Acknowledge receipt</button>
                  </fieldset>
                </form>
              )}
            </li>
          ))}
        </ul>
      ) : request ? (
        <p>
          Your request is {request.status} · Requested{" "}
          {dateTime(request.createdAt)}
          {request.acknowledgedAt
            ? " · Acknowledged " + dateTime(request.acknowledgedAt)
            : ""}
        </p>
      ) : request === null ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send("me/account-deletion-request", { confirm: true });
          }}
        >
          <fieldset disabled={ops.busy || ops.pending}>
            <label>
              <input required type="checkbox" /> Send my request to Studio
              Admin. My account remains active until processed under the
              approved policy.
            </label>
            <button>Send account deletion request</button>
          </fieldset>
        </form>
      ) : (
        <p>Loading request status…</p>
      )}
      {next && (
        <button disabled={ops.busy} onClick={() => void load(next)}>
          Load more requests
        </button>
      )}
      <button disabled={ops.busy || ops.pending} onClick={() => void load()}>
        Refresh request status
      </button>
    </main>
  );
}
