"use client";
import { useEffect, useState } from "react";
import { dateTime } from "../../lib/catalog";
import { Actor, useOperations } from "../operations/workspace";
type Row = {
  id: string;
  title: string;
  text: string;
  category: string;
  createdAt: string;
  readAt: string | null;
  state?: string;
  channel?: string;
  failureCode?: string;
  attempts?: number;
};
export function InboxWorkspace({ actor }: { actor: Actor }) {
  const ops = useOperations(actor),
    [rows, setRows] = useState<Row[]>([]),
    [next, setNext] = useState<string | null>(null),
    [unread, setUnread] = useState(0),
    [locale, setLocale] = useState("en"),
    [emailEnabled, setEmail] = useState(false),
    [inAppEnabled, setInApp] = useState(true),
    [pushEnabled, setPush] = useState(false),
    [smsEnabled, setSms] = useState(false),
    [emailDelivery, setEmailDelivery] = useState<"SMTP" | "SANDBOX" | "PAUSED">(
      "PAUSED",
    ),
    [failures, setFailures] = useState(false),
    [busy, setBusy] = useState(false);
  const disabled = busy || ops.busy || ops.pending;
  async function load(after?: string) {
    setBusy(true);
    try {
      const q = new URLSearchParams({
        limit: "25",
        ...(after ? { after } : {}),
      });
      const page = await ops.read(
        "notifications" + (failures ? "/failures" : "") + "?" + q,
      );
      setRows((old) => [...(after ? old : []), ...page.items]);
      setNext(page.nextCursor);
      setUnread(page.unreadCount ?? 0);
    } catch (e) {
      setRows([]);
      ops.setMessage(
        e instanceof Error ? e.message : "Notifications unavailable",
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (ops.ready) void load();
  }, [ops.ready, failures]);
  useEffect(() => {
    if (ops.ready)
      void ops
        .read("notifications/preferences")
        .then((p) => {
          setLocale(p.locale);
          setEmail(p.emailEnabled);
          setInApp(p.inAppEnabled ?? true);
          setPush(p.pushEnabled ?? false);
          setSms(p.smsEnabled ?? false);
          if (
            p.emailDelivery === "SMTP" ||
            p.emailDelivery === "SANDBOX" ||
            p.emailDelivery === "PAUSED"
          ) {
            setEmailDelivery(p.emailDelivery);
          }
        })
        .catch((e) => ops.setMessage(e.message));
  }, [ops.ready]);
  async function send(path?: string, body?: object) {
    if (await ops.send(path, body)) await load();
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
        <a href="/notifications">Reload</a>
      </main>
    );
  return (
    <main className="content m1-operations">
      <a href="/">Dashboard</a>
      <h1>{failures ? "Notification operations" : "My notifications"}</h1>
      <p>Unread: {unread}</p>
      <p>
        {emailDelivery === "SMTP"
          ? "Email delivery is enabled."
          : emailDelivery === "SANDBOX"
            ? "Email delivery is in sandbox mode."
            : "Email delivery is paused."}
      </p>
      {ops.message && <p role="status">{ops.message}</p>}
      {ops.pending && (
        <button disabled={ops.busy} onClick={() => void send()}>
          Retry the same notification request
        </button>
      )}
      <div className="button-row">
        <button disabled={disabled} onClick={() => void load()}>
          Refresh notifications
        </button>
        {actor.role === "ADMIN" && (
          <button disabled={disabled} onClick={() => setFailures(!failures)}>
            {failures ? "My inbox" : "Delivery failures and paused jobs"}
          </button>
        )}
      </div>
      {rows.map((r) => (
        <article className="panel" key={r.id} data-notification-id={r.id}>
          <div lang={locale} dir={locale === "ar" ? "rtl" : "ltr"}>
            <h2>{r.title ?? r.category}</h2>
            {r.text && <p>{r.text}</p>}
          </div>
          <p>
            {dateTime(r.createdAt)} ·{" "}
            {r.state ?? (r.readAt ? "Read" : "Unread")}
            {r.channel ? " · " + r.channel : ""}
          </p>
          {!failures ? (
            <button
              disabled={disabled}
              onClick={() =>
                void send("notifications/" + r.id + "/read", {
                  read: !r.readAt,
                })
              }
            >
              {r.readAt ? "Mark unread" : "Mark read"}
            </button>
          ) : (
            <>
              {r.failureCode && (
                <p>
                  {r.failureCode} · Attempts {r.attempts}
                </p>
              )}
              {r.state === "FAILED" &&
                (r.channel === "IN_APP" ||
                  (r.channel === "EMAIL" && emailDelivery !== "PAUSED")) && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const reason = String(
                        new FormData(e.currentTarget).get("reason"),
                      );
                      if (
                        window.confirm(
                          "Replay this failed notification delivery?",
                        )
                      )
                        void send("notifications/" + r.id + "/replay", {
                          reason,
                        });
                    }}
                  >
                    <label>
                      Replay reason
                      <input required name="reason" maxLength={500} />
                    </label>
                    <button disabled={disabled}>Replay failed delivery</button>
                  </form>
                )}
              {(r.state === "FAILED" || r.state === "PAUSED") && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const reason = String(
                      new FormData(e.currentTarget).get("dismissReason"),
                    );
                    if (
                      window.confirm(
                        "Dismiss this notification job and mark it suppressed?",
                      )
                    )
                      void send("notifications/" + r.id + "/dismiss", {
                        reason,
                      });
                  }}
                >
                  <label>
                    Dismiss reason
                    <input required name="dismissReason" maxLength={500} />
                  </label>
                  <button disabled={disabled}>Dismiss notification job</button>
                </form>
              )}
            </>
          )}
        </article>
      ))}
      {!busy && !rows.length && <p>No notifications in this view.</p>}
      {next && (
        <button disabled={disabled} onClick={() => void load(next)}>
          More notifications
        </button>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send("notifications/preferences", {
            locale,
            emailEnabled,
            inAppEnabled,
            pushEnabled,
            smsEnabled,
          });
        }}
      >
        <fieldset disabled={disabled}>
          <legend>Notification preferences</legend>
          <label>
            Language
            <select value={locale} onChange={(e) => setLocale(e.target.value)}>
              <option value="en">English</option>
              <option value="ar">العربية</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={emailEnabled}
              onChange={(e) => setEmail(e.target.checked)}
            />
            Receive optional emails when delivery is enabled
          </label>
          <label>
            <input
              type="checkbox"
              checked={inAppEnabled}
              onChange={(e) => setInApp(e.target.checked)}
            />{" "}
            Attendance and dispute in-app notifications
          </label>
          <label>
            <input
              type="checkbox"
              checked={pushEnabled}
              onChange={(e) => setPush(e.target.checked)}
            />{" "}
            Push preference (delivery unavailable until provider commissioning)
          </label>
          <label>
            <input
              type="checkbox"
              checked={smsEnabled}
              onChange={(e) => setSms(e.target.checked)}
            />{" "}
            SMS preference (delivery unavailable until provider commissioning)
          </label>
          <p>
            Attendance history stays available regardless of preferences.
            Mandatory operational alerts remain applicable. Email preferences
            take effect when delivery is enabled.
          </p>
          <button>Save notification preferences</button>
        </fieldset>
      </form>
    </main>
  );
}
