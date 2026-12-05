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
const name = "studio_manual_commission_test_" + randomBytes(6).toString("hex");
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

const terms = (extra = {}) => ({
  coachId: users.COACH.id,
  amount: "100.00",
  periodStart: "2026-11-01",
  periodEnd: "2026-11-30",
  notes: "Studio manually assigned distribution",
  reason: "Private Admin decision reason",
  ...extra,
});
const assign = async (extra = {}) =>
  ok(201, "/admin/commissions", terms(extra));
const detail = (id, role = "ADMIN") =>
  ok(
    200,
    (role.startsWith("COACH") ? "/coach/commissions/" : "/admin/commissions/") +
      id,
    undefined,
    role,
  );
const pay = (id, expectedRevision, amount, extra = {}) => ({
  path: "/admin/commissions/" + id + "/payments",
  body: {
    expectedRevision,
    amount,
    paidAt: new Date(Date.now() - 1000).toISOString(),
    reference: "Manual payout " + randomUUID(),
    notes: "Coach-visible payment note",
    reason: "Private payment record reason",
    ...extra,
  },
});

test("manual assignment is Admin-only and Coach reads only their own financial profile, with no private reasons or other-Coach leaks", async () => {
  const a = await assign(),
    b = await assign({
      coachId: users.COACH2.id,
      notes: "OTHER COACH CONFIDENTIAL",
    });
  const own = await detail(a.distributionId, "COACH");
  assert.equal(own.status, "PENDING");
  assert.equal(own.amount, "100.00");
  assert.equal(own.paidAmount, "0.00");
  assert.equal(own.history.length, 1);
  assert(!JSON.stringify(own).includes("Private Admin"));
  assert.equal(own.reason, undefined);
  const list = await ok(200, "/coach/commissions", undefined, "COACH");
  assert(list.items.every((x) => x.coachId === users.COACH.id));
  assert(!JSON.stringify(list).includes("OTHER COACH"));
  await ok(404, "/coach/commissions/" + b.distributionId, undefined, "COACH");
  await ok(
    400,
    "/coach/commissions?coachId=" + users.COACH2.id,
    undefined,
    "COACH",
  );
  await ok(
    400,
    "/coach/commissions/" + a.distributionId + "?userId=" + users.COACH2.id,
    undefined,
    "COACH",
  );
  for (const role of ["STAFF", "CLIENT", "COACH", "COACH2"]) {
    await ok(403, "/admin/commissions", undefined, role);
    await ok(403, "/admin/commissions", terms(), role);
  }
  for (const role of ["STAFF", "CLIENT", "ADMIN"])
    await ok(403, "/coach/commissions", undefined, role);
  await ok(
    403,
    "/admin/commissions/" + a.distributionId + "/revisions",
    { ...terms(), coachId: undefined, expectedRevision: 1 },
    "COACH",
  );
  await ok(
    403,
    "/admin/commissions/" + a.distributionId + "/payments",
    pay(a.distributionId, 1, "1.00").body,
    "COACH",
  );
  for (const change of [
    { reason: "" },
    { reason: "   " },
    { amount: "0.00" },
    { amount: "0.001" },
    { amount: "-1" },
    { periodEnd: "2026-10-01" },
    { periodStart: "2026-02-31" },
  ])
    await ok(400, "/admin/commissions", terms(change));
});

test("partial/final payment uses exact money, immutable retry acknowledgements and no Client ledger/entitlement mutations", async () => {
  const before = [
    await db.financeEntry.count(),
    await db.entitlementEntry.count(),
  ];
  const body = terms({ amount: "100.01" }),
    key = randomUUID();
  const a = await ok(201, "/admin/commissions", body, "ADMIN", key);
  assert.deepEqual(await ok(201, "/admin/commissions", body, "ADMIN", key), a);
  const futureBeforePayment = pay(a.distributionId,1,"0.01",{paidAt:new Date(Date.now()+86400000).toISOString()});
  const futureResult=await req(futureBeforePayment.path,futureBeforePayment.body);
  assert.equal(futureResult.status,409);assert.equal(futureResult.body.code,'COMMISSION_PAYMENT_IN_FUTURE');
  const first = pay(a.distributionId, 1, "40.01"),
    paymentKey = randomUUID();
  const p = await ok(201, first.path, first.body, "ADMIN", paymentKey);
  assert.deepEqual(
    await ok(201, first.path, first.body, "ADMIN", paymentKey),
    p,
  );
  let r = await detail(a.distributionId, "COACH");
  assert.equal(r.status, "PARTIALLY_PAID");
  assert.equal(r.paidAmount, "40.01");
  assert.equal(r.outstandingAmount, "60.00");
  assert.equal(r.revision, 2);
  const second = pay(a.distributionId, 2, "60.00");
  await ok(201, second.path, second.body);
  r = await detail(a.distributionId, "COACH");
  assert.equal(r.status, "PAID");
  assert.equal(r.paidAmount, "100.01");
  assert.equal(r.outstandingAmount, "0.00");
  assert.equal(r.payments.length, 2);
  assert.deepEqual(
    await ok(201, first.path, first.body, "ADMIN", paymentKey),
    p,
  );
  const over = pay(a.distributionId, 3, "0.01");
  await ok(409, over.path, over.body);
  const future = pay(a.distributionId, 3, "0.01", {
    paidAt: new Date(Date.now() + 86400000).toISOString(),
  });
  await ok(409, future.path, future.body);
  assert.deepEqual(
    [await db.financeEntry.count(), await db.entitlementEntry.count()],
    before,
  );
  assert.equal(
    await db.auditLog.count({
      where: {
        targetId: a.distributionId,
        action: "COMMISSION_PAYMENT_RECORDED",
      },
    }),
    2,
  );
  await ok(
    409,
    first.path,
    { ...first.body, amount: "1.00" },
    "ADMIN",
    paymentKey,
  );
});

