const { test } = require('node:test');
const assert = require('node:assert/strict');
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

  // Valid isolated staging configuration succeeds with explicit proxy trust
  const stagingCfg = loadConfig({
    ...baseDev,
    APP_ENV: 'staging',
    DASHBOARD_ORIGIN: 'https://staging.example.invalid',
    ONBOARDING_DELIVERY_KEY: deliveryKey,
    TRUSTED_PROXIES: '127.0.0.1/32,172.28.0.0/24,::1/128',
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

test('Slice C: StudioThrottlerGuard tracks authenticated JWT userId, ignores client actor headers, and enforces IP buckets on public auth routes', async () => {
  const cfg = loadConfig({
    ...baseDev,
    TRUSTED_PROXIES: '172.28.0.0/24',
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

  // Authenticated request behind shared proxy -> user bucket
  assert.equal(
    await guard.getTracker({
      originalUrl: '/api/v1/me',
      socket: { remoteAddress: '172.28.0.2' },
      headers: {
        authorization: 'Bearer valid-user-a',
        'x-forwarded-for': '203.0.113.42',
        'x-studio-actor': '99999999-9999-4999-8999-999999999999',
      },
    }),
    'user:11111111-1111-4111-8111-111111111111',
  );

  // Forged JWT + forged X-Studio-Actor -> IP bucket only
  assert.equal(
    await guard.getTracker({
      originalUrl: '/api/v1/me',
      socket: { remoteAddress: '172.28.0.2' },
      headers: {
        authorization: 'Bearer forged-token',
        'x-forwarded-for': '203.0.113.42',
        'x-studio-actor': '11111111-1111-4111-8111-111111111111',
      },
    }),
    'ip:203.0.113.42',
  );

  // Public auth/login endpoint ALWAYS uses IP bucket even when valid Bearer token is attached
  assert.equal(
    await guard.getTracker({
      originalUrl: '/api/v1/auth/login',
      socket: { remoteAddress: '172.28.0.2' },
      headers: {
        authorization: 'Bearer valid-user-a',
        'x-forwarded-for': '203.0.113.42',
      },
    }),
    'ip:203.0.113.42',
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

test('Slice E: staging bootstrap refuses production, unauthorized runs, production DB names, real domains, and weak credentials', () => {
  const validBootstrapEnv = {
    NODE_ENV: 'staging',
    APP_ENV: 'staging',
    STAGING_BOOTSTRAP_ENABLED: 'true',
    MIGRATION_DATABASE_URL:
      'postgresql://postgres:secret@postgres:5432/strength_studio_staging',
    STAGING_BOOTSTRAP_ADMIN_EMAIL: 'admin.qa@staging.local',
    STAGING_BOOTSTRAP_ADMIN_PASSWORD: 'K9!vX2#mQ7@pL4$zR8&nW3',
  };

  const parsed = parseStagingBootstrapConfig(validBootstrapEnv);
  assert.equal(parsed.adminEmail, 'admin.qa@staging.local');
  assert.equal(parsed.syntheticDomain, 'staging.local');

  assert.throws(
    () =>
      parseStagingBootstrapConfig({
        ...validBootstrapEnv,
        NODE_ENV: 'production',
      }),
    /forbidden in production/,
  );
  assert.throws(
    () =>
      parseStagingBootstrapConfig({
        ...validBootstrapEnv,
        APP_ENV: 'production',
      }),
    /forbidden in production/,
  );
  assert.throws(
    () =>
      parseStagingBootstrapConfig({
        ...validBootstrapEnv,
        APP_ENV: 'development',
      }),
    /requires APP_ENV=staging/,
  );
  assert.throws(
    () =>
      parseStagingBootstrapConfig({
        ...validBootstrapEnv,
        STAGING_BOOTSTRAP_ENABLED: 'false',
      }),
    /explicit authorization/,
  );
  assert.throws(
    () =>
      parseStagingBootstrapConfig({
        ...validBootstrapEnv,
        MIGRATION_DATABASE_URL:
          'postgresql://postgres:secret@db.internal:5432/strength_studio_prod',
      }),
    /production-like names/,
  );
  assert.throws(
    () =>
      parseStagingBootstrapConfig({
        ...validBootstrapEnv,
        STAGING_BOOTSTRAP_ADMIN_EMAIL: 'real.owner@gmail.com',
      }),
    /allowlisted non-production domain/,
  );
  assert.throws(
    () =>
      parseStagingBootstrapConfig({
        ...validBootstrapEnv,
        STAGING_BOOTSTRAP_ADMIN_PASSWORD: 'short',
      }),
    /16 and 256/,
  );
  assert.throws(
    () =>
      parseStagingBootstrapConfig({
        ...validBootstrapEnv,
        STAGING_BOOTSTRAP_ADMIN_PASSWORD: 'MyPassword1234567890!',
      }),
    /predictable weak sequences/,
  );
});
