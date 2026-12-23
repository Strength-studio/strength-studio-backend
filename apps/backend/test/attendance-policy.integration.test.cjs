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
const name = "studio_attendance_policy_test_" + randomBytes(6).toString("hex");
let owner,
  db,
  runtime,
  urls,
  app,
  base,
  users,
  tokens,
  sequence = 0;
const password = "attendance policy fixture passphrase";
const { defaultPolicy } = require("../dist/attendance-policy/rules.js");
let configured;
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
  {
    kind = "SESSION",
    allowance = 2,
    activatedAt = new Date(Date.now() - 7 * 86400000),
    through = new Date(Date.now() + 4 * 86400000),
    clientId = users.CLIENT.id,
    hoursAgo,
  } = {},
  fixtureDb = db,
) {
  const db = fixtureDb;
  const type = await db.sessionType.create({
    data: {
      code: randomUUID().toUpperCase(),
      name: "Entitlement service",
      mode: "GROUP",
    },
  });
  const offer = await db.package.create({
    data: { code: randomUUID().toUpperCase() },
  });
  const version = await db.packageVersion.create({
    data: {
      packageId: offer.id,
      version: 1,
      name: "Entitlement " + kind,
      description: "Fixture",
      price: "0.00",
      kind,
      validityDays: 12,
      sessionAllowance: kind === "SESSION" ? allowance : null,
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
      type: "COMPLIMENTARY",
      acceptedById: users.ADMIN.id,
      acceptedAt: activatedAt,
      terms,
      acceptance: {
        create: {
          agreementMethod: "VERBAL_AGREEMENT",
          agreementEvidence: "Fixture",
          purpose: "Fixture",
        },
      },
    },
  });
  const membership = await db.membership.create({
    data: {
      purchaseId: purchase.id,
      status: "ACTIVE",
      activatedAt,
      validFrom: new Date(riyadhDate(activatedAt) + "T00:00:00Z"),
      validThrough: new Date(riyadhDate(through) + "T00:00:00Z"),
      initialSessionAllowance: kind === "SESSION" ? allowance : null,
    },
  });
  await require("./entitlement-fixture.cjs")(db, membership, users.ADMIN.id);
  const start = Date.now() - (hoursAgo ?? ++sequence) * 3600000;
  const session = await db.scheduledSession.create({
    data: {
      sessionTypeId: type.id,
      coachId: users.COACH.id,
      startsAt: new Date(start),
      endsAt: new Date(start + 1800000),
      bufferMinutes: 0,
      capacity: 5,
    },
  });
  const booking = await db.booking.create({
    data: {
      clientId,
      membershipId: membership.id,
      scheduledSessionId: session.id,
      status: "CONFIRMED",
    },
  });
  const path = "/attendance/sessions/" + session.id;
  const submit = () =>
    ok(
      204,
      path + "/submit",
      {
        expectedScheduleRevision: 1,
        entries: [
          { bookingId: booking.id, expectedRevision: 0, outcome: "ATTENDED" },
        ],
      },
      "COACH",
    );
  const verifyBody = {
    expectedScheduleRevision: 1,
    expectedRevision: 1,
    membershipId: membership.id,
  };
  const verifyPath = path + "/participants/" + booking.id + "/verify";
  return {
    type,
    version,
    purchase,
    membership,
    session,
    booking,
    path,
    submit,
    verifyBody,
    verifyPath,
    selection: {
      bookingId: booking.id,
      expectedRevision: 1,
      expectedScheduleRevision: 1,
    },
    submission: {
      bookingId: booking.id,
      expectedRevision: 0,
      expectedScheduleRevision: 1,
      outcome: "COMPLETED",
      actualStart: session.startsAt.toISOString(),
      actualEnd: session.endsAt.toISOString(),
    },
  };
}
async function balance(id) {
  return (
    (
      await db.entitlementEntry.aggregate({
        where: { membershipId: id },
        _sum: { units: true },
      })
    )._sum.units ?? 0
  );
}

async function configure(f, patch = {}) {
  configured = {
    ...defaultPolicy,
    ...configured,
    ...patch,
    minimumMinutes: {
      ...configured?.minimumMinutes,
      [f.type.id]: 20,
      ...patch.minimumMinutes,
    },
  };
  await ok(
    201,
    "/attendance-policy/configuration",
    { policy: configured, reason: "Approved studio policy" },
    "ADMIN",
  );
}
const submitPolicy = (f, patch = {}, role = "COACH", key = randomUUID()) =>
  ok(
    201,
    "/attendance-policy/submissions",
    { ...f.submission, ...patch },
    role,
    key,
  );
const verifyPolicy = (f, patch = {}, role = "ADMIN", key = randomUUID()) =>
  ok(
    201,
    "/attendance-policy/verifications",
    { ...f.selection, ...patch },
    role,
    key,
  );
const review = (
  f,
  action,
  reason = "Review explanation",
  extra = {},
  role = "ADMIN",
) =>
  ok(
    201,
    "/attendance-policy/reviews",
    { ...f.selection, action, reason, ...extra },
    role,
  );

test("unconfigured charging remains pending and requires an explicit audited Admin treatment", async () => {
  const initial = await ok(200, "/attendance-policy/configuration");
  assert.equal(initial.id, null);
  assert.deepEqual(initial.policy.minimumMinutes, {});
  for (const outcome of ["NO_SHOW", "CANCELLED"]) {
    const f = await fixture();
    await submitPolicy(f, {
      outcome,
      actualStart: undefined,
      actualEnd: undefined,
      ...(outcome === "NO_SHOW"
        ? { noShowConfirmed: true }
        : {
            cancellationReason: "Client requested",
            cancellationInitiator: "CLIENT",
          }),
    });
    const queue = await ok(
      200,
      "/attendance-policy/queue?sessionId=" + f.session.id,
    );
    assert(queue.items[0].failures.includes("CHARGING_POLICY_NOT_CONFIGURED"));
    assert.equal(
      (await req("/attendance-policy/verifications", f.selection)).body.code,
      "ADMIN_EXCEPTION_REQUIRED",
    );
    assert.equal(await balance(f.membership.id), 2);
    const verified = await verifyPolicy(f, {
      exceptionReason: "Studio charging policy pending; explicit decision for this case",
      treatment: "NO_CHARGE",
    });
    assert.equal(await balance(f.membership.id), 2);
    const record = await db.attendanceVerification.findUnique({
      where: { id: verified.reference },
    });
    assert.equal(record.details.treatment, "NO_CHARGE");
    assert(record.details.exceptionReason);
    assert(record.details.failures.includes("CHARGING_POLICY_NOT_CONFIGURED"));
  }
  // A request made before configuration must not inherit a later charging rule.
  const pending = await fixture({ hoursAgo: -36 });
  const change = await ok(201, `/client-workflows/bookings/${pending.booking.id}/changes`, {
    kind: "CANCEL", reason: "Client requests cancellation before setup",
  }, "CLIENT");
  assert.equal(change.status, "PENDING");
  assert.equal((await db.booking.findUnique({ where: { id: pending.booking.id } })).status, "CONFIRMED");
  await ok(200, `/client-workflows/changes/${change.requestId}/decision`, {
    decision: "APPROVED", reason: "Approved without inferring a charging rule",
  });
  assert.equal(await balance(pending.membership.id), 2);
  await configure(pending, { cancellationCharge: "ALWAYS" });
  await db.scheduledSession.update({
    where: { id: pending.session.id },
    data: { startsAt: new Date(Date.now() - 0.4 * 3600000), endsAt: new Date(Date.now() - 0.1 * 3600000) },
  });
  await submitPolicy(pending, {
    outcome: "CANCELLED", actualStart: undefined, actualEnd: undefined,
    cancellationReason: "Approved cancellation request", cancellationInitiator: "CLIENT",
  });
  assert.equal((await req("/attendance-policy/verifications", pending.selection)).body.code, "ADMIN_EXCEPTION_REQUIRED");
  assert.equal(await balance(pending.membership.id), 2);
  const verified = await verifyPolicy(pending, {
    exceptionReason: "Explicit no-charge resolution of the unconfigured request",
    treatment: "NO_CHARGE",
  });
  const record = await db.attendanceVerification.findUnique({ where: { id: verified.reference } });
  assert(record.details.failures.includes("CHARGING_POLICY_NOT_CONFIGURED"));
  assert.equal(await balance(pending.membership.id), 2);
});

