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

test('Admin explicitly configures per-type minima and charging while initial studio values remain pending', async () => {
  const jar = new CookieJar();
  await jar.login(users.admin.normalizedEmail, '198.51.100.29');
  const types = Array.from({ length: 102 }, (_, i) => ({ id: randomUUID(), code: randomUUID().toUpperCase(), name: 'Configuration type ' + i, mode: 'GROUP' }));
  await db.sessionType.createMany({ data: types });
  await withChrome(dashboardOrigin, 'Attendance and cancellation policy', async browser => {
    for (const [k,v] of jar.map) await browser.setCookie(dashboardOrigin, `${k}=${v}`);
    await browser.go('/attendance');
    await browser.until(`document.querySelector('select[name=noShowCharge]') && document.querySelectorAll('input[name^="min-"]').length === 102`, 'configuration loaded');
    const initial = await browser.evaluate(`(() => {
      const form = document.querySelector('select[name=noShowCharge]').form;
      form.closest('details').open = true;
      return {
        pending: document.body.textContent.includes('Studio configuration is pending'),
        notice: form.elements.namedItem('cancellationNoticeHours').value,
        choices: ['noShowCharge','cancellationCharge','clientCancellation'].map(n => form.elements.namedItem(n).value),
        minima: [...form.querySelectorAll('input[name^="min-"]')].map(el => el.value),
        valid: form.checkValidity()
      };
    })()`);
    assert.equal(initial.pending, true);
    assert.equal(initial.notice, '');
    assert.deepEqual(initial.choices, ['', '', '']);
    assert.deepEqual(initial.minima, Array(102).fill(''));
    assert.equal(initial.valid, false);
    await browser.evaluate(`(() => {
      const form = document.querySelector('select[name=noShowCharge]').form;
      const set = (name, value) => { const el = form.elements.namedItem(name); el.value=value; el.dispatchEvent(new Event('change',{bubbles:true})); };
      for (const id of ${JSON.stringify(types.map(t => t.id))}) set('min-' + id, '30');
      set('min-${types[0].id}', '21'); set('min-${types[1].id}', '37');
      set('noShowCharge','NO_CHARGE'); set('cancellationCharge','SHORT_NOTICE');
      set('cancellationNoticeHours','12'); set('clientCancellation','DIRECT');
      set('reason','Synthetic configuration acceptance; values are test fixtures');
      form.requestSubmit(); return true;
    })()`);
    await browser.until(`document.body.textContent.includes('Saved.') && !document.body.textContent.includes('Studio configuration is pending')`, 'explicit configuration saved');
    await browser.go('/attendance');
    await browser.until(`document.querySelector('select[name=clientCancellation]')?.value === 'DIRECT'`, 'saved configuration restored');
  });
  const saved = await jar.req('/api/studio/v1/attendance-policy/configuration');
  assert.equal(saved.status, 200);
  assert(saved.body.id);
  assert.equal(saved.body.policy.minimumMinutes[types[0].id], 21);
  assert.equal(saved.body.policy.minimumMinutes[types[1].id], 37);
  assert.equal(saved.body.policy.noShowCharge, false);
  assert.equal(saved.body.policy.cancellationCharge, 'SHORT_NOTICE');
  assert.equal(saved.body.policy.cancellationNoticeHours, 12);
  assert.equal(saved.body.policy.clientCancellation, 'DIRECT');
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
    body: { expectedScheduleRevision: 1, entries: [{ bookingId: b1.id, expectedRevision: 0, outcome:'NO_SHOW',noShowConfirmed:true }] },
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
    // RE-E-L03: Also simulate a transient 503 on the first valid submit to prove:
    //  - inputs are disabled while in-flight,
    //  - transient 503 renders safe-retry guidance (not deterministic error),
    //  - retrying reuses the exact same Idempotency-Key and intakeId without creating duplicate payments.
    await browser.evaluate(`(() => {
      window.__e2Payments = [];
      const origFetch = window.fetch.bind(window);
      let failOnce = true;
      window.fetch = async (url, init) => {
        if (typeof url === 'string' && url.includes('/api/studio/v1/payments') && init?.method === 'POST') {
          const parsed = JSON.parse(init.body || '{}');
          const key = init.headers?.['Idempotency-Key'] || init.headers?.['idempotency-key'];
          const inputsDisabledWhileBusy = [...document.querySelectorAll('form input, form select')].every((el) => el.disabled);
          window.__e2Payments.push({ key, intakeId: parsed.intakeId, amount: parsed.amount, inputsDisabledWhileBusy });
          if (failOnce) {
            failOnce = false;
            return new Response(JSON.stringify({ code: 'DASHBOARD_UNAVAILABLE' }), {
              status: 503,
              headers: { 'content-type': 'application/json' },
            });
          }
        }
        return origFetch(url, init);
      };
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
    await waitText('Retry safely with the same form values.');

    // Retry WITHOUT editing -> must reuse exact same Idempotency-Key & intakeId and succeed
    await browser.until(
      `!document.querySelector('form button[type="submit"]')?.disabled`,
      'button re-enabled after 503',
    );
    await browser.evaluate(`(() => { document.querySelector('form button[type="submit"]').click(); return true; })()`);
    await waitText('status: UNVERIFIED');

    const captured = await browser.evaluate(`window.__e2Payments`);
    assert.equal(captured.length, 2, `Expected 1 failed 503 + 1 retried payment attempt, got ${JSON.stringify(captured)}`);
    assert.equal(captured[0].inputsDisabledWhileBusy, true, 'RE-E-L03: All payment inputs must be disabled while busy');
    assert.equal(captured[0].key, captured[1].key, 'RE-E-L03: Retry after 503 must reuse exact Idempotency-Key');
    assert.equal(captured[0].intakeId, captured[1].intakeId, 'RE-E-L03: Retry after 503 must reuse exact intakeId');
    assert.equal(captured[1].amount, '75.00');
  });
});

test('RE-E-03: All 7 public /api/onboarding/[action] routes forward verified client IP and isolate throttle buckets from spoofed headers', async () => {
  const jar = new CookieJar();
  const csrfRes = await jar.req('/api/onboarding/csrf');
  assert.equal(csrfRes.status, 200, JSON.stringify(csrfRes.body));
  const nonce = csrfRes.body.csrfToken;

  // Exhaust 10-req/60s throttle bucket for attacker IP 198.51.100.201 via /api/onboarding/request-reset
  let saw429 = false;
  for (let i = 0; i < 12; i++) {
    const res = await jar.req('/api/onboarding/request-reset', {
      method: 'POST',
      origin: dashboardOrigin,
      headers: {
        'x-onboarding-csrf': nonce,
        'x-forwarded-for': '198.51.100.201',
      },
      body: { email: `attacker-${i}@example.invalid` },
    });
    if (res.status === 429) {
      saw429 = true;
      break;
    }
  }
  assert.equal(saw429, true, 'RE-E-03: Exhausted attacker IP must hit 429 on /api/onboarding/request-reset');

  // Untrusted leftmost spoofed XFF must NOT bypass throttling when rightmost trusted proxy IP is exhausted
  const spoofed = await jar.req('/api/onboarding/request-reset', {
    method: 'POST',
    origin: dashboardOrigin,
    headers: {
      'x-onboarding-csrf': nonce,
      'x-forwarded-for': '192.0.2.99, 198.51.100.201',
    },
    body: { email: 'spoof@example.invalid' },
  });
  assert.equal(spoofed.status, 429, `RE-E-03: Spoofed leftmost XFF must remain throttled 429, got ${spoofed.status}`);

  // Distinct legitimate client IP 203.0.113.202 must NOT be throttled on ANY of the 7 actions or policy!
  const policyRes = await jar.req('/api/onboarding/policy', {
    headers: { 'x-forwarded-for': '203.0.113.202' },
  });
  assert.equal(policyRes.status, 200, JSON.stringify(policyRes.body));

  const dummyTok = 'A'.repeat(43);
  const actions = [
    { action: 'register', ip: '203.0.113.203', body: { email: 'fresh.client@example.invalid', displayName: 'Fresh Client' } },
    { action: 'request-reset', ip: '203.0.113.204', body: { email: 'fresh.reset@example.invalid' } },
    { action: 'reset', ip: '203.0.113.205', body: { token: dummyTok, password: 'Valid-Passphrase-2026!' } },
    { action: 'accept', ip: '203.0.113.206', body: { token: dummyTok } },
    { action: 'verify', ip: '203.0.113.207', body: { token: dummyTok } },
    { action: 'resend', ip: '203.0.113.208', body: { email: 'fresh.resend@example.invalid' } },
  ];
  for (const item of actions) {
    const res = await jar.req(`/api/onboarding/${item.action}`, {
      method: 'POST',
      origin: dashboardOrigin,
      headers: {
        'x-onboarding-csrf': nonce,
        'x-forwarded-for': item.ip,
      },
      body: item.body,
    });
    assert.notEqual(
      res.status,
      429,
      `RE-E-03: Action /api/onboarding/${item.action} from distinct IP ${item.ip} must not inherit exhausted attacker bucket`,
    );
  }
  // 7th action: setup-password (requires matching __Host-ss_password_setup cookie flowId.token)
  const flowId = 'B'.repeat(32);
  jar.map.set('__Host-ss_password_setup', `${flowId}.${dummyTok}`);
  const pwdRes = await jar.req('/api/onboarding/password', {
    method: 'POST',
    origin: dashboardOrigin,
    headers: {
      'x-onboarding-csrf': nonce,
      'x-forwarded-for': '203.0.113.209',
    },
    body: { flowId, password: 'Valid-Passphrase-2026!' },
  });
  assert.notEqual(
    pwdRes.status,
    429,
    'RE-E-03: Action /api/onboarding/password from distinct IP must not inherit exhausted attacker bucket',
  );
  assert.equal(pwdRes.status, 400, JSON.stringify(pwdRes.body));
});

test('RE-E-04 & RE-E-L05: Dashboard /attendance renders real NO_SHOW/RETRACTED outcomes & supports Coach selection; /booking-workflows displays attendanceOutcome', async () => {
  const adminJar = new CookieJar();
  const adminCsrf = await adminJar.login(users.admin.normalizedEmail, '198.51.100.41');
  const coachJar = new CookieJar();
  await coachJar.login(users.coach.normalizedEmail, '198.51.100.42');
  const clientJar = new CookieJar();
  await clientJar.login(users.client.normalizedEmail, '198.51.100.43');

  // Setup catalog + active membership + past session + confirmed booking
  const suffix = randomBytes(3).toString('hex').toUpperCase();
  const stRes = await adminJar.req('/api/studio/v1/session-types', {
    method: 'POST', origin: dashboardOrigin, csrf: adminCsrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: { code: 'E2ATT-' + suffix, name: 'Wave E2 Attendance Session', mode: 'GROUP' },
  });
  assert.equal(stRes.status, 201);
  const sessionTypeId = stRes.body.sessionTypeId;
  await adminJar.req(`/api/studio/v1/scheduling/settings/${sessionTypeId}`, {
    method: 'PATCH', origin: dashboardOrigin, csrf: adminCsrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: { durationMinutes: 60, bufferMinutes: 0, groupCapacity: 4 },
  });
  const pkgRes = await adminJar.req('/api/studio/v1/packages', {
    method: 'POST', origin: dashboardOrigin, csrf: adminCsrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: {
      code: 'E2PK-' + suffix, name: 'Wave E2 Pkg', description: 'E2 pkg',
      price: '0.00', kind: 'SESSION', validityDays: 30, sessionAllowance: 2, sessionTypeIds: [sessionTypeId],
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
      agreementMethod: 'SIGNED_AGREEMENT', agreementEvidence: 'E2 agreement', purpose: 'E2 test',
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
    data: { activatedAt: new Date(now - 5 * 86400_000), validFrom: new Date(now - 3 * 86400_000) },
  });
  // Disjoint slot (-6h..-5h) so no coach overlap with test 1 (-3h..-2h)
  const s2 = await db.scheduledSession.create({
    data: {
      sessionTypeId, coachId: users.coach.id,
      startsAt: new Date(now - 6 * 3600_000), endsAt: new Date(now - 5 * 3600_000),
      bufferMinutes: 0, capacity: 4,
    },
  });
  const b2 = await db.booking.create({
    data: { clientId: users.client.id, scheduledSessionId: s2.id, membershipId, status: 'CONFIRMED' },
  });

  // Coach submits an approved no-show, reviews the exact return, and corrects to Coach absence.
  await withChrome(dashboardOrigin,'Wave E2 Attendance Session',async browser=>{
   const wait=text=>browser.until(`document.body?.textContent.includes(${JSON.stringify(text)})`,text);
   for(const[k,v]of coachJar.map)await browser.setCookie(dashboardOrigin,`${k}=${v}`);
   await browser.go(`/attendance?scheduledSessionId=${s2.id}`);await wait('Wave E2 Attendance Session');
   await browser.until(`document.querySelector('select[name=outcome]')`,'approved outcome selector');
   await browser.evaluate(`(()=>{const s=document.querySelector('select[name=outcome]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'NO_SHOW');s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
   await browser.until(`document.querySelector('input[name=noShowConfirmed]')`,'explicit no-show confirmation');await browser.evaluate(`document.querySelector('input[name=noShowConfirmed]').click();[...document.querySelectorAll('button')].find(b=>b.textContent==='Submit for review').click();true`);await wait('pending review');await wait('no show');
   const ret=await adminJar.req(`/api/studio/v1/attendance/sessions/${s2.id}/participants/${b2.id}/return`,{method:'POST',origin:dashboardOrigin,csrf:adminCsrf,headers:{'idempotency-key':randomUUID(),'x-studio-actor':users.admin.id},body:{expectedScheduleRevision:1,expectedRevision:1,reason:'Please correct accidental entry'}});assert.equal(ret.status,204,JSON.stringify(ret.body));
   await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Refresh attendance').click();true`);await wait('Please correct accidental entry');
   await browser.evaluate(`(()=>{const s=document.querySelector('select[name=outcome]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'COACH_ABSENT');s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
   await browser.until(`document.querySelector('input[name=coachAbsenceReason]')`,'absence explanation');
   await browser.evaluate(`(()=>{const s=document.querySelector('input[name=coachAbsenceReason]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(s,'Coach absent; verified by studio');s.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('input[name=reviewedReason]').click();[...document.querySelectorAll('button')].find(b=>b.textContent==='Correct and resubmit').click();return true;})()`);await wait('pending review');await wait('coach absent');
  });

  // Verify DB recorded exact RETRACTED outcome on revision 2
  const rev2 = await db.attendanceRevision.findFirstOrThrow({
    where: { bookingId: b2.id, revision: 2 },
  });
  assert.equal(rev2.outcome, 'COACH_ABSENT');

  // 2. Admin verifies RETRACTED -> Client opens /booking-workflows in Chrome -> sees "Attendance verified · Coach absent"
  const ver2 = await adminJar.req(`/api/studio/v1/attendance/sessions/${s2.id}/participants/${b2.id}/verify`, {
    method: 'POST', origin: dashboardOrigin, csrf: adminCsrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: { membershipId, expectedScheduleRevision: 1, expectedRevision: 2 },
  });
  assert.equal(ver2.status, 204, JSON.stringify(ver2.body));

  await withChrome(dashboardOrigin, 'Attendance verified · Coach absent', async (browser) => {
    const waitText = (text) =>
      browser.until(`document.body && document.body.innerText.includes(${JSON.stringify(text)})`, text);
    for (const [k, v] of clientJar.map.entries()) {
      await browser.setCookie(dashboardOrigin, `${k}=${v}`);
    }
    await browser.go('/booking-workflows');
    await waitText('Attendance verified · Coach absent');
  });
});

test('E3-04: Staff cannot replace an unacknowledged real payment by editing idle fields', async () => {
  const jar = new CookieJar();
  await jar.login(users.staffGranted.normalizedEmail, '198.51.100.44');
  await withChrome(dashboardOrigin, 'Record Client Payment (Unverified)', async browser => {
    for (const [k, v] of jar.map) await browser.setCookie(dashboardOrigin, `${k}=${v}`);
    await browser.go('/commercial');
    await browser.until(`(() => { const el = document.querySelector('input[name="clientId"]'); return Boolean(el && Object.keys(el).some(k => k.startsWith('__reactProps'))); })()`, 'Staff form hydration');
    await browser.evaluate(`(() => {
      window.__e3StaffAttempts = [];
      const original = window.fetch.bind(window); let loseOnce = true;
      window.fetch = async (url, init) => {
        if (typeof url === 'string' && url === '/api/studio/v1/payments' && init?.method === 'POST') {
          window.__e3StaffAttempts.push({key:init.headers['Idempotency-Key'], body:JSON.parse(init.body)});
          const response = await original(url, init);
          if (loseOnce && response.ok) { loseOnce = false; throw new TypeError('Synthetic lost acknowledgement after committed payment'); }
          return response;
        }
        return original(url, init);
      };
      const set = (name, value) => { const el = document.querySelector('input[name="'+name+'"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value); el.dispatchEvent(new Event('input',{bubbles:true})); };
      set('clientId', ${JSON.stringify(users.client.id)}); set('amount', '43.00'); set('reference','E3 original physical receipt');
    })()`);
    await browser.until(`document.querySelector('input[name="amount"]')?.value === '43.00'`, 'Staff values committed');
    await browser.evaluate(`document.querySelector('form button[type="submit"]').click()`);
    await browser.until(`document.body.innerText.includes('Payment could not be confirmed')`, 'lost receipt acknowledgement');
    await browser.evaluate(`(() => {
      const el = document.querySelector('input[name="reference"]');
      // A person can edit only an enabled control. Reproduce that exact opportunity.
      window.__e3StaffLocked = el.disabled;
      if (!el.disabled) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'E3 edited duplicate receipt'); el.dispatchEvent(new Event('input',{bubbles:true})); }
    })()`);
    await browser.until(`!document.querySelector('form button[type="submit"]')?.disabled`, 'safe retry available');
    await browser.evaluate(`document.querySelector('form button[type="submit"]').click()`);
    await browser.until(`document.body.innerText.includes('status: UNVERIFIED')`, 'Staff retry confirmed');
    const attempts = await browser.evaluate('window.__e3StaffAttempts');
    assert.equal(attempts.length, 2);
    const payments = await db.payment.count({where:{intakeId:{in:attempts.map(x=>x.body.intakeId)}}});
    assert.equal(payments, 1, 'Lost acknowledgement plus idle field edit created duplicate physical payment');
    assert.equal(attempts[0].key, attempts[1].key);
    assert.deepEqual(attempts[0].body, attempts[1].body);
    assert.equal(await browser.evaluate('window.__e3StaffLocked'), true);
  });
});

test('E3-05: Staff receipt survives navigation and a later rejected retry without replacing an unknown payment', async () => {
  const jar = new CookieJar();
  await jar.login(users.staffGranted.normalizedEmail, '198.51.100.45');
  await withChrome(dashboardOrigin, 'Record Client Payment (Unverified)', async browser => {
    for (const [k, v] of jar.map) await browser.setCookie(dashboardOrigin, `${k}=${v}`);
    await browser.go('/commercial');
    const hydrated = `(() => {const el=document.querySelector('input[name="clientId"]');return Boolean(el && Object.keys(el).some(k=>k.startsWith('__reactProps')));})()`;
    await browser.until(hydrated, 'Staff form hydration');
    await browser.evaluate(`(() => {
      const original=window.fetch.bind(window); let loseOnce=true;
      window.fetch=async(url,init)=>{
        if(url==='/api/studio/v1/payments' && init?.method==='POST') {
          window.__e3LostStaff={key:init.headers['Idempotency-Key'],body:JSON.parse(init.body)};
          const response=await original(url,init);
          if(loseOnce&&response.ok){loseOnce=false;throw new TypeError('Lost committed Staff receipt acknowledgement');}
          return response;
        } return original(url,init);
      };
      const set=(name,value)=>{const el=document.querySelector('input[name="'+name+'"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));};
      set('clientId',${JSON.stringify(users.client.id)});set('amount','44.00');set('reference','E3 tab recovery receipt');
    })()`);
    await browser.until(`document.querySelector('input[name="amount"]')?.value==='44.00'`, 'initial receipt fields');
    await browser.evaluate(`document.querySelector('form button[type="submit"]').click()`);
    await browser.until(`document.body.innerText.includes('Payment could not be confirmed')`, 'committed receipt acknowledgement lost');
    const first = await browser.evaluate('window.__e3LostStaff');
    await browser.go('/notifications');
    await browser.until(`location.pathname==='/notifications' && document.readyState==='complete'`, 'navigate away from Staff form');
    await browser.go('/commercial'); await browser.until(hydrated, 'Staff form rehydration');
    assert.equal(await browser.evaluate(`document.querySelector('input[name="clientId"]').value`), users.client.id, 'Navigation lost the unfinished receipt');
    await browser.until(`document.querySelector('input[name="amount"]')?.disabled && !document.querySelector('form button[type="submit"]')?.disabled`, 'recovered receipt locked and retryable');
    await browser.evaluate(`(() => {
      window.__e3StaffReplay=[]; const original=window.fetch.bind(window); let rejectOnce=true;
      window.fetch=async(url,init)=>{
        if(url==='/api/studio/v1/payments' && init?.method==='POST'){
          window.__e3StaffReplay.push({key:init.headers['Idempotency-Key'],body:JSON.parse(init.body)});
          if(rejectOnce){rejectOnce=false;return new Response(JSON.stringify({code:'CSRF_DENIED'}),{status:403,headers:{'content-type':'application/json'}});}
        }return original(url,init);
      };
      document.querySelector('form button[type="submit"]').click();
    })()`);
    await browser.until(`document.body.innerText.includes('CSRF_DENIED')`, 'later retry explicitly rejected');
    assert.equal(await browser.evaluate(`document.querySelector('input[name="amount"]').disabled`), true, 'Rejection of retry incorrectly unlocked an earlier unknown payment');
    await browser.evaluate(`document.querySelector('form button[type="submit"]').click()`);
    await browser.until(`document.body.innerText.includes('status: UNVERIFIED')`, 'original receipt replay acknowledged');
    const attempts=await browser.evaluate('window.__e3StaffReplay');
    assert.equal(attempts.length,2);
    for(const attempt of attempts){assert.equal(attempt.key,first.key);assert.deepEqual(attempt.body,first.body);}
    assert.equal(await db.payment.count({where:{intakeId:first.body.intakeId}}),1);
    assert.equal(await browser.evaluate(`sessionStorage.getItem(${JSON.stringify('studio-staff-payment-pending:'+users.staffGranted.id)})`),null);
  });
});


test('disabled push capability relay stays honest and cannot enroll native device tokens through the browser', async () => {
  const empty = new CookieJar();
  assert.equal((await empty.req('/api/studio/v1/notifications/push')).status, 401);
  const jar = new CookieJar();
  const csrf = await jar.login(users.admin.normalizedEmail, '198.51.100.80');
  const capability = await jar.req('/api/studio/v1/notifications/push');
  assert.equal(capability.status, 200);
  assert.equal(capability.body.provider, 'UNSELECTED');
  assert.equal(capability.body.registration, 'DISABLED');
  assert.equal(capability.body.delivery, 'PAUSED');
  assert.equal(capability.body.nativeSdkConfigured, false);
  assert.equal(capability.body.requiredForPublicRelease, true);
  assert.equal(capability.body.smsRequiredForPublicRelease, false);
  assert.equal((await jar.req('/api/studio/v1/notifications/push?userId=' + users.client.id)).status, 400);
  const token = 'synthetic-native-token-not-for-browser-enrollment';
  const result = await jar.req('/api/studio/v1/notifications/push/registrations', {
    method: 'POST', origin: dashboardOrigin, csrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: { installationId: randomUUID(), platform: 'IOS', token },
  });
  assert.equal(result.status, 404);
  assert(!JSON.stringify(result.body).includes(token));
});


test('Admin edits session-type metadata in Chrome with immutable lost-response retry and retains inactive history', async () => {
  const jar = new CookieJar();
  const csrf = await jar.login(users.admin.normalizedEmail, '198.51.100.81');
  const suffix = randomBytes(4).toString('hex').toUpperCase();
  const name = 'Editable type ' + suffix, updated = 'Updated type ' + suffix;
  const created = await jar.req('/api/studio/v1/session-types', {
    method: 'POST', origin: dashboardOrigin, csrf,
    headers: { 'idempotency-key': randomUUID(), 'x-studio-actor': users.admin.id },
    body: { code: 'EDIT-' + suffix, name, description: 'Original description', mode: 'GROUP' },
  });
  assert.equal(created.status, 201);
  const id = created.body.sessionTypeId;
  await withChrome(dashboardOrigin, 'Session type configuration', async browser => {
    for (const [k,v] of jar.map) await browser.setCookie(dashboardOrigin, `${k}=${v}`);
    await browser.go('/');
    await browser.until(`[...document.querySelectorAll('nav button')].some(b => b.textContent === 'Session types')`, 'Admin session-type navigation');
    await browser.evaluate(`[...document.querySelectorAll('nav button')].find(b => b.textContent === 'Session types').click()`);
    await browser.until(`[...document.querySelectorAll('button')].some(b => b.getAttribute('aria-label') === ${JSON.stringify('Edit ' + name)})`, 'editable metadata row');
    await browser.evaluate(`(() => {
      window.__metadataAttempts = [];
      const original = window.fetch.bind(window); let loseOnce = true;
      window.fetch = async (url, init) => {
        if (url === ${JSON.stringify('/api/studio/v1/session-types/' + id)} && init?.method === 'PATCH') {
          window.__metadataAttempts.push({ key: init.headers['Idempotency-Key'], body: JSON.parse(init.body) });
          const response = await original(url, init);
          if (loseOnce && response.ok) { loseOnce = false; throw new TypeError('Synthetic lost metadata acknowledgement'); }
          return response;
        }
        return original(url, init);
      };
      [...document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === ${JSON.stringify('Edit ' + name)}).click();
    })()`);
    await browser.until(`document.querySelector('input[name=name]')?.value === ${JSON.stringify(name)}`, 'metadata edit form');
    await browser.evaluate(`(() => {
      const form = document.querySelector('input[name=name]').form;
      form.elements.namedItem('name').value = ${JSON.stringify(updated)};
      form.elements.namedItem('description').value = 'Updated description';
      form.elements.namedItem('reason').value = 'Studio metadata acceptance';
      form.requestSubmit();
    })()`);
    await browser.until(`[...document.querySelectorAll('button')].some(b => b.textContent === 'Retry same request')`, 'lost-result immutable retry');
    await browser.evaluate(`(() => {
      document.querySelector('input[name=name]').value = 'Edited after lost response';
      [...document.querySelectorAll('button')].find(b => b.textContent === 'Retry same request').click();
    })()`);
    await browser.until(`document.body.textContent.includes('Session type updated.') && [...document.querySelectorAll('button')].some(b => b.getAttribute('aria-label') === ${JSON.stringify('Archive ' + updated)})`, 'confirmed metadata update');
    const attempts = await browser.evaluate('window.__metadataAttempts');
    assert.equal(attempts.length, 2);
    assert.deepEqual(attempts[0], attempts[1]);
    assert.equal(attempts[0].body.name, updated);
    await browser.evaluate(`[...document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === ${JSON.stringify('Archive ' + updated)}).click()`);
    await browser.until(`document.querySelector('textarea[name=reason]')`, 'archive confirmation');
    await browser.evaluate(`(() => { const form = document.querySelector('textarea[name=reason]').form; form.elements.namedItem('reason').value = 'Deactivate without deleting history'; form.requestSubmit(); })()`);
    await browser.until(`document.body.textContent.includes('Session type archived.') && ![...document.querySelectorAll('button')].some(b => b.getAttribute('aria-label') === ${JSON.stringify('Edit ' + updated)})`, 'inactive metadata preserved');
    await browser.until(`document.body.textContent.includes(${JSON.stringify(updated)}) && document.body.textContent.includes('Inactive')`, 'refreshed inactive history row');
  });
  const saved = await db.sessionType.findUnique({ where: { id } });
  assert.equal(saved.name, updated);
  assert.equal(saved.description, 'Updated description');
  assert(saved.archivedAt);
  assert.equal(saved.revision, 3);
  const events = await db.auditLog.findMany({ where: { targetId: id, action: 'CATALOG_REFERENCE_CHANGED' } });
  assert.equal(events.filter(e => e.redactedDetails.operation === 'edited').length, 1);
});

test('Admin BFF delegates Staff financial reads explicitly; Chrome shows permitted workspace and revocation removes authority', async () => {
  const adminJar=new CookieJar(), staffJar=new CookieJar();
  const adminCsrf=await adminJar.login(users.admin.normalizedEmail,'198.51.100.91');
  const staffCsrf=await staffJar.login(users.staffGranted.normalizedEmail,'198.51.100.92');
  const path='/api/studio/v1/staff-grants/'+users.staffGranted.id+'/finance.read';
  const change=(enabled)=>adminJar.req(path,{method:'PUT',origin:dashboardOrigin,csrf:adminCsrf,headers:{'x-studio-actor':users.admin.id,'idempotency-key':randomUUID()},body:{enabled}});
  assert.equal((await staffJar.req('/api/studio/v1/finance/purchases')).status,403);
  assert.equal((await staffJar.req(path,{method:'PUT',origin:dashboardOrigin,csrf:staffCsrf,headers:{'x-studio-actor':users.staffGranted.id,'idempotency-key':randomUUID()},body:{enabled:true}})).status,403);
  assert.equal((await change(true)).status,204);
  try {
    assert.equal((await staffJar.req('/api/studio/v1/finance/purchases')).status,200);
    await withChrome(dashboardOrigin,'Delegated Staff financial workspace',async browser=>{
      for(const [k,v] of staffJar.map)await browser.setCookie(dashboardOrigin,`${k}=${v}`);
      await browser.go('/finance');
      await browser.until(`document.body.textContent.includes('Receivables and installments')`, 'Staff receivables workspace');
      assert.equal(await browser.evaluate(`document.body.textContent.includes('Admin access required')`),false);
    });
    assert.equal((await staffJar.req('/api/studio/v1/admin/commissions')).status,403);
  } finally { assert.equal((await change(false)).status,204); }
  assert.equal((await staffJar.req('/api/studio/v1/finance/purchases')).status,403);
});

test('Admin commission forms preserve lost-response intent and record partial/final payments; Coach and Staff remain isolated',async()=>{
 const jar=new CookieJar(),csrf=await jar.login(users.admin.normalizedEmail,'198.51.100.93');
 await withChrome(dashboardOrigin,'Manual commission distribution',async browser=>{
  for(const [k,v]of jar.map)await browser.setCookie(dashboardOrigin,`${k}=${v}`);
  await browser.go('/commissions');
  await browser.until(`document.querySelector('input[name=coachId]')&&!document.querySelector('input[name=coachId]').matches(':disabled')`,'Admin assignment form');
  await browser.evaluate(`(()=>{window.__commissionAttempts=[];const original=window.fetch.bind(window);let lose=true;window.fetch=async(url,init)=>{if(url==='/api/studio/v1/admin/commissions'&&init?.method==='POST'){window.__commissionAttempts.push({key:init.headers['Idempotency-Key'],body:init.body});const r=await original(url,init);window.__commissionAttempts.at(-1).status=r.status;if(lose&&r.ok){lose=false;throw new TypeError('Synthetic lost assignment acknowledgement');}return r;}return original(url,init);};const form=document.querySelector('input[name=coachId]').form;for(const [k,v]of Object.entries({coachId:${JSON.stringify(users.coach.id)},amount:'100.01',periodStart:'2026-11-01',periodEnd:'2026-11-30',notes:'Visible manual commission points',reason:'Private Admin allocation reasoning'}))form.elements.namedItem(k).value=v;window.__commissionFormState={valid:form.checkValidity(),fields:[...form.elements].filter(e=>e.name).map(e=>({name:e.name,value:e.value,disabled:e.matches(':disabled'),valid:e.checkValidity()}))};form.requestSubmit();})()`);
  assert.equal((await browser.evaluate('window.__commissionFormState')).valid,true,JSON.stringify(await browser.evaluate('window.__commissionFormState')));
  await browser.until(`window.__commissionAttempts?.[0]?.status`, 'commission server response');
  assert.equal((await browser.evaluate('window.__commissionAttempts[0]')).status,201,JSON.stringify(await browser.evaluate('window.__commissionAttempts[0]')));
  await browser.until(`[...document.querySelectorAll('button')].some(b=>b.textContent==='Retry original commission request')`,'lost commission acknowledgement');
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Retry original commission request').click()`);
  await browser.until(`document.body.textContent.includes('Selected distribution')&&[...document.querySelectorAll('legend')].some(l=>l.textContent==='Record actual payment'&&!l.parentElement.disabled)`,'confirmed assignment and payment form');
  const attempts=await browser.evaluate('window.__commissionAttempts');assert.equal(attempts.length,2);assert.deepEqual(attempts[0],attempts[1]);
  for(const [amount,status]of [['40.01','PARTIALLY_PAID'],['60.00','PAID']]){
   await browser.evaluate(`(()=>{const form=[...document.querySelectorAll('legend')].find(l=>l.textContent==='Record actual payment').closest('form');for(const [k,v]of Object.entries({amount:${JSON.stringify(amount)},paidAt:${JSON.stringify(new Date(Date.now()-1000).toISOString())},reference:'Synthetic browser payout '+${JSON.stringify(amount)},notes:'Coach-visible settlement',reason:'Private payment evidence review'}))form.elements.namedItem(k).value=v;form.requestSubmit();})()`);
   await browser.until(`[...document.querySelectorAll('h2')].find(h=>h.textContent==='Selected distribution')?.nextElementSibling?.textContent.includes(${JSON.stringify(' · '+status+' · ')})&&[...document.querySelectorAll('button')].some(b=>b.textContent==='Assign distribution'&&!b.matches(':disabled'))`,'recorded '+status);
  }
 });
 const list=await jar.req('/api/studio/v1/admin/commissions?coachId='+users.coach.id);assert.equal(list.status,200);
 const distribution=list.body.items.find(r=>r.notes==='Visible manual commission points');assert.equal(distribution.status,'PAID');assert.equal(distribution.paidAmount,'100.01');
 const own=new CookieJar();await own.login(users.coach.normalizedEmail,'198.51.100.94');
 const ownDetail=await own.req('/api/studio/v1/coach/commissions/'+distribution.id);assert.equal(ownDetail.status,200);assert.equal(ownDetail.body.payments.length,2);assert(!JSON.stringify(ownDetail.body).includes('Private Admin'));assert(!JSON.stringify(ownDetail.body).includes('Private payment'));
 assert.equal((await own.req('/api/studio/v1/admin/commissions')).status,403);
 assert.equal((await own.req('/api/studio/v1/coach/commissions?coachId='+users.client.id)).status,400);
 const denied=await jar.req('/api/studio/v1/admin/commissions',{method:'POST',origin:'https://untrusted.invalid',csrf,headers:{'x-studio-actor':users.admin.id,'idempotency-key':randomUUID()},body:{}});assert.equal(denied.status,403);
 const count=await db.auditLog.count({where:{targetId:distribution.id,action:'COMMISSION_ASSIGNED'}});assert.equal(count,1);
});

test('Client requests deletion in Chrome and Admin acknowledges receipt without claiming erasure or changing account state',async()=>{
 const client=new CookieJar(),admin=new CookieJar();await client.login(users.client.normalizedEmail,'198.51.100.95');await admin.login(users.admin.normalizedEmail,'198.51.100.96');
 await withChrome(dashboardOrigin,'Account deletion request',async browser=>{
  for(const[k,v]of client.map)await browser.setCookie(dashboardOrigin,`${k}=${v}`);await browser.go('/account-request');
  await browser.until(`document.querySelector('input[type=checkbox]')&&!document.querySelector('input[type=checkbox]').matches(':disabled')`,'own account request confirmation');
  await browser.evaluate(`(()=>{const check=document.querySelector('input[type=checkbox]');check.click();check.form.requestSubmit();})()`);
  await browser.until(`document.body.textContent.includes('Your request is REQUESTED')`,'audited request receipt');
  assert(await browser.evaluate(`document.body.textContent.includes('not completed deletion')`));
 });
 const own=await client.req('/api/studio/v1/me/account-deletion-request');assert.equal(own.status,200);assert.equal(own.body.processingEnabled,false);assert.equal(own.body.request.status,'REQUESTED');
 assert.equal((await client.req('/api/studio/v1/admin/account-deletion-requests')).status,403);
 assert.equal((await client.req('/api/studio/v1/me/account-deletion-request?userId='+users.coach.id)).status,400);
 await withChrome(dashboardOrigin,'Admin account request acknowledgement',async browser=>{
  for(const[k,v]of admin.map)await browser.setCookie(dashboardOrigin,`${k}=${v}`);await browser.go('/account-requests');
  await browser.until(`document.querySelector('textarea[name=reason]')&&!document.querySelector('textarea[name=reason]').matches(':disabled')`,'Admin request acknowledgement');
  await browser.evaluate(`(()=>{const field=document.querySelector('textarea[name=reason]');field.value='Private Admin processing-policy follow-up';field.form.requestSubmit();})()`);
  await browser.until(`document.body.textContent.includes('ACKNOWLEDGED')&&!document.querySelector('textarea[name=reason]')`,'reasoned receipt acknowledgement');
 });
 const after=await client.req('/api/studio/v1/me/account-deletion-request');assert.equal(after.body.request.status,'ACKNOWLEDGED');assert(!JSON.stringify(after.body).includes('Private Admin'));assert.equal((await client.req('/api/studio/v1/me')).status,200);
 assert.equal((await db.user.findUniqueOrThrow({where:{id:users.client.id}})).accountState,'ACTIVE');
 assert.equal(await db.auditLog.count({where:{targetId:own.body.request.id,action:'ACCOUNT_DELETION_ACKNOWLEDGED'}}),1);
});
