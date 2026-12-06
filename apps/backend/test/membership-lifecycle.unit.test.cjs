const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  calendarDate,
  effectiveStatus,
  lifecycleCovers,
  suspensionOverlaps,
} = require('../dist/memberships/state.js');
const date = (value) => new Date(value + 'T00:00:00Z');
const membership = {
  status: 'ACTIVE',
  validFrom: date('2026-11-01'),
  validThrough: date('2026-12-01'),
  effectiveValidThrough: null,
  suspendedFrom: date('2026-11-20'),
  resumeOn: date('2026-11-29'),
  terminatedAt: null,
};
test('M1 end-dated suspension resumes on the configured Riyadh date without extending validity or needing a worker', () => {
  assert.equal(
    effectiveStatus(membership, new Date('2026-11-28T20:59:59Z')),
    'SUSPENDED',
  );
  assert.equal(
    effectiveStatus(membership, new Date('2026-11-28T21:00:00Z')),
    'ACTIVE',
  );
  assert.equal(
    effectiveStatus(membership, new Date('2026-12-01T21:00:00Z')),
    'EXPIRED',
  );
  assert.equal(
    effectiveStatus(
      { ...membership, terminatedAt: new Date() },
      new Date('2026-11-29T12:00:00Z'),
    ),
    'TERMINATED',
  );
  for (const value of [
    '2027-02-29',
    '2026-13-01',
    '2026-01-00',
    '0000-01-01',
    '2026-1-01',
  ])
    assert.equal(calendarDate(value), null);
  assert(calendarDate('2028-02-29'));
});
test('M1 coverage uses half-open service/suspension boundaries and keeps earlier suspension intervals', () => {
  assert.equal(
    lifecycleCovers(
      membership,
      new Date('2026-11-19T20:00Z'),
      new Date('2026-11-19T21:00Z'),
    ),
    true,
  );
  assert.equal(
    lifecycleCovers(
      membership,
      new Date('2026-11-19T21:00Z'),
      new Date('2026-11-19T22:00Z'),
    ),
    false,
  );
  assert.equal(
    lifecycleCovers(
      membership,
      new Date('2026-11-28T21:00Z'),
      new Date('2026-11-28T22:00Z'),
    ),
    true,
  );
  assert.equal(
    lifecycleCovers(
      {
        ...membership,
        suspendedFrom: date('2026-12-01'),
        resumeOn: null,
        suspensions: [
          { startsOn: date('2026-11-20'), resumeOn: date('2026-11-29') },
        ],
      },
      new Date('2026-11-21T10:00Z'),
      new Date('2026-11-21T11:00Z'),
    ),
    false,
  );
});
test('RE-E-L01: suspensionOverlaps ignores zero-duration and inverted intervals across Riyadh midnight boundaries', () => {
  // 2026-12-10T00:00:00+03:00 === 2026-12-09T21:00:00Z
  const midnightStraddleStart = new Date('2026-12-09T20:30:00Z'); // 23:30+03 on Dec 9
  const midnightStraddleEnd = new Date('2026-12-09T21:30:00Z'); // 00:30+03 on Dec 10
  // Zero-duration cancelled/same-day-resumed suspension (end === from) must NOT overlap
  assert.equal(
    suspensionOverlaps(
      { suspendedFrom: date('2026-12-10'), resumeOn: date('2026-12-10') },
      midnightStraddleStart,
      midnightStraddleEnd,
    ),
    false,
  );
  // Inverted interval (end < from) must NOT overlap
  assert.equal(
    suspensionOverlaps(
      { suspendedFrom: date('2026-12-12'), resumeOn: date('2026-12-10') },
      midnightStraddleStart,
      midnightStraddleEnd,
    ),
    false,
  );
  // lifecycleCovers with a cancelled historical suspension must allow the Riyadh midnight-straddling session
  assert.equal(
    lifecycleCovers(
      {
        status: 'ACTIVE',
        validFrom: date('2026-12-01'),
        validThrough: date('2026-12-31'),
        effectiveValidThrough: null,
        suspendedFrom: null,
        resumeOn: null,
        terminatedAt: null,
        suspensions: [{ startsOn: date('2026-12-10'), resumeOn: date('2026-12-10') }],
      },
      midnightStraddleStart,
      midnightStraddleEnd,
    ),
    true,
  );
  // Normal suspension (Dec 10..Dec 12) MUST overlap the midnight-straddling session
  assert.equal(
    suspensionOverlaps(
      { suspendedFrom: date('2026-12-10'), resumeOn: date('2026-12-12') },
      midnightStraddleStart,
      midnightStraddleEnd,
    ),
    true,
  );
  // Half-open boundaries: ending exactly at Dec 10 00:00+03 or starting at Dec 12 00:00+03 do NOT overlap
  assert.equal(
    suspensionOverlaps(
      { suspendedFrom: date('2026-12-10'), resumeOn: date('2026-12-12') },
      new Date('2026-12-09T20:00:00Z'),
      new Date('2026-12-09T21:00:00Z'),
    ),
    false,
  );
  assert.equal(
    suspensionOverlaps(
      { suspendedFrom: date('2026-12-10'), resumeOn: date('2026-12-12') },
      new Date('2026-12-11T21:00:00Z'),
      new Date('2026-12-11T22:00:00Z'),
    ),
    false,
  );
  // Open-ended suspension (resumeOn: null) overlaps after start, does not overlap ending at start
  assert.equal(
    suspensionOverlaps(
      { suspendedFrom: date('2026-12-10'), resumeOn: null },
      midnightStraddleStart,
      midnightStraddleEnd,
    ),
    true,
  );
  assert.equal(
    suspensionOverlaps(
      { suspendedFrom: date('2026-12-10'), resumeOn: null },
      new Date('2026-12-09T20:00:00Z'),
      new Date('2026-12-09T21:00:00Z'),
    ),
    false,
  );
});
