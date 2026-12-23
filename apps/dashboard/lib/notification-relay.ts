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
  if (p[0] !== 'notifications') return null;
  if (
    method === 'GET' &&
    (p.length === 1 ||
      (p.length === 2 && ['preferences', 'failures', 'push'].includes(p[1])))
  )
    return [];
  if (method === 'POST' && p.length === 2 && p[1] === 'preferences')
    return ['locale', 'emailEnabled','inAppEnabled','pushEnabled','smsEnabled'];
  if (method === 'POST' && p.length === 3 && uuid.test(p[1]))
    return p[2] === 'read'
      ? ['read']
      : p[2] === 'replay' || p[2] === 'dismiss'
        ? ['reason']
        : null;
  return null;
}
const safe = [
  'provider', 'registration', 'delivery', 'nativeSdkConfigured',
  'requiredForPublicRelease', 'smsRequiredForPublicRelease',
  'items',
  'id',
  'category',
  'resourceId',
  'readAt',
  'createdAt',
  'title',
  'text',
  'templateVersion',
  'nextCursor',
  'unreadCount',
  'locale',
  'emailEnabled','inAppEnabled','pushEnabled','smsEnabled','pushDelivery','smsDelivery',
  'emailDelivery',
  'policy',
  'mandatoryCategoriesConfigured',
  'channel',
  'state',
  'attempts',
  'failureCode',
  'dispatchEnabled',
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
export async function notificationRelay(r: NextRequest, p: string[]) {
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
      ['preferences', 'push'].includes(p[1]) ||
      query.has(k) ||
      !(
        (k === 'after' && uuid.test(v)) ||
        (k === 'limit' && /^(?:[1-9][0-9]?|100)$/.test(v)) ||
        (k === 'unread' && p.length === 1 && ['true', 'false'].includes(v))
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
