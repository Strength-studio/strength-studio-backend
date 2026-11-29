const { before, beforeEach, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { createServer } = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { resolve } = require('node:path');
const { writeFile } = require('node:fs/promises');
const { setTimeout: delay } = require('node:timers/promises');
const { PrismaClient } = require('../../backend/node_modules/@prisma/client');
const { startApp } = require('../../backend/dist/app.js');
const { loadConfig } = require('../../backend/dist/platform/config.js');
const {
  ThrottlerStorage,
} = require('../../backend/node_modules/@nestjs/throttler');
const { Sessions } = require('../../backend/dist/identity/session.service.js');
const {
  RecoveryDeliveryService,
} = require('../../backend/dist/accounts/recovery-delivery.service.js');
const { hashPassword } = require('../../backend/dist/identity/password.js');
const {
  OnboardingDeliveryService,
  FakeVerificationTransport,
} = require('../../backend/dist/onboarding/delivery.service.js');
const { withChrome } = require('./chrome.cjs');
const dbName = 'studio_m1_dashboard_' + randomBytes(6).toString('hex'),
  password = 'dashboard onboarding passphrase';
let control,
  db,
  app,
  dashboard,
  origin,
  adminId,
  staffId,
  created = false,
  upstreamRequests = 0;
const browserTest = { skip: !process.env.STUDIO_TEST_CHROME, timeout: 60000 };
before(async () => {
  const api = new URL(process.env.DATABASE_URL),
    owner = new URL(process.env.MIGRATION_DATABASE_URL);
  for (const url of [api, owner]) {
    assert(['127.0.0.1', 'localhost'].includes(url.hostname));
    assert.equal(url.pathname, '/strength_studio');
  }
  assert.equal(api.host, owner.host);
  assert.equal(api.username, 'studio_api');
  const c = new URL(owner);
  c.pathname = '/postgres';
  control = new PrismaClient({ datasourceUrl: c.href });
  await control.$executeRawUnsafe(
    `CREATE DATABASE "${dbName}" TEMPLATE "strength_studio"`,
  );
  created = true;
  owner.pathname = api.pathname = '/' + dbName;
  require('../../backend/test/migrate-clone.cjs')(api, owner);
  db = new PrismaClient({ datasourceUrl: owner.href });
  const hash = await hashPassword(password);
  const admin = await db.user.create({
    data: {
      normalizedEmail: 'admin@s2a-dashboard.example',
      role: 'ADMIN',
      accountState: 'ACTIVE',
      emailVerifiedAt: new Date(),
      passwordHash: hash,
    },
  });
  adminId = admin.id;
  const staff = await db.user.create({
    data: {
      normalizedEmail: 'staff@s2a-dashboard.example',
      role: 'STAFF',
      accountState: 'ACTIVE',
      emailVerifiedAt: new Date(),
      passwordHash: hash,
    },
  });
  staffId = staff.id;
  await db.staffGrant.create({
    data: {
      staffUserId: staffId,
      changedById: adminId,
      permission: 'CLIENT_MANAGE',
    },
  });
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  await new Promise((r) => server.close(r));
  origin = 'http://127.0.0.1:' + port;
  app = await startApp({
    ...loadConfig({
      ...process.env,
      DATABASE_URL: api.href,
      DASHBOARD_ORIGIN: origin,
    }),
    host: '127.0.0.1',
    port: 0,
    onboardingKey: randomBytes(32),
  });
  app.getHttpServer().on('request', () => {
    upstreamRequests++;
  });
  dashboard = spawn(
    process.execPath,
    [
      resolve(__dirname, '../node_modules/next/dist/bin/next'),
      'start',
      '--hostname',
      '127.0.0.1',
      '--port',
      String(port),
    ],
    {
      cwd: resolve(__dirname, '..'),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
        DASHBOARD_ORIGIN: origin,
        API_BASE_URL: await app.getUrl(),
        DASHBOARD_CSRF_KEY: randomBytes(32).toString('hex'),
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  );
  let errors = '';
  dashboard.stderr.on('data', (b) => {
    errors += b;
  });
  for (let i = 0; i < 100; i++) {
    if ((await fetch(origin).catch(() => null))?.ok) return;
    await delay(100);
  }
  throw new Error('Dashboard failed to start: ' + errors);
});
// Keep independent cases from inheriting shared HTTP counters or expired fixtures.
// Production limits remain enabled and unchanged within each test.
beforeEach(() => {
  const storage = app.get(ThrottlerStorage);
  storage.onApplicationShutdown();
  storage.storage.clear();
  signed.clear();
});
after(async () => {
  if (dashboard && dashboard.exitCode === null) {
    const exit = once(dashboard, 'exit');
    dashboard.kill('SIGTERM');
    await exit;
  }
  await app?.close();
  await db?.$disconnect();
  if (created)
    await control.$executeRawUnsafe(`DROP DATABASE "${dbName}" WITH (FORCE)`);
  await control?.$disconnect();
});
function merge(jar, response) {
  for (const value of response.headers.getSetCookie()) {
    const [pair] = value.split(';');
    const at = pair.indexOf('=');
    jar.set(pair.slice(0, at), pair.slice(at + 1));
  }
}
const cookie = (jar) => [...jar].map(([k, v]) => k + '=' + v).join('; ');
async function call(path, body, jar = new Map(), extra = {}, method = 'POST') {
  const response = await fetch(origin + path, {
    method,
    headers: {
      cookie: cookie(jar),
      origin,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...extra,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  merge(jar, response);
  const result = response.status === 204 ? null : await response.json();
  return { response, result };
}
const signed = new Map();
async function login(role) {
  if (!signed.has(role)) {
    const jar = new Map();
    const r = await call(
      '/api/session/login',
      { email: role + '@s2a-dashboard.example', password },
      jar,
    );
    assert.equal(r.response.status, 200);
    signed.set(role, jar);
  }
  return new Map(signed.get(role));
}
async function write(path, body, jar, extra = {}) {
  const csrf = await call('/api/session/csrf', undefined, jar, {}, 'GET');
  return call('/api/studio/v1/' + path, body, jar, {
    'X-CSRF-Token': csrf.result.csrfToken,
    'X-Studio-Actor': adminId,
    'Idempotency-Key': randomUUID(),
    ...extra,
  });
}
async function invite() {
  const jar = await login('admin'),
    email = randomUUID() + '@s2a-dashboard.example';
  const r = await write(
    'users/invite',
    { email, displayName: 'Dashboard Client' },
    jar,
  );
  assert.equal(r.response.status, 201, JSON.stringify(r.result));
  return { ...r.result, email, jar };
}
const proof = (url) =>
  new URLSearchParams(new URL(url).hash.slice(1)).get('token');
async function publicCall(action, body, jar) {
  const challenge = await call(
    '/api/onboarding/csrf',
    undefined,
    jar,
    {},
    'GET',
  );
  return call('/api/onboarding/' + action, body, jar, {
    'X-Onboarding-CSRF': challenge.result.csrfToken,
  });
}
async function field(browser, name, value) {
  await browser.evaluate(
    `(()=>{const e=document.querySelector('[name=${name}]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`,
  );
}
async function click(browser, text) {
  await browser.evaluate(
    `(()=>{const e=[...document.querySelectorAll('button')].find(e=>e.textContent===${JSON.stringify(text)});if(!e||e.disabled)throw new Error('Button unavailable');e.click();return true})()`,
  );
}

async function operations(path, body, jar, method = 'POST', extra = {}) {
  const csrf = await call('/api/session/csrf', undefined, jar, {}, 'GET');
  return call(
    '/api/studio/v1/' + path,
    body,
    jar,
    {
      'X-CSRF-Token': csrf.result.csrfToken,
      'X-Studio-Actor': adminId,
      'Idempotency-Key': randomUUID(),
      ...extra,
    },
    method,
  );
}
async function expect(status, result) {
  assert.equal(result.response.status, status, JSON.stringify(result.result));
  return result.result;
}
async function openRegistration(enabled) {
  const jar = await login('admin'),
    current = await expect(
      200,
      await call(
        '/api/studio/v1/studio-settings/onboarding',
        undefined,
        jar,
        {},
        'GET',
      ),
    );
  return expect(
    200,
    await operations(
      'studio-settings/onboarding',
      {
        expectedPolicyId: current.policyId,
        registrationEnabled: enabled,
        reason: 'Explicit rollout',
      },
      jar,
      'PUT',
    ),
  );
}
async function select(browser, selector, value) {
  await browser.evaluate(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`,
  );
}

test('M1 management relay rejects forged Origin, CSRF, actor, role, methods and query before mutation', async () => {
  const admin = await login('admin'),
    staff = await login('staff'),
    body = { email: randomUUID() + '@m1.example', displayName: 'Protected' };
  for (const extra of [
    { origin: 'https://untrusted.invalid' },
    { 'X-CSRF-Token': '' },
  ]) {
    const before = upstreamRequests;
    await expect(
      403,
      await operations('team/staff', body, admin, 'POST', extra),
    );
    assert.equal(upstreamRequests, before);
  }
  await expect(
    403,
    await operations('team/staff', body, admin, 'POST', {
      'X-Studio-Actor': staffId,
    }),
  );
  await expect(403, await operations('team/staff', body, staff));
  await expect(
    403,
    await call('/api/studio/v1/team', undefined, staff, {}, 'GET'),
  );
  await expect(
    400,
    await operations('team/staff', { ...body, role: 'ADMIN' }, admin),
  );
  const before = upstreamRequests;
  await expect(404, await operations('team/staff', body, admin, 'DELETE'));
  assert.equal(upstreamRequests, before);
  await expect(
    400,
    await call(
      '/api/studio/v1/team?extra=invalid',
      undefined,
      admin,
      {},
      'GET',
    ),
  );
  for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'])
    await expect(
      404,
      await call(
        '/api/studio/v1/team/unknown/operation',
        undefined,
        admin,
        {},
        method,
      ),
    );
  await expect(
    403,
    await call(
      '/api/onboarding/register',
      { email: 'bad@m1.example', displayName: 'CSRF denied' },
      new Map(),
    ),
  );
});

test(
  'M1 in Chrome Admin provisions Staff, manages explicit grants, edits profile, and conceals account-switch data',
  browserTest,
  async () => {
    const admin = await login('admin'),
      email = randomUUID() + '@m1.example';
    await withChrome(origin, 'Team operations', async (browser) => {
      for (const pair of cookie(admin).split('; '))
        await browser.setCookie(origin, pair);
      await browser.go('/team');
      await browser.until(
        `!!document.querySelector('.onboarding-admin [name=email]:enabled')`,
        'Staff invitation ready',
      );
      if (process.env.STUDIO_TEST_ARTIFACTS)
        await writeFile(
          resolve(process.env.STUDIO_TEST_ARTIFACTS, 'm1-team.png'),
          Buffer.from(await browser.screenshot(), 'base64'),
        );
      await field(browser, 'displayName', 'Chrome Staff');
      await field(browser, 'email', email);
      await click(browser, 'Create invitation');
      await browser.until(
        `!!document.querySelector('[aria-label="Manual setup link"] input')`,
        'Staff link disclosed',
      );
      const user = await db.user.findUniqueOrThrow({
        where: { normalizedEmail: email },
      });
      assert.equal(user.role, 'STAFF');
      assert.equal(
        await db.staffGrant.count({ where: { staffUserId: user.id } }),
        0,
      );
      await click(browser, 'Hide setup link');
      await click(browser, 'Refresh operations');
      await browser.until(
        `[...document.querySelectorAll('button')].some(b=>b.textContent==='Chrome Staff')`,
        'new Staff in directory',
      );
      await click(browser, 'Chrome Staff');
      await browser.until(
        `!!document.querySelector('fieldset')`,
        'Staff permission form',
      );
      await field(browser, 'displayName', 'Updated Chrome Staff');
      await browser.evaluate(
        `(()=>{const input=document.querySelector('[name=displayName]').closest('form').querySelector('[name=reason]');input.value='Correct Staff profile';input.dispatchEvent(new Event('input',{bubbles:true}));return true})()`,
      );
      await click(browser, 'Save profile');
      await browser.until(
        `[...document.querySelectorAll('button')].some(b=>b.textContent==='Updated Chrome Staff')`,
        'Team profile edit persisted',
      );
      assert.equal(
        (
          await db.staffProfile.findUniqueOrThrow({
            where: { userId: user.id },
          })
        ).displayName,
        'Updated Chrome Staff',
      );

      await browser.evaluate(
        `(()=>{const label=[...document.querySelectorAll('fieldset label')].find(l=>l.textContent==='client.manage');label.querySelector('input').click();return true})()`,
      );
      await browser.until(
        `!!document.querySelector('fieldset input:checked')`,
        'grant confirmed',
      );
      assert.equal(
        (
          await db.staffGrant.findMany({
            where: { staffUserId: user.id, revokedAt: null },
          })
        )[0].permission,
        'CLIENT_MANAGE',
      );
      await browser.until(
        `[...document.querySelectorAll('button')].some(b=>b.textContent==='Revoke onboarding'&&!b.disabled)`,
        'onboarding controls ready',
      );
      await click(browser, 'Revoke onboarding');
      await browser.evaluate(
        `(()=>{const input=document.querySelector('[aria-label="Confirm revoke"] [name=reason]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Stop unused Staff invitation');input.dispatchEvent(new Event('input',{bubbles:true}));return true})()`,
      );
      await click(browser, 'Confirm revoke');
      await browser.until(
        `document.body.innerText.includes('Onboarding revoked')`,
        'Team revocation has a successful empty response',
      );
      const staff = await login('staff');
      for (const pair of cookie(staff).split('; '))
        await browser.setCookie(origin, pair);
      await browser.evaluate(`window.dispatchEvent(new Event('focus'));true`);
      await browser.until(
        `document.body.innerText.includes('Access changed')`,
        'access cleared',
      );
      assert.equal(
        await browser.evaluate(
          `!!document.querySelector('fieldset')||!!document.querySelector('.onboarding-admin input')`,
        ),
        false,
      );
    });
  },
);

test(
  'M1 in Chrome self-registration follows policy, separate verification/password and authenticated Client profile',
  browserTest,
  async () => {
    await openRegistration(true);
    const email = randomUUID() + '@m1.example';
    await withChrome(origin, 'Registration', async (browser) => {
      await browser.go('/register');
      await browser.until(
        `!!document.querySelector('[name=email]:enabled')`,
        'registration form',
      );
      await field(browser, 'displayName', 'Chrome self-registered Client');
      await field(browser, 'email', email);
      await click(browser, 'Request registration');
      await browser.until(
        `document.body.innerText.includes('If registration is available')`,
        'generic registration acknowledgement',
      );
      const fake = new FakeVerificationTransport();
      await app.get(OnboardingDeliveryService).dispatch(fake, 100);
      const message = fake.messages.find((m) => m.to === email);
      assert(message);
      await openRegistration(false);
      await browser.go('/verify-email#token=' + proof(message.url));
      await browser.until(
        `!!document.querySelector('button:not(:disabled)')`,
        'email proof ready',
      );
      await click(browser, 'Verify email');
      await browser.until(
        `location.pathname==='/setup-password'&&!!document.querySelector('[name=password]:enabled')`,
        'password authorization',
      );
      await field(browser, 'password', password);
      await click(browser, 'Complete setup');
      await browser.until(
        `document.body.innerText.includes('Your account is active')`,
        'setup complete after closure',
      );
      await browser.go('/');
      await browser.until(
        `!!document.querySelector('[name=password]')`,
        'sign-in',
      );
      await field(browser, 'email', email);
      await field(browser, 'password', password);
      await click(browser, 'Sign in');
      await browser.until(
        `document.body.innerText.includes('You’re signed in')`,
        'Client signed in',
      );
      await browser.go('/profile');
      await browser.until(
        `document.body.innerText.includes('Chrome self-registered Client')`,
        'own Client profile',
      );
      assert.equal(
        (await db.user.findUniqueOrThrow({ where: { normalizedEmail: email } }))
          .accountState,
        'ACTIVE',
      );
    });
  },
);

test(
  'M1 in Chrome recovery strips bearer fragments, updates credentials and revokes sessions',
  browserTest,
  async () => {
    const email = randomUUID() + '@m1.example',
      nextPassword = 'new browser recovery passphrase';
    const user = await db.user.create({
      data: {
        normalizedEmail: email,
        role: 'CLIENT',
        accountState: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash: await hashPassword(password),
        client: { create: { displayName: 'Recovery Client' } },
      },
    });
    const old = await app.get(Sessions).login(email, password);
    await withChrome(origin, 'Recovery', async (browser) => {
      await browser.go('/recover');
      await browser.until(
        `!!document.querySelector('[name=email]:enabled')`,
        'recovery request',
      );
      await field(browser, 'email', email);
      await click(browser, 'Request recovery email');
      await browser.until(
        `document.body.innerText.includes('If this account is eligible')`,
        'generic recovery acknowledgement',
      );
      const fake = new FakeVerificationTransport();
      await app.get(RecoveryDeliveryService).dispatch(fake, 100);
      const message = fake.messages.find((m) => m.to === email);
      assert(message);
      const value = proof(message.url);
      await browser.go('/reset-password#token=' + value);
      await browser.until(
        `!!document.querySelector('[name=password]:enabled')`,
        'reset form',
      );
      assert.equal(await browser.evaluate(`location.hash`), '');
      assert.equal(
        await browser.evaluate(
          `JSON.stringify(history.state).includes(${JSON.stringify(value)})`,
        ),
        false,
      );
      await field(browser, 'password', nextPassword);
      await click(browser, 'Update password');
      await browser.until(
        `document.body.innerText.includes('Password updated')`,
        'credential updated',
      );
      const response = await fetch((await app.getUrl()) + '/api/v1/me', {
        headers: { Authorization: 'Bearer ' + old.accessToken },
      });
      assert.equal(response.status, 401);
      await app.get(Sessions).login(email, nextPassword);
      assert.equal(
        (await db.user.findUniqueOrThrow({ where: { id: user.id } }))
          .accountState,
        'ACTIVE',
      );
    });
  },
);

async function membershipFixture() {
  const suffix = randomBytes(6).toString('hex').toUpperCase(),
    now = new Date();
  const {
    riyadhDate,
  } = require('../../backend/dist/platform/riyadh-calendar.js');
  const from = new Date(riyadhDate(now) + 'T00:00:00Z'),
    through = new Date(+from + 13 * 86400000);
  const client = await db.user.create({
    data: {
      normalizedEmail: randomUUID() + '@m1.example',
      role: 'CLIENT',
      accountState: 'ACTIVE',
      emailVerifiedAt: now,
      passwordHash: await hashPassword(password),
      client: { create: { displayName: 'Chrome Lifecycle Client' } },
    },
  });
  const type = await db.sessionType.create({
    data: { code: 'M1-' + suffix, name: 'M1 service', mode: 'GROUP' },
  });
  const offer = await db.package.create({ data: { code: 'M1-' + suffix } });
  const version = await db.packageVersion.create({
    data: {
      packageId: offer.id,
      version: 1,
      name: 'Chrome Lifecycle package',
      description: 'Fixture',
      price: '0.00',
      kind: 'SESSION',
      validityDays: 14,
      sessionAllowance: 5,
      eligibility: { create: { sessionTypeId: type.id } },
    },
  });
  await db.packageVersion.update({
    where: { id: version.id },
    data: { publishedAt: now },
  });
  const [{ terms }] =
    await db.$queryRaw`SELECT purchase_terms_for_version(${version.id}::uuid) AS terms`;
  const purchase = await db.purchase.create({
    data: {
      clientId: client.id,
      packageVersionId: version.id,
      type: 'COMPLIMENTARY',
      acceptedById: adminId,
      acceptedAt: now,
      terms,
      acceptance: {
        create: {
          agreementMethod: 'SIGNED_AGREEMENT',
          agreementEvidence: 'Fixture',
          purpose: 'Fixture',
        },
      },
      membership: {
        create: {
          status: 'ACTIVE',
          activatedAt: now,
          validFrom: from,
          validThrough: through,
          initialSessionAllowance: 5,
        },
      },
    },
    include: { membership: true },
  });
  return purchase.membership;
}

test(
  'M1 in Chrome Membership extension, suspension, resumption, termination and immutable history are operational',
  browserTest,
  async () => {
    const membership = await membershipFixture(),
      admin = await login('admin');
    await withChrome(origin, 'Membership lifecycle', async (browser) => {
      for (const pair of cookie(admin).split('; '))
        await browser.setCookie(origin, pair);
      await browser.go('/memberships');
      await browser.until(
        `[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Chrome Lifecycle Client'))`,
        'Membership queue',
      );
      await browser.evaluate(
        `(()=>{[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Chrome Lifecycle Client')).click();return true})()`,
      );
      await browser.until(
        `!!document.querySelector('[name=validThrough]')`,
        'Membership detail',
      );
      if (process.env.STUDIO_TEST_ARTIFACTS)
        await writeFile(
          resolve(process.env.STUDIO_TEST_ARTIFACTS, 'm1-memberships.png'),
          Buffer.from(await browser.screenshot(), 'base64'),
        );
      const next = new Date(+membership.validThrough + 86400000)
        .toISOString()
        .slice(0, 10);
      await field(browser, 'validThrough', next);
      await field(browser, 'reason', 'Browser extension');
      await browser.evaluate(
        `document.querySelector('[name=confirm]').click();true`,
      );
      await click(browser, 'Confirm lifecycle change');
      await browser.until(
        `document.body.innerText.includes('Revision 1')`,
        'extension persisted',
      );
      await select(browser, 'section form select', 'suspend');
      await browser.until(
        `!!document.querySelector('[name=startsOn]')`,
        'suspension form',
      );
      const {
        riyadhDate,
      } = require('../../backend/dist/platform/riyadh-calendar.js');
      await field(browser, 'startsOn', riyadhDate(new Date()));
      await field(browser, 'reason', 'Browser suspension');
      await browser.evaluate(
        `document.querySelector('[name=confirm]').click();true`,
      );
      await click(browser, 'Confirm lifecycle change');
      await browser.until(
        `document.body.innerText.includes('Revision 2')&&document.body.innerText.includes('Status: SUSPENDED')`,
        'suspended',
      );
      await select(browser, 'section form select', 'resume');
      await field(browser, 'reason', 'Browser manual resumption');
      await browser.evaluate(
        `document.querySelector('[name=confirm]').click();true`,
      );
      await click(browser, 'Confirm lifecycle change');
      await browser.until(
        `document.body.innerText.includes('Revision 3')&&document.body.innerText.includes('Status: ACTIVE')`,
        'resumed',
      );
      await select(browser, 'section form select', 'terminate');
      await field(browser, 'reason', 'Browser termination');
      await browser.evaluate(
        `document.querySelector('[name=confirm]').click();true`,
      );
      await click(browser, 'Confirm lifecycle change');
      await browser.until(
        `document.body.innerText.includes('Status: TERMINATED')`,
        'terminated',
      );
      assert.equal(
        await db.membershipLifecycleEvent.count({
          where: { membershipId: membership.id },
        }),
        4,
      );
      assert.equal(
        await browser.evaluate(`!!document.querySelector('[name=reason]')`),
        false,
      );
    });
  },
);

test(
  'M1 in Chrome Admin assigns two current Coaches to a Client and ends only the selected assignment',
  browserTest,
  async () => {
    const email = randomUUID() + '@m1.example',
      hash = await hashPassword(password);
    const client = await db.user.create({
      data: {
        normalizedEmail: email,
        role: 'CLIENT',
        accountState: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash: hash,
        client: { create: { displayName: 'Multiple Coach Client' } },
      },
    });
    const coaches = [];
    for (let i = 0; i < 2; i++)
      coaches.push(
        await db.user.create({
          data: {
            normalizedEmail: randomUUID() + '@m1.example',
            role: 'COACH',
            accountState: 'ACTIVE',
            emailVerifiedAt: new Date(),
            passwordHash: hash,
            coach: { create: { displayName: 'Chrome Coach ' + i } },
          },
        }),
      );
    const admin = await login('admin');
    await withChrome(origin, 'Manual assignment', async (browser) => {
      for (const pair of cookie(admin).split('; '))
        await browser.setCookie(origin, pair);
      await browser.go('/team');
      await browser.until(
        `!!document.querySelector('[name=coachId] option[value="${coaches[0].id}"]')`,
        'Coach choices',
      );
      await browser.evaluate(
        `(()=>{const input=[...document.querySelectorAll('input')].find(i=>i.parentElement.textContent.startsWith('Find Client'));Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(email)});input.dispatchEvent(new Event('input',{bubbles:true}));return true})()`,
      );
      await click(browser, 'Search Clients');
      await browser.until(
        `!!document.querySelector('[name=clientId] option[value="${client.id}"]')`,
        'Client search results',
      );
      await select(browser, '[name=clientId]', client.id);
      for (const coach of coaches) {
        await select(browser, '[name=coachId]', coach.id);
        await browser.evaluate(
          `(()=>{const input=document.querySelector('[name=clientId]').closest('form').querySelector('[name=reason]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Explicit manual assignment');input.dispatchEvent(new Event('input',{bubbles:true}));return true})()`,
        );
        await click(browser, 'Assign Coach');
        await browser.until(
          `document.querySelectorAll('article').length>=${coaches.indexOf(coach) + 1}`,
          'assignment history updated',
        );
      }
      assert.equal(
        await db.clientCoachAssignment.count({
          where: { clientId: client.id, endedAt: null },
        }),
        2,
      );
      await browser.evaluate(
        `(()=>{const article=[...document.querySelectorAll('article')].find(a=>a.textContent.includes('Chrome Coach 0'));const input=article.querySelector('[name=reason]');input.value='Individual end';input.dispatchEvent(new Event('input',{bubbles:true}));article.querySelector('button').click();return true})()`,
      );
      await browser.until(
        `[...document.querySelectorAll('article')].some(a=>a.textContent.includes('Chrome Coach 0')&&a.textContent.includes('Individual end'))`,
        'individual history closed',
      );
      const current = await db.clientCoachAssignment.findMany({
        where: { clientId: client.id, endedAt: null },
      });
      assert.equal(current.length, 1);
      assert.equal(current[0].coachId, coaches[1].id);
    });
  },
);

test(
  'M1 in Chrome blocked termination links the confirmed booking and succeeds only after a separate explicit decision',
  browserTest,
  async () => {
    const membership = await membershipFixture(),
      purchase = await db.purchase.findUniqueOrThrow({
        where: { id: membership.purchaseId },
      });
    await db.clientProfile.update({
      where: { userId: purchase.clientId },
      data: { displayName: 'Booking decision Client' },
    });
    const coach = await db.user.create({
      data: {
        normalizedEmail: randomUUID() + '@m1.example',
        role: 'COACH',
        accountState: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordHash: await hashPassword(password),
        coach: { create: { displayName: 'Booking safeguard Coach' } },
      },
    });
    const startsAt = new Date(Date.now() + 86400000),
      session = await db.scheduledSession.create({
        data: {
          sessionTypeId: purchase.terms.sessionTypes[0].id,
          coachId: coach.id,
          startsAt,
          endsAt: new Date(+startsAt + 3600000),
          bufferMinutes: 0,
          capacity: 5,
        },
      });
    const booking = await db.booking.create({
        data: {
          clientId: purchase.clientId,
          membershipId: membership.id,
          scheduledSessionId: session.id,
          status: 'CONFIRMED',
        },
      }),
      admin = await login('admin');
    await expect(
      200,
      await call(
        '/api/studio/v1/memberships/' +
          membership.id +
          '/confirmed-bookings?limit=1',
        undefined,
        admin,
        {},
        'GET',
      ),
    );
    await expect(
      403,
      await call(
        '/api/studio/v1/memberships/' + membership.id + '/confirmed-bookings',
        undefined,
        await login('staff'),
        {},
        'GET',
      ),
    );
    await withChrome(origin, 'Booking safeguards', async (browser) => {
      for (const pair of cookie(admin).split('; '))
        await browser.setCookie(origin, pair);
      await browser.go('/memberships');
      await browser.until(
        `[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Booking decision Client'))`,
        'Membership queue',
      );
      await browser.evaluate(
        `(()=>{[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Booking decision Client')).click();return true})()`,
      );
      await browser.until(
        `!!document.querySelector('a[href="/bookings?scheduledSessionId=${session.id}"]')`,
        'actionable confirmed booking link',
      );
      await select(browser, 'section form select', 'terminate');
      await field(browser, 'reason', 'Reviewed termination');
      await browser.evaluate(
        `document.querySelector('[name=confirm]').click();true`,
      );
      await click(browser, 'Confirm lifecycle change');
      await browser.until(
        `document.querySelector('[role=status]')?.textContent.includes('Make explicit booking decisions first')`,
        'safe rejection',
      );
      assert.equal(
        (
          await db.membership.findUniqueOrThrow({
            where: { id: membership.id },
          })
        ).terminatedAt,
        null,
      );
      assert.equal(
        (await db.booking.findUniqueOrThrow({ where: { id: booking.id } }))
          .status,
        'CONFIRMED',
      );
      await expect(
        204,
        await operations(
          'bookings/' + booking.id + '/cancel',
          { reason: 'Separate explicit booking decision' },
          admin,
        ),
      );
      await click(browser, 'Refresh Memberships');
      await browser.until(
        `document.body.innerText.includes('No upcoming or in-progress confirmed bookings.')`,
        'booking decision refreshed',
      );
      await click(browser, 'Confirm lifecycle change');
      await browser.until(
        `document.body.innerText.includes('Status: TERMINATED')`,
        'termination after explicit booking cancellation',
      );
      await browser.go('/purchase-funding?purchaseId=' + membership.purchaseId);
      await browser.until(
        `document.querySelector('[name=purchaseId]:enabled')?.value==='${membership.purchaseId}'`,
        'linked purchase is prefilled',
      );
    });
  },
);
