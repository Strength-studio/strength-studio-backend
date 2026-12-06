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

const dbName = 'studio_s17_wave_e_test_' + randomBytes(6).toString('hex');
const password = 'wave e adversarial passphrase';
const deliveryKeyHex = randomBytes(32).toString('hex');

let owner, db, apiClient, urls, app, base, users, tokens;
let seq = 0;

function nextIp() {
  seq += 1;
  return `10.18.${Math.floor(seq / 250)}.${(seq % 250) + 1}`;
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

async function setupCatalog({ sessions = 2, price = '0.00', complimentary = true } = {}) {
  const suffix = randomBytes(4).toString('hex').toUpperCase();
  const stRes = await req('/session-types', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { code: 'WEST-' + suffix, name: 'Wave E Session ' + suffix, mode: 'GROUP' },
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
      code: 'WEPKG-' + suffix,
      name: 'Wave E Pkg ' + suffix,
      description: 'Wave E test package',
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
      agreementEvidence: 'Wave E test agreement',
      purpose: 'Wave E test issuance',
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
  return { purchaseId: pur.body.purchaseId, membershipId: act.body.membership.id };
}

async function seedPastConfirmedBooking(clientId, membershipId, sessionTypeId, startsAt, endsAt) {
  const session = await db.scheduledSession.create({
    data: {
      sessionTypeId,
      coachId: users.coach.id,
      startsAt,
      endsAt,
      bufferMinutes: 0,
      capacity: 4,
    },
  });
  const booking = await db.booking.create({
    data: {
      clientId,
      scheduledSessionId: session.id,
      membershipId,
      status: 'CONFIRMED',
    },
  });
  return { session, booking };
}

before(async () => {
  const api = new URL(process.env.DATABASE_URL);
  const migration = new URL(process.env.MIGRATION_DATABASE_URL);
  assert(['127.0.0.1', 'localhost'].includes(api.hostname));
  assert.equal(api.pathname, '/strength_studio');

  const control = new URL(migration);
  control.pathname = '/postgres';
  owner = new PrismaClient({ datasourceUrl: control.href });
  await owner.$executeRawUnsafe(`CREATE DATABASE "${dbName}" TEMPLATE "strength_studio"`);
  api.pathname = migration.pathname = '/' + dbName;
  urls = { api, migration };
  require('./migrate-clone.cjs')(api, migration);

  db = new PrismaClient({ datasourceUrl: migration.href });
  apiClient = new PrismaClient({ datasourceUrl: api.href });

  const passwordHash = await hashPassword(password);
  users = {};
  for (const key of ['admin', 'staff', 'coach', 'client1', 'client2']) {
    const role = key === 'admin' ? 'ADMIN' : key === 'staff' ? 'STAFF' : key === 'coach' ? 'COACH' : 'CLIENT';
    users[key] = await db.user.create({
      data: {
        role,
        accountState: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash,
        normalizedEmail: `${key}-${randomUUID()}@wave-e.example`,
        ...(role === 'CLIENT' ? { client: { create: { displayName: 'Client ' + key } } } : {}),
        ...(role === 'COACH' ? { coach: { create: { displayName: 'Coach ' + key } } } : {}),
        ...(role === 'STAFF' ? { staff: { create: { displayName: 'Staff ' + key } } } : {}),
      },
    });
  }

  const cfg = loadConfig({
    ...process.env,
    NODE_ENV: 'staging',
    APP_ENV: 'staging',
    DATABASE_URL: urls.api.href,
    DASHBOARD_ORIGIN: 'https://staging.strength-studio.invalid',
    AUTH_SIGNING_KEY: randomBytes(32).toString('hex'),
    ONBOARDING_DELIVERY_KEY: deliveryKeyHex,
    TRUSTED_PROXIES: '127.0.0.1/32',
    EMAIL_TRANSPORT: 'sandbox',
    STAGING_ATTENDANCE_ENABLED: 'true',
    STAGING_NOTIFICATIONS_ENABLED: 'true',
    STAGING_EMAIL_SANDBOX_MODE: 'memory',
    STAGING_WORKERS_ENABLED: 'false',
  });
  app = await startApp({ ...cfg, host: '127.0.0.1', port: 0 });
  base = (await app.getUrl()) + '/api/v1';

  tokens = {
    admin: await login(users.admin.normalizedEmail),
    staff: await login(users.staff.normalizedEmail),
    coach: await login(users.coach.normalizedEmail),
    client1: await login(users.client1.normalizedEmail),
    client2: await login(users.client2.normalizedEmail),
  };
});

after(async () => {
  await app?.close();
  await Promise.all([db?.$disconnect(), apiClient?.$disconnect()]);
  if (owner) {
    await owner.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
    await owner.$disconnect();
  }
});

test('ADV-01: Extended membership blocks DB & API duplicates, concurrent renewals serialize cleanly to 1x201 + Nx409 (never 500)', async () => {
  const catalog = await setupCatalog({ sessions: 3, complimentary: true });
  const { membershipId } = await createComplimentaryActiveMembership(users.client1.id, catalog);

  // Move original valid_through into the past while extending effective_valid_through into the future
  const today = riyadhDate(new Date());
  const pastActivatedAt = new Date(addRiyadhDays(today, -12) + 'T06:00:00Z');
  const pastValidFrom = new Date(addRiyadhDays(today, -10) + 'T00:00:00Z');
  const pastValidThrough = new Date(addRiyadhDays(today, -3) + 'T00:00:00Z');
  const futureEffectiveThrough = new Date(addRiyadhDays(today, 14) + 'T00:00:00Z');
  await db.membership.update({
    where: { id: membershipId },
    data: {
      activatedAt: pastActivatedAt,
      validFrom: pastValidFrom,
      validThrough: pastValidThrough,
      effectiveValidThrough: futureEffectiveThrough,
    },
  });

  // 1. Direct DB INSERT must be blocked by guard_purchase_active_duplicate() with 23505 (extended membership is still active!)
  const [{ terms }] = await db.$queryRaw`
    SELECT public.purchase_terms_for_version(${catalog.packageVersionId}::uuid) AS terms
  `;
  await assert.rejects(
    db.$executeRaw`
      INSERT INTO public.purchase (client_id, package_version_id, type, accepted_by, accepted_at, terms)
      VALUES (${users.client1.id}::uuid, ${catalog.packageVersionId}::uuid, 'COMPLIMENTARY', ${users.admin.id}::uuid, clock_timestamp(), ${terms}::jsonb)
    `,
    (err) => err?.meta?.code === '23505' || /23505|Duplicate active or pending purchase/.test(String(err)),
    'DB trigger must block duplicate purchase when effective_valid_through >= today',
  );

  // 2. API duplicate on extended membership must return 409 (never 500)
  const dupApi = await req('/purchases/complimentary', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: {
      clientId: users.client1.id,
      packageId: catalog.packageId,
      packageVersionId: catalog.packageVersionId,
      agreementMethod: 'SIGNED_AGREEMENT',
      agreementEvidence: 'Duplicate while extended',
      purpose: 'Should conflict 409',
    },
  });
  assert.equal(dupApi.status, 409, JSON.stringify(dupApi.body));
  assert.equal(dupApi.body.code, 'COMPLIMENTARY_ACCEPTANCE_EXISTS');

  // 3. Expire effective_valid_through -> concurrent API renewal race (4 parallel requests)
  await db.membership.update({
    where: { id: membershipId },
    data: { effectiveValidThrough: new Date(addRiyadhDays(today, -1) + 'T00:00:00Z') },
  });

  const concurrentApi = await Promise.all(
    Array.from({ length: 4 }, (_, i) =>
      req('/purchases/complimentary', {
        method: 'POST',
        access: tokens.admin.accessToken,
        key: randomUUID(),
        body: {
          clientId: users.client1.id,
          packageId: catalog.packageId,
          packageVersionId: catalog.packageVersionId,
          agreementMethod: 'SIGNED_AGREEMENT',
          agreementEvidence: `Concurrent renewal attempt ${i}`,
          purpose: 'Concurrent renewal race test',
        },
      }),
    ),
  );
  const statuses = concurrentApi.map((r) => r.status).sort();
  assert.deepEqual(
    statuses,
    [201, 409, 409, 409],
    `Expected exactly 1x201 and 3x409 under concurrent renewals, got: ${JSON.stringify(concurrentApi)}`,
  );

  // 4. Direct SQL concurrency race on a fresh package version -> DB trigger FOR NO KEY UPDATE serializes inserts
  const catalog2 = await setupCatalog({ sessions: 2, complimentary: true });
  const [{ terms: terms2 }] = await db.$queryRaw`
    SELECT public.purchase_terms_for_version(${catalog2.packageVersionId}::uuid) AS terms
  `;
  const sqlRace = await Promise.allSettled(
    Array.from({ length: 3 }, () =>
      db.$executeRaw`
        INSERT INTO public.purchase (client_id, package_version_id, type, accepted_by, accepted_at, terms)
        VALUES (${users.client2.id}::uuid, ${catalog2.packageVersionId}::uuid, 'COMPLIMENTARY', ${users.admin.id}::uuid, clock_timestamp(), ${terms2}::jsonb)
      `,
    ),
  );
  const fulfilled = sqlRace.filter((r) => r.status === 'fulfilled');
  const rejected = sqlRace.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1, 'Exactly one concurrent direct-SQL purchase insert must succeed');
  assert.equal(rejected.length, 2, 'Two concurrent direct-SQL purchase inserts must fail with 23505');
  for (const r of rejected) {
    assert.ok(
      r.reason?.meta?.code === '23505' || /23505|Duplicate active or pending purchase/.test(String(r.reason)),
      `Expected SQLSTATE 23505 duplicate rejection, got: ${String(r.reason)}`,
    );
  }
});

