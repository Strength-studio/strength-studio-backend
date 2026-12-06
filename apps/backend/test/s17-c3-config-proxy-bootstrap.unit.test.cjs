const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { loadConfig } = require('../dist/platform/config.js');
const {
  parseTrustedProxies,
  isTrustedProxyIp,
  resolveClientIp,
  resolveRequestProtocol,
} = require('../dist/platform/proxy.js');
const {
  StudioThrottlerGuard,
} = require('../dist/platform/studio-throttler.guard.js');
const {
  parseStagingBootstrapConfig,
  sanitizeBootstrapErrorMessage,
} = require('../dist/staging-bootstrap.js');

const signingKey = 'a1'.repeat(32);
const deliveryKey = 'b2'.repeat(32);
const baseDev = {
  DATABASE_URL:
    'postgresql://studio_api:local@127.0.0.1:5434/strength_studio?connection_limit=4',
  AUTH_SIGNING_KEY: signingKey,
};

test('Slice A: staging and production fail fast when DASHBOARD_ORIGIN, ONBOARDING_DELIVERY_KEY, or distinct keys are missing/invalid', () => {
  // Valid development still works without optional staging keys
  const devCfg = loadConfig({ ...baseDev });
  assert.equal(devCfg.appEnv, 'development');
  assert.deepEqual(devCfg.trustedProxies, []);

  // Staging requires DASHBOARD_ORIGIN and ONBOARDING_DELIVERY_KEY
  assert.throws(
    () =>
      loadConfig({
        ...baseDev,
        APP_ENV: 'staging',
        ONBOARDING_DELIVERY_KEY: deliveryKey,
      }),
    /DASHBOARD_ORIGIN is required/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...baseDev,
        APP_ENV: 'staging',
        DASHBOARD_ORIGIN: 'https://staging.example.invalid',
      }),
    /ONBOARDING_DELIVERY_KEY is required/,
  );

  // Production requires HTTPS DASHBOARD_ORIGIN and distinct ONBOARDING_DELIVERY_KEY
  assert.throws(
    () =>
      loadConfig({
        ...baseDev,
        NODE_ENV: 'production',
        APP_ENV: 'production',
        ONBOARDING_DELIVERY_KEY: deliveryKey,
      }),
    /DASHBOARD_ORIGIN is required/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...baseDev,
        NODE_ENV: 'production',
        APP_ENV: 'production',
        DASHBOARD_ORIGIN: 'https://studio.example',
      }),
    /ONBOARDING_DELIVERY_KEY is required/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...baseDev,
        APP_ENV: 'staging',
        DASHBOARD_ORIGIN: 'https://staging.example.invalid',
        ONBOARDING_DELIVERY_KEY: signingKey,
      }),
    /distinct from AUTH_SIGNING_KEY/,
  );
  assert.throws(
    () => loadConfig({ ...baseDev, API_HOST: 'bad host/name' }),
    /Invalid API_HOST/,
  );

  // Valid isolated staging configuration succeeds with narrowed explicit /32 proxy trust
  const stagingCfg = loadConfig({
    ...baseDev,
    APP_ENV: 'staging',
    DASHBOARD_ORIGIN: 'https://staging.example.invalid',
    ONBOARDING_DELIVERY_KEY: deliveryKey,
    TRUSTED_PROXIES: '172.28.0.10/32,172.28.0.20/32,::1/128',
  });
  assert.equal(stagingCfg.appEnv, 'staging');
  assert.equal(stagingCfg.trustedProxies.length, 3);
});

