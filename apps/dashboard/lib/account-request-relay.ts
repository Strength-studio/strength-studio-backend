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
export function accountRequestPath(p: string[]) {
  return (
    p.join("/") === "me/account-deletion-request" ||
    (p[0] === "admin" && p[1] === "account-deletion-requests")
  );
}
const pick = (o: any, keys: string[]) =>
  Object.fromEntries(
    keys.filter((k) => Object.hasOwn(o ?? {}, k)).map((k) => [k, o[k]]),
  );
const ownFields = ["id", "createdAt", "status", "acknowledgedAt"];
export async function accountRequestRelay(r: NextRequest, p: string[]) {
  const own = p[0] === "me",
    ack = !own && p.length === 4 && uuid.test(p[2]) && p[3] === "acknowledge",
    list = !own && p.length === 2;
  if (
    !(
      ["GET", "POST"].includes(r.method) &&
      (own || (r.method === "GET" && list) || (r.method === "POST" && ack))
    )
  )
    return reply({ code: "NOT_FOUND" }, 404);
  const token = r.cookies.get(accessCookie)?.value;
  if (!token) return reply({ code: "UNAUTHENTICATED" }, 401);
  const query = new URLSearchParams(r.nextUrl.searchParams);
  if (
    [...query.keys()].some(
      (k, i, all) =>
        all.indexOf(k) !== i ||
        !(list && r.method === "GET" && ["limit", "after"].includes(k)),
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
    if (
      own
        ? !["CLIENT", "COACH"].includes(identity.actor.role)
        : identity.actor.role !== "ADMIN"
    )
      return reply({ code: "FORBIDDEN" }, 403);
    let body: object | undefined, key: string | undefined;
    if (r.method === "POST") {
      const refresh = r.cookies.get(refreshCookie)?.value;
      if (!trustedOrigin(r) || !refresh || !validCsrf(r, refresh))
        return reply({ code: "CSRF_DENIED" }, 403);
      if (r.headers.get("x-studio-actor") !== identity.actor.id)
        return reply({ code: "ACTOR_CHANGED" }, 403);
      key = r.headers.get("idempotency-key") ?? "";
      if (!/^[a-zA-Z0-9._-]{1,128}$/.test(key))
        return reply({ code: "INVALID_IDEMPOTENCY_KEY" }, 400);
      const data = await catalogBody(r);
      if ("status" in data)
        return reply({ code: "INVALID_INPUT" }, data.status);
      if (
        Object.keys(data.body).some((k) => k !== (own ? "confirm" : "reason"))
      )
        return reply({ code: "INVALID_INPUT" }, 400);
      body = data.body;
    }
    const response = await api(p.join("/"), r.method as "GET" | "POST", {
      token,
      body,
      query,
      idempotencyKey: key,
      forwardedFor,
    });
    const data = await response.json();
    if (!response.ok)
      return reply(
        {
          code:
            response.status === 409
              ? "ACCOUNT_REQUEST_ALREADY_ACKNOWLEDGED"
              : response.status === 403
                ? "FORBIDDEN"
                : response.status === 401
                  ? "UNAUTHENTICATED"
                  : response.status === 400
                    ? "INVALID_INPUT"
                    : response.status === 404
                      ? "ACCOUNT_REQUEST_NOT_FOUND"
                      : response.status === 429
                        ? "RATE_LIMITED"
                        : "DASHBOARD_UNAVAILABLE",
        },
        [400, 401, 403, 404, 409, 429, 503].includes(response.status)
          ? response.status
          : 503,
      );
    if (r.method === "POST")
      return reply(pick(data, ["requestId"]), response.status);
    if (own)
      return reply(
        {
          request: data.request ? pick(data.request, ownFields) : null,
          processingEnabled: false,
          retentionPolicyConfigured: false,
        },
        response.status,
      );
    return reply(
      {
        items: data.items.map((i: any) =>
          pick(i, [...ownFields, "userId", "email", "role", "displayName"]),
        ),
        nextCursor: data.nextCursor,
        processingEnabled: false,
      },
      response.status,
    );
  } catch {
    return reply({ code: "DASHBOARD_UNAVAILABLE" }, 503);
  }
}
