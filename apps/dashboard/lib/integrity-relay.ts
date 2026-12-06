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
export function integrityPath(p: string[]) {
  return (
    p[0] === 'entitlements' ||
    p[0] === 'finance' ||
    p.join('/') === 'attendance/verification-queue' ||
    (p[0] === 'attendance' && p.length === 6 && p[5] === 'verify')
  );
}
function route(method: string, p: string[]) {
  if (p[0] === 'finance') {
    if (p.length === 2 && p[1] === 'purchases' && method === 'GET')
      return 'finance-purchases';
    if (
      p.length === 4 &&
      p[1] === 'installments' &&
      p[3] === 'history' &&
      uuid.test(p[2]) &&
      method === 'GET'
    )
      return 'finance-history';
    if (
      p.length === 3 &&
      p[1] === 'purchases' &&
      uuid.test(p[2]) &&
      method === 'GET'
    )
      return 'finance-purchase';
    if (
      p.length === 4 &&
      ((p[1] === 'purchases' && p[3] === 'installments') ||
        (p[1] === 'installments' && p[3] === 'due-date')) &&
      uuid.test(p[2]) &&
      method === 'POST'
    )
      return 'finance-reference';
    return null;
  }
  if (
    p.length === 6 &&
    p[0] === 'attendance' &&
    p[1] === 'sessions' &&
    uuid.test(p[2]) &&
    p[3] === 'participants' &&
    uuid.test(p[4]) &&
    p[5] === 'verify'
  )
    return method === 'POST' ? 'verify' : null;
  if (p.join('/') === 'attendance/verification-queue')
    return method === 'GET' ? 'queue' : null;
  if (p[0] !== 'entitlements' || p[1] !== 'memberships') return null;
  if (p.length === 2 && method === 'GET') return 'memberships';
  if (!uuid.test(p[2] ?? '')) return null;
  if (p.length === 3 && method === 'GET') return 'membership';
  if (p.length === 4 && p[3] === 'adjustments' && method === 'POST')
    return 'entry';
  if (
    p.length === 6 &&
    p[3] === 'entries' &&
    uuid.test(p[4]) &&
    p[5] === 'reverse' &&
    method === 'POST'
  )
    return 'entry';
  return null;
}
function fields(v: any, keys: string[]) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error();
  return Object.fromEntries(
    keys
      .filter(
        (k) =>
          ['string', 'number', 'boolean'].includes(typeof v[k]) ||
          v[k] === null,
      )
      .map((k) => [k, v[k]]),
  );
}
const membership = [
  'id',
  'purchaseId',
  'packageName',
  'kind',
  'status',
  'validFrom',
  'validThrough',
  'allowance',
  'balance',
  'usedSessions',
  'usableSessions',
  'requiresGrantReview',
];
const entry = [
  'id',
  'kind',
  'units',
  'createdAt',
  'verificationId',
  'reversesId',
];
export async function integrityRelay(r: NextRequest, p: string[]) {
  const kind = route(r.method, p);
  if (!kind) {
    const methods = ['GET', 'POST'].filter((m) => route(m, p));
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
    if (query.has(k) || r.method !== 'GET')
      return reply({ code: 'INVALID_INPUT' }, 400);
    const valid =
      (kind === 'finance-purchases' &&
        k === 'overdue' &&
        ['true', 'false'].includes(v)) ||
      (k === 'limit' && /^(?:[1-9][0-9]?|100)$/.test(v)) ||
      (k === 'after' && uuid.test(v)) ||
      (k === 'clientId' &&
        ['queue', 'memberships', 'finance-purchases'].includes(kind) &&
        uuid.test(v)) ||
      (kind === 'queue' &&
        ((['coachId', 'membershipId'].includes(k) && uuid.test(v)) ||
          (k === 'status' &&
            ['PENDING_REVIEW', 'RETURNED', 'VERIFIED'].includes(v)) ||
          (['from', 'until'].includes(k) && Number.isFinite(Date.parse(v)))));
    if (!valid) return reply({ code: 'INVALID_INPUT' }, 400);
    query.set(k, v);
  }
  try {
    const forwardedFor = forwardedClientIp(r);
    let options: Parameters<typeof api>[2] = { token, query, forwardedFor };
    if (r.method === 'POST') {
      const refresh = r.cookies.get(refreshCookie)?.value;
      if (!trustedOrigin(r) || !refresh || !validCsrf(r, refresh))
        return reply({ code: 'CSRF_DENIED' }, 403);
      const key = r.headers.get('idempotency-key') ?? '';
      if (!/^[a-zA-Z0-9._-]{1,128}$/.test(key))
        return reply({ code: 'INVALID_IDEMPOTENCY_KEY' }, 400);
      const body = await catalogBody(r);
      if ('status' in body)
        return reply({ code: 'INVALID_INPUT' }, body.status);
      if (!uuid.test(r.headers.get('x-studio-actor') ?? ''))
        return reply({ code: 'ACTOR_CHANGED' }, 403);
      const identity = await resolveIdentity(token, forwardedFor);
      if (!identity.ok)
        return reply(
          { code: 'UNAUTHENTICATED' },
          identity.status === 401 ? 401 : 503,
        );
      if (identity.actor.id !== r.headers.get('x-studio-actor'))
        return reply({ code: 'ACTOR_CHANGED' }, 403);
      options = { token, body: body.body, idempotencyKey: key, forwardedFor };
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
    const body = await response.json().catch(() => null);
    if (!response.ok)
      return reply(
        fields(body ?? { code: 'API_REQUEST_FAILED' }, ['code', 'requestId']),
        response.status,
      );
    if (kind === 'finance-history')
      return reply({
        items: body.items.map((r: any) =>
          fields(r, [
            'id',
            'revision',
            'dueOn',
            'createdAt',
            'reason',
            'actorId',
          ]),
        ),
        nextCursor: body.nextCursor,
      });
    if (kind === 'finance-reference')
      return reply(fields(body, ['id']), response.status);
    const purchaseFields = [
      'id',
      'clientId',
      'packageName',
      'currency',
      'clientDisplayName',
      'originalAmount',
      'obligationAmount',
      'settledAmount',
      'outstandingAmount',
      'overdueAmount',
      'planId',
      'requiresReview',
    ];
    const purchase = (p: any) => ({
      ...fields(p, purchaseFields),
      installments: p.installments.map((i: any) => ({
        ...fields(i, [
          'id',
          'sequence',
          'originalDueOn',
          'effectiveDueOn',
          'dueRevision',
          'scheduledAmount',
          'obligationAmount',
          'paidAmount',
          'outstandingAmount',
          'status',
        ]),
        dueHistory: i.dueHistory.map((r: any) =>
          fields(r, [
            'id',
            'revision',
            'dueOn',
            'createdAt',
            'reason',
            'actorId',
          ]),
        ),
      })),
    });
    if (kind === 'finance-purchases')
      return reply({
        items: body.items.map(purchase),
        nextCursor: body.nextCursor,
        businessDate: body.businessDate,
      });
    if (kind === 'finance-purchase')
      return reply({
        ...purchase(body),
        allocations: body.allocations.map((a: any) =>
          fields(a, ['id', 'amount', 'installmentId', 'createdAt']),
        ),
        ...(Array.isArray(body.settlementAdjustments)
          ? {
              settlementAdjustmentsHasMore: body.settlementAdjustmentsHasMore === true,
              settlementAdjustments: body.settlementAdjustments.map((e: any) =>
                fields(e, ['id', 'kind', 'amount', 'installmentId', 'createdAt']),
              ),
            }
          : {}),
        nextCursor: body.nextCursor,
      });
    if (kind === 'entry')
      return reply(fields(body, ['entryId']), response.status);
    if (kind === 'memberships')
      return reply({
        items: body.items.map((x: any) => fields(x, membership)),
        nextCursor: body.nextCursor,
      });
    if (kind === 'membership')
      return reply({
        ...fields(body, membership),
        entries: body.entries.map((x: any) => fields(x, entry)),
        nextCursor: body.nextCursor,
      });
    return reply({
      items: body.items.map((x: any) => ({
        ...fields(x, [
          'bookingId',
          'clientId',
          'clientDisplayName',
          'membershipId',
          'sessionId',
          'sessionTypeName',
          'coachId',
          'coachDisplayName',
          'startsAt',
          'scheduleRevision',
          'revision',
          'outcome',
          'submittedAt',
          'reviewStatus',
          'balance',
          'ineligibleReason',
        ]),
        reviewDecision: x.reviewDecision
          ? fields(x.reviewDecision, ['id', 'adminId', 'reason', 'decidedAt'])
          : null,
        verification: x.verification
          ? fields(x.verification, [
              'id',
              'adminId',
              'verifiedAt',
              'membershipId',
              'policyRef',
            ])
          : null,
      })),
      nextCursor: body.nextCursor,
      verificationEnabled: body.verificationEnabled,
      serverTime: body.serverTime,
    });
  } catch {
    return reply({ code: 'DASHBOARD_UNAVAILABLE' }, 503);
  }
}
