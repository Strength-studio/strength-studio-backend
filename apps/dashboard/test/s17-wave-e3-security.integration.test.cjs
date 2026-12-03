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
const { withChrome } = require('./chrome.cjs');

const dbName = 'studio_s17_wave_e3_security_test_' + randomBytes(6).toString('hex');
const password = 'dashboard wave e passphrase';
const deliveryKeyHex = randomBytes(32).toString('hex');

let owner, db, app, nextProc, dashboardOrigin, users;
const upstream = [];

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
  }
  async req(path, { method = 'GET', origin, csrf, body, headers = {} } = {}) {
    const res = await fetch(dashboardOrigin + path, {
      method,
      headers: {
        ...(origin ? { origin } : {}),
        ...(csrf ? { 'x-csrf-token': csrf } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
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
    for (const raw of res.headers.getSetCookie()) {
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
      /* HTML response */
    }
    return { status: res.status, headers: res.headers, body: json, text };
  }
  async login(email, xff = '198.51.100.30') {
    const res = await this.req('/api/session/login', {
      method: 'POST',
      origin: dashboardOrigin,
      body: { email, password },
      headers: { 'x-forwarded-for': xff },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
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
  users = {};
  for (const key of ['admin', 'staffGranted', 'coach', 'client']) {
    const role =
      key === 'admin'
        ? 'ADMIN'
        : key === 'staffGranted'
          ? 'STAFF'
          : key === 'coach'
            ? 'COACH'
            : 'CLIENT';
    const u = await db.user.create({
      data: {
        role,
        accountState: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash,
        normalizedEmail: `${key.toLowerCase()}-${randomUUID()}@wave-e-bff.example`,
        ...(role === 'CLIENT'
          ? { client: { create: { displayName: 'Wave E BFF Client' } } }
          : {}),
        ...(role === 'COACH'
          ? { coach: { create: { displayName: 'Wave E BFF Coach' } } }
          : {}),
        ...(role === 'STAFF'
          ? { staff: { create: { displayName: 'Wave E BFF Staff' } } }
          : {}),
      },
    });
    if (role === 'CLIENT') {
      await db.financeAccount.create({ data: { clientId: u.id } });
    }
    users[key] = u;
  }
  await db.staffGrant.create({
    data: {
      staffUserId: users.staffGranted.id,
      permission: 'PAYMENT_RECORD',
      changedById: users.admin.id,
    },
  });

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
      STAGING_ATTENDANCE_ENABLED: 'true',
      STAGING_NOTIFICATIONS_ENABLED: 'true',
    }),
    host: '127.0.0.1',
    port: 0,
  };
  app = await startApp(cfg);
  const apiUrl = await app.getUrl();
  app.getHttpServer().prependListener('request', req => upstream.push({ path: req.url, method: req.method, xff: req.headers['x-forwarded-for'] }));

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
        API_BASE_URL: apiUrl,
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
  await app?.close();
  await db?.$disconnect();
  if (owner) {
    await owner.$executeRawUnsafe(`DROP DATABASE "${dbName}" WITH (FORCE)`);
  }
  await owner?.$disconnect();
});


test('E3-01: legacy write routes require the rendered actor, including socket tickets', async t => {
  const jar = new CookieJar();
  const csrf = await jar.login(users.admin.normalizedEmail);
  const routes = [
    ['session-types', {code: 'E3-' + randomBytes(4).toString('hex'), name: 'Actor-bound type', mode: 'GROUP'}],
    ['payments', {clientId: users.client.id, intakeId: randomUUID(), amount: '75.00', currency: 'SAR', method: 'CASH', receivedAt: new Date().toISOString()}],
    [`purchases/${randomUUID()}/activate-membership`, {}],
    ['auth/socket-ticket', undefined],
  ];
  for (const [path, body] of routes) {
    await t.test(path, async () => {
    for (const supplied of [undefined, '', 'invalid', users.coach.id]) {
      const before = upstream.filter(x => x.method === 'POST').length;
      const result = await jar.req('/api/studio/v1/' + path, {
        method: 'POST', origin: dashboardOrigin, csrf, body,
        headers: {'idempotency-key': randomUUID(), ...(supplied === undefined ? {} : {'x-studio-actor': supplied})},
      });
      assert.equal(result.status, 403, `${path} actor=${String(supplied)}: ${result.text}`);
      assert.equal(result.body.code, 'ACTOR_CHANGED');
      assert.equal(upstream.filter(x => x.method === 'POST').length, before, 'Denied mutation reached backend');
    }
    });
  }
  const ticket = await jar.req('/api/studio/v1/auth/socket-ticket', {
    method: 'POST', origin: dashboardOrigin, csrf, headers: {'x-studio-actor': users.admin.id},
  });
  assert.equal(ticket.status, 200, ticket.text);
  assert.equal(typeof ticket.body.ticket, 'string');
  const accepted = await jar.req('/api/studio/v1/session-types', {
    method: 'POST', origin: dashboardOrigin, csrf, body: routes[0][1],
    headers: {'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id},
  });
  assert.equal(accepted.status, 201, accepted.text);
  // Change cookies as another tab would. An old rendered admin ID must never be adopted.
  const nextCsrf = await jar.login(users.coach.normalizedEmail, '198.51.100.39');
  const stale = await jar.req('/api/studio/v1/auth/socket-ticket', {
    method: 'POST', origin: dashboardOrigin, csrf: nextCsrf, headers: {'x-studio-actor': users.admin.id},
  });
  assert.equal(stale.status, 403, stale.text);
  assert.equal(stale.body.code, 'ACTOR_CHANGED');
});

test('E3-01: all 18 active SSR identity pages retain only the edge-selected client IP', async () => {
  const jar = new CookieJar();
  await jar.login(users.admin.normalizedEmail, '198.51.100.40');
  const paths = ['/team', `/clients/${users.client.id}`, '/clients', '/entitlements', '/attendance',
    '/purchase-funding', '/memberships', '/finance', '/scheduling', '/my-clients', '/operations-center',
    '/clients/new', '/notifications', '/profile', '/financial-integrity', '/commercial', '/bookings', '/booking-workflows'];
  for (const path of paths) {
    const before = upstream.length;
    const response = await jar.req(path, {headers: {'x-forwarded-for': '192.0.2.99, 198.51.100.40', 'x-real-ip': '192.0.2.98'}});
    assert.equal(response.status, 200, `${path}: ${response.text.slice(0, 300)}`);
    const identities = upstream.slice(before).filter(x => x.path === '/api/v1/me');
    assert(identities.length > 0, path + ' did not resolve identity');
    for (const request of identities) assert.equal(request.xff, '198.51.100.40', path);
    // Detail pages also issue direct reads; attribution must hold for those requests too.
    for (const request of upstream.slice(before)) assert.equal(request.xff, '198.51.100.40', `${path} -> ${request.path}`);
  }
});
