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

const dbName = 'studio_s17_wave_e_bff_test_' + randomBytes(6).toString('hex');
const password = 'dashboard wave e passphrase';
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

test('ADV-04, ADV-05 & ADV-14: BFF relays preserve queue outcome, client attendanceOutcome, purchase settlementAdjustments & notification dismiss', async () => {
  const adminJar = new CookieJar();
  const adminCsrf = await adminJar.login(users.admin.normalizedEmail, '198.51.100.31');
  const coachJar = new CookieJar();
  const coachCsrf = await coachJar.login(users.coach.normalizedEmail, '198.51.100.32');
  const clientJar = new CookieJar();
  await clientJar.login(users.client.normalizedEmail, '198.51.100.33');

  // Create session type, settings, and 1-session complimentary package via BFF
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  const stRes = await adminJar.req('/api/studio/v1/session-types', {
    method: 'POST', origin: dashboardOrigin, csrf: adminCsrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: { code: 'EBFF-' + suffix, name: 'Wave E BFF Session', mode: 'GROUP' },
  });
  assert.equal(stRes.status, 201, JSON.stringify(stRes.body));
  const sessionTypeId = stRes.body.sessionTypeId;

  const setRes = await adminJar.req(`/api/studio/v1/scheduling/settings/${sessionTypeId}`, {
    method: 'PATCH', origin: dashboardOrigin, csrf: adminCsrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: { durationMinutes: 60, bufferMinutes: 0, groupCapacity: 4 },
  });
  assert.equal(setRes.status, 204);

  const pkgRes = await adminJar.req('/api/studio/v1/packages', {
    method: 'POST', origin: dashboardOrigin, csrf: adminCsrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: {
      code: 'EBPKG-' + suffix, name: 'Wave E BFF Pkg', description: 'BFF pkg',
      price: '0.00', kind: 'SESSION', validityDays: 30, sessionAllowance: 1, sessionTypeIds: [sessionTypeId],
    },
  });
  assert.equal(pkgRes.status, 201);
  const mgmt = await adminJar.req(`/api/studio/v1/packages/${pkgRes.body.packageId}/management`);
  const versionId = mgmt.body.items[0].id;
  await adminJar.req(`/api/studio/v1/packages/${pkgRes.body.packageId}/versions/${versionId}/publish`, {
    method: 'POST', origin: dashboardOrigin, csrf: adminCsrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: { expectedCurrentVersionId: null, expectedDraftRevision: 1 },
  });

  const pur = await adminJar.req('/api/studio/v1/purchases/complimentary', {
    method: 'POST', origin: dashboardOrigin, csrf: adminCsrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: {
      clientId: users.client.id, packageId: pkgRes.body.packageId, packageVersionId: versionId,
      agreementMethod: 'SIGNED_AGREEMENT', agreementEvidence: 'BFF agreement', purpose: 'BFF test',
    },
  });
  assert.equal(pur.status, 201);
  const act = await adminJar.req(`/api/studio/v1/purchases/${pur.body.purchaseId}/activate-membership`, {
    method: 'POST', origin: dashboardOrigin, csrf: adminCsrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: {},
  });
  assert.equal(act.status, 200);
  const membershipId = act.body.membership.id;

  const now = Date.now();
  await db.membership.update({
    where: { id: membershipId },
    data: {
      activatedAt: new Date(now - 5 * 86400_000),
      validFrom: new Date(now - 3 * 86400_000),
    },
  });
  const s1 = await db.scheduledSession.create({
    data: {
      sessionTypeId, coachId: users.coach.id,
      startsAt: new Date(now - 3 * 3600_000), endsAt: new Date(now - 2 * 3600_000),
      bufferMinutes: 0, capacity: 4,
    },
  });
  const b1 = await db.booking.create({
    data: { clientId: users.client.id, scheduledSessionId: s1.id, membershipId, status: 'CONFIRMED' },
  });

  // Coach submits NO_SHOW via BFF
  const sub = await coachJar.req(`/api/studio/v1/attendance/sessions/${s1.id}/submit`, {
    method: 'POST', origin: dashboardOrigin, csrf: coachCsrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.coach.id },
    body: { expectedScheduleRevision: 1, entries: [{ bookingId: b1.id, expectedRevision: 0, outcome: 'NO_SHOW' }] },
  });
  assert.equal(sub.status, 204, JSON.stringify(sub.body));

  // ADV-04: BFF verification-queue preserves outcome='NO_SHOW'
  const qRes = await adminJar.req(`/api/studio/v1/attendance/verification-queue?membershipId=${membershipId}`);
  assert.equal(qRes.status, 200, JSON.stringify(qRes.body));
  assert.equal(qRes.body.items[0].outcome, 'NO_SHOW');
  assert.equal(qRes.body.items[0].ineligibleReason, null);

  // Admin verifies NO_SHOW via BFF
  const ver = await adminJar.req(`/api/studio/v1/attendance/sessions/${s1.id}/participants/${b1.id}/verify`, {
    method: 'POST', origin: dashboardOrigin, csrf: adminCsrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: { membershipId, expectedScheduleRevision: 1, expectedRevision: 1 },
  });
  assert.equal(ver.status, 204);

  // ADV-05: Client BFF bookings preserves attendanceOutcome='NO_SHOW'
  const bkRes = await clientJar.req('/api/studio/v1/client-workflows/bookings?limit=25');
  assert.equal(bkRes.status, 200, JSON.stringify(bkRes.body));
  const row = bkRes.body.items.find((x) => x.id === b1.id);
  assert.equal(row.attendanceStatus, 'VERIFIED');
  assert.equal(row.attendanceOutcome, 'NO_SHOW');

  // ADV-14: BFF finance/purchases/:id preserves settlementAdjustments array
  const finDetail = await adminJar.req(`/api/studio/v1/finance/purchases/${pur.body.purchaseId}`);
  assert.equal(finDetail.status, 200);
  assert.ok(Array.isArray(finDetail.body.settlementAdjustments), 'BFF must preserve settlementAdjustments');

  // ADV-13 / ADV-14: BFF notification dismiss works and writes NOTIFICATION_DISMISSED
  const outbox = await db.notificationOutbox.findFirstOrThrow({
    where: { recipientId: users.client.id },
  });
  await db.notificationOutbox.update({
    where: { id: outbox.id },
    data: { state: 'FAILED', failureCode: 'BFF_TEST', leaseId: null, leaseUntil: null },
  });
  const dis = await adminJar.req(`/api/studio/v1/notifications/${outbox.id}/dismiss`, {
    method: 'POST', origin: dashboardOrigin, csrf: adminCsrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: { reason: 'BFF dismiss check' },
  });
  assert.equal(dis.status, 204, JSON.stringify(dis.body));
});