test("four outcomes: required fields, optional notes, scheduled/actual times, snapshots and integer debits only after verification", async () => {
  for (const outcome of ["COMPLETED", "NO_SHOW", "CANCELLED", "COACH_ABSENT"]) {
    const f = await fixture();
    await configure(f, { noShowCharge: true, cancellationCharge: "ALWAYS" });
    const fields =
      outcome === "COMPLETED"
        ? {}
        : {
            actualStart: undefined,
            actualEnd: undefined,
            ...(outcome === "NO_SHOW"
              ? { noShowConfirmed: true }
              : outcome === "CANCELLED"
                ? {
                    cancellationReason: "Client unavailable",
                    cancellationInitiator: "CLIENT",
                  }
                : { coachAbsenceReason: "Illness" }),
          };
    if (outcome !== "COMPLETED")
      assert.equal(
        (
          await req(
            "/attendance-policy/submissions",
            {
              ...f.submission,
              actualStart: undefined,
              actualEnd: undefined,
              outcome,
            },
            "COACH",
          )
        ).status,
        400,
      );
    const key = randomUUID();
    await submitPolicy(f, { outcome, notes: "", ...fields }, "COACH", key);
    await submitPolicy(f, { outcome, notes: "", ...fields }, "COACH", key);
    assert.equal(await balance(f.membership.id), 2);
    await configure(f, { noShowCharge: false, cancellationCharge: "NONE" }); // Captured policy governs previous submission.
    const verified = await verifyPolicy(f);
    assert.equal(
      await balance(f.membership.id),
      outcome === "COACH_ABSENT" ? 2 : 1,
    );
    const b = await db.booking.findUnique({ where: { id: f.booking.id } });
    assert.equal(b.currentVerificationId, verified.reference);
    const r = await db.attendanceRevision.findFirst({
      where: { bookingId: b.id },
    });
    assert.equal(r.details.notes, "");
    assert.equal(r.details.policy.noShowCharge, true);
    assert.equal(r.details.scheduledEnd, f.session.endsAt.toISOString());
  }
});
test("actual-date validation, early and late explanations, short duration review, no negative exception and grace", async () => {
  const f = await fixture();
  await configure(f);
  const bad = {
    ...f.submission,
    actualStart: new Date(
      f.session.startsAt.valueOf() + 20 * 60000,
    ).toISOString(),
    actualEnd: new Date(f.session.endsAt.valueOf() - 1000).toISOString(),
  };
  assert.equal(
    (await req("/attendance-policy/submissions", bad, "COACH")).status,
    400,
  );
  await submitPolicy(f, {
    ...bad,
    earlyCompletionReason: "Stopped early",
    lateStartReason: "Delayed start",
  });
  assert.equal(
    (await req("/attendance-policy/verifications", f.selection)).body.code,
    "ADMIN_EXCEPTION_REQUIRED",
  );
  await verifyPolicy(f, {
    exceptionReason: "Reviewed shorter session",
    treatment: "NO_CHARGE",
  });
  assert.equal(await balance(f.membership.id), 2);
  const actual = await fixture();
  await configure(actual);
  await submitPolicy(actual, {
    actualStart: new Date(Date.now() - 20 * 86400000).toISOString(),
    actualEnd: new Date(Date.now() - 20 * 86400000 + 1800000).toISOString(),
    earlyCompletionReason: "Incorrect date supplied",
  });
  assert.equal(
    (await req("/attendance-policy/verifications", actual.selection)).body.code,
    "ADMIN_EXCEPTION_REQUIRED",
  );
  assert.equal(await balance(actual.membership.id), 2);
  const grace = await fixture({
    through: new Date(Date.now() - 15 * 86400000),
    activatedAt: new Date(Date.now() - 30 * 86400000),
    hoursAgo: 16 * 24,
  });
  await configure(grace);
  await submitPolicy(grace, { lateSubmissionReason: "Archive recovery" });
  await review(grace, "LATE_APPROVED");
  assert.equal(
    (await req("/attendance-policy/verifications", grace.selection)).body.code,
    "ADMIN_EXCEPTION_REQUIRED",
  );
  await verifyPolicy(grace, {
    exceptionReason: "Reviewed historical valid session",
    treatment: "CHARGE_ONE",
  });
  const empty = await fixture({ allowance: 1 });
  await configure(empty);
  await submitPolicy(empty);
  const a = await db.auditLog.create({
    data: {
      actorId: users.ADMIN.id,
      action: "ENTITLEMENT_ADJUSTED",
      targetType: "ENTITLEMENT_ENTRY",
      targetId: randomUUID(),
      requestId: randomUUID(),
      reason: "Test exhaustion",
      redactedDetails: {},
    },
  });
  await db.entitlementEntry.create({
    data: {
      membershipId: empty.membership.id,
      clientId: users.CLIENT.id,
      kind: "ADJUSTMENT",
      units: -1,
      sourceKey: randomUUID(),
      actorId: users.ADMIN.id,
      auditId: a.id,
      policyRef: "ABP-v1",
      reason: "Test exhaustion",
    },
  });
  const neg = await req("/attendance-policy/verifications", {
    ...empty.selection,
    exceptionReason: "Never create negative balance",
    treatment: "CHARGE_ONE",
  });
  assert.equal(neg.status, 409);
  assert.equal(await balance(empty.membership.id), 0);
  await verifyPolicy(empty, {
    exceptionReason: "Waived session",
    treatment: "NO_CHARGE",
  });
  assert.equal(await balance(empty.membership.id), 0);
});
test("late submissions, withdrawals, unlimited return/resubmit and new review SLA are explicit and immutable", async () => {
  const f = await fixture({ hoursAgo: 60 });
  await configure(f);
  assert.equal(
    (await req("/attendance-policy/submissions", f.submission, "COACH")).body
      .code,
    "ATTENDANCE_REASON_REQUIRED",
  );
  await submitPolicy(f, { lateSubmissionReason: "Offline recovery" });
  assert.equal(
    (await req("/attendance-policy/verifications", f.selection)).body.code,
    "LATE_APPROVAL_PENDING",
  );
  assert.equal(
    (
      await req(
        "/attendance-policy/reviews",
        { ...f.selection, action: "LATE_APPROVED", reason: "Review" },
        "COACH",
      )
    ).status,
    403,
  );
  const withdrawal = await review(
    f,
    "WITHDRAWAL_REQUESTED",
    "Need to correct",
    {},
    "COACH",
  );
  assert.equal(
    (await req("/attendance-policy/verifications", f.selection)).body.code,
    "WITHDRAWAL_PENDING",
  );
  await review(f, "WITHDRAWAL_DECLINED", "Please retain", {
    requestId: withdrawal.reference,
  });
  const again = await review(
    f,
    "WITHDRAWAL_REQUESTED",
    "Wrong outcome",
    {},
    "COACH",
  );
  await review(f, "WITHDRAWAL_APPROVED", "Correct and resubmit", {
    requestId: again.reference,
  });
  let r = await db.attendanceRevision.findFirst({
    where: { bookingId: f.booking.id },
    include: { reviewDecision: true },
  });
  await submitPolicy(f, {
    expectedRevision: 1,
    reviewedReturnId: r.reviewDecision.id,
    lateSubmissionReason: "Corrected late record",
  });
  f.selection.expectedRevision = 2;
  for (let i = 0; i < 3; i++) {
    await ok(201, "/attendance-policy/reviews", {
      ...f.selection,
      action: "RETURNED",
      reason: "More detail",
    });
    r = await db.attendanceRevision.findFirst({
      where: { bookingId: f.booking.id },
      orderBy: { revision: "desc" },
      include: { reviewDecision: true },
    });
    await submitPolicy(f, {
      expectedRevision: f.selection.expectedRevision,
      reviewedReturnId: r.reviewDecision.id,
      lateSubmissionReason: "Amended details",
    });
    f.selection.expectedRevision++;
  }
  await review(f, "LATE_APPROVED");
  await verifyPolicy(f);
  assert.equal(
    await db.attendanceRevision.count({ where: { bookingId: f.booking.id } }),
    5,
  );
  assert.equal(await balance(f.membership.id), 1);
});
test("ATTENDANCE_VERIFY is effective, revocable, denies Coach and Staff self verification; Admin self requires explicit flag and reason", async () => {
  const f = await fixture();
  await configure(f);
  await submitPolicy(f);
  for (const role of ["STAFF", "COACH", "CLIENT"])
    assert.equal(
      (await req("/attendance-policy/verifications", f.selection, role)).status,
      403,
    );
  await db.staffGrant.create({
    data: {
      staffUserId: users.STAFF.id,
      permission: "ATTENDANCE_VERIFY",
      changedById: users.ADMIN.id,
    },
  });
  await verifyPolicy(f, {}, "STAFF");
  assert.equal(await balance(f.membership.id), 1);
  await submitPolicy(
    f,
    {
      expectedRevision: 1,
      correctionOfVerificationId: (
        await db.booking.findUnique({ where: { id: f.booking.id } })
      ).currentVerificationId,
      correctionReason: "Review Coach absence",
      outcome: "COACH_ABSENT",
      actualStart: undefined,
      actualEnd: undefined,
      coachAbsenceReason: "Absent",
    },
    "STAFF",
  );
  f.selection.expectedRevision = 2;
  assert.equal(
    (await req("/attendance-policy/verifications", f.selection, "STAFF")).body
      .code,
    "SELF_VERIFICATION_PROHIBITED",
  );
  await verifyPolicy(f);
  assert.equal(await balance(f.membership.id), 2);
  await submitPolicy(
    f,
    {
      expectedRevision: 2,
      correctionOfVerificationId: (
        await db.booking.findUnique({ where: { id: f.booking.id } })
      ).currentVerificationId,
      correctionReason: "Correct back to completion",
    },
    "ADMIN",
  );
  f.selection.expectedRevision = 3;
  assert.equal(
    (await req("/attendance-policy/verifications", f.selection)).body.code,
    "SELF_VERIFICATION_REASON_REQUIRED",
  );
  assert.equal(
    (
      await req("/attendance-policy/verifications", {
        ...f.selection,
        selfVerification: true,
      })
    ).status,
    400,
  );
  await verifyPolicy(f, {
    selfVerification: true,
    selfReason: "Reviewed original Coach evidence",
  });
  assert.equal(await balance(f.membership.id), 1);
  await db.staffGrant.update({
    where: {
      staffUserId_permission: {
        staffUserId: users.STAFF.id,
        permission: "ATTENDANCE_VERIFY",
      },
    },
    data: { revokedAt: new Date() },
  });
  assert.equal(
    (await req("/attendance-policy/queue", undefined, "STAFF")).status,
    403,
  );
  const history = await ok(
    200,
    "/attendance-policy/history/" + f.booking.id,
    undefined,
    "CLIENT",
  );
  assert.equal(history.items[0].revisions.length, 3);
  assert(!JSON.stringify(history).includes("original Coach evidence"));
  assert(!JSON.stringify(history).includes("Absent"));
});
test("concurrent verification and correction retries preserve verifications and exact reversal chain", async () => {
  const f = await fixture();
  await configure(f);
  await submitPolicy(f);
  const key = randomUUID();
  const results = await Promise.all([
    req("/attendance-policy/verifications", f.selection, "ADMIN", key),
    req("/attendance-policy/verifications", f.selection, "ADMIN", key),
  ]);
  assert.deepEqual(
    results.map((r) => r.status),
    [201, 201],
  );
  assert.equal(results[0].body.reference, results[1].body.reference);
  assert.equal(await balance(f.membership.id), 1);
  for (const [n, outcome] of [
    [1, "COACH_ABSENT"],
    [2, "COMPLETED"],
    [3, "COMPLETED"],
  ]) {
    const old = (await db.booking.findUnique({ where: { id: f.booking.id } }))
      .currentVerificationId;
    await submitPolicy(
      f,
      {
        expectedRevision: n,
        correctionOfVerificationId: old,
        correctionReason: "Recorded correction",
        ...(outcome === "COMPLETED"
          ? {}
          : {
              outcome,
              actualStart: undefined,
              actualEnd: undefined,
              coachAbsenceReason: "No Coach",
            }),
      },
      "ADMIN",
    );
    f.selection.expectedRevision = n + 1;
    await verifyPolicy(f, {
      selfVerification: true,
      selfReason: "Evidence reviewed",
    });
    assert.equal(
      await balance(f.membership.id),
      outcome === "COMPLETED" ? 1 : 2,
    );
  }
  assert.equal(
    await db.attendanceVerification.count({
      where: { bookingId: f.booking.id },
    }),
    4,
  );
  const entries = await db.entitlementEntry.findMany({
    where: { membershipId: f.membership.id },
  });
  assert.equal(entries.filter((e) => e.kind === "CONSUMPTION").length, 2);
  assert.equal(entries.filter((e) => e.kind === "REVERSAL").length, 1);
  await assert.rejects(
    runtime.attendanceVerification.deleteMany({
      where: { bookingId: f.booking.id },
    }),
  );
  await assert.rejects(
    runtime.booking.update({
      where: { id: f.booking.id },
      data: { currentVerificationId: null },
    }),
  );
});
test("controlled bulk preview excludes failures, withdrawn/returned/late/self records, confirms selection and records independent concurrent outcomes", async () => {
  const good = await fixture(),
    late = await fixture({ hoursAgo: 72 }),
    returned = await fixture();
  for (const f of [good, late, returned]) {
    await configure(f);
    await submitPolicy(f, f === late ? { lateSubmissionReason: "Delay" } : {});
  }
  await ok(201, "/attendance-policy/reviews", {
    ...returned.selection,
    action: "RETURNED",
    reason: "Review",
  });
  const preview = await ok(201, "/attendance-policy/batches", {
    selections: [good.selection, late.selection, returned.selection],
  });
  assert.equal(preview.selections.items.filter((i) => i.eligible).length, 1);
  assert.equal(
    (
      await req(`/attendance-policy/batches/${preview.id}/execute`, {
        confirm: false,
      })
    ).status,
    400,
  );
  const result = await ok(
    201,
    `/attendance-policy/batches/${preview.id}/execute`,
    { confirm: true },
  );
  assert.equal(
    result.results.filter((r) => r.result.status === "VERIFIED").length,
    1,
  );
  assert.equal(result.results.length, 3);
  assert.equal(await balance(good.membership.id), 1);
  assert.equal(await balance(late.membership.id), 2);
  assert.equal(await balance(returned.membership.id), 2);
  const retry = await ok(
    201,
    `/attendance-policy/batches/${preview.id}/execute`,
    { confirm: true },
  );
  assert.deepEqual(retry.results, result.results);
});
test("independent FIFO disputes, redacted history, information request/response, terminal withdrawal and accepted correction supersession", async () => {
  const f = await fixture();
  await configure(f);
  await submitPolicy(f);
  const v = await verifyPolicy(f);
  const data = {
    bookingId: f.booking.id,
    verificationId: v.reference,
    reason: "OUTCOME_INCORRECT",
    explanation: "I was not present",
  };
  const key = randomUUID();
  const one = await ok(201, "/attendance-policy/disputes", data, "CLIENT", key);
  const retry = await ok(
    201,
    "/attendance-policy/disputes",
    data,
    "CLIENT",
    key,
  );
  assert.equal(one.reference, retry.reference);
  const two = await ok(201, "/attendance-policy/disputes", data, "CLIENT");
  assert.notEqual(one.reference, two.reference);
  assert.equal(
    (await req("/attendance-policy/disputes", data, "OTHER")).status,
    404,
  );
  const list = () =>
    ok(200, "/attendance-policy/disputes", undefined, "CLIENT");
  const act = async (id, action, role = "ADMIN", patch = {}) => {
    const d = (await list()).items.find((d) => d.id === id);
    return req(
      `/attendance-policy/disputes/${id}/actions`,
      {
        action,
        explanation: "Public explanation",
        expectedEventId: d.events.at(-1).id,
        ...patch,
      },
      role,
    );
  };
  assert.equal(
    (await act(two.reference, "ACCEPTED")).body.code,
    "DISPUTE_FIFO_PENDING",
  );
  assert.equal(
    (
      await act(one.reference, "MORE_INFORMATION_REQUIRED", "ADMIN", {
        internalNotes: "PRIVATE STAFF DISCUSSION",
      })
    ).status,
    201,
  );
  assert(!JSON.stringify(await list()).includes("PRIVATE STAFF DISCUSSION"));
  assert.equal((await act(one.reference, "RESPOND", "CLIENT")).status, 201);
  assert.equal((await act(one.reference, "ACCEPTED")).status, 201);
  assert.equal(await balance(f.membership.id), 1);
  const old = (await db.booking.findUnique({ where: { id: f.booking.id } }))
    .currentVerificationId;
  assert.equal(old, v.reference);
  await submitPolicy(
    f,
    {
      expectedRevision: 1,
      correctionOfVerificationId: old,
      correctionReason: "Accepted dispute evidence",
      outcome: "COACH_ABSENT",
      actualStart: undefined,
      actualEnd: undefined,
      coachAbsenceReason: "Coach absent",
    },
    "ADMIN",
  );
  f.selection.expectedRevision = 2;
  await verifyPolicy(f, {
    selfVerification: true,
    selfReason: "Independent evidence confirmed",
  });
  assert.equal(await balance(f.membership.id), 2);
  const final = await list();
  assert(
    final.items.find((d) => d.id === one.reference).correctionVerificationId,
  );
  assert.equal(
    final.items.find((d) => d.id === two.reference).state,
    "SUPERSEDED",
  );
  assert.equal(
    (await act(two.reference, "WITHDRAW", "CLIENT")).body.code,
    "DISPUTE_TERMINAL",
  );
  const newData = {
    ...data,
    verificationId: (
      await db.booking.findUnique({ where: { id: f.booking.id } })
    ).currentVerificationId,
  };
  const withdrawn = await ok(
    201,
    "/attendance-policy/disputes",
    newData,
    "CLIENT",
  );
  assert.equal(
    (await act(withdrawn.reference, "WITHDRAW", "CLIENT")).status,
    201,
  );
  assert.equal(
    (await act(withdrawn.reference, "RESPOND", "CLIENT")).body.code,
    "DISPUTE_TERMINAL",
  );
});

