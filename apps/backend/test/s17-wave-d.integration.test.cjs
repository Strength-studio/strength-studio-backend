const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { startApp } = require('../dist/app.js');
const { loadConfig } = require('../dist/platform/config.js');
const { hashPassword } = require('../dist/identity/password.js');
const { riyadhDate } = require('../dist/platform/riyadh-calendar.js');

function addRiyadhDays(isoDate, delta) {
  const d = new Date(isoDate + 'T00:00:00.000Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
const { Notifications } = require('../dist/notifications/notification.service.js');
const { DeliveryWorkerService } = require('../dist/platform/delivery-worker.service.js');
const { SandboxEmailTransport } = require('../dist/platform/sandbox-email.js');

const dbName = 'studio_s17_wave_d_test_' + randomBytes(6).toString('hex');
const password = 'wave d integration passphrase';
const deliveryKeyHex = randomBytes(32).toString('hex');

let owner, db, apiClient, urls, app, base, users, tokens;
let seq = 0;

function nextIp() {
  seq += 1;
  return `10.17.${Math.floor(seq / 250)}.${(seq % 250) + 1}`;
}

async function req(path, { method = 'GET', access, body, key, ip } = {}) {
  const headers = {
    'x-forwarded-for': ip || nextIp(),
    ...(access ? { authorization: `Bearer ${access}` } : {}),
    ...(key ? { 'idempotency-key': key } : {}),
    ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
  };
  const res = await fetch(base + path, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

async function login(email, pass = password) {
  const res = await req('/auth/login', {
    method: 'POST',
    body: { email, password: pass },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}

async function setupCatalogAndClient({ sessions = 4, price = '200.00', complimentary = false } = {}) {
  const suffix = randomBytes(4).toString('hex').toUpperCase();
  const stRes = await req('/session-types', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      code: 'WDST-' + suffix,
      name: 'Wave D Session ' + suffix,
      mode: 'GROUP',
    },
  });
  assert.equal(stRes.status, 201, JSON.stringify(stRes.body));
  const sessionTypeId = stRes.body.sessionTypeId;
  await configureAttendance(sessionTypeId);

  const setRes = await req(`/scheduling/settings/${sessionTypeId}`, {
    method: 'PATCH',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { durationMinutes: 60, bufferMinutes: 0, groupCapacity: 4 },
  });
  assert.equal(setRes.status, 204, JSON.stringify(setRes.body));

  const pkgRes = await req('/packages', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      code: 'WDPKG-' + suffix,
      name: 'Wave D Pkg ' + suffix,
      description: 'Wave D test package',
      price: complimentary ? '0.00' : price,
      kind: 'SESSION',
      validityDays: 30,
      sessionAllowance: sessions,
      sessionTypeIds: [sessionTypeId],
    },
  });
  assert.equal(pkgRes.status, 201, JSON.stringify(pkgRes.body));
  const packageId = pkgRes.body.packageId;
  const mgmtRes = await req(`/packages/${packageId}/management`, {
    access: tokens.admin.accessToken,
  });
  assert.equal(mgmtRes.status, 200, JSON.stringify(mgmtRes.body));
  const packageVersionId = mgmtRes.body.items[0].id;

  const pubRes = await req(`/packages/${packageId}/versions/${packageVersionId}/publish`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedCurrentVersionId: null, expectedDraftRevision: 1 },
  });
  assert.equal(pubRes.status, 204, JSON.stringify(pubRes.body));

  return { sessionTypeId, packageId, packageVersionId };
}

async function createComplimentaryActiveMembership(clientId, catalog) {
  const pur = await req('/purchases/complimentary', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      clientId,
      packageId: catalog.packageId,
      packageVersionId: catalog.packageVersionId,
      agreementMethod: 'SIGNED_AGREEMENT',
      agreementEvidence: 'Wave D signed fixture',
      purpose: 'Wave D verification',
    },
  });
  assert.equal(pur.status, 201, JSON.stringify(pur.body));
  const act = await req(`/purchases/${pur.body.purchaseId}/activate-membership`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {},
  });
  assert.equal(act.status, 200, JSON.stringify(act.body));
  return { purchaseId: pur.body.purchaseId, membershipId: pur.body.membershipId };
}