test('ADV-02: Repeated suspension/resumption cycles on identical startsOn dates succeed without HTTP 500', async () => {
  const catalog = await setupCatalog({ sessions: 4, complimentary: true });
  const { membershipId } = await createComplimentaryActiveMembership(users.client1.id, catalog);
  const today = riyadhDate(new Date());
  const futureStart = addRiyadhDays(today, 10);
  const futureEnd1 = addRiyadhDays(today, 15);
  const futureEnd2 = addRiyadhDays(today, 20);

  let rev = 0;
  // Cycle 1: Schedule future suspension -> cancel via resume
  const s1 = await req(`/memberships/${membershipId}/lifecycle/suspend`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedRevision: rev, reason: 'Planned travel 1', startsOn: futureStart, resumeOn: futureEnd1 },
  });
  assert.equal(s1.status, 200, JSON.stringify(s1.body));
  rev = s1.body.revision;

  const r1 = await req(`/memberships/${membershipId}/lifecycle/resume`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedRevision: rev, reason: 'Cancel travel 1' },
  });
  assert.equal(r1.status, 200, JSON.stringify(r1.body));
  rev = r1.body.revision;

  // Cycle 2: Re-schedule on the EXACT SAME startsOn date -> cancel again via resume (previously crashed 500!)
  const s2 = await req(`/memberships/${membershipId}/lifecycle/suspend`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedRevision: rev, reason: 'Planned travel 2', startsOn: futureStart, resumeOn: futureEnd2 },
  });
  assert.equal(s2.status, 200, JSON.stringify(s2.body));
  rev = s2.body.revision;

  const r2 = await req(`/memberships/${membershipId}/lifecycle/resume`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedRevision: rev, reason: 'Cancel travel 2' },
  });
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  rev = r2.body.revision;

  // Cycle 3 & 4: Same-day suspend -> resume -> re-suspend same day -> resume
  const d1 = await req(`/memberships/${membershipId}/lifecycle/suspend`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedRevision: rev, reason: 'Same-day freeze 1', startsOn: today },
  });
  assert.equal(d1.status, 200, JSON.stringify(d1.body));
  rev = d1.body.revision;

  const dr1 = await req(`/memberships/${membershipId}/lifecycle/resume`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedRevision: rev, reason: 'Same-day resume 1' },
  });
  assert.equal(dr1.status, 200, JSON.stringify(dr1.body));
  rev = dr1.body.revision;

  const d2 = await req(`/memberships/${membershipId}/lifecycle/suspend`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedRevision: rev, reason: 'Same-day freeze 2', startsOn: today, resumeOn: addRiyadhDays(today, 3) },
  });
  assert.equal(d2.status, 200, JSON.stringify(d2.body));
  rev = d2.body.revision;

  const dr2 = await req(`/memberships/${membershipId}/lifecycle/resume`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedRevision: rev, reason: 'Same-day resume 2' },
  });
  assert.equal(dr2.status, 200, JSON.stringify(dr2.body));

  const historyRows = await db.membershipSuspension.findMany({ where: { membershipId } });
  assert.equal(historyRows.length, 4, 'All 4 historical suspension records must be preserved');
});

