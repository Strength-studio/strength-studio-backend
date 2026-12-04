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

const dbName = 'studio_s17_wave_d_bff_test_' + randomBytes(6).toString('hex');
const password = 'dashboard wave d passphrase';
const deliveryKeyHex = randomBytes(32).toString('hex');

let owner, db, app, nextProc, dashboardOrigin, users;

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
  async login(email, xff = '198.51.100.20') {
    const res = await this.req('/api/session/login', {
      method: 'POST',
      origin: dashboardOrigin,
      body: { email, password },
      headers: { 'x-forwarded-for': xff },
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
  users = {};
  for (const key of ['admin', 'admin2', 'staffGranted', 'staffPlain', 'client']) {
    const role =
      key.startsWith('admin')
        ? 'ADMIN'
        : key.startsWith('staff')
          ? 'STAFF'
          : 'CLIENT';
    const u = await db.user.create({
      data: {
        role,
        accountState: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash,
        normalizedEmail: `${key.toLowerCase()}-${randomUUID()}@staging.example`,
        ...(role === 'CLIENT'
          ? { client: { create: { displayName: 'BFF Client' } } }
          : {}),
        ...(role === 'STAFF'
          ? { staff: { create: { displayName: 'BFF ' + key } } }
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
    }),
    host: '127.0.0.1',
    port: 0,
  };
  app = await startApp(cfg);
  const apiUrl = await app.getUrl();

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

test('F-09: financial relay preserves RefundResolution state field through BFF', async () => {
  const jar = new CookieJar();
  const csrf = await jar.login(users.admin.normalizedEmail, '198.51.100.31');

  const pay = await jar.req('/api/studio/v1/payments', {
    method: 'POST',
    origin: dashboardOrigin,
    csrf,
    headers: { 'idempotency-key': randomUUID() },
    body: {
      clientId: users.client.id,
      intakeId: randomUUID(),
      amount: '100.00',
      currency: 'SAR',
      method: 'CASH',
      receivedAt: new Date().toISOString(),
    },
  });
  assert.equal(pay.status, 201, JSON.stringify(pay.body));
  const paymentId = pay.body.paymentId;

  assert.equal(
    (
      await jar.req(`/api/studio/v1/payments/${paymentId}/verify`, {
        method: 'POST',
        origin: dashboardOrigin,
        csrf,
        headers: { 'idempotency-key': randomUUID() },
        body: {},
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await jar.req(`/api/studio/v1/payments/${paymentId}/authorize`, {
        method: 'POST',
        origin: dashboardOrigin,
        csrf,
        headers: { 'idempotency-key': randomUUID() },
        body: { evidenceExceptionReason: 'Cash verified for F-09' },
      })
    ).status,
    200,
  );

  const refReq = await jar.req('/api/studio/v1/finance/refunds', {
    method: 'POST',
    origin: dashboardOrigin,
    csrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: {
      paymentId,
      bucket: 'UNAPPLIED',
      amount: '40.00',
      reason: 'F-09 test refund',
    },
  });
  assert.equal(refReq.status, 201, JSON.stringify(refReq.body));
  const refundId = refReq.body.refundId;

  assert.equal(
    (
      await jar.req(`/api/studio/v1/finance/refunds/${refundId}/decision`, {
        method: 'POST',
        origin: dashboardOrigin,
        csrf,
        headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
        body: { decision: 'APPROVED', amount: '40.00', reason: 'Approved' },
      })
    ).status,
    201,
  );
  assert.equal(
    (
      await jar.req(`/api/studio/v1/finance/refunds/${refundId}/execution`, {
        method: 'POST',
        origin: dashboardOrigin,
        csrf,
        headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
        body: { method: 'CASH', reason: 'Claimed for cash payout' },
      })
    ).status,
    201,
  );

  const resolveRes = await jar.req(`/api/studio/v1/finance/refunds/${refundId}/resolution`, {
    method: 'POST',
    origin: dashboardOrigin,
    csrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: {
      state: 'PAID',
      actualAmount: '40.00',
      payoutAt: new Date().toISOString(),
      evidenceExceptionReason: 'Cash payout signed',
      reason: 'Paid in full',
    },
  });
  assert.equal(resolveRes.status, 201, JSON.stringify(resolveRes.body));

  const detailRes = await jar.req(`/api/studio/v1/finance/refunds/${refundId}`);
  assert.equal(detailRes.status, 200, JSON.stringify(detailRes.body));
  assert.equal(
    detailRes.body.resolutions?.[0]?.state,
    'PAID',
    'F-09: RefundResolution.state must be preserved by financial-relay.ts allowlist',
  );
});

test('F-10 & F-20.10: Granted Staff can record payments via BFF & see /commercial recorder; ungranted Staff denied; Admin sidebar links /attendance & /bookings', async () => {
  const staffJar = new CookieJar();
  const staffCsrf = await staffJar.login(users.staffGranted.normalizedEmail, '198.51.100.32');
  const payRes = await staffJar.req('/api/studio/v1/payments', {
    method: 'POST',
    origin: dashboardOrigin,
    csrf: staffCsrf,
    headers: { 'idempotency-key': randomUUID() },
    body: {
      clientId: users.client.id,
      intakeId: randomUUID(),
      amount: '55.00',
      currency: 'SAR',
      method: 'CASH',
      receivedAt: new Date().toISOString(),
    },
  });
  assert.equal(payRes.status, 201, JSON.stringify(payRes.body));

  // Granted Staff STILL forbidden on verify / authorize
  const verifyAttempt = await staffJar.req(
    `/api/studio/v1/payments/${payRes.body.paymentId}/verify`,
    {
      method: 'POST',
      origin: dashboardOrigin,
      csrf: staffCsrf,
      headers: { 'idempotency-key': randomUUID() },
      body: {},
    },
  );
  assert.equal(verifyAttempt.status, 403);

  const commercialHtml = await staffJar.req('/commercial');
  assert.equal(commercialHtml.status, 200);
  assert.ok(commercialHtml.text.includes('Record Client Payment (Unverified)'));

  // Ungranted Staff gets 403 on POST /api/studio/v1/payments and denial message on /commercial
  const plainJar = new CookieJar();
  const plainCsrf = await plainJar.login(users.staffPlain.normalizedEmail, '198.51.100.33');
  const plainPay = await plainJar.req('/api/studio/v1/payments', {
    method: 'POST',
    origin: dashboardOrigin,
    csrf: plainCsrf,
    headers: { 'idempotency-key': randomUUID() },
    body: {
      clientId: users.client.id,
      intakeId: randomUUID(),
      amount: '25.00',
      currency: 'SAR',
      method: 'CASH',
      receivedAt: new Date().toISOString(),
    },
  });
  assert.equal(plainPay.status, 403);
  const plainCommercial = await plainJar.req('/commercial');
  assert.equal(plainCommercial.status, 200);
  assert.ok(
    plainCommercial.text.includes('Your account does not have access to Purchase operations.'),
  );

  // F-20.10: Admin workspace sidebar exposes /attendance and /bookings links
  const adminJar = new CookieJar();
  await adminJar.login(users.admin.normalizedEmail, '198.51.100.34');
  const adminCommercial = await adminJar.req('/commercial');
  assert.equal(adminCommercial.status, 200);
  assert.ok(adminCommercial.text.includes('href="/attendance"'), 'Admin dashboard must link /attendance');
  assert.ok(adminCommercial.text.includes('href="/bookings"'), 'Admin dashboard must link /bookings');
});

test('F-17: Login account switch revokes prior server session & legacy BFF enforces X-Studio-Actor fencing', async () => {
  const preExisting = new Set(
    (
      await db.authSession.findMany({
        where: { userId: users.admin.id, revokedAt: null },
        select: { id: true },
      })
    ).map((s) => s.id),
  );
  const jar = new CookieJar();
  await jar.login(users.admin.normalizedEmail, '198.51.100.35');
  const createdSessions = (
    await db.authSession.findMany({
      where: { userId: users.admin.id, revokedAt: null },
      select: { id: true },
    })
  ).filter((s) => !preExisting.has(s.id));
  assert.equal(createdSessions.length, 1);

  const csrf2 = await jar.login(users.admin2.normalizedEmail, '198.51.100.36');

  const remainingOld = await db.authSession.findMany({
    where: {
      id: { in: createdSessions.map((s) => s.id) },
      revokedAt: null,
    },
  });
  assert.equal(
    remainingOld.length,
    0,
    'Overwriting session cookie on account switch must revoke prior server session (F-17)',
  );

  // Legacy /api/studio/v1 write relay rejects mismatched X-Studio-Actor header
  const fenced = await jar.req('/api/studio/v1/session-types', {
    method: 'POST',
    origin: dashboardOrigin,
    csrf: csrf2,
    headers: {
      'idempotency-key': randomUUID(),
      'x-studio-actor': users.admin.id,
    },
    body: { code: 'FENCED-1', name: 'Fenced Type', mode: 'GROUP' },
  });
  assert.equal(fenced.status, 403, JSON.stringify(fenced.body));
  assert.equal(fenced.body.code, 'ACTOR_CHANGED');
});
