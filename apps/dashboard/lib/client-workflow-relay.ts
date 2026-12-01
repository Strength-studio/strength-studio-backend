import { NextRequest, NextResponse } from 'next/server';
import { catalogBody } from './catalog-relay';
import {
  accessCookie,
  api,
  forwardedClientIp,
  refreshCookie,
  reply,
  resolveIdentity,
  trustedOrigin,
  validCsrf,
} from './session';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function fields(p: string[], method: string): string[] | null {
  if (p[0] !== 'client-workflows') return null;
  if (
    method === 'GET' &&
    p.length === 2 &&
    ['sessions', 'bookings', 'changes', 'pending-changes'].includes(p[1])
  )
    return [];
  if (
    method === 'GET' &&
    p.length === 4 &&
    p[1] === 'sessions' &&
    uuid.test(p[2]) &&
    p[3] === 'memberships'
  )
    return [];
  if (method === 'POST' && p.length === 2 && p[1] === 'bookings')
    return ['scheduledSessionId', 'membershipId'];
  if (method === 'POST' && p.length === 4 && uuid.test(p[2]))
    return p[1] === 'bookings' && p[3] === 'changes'
      ? ['kind', 'targetSessionId', 'reason']
      : p[1] === 'changes' && p[3] === 'decision'
        ? ['decision', 'reason']
        : null;
  return null;
}
const safe = [
  'items',
  'nextCursor',
  'id',
  'bookingId',
  'requestId',
  'clientId',
  'clientDisplayName',
  'kind',
  'targetSessionId',
  'reason',
  'createdAt',
  'status',
  'replacementBookingId',
  'membershipId',
  'sourceSessionId',
  'sourceStartsAt',
  'targetStartsAt',
  'scheduledSessionId',
  'sessionTypeId',
  'startsAt',
  'endsAt',
  'capacity',
  'sessionTypeName',
  'coachName',
  'availableSeats',
  'asOf',
  'packageLabel',
  'packageKind',
  'validFrom',
  'validThrough',
  'eligible',
  'initialSessionAllowance',
  'confirmedCommitments',
  'remainingCommitments',
  'sessionCancelled',
  'attendanceStatus',
  'attendanceOutcome',
];
function project(x: any): any {
  return Array.isArray(x)
    ? x.map(project)
    : x && typeof x === 'object'
      ? Object.fromEntries(
          Object.entries(x)
            .filter(([k]) => safe.includes(k))
            .map(([k, v]) => [k, project(v)]),
        )
      : x;
}
export async function clientWorkflowRelay(r: NextRequest, p: string[]) {
  const allowed = fields(p, r.method);
  if (!allowed) {
    const methods = ['GET', 'POST'].filter((m) => fields(p, m));
    const response = reply(
      { code: methods.length ? 'METHOD_NOT_ALLOWED' : 'NOT_FOUND' },
      methods.length ? 405 : 404,
    );
    if (methods.length) response.headers.set('Allow', methods.join(', '));
    return response;
  }
  const token = r.cookies.get(accessCookie)?.value;
  if (!token) return reply({ code: 'UNAUTHENTICATED' }, 401);
  const query = new URLSearchParams();
  for (const [k, v] of r.nextUrl.searchParams) {
    if (
      r.method !== 'GET' ||
      p.length === 4 ||
      query.has(k) ||
      !(
        (k === 'after' && uuid.test(v)) ||
        (k === 'limit' && /^(?:[1-9][0-9]?|100)$/.test(v)) ||
        (['from', 'until'].includes(k) &&
          p[1] === 'sessions' &&
          p.length === 2 &&
          v.length <= 40 &&
          /^\d{4}-\d{2}-\d{2}T[0-9:.]+(?:Z|[+-][0-9:]+)$/.test(v))
      )
    )
      return reply({ code: 'INVALID_INPUT' }, 400);
    query.set(k, v);
  }
  try {
    const forwardedFor = forwardedClientIp(r);
    let options: Parameters<typeof api>[2] = { token, query, forwardedFor };
    if (r.method === 'POST') {
      const refresh = r.cookies.get(refreshCookie)?.value;
      if (!trustedOrigin(r) || !refresh || !validCsrf(r, refresh))
        return reply({ code: 'CSRF_DENIED' }, 403);
      const identity = await resolveIdentity(token, forwardedFor);
      if (!identity.ok)
        return reply(
          { code: 'UNAUTHENTICATED' },
          identity.status === 401 ? 401 : 503,
        );
      if (r.headers.get('x-studio-actor') !== identity.actor.id)
        return reply({ code: 'ACTOR_CHANGED' }, 403);
      const key = r.headers.get('idempotency-key') ?? '';
      if (!/^[a-zA-Z0-9._-]{1,128}$/.test(key))
        return reply({ code: 'INVALID_IDEMPOTENCY_KEY' }, 400);
      const data = await catalogBody(r);
      if ('status' in data)
        return reply({ code: 'INVALID_INPUT' }, data.status);
      if (Object.keys(data.body).some((k) => !allowed.includes(k)))
        return reply({ code: 'INVALID_INPUT' }, 400);
      options = { token, body: data.body, idempotencyKey: key, forwardedFor };
    }
    const response = await api(
      p.join('/'),
      r.method as 'GET' | 'POST',
      options,
    );
    if (response.status === 204)
      return new NextResponse(null, {
        status: 204,
        headers: { 'Cache-Control': 'no-store' },
      });
    const body = await response.json();
    return response.ok
      ? reply(project(body), response.status)
      : reply({ code: body.code, requestId: body.requestId }, response.status);
  } catch {
    return reply({ code: 'DASHBOARD_UNAVAILABLE' }, 503);
  }
}