test('Slice B: trusted proxy validation rejects unsafe wildcards/broad CIDRs and enforces right-to-left hop resolution', () => {
  for (const unsafe of [
    '*',
    'true',
    'false',
    'all',
    '0.0.0.0/0',
    '::/0',
    '10.0.0.0/7',
    '2001:db8::/31',
    'proxy.internal',
    '127.0.0.1/33',
    '127.0.0.1/abc',
    '127.0.0.1/24/16',
  ]) {
    assert.throws(
      () => parseTrustedProxies(unsafe),
      /TRUSTED_PROXIES/,
      `Expected TRUSTED_PROXIES to reject "${unsafe}"`,
    );
  }

  const singleProxy = parseTrustedProxies('172.28.0.0/24');
  const multiHop = parseTrustedProxies('172.28.0.0/24,10.0.0.5/32,::1/128');

  // 1. Direct request with forged headers when no proxies trusted
  assert.equal(
    resolveClientIp(
      {
        socket: { remoteAddress: '198.51.100.10' },
        headers: { 'x-forwarded-for': '203.0.113.1', 'x-forwarded-proto': 'https' },
      },
      [],
    ),
    '198.51.100.10',
  );
  assert.equal(
    resolveRequestProtocol(
      {
        socket: { remoteAddress: '198.51.100.10' },
        headers: { 'x-forwarded-proto': 'https' },
      },
      [],
    ),
    'http',
  );

  // 2. Request through a trusted proxy (including IPv4-mapped IPv6 socket)
  assert.equal(
    resolveClientIp(
      {
        socket: { remoteAddress: '::ffff:172.28.0.2' },
        headers: { 'x-forwarded-for': '203.0.113.50' },
      },
      singleProxy,
    ),
    '203.0.113.50',
  );
  assert.equal(
    resolveRequestProtocol(
      {
        socket: { remoteAddress: '::ffff:172.28.0.2' },
        headers: { 'x-forwarded-proto': 'https' },
      },
      singleProxy,
    ),
    'https',
  );

  // 3. Request through an untrusted proxy -> forged headers ignored
  assert.equal(
    resolveClientIp(
      {
        socket: { remoteAddress: '198.51.100.9' },
        headers: { 'x-forwarded-for': '203.0.113.50', 'x-forwarded-proto': 'https' },
      },
      singleProxy,
    ),
    '198.51.100.9',
  );
  assert.equal(
    resolveRequestProtocol(
      {
        socket: { remoteAddress: '198.51.100.9' },
        headers: { 'x-forwarded-proto': 'https' },
      },
      singleProxy,
    ),
    'http',
  );

  // 4. Spoofed client IP prepended before trusted proxy -> rightmost untrusted wins
  assert.equal(
    resolveClientIp(
      {
        socket: { remoteAddress: '172.28.0.2' },
        headers: { 'x-forwarded-for': ['1.2.3.4', '203.0.113.77'] },
      },
      singleProxy,
    ),
    '203.0.113.77',
  );

  // 5. Invalid forwarding-header format -> stops safely at last trusted boundary
  assert.equal(
    resolveClientIp(
      {
        socket: { remoteAddress: '172.28.0.2' },
        headers: { 'x-forwarded-for': '203.0.113.77, garbage-header' },
      },
      singleProxy,
    ),
    '172.28.0.2',
  );
  assert.equal(
    resolveRequestProtocol(
      {
        socket: { remoteAddress: '172.28.0.2' },
        headers: { 'x-forwarded-proto': 'javascript' },
      },
      singleProxy,
    ),
    'http',
  );

  // 6. Multi-hop trusted chain: Client -> Proxy1 (10.0.0.5) -> Proxy2 (172.28.0.2) -> Backend
  assert.equal(
    resolveClientIp(
      {
        socket: { remoteAddress: '172.28.0.2' },
        headers: { 'x-forwarded-for': '9.9.9.9, 203.0.113.88, 10.0.0.5' },
      },
      multiHop,
    ),
    '203.0.113.88',
  );
  assert.equal(isTrustedProxyIp('::1', multiHop), true);
  assert.equal(isTrustedProxyIp('2001:db8::1', multiHop), false);
});

