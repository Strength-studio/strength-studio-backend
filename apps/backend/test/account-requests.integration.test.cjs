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
const { createHash } = require("node:crypto");
const { schemaInventory } = require("./privacy-schema-fixture.cjs");
const inventory = require("../../../docs/privacy/data-inventory.json");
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

test("privacy inventory covers every public/private entity, field and actual SQL foreign key", async () => {
  const actual = await schemaInventory(db);
  assert.deepEqual(actual.tables, inventory.tables.map(({ name, columns }) => ({ name, columns })));
  assert.deepEqual(actual.foreignKeys, inventory.foreignKeys);
  assert(actual.foreignKeys.every((edge) => ["a", "r"].includes(edge.deleteAction)),
    "Account history must not acquire cascade-delete dependencies");
  for (const table of inventory.tables) {
    assert(table.categories.length > 0, table.name);
    assert.deepEqual(Object.keys(table.fieldClasses), table.columns, table.name);
  }
});

async function protectedSnapshot() {
  const result = {};
  // Hash complete rows, including evidence bytes/JSON/credential digests. Failure
  // output contains table names and hashes, never secret or private record values.
  for (const { name } of inventory.tables) {
    const identifier = name.split(".").map((s) => '"' + s.replaceAll('"', '""') + '"').join(".");
    const rows = await db.$queryRawUnsafe(`SELECT row_to_json(t)::text AS value FROM ${identifier} t`);
    result[name] = rows.map(({ value }) => createHash("sha256").update(value).digest("hex")).sort();
  }
  return result;
}