test("private evidence validates content and size, limits five files, keeps ACLs and immutable audit-backed bytes in database backups", async () => {
  const f = await fixture();
  await configure(f);
  await submitPolicy(f);
  const v = await verifyPolicy(f);
  const d = await ok(
    201,
    "/attendance-policy/disputes",
    {
      bookingId: f.booking.id,
      verificationId: v.reference,
      reason: "OTHER",
      explanation: "Please review evidence",
    },
    "CLIENT",
  );
  const pdf = Buffer.from(
    "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
  );
  const upload = async (
    data,
    type = "application/pdf",
    role = "CLIENT",
    key = randomUUID(),
  ) => {
    const r = await fetch(
      base + `/attendance-policy/disputes/${d.reference}/evidence`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + tokens[role],
          "Content-Type": type,
          "Idempotency-Key": key,
        },
        body: data,
      },
    );
    return { status: r.status, body: await r.json() };
  };
  assert.equal(
    (await upload(Buffer.from("not a real document"), "application/pdf"))
      .status,
    400,
  );
  assert.equal((await upload(pdf, "video/mp4")).status, 400);
  assert.equal((await upload(pdf, "application/pdf", "OTHER")).status, 404);
  assert.equal(
    (await upload(Buffer.alloc(5242881), "application/pdf")).status,
    413,
  );
  const k = randomUUID(),
    a = await upload(pdf, "application/pdf", "CLIENT", k);
  assert.equal(a.status, 201);
  assert.equal(
    (await upload(pdf, "application/pdf", "CLIENT", k)).body.reference,
    a.body.reference,
  );
  const path = "/attendance-policy/evidence/" + a.body.reference;
  for (const role of ["CLIENT", "ADMIN"]) {
    const r = await fetch(base + path, {
      headers: { Authorization: "Bearer " + tokens[role] },
    });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-disposition"), /^attachment/);
    assert.equal(r.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), pdf);
  }
  assert.equal((await req(path, undefined, "OTHER")).status, 404);
  assert.equal((await req(path, undefined, "COACH")).status, 404);
  for (let i = 0; i < 4; i++) assert.equal((await upload(pdf)).status, 201);
  assert.equal((await upload(pdf)).body.code, "EVIDENCE_LIMIT_REACHED");
  const stored = await db.attendanceEvidence.findMany({
    where: { disputeId: d.reference },
  });
  assert.equal(stored.length, 5);
  assert.deepEqual(Buffer.from(stored[0].content), pdf);
  await assert.rejects(
    runtime.attendanceEvidence.delete({ where: { id: a.body.reference } }),
  );
});
test("deadline sweeps are idempotent, stop after submission, preserve unresolved state and reviewer, honor channel preferences without fake Push/SMS delivery", async () => {
  const {
    AttendancePolicyService,
  } = require("../dist/attendance-policy/policy.service.js");
  const {
    Notifications,
  } = require("../dist/notifications/notification.service.js");
  const f = await fixture({ hoursAgo: 100 });
  await configure(f);
  const service = app.get(AttendancePolicyService);
  await ok(
    204,
    "/notifications/preferences",
    {
      locale: "en",
      emailEnabled: false,
      inAppEnabled: false,
      pushEnabled: true,
      smsEnabled: true,
    },
    "CLIENT",
  );
  await service.sweep(50);
  await service.sweep(50);
  const markers = await db.attendanceReminder.findMany({
    where: { key: { startsWith: "submission." + f.booking.id + "." } },
  });
  assert.equal(markers.length, 3);
  const roster = await ok(
    200,
    "/attendance/sessions/" + f.session.id,
    undefined,
    "COACH",
  );
  assert.equal(roster.submissionOverdue, true);
  const queue = await ok(200, "/attendance-policy/queue");
  assert.equal(
    queue.items.find((x) => x.bookingId === f.booking.id).status,
    "OVERDUE",
  );
  assert.equal(
    await db.attendanceRevision.count({ where: { bookingId: f.booking.id } }),
    0,
  );
  assert.equal(await balance(f.membership.id), 2);
  await submitPolicy(f, { lateSubmissionReason: "Late synthetic recovery" });
  await service.sweep(50);
  assert.equal(
    await db.attendanceReminder.count({
      where: { key: { startsWith: "submission." + f.booking.id + "." } },
    }),
    3,
  );
  await review(f, "LATE_APPROVED");
  const v = await verifyPolicy(f);
  const notifications = await db.notificationOutbox.findMany({
    where: { resourceId: v.reference },
  });
  assert.equal(
    notifications.find((n) => n.channel === "IN_APP").state,
    "SUPPRESSED",
  );
  assert.equal(notifications.find((n) => n.channel === "PUSH").state, "PAUSED");
  assert.equal(notifications.find((n) => n.channel === "SMS").state, "PAUSED");
  const d = await ok(
    201,
    "/attendance-policy/disputes",
    {
      bookingId: f.booking.id,
      verificationId: v.reference,
      reason: "OTHER",
      explanation: "Clarify",
    },
    "CLIENT",
  );
  let current = (
    await ok(200, "/attendance-policy/disputes", undefined, "CLIENT")
  ).items.find((x) => x.id === d.reference);
  await ok(201, `/attendance-policy/disputes/${d.reference}/actions`, {
    action: "ASSIGN",
    explanation: "Review assigned",
    expectedEventId: current.events.at(-1).id,
  });
  await db.attendanceDispute.update({
    where: { id: d.reference },
    data: { dueAt: new Date(Date.now() - 1000) },
  });
  await service.sweep(50);
  await service.sweep(50);
  current = (
    await ok(200, "/attendance-policy/disputes", undefined, "CLIENT")
  ).items.find((x) => x.id === d.reference);
  assert.equal(current.state, "IN_REVIEW");
  const events = await db.attendancePolicyEvent.findMany({
    where: { disputeId: d.reference, kind: "DISPUTE_IN_REVIEW" },
  });
  assert.equal(events[0].data.reviewerId, users.ADMIN.id);
  assert.equal(
    await db.attendanceReminder.count({
      where: { key: "dispute." + d.reference },
    }),
    1,
  );
  assert.equal(await balance(f.membership.id), 1);
  const h = await ok(
    200,
    "/attendance-policy/history/" + f.booking.id,
    undefined,
    "CLIENT",
  );
  assert.equal(h.items[0].currentVerificationId, v.reference);
  // No transport and disabled preferences never manufacture successful provider delivery.
  const cfg = app.get(require("../dist/platform/config.js").CONFIG);
  cfg.notificationsForTesting = true;
  await app.get(Notifications).dispatch(100);
  assert.equal(
    await db.notificationOutbox.count({
      where: {
        resourceId: d.reference,
        channel: { in: ["PUSH", "SMS"] },
        state: "DELIVERED",
      },
    }),
    0,
  );
});

