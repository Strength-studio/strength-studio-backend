const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  calendarDate,
  effectiveStatus,
  lifecycleCovers,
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
