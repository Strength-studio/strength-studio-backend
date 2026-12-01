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
const name = 'studio_clientbooking_test_' + randomBytes(6).toString('hex');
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
    notificationsForTesting: true,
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
  const type = await db.sessionType.create({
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
  const start = Date.now() + ++sequence * 3 * 3600000;
  const session = await db.scheduledSession.create({data:{sessionTypeId:type.id,coachId:users.COACH.id,startsAt:new Date(start),endsAt:new Date(start+1800000),bufferMinutes:0,capacity:1}});
  const target = await db.scheduledSession.create({data:{sessionTypeId:type.id,coachId:users.COACH.id,startsAt:new Date(start+3600000),endsAt:new Date(start+5400000),bufferMinutes:0,capacity:1}});
  return{type,version,purchase,membership,session,target};
}
const own='/client-workflows';
const request=(f,role='CLIENT',key=randomUUID())=>ok(201,own+'/bookings',{scheduledSessionId:f.session.id,membershipId:f.membership.id},role,key);
const approve=id=>ok(204,'/bookings/'+id+'/approve',{});
const change=(id,kind='CANCEL',targetSessionId,role='CLIENT',key=randomUUID())=>ok(201,own+'/bookings/'+id+'/changes',{kind,...(targetSessionId?{targetSessionId}:{}),reason:'Client requested change'},role,key);
const decide=(id,decision='APPROVED',key=randomUUID())=>ok(200,own+'/changes/'+id+'/decision',{decision,reason:'Admin reviewed exact sessions'},'ADMIN',key);
async function another(f,clientId){
 const p=await db.purchase.create({data:{clientId,packageVersionId:f.version.id,type:'COMPLIMENTARY',acceptedById:users.ADMIN.id,acceptedAt:f.purchase.acceptedAt,terms:f.purchase.terms,acceptance:{create:{agreementMethod:'VERBAL_AGREEMENT',agreementEvidence:'Fixture',purpose:'Fixture'}}}});
 const m=await db.membership.create({data:{purchaseId:p.id,status:'ACTIVE',activatedAt:f.membership.activatedAt,validFrom:f.membership.validFrom,validThrough:f.membership.validThrough,initialSessionAllowance:f.membership.initialSessionAllowance}});await require('./entitlement-fixture.cjs')(db,m,users.ADMIN.id);return{...f,purchase:p,membership:m};
}
test('own pending requests reserve neither capacity nor units; retries retain the exact Membership and source',async()=>{
 const f=await fixture(),key=randomUUID(),before=await db.entitlementEntry.count({where:{membershipId:f.membership.id}}),b=await request(f,'CLIENT',key);assert.deepEqual(await request(f,'CLIENT',key),b);
 assert.equal(await db.booking.count({where:{scheduledSessionId:f.session.id,status:'CONFIRMED'}}),0);assert.equal(await db.entitlementEntry.count({where:{membershipId:f.membership.id}}),before);
 const mine=await ok(200,own+'/bookings',undefined,'CLIENT');assert(mine.items.some(x=>x.id===b.bookingId&&x.membershipId===f.membership.id));assert(!(await ok(200,own+'/bookings',undefined,'OTHER')).items.some(x=>x.id===b.bookingId));
 assert.equal((await req(own+'/bookings',{clientId:users.OTHER.id,scheduledSessionId:f.session.id,membershipId:f.membership.id},'CLIENT')).status,400);
});
test('Client session availability and own Membership choices reveal no roster, money or unrelated Membership',async()=>{
 const f=await fixture();const page=await ok(200,own+'/sessions?from='+encodeURIComponent(new Date().toISOString())+'&until='+encodeURIComponent(new Date(Date.now()+3*86400000).toISOString()),undefined,'CLIENT');assert(page.items.some(x=>x.id===f.session.id&&x.availableSeats===1));assert.doesNotMatch(JSON.stringify(page),/clientId|payment|commission|reason/);
 const c=await ok(200,own+'/sessions/'+f.session.id+'/memberships',undefined,'CLIENT');assert(c.items.some(x=>x.membershipId===f.membership.id&&x.eligible));assert(!(await ok(200,own+'/sessions/'+f.session.id+'/memberships',undefined,'OTHER')).items.some(x=>x.membershipId===f.membership.id));
 for(const role of ['STAFF','COACH','ADMIN'])assert.equal((await req(own+'/bookings',undefined,role)).status,403);
});
test('a Client cannot request using another Client Membership or call assisted/admin routes',async()=>{
 const f=await fixture();assert.equal((await req(own+'/bookings',{scheduledSessionId:f.session.id,membershipId:f.membership.id},'OTHER')).status,409);assert.equal((await req('/bookings',{clientId:users.CLIENT.id,scheduledSessionId:f.session.id,membershipId:f.membership.id},'CLIENT')).status,403);
 const b=await request(f);assert.equal((await req('/bookings/'+b.bookingId+'/approve',{},'CLIENT')).status,403);
});
test('multiple pending requests reserve nothing and concurrent Admin approvals cannot take the same last seat',async()=>{
 const f=await fixture(),other=await another(f,users.OTHER.id),a=await request(f),b=await request(other,'OTHER');const r=await Promise.all([req('/bookings/'+a.bookingId+'/approve',{}),req('/bookings/'+b.bookingId+'/approve',{})]);assert.deepEqual(r.map(x=>x.status).sort(),[204,409]);assert.equal(await db.booking.count({where:{scheduledSessionId:f.session.id,status:'CONFIRMED'}}),1);
});
test('cancellation request preserves confirmed booking until separate Admin approval and replays once',async()=>{
 const f=await fixture(),b=await request(f);await approve(b.bookingId);const key=randomUUID(),r=await change(b.bookingId,'CANCEL',undefined,'CLIENT',key);assert.deepEqual(await change(b.bookingId,'CANCEL',undefined,'CLIENT',key),r);assert.equal((await db.booking.findUnique({where:{id:b.bookingId}})).status,'CONFIRMED');const k=randomUUID();await decide(r.requestId,'APPROVED',k);await decide(r.requestId,'APPROVED',k);assert.equal((await db.booking.findUnique({where:{id:b.bookingId}})).status,'CANCELLED');assert.equal(await db.bookingChangeDecision.count({where:{requestId:r.requestId}}),1);
});
test('rescheduling approval is atomic and retains exact Membership without a second commitment debit',async()=>{
 const f=await fixture({allowance:1}),b=await request(f);await approve(b.bookingId);const r=await change(b.bookingId,'RESCHEDULE',f.target.id);assert.equal(await db.booking.count({where:{scheduledSessionId:f.target.id}}),0);await decide(r.requestId);const d=await db.bookingChangeDecision.findUniqueOrThrow({where:{requestId:r.requestId}}),replacement=await db.booking.findUniqueOrThrow({where:{id:d.replacementBookingId}});assert.equal(replacement.membershipId,f.membership.id);assert.equal(replacement.status,'CONFIRMED');assert.equal((await db.booking.findUnique({where:{id:b.bookingId}})).status,'CANCELLED');assert.equal((await db.entitlementEntry.aggregate({where:{membershipId:f.membership.id},_sum:{units:true}}))._sum.units,1);
});
test('failed rescheduling target rolls back original cancellation, decision, audit and notifications',async()=>{
 const f=await fixture(),b=await request(f);await approve(b.bookingId);const other=await another(f,users.OTHER.id),occupied=await request({...other,session:f.target},'OTHER');await approve(occupied.bookingId);const r=await change(b.bookingId,'RESCHEDULE',f.target.id),count=await db.auditLog.count({where:{action:'BOOKING_CANCELLED',targetId:b.bookingId}});assert.equal((await req(own+'/changes/'+r.requestId+'/decision',{decision:'APPROVED',reason:'Attempt full target'})).status,409);assert.equal((await db.booking.findUnique({where:{id:b.bookingId}})).status,'CONFIRMED');assert.equal(await db.bookingChangeDecision.count({where:{requestId:r.requestId}}),0);assert.equal(await db.auditLog.count({where:{action:'BOOKING_CANCELLED',targetId:b.bookingId}}),count);
});
test('rejecting a change preserves service state; own history omits Admin decision notes',async()=>{
 const f=await fixture(),b=await request(f),r=await change(b.bookingId);await decide(r.requestId,'REJECTED');assert.equal((await db.booking.findUnique({where:{id:b.bookingId}})).status,'PENDING');const mine=await ok(200,own+'/changes',undefined,'CLIENT');assert(mine.items.some(x=>x.id===r.requestId&&x.status==='REJECTED'));assert.doesNotMatch(JSON.stringify(mine),/Admin reviewed exact|actorId|auditId/);const jobs=await db.notificationOutbox.findMany({where:{recipientId:users.CLIENT.id,resourceId:r.requestId}});assert.equal(jobs.length,2);
});
test('wrong Client change and duplicate undecided requests are denied; concurrent decisions are singular',async()=>{
 const f=await fixture(),b=await request(f);assert.equal((await req(own+'/bookings/'+b.bookingId+'/changes',{kind:'CANCEL',reason:'Foreign'},'OTHER')).status,404);const r=await change(b.bookingId);assert.equal((await req(own+'/bookings/'+b.bookingId+'/changes',{kind:'CANCEL',reason:'Again'},'CLIENT')).status,409);const results=await Promise.all([req(own+'/changes/'+r.requestId+'/decision',{decision:'APPROVED',reason:'Approve'}),req(own+'/changes/'+r.requestId+'/decision',{decision:'REJECTED',reason:'Reject'})]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
});
test('Admin approval rechecks lifecycle and cancelled target; no auto substitution to another Membership',async()=>{
 const f=await fixture(),b=await request(f);await approve(b.bookingId);const r=await change(b.bookingId,'RESCHEDULE',f.target.id);await db.scheduledSession.update({where:{id:f.target.id},data:{cancelledAt:new Date(),cancellationReason:'Fixture cancelled'}});assert.equal((await req(own+'/changes/'+r.requestId+'/decision',{decision:'APPROVED',reason:'Review'})).status,409);assert.equal((await db.booking.findUnique({where:{id:b.bookingId}})).status,'CONFIRMED');assert.equal(await db.bookingChangeDecision.count({where:{requestId:r.requestId}}),0);
});
test('booking-change evidence is append-only and a standalone approval cannot omit its atomic service effects',async()=>{
 const f=await fixture(),b=await request(f),r=await change(b.bookingId);await assert.rejects(runtime.bookingChangeRequest.delete({where:{id:r.requestId}}));await assert.rejects(runtime.bookingChangeRequest.update({where:{id:r.requestId},data:{reason:'Rewrite'}}));const a=await db.auditLog.create({data:{actorId:users.ADMIN.id,action:'BOOKING_CHANGE_DECIDED',targetType:'BOOKING_CHANGE_REQUEST',targetId:r.requestId,redactedDetails:{}}});await assert.rejects(db.bookingChangeDecision.create({data:{requestId:r.requestId,decision:'APPROVED',actorId:users.ADMIN.id,reason:'Orphan',auditId:a.id}}));
});
test('S17-C1 F-01: client-workflows/sessions accepts 6-digit microseconds, milliseconds, no-fractional, offsets and rejects invalid instants',async()=>{
 const f=await fixture();
 const startIso=new Date(f.session.startsAt.valueOf()-60000).toISOString();
 const endIso=new Date(f.session.startsAt.valueOf()+3600000).toISOString();
 const withMicros=(iso)=>iso.replace(/\.(\d{3})Z$/,'.$1456Z');
 const noFrac=(iso)=>iso.replace(/\.\d{3}Z$/,'Z');
 const riyadh=(iso)=>{const d=new Date(new Date(iso).valueOf()+3*3600000);return d.toISOString().replace(/\.\d{3}Z$/,'+03:00');};
 const negOffset=(iso)=>{const d=new Date(new Date(iso).valueOf()-5*3600000);return d.toISOString().replace(/\.\d{3}Z$/,'.123456-05:00');};
 for(const [from,until] of [
  [withMicros(startIso),withMicros(endIso)],
  [startIso,endIso],
  [noFrac(startIso),noFrac(endIso)],
  [riyadh(startIso),riyadh(endIso)],
  [negOffset(startIso),negOffset(endIso)],
 ]){
  const page=await ok(200,`${own}/sessions?from=${encodeURIComponent(from)}&until=${encodeURIComponent(until)}&limit=25`,undefined,'CLIENT');
  assert(page.items.some(x=>x.id===f.session.id),`Missing session for window ${from}..${until}`);
 }
 for(const bad of ['2026-12-01T00:00:00','2026-12-01 00:00:00Z','2026-12-01T00:00:00.1234567Z','2026-02-29T00:00:00Z','invalid']){
  assert.equal((await req(`${own}/sessions?from=${encodeURIComponent(bad)}&until=${encodeURIComponent(endIso)}`,undefined,'CLIENT')).status,400);
 }
});
test('S17-C1 F-05: logout with expired access JWT enforces ownership binding and revokes matching server session',async()=>{
 const { JwtService }=require('@nestjs/jwt');
 const cfg=loadConfig({ ...process.env, DATABASE_URL: urls.api.href });
 const pair=await app.get(Sessions).login(users.CLIENT.normalizedEmail,password);
 const otherPair=await app.get(Sessions).login(users.OTHER.normalizedEmail,password);
 const jwt=new JwtService({ secret: cfg.signingKey });
 const decoded=jwt.decode(pair.accessToken);
 const otherDecoded=jwt.decode(otherPair.accessToken);
 const expiredAccess=jwt.sign({ sid: decoded.sid },{ subject: decoded.sub, issuer: 'strength-studio', audience: 'strength-studio-api', algorithm: 'HS256', expiresIn: -60 });
 const otherExpiredAccess=jwt.sign({ sid: otherDecoded.sid },{ subject: otherDecoded.sub, issuer: 'strength-studio', audience: 'strength-studio-api', algorithm: 'HS256', expiresIn: -60 });
 const forgedAccess=new JwtService({ secret: randomBytes(32) }).sign({ sid: decoded.sid },{ subject: decoded.sub, issuer: 'strength-studio', audience: 'strength-studio-api', algorithm: 'HS256', expiresIn: -60 });
 // Forged Bearer + valid refreshToken must fail 401 without revoking session
 const forgedRes=await fetch(base+'/auth/logout',{
  method:'POST',
  headers:{ Authorization: 'Bearer '+forgedAccess, 'Content-Type': 'application/json' },
  body: JSON.stringify({ refreshToken: pair.refreshToken }),
 });
 assert.equal(forgedRes.status,401);
 assert.equal((await db.authSession.findUniqueOrThrow({ where: { id: decoded.sid } })).revokedAt,null);
 // Cross-user expired Bearer + CLIENT refreshToken must fail 401 without revoking CLIENT session
 const mismatchRes=await fetch(base+'/auth/logout',{
  method:'POST',
  headers:{ Authorization: 'Bearer '+otherExpiredAccess, 'Content-Type': 'application/json' },
  body: JSON.stringify({ refreshToken: pair.refreshToken }),
 });
 assert.equal(mismatchRes.status,401);
 assert.equal((await db.authSession.findUniqueOrThrow({ where: { id: decoded.sid } })).revokedAt,null);
 // Matching expired Bearer + same-session refreshToken revokes with 204
 const logoutRes=await fetch(base+'/auth/logout',{
  method:'POST',
  headers:{ Authorization: 'Bearer '+expiredAccess, 'Content-Type': 'application/json' },
  body: JSON.stringify({ refreshToken: pair.refreshToken }),
 });
 assert.equal(logoutRes.status,204);
 const sessionRow=await db.authSession.findUniqueOrThrow({ where: { id: decoded.sid } });
 assert.notEqual(sessionRow.revokedAt,null);
 // Refresh and repeated logout must fail with 401 after revocation
 const reuseRes=await fetch(base+'/auth/refresh',{
  method:'POST',
  headers:{ 'Content-Type': 'application/json' },
  body: JSON.stringify({ refreshToken: pair.refreshToken }),
 });
 assert.equal(reuseRes.status,401);
 const repeatRes=await fetch(base+'/auth/logout',{
  method:'POST',
  headers:{ 'Content-Type': 'application/json' },
  body: JSON.stringify({ refreshToken: pair.refreshToken }),
 });
 assert.equal(repeatRes.status,401);
});
