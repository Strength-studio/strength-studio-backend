const { before, beforeEach, afterEach, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { startApp } = require('../dist/app.js');
const { loadConfig } = require('../dist/platform/config.js');
const { Sessions } = require('../dist/identity/session.service.js');
const { hashPassword } = require('../dist/identity/password.js');
const { riyadhDate } = require('../dist/platform/riyadh-calendar.js');
const { Commands } = require('../dist/platform/commands.js');
const name = 'studio_entitlement_test_' + randomBytes(6).toString('hex');
let owner,
  db,
  runtime,
  urls,
  app,
  base,
  users,
  tokens,
  sequence = 0;
const password = 'entitlement fixture passphrase';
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
    `CREATE DATABASE "${name}" TEMPLATE strength_studio`,
  );
  api.pathname = migration.pathname = '/' + name;
  urls = { api, migration };
  require('./migrate-clone.cjs')(api, migration);
  db = new PrismaClient({ datasourceUrl: migration.href });
  runtime = new PrismaClient({ datasourceUrl: api.href });
  users = {};
  const passwordHash = await hashPassword(password);
  for (const role of ['ADMIN', 'STAFF', 'COACH', 'CLIENT', 'OTHER', 'COACH2']) {
    const r = role === 'OTHER' ? 'CLIENT' : role === 'COACH2' ? 'COACH' : role;
    users[role] = await db.user.create({
      data: {
        role: r,
        accountState: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash,
        normalizedEmail: randomUUID() + '@entitlement.example',
        ...(r === 'CLIENT'
          ? { client: { create: { displayName: role } } }
          : {}),
        ...(r === 'COACH' ? { coach: { create: { displayName: role } } } : {}),
      },
    });
  }
});
beforeEach(async () => {
  app = await startApp({
    ...loadConfig({ ...process.env, DATABASE_URL: urls.api.href }),
    host: '127.0.0.1',
    port: 0,
    attendanceCaptureForTesting: true,
  });
  base = (await app.getUrl()) + '/api/v1';
  tokens = {};
  for (const [role, u] of Object.entries(users))
    tokens[role] = (
      await app.get(Sessions).login(u.normalizedEmail, password)
    ).accessToken;
});
afterEach(async () => app?.close());
after(async () => {
  await Promise.all([db?.$disconnect(), runtime?.$disconnect()]);
  if (owner)
    await owner.$executeRawUnsafe(`DROP DATABASE "${name}" WITH (FORCE)`);
  await owner?.$disconnect();
});
async function req(
  path,
  body,
  role = 'ADMIN',
  key = randomUUID(),
  method = body === undefined ? 'GET' : 'POST',
) {
  const r = await fetch(base + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + tokens[role],
      ...(body === undefined
        ? {}
        : { 'Content-Type': 'application/json', 'Idempotency-Key': key }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: r.status === 204 ? null : await r.json() };
}
async function ok(code, ...args) {
  const r = await req(...args);
  assert.equal(r.status, code, JSON.stringify(r));
  return r.body;
}
async function fixture(
  {
    kind = 'SESSION',
    allowance = 2,
    activatedAt = new Date(Date.now() - 7 * 86400000),
    through = new Date(Date.now() + 4 * 86400000),
    clientId = users.CLIENT.id,
  } = {},
  fixtureDb = db,
) {
  const db = fixtureDb;
  const type = await legacySessionType(db, {
    data: {
      code: randomUUID().toUpperCase(),
      name: 'Entitlement service',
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
      name: 'Entitlement ' + kind,
      description: 'Fixture',
      price: '0.00',
      kind,
      validityDays: 12,
      sessionAllowance: kind === 'SESSION' ? allowance : null,
      eligibility: { create: { sessionTypeId: type.id } },
    },
  });
  await db.packageVersion.update({
    where: { id: version.id },
    data: { publishedAt: activatedAt },
  });
  const [{ terms }] =
    await db.$queryRaw`SELECT purchase_terms_for_version(${version.id}::uuid) AS terms`;
  const purchase = await db.purchase.create({
    data: {
      clientId,
      packageVersionId: version.id,
      type: 'COMPLIMENTARY',
      acceptedById: users.ADMIN.id,
      acceptedAt: activatedAt,
      terms,
      acceptance: {
        create: {
          agreementMethod: 'VERBAL_AGREEMENT',
          agreementEvidence: 'Fixture',
          purpose: 'Fixture',
        },
      },
    },
  });
  const membership = await db.membership.create({
    data: {
      purchaseId: purchase.id,
      status: 'ACTIVE',
      activatedAt,
      validFrom: new Date(riyadhDate(activatedAt) + 'T00:00:00Z'),
      validThrough: new Date(riyadhDate(through) + 'T00:00:00Z'),
      initialSessionAllowance: kind === 'SESSION' ? allowance : null,
    },
  });
  await require('./entitlement-fixture.cjs')(db, membership, users.ADMIN.id);
  const start = Date.now() - ++sequence * 3600000;
  const session = await db.scheduledSession.create({
    data: {
      sessionTypeId: type.id,
      coachId: users.COACH.id,
      startsAt: new Date(start),
      endsAt: new Date(start + 1800000),
      bufferMinutes: 0,
      capacity: 5,
    },
  });
  const booking = await db.booking.create({
    select:{id:true},
    data: {
      clientId,
      membershipId: membership.id,
      scheduledSessionId: session.id,
      status: 'CONFIRMED',
    },
  });
  const path = '/attendance/sessions/' + session.id;
  const submit = () =>
    ok(
      204,
      path + '/submit',
      {
        expectedScheduleRevision: 1,
        entries: [
          { bookingId: booking.id, expectedRevision: 0, outcome: 'ATTENDED' },
        ],
      },
      'COACH',
    );
  const verifyBody = {
    expectedScheduleRevision: 1,
    expectedRevision: 1,
    membershipId: membership.id,
  };
  const verifyPath = path + '/participants/' + booking.id + '/verify';
  return {
    type,
    version,
    purchase,
    membership,
    session,
    booking,
    path,
    submit,
    verifyBody,
    verifyPath,
  };
}
async function balance(id) {
  return (
    (
      await db.entitlementEntry.aggregate({
        where: { membershipId: id },
        _sum: { units: true },
      })
    )._sum.units ?? 0
  );
}
test('activation creates one frozen grant, matching retry replays and TIME activation has no units', async () => {
  for (const kind of ['SESSION', 'TIME']) {
    const f = await fixture({ kind });
    const client = users.OTHER.id;
    const purchase = await db.purchase.create({
      data: {
        clientId: client,
        packageVersionId: f.version.id,
        type: 'COMPLIMENTARY',
        acceptedById: users.ADMIN.id,
        acceptedAt: new Date(),
        terms: f.purchase.terms,
        membership: { create: {} },
        acceptance: {
          create: {
            agreementMethod: 'VERBAL_AGREEMENT',
            agreementEvidence: 'Agreement',
            purpose: 'Test',
          },
        },
      },
    });
    const path = '/purchases/' + purchase.id + '/activate-membership',
      key = randomUUID();
    const first = await ok(200, path, {}, 'ADMIN', key);
    assert.deepEqual(await ok(200, path, {}, 'ADMIN', key), first);
    await ok(409, path, {}, 'ADMIN');
    const entries = await db.entitlementEntry.findMany({
      where: { membershipId: first.membership.id },
    });
    assert.equal(entries.length, kind === 'SESSION' ? 1 : 0);
    if (entries.length) {
      assert.equal(entries[0].units, 2);
      assert(entries[0].activationAuditId);
    }
  }
});
test('verification + debit + audit is atomic, exact Membership scoped and retries cannot debit twice', async () => {
  const f = await fixture(),
    other = await fixture();
  await f.submit();
  const before = await balance(other.membership.id);
  const key = randomUUID();
  await ok(204, f.verifyPath, f.verifyBody, 'ADMIN', key);
  await ok(204, f.verifyPath, f.verifyBody, 'ADMIN', key);
  await ok(409, f.verifyPath, f.verifyBody);
  assert.equal(await balance(f.membership.id), 1);
  assert.equal(await balance(other.membership.id), before);
  const v = await db.attendanceVerification.findFirstOrThrow({
    where: { bookingId: f.booking.id },
  });
  assert.equal(v.membershipId, f.membership.id);
  assert.equal(v.adminId, users.ADMIN.id);
  assert.equal(
    await db.entitlementEntry.count({ where: { verificationId: v.id } }),
    1,
  );
  assert.equal(
    await db.auditLog.count({
      where: { action: 'ATTENDANCE_VERIFIED', targetId: v.id },
    }),
    1,
  );
  const detail = await ok(200, f.path);
  assert.equal(detail.items[0].reviewStatus, 'VERIFIED');
  await ok(409, f.path + '/participants/' + f.booking.id + '/return', {
    expectedScheduleRevision: 1,
    expectedRevision: 1,
    reason: 'Cannot return accepted history',
  });
});
test('concurrent Admin attempts on one participant produce exactly one decision and debit', async () => {
  const f = await fixture();
  await f.submit();
  const results = await Promise.all([
    req(f.verifyPath, f.verifyBody),
    req(f.verifyPath, f.verifyBody),
  ]);
  assert.deepEqual(results.map((x) => x.status).sort(), [204, 409]);
  assert.equal(await balance(f.membership.id), 1);
});
test('last unit across different sessions serializes on the exact Membership', async () => {
  const f = await fixture({ allowance: 1 });
  await f.submit();
  const s = await db.scheduledSession.create({
    data: {
      sessionTypeId: f.type.id,
      coachId: users.COACH2.id,
      startsAt: new Date(Date.now() - 7200000),
      endsAt: new Date(Date.now() - 5400000),
      bufferMinutes: 0,
      capacity: 5,
    },
  });
  const b = await db.booking.create({
    data: {
      clientId: users.CLIENT.id,
      membershipId: f.membership.id,
      scheduledSessionId: s.id,
      status: 'CONFIRMED',
    },
  });
  await ok(
    204,
    '/attendance/sessions/' + s.id + '/submit',
    {
      expectedScheduleRevision: 1,
      entries: [{ bookingId: b.id, expectedRevision: 0, outcome: 'ATTENDED' }],
    },
    'COACH2',
  );
  const results = await Promise.all([
    req(f.verifyPath, f.verifyBody),
    req(
      '/attendance/sessions/' + s.id + '/participants/' + b.id + '/verify',
      f.verifyBody,
    ),
  ]);
  assert.deepEqual(results.map((x) => x.status).sort(), [204, 409]);
  assert.equal(
    results.find((x) => x.status === 409).body.code,
    'INSUFFICIENT_ENTITLEMENT',
  );
  assert.equal(await balance(f.membership.id), 0);
  assert.equal(
    await db.attendanceVerification.count({
      where: { membershipId: f.membership.id },
    }),
    1,
  );
});
test('returned, unsubmitted, stale schedule/revision and wrong Membership cannot verify; reaffirmation preserves history', async () => {
  const f = await fixture();
  await ok(409, f.verifyPath, f.verifyBody);
  await f.submit();
  await ok(409, f.verifyPath, { ...f.verifyBody, expectedRevision: 2 });
  await ok(409, f.verifyPath, { ...f.verifyBody, expectedScheduleRevision: 2 });
  await ok(404, f.verifyPath, { ...f.verifyBody, membershipId: randomUUID() });
  await ok(204, f.path + '/participants/' + f.booking.id + '/return', {
    expectedScheduleRevision: 1,
    expectedRevision: 1,
    reason: 'Recheck participant',
  });
  await ok(409, f.verifyPath, f.verifyBody);
  const history = await ok(200, f.path + '/participants/' + f.booking.id);
  const returned = history.items[0].reviewDecision;
  await ok(
    204,
    f.path + '/participants/' + f.booking.id + '/reaffirm',
    {
      expectedScheduleRevision: 1,
      expectedRevision: 1,
      reviewedReturnId: returned.id,
      outcome: 'ATTENDED',
    },
    'COACH',
  );
  assert.equal(await balance(f.membership.id), 2);
  await ok(409, f.verifyPath, f.verifyBody);
  await ok(204, f.verifyPath, { ...f.verifyBody, expectedRevision: 2 });
  assert.equal(await balance(f.membership.id), 1);
  assert.equal(
    (await ok(200, f.path + '/participants/' + f.booking.id)).items.length,
    2,
  );
});
test('TIME verifies operational evidence with no numerical debit or synthetic balance', async () => {
  const f = await fixture({ kind: 'TIME' });
  await f.submit();
  await ok(204, f.verifyPath, f.verifyBody);
  assert.equal(
    await db.entitlementEntry.count({
      where: { membershipId: f.membership.id },
    }),
    0,
  );
  const view = await ok(
    200,
    '/entitlements/memberships/' + f.membership.id,
    undefined,
    'CLIENT',
  );
  assert.equal(view.balance, null);
  assert.equal(view.usableSessions, null);
});
for (const state of [
  'expired',
  'suspended',
  'terminated',
  'wrong-type',
  'malformed',
  'cancelled',
])
  test(
    'verification rejects ' + state + ' without partial effects',
    async () => {
      const f = await fixture({
        ...(state === 'expired'
          ? {
              activatedAt: new Date(Date.now() - 5 * 86400000),
              through: new Date(Date.now() - 2 * 86400000),
            }
          : {}),
      });
      await f.submit();
      if (state === 'suspended')
        await db.membership.update({
          where: { id: f.membership.id },
          data: {
            suspendedFrom: new Date(
              riyadhDate(f.session.startsAt) + 'T00:00:00Z',
            ),
          },
        });
      if (state === 'terminated')
        await db.membership.update({
          where: { id: f.membership.id },
          // ADV-03: Terminate before the served session ended so post/mid-session termination rejects verification.
          data: { terminatedAt: new Date(f.session.startsAt.valueOf() + 1000) },
        });
      if (state === 'wrong-type')
        await db.purchase.update({
          where: { id: f.purchase.id },
          data: { terms: { ...f.purchase.terms, sessionTypes: [] } },
        });
      if (state === 'malformed')
        await db.membership.update({
          where: { id: f.membership.id },
          data: { initialSessionAllowance: null },
        });
      if (state === 'cancelled')
        await db.booking.update({
          where: { id: f.booking.id },
          data: { status: 'CANCELLED' },
        });
      await ok(409, f.verifyPath, f.verifyBody);
      assert.equal(await balance(f.membership.id), 2);
      assert.equal(
        await db.attendanceVerification.count({
          where: { bookingId: f.booking.id },
        }),
        0,
      );
    },
  );
test('Admin only verification/adjustment and Client own reads redact internal evidence', async () => {
  const f = await fixture();
  await f.submit();
  for (const role of ['STAFF', 'COACH', 'CLIENT']) {
    await ok(403, f.verifyPath, f.verifyBody, role);
    await ok(403, '/attendance/verification-queue', undefined, role);
    await ok(
      403,
      '/entitlements/memberships/' + f.membership.id + '/adjustments',
      { units: 1, expectedBalance: 2, reason: 'Test', kind: 'ADJUSTMENT' },
      role,
    );
  }
  await ok(
    404,
    '/entitlements/memberships/' + f.membership.id,
    undefined,
    'OTHER',
  );
  await ok(
    403,
    '/entitlements/memberships?clientId=' + users.OTHER.id,
    undefined,
    'CLIENT',
  );
  const view = await ok(
    200,
    '/entitlements/memberships/' + f.membership.id,
    undefined,
    'CLIENT',
  );
  assert(!JSON.stringify(view).includes('reason'));
  assert(!JSON.stringify(view).includes('auditId'));
  assert.equal(view.balance, 2);
});
test('reasoned adjustment/reversal preserves originals and rejects duplicate/negative/stale effects', async () => {
  const f = await fixture();
  const root = '/entitlements/memberships/' + f.membership.id;
  const key = randomUUID(),
    body = {
      units: 3,
      expectedBalance: 2,
      reason: 'Approved separate service grant',
      kind: 'ADJUSTMENT',
    };
  const entry = await ok(201, root + '/adjustments', body, 'ADMIN', key);
  assert.deepEqual(
    await ok(201, root + '/adjustments', body, 'ADMIN', key),
    entry,
  );
  assert.equal(await balance(f.membership.id), 5);
  await ok(409, root + '/adjustments', body);
  await ok(409, root + '/adjustments', {
    ...body,
    expectedBalance: 5,
    units: -6,
  });
  await ok(201, root + '/entries/' + entry.entryId + '/reverse', {
    reason: 'Reverse exact grant',
  });
  await ok(409, root + '/entries/' + entry.entryId + '/reverse', {
    reason: 'Again',
  });
  assert.equal(await balance(f.membership.id), 2);
  assert.equal(
    (
      await db.entitlementEntry.findUniqueOrThrow({
        where: { id: entry.entryId },
      })
    ).units,
    3,
  );
});
test('E3 entitlement reversal rejects an overflowing balance without changing ledger or audit', async () => {
  const f = await fixture();
  const root = '/entitlements/memberships/' + f.membership.id;
  const debit = await ok(201, root + '/adjustments', {
    units: -1, expectedBalance: 2, kind: 'CORRECTION', reason: 'Correct one unit',
  });
  await ok(201, root + '/adjustments', {
    units: 2147483646, expectedBalance: 1, kind: 'ADJUSTMENT', reason: 'Approved maximum balance',
  });
  const entries = await db.entitlementEntry.count({ where: { membershipId: f.membership.id } });
  const audits = await db.auditLog.count({ where: { action: 'ENTITLEMENT_ADJUSTED' } });
  const key = randomUUID();
  const path = root + '/entries/' + debit.entryId + '/reverse';
  const body = { reason: 'Reverse correction after subsequent grant' };
  const rejected = await req(path, body, 'ADMIN', key);
  assert.equal(rejected.status, 409, JSON.stringify(rejected));
  assert.equal(rejected.body.code, 'INSUFFICIENT_ENTITLEMENT');
  assert.equal(await balance(f.membership.id), 2147483647);
  assert.equal(await db.entitlementEntry.count({ where: { membershipId: f.membership.id } }), entries);
  assert.equal(await db.auditLog.count({ where: { action: 'ENTITLEMENT_ADJUSTED' } }), audits);
  await ok(201, root + '/adjustments', {
    units: -1, expectedBalance: 2147483647, kind: 'CORRECTION', reason: 'Make room for exact reversal',
  });
  await ok(201, path, body, 'ADMIN', key);
  assert.equal(await balance(f.membership.id), 2147483647);
  assert.equal(await db.entitlementEntry.count({ where: { reversesId: debit.entryId } }), 1);
});
test('audit failure rolls back verification, ledger and idempotency outcome', async () => {
  const f = await fixture();
  await f.submit();
  const commands = app.get(Commands),
    original = commands.run.bind(commands);
  commands.run = (input) =>
    original({
      ...input,
      write: async (tx) => {
        const proxy = new Proxy(tx, {
          get(target, name) {
            if (name === 'auditLog')
              return {
                ...target.auditLog,
                create() {
                  throw new Error('injected audit failure');
                },
              };
            return Reflect.get(target, name);
          },
        });
        return input.write(proxy);
      },
    });
  const key = randomUUID();
  await ok(500, f.verifyPath, f.verifyBody, 'ADMIN', key);
  commands.run = original;
  assert.equal(
    await db.attendanceVerification.count({
      where: { bookingId: f.booking.id },
    }),
    0,
  );
  assert.equal(await balance(f.membership.id), 2);
  assert.equal(await db.idempotencyKey.count({ where: { key } }), 0);
  await ok(204, f.verifyPath, f.verifyBody, 'ADMIN', key);
});
test('database runtime cannot alter ledger history, duplicate grants, use another Membership source or verify without a debit', async () => {
  const f = await fixture();
  await f.submit();
  const entry = await db.entitlementEntry.findFirstOrThrow({
    where: { membershipId: f.membership.id },
  });
  await assert.rejects(
    runtime.entitlementEntry.update({
      where: { id: entry.id },
      data: { units: 99 },
    }),
  );
  await assert.rejects(
    runtime.entitlementEntry.delete({ where: { id: entry.id } }),
  );
  const { id, createdAt, ...copy } = entry;
  await assert.rejects(
    runtime.entitlementEntry.create({
      data: { ...copy, sourceKey: randomUUID() },
    }),
  );
  const revision = await db.attendanceRevision.findFirstOrThrow({
    where: { bookingId: f.booking.id },
  });
  await assert.rejects(
    runtime.attendanceVerification.create({
      data: {
        bookingId: f.booking.id,
        revisionId: revision.id,
        membershipId: f.membership.id,
        adminId: users.ADMIN.id,
        scheduleRevision: 1,
        policyRef: 'M23-S5-ATTENDED-v1',
      },
    }),
  );
  assert.equal(
    await db.attendanceVerification.count({
      where: { bookingId: f.booking.id },
    }),
    0,
  );
});
test('queue filters and pagination expose actual states and commit-aware balances', async () => {
  const f = await fixture();
  await f.submit();
  const pending = await ok(
    200,
    '/attendance/verification-queue?clientId=' +
      users.CLIENT.id +
      '&membershipId=' +
      f.membership.id,
  );
  assert.equal(pending.items.length, 1);
  assert.equal(pending.items[0].balance, 2);
  await ok(204, f.verifyPath, f.verifyBody);
  assert.equal(
    (
      await ok(
        200,
        '/attendance/verification-queue?membershipId=' + f.membership.id,
      )
    ).items.length,
    0,
  );
  assert.equal(
    (
      await ok(
        200,
        '/attendance/verification-queue?status=VERIFIED&membershipId=' +
          f.membership.id,
      )
    ).items.length,
    1,
  );
});

test('upgrade adopts only exact legacy activation grants, is repeatable and leaves unmatched history quarantined', async () => {
  const upgradeName =
    'studio_entitlement_upgrade_test_' + randomBytes(6).toString('hex');
  const api = new URL(urls.api),
    migration = new URL(urls.migration);
  api.pathname = migration.pathname = '/' + upgradeName;
  await owner.$executeRawUnsafe(
    `CREATE DATABASE "${upgradeName}"`,
  );
  require('./migrate-baseline.cjs')(api,migration);
  const historical = new PrismaClient({ datasourceUrl: migration.href });
  try {
    for (const [label, u] of Object.entries(users)) {
      const role = u.role;
      await historical.user.create({
        data: {
          id: u.id,
          role,
          normalizedEmail: u.normalizedEmail,
          accountState: 'ACTIVE',
          emailVerifiedAt: new Date(),
          ...(role === 'CLIENT'
            ? { client: { create: { displayName: label } } }
            : {}),
          ...(role === 'COACH'
            ? { coach: { create: { displayName: label } } }
            : {}),
        },
      });
    }
    const f = await fixture({}, historical);
    // Deliberately omit matching immutable activation evidence for the second row.
    const bad = await fixture({}, historical);
    await historical.auditLog.deleteMany({
      where: { targetId: bad.membership.id },
    });
    require('./migrate-clone.cjs')(api, migration);
    require('./migrate-clone.cjs')(api, migration);
    assert.equal(
      await historical.entitlementEntry.count({
        where: { membershipId: f.membership.id },
      }),
      1,
    );
    assert.equal(
      await historical.entitlementEntry.count({
        where: { membershipId: bad.membership.id },
      }),
      0,
    );
    assert.equal(await historical.attendanceVerification.count(), 0);
  } finally {
    await historical.$disconnect();
    await owner.$executeRawUnsafe(
      `DROP DATABASE "${upgradeName}" WITH (FORCE)`,
    );
  }
});

test('verification replaces commitment accounting once and an explicit reversal restores units without reverification', async () => {
  const f = await fixture();
  await f.submit();
  await ok(204, f.verifyPath, f.verifyBody);
  const s = await db.scheduledSession.create({
    data: {
      sessionTypeId: f.type.id,
      coachId: users.COACH2.id,
      startsAt: new Date(Date.now() + 86400000),
      endsAt: new Date(Date.now() + 86400000 + 1800000),
      bufferMinutes: 0,
      capacity: 1,
    },
  });
  const choices = await ok(
    200,
    '/clients/' +
      users.CLIENT.id +
      '/booking-memberships?scheduledSessionId=' +
      s.id,
  );
  const choice = choices.find((x) => x.membershipId === f.membership.id);
  assert.equal(choice.confirmedCommitments, 0);
  assert.equal(choice.remainingCommitments, 1);
  const entry = await db.entitlementEntry.findFirstOrThrow({
    where: { membershipId: f.membership.id, kind: 'CONSUMPTION' },
  });
  await ok(
    201,
    '/entitlements/memberships/' +
      f.membership.id +
      '/entries/' +
      entry.id +
      '/reverse',
    { reason: 'Independent approved service correction' },
  );
  const view = await ok(
    200,
    '/entitlements/memberships/' + f.membership.id,
    undefined,
    'CLIENT',
  );
  assert.equal(view.balance, 2);
  assert.equal(view.usedSessions, 0);
  await ok(409, f.verifyPath, f.verifyBody);
  assert.equal(await balance(f.membership.id), 2);
});
test('default configuration keeps verification closed even with existing submitted test evidence', async () => {
  const f = await fixture();
  await f.submit();
  await app.close();
  app = await startApp({
    ...loadConfig({ ...process.env, DATABASE_URL: urls.api.href }),
    host: '127.0.0.1',
    port: 0,
  });
  base = (await app.getUrl()) + '/api/v1';
  const result = await ok(409, f.verifyPath, f.verifyBody);
  assert.equal(result.code, 'WORKFLOW_NOT_ENABLED');
  assert.equal(await balance(f.membership.id), 2);
});

// Historical upgrade fixtures run before metadata columns exist. Insert only the original columns.
async function legacySessionType(database, {data}) {
 const [row]=await database.$queryRaw`INSERT INTO session_type(code,name,mode) VALUES(${data.code},${data.name},${data.mode}::session_type_mode) RETURNING id,created_at AS "createdAt",code,name,mode,archived_at AS "archivedAt"`;
 return row;
}
