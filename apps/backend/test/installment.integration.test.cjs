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
const name = 'studio_installment_test_' + randomBytes(6).toString('hex');
let owner,
  db,
  runtime,
  urls,
  app,
  base,
  users,
  tokens,
  sequence = 0;
const password = 'installment fixture passphrase';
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
  price = '100.00',
  clientId = users.CLIENT.id,
  fixtureDb = db,
) {
  const type = await legacySessionType(fixtureDb, {
    data: {
      code: randomUUID().toUpperCase(),
      name: 'Installment service',
      mode: 'GROUP',
    },
  });
  const offer = await fixtureDb.package.create({
    data: { code: randomUUID().toUpperCase() },
  });
  const version = await fixtureDb.packageVersion.create({
    data: {
      packageId: offer.id,
      version: 1,
      name: 'Installment package',
      description: 'Agreed fixture',
      price,
      kind: 'SESSION',
      validityDays: 30,
      sessionAllowance: 5,
      eligibility: { create: { sessionTypeId: type.id } },
    },
  });
  await fixtureDb.packageVersion.update({
    where: { id: version.id },
    data: { publishedAt: new Date() },
  });
  const [{ terms }] =
    await fixtureDb.$queryRaw`SELECT purchase_terms_for_version(${version.id}::uuid) AS terms`;
  const purchase = await fixtureDb.purchase.create({
    data: {
      clientId,
      packageVersionId: version.id,
      type: price === '0.00' ? 'COMPLIMENTARY' : 'POSITIVE_PRICE',
      acceptedById: users.ADMIN.id,
      acceptedAt: new Date(),
      terms,
      acceptance: {
        create: {
          agreementMethod: 'VERBAL_AGREEMENT',
          agreementEvidence: 'Original agreement',
          purpose: 'Fixture',
        },
      },
    },
  });
  return { purchase, root: '/finance/purchases/' + purchase.id };
}
const day = (offset = 0) =>
  riyadhDate(new Date(Date.now() + offset * 86400000));
const schedule = (
  lines = [
    ['40.00', day(-1)],
    ['60.00', day(2)],
  ],
) => ({
  installments: lines.map(([amount, dueOn]) => ({ amount, dueOn })),
  agreementEvidence: 'Separately agreed installment schedule, reference 12',
});
async function plan(f, lines) {
  await ok(201, f.root + '/installments', schedule(lines));
  return ok(200, f.root);
}
async function payment(amount = '100.00', clientId = users.CLIENT.id) {
  const { paymentId } = await ok(201, '/payments', {
    clientId,
    intakeId: randomUUID(),
    amount,
    currency: 'SAR',
    method: 'CASH',
    receivedAt: new Date(Date.now() - 1000).toISOString(),
    reference: randomUUID(),
  });
  await ok(200, '/payments/' + paymentId + '/verify', {});
  await ok(200,'/payments/'+paymentId+'/authorize',{evidenceExceptionReason:'Explicit fixture source review'});
  return paymentId;
}
const allocate = (paymentId, purchaseId, amount, installmentId) =>
  ok(201, '/payments/' + paymentId + '/allocations', {
    purchaseId,
    amount,
    ...(installmentId ? { installmentId } : {}),
  });
