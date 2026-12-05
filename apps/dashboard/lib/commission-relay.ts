import { NextRequest } from "next/server";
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
const summary = [
  "id",
  "coachId",
  "coachName",
  "createdAt",
  "revision",
  "currency",
  "amount",
  "paidAmount",
  "outstandingAmount",
  "periodStart",
  "periodEnd",
  "notes",
  "status",
];
const payment = [
  "id",
  "amount",
  "paidAt",
  "recordedAt",
  "reference",
  "notes",
  "reversedAt",
];
const revision = [
  "id",
  "revision",
  "amount",
  "periodStart",
  "periodEnd",
  "notes",
  "recordedAt",
];
const conflicts = new Set([
  "COACH_NOT_ELIGIBLE",
  "COMMISSION_CHANGED",
  "COMMISSION_AMOUNT_BELOW_PAID",
  "COMMISSION_PAYMENT_EXCEEDS_OUTSTANDING",
  "COMMISSION_PAYMENT_IN_FUTURE",
  "COMMISSION_PAYMENT_ALREADY_REVERSED",
  "IDEMPOTENCY_KEY_REUSED",
  "IDEMPOTENCY_KEY_EXPIRED",
]);
function pick(row: any, fields: string[]) {
  return Object.fromEntries(
    fields.filter((k) => Object.hasOwn(row ?? {}, k)).map((k) => [k, row[k]]),
  );
}
export function commissionPath(p: string[]) {
  return ["admin", "coach"].includes(p[0]) && p[1] === "commissions";
}
export async function commissionRelay(r: NextRequest, p: string[]) {
  const review =
    r.method === "GET" &&
    p[0] === "admin" &&
    p.length === 3 &&
    p[2] === "verified-attendance";
  const own = p[0] === "coach",
    list = p.length === 2,
    detail = p.length === 3 && uuid.test(p[2]),
    events =
      p.length === 4 &&
      uuid.test(p[2]) &&
      ["payments", "history"].includes(p[3]);
  const fields =
    r.method === "POST" && !own
      ? list
        ? ["coachId", "amount", "periodStart", "periodEnd", "notes", "reason"]
        : p.length === 4 && uuid.test(p[2])
          ? p[3] === "revisions"
            ? [
                "expectedRevision",
                "amount",
                "periodStart",
                "periodEnd",
                "notes",
                "reason",
              ]
            : p[3] === "payments"
              ? [
                  "expectedRevision",
                  "amount",
                  "paidAt",
                  "reference",
                  "notes",
                  "reason",
                ]
              : null
          : p.length === 6 &&
              uuid.test(p[2]) &&
              p[3] === "payments" &&
              uuid.test(p[4]) &&
              p[5] === "reversal"
            ? ["expectedRevision", "reason"]
            : null
      : null;
  if (r.method === "GET" ? !(list || detail || events || review) : !fields)
    return reply({ code: "NOT_FOUND" }, 404);
  const token = r.cookies.get(accessCookie)?.value;
  if (!token) return reply({ code: "UNAUTHENTICATED" }, 401);
  const query = new URLSearchParams(r.nextUrl.searchParams),
    allowedQuery =
      r.method === "GET"
        ? review
          ? ["coachId", "limit", "after"]
          : list
            ? ["limit", "after", ...(!own ? ["coachId"] : [])]
            : events
              ? ["limit", "after"]
              : []
        : [];
  if (
    [...query.keys()].some(
      (k, i, all) => all.indexOf(k) !== i || !allowedQuery.includes(k),
    )
  )
    return reply({ code: "INVALID_INPUT" }, 400);
  try {
    const forwardedFor = forwardedClientIp(r),
      identity = await resolveIdentity(token, forwardedFor);
    if (!identity.ok)
      return reply(
        {
          code:
            identity.status === 401
              ? "UNAUTHENTICATED"
              : "DASHBOARD_UNAVAILABLE",
        },
        identity.status === 401 ? 401 : 503,
      );
    if (identity.actor.role !== (own ? "COACH" : "ADMIN"))
      return reply({ code: "FORBIDDEN" }, 403);
    let body: object | undefined, key: string | undefined;
    if (fields) {
      const refresh = r.cookies.get(refreshCookie)?.value;
      if (!trustedOrigin(r) || !refresh || !validCsrf(r, refresh))
        return reply({ code: "CSRF_DENIED" }, 403);
      if (r.headers.get("x-studio-actor") !== identity.actor.id)
        return reply({ code: "ACTOR_CHANGED" }, 403);
      key = r.headers.get("idempotency-key") ?? "";
      if (!/^[a-zA-Z0-9._-]{1,128}$/.test(key))
        return reply({ code: "INVALID_IDEMPOTENCY_KEY" }, 400);
      const parsed = await catalogBody(r);
      if ("status" in parsed)
        return reply({ code: "INVALID_INPUT" }, parsed.status);
      if (Object.keys(parsed.body).some((k) => !fields.includes(k)))
        return reply({ code: "INVALID_INPUT" }, 400);
      body = parsed.body;
    }
    const response = await api(p.join("/"), r.method as "GET" | "POST", {
      token,
      query,
      body,
      idempotencyKey: key,
      forwardedFor,
    });
    const data = await response.json();
    if (!response.ok)
      return reply(
        {
          code:
            response.status === 409 && conflicts.has(data?.code)
              ? data.code
              : response.status === 400
                ? "INVALID_INPUT"
                : response.status === 403
                  ? "FORBIDDEN"
                  : response.status === 401
                    ? "UNAUTHENTICATED"
                    : response.status === 404
                      ? "COMMISSION_NOT_FOUND"
                      : response.status === 429
                        ? "RATE_LIMITED"
                        : response.status === 503
                          ? "RETRY_TRANSACTION"
                          : "DASHBOARD_UNAVAILABLE",
        },
        [400, 401, 403, 404, 409, 429, 503].includes(response.status)
          ? response.status
          : 503,
      );
    if (r.method === "POST")
      return reply(pick(data, ["distributionId", "recordId"]), response.status);
    if (review)
      return reply(
        {
          items: data.items.map((v: any) =>
            pick(v, [
              "id",
              "sessionId",
              "bookingId",
              "servedCoachId",
              "outcome",
              "verifiedAt",
              "servedStartsAt",
              "servedEndsAt",
              "actualStart",
              "actualEnd",
            ]),
          ),
          nextCursor: data.nextCursor,
          unit: data.unit,
          automaticCommission: false,
        },
        response.status,
      );
    if (list)
      return reply(
        {
          items: data.items.map((v: any) => pick(v, summary)),
          nextCursor: data.nextCursor,
        },
        response.status,
      );
    if (events)
      return reply(
        {
          items: data.items.map((v: any) =>
            pick(v, p[3] === "payments" ? payment : revision),
          ),
          nextCursor: data.nextCursor,
        },
        response.status,
      );
    return reply(
      {
        ...pick(data, summary),
        payments: data.payments.map((v: any) => pick(v, payment)),
        history: data.history.map((v: any) => pick(v, revision)),
        paymentsNextCursor: data.paymentsNextCursor,
        historyNextCursor: data.historyNextCursor,
      },
      response.status,
    );
  } catch {
    return reply({ code: "DASHBOARD_UNAVAILABLE" }, 503);
  }
}
