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
const name = "studio_staff_finance_test_" + randomBytes(6).toString("hex");
let owner,
  db,
  runtime,
  urls,
  app,
  base,
  users,
  tokens,
  sequence = 0;
const password = "installment fixture passphrase";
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
async function fixture(
  price = "100.00",
  clientId = users.CLIENT.id,
  fixtureDb = db,
) {
  const type = await fixtureDb.sessionType.create({
    data: {
      code: randomUUID().toUpperCase(),
      name: "Installment service",
      mode: "GROUP",
    },
  });
  const offer = await fixtureDb.package.create({
    data: { code: randomUUID().toUpperCase() },
  });
  const version = await fixtureDb.packageVersion.create({
    data: {
      packageId: offer.id,
      version: 1,
      name: "Installment package",
      description: "Agreed fixture",
      price,
      kind: "SESSION",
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
      type: price === "0.00" ? "COMPLIMENTARY" : "POSITIVE_PRICE",
      acceptedById: users.ADMIN.id,
      acceptedAt: new Date(),
      terms,
      acceptance: {
        create: {
          agreementMethod: "VERBAL_AGREEMENT",
          agreementEvidence: "Original agreement",
          purpose: "Fixture",
        },
      },
    },
  });
  return { purchase, root: "/finance/purchases/" + purchase.id };
}
const day = (offset = 0) =>
  riyadhDate(new Date(Date.now() + offset * 86400000));
const schedule = (
  lines = [
    ["40.00", day(-1)],
    ["60.00", day(2)],
  ],
) => ({
  installments: lines.map(([amount, dueOn]) => ({ amount, dueOn })),
  agreementEvidence: "Separately agreed installment schedule, reference 12",
});
async function plan(f, lines) {
  await ok(201, f.root + "/installments", schedule(lines));
  return ok(200, f.root);
}
async function payment(amount = "100.00", clientId = users.CLIENT.id) {
  const { paymentId } = await ok(201, "/payments", {
    clientId,
    intakeId: randomUUID(),
    amount,
    currency: "SAR",
    method: "CASH",
    receivedAt: new Date(Date.now() - 1000).toISOString(),
    reference: randomUUID(),
  });
  await ok(200, "/payments/" + paymentId + "/verify", {});
  return paymentId;
}
const allocate = (paymentId, purchaseId, amount, installmentId) =>
  ok(201, "/payments/" + paymentId + "/allocations", {
    purchaseId,
    amount,
    ...(installmentId ? { installmentId } : {}),
  });
const reason = "Explicit fixture evidence review and duplicate-source check";
async function authorized(amount = "100.00", clientId = users.CLIENT.id) {
  const id = await payment(amount, clientId);
  await ok(200, "/payments/" + id + "/authorize", {
    evidenceExceptionReason: reason,
  });
  return id;
}
const position = (id, role = "ADMIN") =>
  ok(200, "/finance/payments/" + id, undefined, role);
const correction = (body, role = "ADMIN") =>
  ok(
    201,
    role === "ADMIN" ? "/finance/corrections" : "/finance/correction-requests",
    { reason, ...body },
    role,
  );
const decision = (id, approve = true) =>
  ok(201, "/finance/corrections/" + id + "/decision", {
    decision: approve ? "APPROVED" : "REJECTED",
    reason,
  });
const refund = (id, amount = "40.00", role = "ADMIN", extra = {}) =>
  ok(
    201,
    "/finance/refunds",
    { paymentId: id, bucket: "UNAPPLIED", amount, reason, ...extra },
    role,
  );
const approve = (id, amount = "40.00") =>
  ok(201, "/finance/refunds/" + id + "/decision", {
    decision: "APPROVED",
    amount,
    reason,
  });
const execute = (id) =>
  ok(201, "/finance/refunds/" + id + "/execution", { method: "CASH", reason });
async function resolve(id, state = "PAID", actualAmount = "40.00", extra = {}) {
  return ok(201, "/finance/refunds/" + id + "/resolution", {
    state,
    reason,
    ...(["PAID", "PARTIAL"].includes(state)
      ? {
          actualAmount,
          payoutAt: new Date().toISOString(),
          evidenceRef: randomUUID(),
        }
      : {}),
    ...extra,
  });
}

test('approved Staff independently records, verifies, allocates, activates fully-funded membership and records refund payout without Admin exceptions', async () => {
 for(const action of ['finance.read','payment.record','payment.verify','payment.allocate','payment.authorize','installment.manage','membership.activate','membership.manage','refund.request','refund.decide','refund.execute','refund.reconcile']) await ok(204,`/staff-grants/${users.STAFF.id}/${action}`,{enabled:true},'ADMIN',randomUUID(),'PUT');
 const f=await fixture();
 await ok(201,f.root+'/installments',schedule([['100.00',day(2)]]),'STAFF');
 const {paymentId}=await ok(201,'/payments',{clientId:users.CLIENT.id,intakeId:randomUUID(),amount:'150.00',currency:'SAR',method:'CASH',receivedAt:new Date(Date.now()-1000).toISOString(),reference:randomUUID()},'STAFF');
 await ok(200,'/payments/'+paymentId+'/verify',{},'STAFF');
 await ok(200,'/payments/'+paymentId+'/authorize',{evidenceExceptionReason:reason},'STAFF');
 const detail=await ok(200,f.root,undefined,'STAFF');
 await ok(201,'/payments/'+paymentId+'/allocations',{purchaseId:f.purchase.id,installmentId:detail.installments[0].id,amount:'100.00'},'STAFF');
 assert.equal((await req('/purchases/'+f.purchase.id+'/activate-membership',{override:true,overrideReason:reason},'STAFF')).status,403);
 const activated=await ok(200,'/purchases/'+f.purchase.id+'/activate-membership',{},'STAFF');
 assert.equal(activated.overrideUsed,false);
 const grant=await db.entitlementEntry.findFirst({where:{membershipId:activated.membership.id,kind:'INITIAL_GRANT'}});assert.equal(grant.actorId,users.STAFF.id);assert.equal(grant.units,5);
 const r=await ok(201,'/finance/refunds',{paymentId,bucket:'UNAPPLIED',amount:'40.00',reason},'STAFF');
 await ok(201,'/finance/refunds/'+r.refundId+'/decision',{decision:'APPROVED',amount:'40.00',reason},'STAFF');
 await ok(201,'/finance/refunds/'+r.refundId+'/execution',{method:'CASH',reason},'STAFF');
 const body={state:'PAID',actualAmount:'40.00',payoutAt:new Date().toISOString(),evidenceRef:randomUUID(),reason};const key=randomUUID();
 await ok(201,'/finance/refunds/'+r.refundId+'/resolution',body,'STAFF',key);
 await ok(201,'/finance/refunds/'+r.refundId+'/resolution',body,'STAFF',key);
 const position=await ok(200,'/finance/payments/'+paymentId);
 assert.equal(position.netCashAmount,'110.00');
 assert.equal(await db.financeEntry.count({where:{refundId:r.refundId,kind:'REFUND_PAID'}}),1);
 assert.equal((await req('/finance/reconciliation',undefined,'STAFF')).status,403);
 await ok(204,`/staff-grants/${users.STAFF.id}/refund.reconcile`,{enabled:false},'ADMIN',randomUUID(),'PUT');
 assert.equal((await req('/finance/refunds/'+r.refundId+'/resolution',body,'STAFF',key)).status,403);
});
