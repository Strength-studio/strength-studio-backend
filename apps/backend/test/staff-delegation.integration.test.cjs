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
const name = "studio_staff_delegation_test_" + randomBytes(6).toString("hex");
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

test('dormant Staff rows stay denied until explicit Admin approval; grants and revocations take effect in an existing session', async () => {
 const { delegated } = { delegated: ['finance.read','installment.manage','payment.verify','payment.allocate','membership.activate','schedule.read','schedule.manage','booking.read','booking.assist','booking.approve','booking.cancel.decide','attendance.read'] };
 for(const action of delegated) await db.staffGrant.create({data:{staffUserId:users.STAFF.id,permission:action.toUpperCase().replaceAll('.','_'),changedById:users.ADMIN.id}});
 assert.deepEqual((await ok(200,'/me',undefined,'STAFF')).permissions,[]);
 assert.equal((await req('/finance/purchases',undefined,'STAFF')).status,403);
 const enabled=['finance.read','installment.manage','payment.verify','payment.allocate','payment.authorize','membership.activate','membership.manage','schedule.read','schedule.manage','booking.read','booking.assist','booking.approve','booking.cancel.decide','attendance.read','refund.request','refund.decide','refund.execute','refund.reconcile'];
 for(const action of enabled) {
  assert.equal((await req(`/staff-grants/${users.STAFF.id}/${action}`,{enabled:true},'STAFF',randomUUID(),'PUT')).status,403);
  const key=randomUUID();
  await ok(204,`/staff-grants/${users.STAFF.id}/${action}`,{enabled:true},'ADMIN',key,'PUT');
  await ok(204,`/staff-grants/${users.STAFF.id}/${action}`,{enabled:true},'ADMIN',key,'PUT');
 }
 const identity=await ok(200,'/me',undefined,'STAFF');
 assert.equal(identity.permissions.length,enabled.length);
 await ok(200,'/finance/purchases',undefined,'STAFF');
 await ok(200,'/memberships',undefined,'STAFF');
 await ok(200,'/scheduling/settings',undefined,'STAFF');
 const type=await ok(201,'/session-types',{code:'STAFF-'+randomBytes(4).toString('hex').toUpperCase(),name:'Delegated scheduling',mode:'GROUP'});
 await ok(204,'/scheduling/settings/'+type.sessionTypeId,{durationMinutes:45,bufferMinutes:5,groupCapacity:3},'STAFF',randomUUID(),'PATCH');
 await ok(204,`/staff-grants/${users.STAFF.id}/schedule.manage`,{enabled:false},'ADMIN',randomUUID(),'PUT');
 assert.equal((await req('/scheduling/settings/'+type.sessionTypeId,{durationMinutes:60,bufferMinutes:0,groupCapacity:2},'STAFF',randomUUID(),'PATCH')).status,403);
 for(const path of ['/admin/commissions','/operations/report','/finance/reconciliation']) assert.equal((await req(path,undefined,'STAFF')).status,403);
 for(const action of ['commission.read','finance.correct','membership.activate_exception','operations.export']) assert.equal((await req(`/staff-grants/${users.STAFF.id}/${action}`,{enabled:true},'ADMIN',randomUUID(),'PUT')).status,400);
 const audits=await db.auditLog.findMany({where:{action:'STAFF_GRANT_CHANGED'}});
 assert.equal(audits.length,enabled.length+1);
 assert(audits.every(a=>a.actorId===users.ADMIN.id));
 const authority=await runtime.$queryRaw`SELECT public.studio_actor_can(${users.STAFF.id}::uuid,'refund.execute') AS permitted, public.studio_actor_can(${users.STAFF.id}::uuid,'__admin_only_finance_post') AS forbidden`;
 assert.equal(authority[0].permitted,true);assert.equal(authority[0].forbidden,false);
});
