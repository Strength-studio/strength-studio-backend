const test = require("node:test"),
  assert = require("node:assert/strict");
const {
  capture,
  charge,
  checkedPolicy,
  defaultPolicy,
  outsideGrace,
} = require("../dist/attendance-policy/rules.js");
const id = "00000000-0000-4000-8000-000000000001",
  session = {
    startsAt: new Date("2026-12-01T09:00:00Z"),
    endsAt: new Date("2026-12-01T10:00:00Z"),
    sessionTypeId: id,
  };
const p = { ...defaultPolicy, minimumMinutes: { [id]: 30 } },
  now = new Date("2026-12-01T11:00:00Z");
test("approved policy enforces actual timing, required outcome fields, optional notes, and snapshot isolation", () => {
  const entry = {
    outcome: "COMPLETED",
    actualStart: "2026-12-01T09:15:00Z",
    actualEnd: "2026-12-01T10:15:00Z",
  };
  const saved = capture(p, "v1", session, entry, now);
  assert.equal(saved.durationMinutes, 60);
  assert.equal(saved.notes, "");
  assert.deepEqual(saved.flags, []);
  assert.throws(() =>
    capture(
      p,
      "v1",
      session,
      { ...entry, actualStart: "2026-12-01T09:15:00.001Z" },
      now,
    ),
  );
  assert.throws(() =>
    capture(
      p,
      "v1",
      session,
      { ...entry, actualEnd: "2026-12-01T09:55:00Z" },
      now,
    ),
  );
  assert.throws(() => capture(p, "v1", session, { outcome: "NO_SHOW" }, now));
  assert.throws(() =>
    capture(p, "v1", session, { outcome: "COACH_ABSENT" }, now),
  );
  assert.throws(() =>
    capture(
      p,
      "v1",
      session,
      { outcome: "CANCELLED", cancellationReason: "Client requested" },
      now,
    ),
  );
  assert.equal(
    capture(
      p,
      "v1",
      session,
      { outcome: "COACH_ABSENT", coachAbsenceReason: "Travel emergency" },
      now,
    ).notes,
    "",
  );
  p.minimumMinutes[id] = 90;
  assert.equal(saved.policy.minimumMinutes[id], 30);
  p.minimumMinutes[id] = 30;
});
test("48-hour submission boundary, minimum-duration review and calendar grace never manufacture an outcome or approval", () => {
  const entry = { outcome: "NO_SHOW", noShowConfirmed: true };
  assert.deepEqual(
    capture(p, null, session, entry, new Date("2026-12-03T09:00:00Z")).flags,
    [],
  );
  assert.throws(() =>
    capture(p, null, session, entry, new Date("2026-12-03T09:00:00.001Z")),
  );
  assert.deepEqual(
    capture(
      p,
      null,
      session,
      { ...entry, lateSubmissionReason: "Hospital emergency" },
      new Date("2026-12-03T09:00:00.001Z"),
    ).flags,
    ["LATE_SUBMISSION"],
  );
  const short = capture(
    p,
    null,
    session,
    {
      outcome: "COMPLETED",
      actualStart: "2026-12-01T09:00:00Z",
      actualEnd: "2026-12-01T09:20:00Z",
      earlyCompletionReason: "Illness",
    },
    now,
  );
  assert(short.flags.includes("BELOW_MINIMUM_DURATION"));
  assert.equal(
    outsideGrace(new Date("2026-12-01"), 14, new Date("2026-12-15T20:59:59Z")),
    false,
  );
  assert.equal(
    outsideGrace(new Date("2026-12-01"), 14, new Date("2026-12-15T21:00:00Z")),
    true,
  );
});
test("charging is integer/configurable and Coach absence never charges; unsafe policies rejected", () => {
  assert.equal(charge("COMPLETED", p, session.startsAt), true);
  assert.equal(charge("NO_SHOW", p, session.startsAt), false);
  assert.equal(
    charge("NO_SHOW", { ...p, noShowCharge: true }, session.startsAt),
    true,
  );
  assert.equal(
    charge(
      "COACH_ABSENT",
      { ...p, noShowCharge: true, cancellationCharge: "ALWAYS" },
      session.startsAt,
    ),
    false,
  );
  assert.equal(
    charge(
      "CANCELLED",
      { ...p, cancellationCharge: "SHORT_NOTICE", cancellationNoticeHours: 24 },
      session.startsAt,
      new Date("2026-12-01T08:00:00Z"),
    ),
    true,
  );
  assert.throws(() => checkedPolicy({ ...p, graceDays: -1 }));
  assert.throws(() => checkedPolicy({ ...p, minimumMinutes: { [id]: 0 } }));
});
