import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { NextRequest, NextResponse } from 'next/server';

export const accessCookie = '__Host-ss_access';
export const refreshCookie = '__Host-ss_refresh';
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' } as const;
const noStore = { 'Cache-Control': 'no-store' };

type TokenPair = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresAt: string;
};

export type IdentityActor = {
  id: string;
  email: string;
  role: string;
  permissions?: string[];
};

export type IdentityResult =
  | { ok: true; actor: IdentityActor }
  | { ok: false; status: number };

const INTERNAL_HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const inFlightIdentities = new Map<string, Promise<IdentityResult>>();

export function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: noStore });
}

export function trustedOrigin(request: NextRequest) {
  const expected = process.env.DASHBOARD_ORIGIN;
  return !!expected && request.headers.get('origin') === expected
    && request.headers.get('host') === new URL(expected).host;
}

export function csrfToken(refresh: string) {
  const key = process.env.DASHBOARD_CSRF_KEY ?? '';
  if (!/^[\da-f]{64}$/i.test(key)) throw new Error('Missing dashboard CSRF key');
  return createHmac('sha256', Buffer.from(key, 'hex')).update(refresh).digest('hex');
}

export function validCsrf(request: NextRequest, refresh: string) {
  const provided = request.headers.get('x-csrf-token') ?? '';
  return /^[\da-f]{64}$/i.test(provided)
    && timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(csrfToken(refresh), 'hex'));
}

export function keepSession(pair: TokenPair) {
  if (typeof pair.accessToken !== 'string' || typeof pair.refreshToken !== 'string'
    || !Number.isInteger(pair.expiresIn) || !Number.isFinite(Date.parse(pair.refreshExpiresAt))) {
    throw new Error('Invalid API token response');
  }
  const response = reply({ ok: true });
  response.cookies.set(accessCookie, pair.accessToken, { ...cookieOptions, maxAge: pair.expiresIn });
  response.cookies.set(refreshCookie, pair.refreshToken, { ...cookieOptions, expires: new Date(pair.refreshExpiresAt) });
  return response;
}

export function clearSession(status = 200) {
  const response = reply(status === 200 ? { ok: true } : { code: 'UNAUTHENTICATED' }, status);
  response.cookies.set(accessCookie, '', { ...cookieOptions, maxAge: 0 });
  response.cookies.set(refreshCookie, '', { ...cookieOptions, maxAge: 0 });
  return response;
}

export function forwardedClientIp(request: Pick<NextRequest, 'headers'>): string | undefined {
  const xff = request.headers.get('x-forwarded-for');
  if (xff) {
    const parts = xff.split(',').map((entry) => entry.trim()).filter(Boolean);
    const rightmost = parts[parts.length - 1];
    if (rightmost && isIP(rightmost) !== 0) return rightmost;
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp && isIP(realIp) !== 0) return realIp;
  return undefined;
}

function allowedInternalHttpHost(hostname: string): boolean {
  if (process.env.APP_ENV !== 'staging' && process.env.APP_ENV !== 'production') {
    return false;
  }
  const allowlist = (process.env.API_INTERNAL_HTTP_ALLOWLIST ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0 && INTERNAL_HOST_LABEL.test(entry));
  return allowlist.includes(hostname.toLowerCase());
}

export async function api(path: string, method: 'GET' | 'POST' | 'PATCH' | 'PUT', options: {
  token?: string;
  body?: object;
  query?: URLSearchParams;
  idempotencyKey?: string;
  rawBody?: ArrayBuffer;
  contentType?: string;
  forwardedFor?: string;
} = {}) {
  const base = new URL(process.env.API_BASE_URL ?? '');
  const local = ['localhost', '127.0.0.1'].includes(base.hostname) || allowedInternalHttpHost(base.hostname);
  if (base.origin !== base.href.slice(0, -1) || base.username || base.password
    || (base.protocol !== 'https:' && !(base.protocol === 'http:' && local))) {
    throw new Error('API_BASE_URL must be an HTTPS origin or loopback HTTP origin');
  }
  const url = new URL(base.origin + '/api/v1/' + path);
  if (options.query) url.search = options.query.toString();
  return fetch(url, {
    method, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: {
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.rawBody ? {'Content-Type':options.contentType??'application/octet-stream'}:{}),
      ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
      ...(options.forwardedFor ? { 'X-Forwarded-For': options.forwardedFor } : {}),
    },
    ...(options.rawBody ? {body:options.rawBody} : options.body ? { body: JSON.stringify(options.body) } : {}),
  });
}

/**
 * Resolves the authoritative identity for an access token via GET /me using
 * strictly in-flight single-flight coalescing keyed by SHA-256(token).
 * Never caches results after settlement so logout, revocation, and account
 * switching always revalidate against the backend with zero stale-state risk.
 */
export function resolveIdentity(token: string, forwardedFor?: string): Promise<IdentityResult> {
  const digest = createHash('sha256').update(token).digest('hex');
  const existing = inFlightIdentities.get(digest);
  if (existing) return existing;

  const flight: Promise<IdentityResult> = (async (): Promise<IdentityResult> => {
    const response = await api('me', 'GET', { token, forwardedFor });
    if (!response.ok) {
      return { ok: false, status: response.status };
    }
    const body = await response.json();
    return {
      ok: true,
      actor: {
        id: body.id,
        email: body.email,
        role: body.role,
        ...(Array.isArray(body.permissions)
          ? {
              permissions: body.permissions.filter(
                (p: unknown): p is string => typeof p === 'string',
              ),
            }
          : {}),
      },
    };
  })().finally(() => {
    if (inFlightIdentities.get(digest) === flight) {
      inFlightIdentities.delete(digest);
    }
  });

  inFlightIdentities.set(digest, flight);
  return flight;
}