test('Slice B (Hardening): narrowed staging proxy trust boundary trusts only Nginx/Dashboard /32s and rejects untrusted peers on the same subnet', () => {
  const repoRoot = resolve(__dirname, '../../..');
  const envStaging = readFileSync(resolve(repoRoot, '.env.staging.example'), 'utf8');
  const composeStaging = readFileSync(resolve(repoRoot, 'compose.staging.yml'), 'utf8');

  const trustedLine = envStaging.match(/^TRUSTED_PROXIES=(.+)$/m);
  assert(trustedLine, 'Expected TRUSTED_PROXIES in .env.staging.example');
  assert.equal(trustedLine[1].trim(), '172.28.0.10/32,172.28.0.20/32');
  assert.equal(composeStaging.includes('TRUSTED_PROXIES: ${TRUSTED_PROXIES:-172.28.0.10/32,172.28.0.20/32}'), true);
  assert.equal(composeStaging.includes('172.28.0.0/24') && !composeStaging.includes('TRUSTED_PROXIES: ${TRUSTED_PROXIES:-172.28.0.0/24}'), true);
  assert.equal(composeStaging.includes('ip_range: 172.28.0.128/25'), true);

  const stagingRules = parseTrustedProxies(trustedLine[1].trim());
  assert.equal(stagingRules.length, 2);
  assert(stagingRules.every((rule) => rule.family === 4 && rule.prefix === 32));

  // Authorized static staging proxy peers (Nginx 172.28.0.10 & Dashboard BFF 172.28.0.20)
  assert.equal(isTrustedProxyIp('172.28.0.10', stagingRules), true);
  assert.equal(isTrustedProxyIp('::ffff:172.28.0.10', stagingRules), true);
  assert.equal(isTrustedProxyIp('172.28.0.20', stagingRules), true);
  assert.equal(isTrustedProxyIp('::ffff:172.28.0.20', stagingRules), true);

  // Untrusted containers on the SAME 172.28.0.0/24 staging_internal subnet MUST NOT be trusted
  for (const untrustedPeer of [
    '172.28.0.1',
    '172.28.0.2',
    '172.28.0.11',
    '172.28.0.19',
    '172.28.0.128',
    '172.28.0.129',
    '::ffff:172.28.0.129',
    '172.28.0.254',
  ]) {
    assert.equal(
      isTrustedProxyIp(untrustedPeer, stagingRules),
      false,
      `Untrusted container peer ${untrustedPeer} on staging_internal must NOT be trusted`,
    );
    assert.equal(
      resolveClientIp(
        {
          socket: { remoteAddress: untrustedPeer },
          headers: {
            'x-forwarded-for': '203.0.113.99',
            'x-forwarded-proto': 'https',
          },
        },
        stagingRules,
      ),
      untrustedPeer.replace(/^::ffff:/, ''),
    );
    assert.equal(
      resolveRequestProtocol(
        {
          socket: { remoteAddress: untrustedPeer },
          headers: { 'x-forwarded-proto': 'https' },
        },
        stagingRules,
      ),
      'http',
    );
  }

  // Direct API request via Nginx (172.28.0.10) resolves real client IP & https proto
  assert.equal(
    resolveClientIp(
      {
        socket: { remoteAddress: '::ffff:172.28.0.10' },
        headers: { 'x-forwarded-for': '198.51.100.44' },
      },
      stagingRules,
    ),
    '198.51.100.44',
  );
  assert.equal(
    resolveRequestProtocol(
      {
        socket: { remoteAddress: '::ffff:172.28.0.10' },
        headers: { 'x-forwarded-proto': 'https' },
      },
      stagingRules,
    ),
    'https',
  );

  // Multi-hop Dashboard BFF chain: Client (198.51.100.44) -> Nginx (172.28.0.10) -> Dashboard (172.28.0.20) -> Backend
  assert.equal(
    resolveClientIp(
      {
        socket: { remoteAddress: '172.28.0.20' },
        headers: { 'x-forwarded-for': '1.2.3.4, 198.51.100.44, 172.28.0.10' },
      },
      stagingRules,
    ),
    '198.51.100.44',
  );
});

