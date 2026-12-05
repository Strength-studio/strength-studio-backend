"use client";
import { useEffect, useRef, useState } from "react";
import { Actor, useOperations } from "../operations/workspace";
import { dateTime } from "../../lib/catalog";
type Row = Record<string, any>;
const base = "attendance-policy/";
const outcomes = ["COMPLETED", "NO_SHOW", "CANCELLED", "COACH_ABSENT"];
const label = (s: string) =>
  s === "ATTENDED"
    ? "Completed (legacy)"
    : s === "RETRACTED"
      ? "Retracted (legacy)"
      : s.replaceAll("_", " ").toLowerCase();
const select = (r: Row) => ({
  bookingId: r.bookingId,
  expectedRevision: r.expectedRevision ?? r.revision,
  expectedScheduleRevision: r.expectedScheduleRevision,
});
function Input({
  name,
  title,
  required = false,
  type = "text",
  value,
}: {
  name: string;
  title: string;
  required?: boolean;
  type?: string;
  value?: string | number;
}) {
  return (
    <label>
      {title}
      <input
        name={name}
        type={type}
        required={required}
        defaultValue={value}
        step={type === "datetime-local" ? "0.001" : undefined}
        maxLength={1000}
      />
    </label>
  );
}
export function PolicySubmissionForm({
  row,
  correction = false,
  onSubmit,
  disabled,
}: {
  row: Row;
  correction?: boolean;
  onSubmit: (v: Row) => void;
  disabled: boolean;
}) {
  const [outcome, setOutcome] = useState(
    outcomes.includes(row.outcome) ? row.outcome : "COMPLETED",
  );
  const local = (v?: string) => {
    if (!v) return "";
    const d = new Date(v);
    return new Date(d.valueOf() - d.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, -1);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget),
          v: Row = { ...select(row), outcome };
        for (const [k, x] of data) {
          if (k === "outcome" || k === "reviewedReason" || x === "") continue;
          v[k] =
            k === "actualStart" || k === "actualEnd"
              ? new Date(String(x)).toISOString()
              : k === "noShowConfirmed"
                ? true
                : x;
        }
        if (correction)
          v.correctionOfVerificationId = row.currentVerificationId;
        if (row.returnDecision?.id) v.reviewedReturnId = row.returnDecision.id;
        onSubmit(v);
      }}
    >
      <label>
        Outcome
        <select
          name="outcome"
          value={outcome}
          onChange={(e) => setOutcome(e.target.value)}
        >
          {outcomes.map((v) => (
            <option key={v} value={v}>
              {label(v)}
            </option>
          ))}
        </select>
      </label>
      {outcome === "COMPLETED" && (
        <>
          <Input
            name="actualStart"
            title="Actual start (your device’s local time)"
            type="datetime-local"
            required
            value={local(row.details?.actualStart ?? row.scheduledStart)}
          />
          <Input
            name="actualEnd"
            title="Actual end (your device’s local time)"
            type="datetime-local"
            required
            value={local(row.details?.actualEnd ?? row.scheduledEnd)}
          />
          <Input
            name="earlyCompletionReason"
            title="Early completion explanation (required if finished early)"
          />
          <Input
            name="lateStartReason"
            title="Late start explanation (required beyond configured threshold)"
          />
        </>
      )}
      {outcome === "NO_SHOW" && (
        <label>
          <input type="checkbox" name="noShowConfirmed" required /> I confirm
          the Client did not attend.
        </label>
      )}
      {outcome === "CANCELLED" && (
        <>
          <Input
            name="cancellationReason"
            title="Cancellation reason"
            required
          />
          <label>
            Initiated by
            <select name="cancellationInitiator">
              {["CLIENT", "COACH", "ADMIN", "STUDIO"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        </>
      )}
      {outcome === "COACH_ABSENT" && (
        <Input
          name="coachAbsenceReason"
          title="Coach absence explanation"
          required
        />
      )}
      <Input name="notes" title="Notes (optional)" />
      <Input
        name="lateSubmissionReason"
        title="Late submission explanation (required after deadline)"
      />
      {correction && (
        <Input
          name="correctionReason"
          title="Reason for correcting the verified record"
          required
        />
      )}
      {row.returnDecision && (
        <label>
          <input type="checkbox" name="reviewedReason" required /> I reviewed
          this exact return reason and submit the corrected outcome.
        </label>
      )}
      <button className="button primary" disabled={disabled}>
        {correction
          ? "Submit correction for review"
          : row.expectedRevision > 0
            ? "Correct and resubmit"
            : "Submit for review"}
      </button>
    </form>
  );
}
function Configuration({
  policy,
  configured,
  types,
  save,
  disabled,
}: {
  policy: Row;
  configured: boolean;
  types: Row[];
  save: (v: Row) => void;
  disabled: boolean;
}) {
  return (
    <details>
      <summary>Attendance and cancellation policy</summary>
      {!configured && (
        <p role="status">
          Studio configuration is pending. Set a minimum for each session type
          and explicitly choose charging and cancellation permissions. No-show
          and cancellation verification requires a reasoned Admin decision
          until a charging policy is saved.
        </p>
      )}
      {configured &&
        types.some((t) => policy.minimumMinutes?.[t.id] === undefined) && (
          <p role="status">
            Minimum duration is pending for one or more session types. Completed
            attendance for those types requires Admin review until configured.
          </p>
        )}
      <form
        key={JSON.stringify(policy)}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget),
            p: Row = {
              ...policy,
              minimumMinutes: { ...policy.minimumMinutes },
            };
          for (const k of [
            "submissionHours",
            "reviewHours",
            "graceDays",
            "lateStartMinutes",
            "cancellationNoticeHours",
          ])
            p[k] = Number(f.get(k));
          p.reminderHours = String(f.get("reminderHours"))
            .split(",")
            .map(Number);
          p.noShowCharge = f.get("noShowCharge") === "CHARGE_ONE";
          p.cancellationCharge = f.get("cancellationCharge");
          p.clientCancellation = f.get("clientCancellation");
          for (const t of types) {
            const n = f.get("min-" + t.id);
            if (n) p.minimumMinutes[t.id] = Number(n);
          }
          save({ policy: p, reason: f.get("reason") });
        }}
      >
        {[
          ["submissionHours", "Coach submission deadline (hours)"],
          ["reviewHours", "Review deadline (hours)"],
          ["graceDays", "Post-expiry verification grace (days)"],
          ["lateStartMinutes", "Late start threshold (minutes)"],
          ["cancellationNoticeHours", "Cancellation notice (hours)"],
        ].map(([name, title]) => (
          <Input
            key={name}
            name={name}
            title={title}
            type="number"
            required
            value={
              !configured && name === "cancellationNoticeHours"
                ? undefined
                : policy[name]
            }
          />
        ))}
        <Input
          name="reminderHours"
          title="Coach reminder hours, separated by comma"
          value={policy.reminderHours?.join(",")}
          required
        />
        {types.map((t) => (
          <Input
            key={t.id}
            name={"min-" + t.id}
            title={"Minimum duration in minutes: " + t.name}
            type="number"
            required
            value={policy.minimumMinutes?.[t.id]}
          />
        ))}
        <label>
          Verified no-show charge
          <select
            name="noShowCharge"
            required
            defaultValue={
              configured ? (policy.noShowCharge ? "CHARGE_ONE" : "NO_CHARGE") : ""
            }
          >
            <option value="" disabled>
              Choose studio policy
            </option>
            <option value="NO_CHARGE">No charge</option>
            <option value="CHARGE_ONE">Charge one session</option>
          </select>
        </label>
        <label>
          Cancellation charge
          <select
            name="cancellationCharge"
            required
            defaultValue={configured ? policy.cancellationCharge : ""}
          >
            <option value="" disabled>
              Choose studio policy
            </option>
            <option value="NONE">No charge</option>
            <option value="ALWAYS">Charge one session</option>
            <option value="SHORT_NOTICE">Charge one session for short notice</option>
          </select>
        </label>
        <label>
          Client cancellation
          <select
            name="clientCancellation"
            required
            defaultValue={configured ? policy.clientCancellation : ""}
          >
            <option value="" disabled>
              Choose studio policy
            </option>
            <option value="REQUEST">Request approval</option>
            <option value="DIRECT">Direct cancellation</option>
          </select>
        </label>
        <Input name="reason" title="Reason for changing policy" required />
        <button disabled={disabled} className="button primary">
          Save policy version
        </button>
      </form>
    </details>
  );
}
export function AttendancePolicyWorkspace({
  actor,
  sessionId,
}: {
  actor: Actor;
  sessionId?: string;
}) {
  const ops = useOperations(actor),
    reviewer = ["ADMIN", "STAFF"].includes(actor.role),
    [rows, setRows] = useState<Row[]>([]),
    [next, setNext] = useState<string | null>(null),
    [configuration, setConfiguration] = useState<Row>(),
    [sessionInfo, setSessionInfo] = useState<Row>(),
    [types, setTypes] = useState<Row[]>([]),
    [disputes, setDisputes] = useState<Row[]>([]),
    [disputeNext, setDisputeNext] = useState<string | null>(null),
    [selected, setSelected] = useState<string[]>([]),
    [preview, setPreview] = useState<Row>(),
    [loading, setLoading] = useState(false),
    [correction, setCorrection] = useState<string>(),
    [history, setHistory] = useState<Row>();
  const disabled = loading || ops.busy || ops.pending;
  async function load(after?: string) {
    setLoading(true);
    try {
      if (actor.role === "COACH" && sessionId) {
        const p = await ops.read(
          `attendance/sessions/${sessionId}${after ? "?after=" + after : ""}`,
        );
        setSessionInfo(p.session);
        const history = await ops.read(base + "history");
        const map = new Map(history.items.map((r: Row) => [r.bookingId, r]));
        setRows((old) => [
          ...(after ? old : []),
          ...p.items.map((r: Row) => {
            const h = map.get(r.bookingId) as Row | undefined;
            const last = h?.revisions.at(-1);
            return {
              ...r,
              submissionOverdue: p.submissionOverdue,
              captureAllowed:
                p.submissionEnabled &&
                new Date(p.serverTime) >= new Date(p.session.startsAt),
              expectedRevision: r.revision,
              expectedScheduleRevision: p.session.revision,
              scheduledStart: p.session.startsAt,
              scheduledEnd: p.session.endsAt,
              details: last?.details,
              returnDecision: last?.returnDecision,
            };
          }),
        ]);
        setNext(p.nextCursor);
      } else {
        const p = await ops.read(
          base +
            (reviewer ? "queue" : "history") +
            (sessionId && reviewer
              ? "?sessionId=" + sessionId + (after ? "&after=" + after : "")
              : after
                ? "?after=" + after
                : ""),
        );
        setRows((old) => [...(after ? old : []), ...p.items]);
        setNext(p.nextCursor);
      }
    } catch (e) {
      ops.setMessage(e instanceof Error ? e.message : "Attendance unavailable");
    } finally {
      setLoading(false);
    }
  }
  async function loadDisputes(after?: string) {
    try {
      const p = await ops.read(
        base + "disputes" + (after ? "?after=" + after : ""),
      );
      setDisputes((old) => [...(after ? old : []), ...p.items]);
      setDisputeNext(p.nextCursor);
    } catch (e) {
      ops.setMessage(String(e));
    }
  }
  async function loadTypes() {
    try {
      const items: Row[] = [];
      let after: string | null = null;
      do {
        const page = await ops.read(
          "session-types?limit=100" + (after ? "&after=" + after : ""),
        );
        items.push(...page.items);
        after = page.nextCursor;
      } while (after);
      setTypes(items);
    } catch (e) {
      ops.setMessage(e instanceof Error ? e.message : "Session types unavailable");
    }
  }
  useEffect(() => {
    if (ops.ready) {
      void load();
      void ops.read(base + "configuration").then(setConfiguration);
      if (actor.role !== "COACH") void loadDisputes();
      if (actor.role === "ADMIN") void loadTypes();
    }
  }, [ops.ready, sessionId]);
  async function send(path: string, v: Row) {
    const result = await ops.send(base + path, v);
    if (result) {
      setPreview(undefined);
      setSelected([]);
      setCorrection(undefined);
      await load();
      if (actor.role !== "COACH") await loadDisputes();
    }
    return result;
  }
  async function seeHistory(id: string) {
    try {
      setHistory(await ops.read(base + "history/" + id));
    } catch (e) {
      ops.setMessage(String(e));
    }
  }
  if (ops.denied) return <p role="alert">Access changed. Sign in again.</p>;
  if (!ops.ready) return <p role="status">Checking access…</p>;
  return (
    <section
      className="panel m1-operations"
      aria-label="Attendance policy workspace"
    >
      {sessionInfo && (
        <h2>
          {sessionInfo.sessionTypeName} · {dateTime(sessionInfo.startsAt)}
        </h2>
      )}
      <p>
        Attendance is reviewed separately from submission. Entitlement changes
        only after verification.
      </p>
      {ops.message && (
        <p
          role={ops.message === "Saved." ? "status" : "alert"}
          className="notice"
        >
          {ops.message}
        </p>
      )}
      {ops.pending && (
        <button
          disabled={ops.busy}
          onClick={async () => {
            if (await ops.send()) {
              await load();
              if (actor.role !== "COACH") await loadDisputes();
            }
          }}
        >
          Retry original request
        </button>
      )}
      <button
        className="button quiet"
        disabled={disabled}
        onClick={() => void load()}
      >
        Refresh attendance
      </button>
      {actor.role === "ADMIN" && configuration && (
        <Configuration
          policy={configuration.policy}
          configured={Boolean(configuration.id)}
          types={types}
          disabled={disabled}
          save={async (v) => {
            if (await send("configuration", v))
              setConfiguration(await ops.read(base + "configuration"));
          }}
        />
      )}
      {reviewer && (
        <>
          <h2>Verification queue</h2>
          <button
            disabled={disabled || !selected.length}
            onClick={async () => {
              const p = await ops.send(base + "batches", {
                selections: rows
                  .filter((r) => selected.includes(r.bookingId))
                  .map(select),
              });
              if (p) setPreview(p);
            }}
          >
            Preview selected records
          </button>
          {preview && (
            <div role="region" aria-label="Bulk confirmation summary">
              <h3>Confirm batch</h3>
              {preview.selections.items.map((r: Row) => (
                <p key={r.bookingId}>
                  {
                    rows.find((x) => x.bookingId === r.bookingId)
                      ?.clientDisplayName
                  }{" "}
                  ·{" "}
                  {r.eligible
                    ? `Eligible: ${r.chargeUnits} session charge`
                    : r.exclusions.map(label).join(", ")}
                </p>
              ))}
              <p>
                Each saved record will be rechecked. Excluded records will
                remain unchanged.
              </p>
              <button
                disabled={disabled}
                onClick={() =>
                  void send("batches/" + preview.id + "/execute", {
                    confirm: true,
                  })
                }
              >
                Confirm this batch
              </button>
            </div>
          )}
        </>
      )}
      {rows.map((r) => (
        <article
          key={r.bookingId}
          data-booking-id={r.bookingId}
          className="panel"
        >
          <h3>
            {r.clientDisplayName ?? r.sessionTypeName ?? "Session"} ·{" "}
            {label(r.outcome ?? r.revisions?.at(-1)?.outcome ?? "UNSUBMITTED")}
          </h3>
          <p>
            {dateTime(r.scheduledStart)} ·{" "}
            {label(r.status ?? r.reviewStatus ?? r.bookingStatus)}
            {r.overdue ? " · Review overdue" : ""}
          </p>
          {"balance" in r && (
            <p>
              Remaining sessions:{" "}
              {r.balance === null ? "Time membership" : r.balance}
            </p>
          )}
          <button
            disabled={disabled}
            onClick={() => void seeHistory(r.bookingId)}
          >
            Attendance history
          </button>
          {reviewer && (
            <>
              <label>
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={selected.includes(r.bookingId)}
                  onChange={(e) =>
                    setSelected((old) =>
                      e.target.checked
                        ? [...old, r.bookingId]
                        : old.filter((x) => x !== r.bookingId),
                    )
                  }
                />{" "}
                Select for bulk preview
              </label>
              <p>{[...r.failures, ...r.blocks].map(label).join(" · ")}</p>
              {r.details?.durationMinutes !== null && (
                <p>
                  Actual duration: {r.details?.durationMinutes ?? "—"} minutes
                </p>
              )}
              {r.status === "RETURNED" && r.currentVerificationId && (
                <>
                  <p>{r.returnDecision?.reason}</p>
                  <PolicySubmissionForm
                    row={r}
                    correction
                    disabled={disabled}
                    onSubmit={(v) => void send("submissions", v)}
                  />
                </>
              )}
              {r.status === "VERIFIED" ? (
                <>
                  <button
                    disabled={disabled}
                    onClick={() =>
                      setCorrection(
                        correction === r.bookingId ? undefined : r.bookingId,
                      )
                    }
                  >
                    Correct verified attendance
                  </button>
                  {correction === r.bookingId && (
                    <PolicySubmissionForm
                      row={r}
                      correction
                      disabled={disabled}
                      onSubmit={(v) => void send("submissions", v)}
                    />
                  )}
                </>
              ) : (
                r.status === "PENDING_REVIEW" && (
                  <>
                    {r.withdrawal ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const f = new FormData(e.currentTarget);
                          void send("reviews", {
                            ...select(r),
                            requestId: r.withdrawal.id,
                            action: f.get("action"),
                            reason: f.get("reason"),
                          });
                        }}
                      >
                        <p>
                          Coach withdrawal request: {r.withdrawal.data.reason}
                        </p>
                        <Input
                          name="reason"
                          title="Reviewer explanation"
                          required
                        />
                        <select name="action">
                          <option value="WITHDRAWAL_APPROVED">
                            Approve withdrawal
                          </option>
                          <option value="WITHDRAWAL_DECLINED">
                            Decline withdrawal
                          </option>
                        </select>
                        <button disabled={disabled}>Record decision</button>
                      </form>
                    ) : (
                      <>
                        {actor.role === "ADMIN" &&
                          r.blocks.includes("LATE_APPROVAL_PENDING") && (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                void send("reviews", {
                                  ...select(r),
                                  action: "LATE_APPROVED",
                                  reason: new FormData(e.currentTarget).get(
                                    "reason",
                                  ),
                                });
                              }}
                            >
                              <Input
                                name="reason"
                                title="Admin late-submission approval reason"
                                required
                              />
                              <button disabled={disabled}>
                                Approve late submission
                              </button>
                            </form>
                          )}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const f = new FormData(e.currentTarget),
                              v: Row = { ...select(r) };
                            for (const k of [
                              "exceptionReason",
                              "overrideReason",
                              "treatment",
                              "selfReason",
                            ])
                              if (f.get(k)) v[k] = f.get(k);
                            if (f.get("selfVerification"))
                              v.selfVerification = true;
                            void send("verifications", v);
                          }}
                        >
                          {actor.role === "ADMIN" && (
                            <>
                              <Input
                                name="exceptionReason"
                                title="Admin exception reason (required for validation failures)"
                              />
                              <Input
                                name="overrideReason"
                                title="No-show or cancellation override reason"
                              />
                              <label>
                                Entitlement treatment
                                <select name="treatment">
                                  <option value="">Apply normal policy</option>
                                  <option value="NO_CHARGE">
                                    Explicitly no charge
                                  </option>
                                  <option value="CHARGE_ONE">
                                    Explicitly charge one session
                                  </option>
                                </select>
                              </label>
                              {r.submittedById === actor.id && (
                                <>
                                  <label>
                                    <input
                                      type="checkbox"
                                      name="selfVerification"
                                      required
                                    />{" "}
                                    Explicit Admin self-verification
                                  </label>
                                  <Input
                                    name="selfReason"
                                    title="Self-verification reason"
                                    required
                                  />
                                </>
                              )}
                            </>
                          )}
                          <p>
                            Normal policy effect: {r.chargeUnits} whole session
                            charge. Any Admin exception must select its own
                            explicit treatment.
                          </p>
                          <label>
                            <input
                              name="confirmVerification"
                              type="checkbox"
                              required
                            />{" "}
                            I confirm this outcome and the displayed entitlement
                            treatment.
                          </label>
                          <button
                            disabled={
                              disabled ||
                              r.blocks.some(
                                (x: string) =>
                                  x !== "SELF_VERIFICATION_REASON_REQUIRED",
                              ) ||
                              (actor.role !== "ADMIN" && r.failures.length > 0)
                            }
                          >
                            Verify this record
                          </button>
                        </form>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void send("reviews", {
                              ...select(r),
                              action: "RETURNED",
                              reason: new FormData(e.currentTarget).get(
                                "reason",
                              ),
                            });
                          }}
                        >
                          <Input
                            name="reason"
                            title="Return explanation"
                            required
                          />
                          <button disabled={disabled}>
                            Return for correction
                          </button>
                        </form>
                      </>
                    )}
                  </>
                )
              )}
            </>
          )}
          {actor.role === "COACH" &&
            r.reviewStatus === "UNSUBMITTED" &&
            r.submissionOverdue && (
              <p role="status">
                Attendance submission overdue. A late submission needs an
                explanation and Admin approval.
              </p>
            )}
          {actor.role === "COACH" &&
            (["UNSUBMITTED", "RETURNED"].includes(r.reviewStatus) ? (
              <>
                <p>{r.returnDecision?.reason}</p>
                <PolicySubmissionForm
                  row={r}
                  disabled={disabled || r.captureAllowed === false}
                  onSubmit={(v) => void send("submissions", v)}
                />
              </>
            ) : (
              r.reviewStatus === "PENDING_REVIEW" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send("reviews", {
                      ...select(r),
                      action: "WITHDRAWAL_REQUESTED",
                      reason: new FormData(e.currentTarget).get("reason"),
                    });
                  }}
                >
                  <Input
                    name="reason"
                    title="Withdrawal request reason"
                    required
                  />
                  <button disabled={disabled}>Request withdrawal</button>
                </form>
              )
            ))}
          {actor.role === "CLIENT" && r.currentVerificationId && (
            <DisputeForm
              row={r}
              disabled={disabled}
              submit={(v) => void send("disputes", v)}
            />
          )}
        </article>
      ))}
      {next && (
        <button disabled={disabled} onClick={() => void load(next)}>
          Load more attendance
        </button>
      )}
      {history && (
        <section aria-label="Attendance history">
          <h2>Attendance history</h2>
          <button onClick={() => setHistory(undefined)}>Close history</button>
          {history.items.flatMap((r: Row) =>
            r.revisions.map((v: Row) => (
              <article key={v.id}>
                <p>
                  Revision {v.revision}: {label(v.outcome)} · {label(v.status)}{" "}
                  · {v.durationMinutes ?? "—"} minutes
                </p>
                <p>
                  {v.actualStart ? dateTime(v.actualStart) : "No actual start"}{" "}
                  — {v.actualEnd ? dateTime(v.actualEnd) : "No actual end"}
                </p>
                <p>
                  {v.verifiedAt
                    ? "Verified " + dateTime(v.verifiedAt)
                    : "Awaiting review"}
                </p>
                {actor.role === "CLIENT" && v.verificationId && (
                  <DisputeForm
                    row={{
                      bookingId: r.bookingId,
                      currentVerificationId: v.verificationId,
                    }}
                    disabled={disabled}
                    submit={(x) => void send("disputes", x)}
                  />
                )}
              </article>
            )),
          )}
        </section>
      )}
      {actor.role !== "COACH" && (
        <>
          <h2>Attendance disputes</h2>
          {disputes.map((d) => (
            <DisputeCard
              key={d.id}
              actor={actor}
              dispute={d}
              disabled={disabled}
              send={send}
              reload={loadDisputes}
            />
          ))}
          {disputeNext && (
            <button
              disabled={disabled}
              onClick={() => void loadDisputes(disputeNext)}
            >
              Load more disputes
            </button>
          )}
        </>
      )}
    </section>
  );
}
function DisputeForm({
  row,
  disabled,
  submit,
}: {
  row: Row;
  disabled: boolean;
  submit: (v: Row) => void;
}) {
  return (
    <details>
      <summary>Dispute this verified record</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          submit({
            bookingId: row.bookingId,
            verificationId: row.currentVerificationId,
            reason: f.get("reason"),
            explanation: f.get("explanation"),
          });
        }}
      >
        <label>
          Reason
          <select name="reason">
            {[
              "OUTCOME_INCORRECT",
              "TIMING_INCORRECT",
              "ENTITLEMENT_INCORRECT",
              "OTHER",
            ].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <Input name="explanation" title="Explain the issue" required />
        <p>
          Submit within 14 days of verification. Optional PNG, JPEG or PDF
          evidence can be added after submission (5 MiB each, up to five files).
        </p>
        <button disabled={disabled}>Submit dispute</button>
      </form>
    </details>
  );
}
function DisputeCard({
  actor,
  dispute: d,
  disabled,
  send,
  reload,
}: {
  actor: Actor;
  dispute: Row;
  disabled: boolean;
  send: (path: string, v: Row) => Promise<any>;
  reload: () => Promise<void>;
}) {
  const [file, setFile] = useState<File>(),
    [uploading, setUploading] = useState(false),
    [message, setMessage] = useState(""),
    intent = useRef<{ file: File; key: string } | undefined>(undefined);
  const terminal = ![
      "RECEIVED",
      "IN_REVIEW",
      "MORE_INFORMATION_REQUIRED",
    ].includes(d.state),
    client = actor.role === "CLIENT";
  async function upload() {
    if (uploading || !file) return;
    if (!intent.current || intent.current.file !== file)
      intent.current = { file, key: crypto.randomUUID() };
    setUploading(true);
    try {
      const csrf = await fetch("/api/session/csrf", { cache: "no-store" }).then(
        (r) => r.json(),
      );
      const response = await fetch(
        "/api/studio/v1/" + base + `disputes/${d.id}/evidence`,
        {
          method: "POST",
          headers: {
            "Content-Type": file.type,
            "X-Studio-Actor": actor.id,
            "X-CSRF-Token": csrf.csrfToken,
            "Idempotency-Key": intent.current.key,
          },
          body: file,
        },
      );
      if (!response.ok) {
        if (response.status < 500 && response.status !== 429)
          intent.current = undefined;
        throw Error((await response.json()).code);
      }
      intent.current = undefined;
      setFile(undefined);
      setMessage("Evidence saved privately.");
      await reload();
    } catch (e) {
      setMessage(String(e));
    } finally {
      setUploading(false);
    }
  }
  return (
    <article className="panel">
      <h3>
        {label(d.state)}
        {d.overdue ? " · Overdue" : ""}
      </h3>
      <p>
        {d.explanation} · {dateTime(d.createdAt)}
      </p>
      <p>Review due {dateTime(d.dueAt)}</p>
      {d.events
        .filter((e: Row) => e.publicExplanation)
        .map((e: Row) => (
          <p key={e.id}>
            {dateTime(e.createdAt)}: {e.publicExplanation}
          </p>
        ))}
      {d.evidence.map((e: Row) => (
        <p key={e.id}>
          <a href={"/api/studio/v1/" + base + "evidence/" + e.id}>
            Download evidence ({e.mediaType}, {e.bytes} bytes)
          </a>
        </p>
      ))}
      {!terminal && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void send(`disputes/${d.id}/actions`, {
              action: f.get("action"),
              explanation: f.get("explanation"),
              expectedEventId: d.events.at(-1).id,
              ...(!client && f.get("internalNotes")
                ? { internalNotes: f.get("internalNotes") }
                : {}),
            });
          }}
        >
          <label>
            Action
            <select name="action">
              {(client
                ? d.state === "MORE_INFORMATION_REQUIRED"
                  ? ["RESPOND", "WITHDRAW"]
                  : ["WITHDRAW"]
                : [
                    "ASSIGN",
                    "ACCEPTED",
                    "REJECTED",
                    "MORE_INFORMATION_REQUIRED",
                  ]
              ).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <Input
            name="explanation"
            title="Explanation visible to Client"
            required
          />
          {!client && (
            <Input
              name="internalNotes"
              title="Internal reviewer notes (private)"
            />
          )}
          <button disabled={disabled}>Record dispute action</button>
        </form>
      )}
      {client && !terminal && (
        <div>
          <input
            aria-label="Supporting image or document"
            type="file"
            accept="image/png,image/jpeg,application/pdf"
            disabled={disabled || uploading}
            onChange={(e) => {
              intent.current = undefined;
              setFile(e.target.files?.[0]);
            }}
          />
          <button
            disabled={disabled || uploading || !file || file.size > 5242880}
            onClick={() => void upload()}
          >
            Upload evidence
          </button>
          {message && <p role="status">{message}</p>}
        </div>
      )}
    </article>
  );
}
