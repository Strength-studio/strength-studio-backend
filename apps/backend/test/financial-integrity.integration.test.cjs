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
const name = "studio_finance_test_" + randomBytes(6).toString("hex");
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
  const type = await legacySessionType(fixtureDb, {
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

test("verification is not authorization; explicit evidence review, retry and permanent authorization source are required", async () => {
  const id = await payment(),
    f = await fixture();
  await ok(409, "/payments/" + id + "/allocations", {
    purchaseId: f.purchase.id,
    amount: "10.00",
  });
  await ok(409, "/payments/" + id + "/authorize", {});
  const key = randomUUID();
  await ok(
    200,
    "/payments/" + id + "/authorize",
    { evidenceExceptionReason: reason },
    "ADMIN",
    key,
  );
  await ok(
    200,
    "/payments/" + id + "/authorize",
    { evidenceExceptionReason: reason },
    "ADMIN",
    key,
  );
  await ok(409, "/payments/" + id + "/authorize", {
    evidenceExceptionReason: reason,
  });
  await allocate(id, f.purchase.id, "10.00");
  assert.equal((await position(id)).availableAmount, "90.00");
  assert.equal(
    await db.paymentAuthorization.count({ where: { paymentId: id } }),
    1,
  );
});
test("physical identity is globally unique across Clients and retained after receipt reversal", async () => {
  const n = await ok(201, "/finance/receipt-namespaces", {
    code: "SERIES_" + randomBytes(4).toString("hex").toUpperCase(),
    label: "Controlled cash receipt series",
    method: "CASH",
    identityVerified: true,
  });
  const body = {
    clientId: users.CLIENT.id,
    intakeId: randomUUID(),
    amount: "100.00",
    currency: "SAR",
    method: "CASH",
    receivedAt: new Date(Date.now() - 1000).toISOString(),
    receiptNamespaceId: n.id,
    receiptIdentifier: "exact/0001",
  };
  const a = await ok(201, "/payments", body);
  await ok(409, "/payments", {
    ...body,
    clientId: users.OTHER.id,
    intakeId: randomUUID(),
  });
  await ok(200, "/payments/" + a.paymentId + "/verify", {});
  await ok(200, "/payments/" + a.paymentId + "/authorize", {});
  const c = await correction({
    kind: "REVERSE_PAYMENT",
    paymentId: a.paymentId,
  });
  await decision(c.correctionId);
  await ok(409, "/payments", { ...body, intakeId: randomUUID() });
  assert.equal((await position(a.paymentId)).availableAmount, "0.00");
});
test("manual credit is immutable noncash provenance; application settles exactly and never creates a payment or cash refund", async () => {
  const f = await fixture(),
    key = randomUUID(),
    path = "/finance/clients/" + users.CLIENT.id + "/credit";
  const a = await ok(201, path, { amount: "70.00", reason }, "ADMIN", key);
  assert.deepEqual(
    await ok(201, path, { amount: "70.00", reason }, "ADMIN", key),
    a,
  );
  await ok(201, "/finance/credit-lots/" + a.creditLotId + "/apply", {
    purchaseId: f.purchase.id,
    amount: "30.00",
    reason,
  });
  await ok(201, "/finance/credit-lots/" + a.creditLotId + "/decrease", {
    amount: "10.00",
    reason,
  });
  assert.equal(
    (await ok(200, "/finance/credit-lots/" + a.creditLotId)).balanceAmount,
    "30.00",
  );
  assert.equal((await ok(200, f.root)).settledAmount, "30.00");
  const p = await authorized();
  await ok(409, "/finance/refunds", {
    paymentId: p,
    bucket: "CREDIT",
    creditLotId: a.creditLotId,
    amount: "10.00",
    reason,
  });
  assert.equal(
    (await db.creditLot.findUnique({ where: { id: a.creditLotId } })).paymentId,
    null,
  );
});
test("credit conversion is explicit, separately audited and never automatic", async () => {
  const p = await authorized("150.00"),
    f = await fixture();
  await allocate(p, f.purchase.id, "100.00");
  assert.equal((await position(p)).creditAmount, "0.00");
  await ok(201, "/finance/payments/" + p + "/convert-credit", {
    amount: "30.00",
    reason,
  });
  const b = await position(p);
  assert.equal(b.availableAmount, "20.00");
  assert.equal(b.creditAmount, "30.00");
  await ok(409, "/finance/payments/" + p + "/convert-credit", {
    amount: "20.01",
    reason,
  });
});
test("credit application honors exact Client and installment, partial payments and purchase cap", async () => {
  const f = await fixture(),
    detail = await plan(f),
    other = await fixture("100.00", users.OTHER.id),
    lot = await ok(201, "/finance/clients/" + users.CLIENT.id + "/credit", {
      amount: "100.00",
      reason,
    });
  await ok(409, "/finance/credit-lots/" + lot.creditLotId + "/apply", {
    purchaseId: f.purchase.id,
    amount: "10.00",
    reason,
  });
  await ok(409, "/finance/credit-lots/" + lot.creditLotId + "/apply", {
    purchaseId: other.purchase.id,
    amount: "10.00",
    reason,
  });
  await ok(201, "/finance/credit-lots/" + lot.creditLotId + "/apply", {
    purchaseId: f.purchase.id,
    installmentId: detail.installments[0].id,
    amount: "40.00",
    reason,
  });
  await ok(409, "/finance/credit-lots/" + lot.creditLotId + "/apply", {
    purchaseId: f.purchase.id,
    installmentId: detail.installments[0].id,
    amount: "0.01",
    reason,
  });
  assert.equal((await ok(200, f.root)).installments[0].status, "SETTLED");
});
test("concurrent credit spending serializes on one account and cannot overspend", async () => {
  const a = await fixture(),
    b = await fixture(),
    lot = await ok(201, "/finance/clients/" + users.CLIENT.id + "/credit", {
      amount: "100.00",
      reason,
    });
  const results = await Promise.all(
    [a, b].map((f) =>
      req("/finance/credit-lots/" + lot.creditLotId + "/apply", {
        purchaseId: f.purchase.id,
        amount: "80.00",
        reason,
      }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(
    (await ok(200, "/finance/credit-lots/" + lot.creditLotId)).availableAmount,
    "20.00",
  );
});
test("Staff correction permission is explicit and grants requests only; Admin initiation and authorization are separate", async () => {
  const p = await authorized(),
    f = await fixture(),
    a = await allocate(p, f.purchase.id, "20.00");
  const dto = {
    kind: "UNALLOCATE",
    allocationId: a.allocationId,
    amount: "10.00",
    reason,
  };
  await ok(403, "/finance/correction-requests", dto, "STAFF");
  const grant = await db.staffGrant.create({
    data: {
      staffUserId: users.STAFF.id,
      permission: "PAYMENT_CORRECTION_REQUEST",
      changedById: users.ADMIN.id,
    },
  });
  try {
    const c = await correction(dto, "STAFF");
    assert.equal((await position(p)).availableAmount, "80.00");
    await ok(
      403,
      "/finance/corrections/" + c.correctionId + "/decision",
      { decision: "APPROVED", reason },
      "STAFF",
    );
    await ok(403, "/finance/corrections", dto, "STAFF");
    await ok(409, "/finance/corrections/" + c.correctionId + "/decision", {
      decision: "APPROVED",
      reason,
    });
    await ok(201, "/finance/corrections/" + c.correctionId + "/initiate", {
      reason,
    });
    await decision(c.correctionId);
    assert.equal((await position(p)).availableAmount, "90.00");
  } finally {
    await db.staffGrant.update({
      where: { id: grant.id },
      data: { revokedAt: new Date(), changedById: users.ADMIN.id },
    });
  }
});
test("partial unallocation and exact inverse preserve immutable original and net receivable history", async () => {
  const p = await authorized(),
    f = await fixture(),
    a = await allocate(p, f.purchase.id, "50.00"),
    before = await db.paymentAllocation.findUnique({
      where: { id: a.allocationId },
    });
  const c = await correction({
    kind: "UNALLOCATE",
    allocationId: a.allocationId,
    amount: "20.00",
  });
  await decision(c.correctionId);
  assert.equal((await ok(200, f.root)).settledAmount, "30.00");
  const post = await db.financeEntry.findUniqueOrThrow({
      where: { correctionId: c.correctionId },
    }),
    rev = await correction({ kind: "REVERSE_ENTRY", entryId: post.id });
  await decision(rev.correctionId);
  assert.equal((await ok(200, f.root)).settledAmount, "50.00");
  assert.deepEqual(
    await db.paymentAllocation.findUnique({ where: { id: a.allocationId } }),
    before,
  );
  const duplicate = await correction({
    kind: "REVERSE_ENTRY",
    entryId: post.id,
  });
  await ok(
    409,
    "/finance/corrections/" + duplicate.correctionId + "/decision",
    { decision: "APPROVED", reason },
  );
});
test("E3 purchase detail includes exact settlement reversals for Admin and Client", async () => {
  const p = await authorized(), f = await fixture(), a = await allocate(p, f.purchase.id, "50.00");
  const release = await correction({ kind: "UNALLOCATE", allocationId: a.allocationId, amount: "20.00" });
  await decision(release.correctionId);
  const unallocation = await db.financeEntry.findUniqueOrThrow({ where: { correctionId: release.correctionId } });
  const inverse = await correction({ kind: "REVERSE_ENTRY", entryId: unallocation.id });
  await decision(inverse.correctionId);
  const reversal = await db.financeEntry.findUniqueOrThrow({ where: { correctionId: inverse.correctionId } });
  const lot = await ok(201, "/finance/clients/" + users.CLIENT.id + "/credit", { amount: "10.00", reason });
  const applied = await ok(201, "/finance/credit-lots/" + lot.creditLotId + "/apply", { purchaseId: f.purchase.id, amount: "10.00", reason });
  const creditInverse = await correction({ kind: "REVERSE_ENTRY", entryId: applied.entryId });
  await decision(creditInverse.correctionId);
  const creditReversal = await db.financeEntry.findUniqueOrThrow({ where: { correctionId: creditInverse.correctionId } });
  for (const role of ["ADMIN", "CLIENT"]) {
    const detail = await ok(200, f.root, undefined, role);
    assert.equal(detail.settledAmount, "50.00");
    assert.deepEqual(new Set(detail.settlementAdjustments.map(e => e.id)), new Set([unallocation.id, reversal.id, applied.entryId, creditReversal.id]));
    assert.equal(detail.settlementAdjustments.find(e => e.id === reversal.id).amount, "-20.00");
    assert.equal(detail.settlementAdjustments.find(e => e.id === creditReversal.id).amount, "-10.00");
    for (const e of detail.settlementAdjustments) {
      assert.equal('reason' in e, false); assert.equal('actorId' in e, false); assert.equal('auditId' in e, false);
    }
  }
});
test("correction authorization rejects source dependencies atomically and is retryable after resolution", async () => {
  const p = await authorized(),
    f = await fixture(),
    a = await allocate(p, f.purchase.id, "30.00"),
    c = await correction({ kind: "REVERSE_PAYMENT", paymentId: p });
  const key = randomUUID();
  await ok(
    409,
    "/finance/corrections/" + c.correctionId + "/decision",
    { decision: "APPROVED", reason },
    "ADMIN",
    key,
  );
  assert.equal(
    await db.correctionDecision.count({
      where: { correctionId: c.correctionId },
    }),
    0,
  );
  const release = await correction({
    kind: "UNALLOCATE",
    allocationId: a.allocationId,
    amount: "30.00",
  });
  await decision(release.correctionId);
  await ok(
    201,
    "/finance/corrections/" + c.correctionId + "/decision",
    { decision: "APPROVED", reason },
    "ADMIN",
    key,
  );
  assert.equal((await position(p)).netCashAmount, "0.00");
});
test("receivable adjustment requires authorization, exact scheduled installment and cannot reduce below settlement", async () => {
  const f = await fixture(),
    detail = await plan(f),
    p = await authorized();
  await allocate(p, f.purchase.id, "20.00", detail.installments[0].id);
  await ok(409, "/finance/corrections", {
    kind: "RECEIVABLE_ADJUSTMENT",
    purchaseId: f.purchase.id,
    amount: "10.00",
    reason,
  });
  const c = await correction({
    kind: "RECEIVABLE_ADJUSTMENT",
    purchaseId: f.purchase.id,
    installmentId: detail.installments[0].id,
    amount: "20.00",
  });
  await decision(c.correctionId);
  const d = await ok(200, f.root);
  assert.equal(d.obligationAmount, "80.00");
  assert.equal(d.installments[0].scheduledAmount, "40.00");
  assert.equal(d.installments[0].obligationAmount, "20.00");
  assert.equal(d.installments[0].outstandingAmount, "0.00");
  const invalid = await correction({
    kind: "RECEIVABLE_ADJUSTMENT",
    purchaseId: f.purchase.id,
    installmentId: detail.installments[0].id,
    amount: "0.01",
  });
  await ok(409, "/finance/corrections/" + invalid.correctionId + "/decision", {
    decision: "APPROVED",
    reason,
  });
});
test("receipt-principal correction preserves recorded receipt facts, requires evidence and protects committed funds", async () => {
  const p = await authorized(),
    original = await db.payment.findUnique({ where: { id: p } }),
    f = await fixture();
  await allocate(p, f.purchase.id, "80.00");
  await ok(400, "/finance/corrections", {
    kind: "PAYMENT_ADJUSTMENT",
    paymentId: p,
    amount: "10.00",
    direction: "DECREASE",
    reason,
  });
  const bad = await correction({
    kind: "PAYMENT_ADJUSTMENT",
    paymentId: p,
    amount: "30.00",
    direction: "DECREASE",
    evidenceRef: "corrected-source-proof",
    reason,
  });
  await ok(409, "/finance/corrections/" + bad.correctionId + "/decision", {
    decision: "APPROVED",
    reason,
  });
  const c = await correction({
    kind: "PAYMENT_ADJUSTMENT",
    paymentId: p,
    amount: "10.00",
    direction: "DECREASE",
    evidenceRef: randomUUID(),
  });
  await decision(c.correctionId);
  assert.equal((await position(p)).effectivePrincipal, "90.00");
  assert.equal((await position(p)).availableAmount, "10.00");
  assert.deepEqual(await db.payment.findUnique({ where: { id: p } }), original);
});
test("reallocation releases and assigns atomically and failed target leaves original unchanged", async () => {
  const p = await authorized(),
    a = await fixture(),
    b = await fixture(),
    wrong = await fixture("100.00", users.OTHER.id),
    x = await allocate(p, a.purchase.id, "80.00");
  await ok(409, "/finance/allocations/" + x.allocationId + "/reallocate", {
    purchaseId: wrong.purchase.id,
    amount: "20.00",
    reason,
  });
  assert.equal((await ok(200, a.root)).settledAmount, "80.00");
  const key = randomUUID(),
    dto = { purchaseId: b.purchase.id, amount: "30.00", reason };
  await ok(
    201,
    "/finance/allocations/" + x.allocationId + "/reallocate",
    dto,
    "ADMIN",
    key,
  );
  await ok(
    201,
    "/finance/allocations/" + x.allocationId + "/reallocate",
    dto,
    "ADMIN",
    key,
  );
  assert.equal((await ok(200, a.root)).settledAmount, "50.00");
  assert.equal((await ok(200, b.root)).settledAmount, "30.00");
  assert.equal((await position(p)).availableAmount, "20.00");
});
test("refund requests reserve nothing; approval holds source against competing spending without cash posting", async () => {
  const p = await authorized(),
    r = await refund(p, "80.00", "CLIENT");
  assert.equal((await position(p)).availableAmount, "100.00");
  await approve(r.refundId, "80.00");
  assert.equal((await position(p)).availableAmount, "20.00");
  assert.equal((await position(p)).netCashAmount, "100.00");
  const f = await fixture();
  await ok(409, "/payments/" + p + "/allocations", {
    purchaseId: f.purchase.id,
    amount: "20.01",
  });
  assert.equal(
    await db.financeEntry.count({ where: { refundId: r.refundId } }),
    0,
  );
});
test("concurrent approvals and cash conversion cannot spend the same source", async () => {
  const p = await authorized(),
    a = await refund(p, "80.00"),
    b = await refund(p, "80.00");
  const rs = await Promise.all(
    [a, b].map((r) =>
      req("/finance/refunds/" + r.refundId + "/decision", {
        decision: "APPROVED",
        amount: "80.00",
        reason,
      }),
    ),
  );
  assert.deepEqual(rs.map((r) => r.status).sort(), [201, 409]);
  await ok(409, "/finance/payments/" + p + "/convert-credit", {
    amount: "20.01",
    reason,
  });
});
test("refund execution is single claim; uncertainty retains hold and partial payout releases residual atomically", async () => {
  const p = await authorized(),
    r = await refund(p);
  await approve(r.refundId);
  await execute(r.refundId);
  await ok(409, "/finance/refunds/" + r.refundId + "/execution", {
    method: "CASH",
    reason,
  });
  await resolve(r.refundId, "UNCERTAIN");
  assert.equal((await position(p)).heldAmount, "40.00");
  await ok(409, "/finance/refunds/" + r.refundId + "/resolution", {
    state: "VOIDED",
    reason,
  });
  await resolve(r.refundId, "PARTIAL", "25.00");
  const b = await position(p);
  assert.equal(b.availableAmount, "75.00");
  assert.equal(b.heldAmount, "0.00");
  assert.equal(b.netCashAmount, "75.00");
  await ok(409, "/finance/refunds/" + r.refundId + "/resolution", {
    state: "UNPAID",
    reason,
  });
  assert.equal(
    await db.financeEntry.count({
      where: { refundId: r.refundId, kind: "REFUND_PAID" },
    }),
    1,
  );
});
test("actual payout needs proof, bounded amount and correct time; replay creates exactly one payout", async () => {
  const p = await authorized(),
    r = await refund(p);
  await approve(r.refundId);
  await execute(r.refundId);
  await ok(400, "/finance/refunds/" + r.refundId + "/resolution", {
    state: "PAID",
    actualAmount: "40.00",
    payoutAt: new Date().toISOString(),
    reason,
  });
  await ok(409, "/finance/refunds/" + r.refundId + "/resolution", {
    state: "PAID",
    actualAmount: "41.00",
    payoutAt: new Date().toISOString(),
    evidenceRef: randomUUID(),
    reason,
  });
  const key = randomUUID(),
    dto = {
      state: "PAID",
      actualAmount: "40.00",
      payoutAt: new Date().toISOString(),
      evidenceRef: randomUUID(),
      payoutNamespace: "controlled-test",
      reason,
    };
  await ok(
    201,
    "/finance/refunds/" + r.refundId + "/resolution",
    dto,
    "ADMIN",
    key,
  );
  await ok(
    201,
    "/finance/refunds/" + r.refundId + "/resolution",
    dto,
    "ADMIN",
    key,
  );
  assert.equal((await position(p)).availableAmount, "60.00");
});
test("refund cancellation before execution releases reservation; claimed unpaid resolution is explicit", async () => {
  const p = await authorized(),
    r = await refund(p);
  await approve(r.refundId);
  await resolve(r.refundId, "VOIDED");
  assert.equal((await position(p)).heldAmount, "0.00");
  const r2 = await refund(p);
  await approve(r2.refundId);
  await execute(r2.refundId);
  await resolve(r2.refundId, "UNPAID");
  assert.equal((await position(p)).netCashAmount, "100.00");
});
test("cash-backed credit refund and separately evidenced returned payout preserve source provenance", async () => {
  const p = await authorized(),
    lot = await ok(201, "/finance/payments/" + p + "/convert-credit", {
      amount: "70.00",
      reason,
    }),
    r = await refund(p, "40.00", "ADMIN", {
      bucket: "CREDIT",
      creditLotId: lot.creditLotId,
    });
  await approve(r.refundId);
  await execute(r.refundId);
  await resolve(r.refundId);
  assert.equal(
    (await ok(200, "/finance/credit-lots/" + lot.creditLotId)).balanceAmount,
    "30.00",
  );
  await ok(201, "/finance/refunds/" + r.refundId + "/returned", {
    amount: "10.00",
    returnedAt: new Date().toISOString(),
    evidenceRef: randomUUID(),
    reason,
  });
  assert.equal(
    (await ok(200, "/finance/credit-lots/" + lot.creditLotId)).balanceAmount,
    "40.00",
  );
  assert.equal((await position(p)).netCashAmount, "70.00");
  await ok(409, "/finance/refunds/" + r.refundId + "/returned", {
    amount: "30.01",
    returnedAt: new Date().toISOString(),
    evidenceRef: randomUUID(),
    reason,
  });
});
test("refunds never alter receivable, Membership lifecycle or entitlement", async () => {
  const p = await authorized("150.00"),
    f = await fixture();
  await allocate(p, f.purchase.id, "100.00");
  const before = await ok(200, f.root),
    r = await refund(p);
  await approve(r.refundId);
  await execute(r.refundId);
  await resolve(r.refundId);
  assert.deepEqual(await ok(200, f.root), before);
  assert.equal(
    await db.entitlementEntry.count({
      where: { membership: { purchaseId: f.purchase.id } },
    }),
    0,
  );
});
test("own Client finance is scoped and redacted; Staff and Coach have no finance or Admin workflow authority", async () => {
  const p = await authorized(),
    foreign = await authorized("100.00", users.OTHER.id),
    r = await refund(p);
  const own = await position(p, "CLIENT");
  for (const key of [
    "method",
    "reference",
    "authorization",
    "identityClaims",
    "netCashAmount",
    "restrictedAmount",
  ])
    assert.equal(own[key], undefined);
  await ok(404, "/finance/payments/" + foreign, undefined, "CLIENT");
  await ok(404, "/finance/refunds/" + r.refundId, undefined, "OTHER");
  for (const role of ["STAFF", "COACH"]) {
    await ok(403, "/finance/payments", undefined, role);
    await ok(403, "/finance/reconciliation", undefined, role);
    await ok(
      403,
      "/finance/refunds",
      { paymentId: p, bucket: "UNAPPLIED", amount: "1.00", reason },
      role,
    );
  }
  await ok(
    403,
    "/finance/refunds/" + r.refundId + "/decision",
    { decision: "APPROVED", amount: "1.00", reason },
    "CLIENT",
  );
  await ok(
    404,
    "/finance/refunds",
    { paymentId: foreign, bucket: "UNAPPLIED", amount: "1.00", reason },
    "CLIENT",
  );
  const detail = await ok(
    200,
    "/finance/refunds/" + r.refundId,
    undefined,
    "CLIENT",
  );
  assert.equal(detail.reason, undefined);
  assert.equal(detail.auditId, undefined);
});
test("append-only database permissions deny edits/deletes and source-linked payout/decision omissions", async () => {
  const p = await authorized(),
    r = await refund(p);
  for (const table of [
    "payment_authorization",
    "finance_entry",
    "credit_lot",
    "financial_correction",
    "refund_case",
    "refund_decision",
    "refund_execution",
    "refund_resolution",
  ]) {
    await assert.rejects(runtime.$executeRawUnsafe("DELETE FROM " + table));
    await assert.rejects(
      runtime.$executeRawUnsafe("UPDATE " + table + " SET id=id"),
    );
    const [rights] =
      await db.$queryRaw`SELECT has_table_privilege('studio_reporting',${table},'SELECT') AS reporting,has_table_privilege('studio_worker',${table},'INSERT') AS worker`;
    assert.equal(rights.reporting, false);
    assert.equal(rights.worker, false);
  }
  await approve(r.refundId);
  await execute(r.refundId);
  await assert.rejects(
    runtime.$transaction(async (tx) => {
      await tx.refundResolution.create({
        data: {
          refundId: r.refundId,
          state: "PAID",
          actualAmount: "40.00",
          payoutAt: new Date(),
          evidenceRef: randomUUID(),
          reason,
          actorId: users.ADMIN.id,
          auditId: (
            await db.refundCase.findUnique({ where: { id: r.refundId } })
          ).auditId,
        },
      });
    }),
  );
});
test("audit failure rolls back credit origin and no orphan lot survives", async () => {
  const commands = app.get(Commands),
    old = commands.run.bind(commands);
  commands.run = (input) =>
    old({
      ...input,
      write: async (tx) => {
        const result = await input.write(tx);
        throw new Error("forced after audit");
      },
    });
  const before = await db.creditLot.count();
  try {
    await ok(500, "/finance/clients/" + users.CLIENT.id + "/credit", {
      amount: "5.00",
      reason,
    });
    assert.equal(await db.creditLot.count(), before);
  } finally {
    commands.run = old;
  }
});
test("reconciliation compares recorded/verified/authorized sources, holds, cash payouts and debt without revenue", async () => {
  const report = await ok(200, "/finance/reconciliation");
  assert.equal(report.currency, "SAR");
  assert.equal(report.issueCount, 0, JSON.stringify(report));
  assert.equal(report.revenue, undefined);
  assert(report.recordedAmount);
  assert(report.actualPayoutAmount);
});
test("competing source corrections cannot unallocate more than the original allocation", async () => {
  const p = await authorized(),
    f = await fixture(),
    a = await allocate(p, f.purchase.id, "50.00");
  const cases = await Promise.all(
    [1, 2].map(() =>
      correction({
        kind: "UNALLOCATE",
        allocationId: a.allocationId,
        amount: "40.00",
      }),
    ),
  );
  const results = await Promise.all(
    cases.map((c) =>
      req("/finance/corrections/" + c.correctionId + "/decision", {
        decision: "APPROVED",
        reason,
      }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal((await ok(200, f.root)).settledAmount, "10.00");
});
test("cash credit decrease remains separately restricted until an exact authorized inverse", async () => {
  const p = await authorized(),
    lot = await ok(201, "/finance/payments/" + p + "/convert-credit", {
      amount: "30.00",
      reason,
    });
  const e = await ok(
    201,
    "/finance/credit-lots/" + lot.creditLotId + "/decrease",
    { amount: "10.00", reason },
  );
  assert.equal((await position(p)).restrictedAmount, "10.00");
  assert.equal((await position(p)).availableAmount, "70.00");
  const c = await correction({ kind: "REVERSE_ENTRY", entryId: e.entryId });
  await decision(c.correctionId);
  assert.equal((await position(p)).restrictedAmount, "0.00");
  assert.equal(
    (await ok(200, "/finance/credit-lots/" + lot.creditLotId)).balanceAmount,
    "30.00",
  );
});
test("refund payout and credit conversion compete with the reserved balance and namespace proof cannot be reused", async () => {
  const p = await authorized(),
    r = await refund(p);
  await approve(r.refundId);
  await execute(r.refundId);
  const proof = {
    evidenceRef: randomUUID(),
    payoutNamespace: "global-fixture-account",
  };
  await resolve(r.refundId, "PAID", "40.00", proof);
  const second = await refund(p);
  await approve(second.refundId);
  await execute(second.refundId);
  await ok(409, "/finance/refunds/" + second.refundId + "/resolution", {
    state: "PAID",
    actualAmount: "40.00",
    payoutAt: new Date().toISOString(),
    ...proof,
    reason,
  });
  assert.equal((await position(p)).heldAmount, "40.00");
  await resolve(second.refundId, "UNPAID");
});
test("fully reversing receipt authorization effects and reversing that correction restores exact principal", async () => {
  const p = await authorized(),
    c = await correction({ kind: "REVERSE_PAYMENT", paymentId: p });
  await decision(c.correctionId);
  const e = await db.financeEntry.findUniqueOrThrow({
      where: { correctionId: c.correctionId },
    }),
    inverse = await correction({ kind: "REVERSE_ENTRY", entryId: e.id });
  await decision(inverse.correctionId);
  assert.equal((await position(p)).availableAmount, "100.00");
  assert.equal((await position(p)).netCashAmount, "100.00");
});
test("migration preserves legacy money facts, quarantines missing authorization and never invents historical Admin decisions", async () => {
  const upgradeName =
      "studio_finance_upgrade_test_" + randomBytes(6).toString("hex"),
    api = new URL(urls.api),
    migration = new URL(urls.migration);
  api.pathname = migration.pathname = "/" + upgradeName;
  await owner.$executeRawUnsafe(`CREATE DATABASE "${upgradeName}"`);
  require("./migrate-baseline.cjs")(api, migration);
  const legacy = new PrismaClient({ datasourceUrl: migration.href });
  try {
    for (const u of [users.ADMIN, users.CLIENT])
      await legacy.user.create({
        data: {
          id: u.id,
          role: u.role,
          normalizedEmail: u.normalizedEmail,
          accountState: "ACTIVE",
          emailVerifiedAt: new Date(),
          ...(u.role === "CLIENT"
            ? { client: { create: { displayName: "Legacy Client" } } }
            : {}),
        },
      });
    const f = await fixture("100.00", users.CLIENT.id, legacy),
      p = await legacy.payment.create({
        data: {
          intakeId: randomUUID(),
          clientId: users.CLIENT.id,
          recordedById: users.ADMIN.id,
          verifiedById: users.ADMIN.id,
          amount: "80.00",
          currency: "SAR",
          method: "CASH",
          status: "VERIFIED",
          receivedAt: new Date(),
          verifiedAt: new Date(),
        },
      });
    const [a] =
      await legacy.$queryRaw`INSERT INTO payment_allocation(payment_id,purchase_id,amount,allocated_by) VALUES(${p.id}::uuid,${f.purchase.id}::uuid,30,${users.ADMIN.id}::uuid) RETURNING id,amount,created_at`;
    require("./migrate-clone.cjs")(api, migration);
    require("./migrate-clone.cjs")(api, migration);
    assert.deepEqual(
      await legacy.payment.findUnique({ where: { id: p.id } }),
      p,
    );
    assert.equal(await legacy.paymentAuthorization.count(), 0);
    assert.equal(await legacy.financeEntry.count(), 0);
    const [quarantine] =
      await legacy.$queryRaw`SELECT available_amount,authorized FROM payment_position WHERE id=${p.id}::uuid`;
    assert.equal(quarantine.authorized, false);
    assert.equal(quarantine.available_amount.toFixed(2), "0.00");
    const saved = await legacy.paymentAllocation.findUnique({
      where: { id: a.id },
    });
    assert.equal(saved.amount.toFixed(2), "30.00");
    assert.equal(saved.createdAt.valueOf(), a.created_at.valueOf());
    assert.equal(saved.postingKey.length > 0, true);
    const [funding] =
      await legacy.$queryRaw`SELECT settled_amount,eligible_settled_amount FROM purchase_position WHERE id=${f.purchase.id}::uuid`;
    assert.equal(funding.settled_amount.toFixed(2), "30.00");
    assert.equal(funding.eligible_settled_amount.toFixed(2), "0.00");
    await require("./payment-authorization-fixture.cjs")(
      legacy,
      p.id,
      users.ADMIN.id,
    );
    const [reviewed] =
      await legacy.$queryRaw`SELECT available_amount FROM payment_position WHERE id=${p.id}::uuid`;
    assert.equal(reviewed.available_amount.toFixed(2), "50.00");
  } finally {
    await legacy.$disconnect();
    await owner.$executeRawUnsafe(
      `DROP DATABASE "${upgradeName}" WITH (FORCE)`,
    );
  }
});

test('E3 finance detail marks bounded settlement history while retaining complete settled totals', { timeout: 45000 }, async () => {
  const f = await fixture('200.00');
  const credit = await ok(201, '/finance/clients/' + users.CLIENT.id + '/credit', { amount: '150.00', reason });
  const empty = await ok(200, f.root);
  assert.equal(empty.settlementAdjustmentsHasMore, false);
  for (let index = 0; index < 101; index++) {
    await ok(201, '/finance/credit-lots/' + credit.creditLotId + '/apply', { purchaseId: f.purchase.id, amount: '1.00', reason });
  }
  for (const role of ['ADMIN', 'CLIENT']) {
    const detail = await ok(200, f.root, undefined, role);
    assert.equal(detail.settledAmount, '101.00');
    assert.equal(detail.settlementAdjustments.length, 100);
    assert.equal(detail.settlementAdjustmentsHasMore, true, 'partial history must be explicit even without allocation cursor');
  }
});

// Historical upgrade fixtures run before metadata columns exist. Insert only the original columns.
async function legacySessionType(database, {data}) {
 const [row]=await database.$queryRaw`INSERT INTO session_type(code,name,mode) VALUES(${data.code},${data.name},${data.mode}::session_type_mode) RETURNING id,created_at AS "createdAt",code,name,mode,archived_at AS "archivedAt"`;
 return row;
}