test("deletion request and acknowledgement preserve populated ledgers, installments, attendance, private evidence, commissions, credentials and every existing row", async () => {
  const client = await db.user.create({ data: {
    role: "CLIENT", accountState: "ACTIVE", emailVerifiedAt: new Date(),
    normalizedEmail: randomUUID() + "@retention.example", passwordHash: await hashPassword(password),
    client: { create: { displayName: "Synthetic retention subject" } },
  } });
  tokens.PRESERVE = (await app.get(Sessions).login(client.normalizedEmail, password)).accessToken;
  const type = await db.sessionType.create({ data: {
    code: randomUUID().toUpperCase(), name: "Synthetic retention service", mode: "GROUP",
  } });
  const activatedAt = new Date(Date.now() - 86400000);
  async function purchase(price) {
    const offer = await db.package.create({ data: { code: randomUUID().toUpperCase() } });
    const version = await db.packageVersion.create({ data: {
      packageId: offer.id, version: 1, name: "Synthetic retention package", description: "Fixture only",
      price, kind: "SESSION", validityDays: 12, sessionAllowance: 5,
      eligibility: { create: { sessionTypeId: type.id } },
    } });
    await db.packageVersion.update({ where: { id: version.id }, data: { publishedAt: activatedAt } });
    const [{ terms }] = await db.$queryRaw`SELECT purchase_terms_for_version(${version.id}::uuid) AS terms`;
    return db.purchase.create({ data: {
      clientId: client.id, packageVersionId: version.id,
      type: price === "0.00" ? "COMPLIMENTARY" : "POSITIVE_PRICE",
      acceptedById: users.ADMIN.id, acceptedAt: activatedAt, terms,
      acceptance: { create: { agreementMethod: "VERBAL_AGREEMENT", agreementEvidence: "Synthetic agreement", purpose: "Fixture" } },
    } });
  }
  const free = await purchase("0.00"), paid = await purchase("100.00");
  const membership = await db.membership.create({ data: {
    purchaseId: free.id, status: "ACTIVE", activatedAt,
    validFrom: new Date(riyadhDate(activatedAt) + "T00:00:00Z"),
    validThrough: new Date(riyadhDate(new Date(Date.now() + 86400000)) + "T00:00:00Z"),
    initialSessionAllowance: 5,
  } });
  await require("./entitlement-fixture.cjs")(db, membership, users.ADMIN.id);
  await ok(201, `/finance/purchases/${paid.id}/installments`, {
    installments: [{ amount: "100.00", dueOn: riyadhDate(new Date()) }],
    agreementEvidence: "Synthetic installment agreement",
  });
  const payment = await ok(201, "/payments", {
    clientId: client.id, intakeId: randomUUID(), amount: "100.00", currency: "SAR", method: "CASH",
    receivedAt: new Date(Date.now() - 1000).toISOString(), reference: "Synthetic receipt",
  });
  await ok(200, `/payments/${payment.paymentId}/verify`, {});
  await ok(200, `/payments/${payment.paymentId}/authorize`, { evidenceExceptionReason: "Synthetic evidence review" });
  const installment = await db.installment.findFirstOrThrow({ where: { purchaseId: paid.id } });
  await ok(201, `/payments/${payment.paymentId}/allocations`, {
    purchaseId: paid.id, installmentId: installment.id, amount: "40.00",
  });
  const credit = await ok(201, `/finance/clients/${client.id}/credit`, {
    amount: "20.00", reason: "Synthetic manual credit provenance",
  });
  await ok(201, `/finance/credit-lots/${credit.creditLotId}/apply`, {
    purchaseId: paid.id, installmentId: installment.id, amount: "10.00", reason: "Synthetic credit application",
  });
  const start = new Date(Date.now() - 3600000), end = new Date(start.valueOf() + 1800000);
  const session = await db.scheduledSession.create({ data: {
    sessionTypeId: type.id, coachId: users.COACH2.id, startsAt: start, endsAt: end, bufferMinutes: 0, capacity: 5,
  } });
  const booking = await db.booking.create({ data: {
    clientId: client.id, membershipId: membership.id, scheduledSessionId: session.id, status: "CONFIRMED",
  } });
  const { defaultPolicy } = require("../dist/attendance-policy/rules.js");
  await ok(201, "/attendance-policy/configuration", {
    policy: { ...defaultPolicy, minimumMinutes: { [type.id]: 20 } }, reason: "Synthetic fixture policy only",
  });
  await ok(201, "/attendance-policy/submissions", {
    bookingId: booking.id, expectedRevision: 0, expectedScheduleRevision: 1,
    outcome: "COMPLETED", actualStart: start.toISOString(), actualEnd: end.toISOString(),
    notes: "Synthetic private attendance note",
  }, "COACH2");
  const verification = await ok(201, "/attendance-policy/verifications", {
    bookingId: booking.id, expectedRevision: 1, expectedScheduleRevision: 1,
  });
  const dispute = await ok(201, "/attendance-policy/disputes", {
    bookingId: booking.id, verificationId: verification.reference, reason: "OTHER", explanation: "Synthetic private evidence review",
  }, "PRESERVE");
  const bytes = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n");
  const upload = await fetch(base + `/attendance-policy/disputes/${dispute.reference}/evidence`, {
    method: "POST", headers: { Authorization: "Bearer " + tokens.PRESERVE, "Content-Type": "application/pdf", "Idempotency-Key": randomUUID() }, body: bytes,
  });
  assert.equal(upload.status, 201); const evidence = await upload.json();
  const commission = await ok(201, "/admin/commissions", {
    coachId: users.COACH2.id, amount: "100.00", periodStart: riyadhDate(activatedAt), periodEnd: riyadhDate(new Date()),
    notes: "Synthetic private commission note", reason: "Synthetic manual assignment",
  });
  await ok(201, `/admin/commissions/${commission.distributionId}/payments`, {
    expectedRevision: 1, amount: "25.00", paidAt: new Date(Date.now() - 1000).toISOString(),
    reference: "Synthetic commission receipt", notes: "Synthetic partial payment", reason: "Synthetic manual payment",
  });
  await db.authToken.create({ data: { userId: client.id, purpose: "PASSWORD_RESET", digest: randomBytes(32).toString("hex"), expiresAt: new Date(Date.now() + 3600000) } });
  // The test must exercise nonempty protected data, including a used unit and real bytes.
  for (const model of ["financeEntry", "installment", "paymentAllocation", "entitlementEntry", "attendanceVerification", "attendanceEvidence", "notificationOutbox", "authSession", "authToken"])
    assert(await db[model].count() > 0, model);
  const before = await protectedSnapshot();
  const allowedAdditions = new Set(["public.account_deletion_request", "public.account_deletion_acknowledgement", "public.audit_log", "public.idempotency_key"]);
  function preserves(after) {
    for (const [table, hashes] of Object.entries(before)) {
      if (allowedAdditions.has(table)) {
        for (const hash of hashes) assert(after[table].includes(hash), table + " existing row changed");
      } else assert.deepEqual(after[table], hashes, table + " changed during request handling");
    }
  }
  for (const role of ["PRESERVE", "COACH2"]) {
    const key = randomUUID();
    const created = await ok(202, "/me/account-deletion-request", { confirm: true }, role, key);
    assert.deepEqual(await ok(202, "/me/account-deletion-request", { confirm: true }, role, key), created);
    preserves(await protectedSnapshot());
    const path = `/admin/account-deletion-requests/${created.requestId}/acknowledge`;
    const acknowledgementKey = randomUUID();
    const reason = { reason: "Receipt acknowledged; owner retention policy required" };
    await ok(200, path, reason, "ADMIN", acknowledgementKey);
    await ok(200, path, reason, "ADMIN", acknowledgementKey);
    preserves(await protectedSnapshot());
    const status = await ok(200, "/me/account-deletion-request", undefined, role);
    assert.equal(status.request.status, "ACKNOWLEDGED");
    assert.equal(status.processingEnabled, false); assert.equal(status.retentionPolicyConfigured, false);
    await ok(200, "/me", undefined, role); // This is a request, not authorized account closure.
  }
  assert.equal(await db.accountDeletionRequest.count({ where: { userId: { in: [client.id, users.COACH2.id] } } }), 2);
  assert.deepEqual(Buffer.from((await db.attendanceEvidence.findUniqueOrThrow({ where: { id: evidence.reference } })).content), bytes);
  const download = "/attendance-policy/evidence/" + evidence.reference;
  for (const role of ["COACH2", "OTHER", "STAFF"]) assert.equal((await req(download, undefined, role)).status, 404);
  const own = await fetch(base + download, { headers: { Authorization: "Bearer " + tokens.PRESERVE } });
  assert.equal(own.status, 200); assert.deepEqual(Buffer.from(await own.arrayBuffer()), bytes);
  for (const role of ["CLIENT", "STAFF"]) await ok(403, `/admin/commissions/${commission.distributionId}`, undefined, role);
  const ownCommission = await ok(200, `/coach/commissions/${commission.distributionId}`, undefined, "COACH2");
  assert.equal(ownCommission.status, "PARTIALLY_PAID"); assert.equal(ownCommission.paidAmount, "25.00");
});
