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
const name = "studio_notification_test_" + randomBytes(6).toString("hex");
let owner,
  db,
  runtime,
  urls,
  app,
  base,
  users,
  tokens,
  sequence = 0;
const password = "notification fixture passphrase";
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
const {Notifications}=require('../dist/notifications/notification.service.js');
const {notificationText}=require('../dist/notifications/templates.js');
async function event(recipient=users.CLIENT.id,category='BOOKING',channel='IN_APP',state='PENDING'){
 const a=await db.auditLog.create({data:{actorId:users.ADMIN.id,action:'CATALOG_CREATED',targetType:'PACKAGE',targetId:randomUUID(),requestId:randomUUID(),reason:'Private secret-bearing note must never enter a notification',redactedDetails:{}}});
 return db.notificationOutbox.create({data:{auditId:a.id,recipientId:recipient,resourceId:randomUUID(),category,channel,state}});
}
const service=()=>app.get(Notifications);
test('outbox is atomic with an approved domain audit and preserves exact Coach recipient without private evidence',async()=>{
 const type=await db.sessionType.create({data:{code:'NOTIFY-'+randomBytes(6).toString('hex').toUpperCase(),name:'Notification fixture',mode:'GROUP'}});
 const startsAt=new Date(Date.now()+86400000);
 const session=await db.scheduledSession.create({data:{sessionTypeId:type.id,coachId:users.COACH.id,startsAt,endsAt:new Date(startsAt.valueOf()+1800000),capacity:5,bufferMinutes:0}});
 const audit={actorId:users.ADMIN.id,action:'SCHEDULED_SESSION_CREATED',targetType:'SCHEDULED_SESSION',targetId:session.id,requestId:randomUUID(),reason:'Private financial notes',redactedDetails:{}};
 const before=await db.notificationOutbox.count();
 await assert.rejects(db.$transaction(async tx=>{const a=await tx.auditLog.create({data:audit});assert.equal(await tx.notificationOutbox.count({where:{auditId:a.id}}),2);throw Error('rollback');}));
 assert.equal(await db.notificationOutbox.count(),before);
 const a=await db.auditLog.create({data:audit});const jobs=await db.notificationOutbox.findMany({where:{auditId:a.id}});assert.equal(jobs.length,2);assert(jobs.every(j=>j.recipientId===users.COACH.id&&j.category==='COACH_SCHEDULE'&&j.resourceId===session.id));assert.doesNotMatch(JSON.stringify(jobs),/Private financial/);
 await assert.rejects(db.notificationOutbox.create({data:{auditId:a.id,recipientId:users.COACH.id,category:'COACH_SCHEDULE',resourceId:session.id,channel:'IN_APP',state:'PENDING'}}));
 await service().dispatch();assert.equal(await db.notificationInbox.count({where:{recipientId:users.COACH.id}}),1);
});
test('workers persist own inbox exactly once across duplicate completion and independent service instances',async()=>{
 const job=await event();const claimed=await service().claim();assert.equal(claimed.id,job.id);await service().complete(claimed);await service().complete(claimed);
 assert.equal(await db.notificationInbox.count({where:{id:job.id}}),1);assert.equal((await db.notificationOutbox.findUnique({where:{id:job.id}})).state,'DELIVERED');
 const mine=await ok(200,'/notifications',undefined,'CLIENT');assert(mine.items.some(r=>r.id===job.id));assert.doesNotMatch(JSON.stringify(mine),/Private|actorId|auditId|reason|secret|commission|email/);
});
test('expired leases reclaim with fencing; stale worker cannot acknowledge or create inbox',async()=>{
 const job=await event();const old=await service().claim();await db.notificationOutbox.update({where:{id:job.id},data:{leaseUntil:new Date(0)}});const replacement=await service().claim();assert.notEqual(old.lease_id,replacement.lease_id);
 await service().complete(old);assert.equal(await db.notificationInbox.count({where:{id:job.id}}),0);await service().complete(replacement);assert.equal(await db.notificationInbox.count({where:{id:job.id}}),1);
});
test('concurrent workers claim each source once',async()=>{
 const jobs=await Promise.all([event(),event(),event()]);const claimed=await Promise.all([service().claim(),service().claim(),service().claim()]);assert.equal(new Set(claimed.map(r=>r.id)).size,3);assert.deepEqual(new Set(claimed.map(r=>r.id)),new Set(jobs.map(r=>r.id)));await Promise.all(claimed.map(r=>service().complete(r)));
});
test('email stays paused without a supplied internal-test transport and preference defaults off',async()=>{
 const job=await event(users.CLIENT.id,'MEMBERSHIP','EMAIL','PAUSED');await service().dispatch();assert.equal((await db.notificationOutbox.findUnique({where:{id:job.id}})).state,'PAUSED');
 const pref=await ok(200,'/notifications/preferences',undefined,'CLIENT');assert.equal(pref.emailEnabled,false);assert.equal(pref.emailDelivery,'PAUSED');
 await db.notificationOutbox.update({where:{id:job.id},data:{state:'PENDING'}});const claimed=await service().claim();await service().complete(claimed);assert.equal((await db.notificationOutbox.findUnique({where:{id:job.id}})).state,'SUPPRESSED');
});
test('test transport retry uses stable provider identity, capped backoff and terminal failure; provider secrets are discarded',async()=>{
 await ok(204,'/notifications/preferences',{locale:'ar',emailEnabled:true},'CLIENT');const job=await event(users.CLIENT.id,'MEMBERSHIP','EMAIL');const seen=[];
 for(let i=0;i<8;i++){const claimed=await service().claim();await service().complete(claimed,{send:async m=>{seen.push(m);throw Error('smtp secret password');}});const current=await db.notificationOutbox.findUnique({where:{id:job.id}});assert.equal(current.attempts,i+1);if(i<7){assert.equal(current.state,'PENDING');assert(current.availableAt>new Date());await db.notificationOutbox.update({where:{id:job.id},data:{availableAt:new Date(0)}});}else assert.equal(current.state,'FAILED');}
 assert(seen.every(m=>m.deduplicationKey===job.id));assert.match(seen[0].subject,/العضوية/);assert.doesNotMatch(JSON.stringify(await db.notificationOutbox.findUnique({where:{id:job.id}})),/smtp|password/);
});
test('successful fake email has safe Arabic and English templates and stable source without exposing operational evidence',async()=>{
 for(const category of ['MEMBERSHIP','BOOKING','INSTALLMENT','ATTENDANCE','COACH_SCHEDULE','COACH_RETURN']){assert(notificationText(category,'en').title);assert.match(notificationText(category,'ar').text,/راجع/);}
 const job=await event(users.CLIENT.id,'BOOKING','EMAIL');const sent=[];await service().dispatch(25,{send:async m=>sent.push(m)});assert.equal(sent.length,1);assert.equal(sent[0].deduplicationKey,job.id);assert.equal((await db.notificationOutbox.findUnique({where:{id:job.id}})).state,'DELIVERED');
});
test('own inbox read/unread is scoped, idempotent and cursor bounded',async()=>{
 const job=await event();await service().dispatch();const key=randomUUID();await ok(204,'/notifications/'+job.id+'/read',{read:true},'CLIENT',key);await ok(204,'/notifications/'+job.id+'/read',{read:true},'CLIENT',key);
 assert((await db.notificationInbox.findUnique({where:{id:job.id}})).readAt);assert.equal((await req('/notifications/'+job.id+'/read',{read:false},'OTHER')).status,404);
 assert(!(await ok(200,'/notifications',undefined,'OTHER')).items.some(r=>r.id===job.id));assert.equal((await req('/notifications?after='+job.id,undefined,'OTHER')).status,400);await ok(204,'/notifications/'+job.id+'/read',{read:false},'CLIENT');
 assert((await ok(200,'/notifications?unread=true',undefined,'CLIENT')).items.some(r=>r.id===job.id));assert.equal((await req('/notifications?limit=101',undefined,'CLIENT')).status,400);
});
test('disabled recipients are suppressed and cannot receive visible inbox entries',async()=>{
 const job=await event(users.OTHER.id);await db.user.update({where:{id:users.OTHER.id},data:{accountState:'DISABLED'}});try{await service().dispatch();assert.equal(await db.notificationInbox.count({where:{id:job.id}}),0);assert.equal((await db.notificationOutbox.findUnique({where:{id:job.id}})).state,'SUPPRESSED');}finally{await db.user.update({where:{id:users.OTHER.id},data:{accountState:'ACTIVE'}});}
});
test('Admin failure inspection and reasoned replay have current-session and role boundaries',async()=>{
 const job=await event(users.COACH.id,'COACH_RETURN','IN_APP','FAILED');const list=await ok(200,'/notifications/failures');assert(list.items.some(r=>r.id===job.id));assert.equal((await req('/notifications/failures',undefined,'COACH')).status,403);assert.equal((await req('/notifications/'+job.id+'/replay',{reason:'Replay reviewed'},'STAFF')).status,403);
 const key=randomUUID();await ok(204,'/notifications/'+job.id+'/replay',{reason:'Replay reviewed'},'ADMIN',key);await ok(204,'/notifications/'+job.id+'/replay',{reason:'Replay reviewed'},'ADMIN',key);await service().dispatch();assert((await ok(200,'/notifications',undefined,'COACH')).items.some(r=>r.id===job.id));
 assert.equal(await db.auditLog.count({where:{action:'NOTIFICATION_REPLAYED',targetId:job.id}}),1);
});
test('default application instance cannot dispatch or replay real delivery',async()=>{
 const {Notifications}=require('../dist/notifications/notification.service.js');const config={...loadConfig({...process.env,DATABASE_URL:urls.api.href}),host:'127.0.0.1',port:0};const paused=await startApp(config);try{await assert.rejects(paused.get(Notifications).dispatch(),e=>e.getResponse().code==='NOTIFICATION_DELIVERY_PAUSED');}finally{await paused.close();}
});
test('runtime cannot edit immutable notification source or delete inbox history',async()=>{
 const job=await event();await service().dispatch();await assert.rejects(runtime.notificationOutbox.update({where:{id:job.id},data:{recipientId:users.OTHER.id}}));await assert.rejects(runtime.notificationOutbox.delete({where:{id:job.id}}));await assert.rejects(runtime.notificationInbox.delete({where:{id:job.id}}));
});


