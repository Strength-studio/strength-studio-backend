const { before, after, afterEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { PrismaClient } = require('@prisma/client');
const { startApp } = require('../dist/app.js');
const { loadConfig } = require('../dist/platform/config.js');
const { Sessions } = require('../dist/identity/session.service.js');
const { hashPassword } = require('../dist/identity/password.js');
const { riyadhDate } = require('../dist/platform/riyadh-calendar.js');
const { Notifications } = require('../dist/notifications/notification.service.js');
const { SandboxEmailTransport } = require('../dist/platform/sandbox-email.js');
const {
  DeliveryWorkerService,
} = require('../dist/platform/delivery-worker.service.js');

const dbName = 'studio_s17_c2_test_' + randomBytes(6).toString('hex');
const password = 'staging workflow passphrase';
const deliveryKeyHex = randomBytes(32).toString('hex');

let owner, db, urls, users, activeApp;
let sessionSeq = 0;

before(async () => {
  const api = new URL(process.env.DATABASE_URL);
  const migration = new URL(process.env.MIGRATION_DATABASE_URL);
  for (const u of [api, migration]) {
    assert(['127.0.0.1', 'localhost'].includes(u.hostname));
    assert.equal(u.pathname, '/strength_studio');
  }
  assert.equal(api.host, migration.host);
  assert.equal(api.username, 'studio_api');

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
  for (const role of ['ADMIN', 'COACH', 'COACH2', 'CLIENT', 'CLIENT2']) {
    const actualRole =
      role === 'COACH2' ? 'COACH' : role === 'CLIENT2' ? 'CLIENT' : role;
    users[role] = await db.user.create({
      data: {
        role: actualRole,
        accountState: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash,
        normalizedEmail: `${role.toLowerCase()}-${randomUUID()}@staging.example`,
        ...(actualRole === 'CLIENT'
          ? { client: { create: { displayName: 'Staging ' + role } } }
          : {}),
        ...(actualRole === 'COACH'
          ? { coach: { create: { displayName: role } } }
          : {}),
      },
    });
  }
});

afterEach(async () => {
  if (activeApp) {
    await activeApp.close();
    activeApp = null;
  }
});

after(async () => {
  await db?.$disconnect();
  if (owner) {
    await owner.$executeRawUnsafe(`DROP DATABASE "${dbName}" WITH (FORCE)`);
  }
  await owner?.$disconnect();
});

function stagingEnv(extra = {}) {
  return {
    ...process.env,
    NODE_ENV: 'test',
    APP_ENV: 'staging',
    DATABASE_URL: urls.api.href,
    DASHBOARD_ORIGIN: 'http://127.0.0.1:3001',
    ONBOARDING_DELIVERY_KEY: deliveryKeyHex,
    EMAIL_TRANSPORT: 'sandbox',
    STAGING_ATTENDANCE_ENABLED: 'true',
    STAGING_NOTIFICATIONS_ENABLED: 'true',
    STAGING_EMAIL_SANDBOX_MODE: 'memory',
    STAGING_WORKERS_ENABLED: 'true',
    STAGING_WORKER_INTERVAL_MS: '100',
    STAGING_WORKER_BATCH_SIZE: '25',
    STAGING_WORKER_CONCURRENCY: '2',
    ...extra,
  };
}

async function boot(env) {
  const cfg = { ...loadConfig(env), host: '127.0.0.1', port: 0 };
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
  const result = await req(base, path, options);
  assert.equal(result.status, expected, JSON.stringify(result));
  return result.body;
}

const tokenFromLink = (link) =>
  new URLSearchParams(new URL(link).hash.slice(1)).get('token');

async function waitFor(predicate, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  return null;
}

async function createAttendanceFixture(
  base,
  adminToken,
  clientId = users.CLIENT.id,
) {
  const type = await db.sessionType.create({
    data: {
      code: randomUUID().toUpperCase(),
      name: 'Staging Strength Session',
      mode: 'GROUP',
    },
  });
  const offer = await db.package.create({
    data: { code: randomUUID().toUpperCase() },
  });
  const version = await db.packageVersion.create({
    data: {
      packageId: offer.id,
      version: 1,
      name: 'Staging Session Pack',
      description: 'Staging integration package',
      price: '100.00',
      kind: 'SESSION',
      validityDays: 30,
      sessionAllowance: 2,
      eligibility: { create: { sessionTypeId: type.id } },
    },
  });
  await db.packageVersion.update({
    where: { id: version.id },
    data: { publishedAt: new Date(Date.now() - 86400_000) },
  });
  const [{ terms }] =
    await db.$queryRaw`SELECT purchase_terms_for_version(${version.id}::uuid) AS terms`;
  const purchase = await db.purchase.create({
    data: {
      clientId,
      packageVersionId: version.id,
      type: 'POSITIVE_PRICE',
      acceptedById: users.ADMIN.id,
      acceptedAt: new Date(Date.now() - 86400_000),
      terms,
      acceptance: {
        create: {
          agreementMethod: 'VERBAL_AGREEMENT',
          agreementEvidence: 'Staging fixture',
          purpose: 'Staging integration verification',
        },
      },
    },
  });
  await ok(200, base, `/purchases/${purchase.id}/activate-membership`, {
    token: adminToken,
    key: randomUUID(),
    body: {
      override: true,
      overrideReason: 'Staging attendance integration fixture',
    },
  });
  const membership = await db.membership.findUniqueOrThrow({
    where: { purchaseId: purchase.id },
  });
  const slot = ++sessionSeq;
  const futureStart = new Date(Date.now() + slot * 3600_000);
  const session = await db.scheduledSession.create({
    data: {
      sessionTypeId: type.id,
      coachId: users.COACH.id,
      startsAt: futureStart,
      endsAt: new Date(futureStart.valueOf() + 1800_000),
      capacity: 4,
      bufferMinutes: 0,
    },
  });
  const booking = await ok(201, base, '/bookings', {
    token: adminToken,
    key: randomUUID(),
    body: {
      clientId,
      membershipId: membership.id,
      scheduledSessionId: session.id,
    },
  });
  await ok(204, base, `/bookings/${booking.bookingId}/approve`, {
    token: adminToken,
    key: randomUUID(),
    body: {},
  });
  // Backdate membership activation and session start so attendance capture and eligibility windows align
  const activatedAt = new Date(Date.now() - 5 * 86400_000);
  await db.membership.update({
    where: { id: membership.id },
    data: {
      activatedAt,
      validFrom: new Date(riyadhDate(activatedAt) + 'T00:00:00Z'),
    },
  });
  const startedAt = new Date(Date.now() - slot * 3600_000);
  await db.scheduledSession.update({
    where: { id: session.id },
    data: {
      startsAt: startedAt,
      endsAt: new Date(startedAt.valueOf() + 1800_000),
    },
  });
  await ok(201,base,'/attendance-policy/configuration',{token:adminToken,key:randomUUID(),body:{policy:{...require('../dist/attendance-policy/rules.js').defaultPolicy,minimumMinutes:{[type.id]:20}},reason:'Approved attendance policy fixture'}});
  return { membership, session:{...session,startsAt:startedAt,endsAt:new Date(startedAt.valueOf()+1800_000)}, bookingId: booking.bookingId };
}

test('default startup keeps attendance and notification workflows safely closed', async () => {
  const { app, base, tokens } = await boot({
    ...process.env,
    NODE_ENV: 'test',
    APP_ENV: 'development',
    DATABASE_URL: urls.api.href,
    DASHBOARD_ORIGIN: 'http://127.0.0.1:3001',
    EMAIL_TRANSPORT: 'disabled',
    STAGING_ATTENDANCE_ENABLED: 'false',
    STAGING_NOTIFICATIONS_ENABLED: 'false',
    STAGING_EMAIL_SANDBOX_MODE: 'disabled',
    STAGING_WORKERS_ENABLED: 'false',
  });

  const readiness = await ok(200, base, '/operations/readiness', {
    token: tokens.ADMIN,
  });
  assert.equal(readiness.attendanceCapture, 'CLOSED');
  assert.equal(readiness.notificationDispatch, 'PAUSED');
  assert.equal(readiness.externalEmail, 'PAUSED');
  assert.equal(readiness.deployment, 'NOT_AUTHORIZED');

  const { session, bookingId } = await createAttendanceFixture(
    base,
    tokens.ADMIN,
    users.CLIENT2.id,
  );
  const submitAttempt = await req(
    base,
    `/attendance/sessions/${session.id}/submit`,
    {
      token: tokens.COACH,
      key: randomUUID(),
      body: {
        expectedScheduleRevision: session.revision,
        entries: [
          { bookingId, expectedRevision: 0, outcome:'COMPLETED',actualStart:session.startsAt.toISOString(),actualEnd:session.endsAt.toISOString() },
        ],
      },
    },
  );
  assert.equal(submitAttempt.status, 409);
  assert.equal(submitAttempt.body.code, 'WORKFLOW_NOT_ENABLED');

  await assert.rejects(
    () => app.get(Notifications).dispatch(),
    (err) => err.getResponse().code === 'NOTIFICATION_DELIVERY_PAUSED',
  );
  assert.equal(app.get(DeliveryWorkerService).snapshot().running, false);
});

test('staging runtime enables onboarding invite, self-registration, email verification, and account recovery via sandbox worker', async () => {
  const mailDir = mkdtempSync(join(tmpdir(), 'studio-s17-c2-mail-'));
  const stdoutChunks = [];
  const origWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, ...rest) => {
    stdoutChunks.push(
      typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'),
    );
    return origWrite(chunk, ...rest);
  };

  try {
    const { app, base, tokens } = await boot(
      stagingEnv({
        STAGING_EMAIL_SANDBOX_MODE: 'file',
        STAGING_EMAIL_SANDBOX_DIR: mailDir,
      }),
    );
    const sandbox = app.get(SandboxEmailTransport);
    const worker = app.get(DeliveryWorkerService);
    assert.equal(worker.snapshot().running, true);

    const readiness = await ok(200, base, '/operations/readiness', {
      token: tokens.ADMIN,
    });
    assert.equal(readiness.attendanceCapture, 'STAGING_ENABLED');
    assert.equal(readiness.notificationDispatch, 'STAGING_ENABLED');
    assert.equal(readiness.externalEmail, 'SANDBOX_ONLY');
    assert.equal(readiness.deployment, 'NOT_AUTHORIZED');

    // 1) Invited client onboarding -> background worker delivers verification email to sandbox
    const invitedEmail = `invited-${randomUUID()}@staging.example`;
    const invite = await ok(201, base, '/users/invite', {
      token: tokens.ADMIN,
      key: randomUUID(),
      body: { email: invitedEmail, displayName: 'Invited Staging Client' },
    });
    assert.equal(invite.linkAvailable, true);
    await ok(202, base, '/auth/accept-invitation', {
      body: { token: tokenFromLink(invite.setupLink) },
    });

    const verificationEmail = await waitFor(() =>
      sandbox
        .messages()
        .find(
          (m) =>
            m.kind === 'ONBOARDING_VERIFICATION' && m.to === invitedEmail,
        ),
    );
    assert(verificationEmail, 'Expected background worker to deliver verification email');
    const verifyToken = tokenFromLink(verificationEmail.url);
    assert(verifyToken);

    const verified = await ok(200, base, '/auth/verify-email', {
      body: { token: verifyToken },
    });
    await ok(204, base, '/auth/setup-password', {
      body: { token: verified.token, password },
    });

    const firstLogin = await ok(200, base, '/auth/login', {
      body: { email: invitedEmail, password },
    });
    assert(firstLogin.accessToken);
    await ok(200, base, '/me', { token: firstLogin.accessToken });

    // 2) Account recovery -> background worker delivers recovery email, reset revokes old sessions, reuse rejected
    await ok(202, base, '/auth/request-password-reset', {
      body: { email: invitedEmail },
    });
    const recoveryEmail = await waitFor(() =>
      sandbox
        .messages()
        .find((m) => m.kind === 'ACCOUNT_RECOVERY' && m.to === invitedEmail),
    );
    assert(recoveryEmail, 'Expected background worker to deliver recovery email');
    const recoveryToken = tokenFromLink(recoveryEmail.url);
    assert(recoveryToken);

    const newPassword = 'new staging passphrase 2026';
    await ok(204, base, '/auth/reset-password', {
      body: { token: recoveryToken, password: newPassword },
    });
    // Old session revoked
    assert.equal(
      (await req(base, '/me', { token: firstLogin.accessToken })).status,
      401,
    );
    // Token reuse rejected
    assert.equal(
      (
        await req(base, '/auth/reset-password', {
          body: { token: recoveryToken, password: 'another passphrase 2026' },
        })
      ).status,
      400,
    );
    // Login with new password succeeds
    const recoveredLogin = await ok(200, base, '/auth/login', {
      body: { email: invitedEmail, password: newPassword },
    });
    assert(recoveredLogin.accessToken);

    // 3) Self-registration flow with registration policy enabled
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
        reason: 'Enable staging self-registration verification',
      },
    });
    const selfEmail = `selfreg-${randomUUID()}@staging.example`;
    await ok(202, base, '/auth/register', {
      body: { email: selfEmail, displayName: 'Self Registered Client' },
    });
    const selfEmailMsg = await waitFor(() =>
      sandbox
        .messages()
        .find((m) => m.kind === 'ONBOARDING_VERIFICATION' && m.to === selfEmail),
    );
    assert(selfEmailMsg, 'Expected sandbox verification email for self-registration');
    const selfVerifyToken = tokenFromLink(selfEmailMsg.url);
    const selfVerified = await ok(200, base, '/auth/verify-email', {
      body: { token: selfVerifyToken },
    });
    await ok(204, base, '/auth/setup-password', {
      body: { token: selfVerified.token, password },
    });
    const selfLogin = await ok(200, base, '/auth/login', {
      body: { email: selfEmail, password },
    });
    assert(selfLogin.accessToken);

    // File sink persisted all 3 sandbox emails
    assert.equal(sandbox.readPersistedMessages().length, 3);

    // Zero raw tokens or recovery URLs leaked to stdout
    const combinedLogs = stdoutChunks.join('');
    for (const secret of [verifyToken, recoveryToken, selfVerifyToken, invitedEmail, selfEmail]) {
      assert.equal(
        combinedLogs.includes(secret),
        false,
        `Staging logs must never contain secret/PII: ${secret}`,
      );
    }

    // Graceful shutdown stops worker cleanly
    await app.close();
    activeApp = null;
    assert.equal(worker.snapshot().running, false);
    assert.equal(worker.snapshot().stopping, true);
  } finally {
    process.stdout.write = origWrite;
    rmSync(mailDir, { recursive: true, force: true });
  }
});