test('ADV-03: Pre-termination and boundary-served attendance verify cleanly after termination; post-termination rejects', async () => {
  const catalog = await setupCatalog({ sessions: 5, complimentary: true });
  const { membershipId } = await createComplimentaryActiveMembership(users.client1.id, catalog);

  const now = Date.now();
  const today = riyadhDate(new Date());
  const activatedAt = new Date(addRiyadhDays(today, -4) + 'T06:00:00Z');
  const validFromPast = new Date(addRiyadhDays(today, -3) + 'T00:00:00Z');
  await db.membership.update({ where: { id: membershipId }, data: { activatedAt, validFrom: validFromPast } });

  // Session 1: ended 11h ago (strictly before termination)
  const sBefore = await seedPastConfirmedBooking(
    users.client1.id, membershipId, catalog.sessionTypeId,
    new Date(now - 12 * 3600_000), new Date(now - 11 * 3600_000),
  );
  // Session 2: ended exactly 9h ago (exact boundary: endsAt === terminatedAt)
  const boundaryTime = new Date(now - 9 * 3600_000);
  const sBoundary = await seedPastConfirmedBooking(
    users.client1.id, membershipId, catalog.sessionTypeId,
    new Date(now - 10 * 3600_000), boundaryTime,
  );
  // Session 3: ended 7h ago (after termination at boundaryTime)
  const sAfter = await seedPastConfirmedBooking(
    users.client1.id, membershipId, catalog.sessionTypeId,
    new Date(now - 8 * 3600_000), new Date(now - 7 * 3600_000),
  );

  // Coach submits ATTENDED for all three
  for (const s of [sBefore, sBoundary, sAfter]) {
    const sub = await req(`/attendance/sessions/${s.session.id}/submit`, {
      method: 'POST',
      access: tokens.coach.accessToken,
      key: randomUUID(),
      body: {
        expectedScheduleRevision: 1,
        entries: [{ bookingId: s.booking.id, expectedRevision: 0, ...(await completed(s.session.id)) }],
      },
    });
    assert.equal(sub.status, 204, JSON.stringify(sub.body));
  }

  // Terminate membership at boundaryTime (so sBefore & sBoundary ended <= terminatedAt, while sAfter ended > terminatedAt)
  await db.membership.update({
    where: { id: membershipId },
    data: { terminatedAt: boundaryTime },
  });

  // 1. Pre-termination session MUST verify (204) and consume 1 unit
  const vBefore = await req(`/attendance/sessions/${sBefore.session.id}/participants/${sBefore.booking.id}/verify`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { membershipId, expectedScheduleRevision: 1, expectedRevision: 1 },
  });
  assert.equal(vBefore.status, 204, JSON.stringify(vBefore.body));

  // 2. Exact boundary session (endsAt === terminatedAt) MUST verify (204) and consume 1 unit
  const vBoundary = await req(`/attendance/sessions/${sBoundary.session.id}/participants/${sBoundary.booking.id}/verify`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { membershipId, expectedScheduleRevision: 1, expectedRevision: 1 },
  });
  assert.equal(vBoundary.status, 204, JSON.stringify(vBoundary.body));

  // 3. Post-termination session MUST be rejected with 409 MEMBERSHIP_TERMINATED
  const vAfter = await req(`/attendance/sessions/${sAfter.session.id}/participants/${sAfter.booking.id}/verify`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { membershipId, expectedScheduleRevision: 1, expectedRevision: 1 },
  });
  assert.equal(vAfter.status, 409, JSON.stringify(vAfter.body));
  assert.equal(vAfter.body.code, 'ADMIN_EXCEPTION_REQUIRED');

  // Verify exact entitlement balance: 5 initial - 2 verified = 3
  const ent = await req(`/entitlements/memberships/${membershipId}`, { access: tokens.admin.accessToken });
  assert.equal(ent.status, 200);
  assert.equal(ent.body.balance, 3);
});

