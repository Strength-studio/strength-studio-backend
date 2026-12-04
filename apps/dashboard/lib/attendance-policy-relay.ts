import { NextRequest, NextResponse } from "next/server";
import { catalogBody } from "./catalog-relay";
import {
  accessCookie,
  refreshCookie,
  api,
  forwardedClientIp,
  resolveIdentity,
  reply,
  trustedOrigin,
  validCsrf,
} from "./session";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const selection = ["bookingId", "expectedRevision", "expectedScheduleRevision"];
const submission = [
  "outcome",
  "actualStart",
  "actualEnd",
  "notes",
  "earlyCompletionReason",
  "lateStartReason",
  "lateSubmissionReason",
  "noShowConfirmed",
  "cancellationReason",
  "cancellationInitiator",
  "coachAbsenceReason",
  "correctionReason",
  "correctionOfVerificationId",
  "reviewedReturnId",
];
function route(p: string[], method: string): string[] | null {
  if (p[0] !== "attendance-policy") return null;
  if (
    method === "GET" &&
    p.length === 2 &&
    ["configuration", "queue", "history", "disputes"].includes(p[1])
  )
    return [];
  if (
    method === "GET" &&
    p.length === 3 &&
    ["history", "batches", "evidence"].includes(p[1]) &&
    uuid.test(p[2])
  )
    return [];
  if (method === "POST" && p.length === 2) {
    switch (p[1]) {
      case "configuration":
        return ["policy", "reason"];
      case "submissions":
        return [...selection, ...submission];
      case "reviews":
        return [...selection, "action", "reason", "requestId"];
      case "verifications":
        return [
          ...selection,
          "exceptionReason",
          "treatment",
          "selfVerification",
          "selfReason",
          "overrideReason",
        ];
      case "disputes":
        return [
          "bookingId",
          "verificationId",
          "reason",
          "explanation",
          "lateExceptionReason",
        ];
      case "batches":
        return ["selections"];
    }
  }
  if (method === "POST" && p.length === 4 && uuid.test(p[2])) {
    if (p[1] === "disputes" && p[3] === "actions")
      return ["action", "explanation", "internalNotes", "expectedEventId"];
    if (p[1] === "disputes" && p[3] === "evidence") return [];
    if (p[1] === "batches" && p[3] === "execute") return ["confirm"];
  }
  return null;
}
const safe = new Set(
  "id clientDisplayName sessionTypeName items nextCursor policy evidence types maxBytes maxFiles channelAvailability IN_APP EMAIL PUSH SMS versionId submissionHours reminderHours reviewHours graceDays lateStartMinutes minimumMinutes noShowCharge cancellationCharge cancellationNoticeHours clientCancellation serverTime bookingId sessionId membershipId expectedRevision expectedScheduleRevision outcome submittedById submittedAt dueAt overdue status details returnDecision withdrawal failures blocks balance chargeUnits revisionId revision scheduledStart scheduledEnd actualStart actualEnd durationMinutes flags notes earlyCompletionReason lateStartReason lateSubmissionReason noShowConfirmed cancellationReason cancellationInitiator coachAbsenceReason actorId actorRole permission auditId kind data createdAt decidedAt adminId decision reason old new requestId state clientId verificationId explanation lateExceptionReason reviewerId correctionVerificationId events publicExplanation internalNotes mediaType bytes currentVerificationId revisions verifiedAt correctionOfVerificationId selections eligible exclusions results result expiresAt reference batchId previousVerificationId previousRevisionId oldRevisionId newRevisionId newOutcome debitUnits selfVerification selfReason exceptionReason overrideReason treatment authorizedAt consumptionEntryId reversesEntryId oldVerificationId policyVersionId code contentHash evidenceId oldStatus newStatus sourceChangeId requiredOutcome entitlementTreatment".split(
    " ",
  ),
);
function project(x: any): any {
  return Array.isArray(x)
    ? x.map(project)
    : x && typeof x === "object"
      ? Object.fromEntries(
          Object.entries(x)
            .filter(
              ([k, v]) =>
                safe.has(k) || (uuid.test(k) && typeof v === "number"),
            )
            .map(([k, v]) => [k, project(v)]),
        )
      : x;
}
async function bounded(r: NextRequest, limit: number) {
  const reader = r.body?.getReader();
  if (!reader) throw new Error("INVALID_INPUT");
  const chunks: Uint8Array[] = [];
  let n = 0;
  while (true) {
    const v = await reader.read();
    if (v.done) break;
    n += v.value.length;
    if (n > limit) {
      await reader.cancel();
      throw new Error("EVIDENCE_TOO_LARGE");
    }
    chunks.push(v.value);
  }
  const bytes = new Uint8Array(n);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.length;
  }
  return bytes.buffer;
}
export async function attendancePolicyRelay(r: NextRequest, p: string[]) {
  const allowed = route(p, r.method);
  if (!allowed) {
    const methods = ["GET", "POST"].filter((m) => route(p, m));
    const response = reply(
      { code: methods.length ? "METHOD_NOT_ALLOWED" : "NOT_FOUND" },
      methods.length ? 405 : 404,
    );
    if (methods.length) response.headers.set("Allow", methods.join(", "));
    return response;
  }
  const token = r.cookies.get(accessCookie)?.value;
  if (!token) return reply({ code: "UNAUTHENTICATED" }, 401);
  const query = new URLSearchParams();
  for (const [k, v] of r.nextUrl.searchParams) {
    if (
      r.method !== "GET" ||
      !["queue", "history", "disputes"].includes(p[1]) ||
      query.has(k) ||
      !(
        ((k === "after" || (k === "sessionId" && p[1] === "queue")) &&
          uuid.test(v)) ||
        (k === "limit" && /^(?:[1-9][0-9]?|100)$/.test(v))
      )
    )
      return reply({ code: "INVALID_INPUT" }, 400);
    query.set(k, v);
  }
  try {
    const forwardedFor = forwardedClientIp(r);
    let options: Parameters<typeof api>[2] = { token, forwardedFor, query };
    if (r.method === "POST") {
      const refresh = r.cookies.get(refreshCookie)?.value;
      if (!refresh || !trustedOrigin(r) || !validCsrf(r, refresh))
        return reply({ code: "CSRF_DENIED" }, 403);
      const identity = await resolveIdentity(token, forwardedFor);
      if (!identity.ok)
        return reply(
          { code: "UNAUTHENTICATED" },
          identity.status === 401 ? 401 : 503,
        );
      if (r.headers.get("x-studio-actor") !== identity.actor.id)
        return reply({ code: "ACTOR_CHANGED" }, 403);
      const key = r.headers.get("idempotency-key") ?? "";
      if (!/^[a-zA-Z0-9._-]{1,128}$/.test(key))
        return reply({ code: "INVALID_IDEMPOTENCY_KEY" }, 400);
      if (p[1] === "disputes" && p[3] === "evidence") {
        const type = r.headers.get("content-type") ?? "";
        if (!["image/png", "image/jpeg", "application/pdf"].includes(type))
          return reply({ code: "INVALID_DISPUTE_EVIDENCE" }, 400);
        options = {
          token,
          forwardedFor,
          idempotencyKey: key,
          contentType: type,
          rawBody: await bounded(r, 5242880),
        };
      } else {
        const v = await catalogBody(r);
        if ("status" in v) return reply({ code: "INVALID_INPUT" }, v.status);
        if (Object.keys(v.body).some((k) => !allowed.includes(k)))
          return reply({ code: "INVALID_INPUT" }, 400);
        options = { token, forwardedFor, idempotencyKey: key, body: v.body };
      }
    }
    const response = await api(
      p.join("/"),
      r.method as "GET" | "POST",
      options,
    );
    if (response.ok && p[1] === "evidence")
      return new NextResponse(await response.arrayBuffer(), {
        status: 200,
        headers: {
          "Content-Type":
            response.headers.get("content-type") ?? "application/octet-stream",
          "Content-Disposition":
            response.headers.get("content-disposition") ?? "attachment",
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "sandbox; default-src 'none'",
        },
      });
    if (response.status === 204)
      return new NextResponse(null, {
        status: 204,
        headers: { "Cache-Control": "no-store" },
      });
    const v = await response.json();
    return response.ok
      ? reply(project(v), response.status)
      : reply({ code: v.code, requestId: v.requestId }, response.status);
  } catch (e) {
    return reply(
      {
        code:
          e instanceof Error && e.message === "EVIDENCE_TOO_LARGE"
            ? "EVIDENCE_TOO_LARGE"
            : "DASHBOARD_UNAVAILABLE",
      },
      e instanceof Error && e.message === "EVIDENCE_TOO_LARGE" ? 413 : 503,
    );
  }
}