test('staging attendance E2E enforces role separation, atomic entitlement deduction, and dispatches inbox + sandbox email notifications', async () => {
  const { app, base, tokens } = await boot(stagingEnv());
  const sandbox = app.get(SandboxEmailTransport);

  // Client opts into email notifications; Coach keeps default emailEnabled=false
  const clientPrefs = await ok(200, base, '/notifications/preferences', {
    token: tokens.CLIENT,
  });
  assert.equal(clientPrefs.emailDelivery, 'SANDBOX');
  await ok(204, base, '/notifications/preferences', {
    token: tokens.CLIENT,
    key: randomUUID(),
    body: { locale: 'en', emailEnabled: true },
  });

  const { membership, session, bookingId } = await createAttendanceFixture(
    base,
    tokens.ADMIN,
  );

  // Unassigned coach cannot submit
  assert.equal(
    (
      await req(base, `/attendance/sessions/${session.id}/submit`, {
        token: tokens.COACH2,
        key: randomUUID(),
        body: {
          expectedScheduleRevision: session.revision,
          entries: [{ bookingId, expectedRevision: 0, outcome:'COMPLETED',actualStart:session.startsAt.toISOString(),actualEnd:session.endsAt.toISOString() }],
        },
      })
    ).status,
    404,
  );

  // Assigned coach submits attendance (idempotent with same key)
  const submitKey = randomUUID();
  const submitBody = {
    expectedScheduleRevision: session.revision,
    entries: [{ bookingId, expectedRevision: 0, outcome:'COMPLETED',actualStart:session.startsAt.toISOString(),actualEnd:session.endsAt.toISOString() }],
  };
  await ok(204, base, `/attendance/sessions/${session.id}/submit`, {
    token: tokens.COACH,
    key: submitKey,
    body: submitBody,
  });
  await ok(204, base, `/attendance/sessions/${session.id}/submit`, {
    token: tokens.COACH,
    key: submitKey,
    body: submitBody,
  });

  // Coach cannot verify or return
  assert.equal(
    (
      await req(
        base,
        `/attendance/sessions/${session.id}/participants/${bookingId}/verify`,
        {
          token: tokens.COACH,
          key: randomUUID(),
          body: {
            expectedScheduleRevision: session.revision,
            expectedRevision: 1,
            membershipId: membership.id,
          },
        },
      )
    ).status,
    403,
  );

  // Entitlement NOT deducted before Admin verification
  const balanceBefore = await ok(
    200,
    base,
    `/entitlements/memberships/${membership.id}`,
    { token: tokens.ADMIN },
  );
  assert.equal(balanceBefore.usableSessions, 2);

  // Admin returns revision -> Coach gets COACH_RETURN in-app notification
  await ok(
    204,
    base,
    `/attendance/sessions/${session.id}/participants/${bookingId}/return`,
    {
      token: tokens.ADMIN,
      key: randomUUID(),
      body: {
        expectedScheduleRevision: session.revision,
        expectedRevision: 1,
        reason: 'Please confirm late check-in before verification',
      },
    },
  );

  const coachInbox = await waitFor(async () => {
    const inbox = await ok(200, base, '/notifications', {
      token: tokens.COACH,
    });
    return inbox.items.find((item) => item.category === 'COACH_RETURN');
  });
  assert(coachInbox, 'Expected worker to deliver COACH_RETURN inbox notification');

  // Coach reads return decision and reaffirms revision -> revision 2
  const history = await ok(
    200,
    base,
    `/attendance/sessions/${session.id}/participants/${bookingId}`,
    { token: tokens.COACH },
  );
  const reviewedReturnId = history.items[0]?.reviewDecision?.id;
  assert(reviewedReturnId, 'Expected return decision ID in participant history');

  await ok(
    204,
    base,
    `/attendance/sessions/${session.id}/participants/${bookingId}/reaffirm`,
    {
      token: tokens.COACH,
      key: randomUUID(),
      body: {
        expectedScheduleRevision: session.revision,
        expectedRevision: 1,
        reviewedReturnId,
        outcome:'COMPLETED',actualStart:session.startsAt.toISOString(),actualEnd:session.endsAt.toISOString(),
      },
    },
  );

  // Admin verifies revision 2 (idempotent with same key) -> atomic entitlement deduction
  const verifyKey = randomUUID();
  const verifyBody = {
    expectedScheduleRevision: session.revision,
    expectedRevision: 2,
    membershipId: membership.id,
  };
  await ok(
    204,
    base,
    `/attendance/sessions/${session.id}/participants/${bookingId}/verify`,
    { token: tokens.ADMIN, key: verifyKey, body: verifyBody },
  );
  await ok(
    204,
    base,
    `/attendance/sessions/${session.id}/participants/${bookingId}/verify`,
    { token: tokens.ADMIN, key: verifyKey, body: verifyBody },
  );

  // Duplicate verify with new key fails (already verified / stale)
  assert.equal(
    (
      await req(
        base,
        `/attendance/sessions/${session.id}/participants/${bookingId}/verify`,
        { token: tokens.ADMIN, key: randomUUID(), body: verifyBody },
      )
    ).status,
    409,
  );

  const balanceAfter = await ok(
    200,
    base,
    `/entitlements/memberships/${membership.id}`,
    { token: tokens.ADMIN },
  );
  assert.equal(balanceAfter.usableSessions, 1);

  // Client receives both in-app notification and sandbox email notification
  const clientInbox = await waitFor(async () => {
    const inbox = await ok(200, base, '/notifications', {
      token: tokens.CLIENT,
    });
    return inbox.items.find((item) => item.category === 'ATTENDANCE');
  });
  assert(clientInbox, 'Expected ATTENDANCE notification in client inbox');

  const clientEmail = await waitFor(() =>
    sandbox
      .messages()
      .find(
        (m) =>
          m.kind === 'NOTIFICATION' &&
          m.to === users.CLIENT.normalizedEmail,
      ),
  );
  assert(clientEmail, 'Expected sandbox email notification for opted-in client');
  assert(clientEmail.deduplicationKey);
  assert.equal(
    sandbox.messages().some((m) => m.to === users.COACH.normalizedEmail),
    false,
    'Opted-out coach must not receive sandbox email notifications',
  );
});