test('ADV-04 & ADV-05: Verification queue exposes outcome and unblocks 0-balance NO_SHOW/RETRACTED; client ownBookings preserves distinct outcomes', async () => {
  const catalog = await setupCatalog({ sessions: 1, complimentary: true });
  const { membershipId } = await createComplimentaryActiveMembership(users.client2.id, catalog);

  const now = Date.now();
  const today = riyadhDate(new Date());
  const validFromPast = new Date(addRiyadhDays(today, -3) + 'T00:00:00Z');
  await db.membership.update({
    where: { id: membershipId },
    data: { activatedAt: new Date(addRiyadhDays(today, -4) + 'T06:00:00Z'), validFrom: validFromPast },
  });

  const sAttended = await seedPastConfirmedBooking(
    users.client2.id, membershipId, catalog.sessionTypeId,
    new Date(now - 6 * 3600_000), new Date(now - 5 * 3600_000),
  );
  const sNoShow = await seedPastConfirmedBooking(
    users.client2.id, membershipId, catalog.sessionTypeId,
    new Date(now - 4 * 3600_000), new Date(now - 3 * 3600_000),
  );
  const sRetracted = await seedPastConfirmedBooking(
    users.client2.id, membershipId, catalog.sessionTypeId,
    new Date(now - 2 * 3600_000), new Date(now - 1 * 3600_000),
  );

  // Consume the single session unit on sAttended so balance drops to 0
  await req(`/attendance/sessions/${sAttended.session.id}/submit`, {
    method: 'POST', access: tokens.coach.accessToken, key: randomUUID(),
    body: { expectedScheduleRevision: 1, entries: [{ bookingId: sAttended.booking.id, expectedRevision: 0, ...(await completed(sAttended.session.id)) }] },
  });
  const v1 = await req(`/attendance/sessions/${sAttended.session.id}/participants/${sAttended.booking.id}/verify`, {
    method: 'POST', access: tokens.admin.accessToken, key: randomUUID(),
    body: { membershipId, expectedScheduleRevision: 1, expectedRevision: 1 },
  });
  assert.equal(v1.status, 204);

  // Submit NO_SHOW on sNoShow while balance == 0
  await req(`/attendance/sessions/${sNoShow.session.id}/submit`, {
    method: 'POST', access: tokens.coach.accessToken, key: randomUUID(),
    body: { expectedScheduleRevision: 1, entries: [{ bookingId: sNoShow.booking.id, expectedRevision: 0, outcome:'NO_SHOW',noShowConfirmed:true }] },
  });

  // Submit ATTENDED -> return -> reaffirm RETRACTED on sRetracted while balance == 0
  await req(`/attendance/sessions/${sRetracted.session.id}/submit`, {
    method: 'POST', access: tokens.coach.accessToken, key: randomUUID(),
    body: { expectedScheduleRevision: 1, entries: [{ bookingId: sRetracted.booking.id, expectedRevision: 0, ...(await completed(sRetracted.session.id)) }] },
  });
  await req(`/attendance/sessions/${sRetracted.session.id}/participants/${sRetracted.booking.id}/return`, {
    method: 'POST', access: tokens.admin.accessToken, key: randomUUID(),
    body: { expectedScheduleRevision: 1, expectedRevision: 1, reason: 'Marked in error' },
  });
  const hist = await req(`/attendance/sessions/${sRetracted.session.id}/participants/${sRetracted.booking.id}`, {
    access: tokens.coach.accessToken,
  });
  const returnId = hist.body.items[0].reviewDecision.id;
  const reaf = await req(`/attendance/sessions/${sRetracted.session.id}/participants/${sRetracted.booking.id}/reaffirm`, {
    method: 'POST', access: tokens.coach.accessToken, key: randomUUID(),
    body: { expectedScheduleRevision: 1, expectedRevision: 1, reviewedReturnId: returnId, outcome:'COACH_ABSENT',coachAbsenceReason:'Coach unavailable; earlier entry incorrect' },
  });
  assert.equal(reaf.status, 204, JSON.stringify(reaf.body));

  // ADV-04: Queue MUST expose outcome and MUST report ineligibleReason: null for 0-balance NO_SHOW and RETRACTED
  const queue = await req(`/attendance/verification-queue?membershipId=${membershipId}&status=PENDING_REVIEW`, {
    access: tokens.admin.accessToken,
  });
  assert.equal(queue.status, 200, JSON.stringify(queue.body));
  const byBooking = new Map(queue.body.items.map((x) => [x.bookingId, x]));
  assert.equal(byBooking.get(sNoShow.booking.id).outcome, 'NO_SHOW');
  assert.equal(byBooking.get(sNoShow.booking.id).balance, 0);
  assert.equal(byBooking.get(sNoShow.booking.id).ineligibleReason, null);
  assert.equal(byBooking.get(sRetracted.booking.id).outcome, 'COACH_ABSENT');
  assert.equal(byBooking.get(sRetracted.booking.id).ineligibleReason, null);

  // Verify both NO_SHOW and RETRACTED at 0 balance
  assert.equal((await req(`/attendance/sessions/${sNoShow.session.id}/participants/${sNoShow.booking.id}/verify`, {
    method: 'POST', access: tokens.admin.accessToken, key: randomUUID(),
    body: { membershipId, expectedScheduleRevision: 1, expectedRevision: 1 },
  })).status, 204);
  assert.equal((await req(`/attendance/sessions/${sRetracted.session.id}/participants/${sRetracted.booking.id}/verify`, {
    method: 'POST', access: tokens.admin.accessToken, key: randomUUID(),
    body: { membershipId, expectedScheduleRevision: 1, expectedRevision: 2 },
  })).status, 204);

  // ADV-05: Client ownBookings preserves attendanceStatus='VERIFIED' AND distinct attendanceOutcome
  const own = await req('/client-workflows/bookings?limit=50', { access: tokens.client2.accessToken });
  assert.equal(own.status, 200, JSON.stringify(own.body));
  const ownById = new Map(own.body.items.map((b) => [b.id, b]));
  assert.equal(ownById.get(sAttended.booking.id).attendanceStatus, 'VERIFIED');
  assert.equal(ownById.get(sAttended.booking.id).attendanceOutcome, 'COMPLETED');
  assert.equal(ownById.get(sNoShow.booking.id).attendanceStatus, 'VERIFIED');
  assert.equal(ownById.get(sNoShow.booking.id).attendanceOutcome, 'NO_SHOW');
  assert.equal(ownById.get(sRetracted.booking.id).attendanceStatus, 'VERIFIED');
  assert.equal(ownById.get(sRetracted.booking.id).attendanceOutcome, 'COACH_ABSENT');
});