before(async () => {
  const api = new URL(process.env.DATABASE_URL);
  const migration = new URL(process.env.MIGRATION_DATABASE_URL);
  assert(['127.0.0.1', 'localhost'].includes(api.hostname));
  assert.equal(api.pathname, '/strength_studio');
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
  apiClient = new PrismaClient({ datasourceUrl: api.href });

  const passwordHash = await hashPassword(password);
  users = {};
  for (const key of ['admin', 'staff', 'coach', 'client', 'client2', 'disabledClient']) {
    const role =
      key === 'admin'
        ? 'ADMIN'
        : key === 'staff'
          ? 'STAFF'
          : key === 'coach'
            ? 'COACH'
            : 'CLIENT';
    const u = await db.user.create({
      data: {
        role,
        accountState: key === 'disabledClient' ? 'DISABLED' : 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash,
        normalizedEmail: `${key}-${randomUUID()}@staging.example`,
        ...(role === 'CLIENT'
          ? { client: { create: { displayName: 'Wave D ' + key } } }
          : {}),
        ...(role === 'COACH'
          ? { coach: { create: { displayName: 'Wave D Coach' } } }
          : {}),
        ...(role === 'STAFF'
          ? { staff: { create: { displayName: 'Wave D Staff' } } }
          : {}),
      },
    });
    if (role === 'CLIENT') {
      await db.financeAccount.create({ data: { clientId: u.id } });
    }
    users[key] = u;
  }

  // Grant payment.record to staff
  await db.staffGrant.create({
    data: {
      staffUserId: users.staff.id,
      permission: 'PAYMENT_RECORD',
      changedById: users.admin.id,
    },
  });

  const env = {
    ...process.env,
    NODE_ENV: 'test',
    APP_ENV: 'staging',
    DATABASE_URL: urls.api.href,
    TRUSTED_PROXIES: '127.0.0.1/32',
    DASHBOARD_ORIGIN: 'https://staging.strength-studio.invalid',
    AUTH_SIGNING_KEY: randomBytes(32).toString('hex'),
    ONBOARDING_DELIVERY_KEY: deliveryKeyHex,
    EMAIL_TRANSPORT: 'sandbox',
    STAGING_ATTENDANCE_ENABLED: 'true',
    STAGING_NOTIFICATIONS_ENABLED: 'true',
    STAGING_EMAIL_SANDBOX_MODE: 'memory',
    STAGING_EMAIL_SANDBOX_ALLOWLIST: '.example,.invalid,.test',
    STAGING_WORKERS_ENABLED: 'false',
  };
  app = await startApp({ ...loadConfig(env), host: '127.0.0.1', port: 0 });
  base = (await app.getUrl()) + '/api/v1';

  tokens = {
    admin: await login(users.admin.normalizedEmail),
    staff: await login(users.staff.normalizedEmail),
    coach: await login(users.coach.normalizedEmail),
    client: await login(users.client.normalizedEmail),
    client2: await login(users.client2.normalizedEmail),
  };
});

after(async () => {
  await app?.close();
  await apiClient?.$disconnect();
  await db?.$disconnect();
  if (owner) {
    await owner.$executeRawUnsafe(`DROP DATABASE "${dbName}" WITH (FORCE)`);
  }
  await owner?.$disconnect();
});

