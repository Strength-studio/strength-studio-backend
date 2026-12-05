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
const name = "studio_account_requests_test_" + randomBytes(6).toString("hex");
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

test('Client and Coach deletion requests are audited own-scope records and concurrent/new-key retries never duplicate them or delete business facts',async()=>{
 const before={users:await db.user.count(),finance:await db.financeEntry.count(),entitlements:await db.entitlementEntry.count()};
 for(const role of ['CLIENT','COACH']){
  const [a,b]=await Promise.all([req('/me/account-deletion-request',{confirm:true},role),req('/me/account-deletion-request',{confirm:true},role)]);assert.equal(a.status,202);assert.equal(b.status,202);assert.equal(a.body.requestId,b.body.requestId);
  const own=await ok(200,'/me/account-deletion-request',undefined,role);assert.equal(own.request.id,a.body.requestId);assert.equal(own.request.status,'REQUESTED');assert.equal(own.processingEnabled,false);assert.equal(own.retentionPolicyConfigured,false);assert.equal(own.request.userId,undefined);
  assert.equal(await db.auditLog.count({where:{action:'ACCOUNT_DELETION_REQUESTED',actorId:users[role].id}}),1);
  assert.equal((await req('/admin/account-deletion-requests',undefined,role)).status,403);
 }
 for(const role of ['ADMIN','STAFF']){await ok(403,'/me/account-deletion-request',undefined,role);await ok(403,'/me/account-deletion-request',{confirm:true},role);}
 await ok(400,'/me/account-deletion-request',{confirm:false},'CLIENT');await ok(400,'/me/account-deletion-request',{confirm:true,userId:users.OTHER.id},'CLIENT');await ok(400,'/me/account-deletion-request?userId='+users.OTHER.id,undefined,'CLIENT');
 assert.equal(await db.user.count(),before.users);assert.equal(await db.financeEntry.count(),before.finance);assert.equal(await db.entitlementEntry.count(),before.entitlements);
 await ok(200,'/me',undefined,'CLIENT');
 await assert.rejects(runtime.$executeRaw`DELETE FROM public.account_deletion_request`,e=>e.meta?.code==='42501');
});

test('Admin receipt acknowledgement requires a reason and is idempotent; own status never claims completed deletion or leaks private notes',async()=>{
 const created=await ok(202,'/me/account-deletion-request',{confirm:true},'OTHER');
 const path='/admin/account-deletion-requests/'+created.requestId+'/acknowledge';
 for(const role of ['CLIENT','STAFF','COACH'])await ok(403,path,{reason:'Unauthorized'},role);
 await ok(400,path,{reason:'   '});const body={reason:'Private Admin support escalation note'},key=randomUUID();
 await ok(200,path,body,'ADMIN',key);await ok(200,path,body,'ADMIN',key);
 const own=await ok(200,'/me/account-deletion-request',undefined,'OTHER');assert.equal(own.request.status,'ACKNOWLEDGED');assert(own.request.acknowledgedAt);assert(!JSON.stringify(own).includes('Private Admin'));assert.equal(own.processingEnabled,false);
 await ok(409,path,body);assert.equal(await db.auditLog.count({where:{targetId:created.requestId,action:'ACCOUNT_DELETION_ACKNOWLEDGED'}}),1);
 const admin=await ok(200,'/admin/account-deletion-requests?limit=1');assert.equal(admin.items.length,1);assert(admin.items[0].email);assert.equal(admin.processingEnabled,false);
 if(admin.nextCursor)await ok(200,'/admin/account-deletion-requests?limit=1&after='+admin.nextCursor);
 await ok(400,'/admin/account-deletion-requests?after='+randomUUID());
 await assert.rejects(db.$executeRaw`UPDATE account_deletion_acknowledgement SET reason='erase audit trail' WHERE request_id=${created.requestId}::uuid`,e=>e.meta?.code==='23514');
});