test("direct and approval-required cancellations preserve policy snapshots and charge only verified cancellation; pending NO_SHOW is retained then returned", async () => {
  const direct = await fixture({ hoursAgo: -36 });
  await configure(direct, {
    clientCancellation: "DIRECT",
    cancellationCharge: "ALWAYS",
    noShowCharge: true,
  });
  const k = randomUUID(),
    url = `/client-workflows/bookings/${direct.booking.id}/changes`,
    body = { kind: "CANCEL", reason: "Client unavailable" };
  const cancelled = await ok(201, url, body, "CLIENT", k);
  assert.equal(cancelled.status, "APPROVED");
  assert.deepEqual(await ok(201, url, body, "CLIENT", k), cancelled);
  assert.equal(await balance(direct.membership.id), 2);
  assert.equal(
    (await db.booking.findUnique({ where: { id: direct.booking.id } })).status,
    "CANCELLED",
  );
  const now = Date.now(),
    start = new Date(now - 38 * 3600000),
    end = new Date(now - 37.5 * 3600000);
  await db.scheduledSession.update({
    where: { id: direct.session.id },
    data: { startsAt: start, endsAt: end },
  });
  direct.submission.actualStart = start.toISOString();
  direct.submission.actualEnd = end.toISOString();
  await configure(direct, {
    clientCancellation: "REQUEST",
    cancellationCharge: "NONE",
  });
  await submitPolicy(direct, {
    outcome: "CANCELLED",
    actualStart: undefined,
    actualEnd: undefined,
    cancellationReason: "Client cancellation",
    cancellationInitiator: "CLIENT",
  });
  assert.equal(await balance(direct.membership.id), 2);
  await verifyPolicy(direct);
  assert.equal(
    await balance(direct.membership.id),
    1,
    "captured cancellation rule survives later configuration",
  );
  const pending = await fixture({ hoursAgo: -40 });
  await configure(pending, {
    clientCancellation: "REQUEST",
    cancellationCharge: "NONE",
    noShowCharge: true,
  });
  const change = await ok(
    201,
    `/client-workflows/bookings/${pending.booking.id}/changes`,
    { kind: "CANCEL", reason: "Please cancel" },
    "CLIENT",
  );
  assert.equal(change.status, "PENDING");
  assert.equal(
    (await db.booking.findUnique({ where: { id: pending.booking.id } })).status,
    "CONFIRMED",
  );
  await db.scheduledSession.update({
    where: { id: pending.session.id },
    data: {
      startsAt: new Date(now - 42 * 3600000),
      endsAt: new Date(now - 41.5 * 3600000),
    },
  });
  await submitPolicy(pending, {
    outcome: "NO_SHOW",
    actualStart: undefined,
    actualEnd: undefined,
    noShowConfirmed: true,
  });
  assert.equal(await balance(pending.membership.id), 2);
  assert.equal(
    await db.bookingChangeDecision.count({
      where: { requestId: change.requestId },
    }),
    0,
  );
  await ok(200, `/client-workflows/changes/${change.requestId}/decision`, {
    decision: "APPROVED",
    reason: "Approved after reviewing pending attendance",
  });
  const old = await db.attendanceRevision.findFirst({
    where: { bookingId: pending.booking.id },
    include: { reviewDecision: true },
  });
  assert.equal(old.outcome, "NO_SHOW");
  assert(old.reviewDecision);
  assert.equal(await balance(pending.membership.id), 2);
  await submitPolicy(pending, {
    expectedRevision: 1,
    reviewedReturnId: old.reviewDecision.id,
    outcome: "CANCELLED",
    actualStart: undefined,
    actualEnd: undefined,
    cancellationReason: "Approved cancellation request",
    cancellationInitiator: "CLIENT",
  });
  pending.selection.expectedRevision = 2;
  await verifyPolicy(pending);
  assert.equal(await balance(pending.membership.id), 2);
  assert.equal(
    await db.attendanceRevision.count({
      where: { bookingId: pending.booking.id },
    }),
    2,
  );
});
test("TIME outcomes never manufacture units; dispute deadline exceptions preserve failure, rejected explanation and terminal history", async () => {
  const time = await fixture({ kind: "TIME" });
  await configure(time);
  await submitPolicy(time);
  const v = await verifyPolicy(time);
  assert.equal(
    await db.entitlementEntry.count({
      where: { membershipId: time.membership.id },
    }),
    0,
  );
  const h = await ok(
    200,
    "/attendance-policy/history/" + time.booking.id,
    undefined,
    "CLIENT",
  );
  assert.equal(h.items[0].balance, null);
  await db.attendanceVerification.update({
    where: { id: v.reference },
    data: { verifiedAt: new Date(Date.now() - 15 * 86400000) },
  });
  const input = {
    bookingId: time.booking.id,
    verificationId: v.reference,
    reason: "OTHER",
    explanation: "Review the actual timing",
  };
  assert.equal(
    (await req("/attendance-policy/disputes", input, "CLIENT")).body.code,
    "DISPUTE_DEADLINE_EXPIRED",
  );
  assert.equal(
    (await req("/attendance-policy/disputes", input, "ADMIN")).status,
    400,
  );
  const d = await ok(
    201,
    "/attendance-policy/disputes",
    { ...input, lateExceptionReason: "Explicit late evidence authorization" },
    "ADMIN",
  );
  const list = await ok(
      200,
      "/attendance-policy/disputes",
      undefined,
      "CLIENT",
    ),
    own = list.items.find((x) => x.id === d.reference);
  assert.equal(own.lateExceptionReason, undefined);
  assert.equal(new Date(own.dueAt) - new Date(own.createdAt), 48 * 3600000);
  const decision = await ok(
    201,
    `/attendance-policy/disputes/${d.reference}/actions`,
    {
      action: "REJECTED",
      explanation:
        "The preserved schedule and timing confirm the original outcome.",
      expectedEventId: own.events.at(-1).id,
      internalNotes: "PRIVATE STAFF NOTE",
    },
  );
  const after = (
    await ok(200, "/attendance-policy/disputes", undefined, "CLIENT")
  ).items.find((x) => x.id === d.reference);
  assert.equal(after.state, "REJECTED");
  assert(
    after.events.some(
      (x) =>
        x.publicExplanation ===
        "The preserved schedule and timing confirm the original outcome.",
    ),
  );
  assert(!JSON.stringify(after).includes("PRIVATE STAFF NOTE"));
  assert.equal(
    (
      await req(`/attendance-policy/disputes/${d.reference}/actions`, {
        action: "ACCEPTED",
        explanation: "Cannot reconsider rejected case",
        expectedEventId: decision.reference,
      })
    ).body.code,
    "DISPUTE_TERMINAL",
  );
});

