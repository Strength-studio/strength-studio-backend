import { isISO8601 } from "class-validator";
import { offsetInstant } from "../scheduling/scheduling.dto";
import { failure } from "../platform/http";
import { riyadhDate, dateOnly } from "../platform/riyadh-calendar";

export const POLICY_REF = "ABP-v1";
export const OUTCOMES = [
  "COMPLETED",
  "NO_SHOW",
  "CANCELLED",
  "COACH_ABSENT",
] as const;
export type PolicyOutcome = (typeof OUTCOMES)[number];
export type Policy = {
  submissionHours: number;
  reminderHours: number[];
  reviewHours: number;
  graceDays: number;
  lateStartMinutes: number;
  minimumMinutes: Record<string, number>;
  noShowCharge: boolean;
  cancellationCharge: "NONE" | "ALWAYS" | "SHORT_NOTICE";
  cancellationNoticeHours: number;
  clientCancellation: "DIRECT" | "REQUEST";
};
export const defaultPolicy: Policy = {
  submissionHours: 48,
  reminderHours: [24, 48],
  reviewHours: 48,
  graceDays: 14,
  lateStartMinutes: 15,
  minimumMinutes: {},
  noShowCharge: false,
  cancellationCharge: "NONE",
  cancellationNoticeHours: 0,
  clientCancellation: "REQUEST",
};
export type Submission = {
  outcome: PolicyOutcome;
  actualStart?: string;
  actualEnd?: string;
  notes?: string;
  earlyCompletionReason?: string;
  lateStartReason?: string;
  lateSubmissionReason?: string;
  noShowConfirmed?: boolean;
  cancellationReason?: string;
  cancellationInitiator?: "CLIENT" | "COACH" | "ADMIN" | "STUDIO";
  coachAbsenceReason?: string;
};
export type Snapshot = {
  versionId: string | null;
  policy: Policy;
  scheduledStart: string;
  scheduledEnd: string;
  actualStart: string | null;
  actualEnd: string | null;
  durationMinutes: number | null;
  flags: string[];
  notes: string;
  earlyCompletionReason: string | null;
  lateStartReason: string | null;
  lateSubmissionReason: string | null;
  noShowConfirmed: boolean;
  cancellationReason: string | null;
  cancellationInitiator: string | null;
  coachAbsenceReason: string | null;
};
const keys = Object.keys(defaultPolicy);
export function checkedPolicy(input: unknown): Policy {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw failure(400, "INVALID_ATTENDANCE_POLICY");
  const p = input as Policy;
  if (
    Object.keys(p).some((k) => !keys.includes(k)) ||
    keys.some((k) => !(k in p))
  )
    throw failure(400, "INVALID_ATTENDANCE_POLICY");
  for (const [name, max] of [
    ["submissionHours", 720],
    ["reviewHours", 720],
    ["graceDays", 365],
    ["lateStartMinutes", 240],
    ["cancellationNoticeHours", 720],
  ] as const) {
    if (
      !Number.isInteger(p[name]) ||
      p[name] <
        (name === "submissionHours" || name === "reviewHours" ? 1 : 0) ||
      p[name] > max
    )
      throw failure(400, "INVALID_ATTENDANCE_POLICY");
  }
  if (
    !Array.isArray(p.reminderHours) ||
    p.reminderHours.length !== 2 ||
    new Set(p.reminderHours).size !== 2 ||
    p.reminderHours.some(
      (h) => !Number.isInteger(h) || h < 1 || h > p.submissionHours,
    ) ||
    !p.reminderHours.includes(p.submissionHours)
  )
    throw failure(400, "INVALID_ATTENDANCE_POLICY");
  if (
    typeof p.noShowCharge !== "boolean" ||
    !["NONE", "ALWAYS", "SHORT_NOTICE"].includes(p.cancellationCharge) ||
    !["DIRECT", "REQUEST"].includes(p.clientCancellation) ||
    !p.minimumMinutes ||
    Array.isArray(p.minimumMinutes) ||
    typeof p.minimumMinutes !== "object"
  )
    throw failure(400, "INVALID_ATTENDANCE_POLICY");
  for (const [id, minimum] of Object.entries(p.minimumMinutes)) {
    if (
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ||
      !Number.isInteger(minimum) ||
      minimum < 1 ||
      minimum > 1440
    )
      throw failure(400, "INVALID_ATTENDANCE_POLICY");
  }
  return JSON.parse(JSON.stringify(p));
}
export function note(value: unknown, required = false, max = 1000): string {
  if (value === undefined || value === null) {
    if (required) throw failure(400, "ATTENDANCE_REASON_REQUIRED");
    return "";
  }
  if (
    typeof value !== "string" ||
    value.length > max ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
  )
    throw failure(400, "INVALID_ATTENDANCE_TEXT");
  const result = value.trim();
  if (required && !result) throw failure(400, "ATTENDANCE_REASON_REQUIRED");
  return result;
}
function instant(value: unknown): Date {
  if (
    typeof value !== "string" ||
    !offsetInstant.test(value) ||
    !isISO8601(value, { strict: true, strictSeparator: true })
  )
    throw failure(400, "ACTUAL_SESSION_TIMES_REQUIRED");
  const d = new Date(value);
  if (!Number.isFinite(d.valueOf()))
    throw failure(400, "INVALID_ACTUAL_SESSION_TIME");
  return d;
}
export function capture(
  policy: Policy,
  versionId: string | null,
  session: { startsAt: Date; endsAt: Date; sessionTypeId: string },
  input: Submission,
  now: Date,
): Snapshot {
  if (!OUTCOMES.includes(input.outcome))
    throw failure(400, "ATTENDANCE_OUTCOME_NOT_SUPPORTED");
  if (now < session.startsAt) throw failure(409, "SESSION_NOT_STARTED");
  const late =
    now.valueOf() >
    session.startsAt.valueOf() + policy.submissionHours * 3600000;
  const flags: string[] = late ? ["LATE_SUBMISSION"] : [];
  let start: Date | null = null,
    end: Date | null = null,
    duration: number | null = null;
  if (input.outcome === "COMPLETED") {
    start = instant(input.actualStart);
    end = instant(input.actualEnd);
    if (end <= start || end > now)
      throw failure(400, "INVALID_ACTUAL_SESSION_TIME");
    duration = (end.valueOf() - start.valueOf()) / 60000;
    note(input.earlyCompletionReason, end < session.endsAt);
    note(
      input.lateStartReason,
      start.valueOf() - session.startsAt.valueOf() >
        policy.lateStartMinutes * 60000,
    );
    const minimum = policy.minimumMinutes[session.sessionTypeId];
    if (minimum === undefined) flags.push("MINIMUM_DURATION_NOT_CONFIGURED");
    else if (duration < minimum) flags.push("BELOW_MINIMUM_DURATION");
  } else {
    if (input.actualStart !== undefined || input.actualEnd !== undefined)
      throw failure(400, "ACTUAL_TIMES_ONLY_FOR_COMPLETED");
    if (input.outcome === "NO_SHOW" && input.noShowConfirmed !== true)
      throw failure(400, "NO_SHOW_CONFIRMATION_REQUIRED");
    if (input.outcome === "CANCELLED") {
      note(input.cancellationReason, true);
      if (
        !["CLIENT", "COACH", "ADMIN", "STUDIO"].includes(
          input.cancellationInitiator ?? "",
        )
      )
        throw failure(400, "CANCELLATION_INITIATOR_REQUIRED");
    }
    if (input.outcome === "COACH_ABSENT") note(input.coachAbsenceReason, true);
  }
  return {
    versionId,
    policy: JSON.parse(JSON.stringify(policy)),
    scheduledStart: session.startsAt.toISOString(),
    scheduledEnd: session.endsAt.toISOString(),
    actualStart: start?.toISOString() ?? null,
    actualEnd: end?.toISOString() ?? null,
    durationMinutes: duration,
    flags,
    notes: note(input.notes),
    earlyCompletionReason: note(input.earlyCompletionReason) || null,
    lateStartReason: note(input.lateStartReason) || null,
    lateSubmissionReason: note(input.lateSubmissionReason, late) || null,
    noShowConfirmed: input.noShowConfirmed === true,
    cancellationReason: note(input.cancellationReason) || null,
    cancellationInitiator: input.cancellationInitiator ?? null,
    coachAbsenceReason: note(input.coachAbsenceReason) || null,
  };
}
export function charge(
  outcome: string,
  policy: Policy,
  scheduledStart: Date,
  cancellationAt?: Date | null,
): boolean {
  if (outcome === "COMPLETED" || outcome === "ATTENDED") return true;
  if (outcome === "NO_SHOW") return policy.noShowCharge;
  if (outcome === "CANCELLED")
    return (
      policy.cancellationCharge === "ALWAYS" ||
      (policy.cancellationCharge === "SHORT_NOTICE" &&
        !!cancellationAt &&
        scheduledStart.valueOf() - cancellationAt.valueOf() <
          policy.cancellationNoticeHours * 3600000)
    );
  return false; // Coach absence (and historical retraction) can never charge a Client.
}
export function outsideGrace(
  validThrough: Date,
  graceDays: number,
  now: Date,
): boolean {
  const deadline = new Date(dateOnly(validThrough) + "T00:00:00Z");
  deadline.setUTCDate(deadline.getUTCDate() + graceDays);
  return riyadhDate(now) > deadline.toISOString().slice(0, 10);
}