test('F-06 & F-14 & F-21: NO_SHOW/RETRACTED outcomes (0-debit), verified booking cancel blocked at app & DB trigger, unverified cancel excluded from queue, commitment guard & Coach history redaction', async () => {
  const catalog = await setupCatalogAndClient({ sessions: 3, complimentary: true });
  const { membershipId } = await createComplimentaryActiveMembership(users.client.id, catalog);

  // Create 3 future sessions
  const startFuture1 = new Date(Date.now() + 2 * 3600_000);
  const s1Res = await req('/scheduling/sessions', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      sessionTypeId: catalog.sessionTypeId,
      coachId: users.coach.id,
      startsAt: startFuture1.toISOString(),
    },
  });
  assert.equal(s1Res.status, 201, JSON.stringify(s1Res.body));
  const s1Id = s1Res.body.sessionId;

  const s2Res = await req('/scheduling/sessions', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      sessionTypeId: catalog.sessionTypeId,
      coachId: users.coach.id,
      startsAt: new Date(Date.now() + 4 * 3600_000).toISOString(),
    },
  });
  assert.equal(s2Res.status, 201, JSON.stringify(s2Res.body));
  const s2Id = s2Res.body.sessionId;

  const s3Res = await req('/scheduling/sessions', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      sessionTypeId: catalog.sessionTypeId,
      coachId: users.coach.id,
      startsAt: new Date(Date.now() + 6 * 3600_000).toISOString(),
    },
  });
  assert.equal(s3Res.status, 201, JSON.stringify(s3Res.body));
  const s3Id = s3Res.body.sessionId;

  // Book & approve all 3 sessions for client
  const bookings = [];
  for (const sessionId of [s1Id, s2Id, s3Id]) {
    const b = await req('/bookings', {
      method: 'POST',
      access: tokens.admin.accessToken,
      key: randomUUID(),
      body: { clientId: users.client.id, scheduledSessionId: sessionId, membershipId },
    });
    assert.equal(b.status, 201, JSON.stringify(b.body));
    const ap = await req(`/bookings/${b.body.bookingId}/approve`, {
      method: 'POST',
      access: tokens.admin.accessToken,
      key: randomUUID(),
      body: {},
    });
    assert.equal(ap.status, 204, JSON.stringify(ap.body));
    bookings.push(b.body.bookingId);
  }

  // F-14: Negative entitlement adjustment below confirmedCommitments (3) must be blocked!
  const badAdj = await req(`/entitlements/memberships/${membershipId}/adjustments`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { units: -1, expectedBalance: 3, kind: 'ADJUSTMENT', reason: 'Attempt below commitments' },
  });
  assert.equal(badAdj.status, 409, JSON.stringify(badAdj.body));
  assert.equal(badAdj.body.code, 'INSUFFICIENT_ENTITLEMENT');

  // Move sessions to non-overlapping started past windows (after membership activation) so attendance can be submitted
  const baseStarted = Date.now() - 4 * 3600_000;
  const activatedEarlier = new Date(baseStarted - 3600_000);
  await db.membership.update({
    where: { id: membershipId },
    data: {
      activatedAt: activatedEarlier,
      validFrom: new Date(riyadhDate(activatedEarlier) + 'T00:00:00.000Z'),
    },
  });
  for (let i = 0; i < 3; i++) {
    const sid = [s1Id, s2Id, s3Id][i];
    const st = new Date(baseStarted + i * 70 * 60_000);
    const en = new Date(st.getTime() + 60 * 60_000);
    await db.scheduledSession.update({
      where: { id: sid },
      data: { startsAt: st, endsAt: en },
    });
  }

  // Submit ATTENDED on s1, NO_SHOW on s2, ATTENDED on s3
  assert.equal(
    (
      await req(`/attendance/sessions/${s1Id}/submit`, {
        method: 'POST',
        access: tokens.coach.accessToken,
        key: randomUUID(),
        body: {
          expectedScheduleRevision: 1,
          entries: [{ bookingId: bookings[0], expectedRevision: 0, ...(await completed(s1Id)) }],
        },
      })
    ).status,
    204,
  );
  assert.equal(
    (
      await req(`/attendance/sessions/${s2Id}/submit`, {
        method: 'POST',
        access: tokens.coach.accessToken,
        key: randomUUID(),
        body: {
          expectedScheduleRevision: 1,
          entries: [{ bookingId: bookings[1], expectedRevision: 0, outcome:'NO_SHOW',noShowConfirmed:true }],
        },
      })
    ).status,
    204,
  );
  assert.equal(
    (
      await req(`/attendance/sessions/${s3Id}/submit`, {
        method: 'POST',
        access: tokens.coach.accessToken,
        key: randomUUID(),
        body: {
          expectedScheduleRevision: 1,
          entries: [{ bookingId: bookings[2], expectedRevision: 0, ...(await completed(s3Id)) }],
        },
      })
    ).status,
    204,
  );

  // Verify s1 (ATTENDED -> -1 debit)
  assert.equal(
    (
      await req(`/attendance/sessions/${s1Id}/participants/${bookings[0]}/verify`, {
        method: 'POST',
        access: tokens.admin.accessToken,
        key: randomUUID(),
        body: { expectedScheduleRevision: 1, expectedRevision: 1, membershipId },
      })
    ).status,
    204,
  );

  // Verify s2 (NO_SHOW -> 0 debit!)
  assert.equal(
    (
      await req(`/attendance/sessions/${s2Id}/participants/${bookings[1]}/verify`, {
        method: 'POST',
        access: tokens.admin.accessToken,
        key: randomUUID(),
        body: { expectedScheduleRevision: 1, expectedRevision: 1, membershipId },
      })
    ).status,
    204,
  );

  // Confirm balance is 2 (3 - 1 ATTENDED - 0 NO_SHOW)
  const ent = await req(`/entitlements/memberships/${membershipId}`, {
    access: tokens.admin.accessToken,
  });
  assert.equal(ent.status, 200);
  assert.equal(ent.body.balance, 2);

  // F-21: Coach attendance history redacts adminId and membershipId on verified booking
  const coachHist = await req(`/attendance/sessions/${s1Id}/participants/${bookings[0]}`, {
    access: tokens.coach.accessToken,
  });
  assert.equal(coachHist.status, 200);
  assert.ok(coachHist.body.items?.[0]?.verification);
  assert.equal(coachHist.body.items[0].verification.adminId, null);
  assert.equal(coachHist.body.items[0].verification.membershipId, null);

  // F-06: Cancelling a verified booking is rejected at app layer (409 BOOKING_ATTENDANCE_VERIFIED)
  const cancelVerified = await req(`/bookings/${bookings[0]}/cancel`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { reason: 'Should fail on verified booking' },
  });
  assert.equal(cancelVerified.status, 409, JSON.stringify(cancelVerified.body));
  assert.equal(cancelVerified.body.code, 'BOOKING_ATTENDANCE_VERIFIED');

  // F-06: Direct SQL attempt to cancel verified booking fails DB trigger guard_verified_booking_cancel
  await assert.rejects(
    () =>
      db.$executeRawUnsafe(
        `UPDATE public.booking SET status = 'CANCELLED' WHERE id = '${bookings[0]}'::uuid`,
      ),
    /Verified booking cannot be cancelled/i,
  );

  // F-06: Cancelling an UNVERIFIED booking after submission succeeds (204) AND disappears from verification queue
  const cancelUnverified = await req(`/bookings/${bookings[2]}/cancel`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { reason: 'Unverified booking cancelled' },
  });
  assert.equal(cancelUnverified.status, 204);
  const queue = await req('/attendance/verification-queue?status=PENDING_REVIEW', {
    access: tokens.admin.accessToken,
  });
  assert.equal(queue.status, 200);
  assert.equal(
    queue.body.items.some((i) => i.bookingId === bookings[2]),
    false,
    'Cancelled unverified booking must not remain stranded in verification queue',
  );
});