test('notification worker enforces batch bounds, concurrency, backoff, terminal failure, replay, and idempotency', async () => {
  // Boot with worker disabled so test drives exact batch sizes and retry steps deterministically
  const { app, base, tokens } = await boot(
    stagingEnv({ STAGING_WORKERS_ENABLED: 'false' }),
  );
  const notifications = app.get(Notifications);
  const sandbox = app.get(SandboxEmailTransport);

  await ok(204, base, '/notifications/preferences', {
    token: tokens.CLIENT,
    key: randomUUID(),
    body: { locale: 'en', emailEnabled: true },
  });

  // Drain any outbox rows left by earlier tests in this shared clone
  await notifications.dispatch(100, undefined, 2);
  sandbox.clear();

  async function enqueueOutbox(recipientId, category, channel, state = 'PENDING') {
    const audit = await db.auditLog.create({
      data: {
        actorId: users.ADMIN.id,
        action: 'CATALOG_CREATED',
        targetType: 'PACKAGE',
        targetId: randomUUID(),
        requestId: randomUUID(),
        redactedDetails: {},
      },
    });
    return db.notificationOutbox.create({
      data: {
        auditId: audit.id,
        recipientId,
        category,
        resourceId: randomUUID(),
        channel,
        state,
      },
    });
  }

  // 1) Bounded batching + concurrency + zero duplicates across parallel worker invocations
  const batchJobs = [];
  for (let i = 0; i < 8; i++) {
    batchJobs.push(await enqueueOutbox(users.CLIENT.id, 'MEMBERSHIP', 'IN_APP'));
  }
  const firstBatch = await notifications.dispatch(3, undefined, 2);
  assert.equal(firstBatch.processed, 3);
  const parallel = await Promise.all([
    notifications.dispatch(3, undefined, 2),
    notifications.dispatch(3, undefined, 2),
  ]);
  assert.equal(parallel[0].processed + parallel[1].processed, 5);
  for (const job of batchJobs) {
    assert.equal(
      await db.notificationInbox.count({ where: { id: job.id } }),
      1,
    );
  }

  // 2) Provider failure -> exponential backoff -> terminal FAILED after 8 attempts -> Admin replay recovers in sandbox
  const failingEmail = await enqueueOutbox(
    users.CLIENT.id,
    'BOOKING',
    'EMAIL',
    'PAUSED',
  );
  for (let attempt = 1; attempt <= 8; attempt++) {
    const claimed = await notifications.claim();
    assert.equal(claimed.id, failingEmail.id);
    await notifications.complete(claimed, {
      send: async () => {
        throw new Error('provider-secret-token-never-store');
      },
    });
    const current = await db.notificationOutbox.findUniqueOrThrow({
      where: { id: failingEmail.id },
    });
    assert.equal(current.attempts, attempt);
    assert.equal(
      JSON.stringify(current).includes('provider-secret-token-never-store'),
      false,
    );
    if (attempt < 8) {
      assert.equal(current.state, 'PENDING');
      assert.equal(current.failureCode, 'TRANSPORT_FAILED');
      assert(current.availableAt > new Date());
      await db.notificationOutbox.update({
        where: { id: failingEmail.id },
        data: { availableAt: new Date(0) },
      });
    } else {
      assert.equal(current.state, 'FAILED');
      assert.equal(current.failureCode, 'RETRY_EXHAUSTED');
    }
  }

  // Admin can inspect failures and replay failed EMAIL job in staging sandbox mode
  const failures = await ok(200, base, '/notifications/failures', {
    token: tokens.ADMIN,
  });
  assert.equal(failures.dispatchEnabled, true);
  assert.equal(failures.emailDelivery, 'SANDBOX');
  assert(failures.items.some((item) => item.id === failingEmail.id));

  await ok(204, base, `/notifications/${failingEmail.id}/replay`, {
    token: tokens.ADMIN,
    key: randomUUID(),
    body: { reason: 'Sandbox transport recovered for staging verification' },
  });
  await notifications.dispatch(10, undefined, 2);
  const recovered = await db.notificationOutbox.findUniqueOrThrow({
    where: { id: failingEmail.id },
  });
  assert.equal(recovered.state, 'DELIVERED');
  assert(
    sandbox
      .messages()
      .some((m) => m.deduplicationKey === failingEmail.id),
  );
});
