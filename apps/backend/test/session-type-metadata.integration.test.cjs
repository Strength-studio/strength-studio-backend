const { before, beforeEach, afterEach, after, test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID, randomBytes } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const { startApp } = require("../dist/app.js");
const { loadConfig } = require("../dist/platform/config.js");
const { Sessions } = require("../dist/identity/session.service.js");
const { hashPassword } = require("../dist/identity/password.js");
const { riyadhDate } = require("../dist/platform/riyadh-calendar.js");
const { Commands } = require("../dist/platform/commands.js");
const name = "studio_session_type_metadata_test_" + randomBytes(6).toString("hex");
let owner,
  db,
  runtime,
  urls,
  app,
  base,
  users,
  tokens,
  sequence = 0;
const password = "session type metadata fixture passphrase";
before(async () => {
  const api = new URL(process.env.DATABASE_URL),
    migration = new URL(process.env.MIGRATION_DATABASE_URL);
  for (const u of [api, migration]) {
    assert(["127.0.0.1", "localhost"].includes(u.hostname));
    assert.equal(u.pathname, "/strength_studio");
  }
  assert.equal(api.host, migration.host);
  assert.equal(api.username, "studio_api");
  const control = new URL(migration);
  control.pathname = "/postgres";
  owner = new PrismaClient({ datasourceUrl: control.href });
  await owner.$executeRawUnsafe(
    `CREATE DATABASE "${name}" TEMPLATE strength_studio`,
  );
  api.pathname = migration.pathname = "/" + name;
  urls = { api, migration };
  require("./migrate-clone.cjs")(api, migration);
  db = new PrismaClient({ datasourceUrl: migration.href });
  runtime = new PrismaClient({ datasourceUrl: api.href });
  users = {};
  const passwordHash = await hashPassword(password);
  for (const role of ["ADMIN", "STAFF", "COACH", "CLIENT", "OTHER", "COACH2"]) {
    const r = role === "OTHER" ? "CLIENT" : role === "COACH2" ? "COACH" : role;
    users[role] = await db.user.create({
      data: {
        role: r,
        accountState: "ACTIVE",
        emailVerifiedAt: new Date(),
        passwordHash,
        normalizedEmail: randomUUID() + "@entitlement.example",
        ...(r === "CLIENT"
          ? { client: { create: { displayName: role } } }
          : {}),
        ...(r === "COACH" ? { coach: { create: { displayName: role } } } : {}),
      },
    });
  }
});
beforeEach(async () => {
  app = await startApp({
    ...loadConfig({ ...process.env, DATABASE_URL: urls.api.href }),
    host: "127.0.0.1",
    port: 0,
    attendanceCaptureForTesting: true,
    notificationsForTesting: true,
  });
  base = (await app.getUrl()) + "/api/v1";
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
  role = "ADMIN",
  key = randomUUID(),
  method = body === undefined ? "GET" : "POST",
) {
  const r = await fetch(base + path, {
    method,
    headers: {
      Authorization: "Bearer " + tokens[role],
      ...(body === undefined
        ? {}
        : { "Content-Type": "application/json", "Idempotency-Key": key }),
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

test('Admin session types support descriptions, optimistic edits, stable IDs, configured duration and pending per-type minima', async () => {
  const body = { code: 'META-' + randomBytes(4).toString('hex').toUpperCase(), name: 'Initial studio type', description: 'Initial description', mode: 'GROUP' };
  const created = await ok(201, '/session-types', body);
  const id = created.sessionTypeId;
  assert.equal((await req('/session-types/management', undefined, 'CLIENT')).status, 403);
  for (const permission of ['catalog.read', 'catalog.manage']) {
    await ok(204, `/staff-grants/${users.STAFF.id}/${permission}`, { enabled: true }, 'ADMIN', randomUUID(), 'PUT');
  }
  assert.equal((await req('/session-types/management', undefined, 'STAFF')).status, 403);
  const managed = async () => (await ok(200, '/session-types/management?limit=100')).items.find(x => x.id === id);
  const initial = await managed();
  assert.equal(initial.description, 'Initial description');
  assert.equal(initial.revision, 1);
  assert.equal(initial.minimumMinutes, null);
  assert.equal(initial.schedulingSettings, null);
  await ok(204, '/scheduling/settings/' + id, { durationMinutes: 42, bufferMinutes: 7, groupCapacity: 3 }, 'ADMIN', randomUUID(), 'PATCH');
  assert.equal((await managed()).schedulingSettings.durationMinutes, 42);
  const data = { expectedRevision: 1, name: 'Renamed studio type', description: 'Updated details', reason: 'Studio nomenclature update' };
  assert.equal((await req('/session-types/' + id, data, 'STAFF', randomUUID(), 'PATCH')).status, 403);
  assert.equal((await req('/session-types/' + id, { ...data, mode: 'INDIVIDUAL' }, 'ADMIN', randomUUID(), 'PATCH')).status, 400);
  const key = randomUUID();
  await ok(204, '/session-types/' + id, data, 'ADMIN', key, 'PATCH');
  await ok(204, '/session-types/' + id, data, 'ADMIN', key, 'PATCH');
  const updated = await managed();
  assert.equal(updated.id, id);
  assert.equal(updated.code, body.code);
  assert.equal(updated.mode, 'GROUP');
  assert.equal(updated.name, data.name);
  assert.equal(updated.description, data.description);
  assert.equal(updated.revision, 2);
  assert.equal(updated.minimumMinutes, null);
  assert.equal(updated.schedulingSettings.durationMinutes, 42);
  const stale = await req('/session-types/' + id, { ...data, name: 'Stale overwrite' }, 'ADMIN', randomUUID(), 'PATCH');
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'SESSION_TYPE_CHANGED');
  const events = await db.auditLog.findMany({ where: { targetId: id, action: 'CATALOG_REFERENCE_CHANGED' } });
  const edits = events.filter(e => e.redactedDetails.operation === 'edited');
  assert.equal(edits.length, 1);
  assert.equal(edits[0].redactedDetails.old.name, body.name);
  assert.equal(edits[0].redactedDetails.new.name, data.name);
  assert.equal(edits[0].reason, data.reason);
  assert.equal(edits[0].actorId, users.ADMIN.id);
});

test('concurrent session-type edits have one winner and archival retains metadata without allowing historical mutation', async () => {
  const created = await ok(201, '/session-types', { code: 'RACE-' + randomBytes(4).toString('hex').toUpperCase(), name: 'Concurrent type', mode: 'INDIVIDUAL' });
  const id = created.sessionTypeId;
  const intent = { expectedRevision: 1, name: 'A', description: 'A details', reason: 'Concurrent update' };
  const attempts = await Promise.all([
    req('/session-types/' + id, intent, 'ADMIN', randomUUID(), 'PATCH'),
    req('/session-types/' + id, { ...intent, name: 'B' }, 'ADMIN', randomUUID(), 'PATCH'),
  ]);
  assert.deepEqual(attempts.map(x => x.status).sort(), [204, 409]);
  const before = await db.sessionType.findUnique({ where: { id } });
  await ok(204, '/session-types/' + id + '/archive', { reason: 'Deactivate without deleting history' });
  const inactive = (await ok(200, '/session-types/management?limit=100')).items.find(x => x.id === id);
  assert(inactive.archivedAt);
  assert.equal(inactive.name, before.name);
  assert.equal(inactive.description, before.description);
  assert.equal(inactive.revision, 3);
  assert(!(await ok(200, '/session-types?limit=100')).items.some(x => x.id === id));
  assert.equal((await req('/session-types/' + id, { ...intent, expectedRevision: 3 }, 'ADMIN', randomUUID(), 'PATCH')).body.code, 'SESSION_TYPE_ARCHIVED');
  await assert.rejects(runtime.sessionType.update({ where: { id }, data: { name: 'Lost history', revision: 4 } }));
  await assert.rejects(runtime.sessionType.delete({ where: { id } }));
  assert.equal((await db.sessionType.findUnique({ where: { id } })).name, before.name);
});


test('a pre-metadata create command replays across upgrade without changing its original digest or issuing another type', async () => {
  const { digest } = require('../dist/identity/session.service.js');
  const oldBody = { code: 'LEGACY-' + randomBytes(4).toString('hex').toUpperCase(), name: 'Legacy type', mode: 'GROUP' };
  const original = await db.sessionType.create({ data: oldBody });
  const key = randomUUID();
  await db.idempotencyKey.create({ data: {
    actorId: users.ADMIN.id, operation: 'catalog.session-type.create', key,
    requestDigest: digest(JSON.stringify([oldBody])), expiresAt: new Date(Date.now() + 86400000),
    resultStatus: 201, resultReference: original.id,
  } });
  const result = await ok(201, '/session-types', oldBody, 'ADMIN', key);
  assert.equal(result.sessionTypeId, original.id);
  assert.equal(await db.sessionType.count({ where: { code: oldBody.code } }), 1);
  assert.equal((await db.sessionType.findUnique({ where: { id: original.id } })).description, '');
});