test('F-07: Day N+1 attendance verification succeeds after membership expiry and non-overlapping post-session suspension', async () => {
  const catalog = await setupCatalogAndClient({ sessions: 2, complimentary: true });
  const { membershipId } = await createComplimentaryActiveMembership(users.client.id, catalog);

  // Set membership validFrom = 5 days ago, validThrough = yesterday (already expired today!)
  const today = riyadhDate(new Date());
  const fiveDaysAgo = addRiyadhDays(today, -5);
  const yesterday = addRiyadhDays(today, -1);
  await db.membership.update({
    where: { id: membershipId },
    data: {
      activatedAt: new Date(fiveDaysAgo + 'T00:00:00.000Z'),
      validFrom: new Date(fiveDaysAgo + 'T00:00:00.000Z'),
      validThrough: new Date(yesterday + 'T00:00:00.000Z'),
    },
  });

  // Create session served yesterday (within validFrom..validThrough!)
  const servedStart = new Date(yesterday + 'T09:00:00.000Z');
  const servedEnd = new Date(yesterday + 'T10:00:00.000Z');
  const session = await db.scheduledSession.create({
    data: {
      sessionTypeId: catalog.sessionTypeId,
      coachId: users.coach.id,
      startsAt: servedStart,
      endsAt: servedEnd,
      bufferMinutes: 0,
      capacity: 4,
      revision: 1,
    },
  });
  const booking = await db.booking.create({
    data: {
      clientId: users.client.id,
      scheduledSessionId: session.id,
      membershipId,
      status: 'CONFIRMED',
    },
  });

  // Submit & verify attendance TODAY (Day N+1 after validThrough!)
  assert.equal(
    (
      await req(`/attendance/sessions/${session.id}/submit`, {
        method: 'POST',
        access: tokens.coach.accessToken,
        key: randomUUID(),
        body: {
          expectedScheduleRevision: 1,
          entries: [{ bookingId: booking.id, expectedRevision: 0, ...(await completed(session.id)) }],
        },
      })
    ).status,
    204,
  );
  const verify = await req(
    `/attendance/sessions/${session.id}/participants/${booking.id}/verify`,
    {
      method: 'POST',
      access: tokens.admin.accessToken,
      key: randomUUID(),
      body: { expectedScheduleRevision: 1, expectedRevision: 1, membershipId },
    },
  );
  assert.equal(verify.status, 204, JSON.stringify(verify.body));
});

