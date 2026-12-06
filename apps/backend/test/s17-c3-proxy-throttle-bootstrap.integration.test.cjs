const { before, after, afterEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { startApp } = require('../dist/app.js');
const { loadConfig } = require('../dist/platform/config.js');
const { Sessions } = require('../dist/identity/session.service.js');
const { hashPassword } = require('../dist/identity/password.js');
const {
  parseStagingBootstrapConfig,
  runStagingBootstrap,
} = require('../dist/staging-bootstrap.js');

const dbName = 'studio_s17_c3_staging_test_' + randomBytes(6).toString('hex');
const password = 'c3 synthetic staging passphrase!';
const deliveryKeyHex = randomBytes(32).toString('hex');

let owner, db, urls, syntheticUsers, activeApp;

before(async () => {
  const api = new URL(process.env.DATABASE_URL);
  const migration = new URL(process.env.MIGRATION_DATABASE_URL);
  for (const u of [api, migration]) {
    assert(['127.0.0.1', 'localhost'].includes(u.hostname));
    assert.equal(u.pathname, '/strength_studio');
  }
  assert.equal(api.host, migration.host);
  assert.equal(api.username, 'studio_api');

  const control = new URL(migration);
  control.pathname = '/postgres';
  owner = new PrismaClient({ datasourceUrl: control.href });
  await owner.$executeRawUnsafe(
    `CREATE DATABASE "${dbName}" TEMPLATE "strength_studio"`,
  );
  api.pathname = migration.pathname = '/' + dbName;
  urls = { api, migration };
  require('./migrate-clone.cjs')(api, migration);

  db = new PrismaClient({ datasourceUrl: migration.href });
  const passwordHash = await hashPassword(password);
  syntheticUsers = [];
  for (let i = 1; i <= 5; i++) {
    const user = await db.user.create({
      data: {
        role: 'ADMIN',
        accountState: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash,
        normalizedEmail: `c3-user-${i}-${randomUUID()}@staging.example`,
      },
    });
    syntheticUsers.push(user);
  }
});

afterEach(async () => {
  if (activeApp) {
    await activeApp.close();
    activeApp = null;
  }
});

after(async () => {
  await db?.$disconnect();
  if (owner) {
    await owner.$executeRawUnsafe(`DROP DATABASE "${dbName}" WITH (FORCE)`);
  }
  await owner?.$disconnect();
});

function stagingEnv(extra = {}) {
  return {
    ...process.env,
    NODE_ENV: 'staging',
    APP_ENV: 'staging',
    DATABASE_URL: urls.api.href,
    DASHBOARD_ORIGIN: 'https://staging.strength-studio.invalid',
    ONBOARDING_DELIVERY_KEY: deliveryKeyHex,
    TRUSTED_PROXIES: '127.0.0.1/32,::1/128',
    ...extra,
  };
}

test('Slice C: five concurrent authenticated users behind a shared trusted proxy have isolated rate-limit buckets while anonymous login protection holds', async () => {
  const cfg = { ...loadConfig(stagingEnv()), host: '127.0.0.1', port: 0 };
  activeApp = await startApp(cfg);
  const base = (await activeApp.getUrl()) + '/api/v1';

  const sessions = activeApp.get(Sessions);
  const tokens = [];
  for (const user of syntheticUsers) {
    const pair = await sessions.login(user.normalizedEmail, password);
    tokens.push(pair.accessToken);
  }

  const sharedClientIp = '203.0.113.42';

  // Verify security headers on API response
  const headerCheck = await fetch(`${base}/me`, {
    headers: {
      Authorization: `Bearer ${tokens[0]}`,
      'X-Forwarded-For': sharedClientIp,
      'X-Forwarded-Proto': 'https',
    },
  });
  assert.equal(headerCheck.status, 200);
  assert.equal(headerCheck.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headerCheck.headers.get('x-frame-options'), 'DENY');
  assert.equal(headerCheck.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(headerCheck.headers.get('cache-control'), 'no-store');
  assert.match(headerCheck.headers.get('strict-transport-security') ?? '', /max-age=31536000/);
  assert.match(headerCheck.headers.get('permissions-policy') ?? '', /camera=\(\)/);
  assert.equal(headerCheck.headers.get('x-powered-by'), null);

  // User 1 exhausts the remaining 119 requests of the 120 req/60s bucket, plus 2 extra -> 429
  let user1RateLimited = 0;
  for (let i = 0; i < 122; i++) {
    const res = await fetch(`${base}/me`, {
      headers: {
        Authorization: `Bearer ${tokens[0]}`,
        'X-Forwarded-For': sharedClientIp,
      },
    });
    if (res.status === 429) user1RateLimited++;
  }
  assert(
    user1RateLimited >= 2,
    `Expected user 1 to be rate-limited after exhausting 120 req/60s, got ${user1RateLimited}`,
  );

  // Users 2..5 sharing the EXACT SAME proxy & external IP MUST remain completely unblocked concurrently
  const otherResults = await Promise.all(
    tokens.slice(1).map((token) =>
      fetch(`${base}/me`, {
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Forwarded-For': sharedClientIp,
        },
      }),
    ),
  );
  for (let i = 0; i < otherResults.length; i++) {
    assert.equal(
      otherResults[i].status,
      200,
      `User ${i + 2} should not be blocked by User 1 exhausting their bucket`,
    );
  }

  // Forged X-Studio-Actor or forged Bearer JWT cannot impersonate User 2's bucket
  const forged = await fetch(`${base}/me`, {
    headers: {
      Authorization: 'Bearer forged.jwt.payload',
      'X-Studio-Actor': syntheticUsers[1].id,
      'X-Forwarded-For': sharedClientIp,
    },
  });
  assert.equal(forged.status, 401);

  // Login endpoint remains IP-throttled (12/60s) even when attaching a valid Bearer token
  let loginThrottled = 0;
  for (let i = 0; i < 14; i++) {
    const res = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokens[1]}`,
        'X-Forwarded-For': '203.0.113.55',
      },
      body: JSON.stringify({
        email: 'nobody@staging.example',
        password: 'wrong passphrase',
      }),
    });
    if (res.status === 429) loginThrottled++;
  }
  assert(
    loginThrottled >= 2,
    `Expected login endpoint to enforce 12/60s IP limit even with Bearer token, got ${loginThrottled}`,
  );

  // Distinct external IP behind trusted proxy is NOT blocked by 203.0.113.55's login limit
  const distinctLogin = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': '203.0.113.99',
    },
    body: JSON.stringify({
      email: syntheticUsers[2].normalizedEmail,
      password,
    }),
  });
  assert.equal(distinctLogin.status, 200);
});

test('Slice B: untrusted backend ignores spoofed X-Forwarded-For so login throttle cannot be bypassed by rotating headers', async () => {
  const cfg = {
    ...loadConfig(stagingEnv({ TRUSTED_PROXIES: '' })),
    host: '127.0.0.1',
    port: 0,
  };
  activeApp = await startApp(cfg);
  const base = (await activeApp.getUrl()) + '/api/v1';

  let throttled = 0;
  for (let i = 0; i < 14; i++) {
    const res = await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Attacker tries rotating X-Forwarded-For on every attempt
        'X-Forwarded-For': `198.51.100.${i + 1}`,
      },
      body: JSON.stringify({
        email: 'nobody@staging.example',
        password: 'wrong passphrase',
      }),
    });
    if (res.status === 429) throttled++;
  }
  assert(
    throttled >= 2,
    `Untrusted proxy config must ignore spoofed X-Forwarded-For rotation; got ${throttled} 429s`,
  );
});

test('Slice E: staging bootstrap positively verifies live target DB, rejects mismatch before writes, and creates synthetic state idempotently without leaking credentials', async () => {
  const adminEmail = `bootstrap-admin-${randomUUID()}@staging.local`;
  const adminPassword = 'V7!kP9#qM2@tR5$xN8&wB4';

  // Mismatched expectedDatabaseName fails closed before performing any DB writes
  await assert.rejects(
    () =>
      runStagingBootstrap({
        migrationDatabaseUrl: urls.migration.href,
        expectedDatabaseName: 'different_staging_db',
        adminEmail,
        adminPassword,
        syntheticDomain: 'staging.local',
      }),
    /does not match STAGING_BOOTSTRAP_EXPECTED_DB/,
  );
  assert.equal(
    await db.user.count({ where: { normalizedEmail: adminEmail } }),
    0,
  );

  const options = parseStagingBootstrapConfig({
    NODE_ENV: 'staging',
    APP_ENV: 'staging',
    STAGING_BOOTSTRAP_ENABLED: 'true',
    STAGING_BOOTSTRAP_EXPECTED_DB: dbName,
    MIGRATION_DATABASE_URL: urls.migration.href,
    STAGING_BOOTSTRAP_ADMIN_EMAIL: adminEmail,
    STAGING_BOOTSTRAP_ADMIN_PASSWORD: adminPassword,
    STAGING_BOOTSTRAP_SYNTHETIC_DOMAIN: 'staging.local',
  });

  const first = await runStagingBootstrap(options);
  assert.equal(first.adminCreated, true);
  assert.equal(first.syntheticAccountsCreated, 3);
  assert.equal(first.catalogCreated, true);
  assert.equal(first.sessionCreated, true);
  assert.equal(first.assignmentCreated, true);
  assert.equal(first.idempotentReplay, false);
  assert.equal(JSON.stringify(first).includes(adminPassword), false);

  // Second run is a clean idempotent no-op
  const second = await runStagingBootstrap(options);
  assert.equal(second.adminCreated, false);
  assert.equal(second.syntheticAccountsCreated, 0);
  assert.equal(second.catalogCreated, false);
  assert.equal(second.sessionCreated, false);
  assert.equal(second.assignmentCreated, false);
  assert.equal(second.idempotentReplay, true);

  assert.equal(
    await db.package.count({ where: { code: 'STAGING-PACK-10' } }),
    1,
  );
  assert.equal(
    await db.sessionType.count({ where: { code: 'STAGING-STRENGTH-GROUP' } }),
    1,
  );

  // Bootstrapped Admin authenticates cleanly through the live staging API
  const cfg = { ...loadConfig(stagingEnv()), host: '127.0.0.1', port: 0 };
  activeApp = await startApp(cfg);
  const base = (await activeApp.getUrl()) + '/api/v1';
  const login = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  assert.equal(login.status, 200);
  const pair = await login.json();
  assert(pair.accessToken);
});