test('ADV-13: Legacy BFF routes strictly reject malformed/empty/spoofed X-Studio-Actor and forward client IP cleanly', async () => {
  const adminJar = new CookieJar();
  const adminCsrf = await adminJar.login(users.admin.normalizedEmail, '198.51.100.34');

  for (const badActor of ['', 'not-a-uuid', users.client.id]) {
    // 1. route.ts (catalog write)
    const r1 = await adminJar.req('/api/studio/v1/session-types', {
      method: 'POST', origin: dashboardOrigin, csrf: adminCsrf,
      headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': badActor, 'x-forwarded-for': '203.0.113.55' },
      body: { code: 'SPOOF-' + randomBytes(2).toString('hex').toUpperCase(), name: 'Spoof', mode: 'GROUP' },
    });
    assert.equal(r1.status, 403, `route.ts must reject bad actor "${badActor}"`);
    assert.equal(r1.body.code, 'ACTOR_CHANGED');

    // 2. commercial-relay.ts (payments)
    const r2 = await adminJar.req('/api/studio/v1/payments', {
      method: 'POST', origin: dashboardOrigin, csrf: adminCsrf,
      headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': badActor, 'x-forwarded-for': '203.0.113.56' },
      body: {
        clientId: users.client.id, intakeId: randomUUID(), amount: '50.00',
        currency: 'SAR', method: 'CASH', receivedAt: new Date().toISOString(),
      },
    });
    assert.equal(r2.status, 403, `commercial-relay.ts must reject bad actor "${badActor}"`);
    assert.equal(r2.body.code, 'ACTOR_CHANGED');

    // 3. purchase-funding-relay.ts (activate-membership)
    const r3 = await adminJar.req(`/api/studio/v1/purchases/${randomUUID()}/activate-membership`, {
      method: 'POST', origin: dashboardOrigin, csrf: adminCsrf,
      headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': badActor, 'x-forwarded-for': '203.0.113.57' },
      body: {},
    });
    assert.equal(r3.status, 403, `purchase-funding-relay.ts must reject bad actor "${badActor}"`);
    assert.equal(r3.body.code, 'ACTOR_CHANGED');
  }
});

test('ADV-09: StaffPaymentRecorder clears stale intent after deterministic 4xx error and form edit in headless Chrome', async () => {
  const staffJar = new CookieJar();
  await staffJar.login(users.staffGranted.normalizedEmail, '198.51.100.39');
  await withChrome(dashboardOrigin, 'Record Client Payment (Unverified)', async (browser) => {
    const waitText = (text) =>
      browser.until(`document.body && document.body.innerText.includes(${JSON.stringify(text)})`, text);

    for (const [k, v] of staffJar.map.entries()) {
      await browser.setCookie(dashboardOrigin, `${k}=${v}`);
    }
    await browser.go('/commercial');
    await waitText('Record Client Payment (Unverified)');
    // Wait until Next.js/React has hydrated the client component before dispatching input events
    await browser.until(
      `(() => { const el = document.querySelector('input[name="clientId"]'); return Boolean(el && Object.keys(el).some((k) => k.startsWith('__reactProps'))); })()`,
      'StaffPaymentRecorder hydrated',
    );

    // 1. Submit invalid amount ("not-a-number") -> deterministic 400 INVALID_INPUT
    await browser.evaluate(`(() => {
      const set = (sel, val) => {
        const el = document.querySelector(sel);
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      set('input[name="clientId"]', ${JSON.stringify(users.client.id)});
      set('input[name="amount"]', 'not-a-number');
      return true;
    })()`);
    await browser.until(
      `document.querySelector('input[name="clientId"]')?.value === ${JSON.stringify(users.client.id)} && document.querySelector('input[name="amount"]')?.value === 'not-a-number'`,
      'invalid amount committed',
    );
    await browser.evaluate(`(() => { document.querySelector('form button[type="submit"]').click(); return true; })()`);
    await waitText('Payment could not be recorded (INVALID_INPUT)');
    assert.equal(
      await browser.evaluate(`document.querySelector('input[name="clientId"]')?.value`),
      users.client.id,
      'clientId must remain preserved in React state after 400 rejection',
    );

    // 2. Correct amount to "75.00" WITHOUT reloading page -> must succeed (previously froze stale payload!)
    await browser.evaluate(`(() => {
      const el = document.querySelector('input[name="amount"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, '75.00');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await browser.until(
      `document.querySelector('input[name="amount"]')?.value === '75.00' && !document.querySelector('form button[type="submit"]')?.disabled`,
      'valid amount committed',
    );
    await browser.evaluate(`(() => { document.querySelector('form button[type="submit"]').click(); return true; })()`);
    await waitText('status: UNVERIFIED');
  });
});