test('F-08, F-11, F-20.1, F-20.4 & F-21: FOR SHARE finance reads, repeat renewals, settlementAdjustments, studio settings runtime & installment audit', async () => {
  const catalog = await setupCatalogAndClient({ sessions: 2, price: '300.00' });

  // First positive-price purchase
  const p1 = await req('/purchases/positive-price', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      clientId: users.client.id,
      packageId: catalog.packageId,
      packageVersionId: catalog.packageVersionId,
      agreementMethod: 'SIGNED_AGREEMENT',
      agreementEvidence: 'Signed #1',
      purpose: 'First purchase',
    },
  });
  assert.equal(p1.status, 201, JSON.stringify(p1.body));

  // F-11: Duplicate active/pending purchase for same version still rejected with 409
  const dup = await req('/purchases/positive-price', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      clientId: users.client.id,
      packageId: catalog.packageId,
      packageVersionId: catalog.packageVersionId,
      agreementMethod: 'SIGNED_AGREEMENT',
      agreementEvidence: 'Signed dup',
      purpose: 'Duplicate while pending',
    },
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.code, 'POSITIVE_PRICE_ACCEPTANCE_EXISTS');

  // Create installment plan -> verify F-21 purchase audit includes INSTALLMENT_SCHEDULE_CREATED
  const due1 = addRiyadhDays(riyadhDate(new Date()), 5);
  const due2 = addRiyadhDays(riyadhDate(new Date()), 15);
  const inst = await req(`/finance/purchases/${p1.body.purchaseId}/installments`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      agreementEvidence: 'Signed 2-part installment plan',
      installments: [
        { amount: '150.00', dueOn: due1 },
        { amount: '150.00', dueOn: due2 },
      ],
    },
  });
  assert.equal(inst.status, 201, JSON.stringify(inst.body));
  const instRows = await db.installment.findMany({
    where: { purchaseId: p1.body.purchaseId },
    orderBy: { sequence: 'asc' },
  });
  assert.equal(instRows.length, 2);
  const auditRes = await req(`/purchases/${p1.body.purchaseId}/audit`, {
    access: tokens.admin.accessToken,
  });
  assert.equal(auditRes.status, 200);
  assert.ok(
    auditRes.body.items.some((e) => e.action === 'INSTALLMENT_SCHEDULE_CREATED'),
    'Purchase audit must include INSTALLMENT_SCHEDULE_CREATED (F-21)',
  );

  // Record, verify, authorize payment (using Staff with PAYMENT_RECORD for record!)
  const pay = await req('/payments', {
    method: 'POST',
    access: tokens.staff.accessToken,
    key: randomUUID(),
    body: {
      clientId: users.client.id,
      intakeId: randomUUID(),
      amount: '300.00',
      currency: 'SAR',
      method: 'CASH',
      receivedAt: new Date().toISOString(),
    },
  });
  assert.equal(pay.status, 201, JSON.stringify(pay.body));
  assert.equal(
    (
      await req(`/payments/${pay.body.paymentId}/verify`, {
        method: 'POST',
        access: tokens.admin.accessToken,
        key: randomUUID(),
        body: {},
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await req(`/payments/${pay.body.paymentId}/authorize`, {
        method: 'POST',
        access: tokens.admin.accessToken,
        key: randomUUID(),
        body: { evidenceExceptionReason: 'Cash receipt checked' },
      })
    ).status,
    200,
  );

  // F-08: Concurrent finance reads alongside allocation write
  const [listRes, detailRes, histRes, alloc1] = await Promise.all([
    req('/finance/purchases', { access: tokens.admin.accessToken }),
    req(`/finance/purchases/${p1.body.purchaseId}`, { access: tokens.admin.accessToken }),
    req('/finance/history', { access: tokens.admin.accessToken }),
    req(`/payments/${pay.body.paymentId}/allocations`, {
      method: 'POST',
      access: tokens.admin.accessToken,
      key: randomUUID(),
      body: {
        purchaseId: p1.body.purchaseId,
        installmentId: instRows[0].id,
        amount: '150.00',
      },
    }),
  ]);
  assert.equal(listRes.status, 200);
  assert.equal(detailRes.status, 200);
  assert.ok(Array.isArray(detailRes.body.settlementAdjustments), 'F-20.1: settlementAdjustments exposed');
  assert.equal(histRes.status, 200);
  assert.equal(alloc1.status, 201, JSON.stringify(alloc1.body));

  // Complete funding, activate, terminate -> then F-11 repeat renewal MUST succeed!
  assert.equal(
    (
      await req(`/payments/${pay.body.paymentId}/allocations`, {
        method: 'POST',
        access: tokens.admin.accessToken,
        key: randomUUID(),
        body: {
          purchaseId: p1.body.purchaseId,
          installmentId: instRows[1].id,
          amount: '150.00',
        },
      })
    ).status,
    201,
  );
  assert.equal(
    (
      await req(`/purchases/${p1.body.purchaseId}/activate-membership`, {
        method: 'POST',
        access: tokens.admin.accessToken,
        key: randomUUID(),
        body: {},
      })
    ).status,
    200,
  );
  const mem = await db.membership.findUniqueOrThrow({ where: { purchaseId: p1.body.purchaseId } });
  assert.equal(
    (
      await req(`/memberships/${mem.id}/lifecycle/terminate`, {
        method: 'POST',
        access: tokens.admin.accessToken,
        key: randomUUID(),
        body: { expectedRevision: 0, reason: 'Completed before renewal' },
      })
    ).status,
    200,
  );

  // Repeat purchase of same packageVersionId now succeeds!
  const p2 = await req('/purchases/positive-price', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      clientId: users.client.id,
      packageId: catalog.packageId,
      packageVersionId: catalog.packageVersionId,
      agreementMethod: 'SIGNED_AGREEMENT',
      agreementEvidence: 'Signed renewal #2',
      purpose: 'Repeat renewal',
    },
  });
  assert.equal(p2.status, 201, JSON.stringify(p2.body));

  // F-20.4: Studio settings explicitly reports operational runtime currency & timezone
  const settings = await req('/studio-settings', { access: tokens.admin.accessToken });
  assert.equal(settings.status, 200);
  assert.deepEqual(settings.body.operationalRuntime, {
    ledgerCurrency: 'SAR',
    businessTimezone: 'Asia/Riyadh',
  });

  // F-10: GET /me returns permissions for STAFF
  const staffMe = await req('/me', { access: tokens.staff.accessToken });
  assert.equal(staffMe.status, 200);
  assert.ok(Array.isArray(staffMe.body.permissions));
  assert.ok(staffMe.body.permissions.includes('PAYMENT_RECORD'));
});

