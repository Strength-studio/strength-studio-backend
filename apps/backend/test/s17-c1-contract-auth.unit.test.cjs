const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { HttpException, ValidationPipe } = require('@nestjs/common');
const { JwtService } = require('@nestjs/jwt');
const { ScheduleWindowDto, offsetInstant } = require('../dist/scheduling/scheduling.dto.js');
const { AuthController } = require('../dist/identity/identity.controller.js');
const { Sessions } = require('../dist/identity/session.service.js');

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

function validateWindow(query) {
  return pipe.transform(query, { type: 'query', metatype: ScheduleWindowDto });
}

test('F-01: ScheduleWindowDto accepts UTC, millisecond, 6-digit microsecond, no-fractional, offsets, boundaries, and real Flutter payloads', async () => {
  const validCases = [
    // Six fractional digits (Dart VM DateTime.now().toUtc().toIso8601String())
    { from: '2026-12-01T00:53:12.123456Z', until: '2026-12-31T00:53:12.654321Z', expectedFromUtc: '2026-12-01T00:53:12.123Z' },
    // Real canonical Flutter formatApiInstant() payload (.mmmZ)
    { from: '2026-12-01T00:53:12.123Z', until: '2026-12-31T00:53:12.123Z', expectedFromUtc: '2026-12-01T00:53:12.123Z' },
    // No fractional seconds
    { from: '2026-12-01T00:53:12Z', until: '2026-12-31T00:53:12Z', expectedFromUtc: '2026-12-01T00:53:12.000Z' },
    // Single and double fractional digits
    { from: '2026-12-01T00:53:12.5Z', until: '2026-12-31T00:53:12.55Z', expectedFromUtc: '2026-12-01T00:53:12.500Z' },
    // Positive timezone offset (Asia/Riyadh +03:00)
    { from: '2026-12-01T03:53:12+03:00', until: '2026-12-31T03:53:12.123456+03:00', expectedFromUtc: '2026-12-01T00:53:12.000Z' },
    // Negative timezone offset (-05:00)
    { from: '2026-11-30T19:53:12-05:00', until: '2026-12-30T19:53:12.987654-05:00', expectedFromUtc: '2026-12-01T00:53:12.000Z' },
    // Year-boundary transition
    { from: '2026-12-31T23:59:59.999999Z', until: '2027-01-01T00:00:00Z', expectedFromUtc: '2026-12-31T23:59:59.999Z' },
    // Leap-day boundary with positive offset
    { from: '2028-02-29T23:59:59.999999+03:00', until: '2028-03-01T00:00:00+03:00', expectedFromUtc: '2028-02-29T20:59:59.999Z' },
  ];

  for (const c of validCases) {
    assert.match(c.from, offsetInstant, `from failed regex: ${c.from}`);
    assert.match(c.until, offsetInstant, `until failed regex: ${c.until}`);
    const parsed = await validateWindow({ from: c.from, until: c.until, limit: '25' });
    assert.equal(parsed.from, c.from);
    assert.equal(parsed.until, c.until);
    assert.equal(parsed.limit, 25);
    assert.equal(new Date(parsed.from).toISOString(), c.expectedFromUtc);
    assert(new Date(parsed.until).valueOf() > new Date(parsed.from).valueOf());
  }
});

test('F-01: ScheduleWindowDto rejects invalid timestamps, missing offsets, >6 fractional digits, and unknown fields', async () => {
  const invalidValues = [
    '2026-12-01T00:53:12',            // missing timezone offset
    '2026-12-01 00:53:12Z',           // space separator instead of T
    '2026-12-01T00:53:12.1234567Z',   // 7 fractional digits (> PostgreSQL timestamptz(6))
    '2026-02-29T10:00:00Z',           // invalid non-leap calendar date
    '2028-02-30T09:00:00+03:00',      // invalid calendar date
    '2026-12-01T24:00:00Z',           // invalid hour
    '2026-12-01T00:53:12+25:00',      // invalid offset
    'not-a-timestamp',
    '',
  ];

  for (const bad of invalidValues) {
    await assert.rejects(
      validateWindow({ from: bad, until: '2026-12-31T00:00:00Z' }),
      (err) => err instanceof HttpException && err.getStatus() === 400,
      `Expected 400 for invalid timestamp: ${bad}`,
    );
  }

  await assert.rejects(
    validateWindow({ from: '2026-12-01T00:00:00Z', until: '2026-12-02T00:00:00Z', unexpected: '1' }),
    (err) => err instanceof HttpException && err.getStatus() === 400,
  );
});

