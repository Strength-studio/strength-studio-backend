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
const name = 'studio_m1_lifecycle_test_' + randomBytes(6).toString('hex');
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

const { riyadhDate } = require('../dist/platform/riyadh-calendar.js');
const calendar = (offset = 0) =>
  riyadhDate(new Date(Date.now() + offset * 86400000));
async function fixture({ activate = true, clientId = users.CLIENT.id } = {}) {
  const suffix = randomBytes(6).toString('hex').toUpperCase();
  const { sessionTypeId } = await ok(
    201,
    '/session-types',
    { code: 'M1-' + suffix, name: 'Lifecycle service', mode: 'GROUP' },
    admin,
    randomUUID(),
  );
  const { packageId } = await ok(
    201,
    '/packages',
    {
      code: 'M1-' + suffix,
      name: 'Lifecycle package',
      description: 'Fixture',
      price: '0.00',
      kind: 'SESSION',
      validityDays: 14,
      sessionAllowance: 5,
      sessionTypeIds: [sessionTypeId],
    },
    admin,
    randomUUID(),
  );
  const {
    items: [draft],
  } = await ok(
    200,
    `/packages/${packageId}/management`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  await ok(
    204,
    `/packages/${packageId}/versions/${draft.id}/publish`,
    { expectedDraftRevision: 1, expectedCurrentVersionId: null },
    admin,
    randomUUID(),
  );
  const purchase = await ok(
    201,
    '/purchases/complimentary',
    {
      clientId,
      packageId,
      packageVersionId: draft.id,
      agreementMethod: 'SIGNED_AGREEMENT',
      agreementEvidence: 'Fixture signed reference',
      purpose: 'Lifecycle fixture',
    },
    admin,
    randomUUID(),
  );
  if (activate)
    await ok(
      200,
      `/purchases/${purchase.purchaseId}/activate-membership`,
      {},
      admin,
      randomUUID(),
    );
  const membership = await db.membership.findUniqueOrThrow({
    where: { id: purchase.membershipId },
  });
  return { membership, purchase, sessionTypeId };
}
const path = (id, kind) => `/memberships/${id}/lifecycle/${kind}`;
const command = (revision, extras = {}) => ({
  expectedRevision: revision,
  reason: 'Explicit operational decision',
  ...extras,
});
async function sessionFor(f, day = 1) {
  await db.coachProfile.upsert({
    where: { userId: users.COACH.id },
    create: { userId: users.COACH.id, displayName: 'Lifecycle Coach' },
    update: {},
  });
  await ok(
    204,
    `/scheduling/settings/${f.sessionTypeId}`,
    { durationMinutes: 60, bufferMinutes: 0, groupCapacity: 5 },
    admin,
    randomUUID(),
    'PATCH',
  );
  const { sessionId } = await ok(
    201,
    '/scheduling/sessions',
    {
      sessionTypeId: f.sessionTypeId,
      coachId: users.COACH.id,
      startsAt: calendar(day) + 'T10:00:00+03:00',
    },
    admin,
    randomUUID(),
  );
  return sessionId;
}
async function bookingFor(f, sessionId) {
  return (
    await ok(
      201,
      '/bookings',
      {
        clientId: users.CLIENT.id,
        scheduledSessionId: sessionId,
        membershipId: f.membership.id,
      },
      admin,
      randomUUID(),
    )
  ).bookingId;
}

test('M1 lifecycle extends, suspends, resumes, terminates once and preserves activation/allowance/funding history', async () => {
  const f = await fixture(),
    id = f.membership.id,
    original = f.membership;
  const balance = await Promise.all([
    db.payment.count(),
    db.paymentAllocation.count(),
    db.purchase.count(),
  ]);
  const key = randomUUID(),
    payload = command(0, { validThrough: calendar(30) });
  const results = await Promise.all([
    req(path(id, 'extend'), payload, admin, key),
    req(path(id, 'extend'), payload, admin, key),
  ]);
  assert(results.every((r) => r.status === 200));
  assert.deepEqual(results[0].body, results[1].body);
  assert.equal(
    results[0].body.membership.originalValidThrough,
    original.validThrough.toISOString().slice(0, 10),
  );
  await ok(
    409,
    path(id, 'extend'),
    command(0, { validThrough: calendar(31) }),
    admin,
    randomUUID(),
  );
  await ok(
    409,
    path(id, 'extend'),
    command(1, { validThrough: calendar(5) }),
    admin,
    randomUUID(),
  );
  await ok(
    200,
    path(id, 'suspend'),
    command(1, { startsOn: calendar() }),
    admin,
    randomUUID(),
  );
  assert.equal(
    (
      await ok(
        200,
        `/purchases/${f.purchase.purchaseId}/membership`,
        undefined,
        admin,
        undefined,
        'GET',
      )
    ).status,
    'SUSPENDED',
  );
  await ok(
    409,
    `/purchases/${f.purchase.purchaseId}/activate-membership`,
    {},
    admin,
    randomUUID(),
  );
  await ok(200, path(id, 'resume'), command(2), admin, randomUUID());
  await ok(409, path(id, 'resume'), command(3), admin, randomUUID());
  await ok(
    200,
    path(id, 'suspend'),
    command(3, { startsOn: calendar(1), resumeOn: calendar(3) }),
    admin,
    randomUUID(),
  );
  const terminated = await ok(
    200,
    path(id, 'terminate'),
    command(4),
    admin,
    randomUUID(),
  );
  assert.equal(terminated.membership.status, 'TERMINATED');
  const replay = await ok(200, path(id, 'extend'), payload, admin, key);
  assert.deepEqual(replay, results[0].body);
  for (const kind of ['extend', 'suspend', 'resume', 'terminate'])
    await ok(
      409,
      path(id, kind),
      command(
        5,
        kind === 'extend'
          ? { validThrough: calendar(40) }
          : kind === 'suspend'
            ? { startsOn: calendar(1) }
            : {},
      ),
      admin,
      randomUUID(),
    );
  const final = await db.membership.findUniqueOrThrow({ where: { id } });
  for (const field of [
    'validFrom',
    'validThrough',
    'activatedAt',
    'initialSessionAllowance',
    'purchaseId',
    'status',
  ])
    assert.deepEqual(final[field], original[field]);
  assert.equal(final.lifecycleRevision, 5);
  const detail = await ok(
    200,
    `/memberships/${id}`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  assert.equal(detail.history.length, 5);
  assert.equal(detail.history[0].kind, 'EXTEND');
  assert.equal(
    await db.membershipSuspension.count({ where: { membershipId: id } }),
    2,
  );
  assert.deepEqual(
    await Promise.all([
      db.payment.count(),
      db.paymentAllocation.count(),
      db.purchase.count(),
    ]),
    balance,
  );
  await assert.rejects(
    runtime.$executeRaw`UPDATE membership_lifecycle_event SET reason='Rewrite' WHERE membership_id=${id}::uuid`,
  );
  await assert.rejects(
    runtime.$executeRaw`DELETE FROM membership_lifecycle_event WHERE membership_id=${id}::uuid`,
  );
  await assert.rejects(
    runtime.$executeRaw`UPDATE membership SET valid_through=valid_through+1 WHERE id=${id}::uuid`,
  );
});

test('M1 suspension/termination require explicit affected booking decisions; pending approvals recheck lifecycle', async () => {
  const f = await fixture(),
    id = f.membership.id,
    sessionId = await sessionFor(f),
    bookingId = await bookingFor(f, sessionId);
  await ok(204, `/bookings/${bookingId}/approve`, {}, admin, randomUUID());
  for (const kind of ['suspend', 'terminate']) {
    const denied = await ok(
      409,
      path(id, kind),
      command(
        0,
        kind === 'suspend'
          ? { startsOn: calendar(1), resumeOn: calendar(2) }
          : {},
      ),
      admin,
      randomUUID(),
    );
    assert.equal(denied.code, 'CONFIRMED_BOOKINGS_REQUIRE_DECISION');
  }
  assert.equal(
    (await db.booking.findUniqueOrThrow({ where: { id: bookingId } })).status,
    'CONFIRMED',
  );
  const details = await ok(
    200,
    `/memberships/${id}`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  assert.equal(details.confirmedBookings.total, 1);
  assert.equal(details.confirmedBookings.items[0].id, bookingId);
  const page = await ok(
    200,
    `/memberships/${id}/confirmed-bookings?limit=1`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  assert.equal(page.items[0].scheduledSessionId, sessionId);
  await ok(
    403,
    `/memberships/${id}/confirmed-bookings`,
    undefined,
    staff,
    undefined,
    'GET',
  );
  await ok(
    400,
    `/memberships/${id}/confirmed-bookings?after=${randomUUID()}`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  assert.equal(
    await db.membershipLifecycleEvent.count({ where: { membershipId: id } }),
    0,
  );
  await ok(
    204,
    `/bookings/${bookingId}/cancel`,
    { reason: 'Separate explicit booking decision' },
    admin,
    randomUUID(),
  );
  const nextId = await bookingFor(f, sessionId);
  await ok(
    200,
    path(id, 'suspend'),
    command(0, { startsOn: calendar(1), resumeOn: calendar(2) }),
    admin,
    randomUUID(),
  );
  await ok(409, `/bookings/${nextId}/approve`, {}, admin, randomUUID());
  const choices = await ok(
    200,
    `/clients/${users.CLIENT.id}/booking-memberships?scheduledSessionId=${sessionId}`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  assert.equal(choices.find((m) => m.membershipId === id).eligible, false);
});

test('M1 lifecycle rejects in-progress confirmed bookings but permits unaffected confirmed sessions', async () => {
  const f = await fixture(),
    id = f.membership.id,
    sessionId = await sessionFor(f, 3),
    bookingId = await bookingFor(f, sessionId);
  await ok(204, `/bookings/${bookingId}/approve`, {}, admin, randomUUID());
  await ok(
    200,
    path(id, 'suspend'),
    command(0, { startsOn: calendar(1), resumeOn: calendar(2) }),
    admin,
    randomUUID(),
  );
  await db.$executeRaw`UPDATE scheduled_session SET starts_at=clock_timestamp()-interval '10 minutes', ends_at=clock_timestamp()+interval '50 minutes' WHERE id=${sessionId}::uuid`;
  await ok(409, path(id, 'terminate'), command(1), admin, randomUUID());
  await db.booking.update({
    where: { id: bookingId },
    data: { status: 'CANCELLED' },
  });
  await ok(200, path(id, 'terminate'), command(1), admin, randomUUID());
});

test('M1 concurrent approval versus suspension cannot leave an affected confirmed booking', async () => {
  const f = await fixture(),
    id = f.membership.id,
    sessionId = await sessionFor(f, 5),
    bookingId = await bookingFor(f, sessionId);
  const results = await Promise.all([
    req(`/bookings/${bookingId}/approve`, {}, admin, randomUUID()),
    req(
      path(id, 'suspend'),
      command(0, { startsOn: calendar(5), resumeOn: calendar(6) }),
      admin,
      randomUUID(),
    ),
  ]);
  const success = results.filter((r) => r.status === 200 || r.status === 204);
  assert.equal(success.length, 1);
  assert(results.some((r) => r.status === 409));
  const row = await db.membership.findUniqueOrThrow({ where: { id } }),
    booking = await db.booking.findUniqueOrThrow({ where: { id: bookingId } });
  assert(!(row.suspendedFrom && booking.status === 'CONFIRMED'));
});

test('M1 lifecycle dates, authorization, expired extension and audit rollback remain strict', async () => {
  const f = await fixture(),
    id = f.membership.id;
  for (const role of ['STAFF', 'CLIENT', 'COACH']) {
    const auth = (
      await app
        .get(Sessions)
        .login(users[role].normalizedEmail, fixturePassword)
    ).accessToken;
    await ok(403, '/memberships', undefined, auth, undefined, 'GET');
    await ok(403, `/memberships/${id}`, undefined, auth, undefined, 'GET');
    for (const kind of ['extend', 'suspend', 'resume', 'terminate'])
      await ok(403, path(id, kind), command(0), auth, randomUUID());
  }
  await ok(
    400,
    path(id, 'extend'),
    command(0, { validThrough: calendar(30), resumeOn: calendar(4) }),
    admin,
    randomUUID(),
  );
  await ok(
    409,
    path(id, 'extend'),
    command(0, { validThrough: '2027-02-30' }),
    admin,
    randomUUID(),
  );
  await ok(
    409,
    path(id, 'suspend'),
    command(0, { startsOn: calendar(-1) }),
    admin,
    randomUUID(),
  );
  await ok(
    409,
    path(id, 'suspend'),
    command(0, { startsOn: calendar(), resumeOn: calendar() }),
    admin,
    randomUUID(),
  );
  const pending = await fixture({ activate: false });
  await ok(
    409,
    path(pending.membership.id, 'extend'),
    command(0, { validThrough: calendar(30) }),
    admin,
    randomUUID(),
  );
  await db.$executeRaw`WITH decision_clock AS MATERIALIZED (SELECT clock_timestamp() AS instant) UPDATE membership SET activated_at=decision_clock.instant-interval '30 days',valid_from=(decision_clock.instant AT TIME ZONE 'Asia/Riyadh')::date-30,valid_through=(decision_clock.instant AT TIME ZONE 'Asia/Riyadh')::date-1 FROM decision_clock WHERE id=${id}::uuid`;
  const original = await db.membership.findUniqueOrThrow({ where: { id } });
  assert.equal(
    (await ok(200, `/memberships/${id}`, undefined, admin, undefined, 'GET'))
      .membership.status,
    'EXPIRED',
  );
  const key = randomUUID();
  await db.$executeRawUnsafe(
    `CREATE FUNCTION m1_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action::text='MEMBERSHIP_LIFECYCLE_CHANGED' THEN RAISE EXCEPTION 'test rollback'; END IF; RETURN NEW; END $$`,
  );
  await db.$executeRawUnsafe(
    'CREATE TRIGGER m1_fail_audit BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION m1_fail_audit()',
  );
  try {
    await ok(
      500,
      path(id, 'extend'),
      command(0, { validThrough: calendar(30) }),
      admin,
      key,
    );
  } finally {
    await db.$executeRawUnsafe('DROP TRIGGER m1_fail_audit ON audit_log');
  }
  assert.deepEqual(
    await db.membership.findUniqueOrThrow({ where: { id } }),
    original,
  );
  assert.equal(
    await db.membershipLifecycleEvent.count({ where: { membershipId: id } }),
    0,
  );
  await ok(
    200,
    path(id, 'extend'),
    command(0, { validThrough: calendar(30) }),
    admin,
    key,
  );
  assert.equal(
    (await ok(200, `/memberships/${id}`, undefined, admin, undefined, 'GET'))
      .membership.status,
    'ACTIVE',
  );
});

test('M1 explicit future activation preserves approval time, derives scheduled status and rejects inactive Clients', async () => {
  const f = await fixture({ activate: false }),
    id = f.membership.id;
  await ok(
    409,
    `/purchases/${f.purchase.purchaseId}/activate-membership`,
    { startsOn: calendar(-1) },
    admin,
    randomUUID(),
  );
  await ok(
    409,
    `/purchases/${f.purchase.purchaseId}/activate-membership`,
    { startsOn: '2027-02-30' },
    admin,
    randomUUID(),
  );
  const result = await ok(
    200,
    `/purchases/${f.purchase.purchaseId}/activate-membership`,
    { startsOn: calendar(3) },
    admin,
    randomUUID(),
  );
  assert.equal(result.membership.validFrom, calendar(3));
  assert.equal(result.membership.validThrough, calendar(16));
  assert.equal(
    (
      await ok(
        200,
        `/purchases/${f.purchase.purchaseId}/membership`,
        undefined,
        admin,
        undefined,
        'GET',
      )
    ).status,
    'SCHEDULED',
  );
  assert.equal(
    (await ok(200, `/memberships/${id}`, undefined, admin, undefined, 'GET'))
      .membership.status,
    'SCHEDULED',
  );
  await ok(
    409,
    `/purchases/${f.purchase.purchaseId}/activate-membership`,
    {},
    admin,
    randomUUID(),
  );
  const other = await fixture({ activate: false });
  const before = await db.user.findUniqueOrThrow({
    where: { id: users.CLIENT.id },
  });
  await db.user.update({
    where: { id: users.CLIENT.id },
    data: { accountState: 'DISABLED' },
  });
  try {
    const denied = await ok(
      409,
      `/purchases/${other.purchase.purchaseId}/activate-membership`,
      {},
      admin,
      randomUUID(),
    );
    assert.equal(denied.code, 'CLIENT_NOT_ACTIVE');
  } finally {
    await db.user.update({
      where: { id: users.CLIENT.id },
      data: { accountState: before.accountState },
    });
  }
  assert.equal(
    (
      await db.membership.findUniqueOrThrow({
        where: { id: other.membership.id },
      })
    ).status,
    'PENDING_ACTIVATION',
  );
});

test('M1 Membership queue pagination validates the current Client scope and immutable activation independently of termination', async () => {
  const f = await fixture(),
    g = await fixture();
  await assert.rejects(
    runtime.$executeRaw`UPDATE membership SET valid_through=valid_through+1 WHERE id=${f.membership.id}::uuid`,
  );
  const first = await ok(
    200,
    `/memberships?clientId=${users.CLIENT.id}&limit=1`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  assert(first.nextCursor);
  const second = await ok(
    200,
    `/memberships?clientId=${users.CLIENT.id}&limit=1&after=${first.nextCursor}`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  assert.notEqual(first.items[0].id, second.items[0].id);
  const other = await db.user.create({
    data: {
      normalizedEmail: randomUUID() + '@m1.example',
      role: 'CLIENT',
      accountState: 'ACTIVE',
      client: { create: { displayName: 'Other queue' } },
    },
  });
  const foreign = await fixture({ clientId: other.id });
  await ok(
    400,
    `/memberships?clientId=${users.CLIENT.id}&after=${foreign.membership.id}`,
    undefined,
    admin,
    undefined,
    'GET',
  );
  assert.equal(
    (
      await ok(
        200,
        `/memberships?clientId=${other.id}`,
        undefined,
        admin,
        undefined,
        'GET',
      )
    ).items.length,
    1,
  );
});