test("concurrent payments have one revision winner; reasoned reversal and edits preserve immutable history", async () => {
  const a = await assign();
  const p1 = pay(a.distributionId, 1, "60.00"),
    p2 = pay(a.distributionId, 1, "60.00");
  const results = await Promise.all([
    req(p1.path, p1.body),
    req(p2.path, p2.body),
  ]);
  assert.deepEqual(results.map((x) => x.status).sort(), [201, 409]);
  let r = await detail(a.distributionId);
  assert.equal(r.paidAmount, "60.00");
  assert.equal(r.revision, 2);
  const { coachId, ...revision } = terms({ amount: "50.00" });
  await ok(409, "/admin/commissions/" + a.distributionId + "/revisions", {
    ...revision,
    expectedRevision: 2,
  });
  const revised = {
    ...revision,
    amount: "120.00",
    notes: "Manual revised amount",
    expectedRevision: 2,
  };
  await ok(
    201,
    "/admin/commissions/" + a.distributionId + "/revisions",
    revised,
  );
  const reversePath =
      "/admin/commissions/" +
      a.distributionId +
      "/payments/" +
      r.payments[0].id +
      "/reversal",
    reverseBody = {
      expectedRevision: 3,
      reason: "Correct incorrectly recorded cash payment",
    },
    key = randomUUID();
  await ok(201, reversePath, reverseBody, "ADMIN", key);
  await ok(201, reversePath, reverseBody, "ADMIN", key);
  r = await detail(a.distributionId, "COACH");
  assert.equal(r.status, "PENDING");
  assert.equal(r.amount, "120.00");
  assert.equal(r.paidAmount, "0.00");
  assert(r.payments[0].reversedAt);
  assert.equal(r.history.length, 2);
  assert.equal(r.revision, 4);
  await ok(409, reversePath, { ...reverseBody, expectedRevision: 4 });
  await assert.rejects(
    db.$executeRaw`UPDATE commission_private.payment SET amount=1 WHERE distribution_id=${a.distributionId}::uuid`,
    (e) => e.meta?.code === "23514",
  );
  await assert.rejects(
    db.$executeRaw`DELETE FROM commission_private.distribution_revision WHERE distribution_id=${a.distributionId}::uuid`,
    (e) => e.meta?.code === "23514",
  );
});

test("private schema and function ACLs exclude Staff, Client, worker, reporting and arbitrary raw access; event cursors remain scoped", async () => {
  const a = await assign(),
    b = await assign({ coachId: users.COACH2.id });
  const p = pay(a.distributionId, 1, "1.00");
  await ok(201, p.path, p.body);
  const second = pay(a.distributionId, 2, "1.00");
  await ok(201, second.path, second.body);
  const page = await ok(
    200,
    "/coach/commissions/" + a.distributionId + "/payments?limit=1",
    undefined,
    "COACH",
  );
  assert.equal(page.items.length, 1);
  assert(page.nextCursor);
  const next = await ok(
    200,
    "/coach/commissions/" +
      a.distributionId +
      "/payments?limit=1&after=" +
      page.nextCursor,
    undefined,
    "COACH",
  );
  assert.equal(next.items.length, 1);
  assert.equal(next.nextCursor, null);
  assert.notEqual(page.items[0].id, next.items[0].id);
  await ok(
    400,
    "/coach/commissions/" +
      a.distributionId +
      "/payments?after=" +
      randomUUID(),
    undefined,
    "COACH",
  );
  await ok(
    404,
    "/coach/commissions/" + b.distributionId + "/payments",
    undefined,
    "COACH",
  );
  await ok(
    400,
    "/coach/commissions?after=" + b.distributionId,
    undefined,
    "COACH",
  );
  await assert.rejects(
    runtime.$queryRaw`SELECT * FROM commission_private.distribution`,
    (e) => e.meta?.code === "42501",
  );
  await assert.rejects(
    runtime.$queryRaw`SELECT public.studio_commission_read(${users.STAFF.id}::uuid,NULL,NULL,25,NULL)`,
    (e) => e.meta?.code === "42501",
  );
  await assert.rejects(
    runtime.$queryRaw`SELECT public.studio_commission_write(${users.COACH.id}::uuid,'pay',${a.distributionId}::uuid,3,'{}'::jsonb,${randomUUID()}::uuid,${randomUUID()}::uuid)`,
    (e) => e.meta?.code === "42501",
  );
  const [scope] =
    await runtime.$queryRaw`SELECT public.studio_commission_read(${users.COACH.id}::uuid,NULL,${b.distributionId}::uuid,25,NULL) AS value`;
  assert.equal(scope.value, null);
  const [acl] =
    await db.$queryRaw`SELECT has_schema_privilege('studio_api','commission_private','USAGE') AS api,has_schema_privilege('studio_worker','commission_private','USAGE') AS worker,has_schema_privilege('studio_reporting','commission_private','USAGE') AS reporting,has_function_privilege('studio_reporting','public.studio_commission_read(uuid,uuid,uuid,integer,uuid)','EXECUTE') AS report_function,has_function_privilege('studio_worker','public.studio_commission_write(uuid,text,uuid,integer,jsonb,uuid,uuid)','EXECUTE') AS worker_function`;
  assert(Object.values(acl).every((x) => x === false));
});