test('ADV-06 & ADV-14: Cancelling reschedule target session emits exactly 1 client notification; dismiss emits NOTIFICATION_DISMISSED audit', async () => {
  const catalog = await setupCatalog({ sessions: 4, complimentary: true });
  const { membershipId } = await createComplimentaryActiveMembership(users.client2.id, catalog);

  const futureA = new Date(Date.now() + 2 * 86400_000);
  const futureB = new Date(Date.now() + 3 * 86400_000);
  const sA = await req('/scheduling/sessions', {
    method: 'POST', access: tokens.admin.accessToken, key: randomUUID(),
    body: { sessionTypeId: catalog.sessionTypeId, coachId: users.coach.id, startsAt: futureA.toISOString() },
  });
  const sB = await req('/scheduling/sessions', {
    method: 'POST', access: tokens.admin.accessToken, key: randomUUID(),
    body: { sessionTypeId: catalog.sessionTypeId, coachId: users.coach.id, startsAt: futureB.toISOString() },
  });
  assert.equal(sA.status, 201);
  assert.equal(sB.status, 201);

  // Client books Session A, Admin approves
  const bk = await req('/client-workflows/bookings', {
    method: 'POST', access: tokens.client2.accessToken, key: randomUUID(),
    body: { scheduledSessionId: sA.body.sessionId, membershipId },
  });
  assert.equal(bk.status, 201, JSON.stringify(bk.body));
  assert.equal((await req(`/bookings/${bk.body.bookingId}/approve`, {
    method: 'POST', access: tokens.admin.accessToken, key: randomUUID(), body: {},
  })).status, 204);

  // Client requests RESCHEDULE from Session A to Session B
  const chg = await req(`/client-workflows/bookings/${bk.body.bookingId}/changes`, {
    method: 'POST', access: tokens.client2.accessToken, key: randomUUID(),
    body: { kind: 'RESCHEDULE', targetSessionId: sB.body.sessionId, reason: 'Prefer tomorrow slot' },
  });
  assert.equal(chg.status, 201, JSON.stringify(chg.body));

  const beforeTargetCancel = await db.notificationOutbox.count({
    where: { recipientId: users.client2.id, channel: 'IN_APP', resourceId: chg.body.requestId },
  });
  assert.equal(beforeTargetCancel, 0);

  // Admin cancels Session B (target session!)
  const cancelB = await req(`/scheduling/sessions/${sB.body.sessionId}/cancel`, {
    method: 'POST', access: tokens.admin.accessToken, key: randomUUID(),
    body: { expectedRevision: 1, reason: 'Coach unavailable for target slot' },
  });
  assert.equal(cancelB.status, 204, JSON.stringify(cancelB.body));

  // ADV-06: Client MUST receive exactly 1 BOOKING notification for the auto-rejected reschedule request!
  const afterTargetCancel = await db.notificationOutbox.findMany({
    where: { recipientId: users.client2.id, channel: 'IN_APP', resourceId: chg.body.requestId },
  });
  assert.equal(afterTargetCancel.length, 1, 'Client must receive exactly 1 notification when reschedule target session is cancelled');

  // ADV-14: Dismissing an outbox failure must record AuditAction.NOTIFICATION_DISMISSED
  const row = afterTargetCancel[0];
  await db.notificationOutbox.update({
    where: { id: row.id },
    data: { state: 'FAILED', failureCode: 'SYNTHETIC_FAILURE', leaseId: null, leaseUntil: null },
  });
  const dis = await req(`/notifications/${row.id}/dismiss`, {
    method: 'POST', access: tokens.admin.accessToken, key: randomUUID(),
    body: { reason: 'Resolved manually' },
  });
  assert.equal(dis.status, 204, JSON.stringify(dis.body));
  const auditDismiss = await db.auditLog.findFirst({
    where: { targetId: row.id, action: 'NOTIFICATION_DISMISSED' },
  });
  assert.ok(auditDismiss, 'Dismiss must write AuditAction.NOTIFICATION_DISMISSED');

  // RE-E-01: NOTIFICATION_DISMISSED must appear in Operations Center audit API & compliance exports with no duplicates
  const opsAudit = await req('/operations/audit?limit=100', {
    access: tokens.admin.accessToken,
  });
  assert.equal(opsAudit.status, 200, JSON.stringify(opsAudit.body));
  const dismissedMatches = opsAudit.body.items.filter(
    (item) => item.action === 'NOTIFICATION_DISMISSED' && item.targetId === row.id,
  );
  assert.equal(
    dismissedMatches.length,
    1,
    `RE-E-01: Operations Center audit feed must include exact NOTIFICATION_DISMISSED event once: ${JSON.stringify(opsAudit.body.items.slice(0, 5))}`,
  );

  const exportReq = await req('/operations/exports', {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { type: 'AUDIT', reason: 'RE-E-01 compliance export verification' },
  });
  assert.equal(exportReq.status, 201, JSON.stringify(exportReq.body));
  const exportId = exportReq.body.id ?? exportReq.body.exportId;
  assert.ok(exportId, JSON.stringify(exportReq.body));
  const downloadRes = await fetch(base + `/operations/exports/${exportId}`, {
    headers: { authorization: 'Bearer ' + tokens.admin.accessToken, 'x-forwarded-for': nextIp() },
  });
  assert.equal(downloadRes.status, 200);
  const exportedText = await downloadRes.text();
  assert.ok(
    exportedText.includes('NOTIFICATION_DISMISSED') && exportedText.includes(row.id),
    `RE-E-01: Compliance AUDIT export must contain NOTIFICATION_DISMISSED for ${row.id}`,
  );
});

