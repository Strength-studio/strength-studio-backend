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
const name = 'studio_operations_test_' + randomBytes(6).toString('hex');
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
  const type = await fixtureDb.sessionType.create({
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
  return paymentId;
}
const allocate = (paymentId, purchaseId, amount, installmentId) =>
  ok(201, '/payments/' + paymentId + '/allocations', {
    purchaseId,
    amount,
    ...(installmentId ? { installmentId } : {}),
  });
const reason = 'Explicit fixture evidence review and duplicate-source check';
async function authorized(amount = '100.00', clientId = users.CLIENT.id) {
  const id = await payment(amount, clientId);
  await ok(200, '/payments/' + id + '/authorize', {
    evidenceExceptionReason: reason,
  });
  return id;
}
const position = (id, role = 'ADMIN') =>
  ok(200, '/finance/payments/' + id, undefined, role);
const correction = (body, role = 'ADMIN') =>
  ok(
    201,
    role === 'ADMIN' ? '/finance/corrections' : '/finance/correction-requests',
    { reason, ...body },
    role,
  );
const decision = (id, approve = true) =>
  ok(201, '/finance/corrections/' + id + '/decision', {
    decision: approve ? 'APPROVED' : 'REJECTED',
    reason,
  });
const refund = (id, amount = '40.00', role = 'ADMIN', extra = {}) =>
  ok(
    201,
    '/finance/refunds',
    { paymentId: id, bucket: 'UNAPPLIED', amount, reason, ...extra },
    role,
  );
const approve = (id, amount = '40.00') =>
  ok(201, '/finance/refunds/' + id + '/decision', {
    decision: 'APPROVED',
    amount,
    reason,
  });
const execute = (id) =>
  ok(201, '/finance/refunds/' + id + '/execution', { method: 'CASH', reason });
async function resolve(id, state = 'PAID', actualAmount = '40.00', extra = {}) {
  return ok(201, '/finance/refunds/' + id + '/resolution', {
    state,
    reason,
    ...(['PAID', 'PARTIAL'].includes(state)
      ? {
          actualAmount,
          payoutAt: new Date().toISOString(),
          evidenceRef: randomUUID(),
        }
      : {}),
    ...extra,
  });
}

const {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
  chmodSync,
  rmSync,
  readdirSync,
} = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve: resolvePath } = require('node:path');
const { execFileSync } = require('node:child_process');
const ops = '/operations';
async function unreviewed(amount) {
  return (
    await ok(201, '/payments', {
      clientId: users.CLIENT.id,
      intakeId: randomUUID(),
      amount,
      currency: 'SAR',
      method: 'CASH',
      receivedAt: new Date().toISOString(),
    })
  ).paymentId;
}
test('operational queues use persisted statuses and bounded filter-scoped cursors', async () => {
  const p = await unreviewed('35.00');
  let page = await ok(200, ops + '/queues?kind=PAYMENT_REVIEW&limit=1');
  assert(page.items.some((r) => r.id === p && r.amount === '35.00'));
  assert.equal(page.businessDate, day());
  assert.equal((await req(ops + '/queues?limit=101')).status, 400);
  assert.equal((await req(ops + '/queues?kind=COMMISSION')).status, 400);
  await unreviewed('12.00');
  page = await ok(200, ops + '/queues?kind=PAYMENT_REVIEW&limit=1');
  assert(page.nextCursor);
  assert.equal(
    (await req(ops + '/queues?kind=REFUND_REVIEW&after=' + page.nextCursor))
      .status,
    400,
  );
  const next = await ok(
    200,
    ops + '/queues?kind=PAYMENT_REVIEW&limit=1&after=' + page.nextCursor,
  );
  assert(next.items.every((r) => r.id !== page.items[0].id));
});
test('report separates receipt, authorization, net settlement, credit, holds and actual payout without revenue', async () => {
  const f = await fixture('100.00');
  const p = await authorized('100.00');
  await allocate(p, f.purchase.id, '20.00');
  await ok(201, '/finance/payments/' + p + '/convert-credit', {
    amount: '10.00',
    reason,
  });
  const r = await refund(p, '15.00');
  await approve(r.refundId, '15.00');
  const report = await ok(200, ops + '/report');
  assert.equal(report.currency, 'SAR');
  assert.equal(report.money.authorizedPrincipal, '100.00');
  assert.equal(report.money.netPurchaseSettlement, '20.00');
  assert.equal(report.money.creditBalance, '10.00');
  assert.equal(report.money.refundHolds, '15.00');
  assert.equal(report.money.actualRefundPayout, '0.00');
  assert.equal(report.money.outstandingReceivable, '80.00');
  assert.doesNotMatch(
    JSON.stringify(report),
    /"revenue"|commission|password|token/,
  );
  assert.match(report.money.note, /not revenue/);
});
test('readiness distinguishes schema/database from paused delivery and unattested production backup', async () => {
  const r = await ok(200, ops + '/readiness');
  assert.equal(r.database, 'READY');
  assert.equal(r.migration.expectedApplied, true);
  assert.equal(r.migration.requiredTablesPresent, true);
  assert.equal(r.migration.unfinishedMigrations, '0');
  assert.equal(r.externalEmail, 'PAUSED');
  assert.equal(r.backup.status, 'UNATTESTED');
  assert.equal(r.backup.lastVerifiedProductionRestore, null);
  assert.equal(r.deployment, 'NOT_AUTHORIZED');
  await assert.rejects(runtime.$queryRaw`SELECT * FROM _prisma_migrations`);
});
test('legacy Staff report/export grants, Coach and Client confer no operational or export authority', async () => {
  for (const permission of ['REPORT_READ', 'REPORT_EXPORT', 'AUDIT_READ'])
    await db.staffGrant.create({
      data: {
        staffUserId: users.STAFF.id,
        permission,
        changedById: users.ADMIN.id,
      },
    });
  for (const role of ['STAFF', 'COACH', 'CLIENT', 'OTHER'])
    for (const path of ['/queues', '/report', '/audit', '/readiness'])
      assert.equal((await req(ops + path, undefined, role)).status, 403);
  for (const role of ['STAFF', 'COACH', 'CLIENT'])
    assert.equal(
      (await req(ops + '/exports', { type: 'REPORT', reason: 'Denied' }, role))
        .status,
      403,
    );
});
test('operational audit excludes auth/proof actions and unknown commission details', async () => {
  const included = await db.auditLog.create({
    data: {
      actorId: users.ADMIN.id,
      action: 'FINANCE_POSTED',
      targetType: 'FINANCE_ENTRY',
      targetId: randomUUID(),
      redactedDetails: {
        amount: '1.00',
        currency: 'SAR',
        commissionRate: 'private commission',
        secretProof: 'do not disclose',
        paymentId: { nestedSecret: 'hidden' },
      },
    },
  });
  const excluded = await db.auditLog.create({
    data: {
      actorId: users.ADMIN.id,
      action: 'PASSWORD_RECOVERY_REQUESTED',
      targetType: 'USER',
      targetId: users.CLIENT.id,
      redactedDetails: { secretProof: 'never show' },
    },
  });
  const events = [];
  let after;
  do {
    const page = await ok(
      200,
      ops + '/audit?limit=100' + (after ? '&after=' + after : ''),
    );
    events.push(...page.items);
    after = page.nextCursor;
  } while (after);
  assert(events.some((r) => r.id === included.id));
  assert(!events.some((r) => r.id === excluded.id));
  assert.doesNotMatch(
    JSON.stringify(events),
    /private commission|secretProof|nestedSecret|commissionRate/,
  );
  assert.equal((await req(ops + '/audit?after=' + excluded.id)).status, 400);
});
test('export is a current exporting Admin scoped immutable snapshot with same-key recovery', async () => {
  const key = randomUUID(),
    body = { type: 'REPORT', reason: 'Review persisted snapshot' },
    a = await ok(201, ops + '/exports', body, 'ADMIN', key);
  assert.deepEqual(await ok(201, ops + '/exports', body, 'ADMIN', key), a);
  const snapshot = await ok(200, ops + '/exports/' + a.exportId);
  const before = JSON.stringify(snapshot.content);
  await payment('17.00');
  assert.equal(
    JSON.stringify((await ok(200, ops + '/exports/' + a.exportId)).content),
    before,
  );
  assert.equal(
    await db.operationalExport.count({ where: { id: a.exportId } }),
    1,
  );
  assert.equal(
    await db.auditLog.count({
      where: { action: 'REPORT_EXPORTED', targetId: a.exportId },
    }),
    1,
  );
  assert.equal(
    (await req(ops + '/exports/' + a.exportId, undefined, 'CLIENT')).status,
    403,
  );
  await assert.rejects(
    runtime.operationalExport.update({
      where: { id: a.exportId },
      data: { content: { tampered: true } },
    }),
  );
  await assert.rejects(
    runtime.operationalExport.delete({ where: { id: a.exportId } }),
  );
  assert.equal(
    (
      await req(ops + '/exports', {
        type: 'REPORT',
        limit: 100,
        reason: 'Invalid scope',
      })
    ).status,
    400,
  );
});
test('queue/audit exports retain bounded pagination and exclude unrelated audit domains', async () => {
  const q = await ok(201, ops + '/exports', {
    type: 'QUEUES',
    kind: 'PAYMENT_REVIEW',
    limit: 1,
    reason: 'Review one page',
  });
  const content = (await ok(200, ops + '/exports/' + q.exportId)).content;
  assert.equal(content.items.length, 1);
  assert(content.nextCursor);
  assert(content.items.every((r) => r.kind === 'PAYMENT_REVIEW'));
  const a = await ok(201, ops + '/exports', {
    type: 'AUDIT',
    limit: 1,
    reason: 'Review one operational audit page',
  });
  assert.equal(
    (await ok(200, ops + '/exports/' + a.exportId)).content.items.length,
    1,
  );
});
test('export audit failure rolls back both source artifact and retry outcome', async () => {
  const before = await db.operationalExport.count();
  await db.$executeRawUnsafe(
    "CREATE FUNCTION reject_ops_export_audit() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.action::text='REPORT_EXPORTED' THEN RAISE EXCEPTION 'fixture audit rejection';END IF;RETURN NEW;END$$",
  );
  await db.$executeRawUnsafe(
    'CREATE TRIGGER reject_ops_export_audit BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION reject_ops_export_audit()',
  );
  try {
    assert.equal(
      (
        await req(ops + '/exports', {
          type: 'REPORT',
          reason: 'Atomic audit test',
        })
      ).status,
      500,
    );
    assert.equal(await db.operationalExport.count(), before);
  } finally {
    await db.$executeRawUnsafe(
      'DROP TRIGGER reject_ops_export_audit ON audit_log',
    );
    await db.$executeRawUnsafe('DROP FUNCTION reject_ops_export_audit()');
  }
});
test('encrypted disposable backup restores exact persisted sources; tamper and wrong key fail before database creation', async () => {
  const serviceFixture = await fixture('100.00');
  await ok(
    200,
    '/purchases/' + serviceFixture.purchase.id + '/activate-membership',
    {
      override: true,
      overrideReason: 'Explicit synthetic backup service fixture',
    },
  );
  const membership = await db.membership.findUniqueOrThrow({
    where: { purchaseId: serviceFixture.purchase.id },
  });
  const start = new Date(Date.now() + 86400000);
  const session = await db.scheduledSession.create({
    data: {
      sessionTypeId: serviceFixture.purchase.terms.sessionTypes[0].id,
      coachId: users.COACH.id,
      startsAt: start,
      endsAt: new Date(start.valueOf() + 1800000),
      capacity: 1,
      bufferMinutes: 0,
    },
  });
  const booking = await ok(201, '/bookings', {
    clientId: users.CLIENT.id,
    membershipId: membership.id,
    scheduledSessionId: session.id,
  });
  await ok(204, '/bookings/' + booking.bookingId + '/approve', {});
  const privateDir = mkdtempSync(join(tmpdir(), 'studio-backup-evidence-'));
  chmodSync(privateDir, 0o700);
  const keyFile = join(privateDir, 'key');
  writeFileSync(keyFile, randomBytes(32), { mode: 0o600 });
  const archives = join(privateDir, 'archives');
  mkdirSync(archives, { mode: 0o700 });
  const script = resolvePath(
    __dirname,
    '../../../infra/backup/studio_backup.py',
  );
  const pgBin = process.env.STUDIO_TEST_PG_BIN;
  const env = {
    ...process.env,
    STUDIO_BACKUP_DATABASE_URL: urls.migration.href,
    STUDIO_BACKUP_KEY_FILE: keyFile,
    STUDIO_BACKUP_PG_LIBRARY_PATH: process.env.STUDIO_TEST_PG_LIB ?? '',
    ...(pgBin ? { PATH: pgBin + ':' + process.env.PATH } : {}),
  };
  function cli(args, extra = {}) {
    return JSON.parse(
      execFileSync(
        process.env.STUDIO_BACKUP_PYTHON ?? 'python3',
        [script, ...args],
        {
          env: { ...env, ...extra },
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      ),
    );
  }
  try {
    const b = cli(['backup', '--directory', archives]);
    const restored = cli(['restore', '--archive', b.archive]);
    assert.equal(restored.status, 'VERIFIED_TEST_RESTORE');
    assert.equal(restored.runtimeAppendOnlyVerified, true);
    assert.equal(restored.integrityTotals.ledgerUnits, '5');
    assert.equal(
      restored.counts.finance_entries,
      await db.financeEntry.count(),
    );
    assert(
      restored.counts.memberships > 0 &&
        restored.counts.bookings > 0 &&
        restored.counts.entitlement_entries > 0 &&
        restored.counts.operational_exports > 0,
    );
    const plan = cli(['retention', '--directory', archives]);
    assert.equal(plan.mode, 'DRY_RUN_ONLY');
    assert.equal(plan.wouldDelete.length, 0);
    const wrong = join(privateDir, 'wrong');
    writeFileSync(wrong, randomBytes(32), { mode: 0o600 });
    await assert.rejects(async () =>
      cli(['restore', '--archive', b.archive], {
        STUDIO_BACKUP_KEY_FILE: wrong,
      }),
    );
    const raw = readFileSync(b.archive);
    raw[raw.length - 20] ^= 1;
    writeFileSync(b.archive, raw);
    const manifest = JSON.parse(readFileSync(b.manifest, 'utf8'));
    manifest.sha256 = require('node:crypto')
      .createHash('sha256')
      .update(raw)
      .digest('hex');
    const crypto = require('node:crypto'),
      subkey = crypto
        .createHmac('sha256', readFileSync(keyFile))
        .update('studio-backup-manifest-key-v1')
        .digest();
    delete manifest.manifestMac;
    const canonical = Object.fromEntries(
      Object.keys(manifest)
        .sort()
        .map((k) => [k, manifest[k]]),
    );
    function canonicalJson(v) {
      return v && typeof v === 'object' && !Array.isArray(v)
        ? '{' +
            Object.keys(v)
              .sort()
              .map((k) => JSON.stringify(k) + ':' + canonicalJson(v[k]))
              .join(',') +
            '}'
        : JSON.stringify(v);
    }
    manifest.manifestMac = crypto
      .createHmac('sha256', subkey)
      .update(canonicalJson(canonical))
      .digest('hex');
    writeFileSync(b.manifest, JSON.stringify(manifest));
    await assert.rejects(async () => cli(['restore', '--archive', b.archive]));
    const targets =
      await owner.$queryRaw`SELECT datname FROM pg_database WHERE datname LIKE 'studio_restore_test_%'`;
    assert.equal(targets.length, 0);
    if (process.env.STUDIO_EVIDENCE_DIR)
      writeFileSync(
        join(process.env.STUDIO_EVIDENCE_DIR, 's11-restore-result.json'),
        JSON.stringify({ restored, retention: plan }, null, 2),
      );
  } finally {
    rmSync(privateDir, { recursive: true, force: true });
  }
});