test('unselected push has authenticated capabilities, rejects token enrollment without storage, and never reports provider delivery', async () => {
  const unauthenticated = await fetch(base + '/notifications/push');
  assert.equal(unauthenticated.status, 401);
  for (const role of ['ADMIN', 'STAFF', 'COACH', 'CLIENT']) {
    const capability = await ok(200, '/notifications/push', undefined, role);
    assert.equal(capability.provider, 'UNSELECTED');
    assert.equal(capability.registration, 'DISABLED');
    assert.equal(capability.delivery, 'PAUSED');
    assert.equal(capability.nativeSdkConfigured, false);
    assert.equal(capability.requiredForPublicRelease, true);
    assert.equal(capability.smsRequiredForPublicRelease, false);
  }
  const before = await db.notificationOutbox.count();
  const token = 'synthetic-device-token-not-provider-evidence';
  const data = { installationId: randomUUID(), platform: 'IOS', token };
  const key = randomUUID();
  for (let i = 0; i < 2; i++) {
    const rejected = await req('/notifications/push/registrations', data, 'CLIENT', key);
    assert.equal(rejected.status, 409);
    assert.equal(rejected.body.code, 'PUSH_PROVIDER_UNSELECTED');
    assert(!JSON.stringify(rejected.body).includes(token));
  }
  assert.equal((await req('/notifications/push/registrations', { ...data, userId: users.OTHER.id }, 'CLIENT')).status, 400);
  assert.equal((await req('/notifications/push?userId=' + users.OTHER.id, undefined, 'CLIENT')).status, 400);
  assert.equal(await db.notificationOutbox.count(), before);
  await ok(204, '/notifications/preferences', { locale: 'en', emailEnabled: false, pushEnabled: true }, 'CLIENT');
  const job = await event(users.CLIENT.id, 'ATTENDANCE', 'PUSH');
  await service().dispatch(100);
  const stored = await db.notificationOutbox.findUnique({ where: { id: job.id } });
  assert.equal(stored.state, 'PAUSED');
  assert.equal(await db.notificationInbox.count({ where: { id: job.id } }), 0);
  assert(!JSON.stringify(stored).includes(token));
  const capabilities = await ok(200, '/notifications/push', undefined, 'CLIENT');
  assert.equal(capabilities.delivery, 'PAUSED');
});
