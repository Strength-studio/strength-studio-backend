import { NextRequest, NextResponse } from "next/server";
import { catalogBody } from "./catalog-relay";
import {
  accessCookie,
  api,
  forwardedClientIp,
  refreshCookie,
  reply,
  resolveIdentity,
  trustedOrigin,
  validCsrf,
} from "./session";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const kinds = [
  "BOOKING_REVIEW",
  "BOOKING_CHANGE",
  "ATTENDANCE_REVIEW",
  "ATTENDANCE_RETURNED",
  "MEMBERSHIP_EXPIRED",
  "MEMBERSHIP_SUSPENDED",
  "PAYMENT_REVIEW",
  "UNAPPLIED_FUNDS",
  "INSTALLMENT_OVERDUE",
  "REFUND_REVIEW",
  "REFUND_UNCERTAIN",
  "FINANCIAL_CORRECTION",
  "NOTIFICATION_FAILED",
  "NOTIFICATION_PAUSED",
];
function route(p: string[], method: string) {
  if (p[0] !== "operations") return null;
  if (
    method === "GET" &&
    p.length === 2 &&
    ["queues", "report", "audit", "readiness"].includes(p[1])
  )
    return p[1];
  if (method === "POST" && p.length === 2 && p[1] === "exports")
    return "create";
  if (
    method === "GET" &&
    p.length === 3 &&
    p[1] === "exports" &&
    uuid.test(p[2])
  )
    return "download";
  return null;
}
function pick(v: any, keys: string[]) {
  return v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(
        keys
          .filter(
            (k) =>
              ["string", "number", "boolean"].includes(typeof v[k]) ||
              v[k] === null,
          )
          .map((k) => [k, v[k]]),
      )
    : {};
}
const reportFields = {
  memberships: [
    "ACTIVE",
    "PENDING_ACTIVATION",
    "SCHEDULED",
    "SUSPENDED",
    "EXPIRED",
    "TERMINATED",
  ],
  bookings: ["PENDING", "CONFIRMED", "REJECTED", "CANCELLED"],
  attendance: ["submittedRevisions", "verifiedParticipants","verificationEvents","verifiedCompletedSessions","verifiedActualDurationMinutes","legacyCompletionsWithoutActualTimes"],
  entitlements: [
    "ledgerUnitsAllStatuses",
    "grantCount",
    "consumptionCount",
    "note",
  ],
  money: [
    "recordedReceipts",
    "verifiedReceipts",
    "authorizedPrincipal",
    "netPurchaseSettlement",
    "spendableUnapplied",
    "creditBalance",
    "refundHolds",
    "actualRefundPayout",
    "returnedPayout",
    "outstandingReceivable",
    "overdueInstallments",
    "purchasesRequiringReview",
    "note",
  ],
  notifications: [
    "PENDING",
    "LEASED",
    "DELIVERED",
    "FAILED",
    "PAUSED",
    "SUPPRESSED",
  ],
};
function projection(type: string, v: any): any {
  if (type === "create") return pick(v, ["exportId", "format", "scope"]);
  if (type === "download")
    return {
      ...pick(v, ["id", "kind", "createdAt"]),
      content: projection(
        v.kind === "REPORT"
          ? "report"
          : v.kind === "AUDIT"
            ? "audit"
            : "queues",
        v.content,
      ),
    };
  if (type === "report")
    return {
      ...pick(v, ["asOf", "businessDate", "currency", "scope"]),
      ...Object.fromEntries(
        Object.entries(reportFields).map(([k, fields]) => [
          k,
          pick(v[k], fields),
        ]),
      ),
    };
  if (type === "readiness")
    return {
      ...pick(v, [
        "application",
        "database",
        "notificationDispatch",
        "externalEmail",
        "attendanceCapture",
        "deployment",
        "operationalEvidence",
        "asOf",
      ]),
      attendancePolicy: {
        ...pick(v.attendancePolicy, [
          "status",
          "versionId",
          "evidence",
          "push",
          "sms",
        ]),
        missingMinimumTypes: (
          v.attendancePolicy?.missingMinimumTypes ?? []
        ).map((t: any) => pick(t, ["id", "name"])),
      },
      migration: pick(v.migration, [
        "expectedMigration",
        "expectedApplied",
        "unfinishedMigrations",
        "requiredTablesPresent",
      ]),
      backup: pick(v.backup, [
        "status",
        "lastVerifiedProductionRestore",
        "operatorReportedRestoreAt",
        "evidence",
      ]),
      worker: pick(v.worker, [
        "running",
        "stopping",
        "ticks",
        "lastTickAt",
        "errors",
      ]),
    };
  return {
    ...pick(v, ["nextCursor", "asOf", "businessDate"]),
    items: (v.items ?? []).map((row: any) =>
      type === "audit"
        ? {
            ...pick(row, [
              "id",
              "createdAt",
              "actorId",
              "action",
              "targetType",
              "targetId",
              "requestId",
              "reason",
            ]),
            details: pick(row.details, [
              "membershipId",
              "purchaseId",
              "paymentId",
              "bookingId",
              "scheduledSessionId",
              "kind",
              "amount",
              "currency",
              "status",
              "previousStatus",
              "revision",
              "policyRef",
              "decision",
              "sourceChangeId",
              "originalEntryId",
              "originalAllocationId",
              "exportId",
              "scope",
              "limit",
            ]),
          }
        : pick(row, [
            "kind",
            "id",
            "clientId",
            "label",
            "status",
            "amount",
            "startsAt",
            "sourceSessionId",
          ]),
    ),
  };
}
export async function operationsCenterRelay(r: NextRequest, p: string[]) {
  const type = route(p, r.method);
  if (!type) {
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
      !["queues", "audit"].includes(type) ||
      query.has(k) ||
      !(
        (k === "limit" && /^(?:[1-9][0-9]?|100)$/.test(v)) ||
        (k === "after" && v.length <= 250 && /^[A-Za-z0-9_-]+$/.test(v)) ||
        (type === "queues" && k === "kind" && kinds.includes(v))
      )
    )
      return reply({ code: "INVALID_INPUT" }, 400);
    query.set(k, v);
  }
  try {
    const forwardedFor = forwardedClientIp(r);
    let options: Parameters<typeof api>[2] = { token, query, forwardedFor };
    if (r.method === "POST") {
      const refresh = r.cookies.get(refreshCookie)?.value;
      if (!trustedOrigin(r) || !refresh || !validCsrf(r, refresh))
        return reply({ code: "CSRF_DENIED" }, 403);
      const identity = await resolveIdentity(token, forwardedFor);
      if (!identity.ok)
        return reply(
          { code: "UNAUTHENTICATED" },
          identity.status === 401 ? 401 : 503,
        );
      if (identity.actor.role !== "ADMIN")
        return reply({ code: "FORBIDDEN" }, 403);
      if (r.headers.get("x-studio-actor") !== identity.actor.id)
        return reply({ code: "ACTOR_CHANGED" }, 403);
      const key = r.headers.get("idempotency-key") ?? "";
      if (!/^[a-zA-Z0-9._-]{1,128}$/.test(key))
        return reply({ code: "INVALID_IDEMPOTENCY_KEY" }, 400);
      const data = await catalogBody(r);
      if ("status" in data)
        return reply({ code: "INVALID_INPUT" }, data.status);
      if (
        Object.keys(data.body).some(
          (k) => !["type", "kind", "after", "limit", "reason"].includes(k),
        )
      )
        return reply({ code: "INVALID_INPUT" }, 400);
      options = { token, body: data.body, idempotencyKey: key, forwardedFor };
    }
    const response = await api(
      p.join("/"),
      r.method as "GET" | "POST",
      options,
    );
    const body = await response.json();
    if (!response.ok)
      return reply(
        { code: body.code, requestId: body.requestId },
        response.status,
      );
    const result = reply(projection(type, body), response.status);
    if (type === "download")
      result.headers.set(
        "Content-Disposition",
        'attachment; filename="strength-studio-export-' + p[2] + '.json"',
      );
    return result;
  } catch {
    return reply({ code: "DASHBOARD_UNAVAILABLE" }, 503);
  }
}