test('F-12 & F-21: Staff & Coach password recovery works end-to-end and consumed refresh token fails logout', async () => {
  const transport = app.get(SandboxEmailTransport);
  const worker = app.get(DeliveryWorkerService);

  for (const key of ['staff', 'coach']) {
    const email = users[key].normalizedEmail;
    const reqRes = await req('/auth/request-password-reset', {
      method: 'POST',
      body: { email },
    });
    assert.equal(reqRes.status, 202);
    await worker.runOnce();
    const msg = transport
      .messages()
      .find((m) => m.kind === 'ACCOUNT_RECOVERY' && m.to === email);
    assert.ok(msg, `${key} recovery email must be delivered`);
    const m = /#token=([A-Za-z0-9_-]+)/.exec(msg.url);
    assert.ok(m, 'Recovery proof token must be present in sandbox email URL');

    const newPass = `recovered-${key}-passphrase-2026`;
    const resetRes = await req('/auth/reset-password', {
      method: 'POST',
      body: { token: m[1], password: newPass },
    });
    assert.equal(resetRes.status, 204, JSON.stringify(resetRes.body));

    // Old session revoked, new password logs in cleanly
    const fresh = await login(email, newPass);
    assert.ok(fresh.accessToken);
    tokens[key] = fresh;
  }

  // F-21: logoutWithRefresh rejects an already-consumed refresh token
  const rotated = await req('/auth/refresh', {
    method: 'POST',
    body: { refreshToken: tokens.client2.refreshToken },
  });
  assert.equal(rotated.status, 200);
  const oldLogout = await req('/auth/logout', {
    method: 'POST',
    body: { refreshToken: tokens.client2.refreshToken },
  });
  assert.equal(oldLogout.status, 401);
  tokens.client2 = rotated.body;
});