test('Slice C: StudioThrottlerGuard tracks authenticated JWT userId, ignores client actor headers, enforces narrowed proxy trust, and enforces IP buckets on public auth routes', async () => {
  const cfg = loadConfig({
    ...baseDev,
    TRUSTED_PROXIES: '172.28.0.10/32,172.28.0.20/32',
  });
  const fakeSessions = {
    parseAccess(header) {
      if (header === 'Bearer valid-user-a') {
        return {
          userId: '11111111-1111-4111-8111-111111111111',
          sessionId: '22222222-2222-4222-8222-222222222222',
          expiresAt: Date.now() + 300_000,
        };
      }
      throw new Error('UNAUTHENTICATED');
    },
  };
  const guard = new StudioThrottlerGuard(
    [{ ttl: 60_000, limit: 120 }],
    {},
    {},
    fakeSessions,
    cfg,
  );

  // Authenticated request behind trusted Nginx proxy -> user bucket
  assert.equal(
    await guard.getTracker({
      originalUrl: '/api/v1/me',
      socket: { remoteAddress: '172.28.0.10' },
      headers: {
        authorization: 'Bearer valid-user-a',
        'x-forwarded-for': '203.0.113.42',
        'x-studio-actor': '99999999-9999-4999-8999-999999999999',
      },
    }),
    'user:11111111-1111-4111-8111-111111111111',
  );

  // Forged JWT + forged X-Studio-Actor via trusted Dashboard BFF -> IP bucket from X-Forwarded-For
  assert.equal(
    await guard.getTracker({
      originalUrl: '/api/v1/me',
      socket: { remoteAddress: '172.28.0.20' },
      headers: {
        authorization: 'Bearer forged-token',
        'x-forwarded-for': '203.0.113.42',
        'x-studio-actor': '11111111-1111-4111-8111-111111111111',
      },
    }),
    'ip:203.0.113.42',
  );

  // Public auth/login endpoint via trusted Nginx -> IP bucket from X-Forwarded-For
  assert.equal(
    await guard.getTracker({
      originalUrl: '/api/v1/auth/login',
      socket: { remoteAddress: '172.28.0.10' },
      headers: {
        authorization: 'Bearer valid-user-a',
        'x-forwarded-for': '203.0.113.42',
      },
    }),
    'ip:203.0.113.42',
  );

  // Untrusted sibling container on same 172.28.0.0/24 subnet cannot spoof X-Forwarded-For
  assert.equal(
    await guard.getTracker({
      originalUrl: '/api/v1/auth/login',
      socket: { remoteAddress: '172.28.0.129' },
      headers: {
        'x-forwarded-for': '203.0.113.42',
      },
    }),
    'ip:172.28.0.129',
  );
  assert.equal(
    await guard.getTracker({
      originalUrl: '/api/v1/auth/request-password-reset',
      socket: { remoteAddress: '198.51.100.5' },
      headers: {
        authorization: 'Bearer valid-user-a',
        'x-forwarded-for': '203.0.113.42',
      },
    }),
    'ip:198.51.100.5',
  );
});

