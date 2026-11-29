const { before, beforeEach, afterEach, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { startApp } = require('../dist/app.js');
const { loadConfig } = require('../dist/platform/config.js');
const { Sessions } = require('../dist/identity/session.service.js');
const { hashPassword } = require('../dist/identity/password.js');
const {
  OnboardingDeliveryService,
  FakeVerificationTransport,
} = require('../dist/onboarding/delivery.service.js');
const name = 'studio_m1_accounts_test_' + randomBytes(6).toString('hex');
let owner, db, runtime, app, base, admin, staff, users, urls;
const fixturePassword = 'onboarding fixture passphrase';
const deliveryKey = randomBytes(32);
before(async () => {
  const api = new URL(process.env.DATABASE_URL),
    migration = new URL(process.env.MIGRATION_DATABASE_URL);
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
    `CREATE DATABASE "${name}" TEMPLATE "strength_studio"`,
  );
  api.pathname = migration.pathname = '/' + name;
  urls = { api, migration };
  require('./migrate-clone.cjs')(api, migration);
  db = new PrismaClient({ datasourceUrl: migration.href });
  runtime = new PrismaClient({ datasourceUrl: api.href });
  const passwordHash = await hashPassword(fixturePassword);
  users = {};
  for (const role of ['ADMIN', 'STAFF', 'COACH', 'CLIENT']) {
    users[role] = await db.user.create({
      data: {
        normalizedEmail: role.toLowerCase() + '@s2a.example',
        role,
        accountState: 'ACTIVE',
        passwordHash,
        emailVerifiedAt: new Date(),
        ...(role === 'CLIENT'
          ? { client: { create: { displayName: 'Existing' } } }
          : {}),
      },
    });
  }
  await db.staffGrant.create({
    data: {
      staffUserId: users.STAFF.id,
      permission: 'CLIENT_MANAGE',
      changedById: users.ADMIN.id,
    },
  });
});
beforeEach(async () => {
  app = await startApp({
    ...loadConfig({ ...process.env, DATABASE_URL: urls.api.href }),
    host: '127.0.0.1',
    port: 0,
    onboardingKey: deliveryKey,
  });
  base = (await app.getUrl()) + '/api/v1';
  const service = app.get(Sessions);
  admin = (await service.login(users.ADMIN.normalizedEmail, fixturePassword))
    .accessToken;
  staff = (await service.login(users.STAFF.normalizedEmail, fixturePassword))
    .accessToken;
});
afterEach(async () => app?.close());
after(async () => {
  await Promise.all([db?.$disconnect(), runtime?.$disconnect()]);
  if (owner)
    await owner.$executeRawUnsafe(`DROP DATABASE "${name}" WITH (FORCE)`);
  await owner?.$disconnect();
});
async function req(path, body, access, key, method = 'POST') {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(access ? { Authorization: 'Bearer ' + access } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return {
    status: response.status,
    body: response.status === 204 ? null : await response.json(),
  };
}
async function ok(status, path, body, access, key, method) {
  const result = await req(path, body, access, key, method);
  assert.equal(result.status, status, JSON.stringify(result));
  return result.body;
}
async function invite(email = randomUUID() + '@s2a.example') {
  return ok(
    201,
    '/users/invite',
    { email, displayName: 'New Client' },
    admin,
    randomUUID(),
  );
}
const token = (link) =>
  new URLSearchParams(new URL(link).hash.slice(1)).get('token');
async function proveInvitation(invitation) {
  await ok(202, '/auth/accept-invitation', {
    token: token(invitation.setupLink),
  });
  const fake = new FakeVerificationTransport();
  await app.get(OnboardingDeliveryService).dispatch(fake, 100);
  const recipient = (
    await db.user.findUniqueOrThrow({ where: { id: invitation.clientId } })
  ).normalizedEmail;
  const email = fake.messages.find((m) => m.to === recipient);
  assert(email);
  return { fake, emailToken: token(email.url) };
}
async function age(id, purpose) {
  await db.$executeRaw`UPDATE onboarding_challenge SET created_at=created_at-interval '61 seconds' WHERE user_id=${id}::uuid AND purpose=${purpose}::onboarding_purpose`;
}

async function policy(enabled) {
  const current = await ok(
    200,
    '/studio-settings/onboarding',
    undefined,
    admin,
    undefined,
    'GET',
  );
  return ok(
    200,
    '/studio-settings/onboarding',
    {
      expectedPolicyId: current.policyId,
      registrationEnabled: enabled,
      reason: 'Owner-approved rollout',
    },
    admin,
    randomUUID(),
    'PUT',
  );
}
async function delivered(address) {
  const fake = new FakeVerificationTransport();
  await app.get(OnboardingDeliveryService).dispatch(fake, 100);
  const message = fake.messages.find((m) => m.to === address);
  assert(message);
  return token(message.url);
}
async function complete(invitation) {
  const { emailToken } = await proveInvitation(invitation);
  const ticket = await ok(200, '/auth/verify-email', { token: emailToken });
  await ok(204, '/auth/setup-password', {
    token: ticket.token,
    password: fixturePassword,
  });
}

test('M1 registration defaults closed, exposes no identities, and allows issued proofs to finish after closure', async () => {
  assert.deepEqual(
    await ok(
      200,
      '/auth/registration-policy',
      undefined,
      undefined,
      undefined,
      'GET',
    ),
    { registrationEnabled: false },
  );
  const email = randomUUID() + '@m1.example',
    body = { email, displayName: 'Self registered' };
  const closed = await ok(202, '/auth/register', body);
  assert.equal(await db.user.count({ where: { normalizedEmail: email } }), 0);
  await policy(true);
  const results = await Promise.all([
    req('/auth/register', body),
    req('/auth/register', body),
  ]);
  assert(results.every((r) => r.status === 202));
  assert.deepEqual(results[0].body, closed);
  const user = await db.user.findUniqueOrThrow({
    where: { normalizedEmail: email },
    include: { onboarding: true, client: true },
  });
  assert.equal(user.role, 'CLIENT');
  assert.equal(user.accountState, 'PENDING_VERIFICATION');
  assert.equal(user.passwordHash, null);
  assert.equal(user.onboarding.origin, 'SELF_REGISTRATION');
  assert.equal(user.onboarding.createdBy, null);
  assert(user.client);
  const proof = await delivered(email);
  await policy(false);
  await age(user.id, 'EMAIL');
  const count = await db.onboardingChallenge.count({
    where: { userId: user.id },
  });
  await ok(202, '/auth/resend-verification', { email });
  assert.equal(
    await db.onboardingChallenge.count({ where: { userId: user.id } }),
    count,
  );
  const ticket = await ok(200, '/auth/verify-email', { token: proof });
  await ok(204, '/auth/setup-password', {
    token: ticket.token,
    password: fixturePassword,
  });
  await ok(200, '/auth/login', { email, password: fixturePassword });
  for (const existing of Object.values(users)) {
    const before = await db.user.findUniqueOrThrow({
      where: { id: existing.id },
    });
    await ok(202, '/auth/register', {
      email: existing.normalizedEmail,
      displayName: 'Never overwrite',
    });
    assert.deepEqual(
      await db.user.findUniqueOrThrow({ where: { id: existing.id } }),
      before,
    );
  }
  await ok(400, '/auth/register', { ...body, role: 'ADMIN' });
});

test('M1 registration policy uses optimistic revisions and survives unrelated settings publication', async () => {
  const initial = await ok(
    200,
    '/studio-settings/onboarding',
    undefined,
    admin,
    undefined,
    'GET',
  );
  await ok(
    403,
    '/studio-settings/onboarding',
    {
      expectedPolicyId: initial.policyId,
      registrationEnabled: true,
      reason: 'Forbidden',
    },
    staff,
    randomUUID(),
    'PUT',
  );
  await policy(true);
  await ok(
    409,
    '/studio-settings/onboarding',
    {
      expectedPolicyId: initial.policyId,
      registrationEnabled: false,
      reason: 'Stale',
    },
    admin,
    randomUUID(),
    'PUT',
  );
  await ok(
    200,
    '/studio-settings',
    { timezone: 'Asia/Riyadh', defaultCurrency: 'SAR' },
    admin,
    randomUUID(),
    'PUT',
  );
  assert.equal(
    (
      await ok(
        200,
        '/auth/registration-policy',
        undefined,
        undefined,
        undefined,
        'GET',
      )
    ).registrationEnabled,
    true,
  );
  await policy(false);
});

test('M1 Staff and Coach provisioning requires separate proofs and grants no implicit Staff authority', async () => {
  for (const [path, role] of [
    ['staff', 'STAFF'],
    ['coaches', 'COACH'],
  ]) {
    const email = randomUUID() + '@m1.example',
      body = { email, displayName: 'New ' + role },
      key = randomUUID();
    await ok(403, '/team/' + path, body, staff, key);
    await ok(400, '/team/' + path, { ...body, role: 'ADMIN' }, admin, key);
    const invitation = await ok(201, '/team/' + path, body, admin, key);
    const replay = await ok(201, '/team/' + path, body, admin, key);
    assert.equal(replay.clientId, invitation.clientId);
    assert(!replay.setupLink);
    assert.equal(
      (
        await ok(
          200,
          `/team/${invitation.clientId}/onboarding`,
          undefined,
          admin,
          undefined,
          'GET',
        )
      ).status,
      'INVITED',
    );
    await complete(invitation);
    const auth = await ok(200, '/auth/login', {
      email,
      password: fixturePassword,
    });
    const stored = await db.user.findUniqueOrThrow({
      where: { id: invitation.clientId },
      include: { grants: true, staff: true, coach: true },
    });
    assert.equal(stored.role, role);
    assert.equal(stored.grants.length, 0);
    assert(role === 'STAFF' ? stored.staff : stored.coach);
    await ok(403, '/team', undefined, auth.accessToken, undefined, 'GET');
    if (role === 'STAFF') {
      await ok(403, '/clients', undefined, auth.accessToken, undefined, 'GET');
      await ok(
        204,
        `/staff-grants/${stored.id}/client.manage`,
        { enabled: true },
        admin,
        randomUUID(),
        'PUT',
      );
      await ok(200, '/clients', undefined, auth.accessToken, undefined, 'GET');
      await ok(
        403,
        '/purchases/00000000-0000-4000-8000-000000000001/activate-membership',
        {},
        auth.accessToken,
        randomUUID(),
      );
      await ok(
        204,
        `/staff-grants/${stored.id}/client.manage`,
        { enabled: false },
        admin,
        randomUUID(),
        'PUT',
      );
      await ok(403, '/clients', undefined, auth.accessToken, undefined, 'GET');
    }
    await ok(
      204,
      `/team/${stored.id}`,
      {
        expectedName: 'New ' + role,
        displayName: 'Updated ' + role,
        reason: 'Correct profile',
      },
      admin,
      randomUUID(),
      'PATCH',
    );
    await ok(
      409,
      `/team/${stored.id}`,
      {
        expectedName: 'New ' + role,
        displayName: 'Stale',
        reason: 'Stale edit',
      },
      admin,
      randomUUID(),
      'PATCH',
    );
    await ok(204, `/users/${stored.id}/disable`, {}, admin, randomUUID());
    await ok(401, '/me', undefined, auth.accessToken, undefined, 'GET');
  }
});

test('M1 multiple Coach assignment, duplicate concurrency, own-scope reads and immutable individual history', async () => {
  const client = users.CLIENT;
  const coaches = [];
  for (let i = 0; i < 2; i++) {
    const invitation = await ok(
      201,
      '/team/coaches',
      {
        email: randomUUID() + '@m1.example',
        displayName: 'Assigned Coach ' + i,
      },
      admin,
      randomUUID(),
    );
    await complete(invitation);
    coaches.push(
      await db.user.findUniqueOrThrow({ where: { id: invitation.clientId } }),
    );
  }
  const body = {
      clientId: client.id,
      coachId: coaches[0].id,
      reason: 'Manual assignment',
    },
    key = randomUUID();
  await ok(403, '/coach-assignments', body, staff, key);
  const results = await Promise.all([
    req('/coach-assignments', body, admin, key),
    req('/coach-assignments', body, admin, key),
  ]);
  assert(results.every((r) => r.status === 201));
  assert.equal(results[0].body.id, results[1].body.id);
  await ok(409, '/coach-assignments', body, admin, randomUUID());
  const second = await ok(
    201,
    '/coach-assignments',
    { ...body, coachId: coaches[1].id },
    admin,
    randomUUID(),
  );
  assert.equal(
    await db.clientCoachAssignment.count({
      where: { clientId: client.id, endedAt: null },
    }),
    2,
  );
  const coachAuth = (
    await app.get(Sessions).login(coaches[0].normalizedEmail, fixturePassword)
  ).accessToken;
  const own = await ok(
    200,
    '/coach-assignments',
    undefined,
    coachAuth,
    undefined,
    'GET',
  );
  assert.equal(own.items.length, 1);
  assert.deepEqual(Object.keys(own.items[0]).sort(), [
    'assignedAt',
    'client',
    'clientId',
    'id',
  ]);
  await ok(
    403,
    '/coach-assignments?coachId=' + coaches[1].id,
    undefined,
    coachAuth,
    undefined,
    'GET',
  );
  await assert.rejects(runtime.$executeRaw`UPDATE client_coach_assignment SET ended_at=clock_timestamp(),ended_by=${users.ADMIN.id}::uuid,end_reason=NULL WHERE id=${results[0].body.id}::uuid`);
  const endKey = randomUUID();
  await ok(
    204,
    `/coach-assignments/${results[0].body.id}/end`,
    { reason: 'Individual reassignment' },
    admin,
    endKey,
  );
  await ok(
    204,
    `/coach-assignments/${results[0].body.id}/end`,
    { reason: 'Individual reassignment' },
    admin,
    endKey,
  );
  assert.equal(
    (
      await ok(
        200,
        '/coach-assignments',
        undefined,
        coachAuth,
        undefined,
        'GET',
      )
    ).items.length,
    0,
  );
  assert.equal(
    (
      await db.clientCoachAssignment.findUniqueOrThrow({
        where: { id: second.id },
      })
    ).endedAt,
    null,
  );
  await assert.rejects(runtime.$executeRaw`INSERT INTO client_coach_assignment(client_id,coach_id,assigned_by,reason,ended_by,end_reason)
    VALUES(${client.id}::uuid,${coaches[0].id}::uuid,${users.ADMIN.id}::uuid,'Malformed open history',${users.ADMIN.id}::uuid,'Missing close instant')`,
    error=>error.code==='P2010'&&error.meta?.code==='23514');
  await assert.rejects(
    runtime.$executeRaw`UPDATE client_coach_assignment SET ended_at=NULL WHERE id=${results[0].body.id}::uuid`,
  );
  await assert.rejects(
    runtime.$executeRaw`UPDATE client_coach_assignment SET reason='Rewrite' WHERE id=${second.id}::uuid`,
  );
  await assert.rejects(
    runtime.$executeRaw`DELETE FROM client_coach_assignment WHERE id=${second.id}::uuid`,
  );
  await ok(204, `/users/${coaches[0].id}/disable`, {}, admin, randomUUID());
  await ok(409, '/coach-assignments', body, admin, randomUUID());
  await assert.rejects(
    runtime.$executeRaw`SELECT public.onboarding_create_team(${users.ADMIN.id}::uuid,'bad@m1.example','Bad','ADMIN')`,
  );
});

test('M1 Client/Admin recovery is generic, single-use and atomically revokes sessions without changing identity', async () => {
  const {
    RecoveryDeliveryService,
  } = require('../dist/accounts/recovery-delivery.service.js');
  for (const role of ['CLIENT', 'ADMIN']) {
    const email = randomUUID() + '@m1.example';
    const user = await db.user.create({
      data: {
        normalizedEmail: email,
        role,
        accountState: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash: await hashPassword(fixturePassword),
        ...(role === 'CLIENT'
          ? { client: { create: { displayName: 'Recovery fixture' } } }
          : {}),
      },
    });
    const before = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    const first = await app.get(Sessions).login(email, fixturePassword),
      second = await app.get(Sessions).login(email, fixturePassword);
    const generic = await ok(202, '/auth/request-password-reset', { email });
    assert.deepEqual(
      generic,
      await ok(202, '/auth/request-password-reset', {
        email: randomUUID() + '@m1.example',
      }),
    );
    assert.deepEqual(
      generic,
      await ok(202, '/auth/request-password-reset', {
        email: users.STAFF.normalizedEmail,
      }),
    );
    const worker = app.get(RecoveryDeliveryService),
      fake = new FakeVerificationTransport();
    await Promise.all([worker.dispatch(fake, 100), worker.dispatch(fake, 100)]);
    assert.equal(fake.messages.filter((m) => m.to === email).length, 1);
    const proof = token(fake.messages.find((m) => m.to === email).url),
      password = 'new recovery fixture passphrase';
    await ok(400, '/auth/setup-password', { token: proof, password });
    const attempts = await Promise.all([
      req('/auth/reset-password', { token: proof, password }),
      req('/auth/reset-password', { token: proof, password }),
    ]);
    assert.deepEqual(attempts.map((r) => r.status).sort(), [204, 400]);
    for (const access of [first.accessToken, second.accessToken])
      await ok(401, '/me', undefined, access, undefined, 'GET');
    await ok(401, '/auth/refresh', { refreshToken: first.refreshToken });
    await ok(401, '/auth/login', { email, password: fixturePassword });
    await ok(200, '/auth/login', { email, password });
    const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    assert.notEqual(after.passwordHash, before.passwordHash);
    delete before.passwordHash;
    delete after.passwordHash;
    assert.deepEqual(after, before);
    const audit = JSON.stringify(
      await db.auditLog.findMany({ where: { targetId: user.id } }),
    );
    for (const sensitive of [email, proof, password, fixturePassword])
      assert(!audit.includes(sensitive));
  }
});

test('M1 recovery replacement, expiry and disablement cannot enable or repair accounts', async () => {
  const {
    RecoveryDeliveryService,
  } = require('../dist/accounts/recovery-delivery.service.js');
  const user = await db.user.create({
    data: {
      normalizedEmail: randomUUID() + '@m1.example',
      role: 'CLIENT',
      accountState: 'ACTIVE',
      emailVerifiedAt: new Date(),
      passwordHash: await hashPassword(fixturePassword),
    },
  });
  const email = user.normalizedEmail,
    worker = app.get(RecoveryDeliveryService);
  const getProof = async () => {
    const fake = new FakeVerificationTransport();
    await worker.dispatch(fake, 100);
    return token(fake.messages.find((m) => m.to === email).url);
  };
  await ok(202, '/auth/request-password-reset', { email });
  const original = await getProof();
  await db.$executeRaw`UPDATE auth_token SET created_at=created_at-interval '61 seconds' WHERE user_id=${user.id}::uuid AND purpose='PASSWORD_RESET'`;
  await ok(202, '/auth/request-password-reset', { email });
  const replacement = await getProof();
  await ok(400, '/auth/reset-password', {
    token: original,
    password: fixturePassword,
  });
  await db.$executeRaw`UPDATE auth_token SET expires_at=clock_timestamp()-interval '1 second' WHERE user_id=${user.id}::uuid AND purpose='PASSWORD_RESET'`;
  await ok(400, '/auth/reset-password', {
    token: replacement,
    password: fixturePassword,
  });
  await db.$executeRaw`UPDATE auth_token SET created_at=created_at-interval '61 seconds' WHERE user_id=${user.id}::uuid AND purpose='PASSWORD_RESET'`;
  await ok(202, '/auth/request-password-reset', { email });
  const third = await getProof();
  await ok(204, `/users/${user.id}/disable`, {}, admin, randomUUID());
  await ok(400, '/auth/reset-password', {
    token: third,
    password: fixturePassword,
  });
  const count = await db.authToken.count({
    where: { userId: user.id, purpose: 'PASSWORD_RESET' },
  });
  await ok(202, '/auth/request-password-reset', { email });
  assert.equal(
    await db.authToken.count({
      where: { userId: user.id, purpose: 'PASSWORD_RESET' },
    }),
    count,
  );
  await assert.rejects(
    runtime.$executeRaw`SELECT public.recovery_complete_password(${user.id}::uuid,${randomUUID()}::uuid,'$argon2id$bad')`,
  );
});

test('M1 public registration retains its ten-attempt rate boundary', async () => {
  for (let i = 0; i < 10; i++)
    await ok(202, '/auth/register', {
      email: randomUUID() + '@m1.example',
      displayName: 'Rate fixture',
    });
  await ok(429, '/auth/register', {
    email: randomUUID() + '@m1.example',
    displayName: 'Rate fixture',
  });
});

test('M1 recovery audit failure rolls back proof consumption, credentials and session revocation', async () => {
  const {
    RecoveryDeliveryService,
  } = require('../dist/accounts/recovery-delivery.service.js');
  const email = randomUUID() + '@m1.example',
    user = await db.user.create({
      data: {
        normalizedEmail: email,
        role: 'CLIENT',
        accountState: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash: await hashPassword(fixturePassword),
      },
    });
  const original = await app.get(Sessions).login(email, fixturePassword);
  await ok(202, '/auth/request-password-reset', { email });
  const fake = new FakeVerificationTransport();
  await app.get(RecoveryDeliveryService).dispatch(fake, 100);
  const proof = token(fake.messages.find((m) => m.to === email).url);
  await db.$executeRawUnsafe(
    `CREATE FUNCTION m1_recovery_audit_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action::text='PASSWORD_RECOVERY_COMPLETED' THEN RAISE EXCEPTION 'test rollback'; END IF; RETURN NEW; END $$`,
  );
  await db.$executeRawUnsafe(
    'CREATE TRIGGER m1_recovery_audit_failure BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION m1_recovery_audit_failure()',
  );
  try {
    await ok(500, '/auth/reset-password', {
      token: proof,
      password: 'replacement fixture password',
    });
  } finally {
    await db.$executeRawUnsafe(
      'DROP TRIGGER m1_recovery_audit_failure ON audit_log',
    );
  }
  assert.equal(
    (await db.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash,
    user.passwordHash,
  );
  await ok(200, '/me', undefined, original.accessToken, undefined, 'GET');
  await ok(204, '/auth/reset-password', {
    token: proof,
    password: 'replacement fixture password',
  });
  await ok(401, '/me', undefined, original.accessToken, undefined, 'GET');
});

test('M1 Team directory/history paginate within scope and preserve explicit permission changes', async () => {
  const prefix = randomBytes(6).toString('hex'),
    members = [];
  for (let i = 0; i < 3; i++)
    members.push(
      await ok(
        201,
        '/team/staff',
        {
          email: `${prefix}-${i}@m1.example`,
          displayName: `${prefix} Staff ${i}`,
        },
        admin,
        randomUUID(),
      ),
    );
  const first = await ok(
    200,
    `/team?q=${prefix}&limit=1`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  assert.equal(first.items.length, 1);
  assert(first.nextCursor);
  const second = await ok(
    200,
    `/team?q=${prefix}&limit=1&after=${first.nextCursor}`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  assert.equal(second.items.length, 1);
  assert.notEqual(second.items[0].id, first.items[0].id);
  await ok(
    400,
    `/team?q=missing-${prefix}&after=${first.nextCursor}`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  const id = members[0].clientId;
  for (const enabled of [true, false])
    await ok(
      204,
      `/staff-grants/${id}/client.manage`,
      { enabled },
      admin,
      randomUUID(),
      'PUT',
    );
  const history = await ok(
    200,
    `/team/${id}/history`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  assert.equal(
    history.items.filter((e) => e.action === 'STAFF_GRANT_CHANGED').length,
    2,
  );
  assert(history.items.some((e) => e.redactedDetails.enabled === true));
  assert(history.items.some((e) => e.redactedDetails.enabled === false));
  assert.equal(
    (await ok(200, `/team/${id}`, undefined, admin, undefined, 'GET'))
      .permissions.length,
    0,
  );
  await ok(403, `/team/${id}/history`, undefined, staff, undefined, 'GET');
  await ok(
    400,
    `/team/${id}/history?extra=yes`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  const unrelated = await db.auditLog.findFirstOrThrow({
    where: { targetId: { not: id }, targetType: 'USER' },
  });
  await ok(
    400,
    `/team/${id}/history?after=${unrelated.id}`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  await ok(
    400,
    '/studio-settings/onboarding',
    { registrationEnabled: false, reason: 'Missing revision' },
    admin,
    randomUUID(),
    'PUT',
  );
});

test('M1 Team invitation replacement and revocation return matching contracts and invalidate old proofs', async () => {
  const invitation = await ok(
      201,
      '/team/coaches',
      { email: randomUUID() + '@m1.example', displayName: 'Reissue fixture' },
      admin,
      randomUUID(),
    ),
    id = invitation.clientId;
  await age(id, 'SETUP');
  const replacement = await ok(
    200,
    `/team/${id}/onboarding/reissue`,
    { expectedRevision: 1, reason: 'Explicit replacement' },
    admin,
    randomUUID(),
  );
  assert(replacement.setupLink);
  await ok(400, '/auth/accept-invitation', {
    token: token(invitation.setupLink),
  });
  const key = randomUUID(),
    body = { expectedRevision: 2, reason: 'Stop unused invitation' };
  await ok(204, `/team/${id}/onboarding/revoke`, body, admin, key);
  await ok(204, `/team/${id}/onboarding/revoke`, body, admin, key);
  await ok(400, '/auth/accept-invitation', {
    token: token(replacement.setupLink),
  });
  assert.equal(
    (
      await ok(
        200,
        `/team/${id}/onboarding`,
        undefined,
        admin,
        undefined,
        'GET',
      )
    ).status,
    'REVOKED',
  );
});