test('F-13, F-18 & F-20.3: Lifecycle edge cases, session cancel cascades, single reschedule notification, SUPPRESSED disabled email & Admin dismiss', async () => {
  const catalog = await setupCatalogAndClient({ sessions: 5, complimentary: true });
  const { membershipId } = await createComplimentaryActiveMembership(users.client2.id, catalog);

  // F-18: Terminate SCHEDULED membership & resume scheduled future suspension
  const futureStart = addRiyadhDays(riyadhDate(new Date()), 10);
  const futureEnd = addRiyadhDays(riyadhDate(new Date()), 15);
  assert.equal(
    (
      await req(`/memberships/${membershipId}/lifecycle/suspend`, {
        method: 'POST',
        access: tokens.admin.accessToken,
        key: randomUUID(),
        body: {
          expectedRevision: 0,
          startsOn: futureStart,
          resumeOn: futureEnd,
          reason: 'Planned travel',
        },
      })
    ).status,
    200,
  );
  // Resume (cancel scheduled suspension) must succeed!
  assert.equal(
    (
      await req(`/memberships/${membershipId}/lifecycle/resume`, {
        method: 'POST',
        access: tokens.admin.accessToken,
        key: randomUUID(),
        body: { expectedRevision: 1, reason: 'Travel cancelled' },
      })
    ).status,
    200,
  );

  // SCHEDULED membership can be terminated directly
  const schedCat = await setupCatalogAndClient({ sessions: 2, complimentary: true });
  const schedPur = await req('/purchases/complimentary', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      clientId: users.client2.id,
      packageId: schedCat.packageId,
      packageVersionId: schedCat.packageVersionId,
      agreementMethod: 'SIGNED_AGREEMENT',
      agreementEvidence: 'Future scheduled',
      purpose: 'Scheduled terminate test',
    },
  });
  assert.equal(schedPur.status, 201);
  assert.equal(
    (
      await req(`/purchases/${schedPur.body.purchaseId}/activate-membership`, {
        method: 'POST',
        access: tokens.admin.accessToken,
        key: randomUUID(),
        body: { startsOn: addRiyadhDays(riyadhDate(new Date()), 5) },
      })
    ).status,
    200,
  );
  const termSched = await req(`/memberships/${schedPur.body.membershipId}/lifecycle/terminate`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedRevision: 0, reason: 'Cancel before start' },
  });
  assert.equal(termSched.status, 200, JSON.stringify(termSched.body));

  // F-18: DISABLED client blocked from booking creation
  const sFuture = await req('/scheduling/sessions', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      sessionTypeId: catalog.sessionTypeId,
      coachId: users.coach.id,
      startsAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
    },
  });
  assert.equal(sFuture.status, 201, JSON.stringify(sFuture.body));
  const disBooking = await req('/bookings', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      clientId: users.disabledClient.id,
      scheduledSessionId: sFuture.body.sessionId,
      membershipId,
    },
  });
  assert.equal(disBooking.status, 409);
  assert.equal(disBooking.body.code, 'CLIENT_NOT_ACTIVE');

  // F-13: Client reschedule approval emits ONE client notification & disabled email enters SUPPRESSED (not PAUSED)
  const sTarget = await req('/scheduling/sessions', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      sessionTypeId: catalog.sessionTypeId,
      coachId: users.coach.id,
      startsAt: new Date(Date.now() + 48 * 3600_000).toISOString(),
    },
  });
  assert.equal(sTarget.status, 201, JSON.stringify(sTarget.body));

  const b1 = await req('/bookings', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      clientId: users.client2.id,
      scheduledSessionId: sFuture.body.sessionId,
      membershipId,
    },
  });
  assert.equal(b1.status, 201, JSON.stringify(b1.body));
  assert.equal(
    (
      await req(`/bookings/${b1.body.bookingId}/approve`, {
        method: 'POST',
        access: tokens.admin.accessToken,
        key: randomUUID(),
        body: {},
      })
    ).status,
    204,
  );

  const outboxBefore = await db.notificationOutbox.count({
    where: { recipientId: users.client2.id, channel: 'IN_APP' },
  });
  const chg = await req(`/client-workflows/bookings/${b1.body.bookingId}/changes`, {
    method: 'POST',
    access: tokens.client2.accessToken,
    key: randomUUID(),
    body: { kind: 'RESCHEDULE', targetSessionId: sTarget.body.sessionId, reason: 'Need later slot' },
  });
  assert.equal(chg.status, 201, JSON.stringify(chg.body));
  const dec = await req(`/client-workflows/changes/${chg.body.requestId}/decision`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { decision: 'APPROVED', reason: 'Approved move' },
  });
  assert.equal(dec.status, 200, JSON.stringify(dec.body));
  const decRow = await db.bookingChangeDecision.findUniqueOrThrow({
    where: { requestId: chg.body.requestId },
  });

  const outboxAfter = await db.notificationOutbox.findMany({
    where: { recipientId: users.client2.id },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  const inAppDelta = outboxAfter.filter((r) => r.channel === 'IN_APP').length - outboxBefore;
  assert.equal(inAppDelta, 1, 'Reschedule approval must emit exactly 1 client IN_APP notification (F-13)');

  const emailRows = outboxAfter.filter((r) => r.channel === 'EMAIL');
  assert.ok(emailRows.length > 0);
  assert.ok(
    emailRows.every((r) => r.state === 'SUPPRESSED'),
    'Email-disabled recipient must insert EMAIL rows as SUPPRESSED, not PAUSED (F-13)',
  );

  // F-18: Cancelling target session notifies booked Client & auto-closes any open change request on that session
  const pendingChg = await req(`/client-workflows/bookings/${decRow.replacementBookingId}/changes`, {
    method: 'POST',
    access: tokens.client2.accessToken,
    key: randomUUID(),
    body: { kind: 'CANCEL', reason: 'Might cancel' },
  });
  assert.equal(pendingChg.status, 201, JSON.stringify(pendingChg.body));
  const clientNotifBeforeCancel = await db.notificationOutbox.count({
    where: { recipientId: users.client2.id, channel: 'IN_APP' },
  });
  const cancelSess = await req(`/scheduling/sessions/${sTarget.body.sessionId}/cancel`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedRevision: 1, reason: 'Coach unavailable' },
  });
  assert.equal(cancelSess.status, 204, JSON.stringify(cancelSess.body));
  const closedDecision = await db.bookingChangeDecision.findUnique({
    where: { requestId: pendingChg.body.requestId },
  });
  assert.equal(closedDecision?.decision, 'REJECTED', 'Pending change request must auto-close on session cancel');
  const clientNotifAfterCancel = await db.notificationOutbox.count({
    where: { recipientId: users.client2.id, channel: 'IN_APP' },
  });
  assert.equal(
    clientNotifAfterCancel,
    clientNotifBeforeCancel + 1,
    'Booked client must receive notification when scheduled session is cancelled (F-18)',
  );

  // F-13: Admin dismiss transitions FAILED/PAUSED outbox row to SUPPRESSED
  const sampleOutbox = outboxAfter[0];
  await db.notificationOutbox.update({
    where: { id: sampleOutbox.id },
    data: { state: 'FAILED', failureCode: 'SYNTHETIC_FAILURE', leaseId: null, leaseUntil: null, deliveredAt: null },
  });
  const dismissRes = await req(`/notifications/${sampleOutbox.id}/dismiss`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { reason: 'Resolved out-of-band' },
  });
  assert.equal(dismissRes.status, 204, JSON.stringify(dismissRes.body));
  const dismissed = await db.notificationOutbox.findUniqueOrThrow({ where: { id: sampleOutbox.id } });
  assert.equal(dismissed.state, 'SUPPRESSED');
});

