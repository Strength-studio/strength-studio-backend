import { canOperate } from './staff-access';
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
const effective = [
  'client.manage',
  'catalog.read',
  'catalog.manage',
  'audit.read',
  'payment.record',
  'payment.correction.request', 'attendance.verify',
  'finance.read','installment.manage','payment.verify','payment.allocate','payment.authorize',
  'membership.activate','membership.manage','schedule.read','schedule.manage','booking.read','booking.assist',
  'booking.approve','booking.cancel.decide','attendance.read','refund.request','refund.decide','refund.execute','refund.reconcile',
];
export function operationsPath(p: string[]) {
  return (
    ['team', 'coach-assignments', 'staff-grants', 'memberships'].includes(
      p[0],
    ) || p.join('/') === 'studio-settings/onboarding'
  );
}
function allowed(method: string, p: string[]) {
  const path = p.join('/');
  if (path === 'studio-settings/onboarding')
    return ['GET', 'PUT'].includes(method);
  if (path === 'team') return method === 'GET';
  if (p[0] === 'team') {
    if (p.length === 2 && ['staff', 'coaches'].includes(p[1]))
      return method === 'POST';
    if (!uuid.test(p[1] ?? '')) return false;
    if (p.length === 2) return ['GET', 'PATCH'].includes(method);
    if (p.length === 3 && ['onboarding', 'history'].includes(p[2]))
      return method === 'GET';
    if (p.length === 3 && p[2] === 'disable') return method === 'POST';
    if (
      p.length === 4 &&
      p[2] === 'onboarding' &&
      ['reissue', 'revoke'].includes(p[3])
    )
      return method === 'POST';
  }
  if (p[0] === 'memberships') {
    if (p.length === 1) return method === 'GET';
    if (!uuid.test(p[1] ?? '')) return false;
    if (p.length === 2) return method === 'GET';
    if (p.length === 3 && p[2] === 'confirmed-bookings')
      return method === 'GET';
    return (
      p.length === 4 &&
      p[2] === 'lifecycle' &&
      ['extend', 'suspend', 'resume', 'terminate'].includes(p[3]) &&
      method === 'POST'
    );
  }
  if (
    p[0] === 'staff-grants' &&
    p.length === 3 &&
    uuid.test(p[1]) &&
    effective.includes(p[2])
  )
    return method === 'PUT';
  if (p[0] === 'coach-assignments')
    return p.length === 1
      ? ['GET', 'POST'].includes(method)
      : p.length === 3 &&
          uuid.test(p[1]) &&
          p[2] === 'end' &&
          method === 'POST';
  return false;
}
export async function operationsRelay(request: NextRequest, p: string[]) {
  if (!allowed(request.method, p)) return reply({ code: 'NOT_FOUND' }, 404);
  const token = request.cookies.get(accessCookie)?.value;
  if (!token) return reply({ code: 'UNAUTHENTICATED' }, 401);
  try {
    const forwardedFor = forwardedClientIp(request);
    const write = request.method !== 'GET';
    const query = new URLSearchParams(request.nextUrl.searchParams);
    if (
      [...query.keys()].some(
        (k, i, all) =>
          all.indexOf(k) !== i ||
          !(
            !write &&
            ((p.join('/') === 'coach-assignments' &&
              ['clientId', 'coachId', 'limit', 'after'].includes(k)) ||
              (p[0] === 'memberships' &&
                p[2] === 'confirmed-bookings' &&
                ['after', 'limit'].includes(k)) ||
              (p.join('/') === 'memberships' &&
                ['clientId', 'limit', 'after'].includes(k)) ||
              (p.join('/') === 'team' && ['q', 'limit', 'after'].includes(k)) ||
              (p[0] === 'team' && p[2] === 'history' && k === 'after'))
          ),
      )
    )
      return reply({ code: 'INVALID_INPUT' }, 400);
    let body: object | undefined, key: string | undefined;
    if (write) {
      const refresh = request.cookies.get(refreshCookie)?.value;
      if (!trustedOrigin(request) || !refresh || !validCsrf(request, refresh))
        return reply({ code: 'CSRF_DENIED' }, 403);
      const identity = await resolveIdentity(token, forwardedFor);
      if (!identity.ok)
        return reply(
          {
            code:
              identity.status === 401
                ? 'UNAUTHENTICATED'
                : identity.status === 429
                  ? 'RATE_LIMITED'
                  : 'DASHBOARD_UNAVAILABLE',
          },
          identity.status === 401 ? 401 : identity.status === 429 ? 429 : 503,
        );
      if (identity.actor.role !== 'ADMIN' && !(p[0] === 'memberships' && canOperate(identity.actor,'membership.manage')))
        return reply({ code: 'FORBIDDEN' }, 403);
      if (request.headers.get('x-studio-actor') !== identity.actor.id)
        return reply({ code: 'FORBIDDEN' }, 403);
      key = request.headers.get('idempotency-key') ?? '';
      if (!/^[A-Za-z0-9._-]{1,128}$/.test(key))
        return reply({ code: 'INVALID_IDEMPOTENCY_KEY' }, 400);
      const payload = await catalogBody(request);
      if ('status' in payload)
        return reply({ code: 'INVALID_INPUT' }, payload.status);
      body = payload.body;
    }
    let path = p.join('/');
    if (p[0] === 'team' && p[2] === 'disable') {
      const target = await api('team/' + p[1], 'GET', { token, forwardedFor });
      if (!target.ok)
        return reply(
          { code: 'TEAM_MEMBER_NOT_FOUND' },
          target.status === 404 ? 404 : 503,
        );
      if (Object.keys(body ?? {}).length)
        return reply({ code: 'INVALID_INPUT' }, 400);
      path = 'users/' + p[1] + '/disable';
    }
    const response = await api(
      path,
      request.method as 'GET' | 'POST' | 'PATCH' | 'PUT',
      { token, body, idempotencyKey: key, query, forwardedFor },
    );
    if (response.status === 204)
      return new NextResponse(null, {
        status: 204,
        headers: { 'Cache-Control': 'no-store' },
      });
    const result = await response.json();
    if (!response.ok)
      return reply(
        {
          code:
            typeof result.code === 'string' && /^[A-Z_]+$/.test(result.code)
              ? result.code
              : 'DASHBOARD_UNAVAILABLE',
        },
        response.status,
      );
    // A one-time invitation is disclosed only after verifying the configured destination.
    if (result.setupLink) {
      const link = new URL(result.setupLink);
      if (
        link.origin !== process.env.DASHBOARD_ORIGIN ||
        link.pathname !== '/setup' ||
        link.search ||
        !/^#token=[A-Za-z0-9_-]{43}$/.test(link.hash)
      )
        throw new Error('Invalid disclosure');
    }
    return reply(result, response.status);
  } catch {
    return reply({ code: 'DASHBOARD_UNAVAILABLE' }, 503);
  }
}