test('Slice E: staging bootstrap positively verifies target staging DB and refuses production, mismatches, malformed URLs, unauthorized runs, real domains, and weak credentials without leaking secrets', () => {
  const secretDbPass = 'UltraSecretDbPass_9f3c7e2a';
  const adminPassword = 'K9!vX2#mQ7@pL4$zR8&nW3';
  const validBootstrapEnv = {
    NODE_ENV: 'staging',
    APP_ENV: 'staging',
    STAGING_BOOTSTRAP_ENABLED: 'true',
    STAGING_BOOTSTRAP_EXPECTED_DB: 'strength_studio_staging',
    MIGRATION_DATABASE_URL: `postgresql://postgres:${secretDbPass}@postgres:5432/strength_studio_staging?schema=public`,
    STAGING_BOOTSTRAP_ADMIN_EMAIL: 'admin.qa@staging.local',
    STAGING_BOOTSTRAP_ADMIN_PASSWORD: adminPassword,
  };

  // Helper proving errors never leak DB passwords, connection URLs, or admin passwords
  function assertRejectsSafely(envOverride, pattern) {
    assert.throws(
      () => parseStagingBootstrapConfig({ ...validBootstrapEnv, ...envOverride }),
      (err) => {
        assert(err instanceof Error);
        assert.match(err.message, pattern);
        assert.equal(err.message.includes(secretDbPass), false, 'Error leaked DB password');
        assert.equal(err.message.includes('postgresql://'), false, 'Error leaked full DB URL');
        assert.equal(err.message.includes(adminPassword), false, 'Error leaked admin password');
        return true;
      },
    );
  }

  const parsed = parseStagingBootstrapConfig(validBootstrapEnv);
  assert.equal(parsed.expectedDatabaseName, 'strength_studio_staging');
  assert.equal(parsed.adminEmail, 'admin.qa@staging.local');
  assert.equal(parsed.syntheticDomain, 'staging.local');

  // Environment & explicit gate checks
  assertRejectsSafely({ NODE_ENV: 'production' }, /forbidden in production/);
  assertRejectsSafely({ APP_ENV: 'production' }, /forbidden in production/);
  assertRejectsSafely({ APP_ENV: 'development' }, /requires APP_ENV=staging/);
  assertRejectsSafely({ APP_ENV: 'test' }, /requires APP_ENV=staging/);
  assertRejectsSafely({ APP_ENV: '' }, /requires APP_ENV=staging/);
  assertRejectsSafely({ NODE_ENV: 'development' }, /NODE_ENV is not staging/);
  assertRejectsSafely({ NODE_ENV: 'test' }, /NODE_ENV is not staging/);
  assertRejectsSafely({ STAGING_BOOTSTRAP_ENABLED: 'false' }, /explicit authorization/);
  assertRejectsSafely({ STAGING_BOOTSTRAP_ENABLED: undefined }, /explicit authorization/);

  // Missing expected staging DB configuration fails closed
  assertRejectsSafely(
    { STAGING_BOOTSTRAP_EXPECTED_DB: undefined },
    /STAGING_BOOTSTRAP_EXPECTED_DB must explicitly name/,
  );
  assertRejectsSafely(
    { STAGING_BOOTSTRAP_EXPECTED_DB: '   ' },
    /STAGING_BOOTSTRAP_EXPECTED_DB must explicitly name/,
  );

  // Target DB mismatch fails closed even if both look like staging DBs
  assertRejectsSafely(
    {
      STAGING_BOOTSTRAP_EXPECTED_DB: 'strength_studio_staging',
      MIGRATION_DATABASE_URL: `postgresql://postgres:${secretDbPass}@postgres:5432/other_staging_db`,
    },
    /does not match STAGING_BOOTSTRAP_EXPECTED_DB/,
  );

  // Production / live / non-staging DB targets rejected on both expected & actual URL
  assertRejectsSafely(
    {
      STAGING_BOOTSTRAP_EXPECTED_DB: 'strength_studio_prod',
      MIGRATION_DATABASE_URL: `postgresql://postgres:${secretDbPass}@db.internal:5432/strength_studio_prod`,
    },
    /production-like database names/,
  );
  assertRejectsSafely(
    {
      STAGING_BOOTSTRAP_EXPECTED_DB: 'strength_studio_production',
      MIGRATION_DATABASE_URL: `postgresql://postgres:${secretDbPass}@db.internal:5432/strength_studio_production`,
    },
    /production-like database names/,
  );
  assertRejectsSafely(
    {
      STAGING_BOOTSTRAP_EXPECTED_DB: 'strength_studio_staging_prod',
      MIGRATION_DATABASE_URL: `postgresql://postgres:${secretDbPass}@db.internal:5432/strength_studio_staging_prod`,
    },
    /production-like database names/,
  );
  assertRejectsSafely(
    {
      STAGING_BOOTSTRAP_EXPECTED_DB: 'strength_studio_live',
      MIGRATION_DATABASE_URL: `postgresql://postgres:${secretDbPass}@db.internal:5432/strength_studio_live`,
    },
    /production-like database names/,
  );
  assertRejectsSafely(
    {
      STAGING_BOOTSTRAP_EXPECTED_DB: 'strength_studio',
      MIGRATION_DATABASE_URL: `postgresql://postgres:${secretDbPass}@db.internal:5432/strength_studio`,
    },
    /explicitly identify a staging database/,
  );

  // Malformed database URLs rejected safely without leaking credentials
  for (const badUrl of [
    '',
    'not-a-valid-url',
    `http://postgres:${secretDbPass}@postgres:5432/strength_studio_staging`,
    'postgresql:///strength_studio_staging',
    `postgresql://postgres:${secretDbPass}@postgres:5432/`,
    `postgresql://postgres:${secretDbPass}@postgres:5432/strength_studio_staging/extra`,
    `postgresql://postgres:${secretDbPass}@postgres:5432/%E0%A4%A`,
  ]) {
    assertRejectsSafely(
      { MIGRATION_DATABASE_URL: badUrl },
      /MIGRATION_DATABASE_URL/,
    );
  }

  // Domain & password safeguards remain intact
  assertRejectsSafely(
    { STAGING_BOOTSTRAP_ADMIN_EMAIL: 'real.owner@gmail.com' },
    /allowlisted non-production domain/,
  );
  assertRejectsSafely(
    { STAGING_BOOTSTRAP_ADMIN_PASSWORD: 'short' },
    /16 and 256/,
  );
  assertRejectsSafely(
    { STAGING_BOOTSTRAP_ADMIN_PASSWORD: 'MyPassword1234567890!' },
    /predictable weak sequences/,
  );

  // Error sanitizer redacts any embedded PostgreSQL URI before stderr logging
  const sanitized = sanitizeBootstrapErrorMessage(
    new Error(`Connection failed for postgresql://postgres:${secretDbPass}@postgres:5432/strength_studio_staging?schema=public`),
  );
  assert.equal(sanitized.includes(secretDbPass), false);
  assert.equal(sanitized.includes('postgresql://'), false);
  assert.match(sanitized, /\[REDACTED_DATABASE_URL\]/);
});
