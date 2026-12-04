const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createServer } = require('node:http');
const { resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { PrismaClient } = require('../../backend/node_modules/@prisma/client');
const { startApp } = require('../../backend/dist/app.js');
const { loadConfig } = require('../../backend/dist/platform/config.js');
const { hashPassword } = require('../../backend/dist/identity/password.js');

const dbName = 'studio_s17_c3_bff_test_' + randomBytes(6).toString('hex');
const password = 'dashboard c3 fixture passphrase';
const deliveryKeyHex = randomBytes(32).toString('hex');

let owner, db, app, proxyServer, nextProc, dashboardOrigin, users;
let backendMeHits = 0;

async function freePort() {
  const srv = createServer();
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  await new Promise((r, rej) => srv.close((e) => (e ? rej(e) : r())));
  return port;
}

class CookieJar {
  constructor() {
    this.map = new Map();
    this.lastSetCookies = [];
  }
  async req(path, { method = 'GET', origin, csrf, body, headers = {} } = {}) {
    const res = await fetch(dashboardOrigin + path, {
      method,
      headers: {
        ...(origin ? { origin } : {}),
        ...(csrf ? { 'x-csrf-token': csrf } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(method !== 'GET' && path.startsWith('/api/studio/v1/') && this.actorId ? {'x-studio-actor': this.actorId} : {}),
        ...headers,
        ...(this.map.size
          ? {
              cookie: [...this.map.entries()]
                .map(([k, v]) => `${k}=${v}`)
                .join('; '),
            }
          : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const setCookies = res.headers.getSetCookie();
    if (setCookies.length) this.lastSetCookies = setCookies;
    for (const raw of setCookies) {
      const pair = raw.split(';', 1)[0];
      const idx = pair.indexOf('=');
      const name = pair.slice(0, idx);
      const val = pair.slice(idx + 1);
      if (val === '' || /Max-Age=0/i.test(raw)) this.map.delete(name);
      else this.map.set(name, val);
    }
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON HTML response */
    }
    return { status: res.status, headers: res.headers, body: json, text };
  }
  async login(email, xff) {
    const res = await this.req('/api/session/login', {
      method: 'POST',
      origin: dashboardOrigin,
      body: { email, password },
      headers: xff ? { 'x-forwarded-for': xff } : {},
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    this.actorId = Object.values(users).find(user => user.normalizedEmail === email)?.id;
    const csrfRes = await this.req('/api/session/csrf');
    assert.equal(csrfRes.status, 200);
    return csrfRes.body.csrfToken;
  }
}

before(async () => {
  const api = new URL(process.env.DATABASE_URL);
  const migration = new URL(process.env.MIGRATION_DATABASE_URL);
  assert(['127.0.0.1', 'localhost'].includes(api.hostname));
  assert.equal(api.pathname, '/strength_studio');

  const control = new URL(migration);
  control.pathname = '/postgres';
  owner = new PrismaClient({ datasourceUrl: control.href });
  await owner.$executeRawUnsafe(
    `CREATE DATABASE "${dbName}" TEMPLATE "strength_studio"`,
  );
  api.pathname = migration.pathname = '/' + dbName;
  require('../../backend/test/migrate-clone.cjs')(api, migration);

  db = new PrismaClient({ datasourceUrl: migration.href });
  const passwordHash = await hashPassword(password);
  users = [];
  for (let i = 1; i <= 5; i++) {
    users.push(
      await db.user.create({
        data: {
          role: 'ADMIN',
          accountState: 'ACTIVE',
          emailVerifiedAt: new Date(),
          passwordHash,
          normalizedEmail: `bff-admin-${i}-${randomUUID()}@staging.example`,
        },
      }),
    );
  }

  const nextPort = await freePort();
  dashboardOrigin = `http://127.0.0.1:${nextPort}`;

  const cfg = {
    ...loadConfig({
      ...process.env,
      NODE_ENV: 'staging',
      APP_ENV: 'staging',
      DATABASE_URL: api.href,
      DASHBOARD_ORIGIN: dashboardOrigin,
      ONBOARDING_DELIVERY_KEY: deliveryKeyHex,
      TRUSTED_PROXIES: '127.0.0.1/32,::1/128',
    }),
    host: '127.0.0.1',
    port: 0,
  };
  app = await startApp(cfg);
  const realApiUrl = await app.getUrl();

  // Counting reverse proxy between Next.js BFF and Backend to measure exact GET /api/v1/me calls
  proxyServer = createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/api/v1/me') {
      backendMeHits++;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const headers = { ...req.headers };
    delete headers.host;
    delete headers['content-length'];
    const upstream = await fetch(realApiUrl + req.url, {
      method: req.method,
      headers,
      body,
      redirect: 'manual',
    });
    res.statusCode = upstream.status;
    upstream.headers.forEach((value, key) => {
      if (key.toLowerCase() !== 'transfer-encoding') {
        res.setHeader(key, value);
      }
    });
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.end(buf);
  });
  await new Promise((r) => proxyServer.listen(0, '127.0.0.1', r));
  const proxyOrigin = `http://127.0.0.1:${proxyServer.address().port}`;

  const project = resolve(__dirname, '..');
  nextProc = spawn(
    process.execPath,
    [
      resolve(project, 'node_modules/next/dist/bin/next'),
      'start',
      '--hostname',
      '127.0.0.1',
      '--port',
      String(nextPort),
    ],
    {
      cwd: project,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        APP_ENV: 'staging',
        NEXT_TELEMETRY_DISABLED: '1',
        DASHBOARD_ORIGIN: dashboardOrigin,
        API_BASE_URL: proxyOrigin,
        DASHBOARD_CSRF_KEY: randomBytes(32).toString('hex'),
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  );
  let stderr = '';
  nextProc.stderr.setEncoding('utf8').on('data', (d) => {
    stderr += d;
  });

  const deadline = Date.now() + 12_000;
  let ready = false;
  while (Date.now() < deadline && nextProc.exitCode === null && !ready) {
    ready =
      (
        await fetch(dashboardOrigin, {
          signal: AbortSignal.timeout(1000),
        }).catch(() => null)
      )?.ok === true;
    if (!ready) await delay(100);
  }
  assert(ready, 'Dashboard Next.js server did not start: ' + stderr);
});

after(async () => {
  if (nextProc && nextProc.exitCode === null) {
    nextProc.kill('SIGTERM');
    await Promise.race([once(nextProc, 'exit'), delay(3000)]);
  }
  await new Promise((r) => (proxyServer ? proxyServer.close(r) : r()));
  await app?.close();
  await db?.$disconnect();
  if (owner) {
    await owner.$executeRawUnsafe(`DROP DATABASE "${dbName}" WITH (FORCE)`);
  }
  await owner?.$disconnect();
});

test('Slice H & F-20.5/F-20.9: Dashboard enforces security headers, secure cookies, and consistent OPTIONS/PUT/DELETE routing', async () => {
  const page = await fetch(dashboardOrigin + '/');
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal(
    page.headers.get('referrer-policy'),
    'strict-origin-when-cross-origin',
  );
  assert.match(page.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  assert.match(page.headers.get('permissions-policy') ?? '', /camera=\(\)/);
  assert.equal(page.headers.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(page.headers.get('x-powered-by'), null);

  // Secure cookie attributes on login
  const jar = new CookieJar();
  await jar.login(users[0].normalizedEmail, '203.0.113.10');
  assert(jar.lastSetCookies.length >= 2);
  for (const cookie of jar.lastSetCookies) {
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Secure/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Path=\//i);
  }

  // F-20.5: OPTIONS / PUT / DELETE properly delegated on operations, notifications, client-workflows, and purchases/complimentary
  for (const [path, method, expectedAllow] of [
    ['/api/studio/v1/operations/report', 'PUT', 'GET'],
    ['/api/studio/v1/operations/report', 'DELETE', 'GET'],
    ['/api/studio/v1/operations/report', 'OPTIONS', 'GET'],
    ['/api/studio/v1/notifications', 'DELETE', 'GET'],
    ['/api/studio/v1/client-workflows/sessions', 'PUT', 'GET'],
    ['/api/studio/v1/purchases/complimentary', 'DELETE', 'POST'],
  ]) {
    const res = await jar.req(path, { method });
    assert.equal(
      res.status,
      405,
      `Expected 405 on ${method} ${path}, got ${res.status}`,
    );
    assert.equal(res.headers.get('allow'), expectedAllow);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  }
});

test('Slice D: Dashboard BFF eliminates redundant GET /me calls on GET relays, coalesces concurrent /me calls, and preserves strict account-switching safety', async () => {
  const jar = new CookieJar();
  const csrfA = await jar.login(users[0].normalizedEmail, '203.0.113.11');

  // 1) GET relays (operations/readiness, team) MUST make 0 backend GET /me calls
  backendMeHits = 0;
  const readiness = await jar.req('/api/studio/v1/operations/readiness');
  assert.equal(readiness.status, 200);
  const team = await jar.req('/api/studio/v1/team');
  assert.equal(team.status, 200);
  assert.equal(
    backendMeHits,
    0,
    `Expected 0 GET /me calls for GET operations/readiness & GET team, got ${backendMeHits}`,
  );

  // 2) Concurrent GET /api/studio/v1/me calls for the same session coalesce in-flight
  backendMeHits = 0;
  const burst = await Promise.all(
    Array.from({ length: 5 }, () => jar.req('/api/studio/v1/me')),
  );
  for (const res of burst) {
    assert.equal(res.status, 200);
    assert.equal(res.body.id, users[0].id);
  }
  assert(
    backendMeHits <= 2,
    `Expected in-flight coalescing to sharply reduce concurrent /me hits, got ${backendMeHits}`,
  );

  // 3) Logout + account switch returns fresh account with ZERO stale data
  const logout = await jar.req('/api/session/logout', {
    method: 'POST',
    origin: dashboardOrigin,
    csrf: csrfA,
  });
  assert.equal(logout.status, 200);
  const afterLogout = await jar.req('/api/studio/v1/me');
  assert.equal(afterLogout.status, 401);

  const csrfB = await jar.login(users[1].normalizedEmail, '203.0.113.12');
  const meB = await jar.req('/api/studio/v1/me');
  assert.equal(meB.status, 200);
  assert.equal(meB.body.id, users[1].id);

  // Stale tab attempting a POST with User A's actor ID while logged in as User B is rejected 403 ACTOR_CHANGED
  const staleWrite = await jar.req('/api/studio/v1/operations/exports', {
    method: 'POST',
    origin: dashboardOrigin,
    csrf: csrfB,
    headers: {
      'x-studio-actor': users[0].id,
      'idempotency-key': randomUUID(),
    },
    body: { type: 'REPORT', reason: 'Stale tab account switch check' },
  });
  assert.equal(staleWrite.status, 403);
  assert.equal(staleWrite.body.code, 'ACTOR_CHANGED');
});

test('Slice C: five concurrent synthetic Dashboard users behind the same BFF have isolated rate-limit buckets', async () => {
  const jars = [];
  for (let idx = 0; idx < users.length; idx++) {
    const jar = new CookieJar();
    await jar.login(users[idx].normalizedEmail, `203.0.113.${20 + idx}`);
    jars.push(jar);
  }

  // User 1 exhausts their 120 req/60s bucket through the Dashboard BFF
  let user1Limited = 0;
  for (let i = 0; i < 125; i++) {
    const res = await jars[0].req('/api/studio/v1/operations/readiness');
    if (res.status === 429) user1Limited++;
  }
  assert(
    user1Limited >= 1,
    `Expected Dashboard User 1 to hit 429 after exhausting 120 req/60s, got ${user1Limited}`,
  );

  // Users 2..5 continue succeeding concurrently through the EXACT SAME Dashboard BFF
  const others = await Promise.all(
    jars.slice(1).map((jar) => jar.req('/api/studio/v1/operations/readiness')),
  );
  for (let i = 0; i < others.length; i++) {
    assert.equal(
      others[i].status,
      200,
      `Dashboard User ${i + 2} must not be throttled by User 1`,
    );
  }
});