test('ADV-11 & ADV-12: Monotonic triggers block studio_api security-state rollback; legacy dormant grants hidden in /me and revocable via API', async () => {
  // 1. ADV-11: Create & revoke a session, consume a token, settle an idempotency key -> prove studio_api cannot roll them back!
  const tempLogin = await login(users.client1.normalizedEmail);
  const logoutRes = await req('/auth/logout', {
    method: 'POST',
    body: { refreshToken: tempLogin.refreshToken },
  });
  assert.equal(logoutRes.status, 204);

  const revokedSessionBefore = await db.authSession.findFirstOrThrow({
    where: { userId: users.client1.id, revokedAt: { not: null } },
    orderBy: { createdAt: 'desc' },
  });
  await assert.rejects(
    apiClient.$executeRaw`UPDATE public.auth_session SET revoked_at = NULL WHERE id = ${revokedSessionBefore.id}::uuid`,
    (err) => /Revoked auth_session cannot be reactivated/.test(String(err)),
    'studio_api must not un-revoke a revoked auth_session',
  );
  await assert.rejects(
    apiClient.$executeRaw`UPDATE public.auth_session SET revoked_at = ${new Date(revokedSessionBefore.revokedAt.getTime() + 60_000)} WHERE id = ${revokedSessionBefore.id}::uuid`,
    (err) => /Revoked auth_session cannot be reactivated/.test(String(err)),
    'studio_api must not alter revoked_at to a different non-null timestamp',
  );
  const revokedSessionAfter = await db.authSession.findUniqueOrThrow({ where: { id: revokedSessionBefore.id } });
  assert.equal(revokedSessionAfter.revokedAt.getTime(), revokedSessionBefore.revokedAt.getTime());

  // Consume a token via refresh rotation, then prove studio_api cannot reset or mutate consumed_at
  const rotLogin = await login(users.client1.normalizedEmail);
  const rotRes = await req('/auth/refresh', {
    method: 'POST',
    body: { refreshToken: rotLogin.refreshToken },
  });
  assert.equal(rotRes.status, 200);
  const consumedTokenBefore = await db.authToken.findFirstOrThrow({
    where: { userId: users.client1.id, consumedAt: { not: null } },
    orderBy: { createdAt: 'desc' },
  });
  await assert.rejects(
    apiClient.$executeRaw`UPDATE public.auth_token SET consumed_at = NULL WHERE id = ${consumedTokenBefore.id}::uuid`,
    (err) => /Consumed auth_token cannot be reset/.test(String(err)),
    'studio_api must not reset consumed_at on a consumed auth_token',
  );
  await assert.rejects(
    apiClient.$executeRaw`UPDATE public.auth_token SET consumed_at = ${new Date(consumedTokenBefore.consumedAt.getTime() + 60_000)} WHERE id = ${consumedTokenBefore.id}::uuid`,
    (err) => /Consumed auth_token cannot be reset/.test(String(err)),
    'studio_api must not alter consumed_at to a different non-null timestamp',
  );
  const consumedTokenAfter = await db.authToken.findUniqueOrThrow({ where: { id: consumedTokenBefore.id } });
  assert.equal(consumedTokenAfter.consumedAt.getTime(), consumedTokenBefore.consumedAt.getTime());

  // RE-E-L08: Non-tautological idempotency_key monotonicity checks (using valid 2xx, NULL, and result_reference
  // that are NOT blocked by idempotency_key_success_status_check!) and before/after persisted state checks.
  const settledKeyBefore = await db.idempotencyKey.findFirstOrThrow({
    where: { resultStatus: { not: null } },
  });
  const alternateValid2xx = settledKeyBefore.resultStatus === 200 ? 201 : 200;
  await assert.rejects(
    apiClient.$executeRaw`UPDATE public.idempotency_key SET result_status = NULL WHERE actor_id = ${settledKeyBefore.actorId}::uuid AND operation = ${settledKeyBefore.operation} AND key = ${settledKeyBefore.key}`,
    (err) => /Settled idempotency_key result is immutable/.test(String(err)),
    'studio_api must not clear settled idempotency_key result_status to NULL',
  );
  await assert.rejects(
    apiClient.$executeRaw`UPDATE public.idempotency_key SET result_status = ${alternateValid2xx} WHERE actor_id = ${settledKeyBefore.actorId}::uuid AND operation = ${settledKeyBefore.operation} AND key = ${settledKeyBefore.key}`,
    (err) => /Settled idempotency_key result is immutable/.test(String(err)),
    'studio_api must not overwrite settled idempotency_key result_status to a different valid 2xx',
  );
  await assert.rejects(
    apiClient.$executeRaw`UPDATE public.idempotency_key SET result_reference = ${'tampered-' + randomUUID()} WHERE actor_id = ${settledKeyBefore.actorId}::uuid AND operation = ${settledKeyBefore.operation} AND key = ${settledKeyBefore.key}`,
    (err) => /Settled idempotency_key result is immutable/.test(String(err)),
    'studio_api must not overwrite settled idempotency_key result_reference',
  );
  const settledKeyAfter = await db.idempotencyKey.findUniqueOrThrow({
    where: {
      actorId_operation_key: {
        actorId: settledKeyBefore.actorId,
        operation: settledKeyBefore.operation,
        key: settledKeyBefore.key,
      },
    },
  });
  assert.equal(settledKeyAfter.resultStatus, settledKeyBefore.resultStatus);
  assert.equal(settledKeyAfter.resultReference, settledKeyBefore.resultReference);

  // 2. ADV-12: Seed legacy dormant grant + effective grant -> /me hides dormant, explicit approval enables the supported action, revoking dormant returns 204!
  await req(`/staff-grants/${users.staff.id}/payment.record`, {
    method: 'PUT', access: tokens.admin.accessToken, key: randomUUID(), body: { enabled: true },
  });
  await db.staffGrant.upsert({
    where: { staffUserId_permission: { staffUserId: users.staff.id, permission: 'BOOKING_APPROVE' } },
    create: { staffUserId: users.staff.id, permission: 'BOOKING_APPROVE', changedById: users.admin.id },
    update: { revokedAt: null },
  });

  const staffMe = await req('/me', { access: tokens.staff.accessToken });
  assert.equal(staffMe.status, 200);
  assert.deepEqual(
    staffMe.body.permissions,
    ['PAYMENT_RECORD'],
    'ADV-12: /me must hide dormant legacy BOOKING_APPROVE grant',
  );

  const grantDormant = await req(`/staff-grants/${users.staff.id}/booking.approve`, {
    method: 'PUT', access: tokens.admin.accessToken, key: randomUUID(), body: { enabled: true },
  });
  assert.equal(grantDormant.status, 204);
  const approvedMe = await req('/me', {access:tokens.staff.accessToken});
  assert(approvedMe.body.permissions.includes('BOOKING_APPROVE'));
  assert((await db.staffGrant.findUniqueOrThrow({where:{staffUserId_permission:{staffUserId:users.staff.id,permission:'BOOKING_APPROVE'}}})).approvedAt);

  const revokeDormant = await req(`/staff-grants/${users.staff.id}/booking.approve`, {
    method: 'PUT', access: tokens.admin.accessToken, key: randomUUID(), body: { enabled: false },
  });
  assert.equal(revokeDormant.status, 204, JSON.stringify(revokeDormant.body));
  const revokedRow = await db.staffGrant.findUniqueOrThrow({
    where: { staffUserId_permission: { staffUserId: users.staff.id, permission: 'BOOKING_APPROVE' } },
  });
  assert.ok(revokedRow.revokedAt !== null, 'Legacy dormant grant must be revocable via enabled: false');
});