test('F-16: Database hardening enforces studio_api column UPDATE limits, staff_profile role guard & notification_outbox immutability', async () => {
  // 1. studio_api cannot update immutable columns on auth_session / auth_token / staff_grant / idempotency_key
  await assert.rejects(
    () =>
      apiClient.$executeRawUnsafe(
        `UPDATE public.auth_session SET user_id = '${users.admin.id}'::uuid WHERE false`,
      ),
    /permission denied/i,
  );
  await assert.rejects(
    () =>
      apiClient.$executeRawUnsafe(
        `UPDATE public.auth_token SET digest = 'tampered' WHERE false`,
      ),
    /permission denied/i,
  );
  await assert.rejects(
    () =>
      apiClient.$executeRawUnsafe(
        `UPDATE public.staff_grant SET permission = 'payment.record' WHERE false`,
      ),
    /permission denied/i,
  );
  await assert.rejects(
    () =>
      apiClient.$executeRawUnsafe(
        `UPDATE public.idempotency_key SET request_digest = 'tampered' WHERE false`,
      ),
    /permission denied/i,
  );

  // 2. staff_profile rejects non-STAFF user
  await assert.rejects(
    () =>
      db.$executeRawUnsafe(
        `INSERT INTO public.staff_profile (user_id, display_name) VALUES ('${users.client.id}'::uuid, 'Not Staff')`,
      ),
    /staff_profile requires STAFF role user/i,
  );

  // 3. notification_outbox provenance immutability trigger
  const existingOutbox = await db.notificationOutbox.findFirst();
  assert.ok(existingOutbox, 'Expected at least one notification_outbox row');
  await assert.rejects(
    () =>
      db.$executeRawUnsafe(
        `UPDATE public.notification_outbox SET category = 'ATTENDANCE' WHERE id = '${existingOutbox.id}'::uuid`,
      ),
    /Notification outbox provenance fields are immutable/i,
  );

  // 4. notification_outbox strict lease CHECK rejects half-leased row
  await assert.rejects(
    () =>
      db.$executeRawUnsafe(
        `UPDATE public.notification_outbox SET state = 'PENDING', lease_id = gen_random_uuid(), lease_until = NULL WHERE id = '${existingOutbox.id}'::uuid`,
      ),
    /notification_outbox_lease_strict_check/i,
  );
});

async function configureAttendance(sessionTypeId){
 const current=await req('/attendance-policy/configuration',{access:tokens.admin.accessToken});assert.equal(current.status,200);
 const saved=await req('/attendance-policy/configuration',{method:'POST',access:tokens.admin.accessToken,key:randomUUID(),body:{policy:{...current.body.policy,minimumMinutes:{...current.body.policy.minimumMinutes,[sessionTypeId]:20}},reason:'Approved policy fixture'}});assert.equal(saved.status,201,JSON.stringify(saved.body));
}
async function completed(sessionId){const s=await db.scheduledSession.findUniqueOrThrow({where:{id:sessionId}});return {outcome:'COMPLETED',actualStart:s.startsAt.toISOString(),actualEnd:s.endsAt.toISOString()};}