test("encrypted backup restores private evidence bytes and every immutable policy/correction source with runtime append-only ACLs", async () => {
  const { mkdtempSync, writeFileSync, mkdirSync, rmSync } = require("node:fs"),
    { join, resolve } = require("node:path"),
    { tmpdir } = require("node:os"),
    { execFileSync } = require("node:child_process");
  const f = await fixture();
  await configure(f);
  await submitPolicy(f, {
    outcome: "COACH_ABSENT",
    actualStart: undefined,
    actualEnd: undefined,
    coachAbsenceReason: "Backup acceptance fixture",
  });
  const v = await verifyPolicy(f);
  const d = await ok(
    201,
    "/attendance-policy/disputes",
    {
      bookingId: f.booking.id,
      verificationId: v.reference,
      reason: "OTHER",
      explanation: "Synthetic evidence restore",
    },
    "CLIENT",
  );
  const pdf = Buffer.from(
    "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
  );
  const upload = await fetch(
    base + `/attendance-policy/disputes/${d.reference}/evidence`,
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + tokens.CLIENT,
        "Content-Type": "application/pdf",
        "Idempotency-Key": randomUUID(),
      },
      body: pdf,
    },
  );
  assert.equal(upload.status, 201);
  const evidence = await upload.json();
  const dir = mkdtempSync(join(tmpdir(), "studio-policy-restore-")),
    key = join(dir, "key"),
    archives = join(dir, "archives");
  writeFileSync(key, randomBytes(32), { mode: 0o600 });
  mkdirSync(archives, { mode: 0o700 });
  const env = {
    ...process.env,
    STUDIO_BACKUP_DATABASE_URL: urls.migration.href,
    STUDIO_BACKUP_KEY_FILE: key,
    STUDIO_BACKUP_PG_LIBRARY_PATH: process.env.STUDIO_TEST_PG_LIB ?? "",
    ...(process.env.STUDIO_TEST_PG_BIN
      ? { PATH: process.env.STUDIO_TEST_PG_BIN + ":" + process.env.PATH }
      : {}),
  };
  const cli = (args) =>
    JSON.parse(
      execFileSync(
        process.env.STUDIO_BACKUP_PYTHON ?? "python3",
        [resolve(__dirname, "../../../infra/backup/studio_backup.py"), ...args],
        { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      ),
    );
  try {
    const b = cli(["backup", "--directory", archives]),
      r = cli(["restore", "--archive", b.archive]);
    assert.equal(r.status, "VERIFIED_TEST_RESTORE");
    assert.equal(r.runtimeAppendOnlyVerified, true);
    assert.equal(
      r.counts.attendance_evidence,
      await db.attendanceEvidence.count(),
    );
    assert(r.counts.attendance_evidence_bytes >= pdf.length);
    assert.equal(r.integrityTotals.evidenceContentHashesValid, true);
    assert.equal(
      r.counts.attendance_revisions,
      await db.attendanceRevision.count(),
    );
    assert.equal(
      r.counts.attendance_verifications,
      await db.attendanceVerification.count(),
    );
    assert.equal(
      r.counts.attendance_policy_events,
      await db.attendancePolicyEvent.count(),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("readiness rejects a mismatched executable/schema contract even if database flags claim ready", async () => {
  const [original] =
    await db.$queryRaw`SELECT pg_get_functiondef('public.studio_schema_readiness()'::regprocedure) AS definition`;
  try {
    await db.$executeRawUnsafe(
      "CREATE OR REPLACE FUNCTION public.studio_schema_readiness() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$ SELECT jsonb_build_object('expectedMigration','wrong-artifact','expectedApplied',true,'requiredTablesPresent',true,'unfinishedMigrations','0') $$",
    );
    assert.equal((await req("/health/ready")).status, 503);
    const ops = await ok(200, "/operations/readiness");
    assert.equal(ops.database, "SCHEMA_NOT_READY");
  } finally {
    await db.$executeRawUnsafe(original.definition);
  }
  assert.equal((await req("/health/ready")).status, 200);
});

test("operational duration reports count current verifications once after corrections, retaining full actual duration without extra debit", async () => {
  const f = await fixture();
  await configure(f);
  await submitPolicy(f, {
    actualStart: new Date(
      f.session.startsAt.valueOf() - 30 * 60000,
    ).toISOString(),
  });
  const verified = await verifyPolicy(f);
  const before = await ok(200, "/operations/report");
  await submitPolicy(
    f,
    {
      expectedRevision: 1,
      correctionOfVerificationId: verified.reference,
      correctionReason: "Duration evidence correction",
      actualStart: new Date(
        f.session.startsAt.valueOf() - 60 * 60000,
      ).toISOString(),
    },
    "ADMIN",
  );
  f.selection.expectedRevision = 2;
  await verifyPolicy(f, {
    selfVerification: true,
    selfReason: "Original timing evidence checked",
  });
  const after = await ok(200, "/operations/report");
  assert.equal(
    after.attendance.verifiedParticipants,
    before.attendance.verifiedParticipants,
  );
  assert.equal(
    after.attendance.verifiedCompletedSessions,
    before.attendance.verifiedCompletedSessions,
  );
  assert.equal(
    Number(after.attendance.verificationEvents),
    Number(before.attendance.verificationEvents) + 1,
  );
  assert.equal(
    Number(after.attendance.verifiedActualDurationMinutes) -
      Number(before.attendance.verifiedActualDurationMinutes),
    30,
  );
  assert.equal(await balance(f.membership.id), 1);
});

test("authorized Staff can correct and resubmit a returned verified correction, while Coach withdrawal is limited to their own submission", async () => {
  await db.staffGrant.upsert({
    where: {
      staffUserId_permission: {
        staffUserId: users.STAFF.id,
        permission: "ATTENDANCE_VERIFY",
      },
    },
    create: {
      staffUserId: users.STAFF.id,
      permission: "ATTENDANCE_VERIFY",
      changedById: users.ADMIN.id,
    },
    update: { revokedAt: null, changedById: users.ADMIN.id },
  });
  const f = await fixture();
  await configure(f);
  await submitPolicy(f);
  const v = await verifyPolicy(f);
  await submitPolicy(
    f,
    {
      expectedRevision: 1,
      correctionOfVerificationId: v.reference,
      correctionReason: "Review timing evidence",
    },
    "STAFF",
  );
  f.selection.expectedRevision = 2;
  assert.equal(
    (
      await req(
        "/attendance-policy/reviews",
        {
          ...f.selection,
          action: "WITHDRAWAL_REQUESTED",
          reason: "Not my submission",
        },
        "COACH",
      )
    ).body.code,
    "WITHDRAWAL_REQUIRES_OWN_SUBMISSION",
  );
  await ok(201, "/attendance-policy/reviews", {
    ...f.selection,
    action: "RETURNED",
    reason: "Confirm the Coach absence evidence",
  });
  const r = await db.attendanceRevision.findFirst({
    where: { bookingId: f.booking.id },
    orderBy: { revision: "desc" },
    include: { reviewDecision: true },
  });
  const correction = {
    ...f.submission,
    expectedRevision: 2,
    correctionOfVerificationId: v.reference,
    correctionReason: "Correct after the reviewer return",
    outcome: "COACH_ABSENT",
    actualStart: undefined,
    actualEnd: undefined,
    coachAbsenceReason: "Coach did not attend",
  };
  assert.equal(
    (await req("/attendance-policy/submissions", correction, "STAFF")).status,
    409,
  );
  await ok(
    201,
    "/attendance-policy/submissions",
    { ...correction, reviewedReturnId: r.reviewDecision.id },
    "STAFF",
  );
  f.selection.expectedRevision = 3;
  assert.equal(
    (await req("/attendance-policy/verifications", f.selection, "STAFF")).body
      .code,
    "SELF_VERIFICATION_PROHIBITED",
  );
  await verifyPolicy(f);
  assert.equal(await balance(f.membership.id), 2);
  assert.equal(
    await db.attendanceRevision.count({ where: { bookingId: f.booking.id } }),
    3,
  );
  assert.equal(
    await db.attendanceVerification.count({
      where: { bookingId: f.booking.id },
    }),
    2,
  );
});

test("a separately authorized entitlement reversal is reconciled without a duplicate reversal during later attendance correction", async () => {
  const f = await fixture();
  await configure(f);
  await submitPolicy(f);
  const v = await verifyPolicy(f);
  const debit = await db.entitlementEntry.findFirstOrThrow({
    where: { membershipId: f.membership.id, kind: "CONSUMPTION" },
  });
  await ok(
    201,
    `/entitlements/memberships/${f.membership.id}/entries/${debit.id}/reverse`,
    { reason: "Independent approved correction" },
  );
  assert.equal(await balance(f.membership.id), 2);
  await submitPolicy(
    f,
    {
      expectedRevision: 1,
      correctionOfVerificationId: v.reference,
      correctionReason: "Align attendance with the independent reversal",
      outcome: "COACH_ABSENT",
      actualStart: undefined,
      actualEnd: undefined,
      coachAbsenceReason: "Coach did not attend",
    },
    "ADMIN",
  );
  f.selection.expectedRevision = 2;
  await verifyPolicy(f, {
    selfVerification: true,
    selfReason: "Independent evidence checked",
  });
  assert.equal(await balance(f.membership.id), 2);
  assert.equal(
    await db.entitlementEntry.count({ where: { reversesId: debit.id } }),
    1,
  );
  assert.equal(
    await db.attendanceVerification.count({
      where: { bookingId: f.booking.id },
    }),
    2,
  );
});

test("Client history cursors cannot anchor to another Client record or reveal its existence", async () => {
  const own = await fixture(),
    other = await fixture({ clientId: users.OTHER.id });
  const bad = await req(
    "/attendance-policy/history?after=" + other.booking.id,
    undefined,
    "CLIENT",
  );
  assert.equal(bad.status, 400);
  assert.equal(bad.body.code, "INVALID_ATTENDANCE_CURSOR");
  assert.equal(
    (
      await req(
        "/attendance-policy/history/" + other.booking.id,
        undefined,
        "CLIENT",
      )
    ).status,
    404,
  );
  const page = await ok(
    200,
    "/attendance-policy/history?after=" + own.booking.id,
    undefined,
    "CLIENT",
  );
  assert(page.items.every((r) => r.bookingId !== other.booking.id));
});

test("bulk execution rechecks a changed selection and reports partial failure without approving records outside the saved preview", async () => {
  const first = await fixture(),
    changed = await fixture(),
    unselected = await fixture();
  for (const f of [first, changed, unselected]) {
    await configure(f);
    await submitPolicy(f);
  }
  const p = await ok(201, "/attendance-policy/batches", {
    selections: [first.selection, changed.selection],
  });
  assert(p.selections.items.every((x) => x.eligible));
  await ok(201, "/attendance-policy/reviews", {
    ...changed.selection,
    action: "RETURNED",
    reason: "Changed after preview",
  });
  const result = await ok(201, `/attendance-policy/batches/${p.id}/execute`, {
    confirm: true,
  });
  const byId = new Map(result.results.map((r) => [r.bookingId, r.result]));
  assert.equal(byId.get(first.booking.id).status, "VERIFIED");
  assert.equal(byId.get(changed.booking.id).status, "FAILED");
  assert.equal(await balance(first.membership.id), 1);
  assert.equal(await balance(changed.membership.id), 2);
  assert.equal(await balance(unselected.membership.id), 2);
  assert.equal(
    await db.attendanceVerification.count({
      where: { bookingId: unselected.booking.id },
    }),
    0,
  );
  const again = await ok(201, `/attendance-policy/batches/${p.id}/execute`, {
    confirm: true,
  });
  assert.deepEqual(again.results, result.results);
});

test("an already confirmed batch resumes after a crash between verified debit and result persistence, even after preview expiry", async () => {
  const f = await fixture();
  await configure(f);
  await submitPolicy(f);
  const p = await ok(201, "/attendance-policy/batches", {
    selections: [f.selection],
  });
  const service = app.get(
      require("../dist/attendance-policy/policy.service.js")
        .AttendancePolicyService,
    ),
    original = service.verify.bind(service);
  service.verify = async (...args) => {
    await original(...args);
    throw new Error("Synthetic process loss after committed verification");
  };
  const key = randomUUID();
  try {
    const lost = await req(
      `/attendance-policy/batches/${p.id}/execute`,
      { confirm: true },
      "ADMIN",
      key,
    );
    assert.equal(lost.status, 500);
  } finally {
    service.verify = original;
  }
  assert.equal(await balance(f.membership.id), 1);
  assert.equal(
    await db.attendanceBatchResult.count({ where: { batchId: p.id } }),
    0,
  );
  await db.attendanceBatch.update({
    where: { id: p.id },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  const resumed = await ok(
    201,
    `/attendance-policy/batches/${p.id}/execute`,
    { confirm: true },
    "ADMIN",
    key,
  );
  assert.equal(resumed.results.length, 1);
  assert.equal(resumed.results[0].result.status, "VERIFIED");
  assert.equal(await balance(f.membership.id), 1);
  assert.equal(
    await db.attendanceVerification.count({
      where: { bookingId: f.booking.id },
    }),
    1,
  );
  const expired = await fixture();
  await configure(expired);
  await submitPolicy(expired);
  const unconfirmed = await ok(201, "/attendance-policy/batches", {
    selections: [expired.selection],
  });
  await db.attendanceBatch.update({
    where: { id: unconfirmed.id },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  assert.equal(
    (
      await req(`/attendance-policy/batches/${unconfirmed.id}/execute`, {
        confirm: true,
      })
    ).body.code,
    "BATCH_PREVIEW_EXPIRED",
  );
  assert.equal(await balance(expired.membership.id), 2);
});

test("disputes paginate FIFO across timestamp ties and scope cursor anchors to the current Client", async () => {
  const own = await fixture(),
    other = await fixture({ clientId: users.OTHER.id });
  for (const f of [own, other]) {
    await configure(f);
    await submitPolicy(f);
    await verifyPolicy(f);
  }
  const verified = await db.booking.findUnique({
    where: { id: own.booking.id },
  });
  // Synthetic records deliberately reverse UUID order relative to submission time.
  // Equal timestamps span the page boundary to exercise the id tie-breaker.
  const ids = Array.from(
    { length: 55 },
    (_, i) => "ffffffff-ffff-4fff-8fff-" + (1000 - i).toString(16).padStart(12, "0"),
  );
  await db.attendanceDispute.createMany({
    data: ids.map((id, i) => ({
      id,
      bookingId: own.booking.id,
      verificationId: verified.currentVerificationId,
      clientId: users.CLIENT.id,
      reason: "OTHER",
      explanation: "FIFO pagination fixture",
      createdAt: new Date(Date.UTC(2026, 0, 1) + Math.floor(i / 3) * 1000),
      dueAt: new Date(Date.UTC(2026, 0, 3)),
    })),
  });
  const expected = await db.attendanceDispute.findMany({
    where: { clientId: users.CLIENT.id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  for (const role of ["CLIENT", "ADMIN"]) {
    const seen = [];
    let after;
    do {
      const page = await ok(
        200,
        "/attendance-policy/disputes" + (after ? "?after=" + after : ""),
        undefined,
        role,
      );
      seen.push(...page.items.map((d) => d.id));
      after = page.nextCursor;
      assert(seen.length <= expected.length + 10, "pagination must terminate");
    } while (after);
    if (role === "CLIENT") assert.deepEqual(seen, expected.map((d) => d.id));
    else
      assert.deepEqual(
        seen.filter((id) => ids.includes(id)),
        expected.filter((d) => ids.includes(d.id)).map((d) => d.id),
      );
    assert.equal(new Set(seen).size, seen.length);
  }
  const otherBooking = await db.booking.findUnique({
    where: { id: other.booking.id },
  });
  const foreign = await ok(
    201,
    "/attendance-policy/disputes",
    {
      bookingId: other.booking.id,
      verificationId: otherBooking.currentVerificationId,
      reason: "OTHER",
      explanation: "Other Client private dispute",
    },
    "OTHER",
  );
  for (const id of [foreign.reference, randomUUID()]) {
    const result = await req(
      "/attendance-policy/disputes?after=" + id,
      undefined,
      "CLIENT",
    );
    assert.equal(result.status, 400);
    assert.equal(result.body.code, "INVALID_ATTENDANCE_CURSOR");
  }
});