test('RE-E-L02: Post-renewal extend/adjust/reverse cannot re-animate superseded or terminal memberships while preserving legitimate transitions', async () => {
  const today = riyadhDate(new Date());
  const pastActivated = new Date(addRiyadhDays(today, -12) + 'T06:00:00Z');
  const pastValidFrom = new Date(addRiyadhDays(today, -10) + 'T00:00:00Z');
  const pastValidThrough = new Date(addRiyadhDays(today, -2) + 'T00:00:00Z');
  const nextMonth = addRiyadhDays(today, 30);

  // 1. Legitimate extension of an EXPIRED membership with NO competing renewal succeeds (200)
  const catSolo = await setupCatalog({ sessions: 2, complimentary: true });
  const solo = await createComplimentaryActiveMembership(users.client1.id, catSolo);
  await db.membership.update({
    where: { id: solo.membershipId },
    data: { activatedAt: pastActivated, validFrom: pastValidFrom, validThrough: pastValidThrough },
  });
  const extSolo = await req(`/memberships/${solo.membershipId}/lifecycle/extend`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedRevision: 0, reason: 'Legitimate solo expiry grace', validThrough: nextMonth },
  });
  assert.equal(extSolo.status, 200, JSON.stringify(extSolo.body));

  // 2. Expired membership WITH a newer renewal -> extend MUST be blocked (409 MEMBERSHIP_TRANSITION_INVALID) even on repeat
  const catRenew = await setupCatalog({ sessions: 2, complimentary: true });
  const m1 = await createComplimentaryActiveMembership(users.client1.id, catRenew);
  await db.membership.update({
    where: { id: m1.membershipId },
    data: { activatedAt: pastActivated, validFrom: pastValidFrom, validThrough: pastValidThrough },
  });
  // Normal renewal succeeds after expiry
  const renewal = await createComplimentaryActiveMembership(users.client1.id, catRenew);
  assert.ok(renewal.membershipId && renewal.membershipId !== m1.membershipId);

  for (let attempt = 0; attempt < 2; attempt++) {
    const extBlocked = await req(`/memberships/${m1.membershipId}/lifecycle/extend`, {
      method: 'POST',
      access: tokens.admin.accessToken,
      key: randomUUID(),
      body: { expectedRevision: 0, reason: `Attempt re-animate expired ${attempt}`, validThrough: nextMonth },
    });
    assert.equal(extBlocked.status, 409, JSON.stringify(extBlocked.body));
    assert.equal(extBlocked.body.code, 'MEMBERSHIP_TRANSITION_INVALID');
  }

  // 3. Exhausted SESSION membership (balance=0) WITH a competing renewal -> positive adjust & consumption reverse MUST fail 409
  const catSess = await setupCatalog({ sessions: 1, complimentary: true });
  const mExhausted = await createComplimentaryActiveMembership(users.client2.id, catSess);
  await db.membership.update({
    where: { id: mExhausted.membershipId },
    data: { activatedAt: pastActivated, validFrom: pastValidFrom },
  });
  // Consume its single unit via negative adjustment so balance drops to 0 cleanly (disjoint from coach schedule)
  const drain = await req(`/entitlements/memberships/${mExhausted.membershipId}/adjustments`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { units: -1, expectedBalance: 1, kind: 'ADJUSTMENT', reason: 'Exhaust single unit' },
  });
  assert.equal(drain.status, 201, JSON.stringify(drain.body));
  const drainEntryId = drain.body.entryId;

  // Renew same package version cleanly while mExhausted has 0 balance and 0 commitments
  const sessRenewal = await createComplimentaryActiveMembership(users.client2.id, catSess);
  assert.ok(sessRenewal.membershipId);

  // Positive adjust on mExhausted must be blocked
  const adjBlocked = await req(`/entitlements/memberships/${mExhausted.membershipId}/adjustments`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { units: 1, expectedBalance: 0, kind: 'ADJUSTMENT', reason: 'Attempt re-animate exhausted' },
  });
  assert.equal(adjBlocked.status, 409, JSON.stringify(adjBlocked.body));
  assert.equal(adjBlocked.body.code, 'MEMBERSHIP_TRANSITION_INVALID');

  // Reversing the -1 entry (net +1) on mExhausted must also be blocked
  const revBlocked = await req(`/entitlements/memberships/${mExhausted.membershipId}/entries/${drainEntryId}/reverse`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { reason: 'Attempt reverse drain after renewal' },
  });
  assert.equal(revBlocked.status, 409, JSON.stringify(revBlocked.body));
  assert.equal(revBlocked.body.code, 'MEMBERSHIP_TRANSITION_INVALID');

  // 4. TERMINATED membership -> extend, positive adjust, and positive reverse MUST all fail 409 MEMBERSHIP_TRANSITION_INVALID
  const catTerm = await setupCatalog({ sessions: 2, complimentary: true });
  const mTerm = await createComplimentaryActiveMembership(users.client1.id, catTerm);
  const termDrain = await req(`/entitlements/memberships/${mTerm.membershipId}/adjustments`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { units: -1, expectedBalance: 2, kind: 'ADJUSTMENT', reason: 'Pre-termination debit' },
  });
  assert.equal(termDrain.status, 201);
  const termRes = await req(`/memberships/${mTerm.membershipId}/lifecycle/terminate`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedRevision: 0, reason: 'Terminate membership' },
  });
  assert.equal(termRes.status, 200);

  const termExt = await req(`/memberships/${mTerm.membershipId}/lifecycle/extend`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedRevision: 1, reason: 'Extend after terminate', validThrough: nextMonth },
  });
  assert.equal(termExt.status, 409);
  assert.equal(termExt.body.code, 'MEMBERSHIP_TRANSITION_INVALID');

  const termAdj = await req(`/entitlements/memberships/${mTerm.membershipId}/adjustments`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { units: 1, expectedBalance: 1, kind: 'ADJUSTMENT', reason: 'Positive adjust after terminate' },
  });
  assert.equal(termAdj.status, 409);
  assert.equal(termAdj.body.code, 'MEMBERSHIP_TRANSITION_INVALID');

  const termRev = await req(`/entitlements/memberships/${mTerm.membershipId}/entries/${termDrain.body.entryId}/reverse`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { reason: 'Reverse debit after terminate' },
  });
  assert.equal(termRev.status, 409);
  assert.equal(termRev.body.code, 'MEMBERSHIP_TRANSITION_INVALID');

  // 5. SUSPENDED membership without renewal -> legitimate positive adjustment still succeeds (201)
  const catSusp = await setupCatalog({ sessions: 2, complimentary: true });
  const mSusp = await createComplimentaryActiveMembership(users.client2.id, catSusp);
  const suspRes = await req(`/memberships/${mSusp.membershipId}/lifecycle/suspend`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { expectedRevision: 0, reason: 'Pause', startsOn: today, resumeOn: addRiyadhDays(today, 5) },
  });
  assert.equal(suspRes.status, 200);
  const suspAdj = await req(`/entitlements/memberships/${mSusp.membershipId}/adjustments`, {
    method: 'POST',
    access: tokens.admin.accessToken,
    key: randomUUID(),
    body: { units: 1, expectedBalance: 2, kind: 'ADJUSTMENT', reason: 'Goodwill unit during suspension' },
  });
  assert.equal(suspAdj.status, 201, JSON.stringify(suspAdj.body));
});

async function configureAttendance(sessionTypeId){
 const current=await req('/attendance-policy/configuration',{access:tokens.admin.accessToken});assert.equal(current.status,200);
 const saved=await req('/attendance-policy/configuration',{method:'POST',access:tokens.admin.accessToken,key:randomUUID(),body:{policy:{...current.body.policy,minimumMinutes:{...current.body.policy.minimumMinutes,[sessionTypeId]:20}},reason:'Approved policy fixture'}});assert.equal(saved.status,201,JSON.stringify(saved.body));
}
async function completed(sessionId){const s=await db.scheduledSession.findUniqueOrThrow({where:{id:sessionId}});return {outcome:'COMPLETED',actualStart:s.startsAt.toISOString(),actualEnd:s.endsAt.toISOString()};}
