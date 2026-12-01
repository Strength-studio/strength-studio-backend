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
const collections = [
  "payments",
  "credit-lots",
  "history",
  "corrections",
  "refunds",
  "receipt-namespaces",
];
export function financialPath(p: string[]) {
  return p[0] === "finance" && p[1] !== "purchases" && p[1] !== "installments";
}
function route(p: string[], method: string): string[] | null {
  if (p[0] !== "finance") return null;
  if (method === "GET")
    return (p.length === 2 &&
      (collections.includes(p[1]) || p[1] === "reconciliation")) ||
      (p.length === 3 && collections.includes(p[1]) && uuid.test(p[2]))
      ? []
      : null;
  if (method !== "POST") return null;
  if (p.length === 2) {
    if (p[1] === "receipt-namespaces")
      return ["code", "label", "method", "identityVerified"];
    if (["corrections", "correction-requests"].includes(p[1]))
      return [
        "kind",
        "paymentId",
        "allocationId",
        "entryId",
        "purchaseId",
        "installmentId",
        "amount",
        "reason",
        "direction",
        "evidenceRef",
        "evidenceExceptionReason",
      ];
    if (p[1] === "refunds")
      return ["paymentId", "creditLotId", "bucket", "amount", "reason"];
  }
  if (p.length !== 4 || !uuid.test(p[2])) return null;
  const key = p[1] + "/" + p[3];
  if (
    [
      "clients/credit",
      "payments/convert-credit",
      "credit-lots/decrease",
    ].includes(key)
  )
    return ["amount", "reason"];
  if (["credit-lots/apply", "allocations/reallocate"].includes(key))
    return ["purchaseId", "installmentId", "amount", "reason"];
  if (["receipt-namespaces/disable", "corrections/initiate"].includes(key))
    return ["reason"];
  if (key === "corrections/decision") return ["decision", "reason"];
  if (key === "refunds/decision") return ["decision", "amount", "reason"];
  if (key === "refunds/execution") return ["method", "reason"];
  if (["refunds/resolution", "refunds/returned"].includes(key))
    return [
      "state",
      "actualAmount",
      "payoutAt",
      "amount",
      "returnedAt",
      "evidenceRef",
      "payoutNamespace",
      "evidenceExceptionReason",
      "reason",
    ];
  return null;
}
const safe = [
  "id",
  "clientId",
  "paymentId",
  "creditLotId",
  "purchaseId",
  "installmentId",
  "correctionId",
  "refundId",
  "entryId",
  "allocationId",
  "kind",
  "status",
  "state",
  "amount",
  "effectivePrincipal",
  "currency",
  "createdAt",
  "authorized",
  "availableAmount",
  "heldAmount",
  "creditAmount",
  "settledAmount",
  "balanceAmount",
  "requestedAmount",
  "approvedAmount",
  "actualAmount",
  "bucket",
  "sequence",
  "nextCursor",
  "recordedAmount",
  "verifiedAmount",
  "authorizedOriginalAmount",
  "authorizedCorrectedPrincipal",
  "approvedRefundHoldAmount",
  "actualPayoutAmount",
  "returnedPayoutAmount",
  "manualCreditGranted",
  "outstandingReceivable",
  "issueCount",
  "asOf",
  "code",
  "label",
  "method",
  "disabledAt",
];
const internal = [
  "reference",
  "requiresReview",
  "netCashAmount",
  "restrictedAmount",
  "reason",
  "actorId",
  "auditId",
  "evidenceRef",
  "evidenceExceptionReason",
  "payoutAt",
  "payoutNamespace",
  "claimToken",
  "decision",
  "correctionId",
  "originalEntryId",
  "allocationId",
  "namespaceId",
  "identifier",
];
function project(v: any, admin: boolean): any {
  if (Array.isArray(v)) return v.map((x) => project(x, admin));
  if (!v || typeof v !== "object") return v;
  const keys = [...safe, ...(admin ? internal : [])],
    nested = [
      "items",
      "entries",
      "issues",
      ...(admin
        ? [
            "authorization",
            "identityClaims",
            "namespace",
            "decision",
            "execution",
            "resolutions",
            "initiation",
            "posting",
          ]
        : []),
    ];
  return Object.fromEntries(
    Object.entries(v)
      .filter(
        ([k, x]) =>
          (keys.includes(k) &&
            (["string", "number", "boolean"].includes(typeof x) ||
              x === null)) ||
          (nested.includes(k) && typeof x === "object"),
      )
      .map(([k, x]) => [k, project(x, admin)]),
  );
}
export async function financialRelay(r: NextRequest, p: string[]) {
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
      query.has(k) ||
      !(
        ((k === "clientId" || k === "after") && uuid.test(v)) ||
        (k === "limit" && /^(?:[1-9][0-9]?|100)$/.test(v))
      ) ||
      p[1] === "reconciliation" ||
      p.length === 3
    )
      return reply({ code: "INVALID_INPUT" }, 400);
    query.set(k, v);
  }
  try {
    const forwardedFor = forwardedClientIp(r);
    const identity = await resolveIdentity(token, forwardedFor);
    if (!identity.ok)
      return reply(
        { code: "UNAUTHENTICATED" },
        identity.status === 401 ? 401 : 503,
      );
    const actor = identity.actor;
    let options: Parameters<typeof api>[2] = { token, query, forwardedFor };
    if (r.method === "POST") {
      const refresh = r.cookies.get(refreshCookie)?.value;
      if (!trustedOrigin(r) || !refresh || !validCsrf(r, refresh))
        return reply({ code: "CSRF_DENIED" }, 403);
      if (r.headers.get("x-studio-actor") !== actor.id)
        return reply({ code: "ACTOR_CHANGED" }, 403);
      const key = r.headers.get("idempotency-key") ?? "";
      if (!/^[a-zA-Z0-9._-]{1,128}$/.test(key))
        return reply({ code: "INVALID_IDEMPOTENCY_KEY" }, 400);
      const data = await catalogBody(r);
      if ("status" in data)
        return reply({ code: "INVALID_INPUT" }, data.status);
      if (Object.keys(data.body).some((k) => !allowed.includes(k)))
        return reply({ code: "INVALID_INPUT" }, 400);
      options = { token, body: data.body, idempotencyKey: key, forwardedFor };
    }
    const response = await api(
      p.join("/"),
      r.method as "GET" | "POST",
      options,
    );
    if (response.status === 204)
      return new NextResponse(null, {
        status: 204,
        headers: { "Cache-Control": "no-store" },
      });
    const body = await response.json();
    if (!response.ok)
      return reply(
        {
          code:
            typeof body.code === "string" ? body.code : "API_REQUEST_FAILED",
          requestId: body.requestId,
        },
        response.status,
      );
    return reply(project(body, actor.role === "ADMIN"), response.status);
  } catch {
    return reply({ code: "DASHBOARD_UNAVAILABLE" }, 503);
  }
}
