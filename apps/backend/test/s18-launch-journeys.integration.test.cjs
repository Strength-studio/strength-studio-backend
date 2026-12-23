const { before, after, afterEach, test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { smtpText } = require('./smtp-message.cjs');
const { randomBytes, randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { startApp } = require('../dist/app.js');
const { loadConfig } = require('../dist/platform/config.js');
const { Sessions } = require('../dist/identity/session.service.js');
const { hashPassword } = require('../dist/identity/password.js');
const { riyadhDate } = require('../dist/platform/riyadh-calendar.js');
const {
  DeliveryWorkerService,
} = require('../dist/platform/delivery-worker.service.js');

const dbName = 'studio_s18_launch_test_' + randomBytes(6).toString('hex');
const password = 's18 production launch passphrase';
const deliveryKeyHex = randomBytes(32).toString('hex');

let owner, db, urls, users, activeApp, smtpServer;

function startMockSmtpServer() {
  const received = [];
  const faults = { recipient: null, rejectData: 0, dropAck: 0, holdData: false, release: null, held: false };
  const server = net.createServer((socket) => {
    socket.setEncoding('utf8');
    let buffer = '';
    let inData = false;
    let current = { from: null, to: [], data: '' };

    socket.write('220 s18-mock-smtp.local ESMTP Ready\r\n');

    socket.on('data', (chunk) => {
      buffer += chunk;
      while (true) {
        if (inData) {
          const endIdx = buffer.indexOf('\r\n.\r\n');
          if (endIdx === -1) break;
          current.data = buffer.slice(0, endIdx);
          buffer = buffer.slice(endIdx + 5);
          inData = false;
          if (faults.rejectData > 0 && current.to.includes(`<${faults.recipient}>`)) {
            faults.rejectData--; socket.write('451 4.3.0 Retry later\r\n');
          } else {
            received.push(current);
            if (faults.dropAck > 0 && current.to.includes(`<${faults.recipient}>`)) { faults.dropAck--; socket.destroy(); }
            else if (faults.holdData) { faults.held = true; faults.release = () => socket.write('250 2.0.0 OK queued\r\n'); }
            else socket.write('250 2.0.0 OK queued\r\n');
          }
          current = { from: null, to: [], data: '' };
          continue;
        }
        const lineEnd = buffer.indexOf('\r\n');
        if (lineEnd === -1) break;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const upper = line.toUpperCase();

        if (upper.startsWith('EHLO ')) {
          socket.write('250-s18-mock-smtp.local\r\n250-AUTH PLAIN LOGIN\r\n250 SIZE 10485760\r\n');
        } else if (upper.startsWith('AUTH PLAIN ')) {
          socket.write('235 2.7.0 OK\r\n');
        } else if (upper.startsWith('MAIL FROM:')) {
          current.from = line.slice(10).trim();
          socket.write('250 2.1.0 OK\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          current.to.push(line.slice(8).trim());
          socket.write('250 2.1.5 OK\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          socket.write('354 Start mail input\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else {
          socket.write('500 Unknown command\r\n');
        }
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        port: server.address().port,
        received, faults,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

function tokenFromSmtpBody(data) {
  const match = smtpText(data).match(/https:\/\/[^\s]+#token=([A-Za-z0-9._~-]+)/);
  return match ? match[1] : null;
}

async function waitFor(predicate, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await predicate();
    if (val) return val;
    await new Promise((r) => setTimeout(r, 40));
  }
  return null;
}

async function req(base, path, { method, body, token, key } = {}) {
  const actualMethod = method ?? (body === undefined ? 'GET' : 'POST');
  const response = await fetch(base + path, {
    method: actualMethod,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body === undefined
        ? {}
        : {
            'Content-Type': 'application/json',
            ...(key ? { 'Idempotency-Key': key } : {}),
          }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: response.status,
    body: response.status === 204 ? null : await response.json(),
  };
}

async function ok(expected, base, path, options) {
  const res = await req(base, path, options);
  assert.equal(res.status, expected, `${path} -> ${JSON.stringify(res)}`);
  return res.body;
}

before(async () => {
  const api = new URL(process.env.DATABASE_URL);
  const migration = new URL(process.env.MIGRATION_DATABASE_URL);
  for (const u of [api, migration]) {
    assert(['127.0.0.1', 'localhost'].includes(u.hostname));
    assert.equal(u.pathname, '/strength_studio');
  }

  const control = new URL(migration);
  control.pathname = '/postgres';
  owner = new PrismaClient({ datasourceUrl: control.href });
  await owner.$executeRawUnsafe(
    `CREATE DATABASE "${dbName}" TEMPLATE "strength_studio"`,
  );
  api.pathname = migration.pathname = '/' + dbName;
  urls = { api, migration };
  require('./migrate-clone.cjs')(api, migration);

  db = new PrismaClient({ datasourceUrl: migration.href });
  const passwordHash = await hashPassword(password);
  users = {};
  for (const role of ['ADMIN', 'STAFF', 'COACH', 'COACH2', 'CLIENT', 'CLIENT2']) {
    const actualRole =
      role === 'COACH2' ? 'COACH' : role === 'CLIENT2' ? 'CLIENT' : role;
    users[role] = await db.user.create({
      data: {
        role: actualRole,
        accountState: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash,
        normalizedEmail: `${role.toLowerCase()}-${randomUUID()}@launch.example`,
        ...(actualRole === 'CLIENT'
          ? { client: { create: { displayName: 'Launch ' + role } } }
          : {}),
        ...(actualRole === 'COACH'
          ? { coach: { create: { displayName: 'Coach ' + role } } }
          : {}),
      },
    });
  }

  // Grant Staff only CLIENT_MANAGE and PAYMENT_RECORD (least-privilege test)
  await db.staffGrant.createMany({
    data: [
      { staffUserId: users.STAFF.id, permission: 'CLIENT_MANAGE', changedById: users.ADMIN.id },
      { staffUserId: users.STAFF.id, permission: 'PAYMENT_RECORD', changedById: users.ADMIN.id },
    ],
  });

  smtpServer = await startMockSmtpServer();
});

afterEach(async () => {
  if (activeApp) {
    await activeApp.close();
    activeApp = null;
  }
});

after(async () => {
  await smtpServer?.close();
  await db?.$disconnect();
  if (owner) {
    await owner.$executeRawUnsafe(`DROP DATABASE "${dbName}" WITH (FORCE)`);
  }
  await owner?.$disconnect();
});

async function bootProduction({ workers = true } = {}) {
  const cfg = {
    ...loadConfig({
      ...process.env,
      NODE_ENV: 'production',
      APP_ENV: 'production',
      DATABASE_URL: urls.api.href,
      DASHBOARD_ORIGIN: 'https://studio.example.com',
      ONBOARDING_DELIVERY_KEY: deliveryKeyHex,
      TRUSTED_PROXIES: '172.29.0.10/32,172.29.0.20/32',
      PRODUCTION_ATTENDANCE_ENABLED: 'true',
      PRODUCTION_NOTIFICATIONS_ENABLED: 'true',
      PRODUCTION_WORKERS_ENABLED: String(workers),
      PRODUCTION_WORKER_INTERVAL_MS: '100',
      PRODUCTION_WORKER_BATCH_SIZE: '25',
      PRODUCTION_WORKER_CONCURRENCY: '2',
      PRODUCTION_BACKUP_VERIFIED_AT: '2026-12-04T08:00:00Z',
      PRODUCTION_DEPLOYMENT_AUTHORIZED: 'true',
      EMAIL_TRANSPORT: 'smtp',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtpServer.port),
      SMTP_SECURE: 'false',
      SMTP_ALLOW_INSECURE_LOCAL: 'true',
      SMTP_USER: 'mailer',
      SMTP_PASS: 'launch-smtp-secret',
      EMAIL_FROM: 'Strength Studio <no-reply@studio.example.com>',
      SMTP_LOG_EVENTS: 'false',
    }),
    host: '127.0.0.1',
    port: 0,
  };
  activeApp = await startApp(cfg);
  const base = (await activeApp.getUrl()) + '/api/v1';
  const sessions = activeApp.get(Sessions);
  const tokens = {};
  for (const [role, user] of Object.entries(users)) {
    tokens[role] = (
      await sessions.login(user.normalizedEmail, password)
    ).accessToken;
  }
  return { app: activeApp, base, tokens };
}

test('S18 E2E Production Launch Journeys (1-12): onboarding, SMTP, packages, finance, attendance, lifecycle, RBAC & ops readiness', async () => {
  const { app, base, tokens } = await bootProduction();
  const worker = app.get(DeliveryWorkerService);
  assert.equal(worker.snapshot().running, true);

  // --- Journey 12a: Operations Readiness in APP_ENV=production ---
  const readiness = await ok(200, base, '/operations/readiness', {
    token: tokens.ADMIN,
  });
  assert.equal(readiness.attendanceCapture, 'ENABLED');
  assert.equal(readiness.notificationDispatch, 'ENABLED');
  assert.equal(readiness.externalEmail, 'SMTP_CONFIGURED');
  assert.equal(readiness.backup.status, 'OPERATOR_REPORTED');
  assert.equal(readiness.backup.operatorReportedRestoreAt, '2026-12-04T08:00:00.000Z');
  assert.equal(readiness.deployment, 'OPERATOR_AUTHORIZED');
  assert.equal(readiness.backup.lastVerifiedProductionRestore, null);
  assert.equal(readiness.worker.running, true);
  assert.match(readiness.operationalEvidence, /do not prove/);

  // --- Journey 1 & 2: Self-Registration, Email Verification & Account Recovery via Live SMTP ---
  const policy = await ok(200, base, '/studio-settings/onboarding', {
    token: tokens.ADMIN,
  });
  await ok(200, base, '/studio-settings/onboarding', {
    method: 'PUT',
    token: tokens.ADMIN,
    key: randomUUID(),
    body: {
      expectedPolicyId: policy.policyId,
      registrationEnabled: true,
      reason: 'S18 launch verification',
    },
  });

  const regEmail = `newmember-${randomUUID()}@client.example`;
  await ok(202, base, '/auth/register', {
    body: { email: regEmail, displayName: 'New Launch Member' },
  });
  const regMsg = await waitFor(() =>
    smtpServer.received.find((m) => m.to.includes(`<${regEmail}>`)),
  );
  assert(regMsg, 'Expected SMTP verification email for self-registration');
  const regToken = tokenFromSmtpBody(regMsg.data);
  assert(regToken, 'Expected verification token in SMTP email body');

  const verified = await ok(200, base, '/auth/verify-email', {
    body: { token: regToken },
  });
  await ok(204, base, '/auth/setup-password', {
    body: { token: verified.token, password },
  });
  const regLogin = await ok(200, base, '/auth/login', {
    body: { email: regEmail, password },
  });
  assert(regLogin.accessToken);

  // Password recovery via live SMTP
  const beforeCount = smtpServer.received.length;
  await ok(202, base, '/auth/request-password-reset', {
    body: { email: regEmail },
  });
  const recMsg = await waitFor(() =>
    smtpServer.received
      .slice(beforeCount)
      .find((m) => m.to.includes(`<${regEmail}>`)),
  );
  assert(recMsg, 'Expected SMTP recovery email');
  const recToken = tokenFromSmtpBody(recMsg.data);
  assert(recToken);
  const newPass = 's18 recovered passphrase 2026';
  await ok(204, base, '/auth/reset-password', {
    body: { token: recToken, password: newPass },
  });
  assert.equal((await req(base, '/me', { token: regLogin.accessToken })).status, 401);
  const recoveredLogin = await ok(200, base, '/auth/login', {
    body: { email: regEmail, password: newPass },
  });
  assert(recoveredLogin.accessToken);

  // --- Journey 3 & 4: Session & Time Packages, Installments, Payments & Admin-Only Activation ---
  const { sessionTypeId } = await ok(201, base, '/session-types', {
    token: tokens.ADMIN, key: randomUUID(), body: {
      code: 'S18-PT-' + randomUUID().slice(0, 8).toUpperCase(), name: 'Personal Training', mode: 'INDIVIDUAL',
    },
  });
  const sessionType = { id: sessionTypeId };
  async function publish(kind, price, allowance) {
    const { packageId } = await ok(201, base, '/packages', { token: tokens.ADMIN, key: randomUUID(), body: {
      code: 'S18-' + randomUUID().slice(0, 8).toUpperCase(), name: 'Launch ' + kind,
      description: 'Synthetic launch package', price, kind, validityDays: 30,
      sessionAllowance: allowance, sessionTypeIds: [sessionType.id],
    } });
    const { items: [draft] } = await ok(200, base, `/packages/${packageId}/management`, { token: tokens.ADMIN });
    await ok(204, base, `/packages/${packageId}/versions/${draft.id}/publish`, {
      token: tokens.ADMIN, key: randomUUID(), body: { expectedDraftRevision: draft.draftRevision, expectedCurrentVersionId: null },
    });
    return { id: draft.id, packageId };
  }
  const sessionVersion = await publish('SESSION', '1500.00', 3);
  const timeVersion = await publish('TIME', '1200.00', null);
  async function purchase(clientId, version) {
    const intent = { token: tokens.ADMIN, key: randomUUID(), body: {
      clientId, packageId: version.packageId, packageVersionId: version.id, agreementMethod: 'SIGNED_AGREEMENT',
      agreementEvidence: 'Synthetic signed agreement S18', purpose: 'Launch journey acceptance',
    } };
    const result = await ok(201, base, '/purchases/positive-price', intent);
    assert.deepEqual(await ok(201, base, '/purchases/positive-price', intent), result);
    assert.equal(await db.purchase.count({ where: { id: result.purchaseId } }), 1);
    return { id: result.purchaseId };
  }
  const sessionPurchase = await purchase(users.CLIENT.id, sessionVersion);

  // Record 2-installment schedule (750.00 + 750.00)
  const today = riyadhDate(new Date());
  const nextMonth = riyadhDate(new Date(Date.now() + 20 * 86400_000));
  const createdPlan = await ok(
    201,
    base,
    `/finance/purchases/${sessionPurchase.id}/installments`,
    {
      token: tokens.ADMIN,
      key: randomUUID(),
      body: {
        installments: [
          { amount: '750.00', dueOn: today },
          { amount: '750.00', dueOn: nextMonth },
        ],
        agreementEvidence: 'Signed 2-part installment plan',
      },
    },
  );
  const plan = await ok(200, base, `/finance/purchases/${sessionPurchase.id}`, { token: tokens.ADMIN });
  assert.equal(plan.installments.length, 2);
  assert(createdPlan.id);
  assert.deepEqual(plan.installments.map(i => i.scheduledAmount), ['750.00','750.00']);

  // Journey 9: Staff with PAYMENT_RECORD can record payment, but CANNOT verify/allocate/activate
  const pay1 = await ok(201, base, '/payments', {
    token: tokens.STAFF,
    key: randomUUID(),
    body: {
      clientId: users.CLIENT.id,
      intakeId: randomUUID(),
      amount: '900.00',
      currency: 'SAR',
      method: 'MADA',
      receivedAt: new Date().toISOString(),
      reference: 'MADA-S18-001',
    },
  });
  assert.equal(
    (await req(base, `/payments/${pay1.paymentId}/verify`, { token: tokens.STAFF, key: randomUUID(), body: {} })).status,
    403,
  );
  assert.equal(
    (await req(base, `/purchases/${sessionPurchase.id}/activate-membership`, { token: tokens.STAFF, key: randomUUID(), body: {} })).status,
    403,
  );
  assert.equal(
    (await req(base, `/purchases/${sessionPurchase.id}/activate-membership`, { token: tokens.COACH, key: randomUUID(), body: {} })).status,
    403,
  );
  assert.equal(
    (await req(base, `/purchases/${sessionPurchase.id}/activate-membership`, { token: tokens.CLIENT, key: randomUUID(), body: {} })).status,
    403,
  );

  // Admin verifies, authorizes, allocates 750.00 to installment 1, and activates membership
  await ok(200, base, `/payments/${pay1.paymentId}/verify`, {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: {},
  });
  await ok(200, base, `/payments/${pay1.paymentId}/authorize`, {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: { evidenceExceptionReason: 'POS Mada receipt matched' },
  });
  await ok(201, base, `/payments/${pay1.paymentId}/allocations`, {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: {
      purchaseId: sessionPurchase.id,
      installmentId: plan.installments[0].id,
      amount: '750.00',
    },
  });
  await ok(200, base, `/purchases/${sessionPurchase.id}/activate-membership`, {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: {
      override: true,
      overrideReason: 'First installment settled; second installment scheduled',
    },
  });
  const membership = await db.membership.findUniqueOrThrow({
    where: { purchaseId: sessionPurchase.id },
  });

  // Journey 4: Time-based package activation has no session ledger balance
  const timePurchase = await purchase(users.CLIENT2.id, timeVersion);
  await ok(200, base, `/purchases/${timePurchase.id}/activate-membership`, {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: { override: true, overrideReason: 'Time package verification' },
  });
  const timeMembership = await db.membership.findUniqueOrThrow({
    where: { purchaseId: timePurchase.id },
  });
  const timeEnt = await ok(
    200,
    base,
    `/entitlements/memberships/${timeMembership.id}`,
    { token: tokens.CLIENT2 },
  );
  assert.equal(timeEnt.balance, null);

  // --- Journey 5: Admin Coach Assignment & Coach Client Isolation ---
  await ok(201, base, '/coach-assignments', {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: {
      clientId: users.CLIENT.id,
      coachId: users.COACH.id,
      reason: 'Primary strength coach',
    },
  });
  const coach1Clients = await ok(200, base, '/coach-assignments', {
    token: tokens.COACH,
  });
  const coach2Clients = await ok(200, base, '/coach-assignments', {
    token: tokens.COACH2,
  });
  assert(coach1Clients.items.some((c) => c.clientId === users.CLIENT.id));
  assert(!coach2Clients.items.some((c) => c.clientId === users.CLIENT.id));

  // --- Journey 12b (setup): Enable SMTP notifications for CLIENT before booking approval ---
  await ok(204, base, '/notifications/preferences', {
    method: 'POST',
    token: tokens.CLIENT,
    key: randomUUID(),
    body: { locale: 'en', emailEnabled: true },
  });
  const prefs = await ok(200, base, '/notifications/preferences', {
    token: tokens.CLIENT,
  });
  assert.equal(prefs.emailDelivery, 'SMTP');
  assert.equal(prefs.emailEnabled, true);

  // --- Journey 6: Booking, Attendance Submission, Admin Verification & Entitlement Deduction ---
  const futureStart = new Date(Date.now() + 3600_000);
  await ok(204, base, `/scheduling/settings/${sessionType.id}`, {
    token: tokens.ADMIN, key: randomUUID(), method: 'PATCH',
    body: { durationMinutes: 30, bufferMinutes: 0, groupCapacity: null },
  });
  const { sessionId } = await ok(201, base, '/scheduling/sessions', {
    token: tokens.ADMIN, key: randomUUID(), body: { sessionTypeId: sessionType.id, coachId: users.COACH.id, startsAt: futureStart.toISOString() },
  });
  const scheduled = await db.scheduledSession.findUniqueOrThrow({ where: { id: sessionId } });
  const booking = await ok(201, base, '/bookings', {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: {
      clientId: users.CLIENT.id,
      membershipId: membership.id,
      scheduledSessionId: scheduled.id,
    },
  });
  await ok(204, base, `/bookings/${booking.bookingId}/approve`, {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: {},
  });

  // Backdate activation and session start so attendance capture window is open
  const pastAct = new Date(Date.now() - 3 * 86400_000);
  await db.membership.update({
    where: { id: membership.id },
    data: {
      activatedAt: pastAct,
      validFrom: new Date(riyadhDate(pastAct) + 'T00:00:00Z'),
    },
  });
  const pastStart = new Date(Date.now() - 3600_000);
  await db.scheduledSession.update({
    where: { id: scheduled.id },
    data: {
      startsAt: pastStart,
      endsAt: new Date(pastStart.valueOf() + 1800_000),
    },
  });

  await ok(201,base,'/attendance-policy/configuration',{token:tokens.ADMIN,key:randomUUID(),body:{policy:{...require('../dist/attendance-policy/rules.js').defaultPolicy,minimumMinutes:{[sessionType.id]:20}},reason:'Approved attendance policy'}});
  // Coach submits the approved completed outcome in APP_ENV=production
  await ok(204, base, `/attendance/sessions/${scheduled.id}/submit`, {
    token: tokens.COACH,
    key: randomUUID(),
    body: {
      expectedScheduleRevision: scheduled.revision,
      entries: [
        { bookingId: booking.bookingId, expectedRevision: 0, outcome:'COMPLETED',actualStart:pastStart.toISOString(),actualEnd:new Date(pastStart.valueOf()+1800_000).toISOString() },
      ],
    },
  });

  // Entitlement NOT deducted before Admin verification
  const entBefore = await ok(
    200,
    base,
    `/entitlements/memberships/${membership.id}`,
    { token: tokens.CLIENT },
  );
  assert.equal(entBefore.balance, 3);

  // Coach cannot verify attendance (Admin-only)
  const verifyPath = `/attendance/sessions/${scheduled.id}/participants/${booking.bookingId}/verify`;
  assert.equal(
    (
      await req(base, verifyPath, {
        token: tokens.COACH,
        key: randomUUID(),
        body: {
          expectedScheduleRevision: scheduled.revision,
          expectedRevision: 1,
          membershipId: membership.id,
        },
      })
    ).status,
    403,
  );

  // Admin verifies attendance -> entitlement deducts 3 -> 2
  await ok(204, base, verifyPath, {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: {
      expectedScheduleRevision: scheduled.revision,
      expectedRevision: 1,
      membershipId: membership.id,
    },
  });
  const entAfter = await ok(
    200,
    base,
    `/entitlements/memberships/${membership.id}`,
    { token: tokens.CLIENT },
  );
  assert.equal(entAfter.balance, 2);

  const { membership: lifecycle } = await ok(200, base, `/memberships/${membership.id}`, { token: tokens.ADMIN });

  // --- Journey 7: Membership Lifecycle (Suspend -> Resume -> Extend -> Terminate) ---
  await ok(200, base, `/memberships/${membership.id}/lifecycle/suspend`, {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: {
      expectedRevision: lifecycle.revision + 0,
      startsOn: today,
      resumeOn: null,
      reason: 'Client travel pause',
    },
  });
  await ok(200, base, `/memberships/${membership.id}/lifecycle/resume`, {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: { expectedRevision: lifecycle.revision + 1, reason: 'Client returned' },
  });
  const extendedDate = riyadhDate(new Date(Date.now() + 45 * 86400_000));
  await ok(200, base, `/memberships/${membership.id}/lifecycle/extend`, {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: {
      expectedRevision: lifecycle.revision + 2,
      validThrough: extendedDate,
      reason: 'Courtesy extension',
    },
  });
  await ok(200, base, `/memberships/${membership.id}/lifecycle/terminate`, {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: { expectedRevision: lifecycle.revision + 3, reason: 'Client relocated' },
  });

  // --- Journey 8: Financial Integrity (Unapplied Credit Conversion & Refund Decision) ---
  // Remaining unapplied on pay1 is 900.00 - 750.00 = 150.00 SAR
  await ok(201, base, `/finance/payments/${pay1.paymentId}/convert-credit`, {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: { amount: '50.00', reason: 'Store credit for future session' },
  });
  const refundReq = await ok(201, base, '/finance/refunds', {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: {
      paymentId: pay1.paymentId,
      bucket: 'UNAPPLIED',
      amount: '100.00',
      reason: 'Refund remaining overpayment',
    },
  });
  await ok(201, base, `/finance/refunds/${refundReq.refundId}/decision`, {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: {
      decision: 'APPROVED',
      amount: '100.00',
      reason: 'Approved overpayment refund',
    },
  });

  const terminated = await db.membership.findUniqueOrThrow({ where: { id: membership.id } });
  const terminatedView = await ok(200, base, `/memberships/${membership.id}`, { token: tokens.ADMIN });
  assert.equal(terminatedView.membership.status, 'TERMINATED');
  assert(terminated.terminatedAt);
  // Approval creates a hold; a separate execution claim and evidence-backed resolution record payout.
  await ok(201, base, `/finance/refunds/${refundReq.refundId}/execution`, { token: tokens.ADMIN, key: randomUUID(), body: { method: 'BANK_TRANSFER', reason: 'Synthetic external payout claim' } });
  const resolution = { token: tokens.ADMIN, key: randomUUID(), body: { state: 'PAID', actualAmount: '100.00', payoutAt: new Date().toISOString(), evidenceExceptionReason: 'Synthetic provider receipt reviewed', reason: 'Synthetic payout reconciled' } };
  await ok(201, base, `/finance/refunds/${refundReq.refundId}/resolution`, resolution);
  await ok(201, base, `/finance/refunds/${refundReq.refundId}/resolution`, resolution);
  const payouts = await db.financeEntry.findMany({ where: { refundId: refundReq.refundId, kind: 'REFUND_PAID' } });
  assert.equal(payouts.length, 1);assert.equal(payouts[0].amount.toFixed(2), '100.00');
  const funding = await ok(200, base, `/purchases/${sessionPurchase.id}/funding`, { token: tokens.ADMIN });
  assert.equal(funding.allocatedAmount, '750.00');assert.equal(funding.remainingAmount, '750.00');

  // --- Journey 10: Manual Commission Assignment, Partial/Final Payment and Coach Isolation ---
  for (const path of ['/finance/purchases', '/admin/commissions', '/operations/report']) {
    assert.equal(
      (await req(base, path, { token: tokens.COACH })).status,
      403,
      `Coach must receive 403 on ${path}`,
    );
  }
  assert.equal(
    (await req(base, '/admin/commissions', { token: tokens.STAFF })).status,
    403,
  );
  assert.equal(
    (await req(base, '/admin/commissions', { token: tokens.CLIENT })).status,
    403,
  );
  const commission=await ok(201,base,'/admin/commissions',{token:tokens.ADMIN,key:randomUUID(),body:{coachId:users.COACH.id,amount:'100.01',periodStart:today,periodEnd:today,notes:'Synthetic manual distribution points',reason:'Synthetic Admin determination'}});
  const ownCommission=await ok(200,base,'/coach/commissions/'+commission.distributionId,{token:tokens.COACH});assert.equal(ownCommission.status,'PENDING');
  const commissionRoot='/admin/commissions/'+commission.distributionId+'/payments';
  const paymentBody=(expectedRevision,amount)=>({expectedRevision,amount,paidAt:new Date(Date.now()-1000).toISOString(),reference:'Synthetic commission settlement '+randomUUID(),notes:'Synthetic Coach-visible payment',reason:'Synthetic recorded payment'});
  await ok(201,base,commissionRoot,{token:tokens.ADMIN,key:randomUUID(),body:paymentBody(1,'40.01')});
  assert.equal((await ok(200,base,'/coach/commissions/'+commission.distributionId,{token:tokens.COACH})).status,'PARTIALLY_PAID');
  await ok(201,base,commissionRoot,{token:tokens.ADMIN,key:randomUUID(),body:paymentBody(2,'60.00')});
  const settledCommission=await ok(200,base,'/coach/commissions/'+commission.distributionId,{token:tokens.COACH});assert.equal(settledCommission.status,'PAID');assert.equal(settledCommission.payments.length,2);assert.equal(settledCommission.paidAmount,'100.01');
  const reviewed=await ok(200,base,'/admin/commissions/verified-attendance?coachId='+users.COACH.id,{token:tokens.ADMIN});assert.equal(reviewed.automaticCommission,false);assert(reviewed.items.some(v=>v.bookingId===booking.bookingId&&v.servedCoachId===users.COACH.id));

  // --- Journey 11: Client Cross-Tenant Isolation ---
  const client2FinanceRead = await req(
    base,
    `/finance/purchases/${sessionPurchase.id}`,
    { token: tokens.CLIENT2 },
  );
  assert(
    [403, 404].includes(client2FinanceRead.status),
    `Expected 403/404 for cross-tenant purchase read, got ${client2FinanceRead.status}`,
  );
  const client2EntRead = await req(
    base,
    `/entitlements/memberships/${membership.id}`,
    { token: tokens.CLIENT2 },
  );
  assert(
    [403, 404].includes(client2EntRead.status),
    `Expected 403/404 for cross-tenant entitlement read, got ${client2EntRead.status}`,
  );

  // --- Journey 12b: Verify SMTP Notification Delivery + Bounded Operations Export ---
  await worker.runOnce();
  const clientSmtpNotif = await waitFor(() =>
    smtpServer.received.find((m) =>
      m.to.includes(`<${users.CLIENT.normalizedEmail}>`),
    ),
  );
  assert(
    clientSmtpNotif,
    'Expected notification email to be delivered to Client via live SMTP',
  );
  const inbox = await ok(200, base, '/notifications?limit=25', {
    token: tokens.CLIENT,
  });
  assert(inbox.items.length > 0, 'Expected delivered in-app notifications for Client');

  const exported = await ok(201, base, '/operations/exports', {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: { type: 'REPORT', reason: 'S18 production readiness verification' },
  });
  assert(exported.exportId);
  const downloaded = await ok(
    200,
    base,
    `/operations/exports/${exported.exportId}`,
    { token: tokens.ADMIN },
  );
  assert.equal(downloaded.kind, 'REPORT');
  assert.equal(downloaded.content.currency, 'SAR');
});

test('S18 SMTP retries rejected and ambiguous deliveries with stable identity, consumes a proof once, and never reclaims accepted work',async()=>{
 const {app,base}=await bootProduction({workers:false});const worker=app.get(DeliveryWorkerService);
 for (const fault of ['rejectData','dropAck']) {
  const email='retry-'+randomUUID()+'@client.example';const before=smtpServer.received.length;smtpServer.faults[fault]=1;smtpServer.faults.recipient=email;
  await ok(202,base,'/auth/register',{body:{email,displayName:'Synthetic retry member'}});
  await worker.runOnce();
  const source=await db.onboardingDelivery.findFirstOrThrow({where:{challenge:{onboarding:{user:{normalizedEmail:email}}}}});
  assert.equal(source.acceptedAt,null);assert.equal(source.attempts,1);assert(source.ciphertext);assert(source.availableAt>new Date());
  await worker.runOnce();assert.equal((await db.onboardingDelivery.findUniqueOrThrow({where:{id:source.id}})).attempts,1);
  await db.onboardingDelivery.update({where:{id:source.id},data:{availableAt:new Date(Date.now()-1000)}});
  await worker.runOnce();const accepted=await db.onboardingDelivery.findUniqueOrThrow({where:{id:source.id}});assert(accepted.acceptedAt);assert.equal(accepted.ciphertext,null);assert.equal(accepted.attempts,2);
  const mails=smtpServer.received.slice(before).filter(m=>m.to.includes(`<${email}>`));assert.equal(mails.length,fault==='dropAck'?2:1);
  const ids=mails.map(m=>m.data.match(/Message-ID: <([^>]+)>/)[1]);assert(ids.every(id=>id===`${source.id}@studio.example.com`));
  const tokens=mails.map(m=>tokenFromSmtpBody(m.data));assert(tokens[0]);assert(tokens.every(t=>t===tokens[0]));
  await ok(200,base,'/auth/verify-email',{body:{token:tokens[0]}});await ok(400,base,'/auth/verify-email',{body:{token:tokens[0]}});
  await worker.runOnce();assert.equal(smtpServer.received.slice(before).filter(m=>m.to.includes(`<${email}>`)).length,mails.length);
 }
});

test('S18 shutdown drains accepted SMTP work and leaves the next unclaimed email for restart',async()=>{
 const {app,base}=await bootProduction({workers:false});const worker=app.get(DeliveryWorkerService);
 for (let n=0;n<2;n++)await ok(202,base,'/auth/register',{body:{email:'shutdown-'+randomUUID()+'@client.example',displayName:'Shutdown member'}});
 smtpServer.faults.holdData=true;smtpServer.faults.held=false;
 const tick=worker.runOnce();assert(await waitFor(()=>smtpServer.faults.held));let stopped=false;const stopping=worker.stop().then(()=>{stopped=true;});
 await new Promise(r=>setTimeout(r,30));assert.equal(stopped,false);
 smtpServer.faults.release();smtpServer.faults.holdData=false;await Promise.all([tick,stopping]);assert.equal(stopped,true);
 const remaining=await db.onboardingDelivery.count({where:{acceptedAt:null,failedAt:null,attempts:0}});assert(remaining>=1);assert.equal(worker.snapshot().stopping,true);
});