test('F-05: AuthController.logout falls back to refreshToken when access JWT is expired and preserves strict error handling', async () => {
  const signingKey = randomBytes(32);
  const jwt = new JwtService({ secret: signingKey });
  const userId = randomUUID();
  const sessionId = randomUUID();

  const expiredJwt = jwt.sign(
    { sid: sessionId },
    { subject: userId, issuer: 'strength-studio', audience: 'strength-studio-api', algorithm: 'HS256', expiresIn: -10 },
  );
  const validJwt = jwt.sign(
    { sid: sessionId },
    { subject: userId, issuer: 'strength-studio', audience: 'strength-studio-api', algorithm: 'HS256', expiresIn: 300 },
  );
  const refreshToken = randomBytes(32).toString('base64url');

  const calls = [];
  const realParser = new Sessions({}, { signingKey }, {});
  let refreshMode = 'ok';
  let accessMode = 'ok';
  const sessionsStub = {
    parseAccess: (header, options) => realParser.parseAccess(header, options),
    logout: async (access, requestId) => {
      calls.push(['access', access.sessionId, requestId]);
      if (accessMode === '401') throw new HttpException({ code: 'UNAUTHENTICATED' }, 401);
      if (accessMode === '503') throw new HttpException({ code: 'DATABASE_UNAVAILABLE' }, 503);
    },
    logoutWithRefresh: async (token, requestId, expected) => {
      calls.push(['refresh', token, requestId, expected ?? null]);
      if (expected && (expected.userId !== userId || expected.sessionId !== sessionId)) {
        throw new HttpException({ code: 'UNAUTHENTICATED' }, 401);
      }
      if (refreshMode === '401') throw new HttpException({ code: 'UNAUTHENTICATED' }, 401);
    },
  };
  const controller = new AuthController(sessionsStub);

  // 1. Expired access JWT + matching valid refreshToken -> falls back with cryptographic ownership binding
  await controller.logout(
    { refreshToken },
    { headers: { authorization: 'Bearer ' + expiredJwt }, requestId: 'req-1' },
  );
  assert.deepEqual(calls.pop(), ['refresh', refreshToken, 'req-1', { userId, sessionId }]);

  // 2. Valid access JWT -> revokes via access without falling back
  await controller.logout(
    { refreshToken },
    { headers: { authorization: 'Bearer ' + validJwt }, requestId: 'req-2' },
  );
  assert.deepEqual(calls.pop(), ['access', sessionId, 'req-2']);

  // 3. Valid JWT that fails 401 at DB check (clock skew) + matching refreshToken -> falls back with ownership binding
  accessMode = '401';
  await controller.logout(
    { refreshToken },
    { headers: { authorization: 'Bearer ' + validJwt }, requestId: 'req-3' },
  );
  assert.deepEqual(calls.slice(-2), [
    ['access', sessionId, 'req-3'],
    ['refresh', refreshToken, 'req-3', { userId, sessionId }],
  ]);
  accessMode = 'ok';

  // 4. Non-401 error (503) is NOT swallowed by fallback
  accessMode = '503';
  await assert.rejects(
    controller.logout(
      { refreshToken },
      { headers: { authorization: 'Bearer ' + validJwt }, requestId: 'req-4' },
    ),
    (err) => err instanceof HttpException && err.getStatus() === 503,
  );
  accessMode = 'ok';

  // 5. Expired access JWT without refreshToken -> 401
  await assert.rejects(
    controller.logout(
      {},
      { headers: { authorization: 'Bearer ' + expiredJwt }, requestId: 'req-5' },
    ),
    (err) => err instanceof HttpException && err.getStatus() === 401,
  );

  // 6. Already-revoked / expired refreshToken on fallback -> 401
  refreshMode = '401';
  await assert.rejects(
    controller.logout(
      { refreshToken },
      { headers: { authorization: 'Bearer ' + expiredJwt }, requestId: 'req-6' },
    ),
    (err) => err instanceof HttpException && err.getStatus() === 401,
  );
  refreshMode = 'ok';

  // 7. No Authorization header + valid refreshToken -> logoutWithRefresh without expected binding
  await controller.logout({ refreshToken }, { headers: {}, requestId: 'req-7' });
  assert.deepEqual(calls.pop(), ['refresh', refreshToken, 'req-7', null]);

  // 8. Neither credential -> 401
  await assert.rejects(
    controller.logout({}, { headers: {}, requestId: 'req-8' }),
    (err) => err instanceof HttpException && err.getStatus() === 401,
  );

  // 9. Forged / wrong-signature Bearer + valid refreshToken -> rejected 401 immediately, NO fallback
  const wrongKeyJwt = new JwtService({ secret: randomBytes(32) }).sign(
    { sid: sessionId },
    { subject: userId, issuer: 'strength-studio', audience: 'strength-studio-api', algorithm: 'HS256', expiresIn: -10 },
  );
  const callsBeforeForged = calls.length;
  for (const badAuth of ['Bearer ' + wrongKeyJwt, 'Bearer not-a-jwt', 'Basic dXNlcjpwYXNz']) {
    await assert.rejects(
      controller.logout({ refreshToken }, { headers: { authorization: badAuth }, requestId: 'req-9' }),
      (err) => err instanceof HttpException && err.getStatus() === 401,
    );
  }
  assert.equal(calls.length, callsBeforeForged);

  // 10. Cross-session / cross-user expired Bearer + another session's refreshToken -> rejected 401
  const otherSessionJwt = jwt.sign(
    { sid: randomUUID() },
    { subject: randomUUID(), issuer: 'strength-studio', audience: 'strength-studio-api', algorithm: 'HS256', expiresIn: -10 },
  );
  await assert.rejects(
    controller.logout(
      { refreshToken },
      { headers: { authorization: 'Bearer ' + otherSessionJwt }, requestId: 'req-10' },
    ),
    (err) => err instanceof HttpException && err.getStatus() === 401,
  );
});