test('immutable agreed schedule reconciles exactly, retries once and never alters purchase terms or service', async () => {
  const f = await fixture(),
    original = await db.purchase.findUniqueOrThrow({
      where: { id: f.purchase.id },
    }),
    body = schedule(),
    key = randomUUID();
  await ok(409, f.root + '/installments', schedule([['99.99', day()]]));
  assert.equal(
    await db.installmentPlan.count({ where: { purchaseId: f.purchase.id } }),
    0,
  );
  const first = await ok(201, f.root + '/installments', body, 'ADMIN', key);
  assert.deepEqual(
    await ok(201, f.root + '/installments', body, 'ADMIN', key),
    first,
  );
  await ok(409, f.root + '/installments', body);
  const view = await ok(200, f.root);
  assert.deepEqual(
    view.installments.map((i) => i.scheduledAmount),
    ['40.00', '60.00'],
  );
  assert.equal(view.outstandingAmount, '100.00');
  assert.equal(view.overdueAmount, '40.00');
  assert.equal(view.installments[0].status, 'OVERDUE');
  assert.equal(view.installments[1].status, 'DUE');
  assert.deepEqual(
    await db.purchase.findUniqueOrThrow({ where: { id: f.purchase.id } }),
    original,
  );
  assert.equal(
    await db.membership.count({ where: { purchaseId: f.purchase.id } }),
    0,
  );
  assert.equal(
    await db.paymentAllocation.count({ where: { purchaseId: f.purchase.id } }),
    0,
  );
});
test('schedule rejects malformed dates, zero/negative amounts, unsupported query/fields and paid purchases', async () => {
  const f = await fixture();
  await ok(400, f.root + '/installments', schedule([['100.00', '2026-02-30']]));
  await ok(400, f.root + '/installments', schedule([['0', day()]]));
  await ok(400, f.root + '/installments', schedule([['-100', day()]]));
  await ok(400, f.root + '/installments?extra=yes', schedule());
  await ok(400, f.root + '/installments', { ...schedule(), currency: 'USD' });
  const p = await payment();
  await allocate(p, f.purchase.id, '10.00');
  const result = await ok(409, f.root + '/installments', schedule());
  assert.equal(result.code, 'INSTALLMENT_UNAPPORTIONED_FUNDS');
  const free = await fixture('0.00');
  await ok(409, free.root + '/installments', schedule([['100.00', day()]]));
});
test('Admin due-date revision preserves original date/amount and safe Client history with replay and concurrency checks', async () => {
  const f = await fixture(),
    view = await plan(f),
    i = view.installments[0],
    path = '/finance/installments/' + i.id + '/due-date';
  const original = await db.installment.findUniqueOrThrow({
      where: { id: i.id },
    }),
    body = {
      expectedRevision: 0,
      dueOn: day(3),
      reason: 'Private Admin note: documented extension',
    },
    key = randomUUID();
  const first = await ok(201, path, body, 'ADMIN', key);
  assert.deepEqual(await ok(201, path, body, 'ADMIN', key), first);
  await ok(409, path, body);
  await ok(400, path, { ...body, expectedRevision: 1, reason: ' ' });
  const client = await ok(200, f.root, undefined, 'CLIENT');
  assert.equal(client.installments[0].originalDueOn, i.originalDueOn);
  assert.equal(client.installments[0].effectiveDueOn, day(3));
  assert.equal(client.overdueAmount, '0.00');
  assert.doesNotMatch(
    JSON.stringify(client),
    /Private Admin note|reason|actorId|agreementEvidence/,
  );
  const admin = await ok(200, f.root);
  assert.equal(admin.installments[0].dueHistory[0].reason, body.reason);
  assert.deepEqual(
    await db.installment.findUniqueOrThrow({ where: { id: i.id } }),
    original,
  );
  const results = await Promise.all([
    req(path, { expectedRevision: 1, dueOn: day(4), reason: 'One' }),
    req(path, { expectedRevision: 1, dueOn: day(5), reason: 'Two' }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const history = await ok(
    200,
    '/finance/installments/' + i.id + '/history?limit=1',
    undefined,
    'CLIENT',
  );
  assert(history.nextCursor);
  const next = await ok(
    200,
    '/finance/installments/' +
      i.id +
      '/history?limit=1&after=' +
      history.nextCursor,
    undefined,
    'CLIENT',
  );
  assert.notEqual(next.items[0].id, history.items[0].id);
  assert.doesNotMatch(JSON.stringify(next), /reason|actorId/);
});
test('explicit installment allocations support partial/full settlement and count once at purchase level', async () => {
  const f = await fixture(),
    view = await plan(f),
    [a, b] = view.installments,
    p = await payment();
  await allocate(p, f.purchase.id, '10.00', a.id);
  let current = await ok(200, f.root);
  assert.equal(current.settledAmount, '10.00');
  assert.equal(current.installments[0].outstandingAmount, '30.00');
  assert.equal(current.overdueAmount, '30.00');
  await allocate(p, f.purchase.id, '30.00', a.id);
  await allocate(p, f.purchase.id, '60.00', b.id);
  current = await ok(200, f.root, undefined, 'CLIENT');
  assert.equal(current.settledAmount, '100.00');
  assert.equal(current.outstandingAmount, '0.00');
  assert.equal(current.overdueAmount, '0.00');
  assert(current.installments.every((i) => i.status === 'SETTLED'));
  assert.equal(current.allocations.length, 3);
});
test('multiple receipts serialize on the installment and cannot over-allocate its remaining balance', async () => {
  const f = await fixture(),
    view = await plan(f),
    i = view.installments[1];
  const [p1, p2] = await Promise.all([payment('80.00'), payment('80.00')]);
  const body = {
    purchaseId: f.purchase.id,
    installmentId: i.id,
    amount: '40.00',
  };
  const results = await Promise.all([
    req('/payments/' + p1 + '/allocations', body),
    req('/payments/' + p2 + '/allocations', body),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(
    results.find((r) => r.status === 409).body.code,
    'INSTALLMENT_OVERALLOCATED',
  );
  assert.equal((await ok(200, f.root)).settledAmount, '40.00');
});
test('installment target and exact Client/purchase/receipt scope are enforced in API and database', async () => {
  const f = await fixture(),
    g = await fixture(),
    v = await plan(f),
    w = await plan(g),
    p = await payment();
  assert.equal(
    (
      await ok(409, '/payments/' + p + '/allocations', {
        purchaseId: f.purchase.id,
        amount: '1.00',
      })
    ).code,
    'INSTALLMENT_TARGET_REQUIRED',
  );
  assert.equal(
    (
      await ok(409, '/payments/' + p + '/allocations', {
        purchaseId: f.purchase.id,
        installmentId: w.installments[0].id,
        amount: '1.00',
      })
    ).code,
    'INSTALLMENT_TARGET_MISMATCH',
  );
  await assert.rejects(
    runtime.$executeRaw`INSERT INTO payment_allocation(payment_id,purchase_id,installment_id,amount,allocated_by) VALUES(${p}::uuid,${f.purchase.id}::uuid,${w.installments[0].id}::uuid,1,${users.ADMIN.id}::uuid)`,
  );
  const foreign = await payment('100.00', users.OTHER.id);
  await ok(409, '/payments/' + foreign + '/allocations', {
    purchaseId: f.purchase.id,
    installmentId: v.installments[0].id,
    amount: '1.00',
  });
  const free = await fixture('0.00');
  assert.equal(
    (
      await ok(409, '/payments/' + p + '/allocations', {
        purchaseId: free.purchase.id,
        amount: '1.00',
      })
    ).code,
    'PAYMENT_ALLOCATION_EXCEEDS_PURCHASE_PRICE',
  );
});
test('Client reads are own-only and Staff/Coach cannot read finance or manage installments with legacy grants', async () => {
  const f = await fixture(),
    view = await plan(f);
  for (const role of ['STAFF', 'COACH', 'CLIENT']) {
    await ok(403, f.root + '/installments', schedule(), role);
    await ok(
      403,
      '/finance/installments/' + view.installments[0].id + '/due-date',
      { expectedRevision: 0, dueOn: day(3), reason: 'No authority' },
      role,
    );
    if (role !== 'CLIENT') await ok(403, '/finance/purchases', undefined, role);
  }
  await db.staffGrant.createMany({
    data: ['FINANCE_READ', 'INSTALLMENT_MANAGE'].map((permission) => ({
      staffUserId: users.STAFF.id,
      permission,
      changedById: users.ADMIN.id,
    })),
  });
  await ok(403, f.root, undefined, 'STAFF');
  await ok(404, f.root, undefined, 'OTHER');
  await ok(
    404,
    '/finance/installments/' + view.installments[0].id + '/history',
    undefined,
    'OTHER',
  );
  await ok(
    403,
    '/finance/purchases?clientId=' + users.OTHER.id,
    undefined,
    'CLIENT',
  );
});
test('overdue uses backend Riyadh dates, only unpaid installments and scoped pagination', async () => {
  const f = await fixture(),
    view = await plan(f, [
      ['30.00', day(-1)],
      ['30.00', day()],
      ['40.00', day(1)],
    ]),
    p = await payment('30.00');
  const page = await ok(
    200,
    '/finance/purchases?overdue=true&clientId=' + users.CLIENT.id + '&limit=1',
  );
  assert.equal(page.businessDate, day());
  assert(page.items.every((x) => Number(x.overdueAmount) > 0));
  await allocate(p, f.purchase.id, '30.00', view.installments[0].id);
  const current = await ok(200, f.root);
  assert.equal(current.overdueAmount, '0.00');
  assert.equal(current.installments[1].status, 'DUE');
  assert.equal(current.outstandingAmount, '70.00');
  const noOverdue = await ok(
    200,
    '/finance/purchases?overdue=false&clientId=' + users.CLIENT.id,
  );
  assert(noOverdue.items.some((x) => x.id === f.purchase.id));
  await ok(400, '/finance/purchases?after=' + randomUUID());
});
test('runtime cannot rewrite installment facts or commit extra lines/partial schedules; audit failure rolls back', async () => {
  const f = await fixture(),
    view = await plan(f),
    i = view.installments[0],
    planId = view.planId;
  await assert.rejects(
    runtime.installment.update({
      where: { id: i.id },
      data: { scheduledAmount: '1.00' },
    }),
  );
  await assert.rejects(runtime.installment.delete({ where: { id: i.id } }));
  await assert.rejects(
    runtime.installmentPlan.update({
      where: { id: planId },
      data: { agreementEvidence: 'Rewrite' },
    }),
  );
  await assert.rejects(
    runtime.installment.create({
      data: {
        planId,
        purchaseId: f.purchase.id,
        sequence: 3,
        originalDueOn: new Date(day() + 'T00:00:00Z'),
        scheduledAmount: '1.00',
      },
    }),
  );
  const next = await fixture();
  await db.$executeRaw`ALTER TABLE audit_log ADD CONSTRAINT reject_installment_test CHECK(action<>'INSTALLMENT_SCHEDULE_CREATED') NOT VALID`;
  const key = randomUUID();
  try {
    await ok(500, next.root + '/installments', schedule(), 'ADMIN', key);
  } finally {
    await db.$executeRaw`ALTER TABLE audit_log DROP CONSTRAINT reject_installment_test`;
  }
  assert.equal(
    await db.installmentPlan.count({ where: { purchaseId: next.purchase.id } }),
    0,
  );
  assert.equal(await db.idempotencyKey.count({ where: { key } }), 0);
  await ok(201, next.root + '/installments', schedule(), 'ADMIN', key);
});

test('concurrent schedule creation has one immutable winner and no partial lines', async () => {
  const f = await fixture();
  const results = await Promise.all([
    req(f.root + '/installments', schedule()),
    req(f.root + '/installments', schedule()),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(
    await db.installmentPlan.count({ where: { purchaseId: f.purchase.id } }),
    1,
  );
  assert.equal(
    await db.installment.count({ where: { purchaseId: f.purchase.id } }),
    2,
  );
});
test('migration preserves existing receipt/allocation sources without inventing installments', async () => {
  const upgradeName =
    'studio_installment_upgrade_test_' + randomBytes(6).toString('hex');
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
      await historical.user.create({
        data: {
          id: u.id,
          role: u.role,
          normalizedEmail: u.normalizedEmail,
          accountState: 'ACTIVE',
          emailVerifiedAt: new Date(),
          ...(u.role === 'CLIENT'
            ? { client: { create: { displayName: label } } }
            : {}),
        },
      });
    }
    const f = await fixture('100.00', users.CLIENT.id, historical);
    const now = new Date();
    const p = await historical.payment.create({
      data: {
        intakeId: randomUUID(),
        clientId: users.CLIENT.id,
        recordedById: users.ADMIN.id,
        verifiedById: users.ADMIN.id,
        amount: '50.00',
        currency: 'SAR',
        method: 'CASH',
        status: 'VERIFIED',
        receivedAt: now,
        verifiedAt: now,
      },
    });
    const [a] =
      await historical.$queryRaw`INSERT INTO payment_allocation(payment_id,purchase_id,amount,allocated_by) VALUES(${p.id}::uuid,${f.purchase.id}::uuid,10,${users.ADMIN.id}::uuid) RETURNING id,amount,created_at`;
    require('./migrate-clone.cjs')(api, migration);
    require('./migrate-clone.cjs')(api, migration);
    const saved = await historical.paymentAllocation.findUniqueOrThrow({
      where: { id: a.id },
    });
    assert.equal(saved.amount.toFixed(2), a.amount.toFixed(2));
    assert.equal(saved.createdAt.valueOf(), a.created_at.valueOf());
    assert.equal(saved.installmentId, null);
    assert.equal(await historical.installment.count(), 0);
    assert.equal(await historical.installmentPlan.count(), 0);
  } finally {
    await historical.$disconnect();
    await owner.$executeRawUnsafe(
      `DROP DATABASE "${upgradeName}" WITH (FORCE)`,
    );
  }
});

// Historical upgrade fixtures run before metadata columns exist. Insert only the original columns.
async function legacySessionType(database, {data}) {
 const [row]=await database.$queryRaw`INSERT INTO session_type(code,name,mode) VALUES(${data.code},${data.name},${data.mode}::session_type_mode) RETURNING id,created_at AS "createdAt",code,name,mode,archived_at AS "archivedAt"`;
 return row;
}
