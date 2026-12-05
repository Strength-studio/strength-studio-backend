const { before, beforeEach, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { request: httpRequest } = require('node:http');
const { createServer } = require('node:net');
const { resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { PrismaClient } = require('../../backend/node_modules/@prisma/client');
const { ThrottlerStorage } = require('../../backend/node_modules/@nestjs/throttler');
const { startApp } = require('../../backend/dist/app.js');
const { loadConfig } = require('../../backend/dist/platform/config.js');
const { hashPassword } = require('../../backend/dist/identity/password.js');
const { withChrome } = require('./chrome.cjs');

const fixturePassword = 'dashboard integration only passphrase';
const dbName = 'studio_dashboard_test_' + randomBytes(6).toString('hex');
const roles = {
  admin: ['ADMIN'], noGrant: ['STAFF'], reader: ['STAFF', 'CATALOG_READ'],
  manager: ['STAFF', 'CATALOG_MANAGE'], auditor: ['STAFF', 'CATALOG_MANAGE', 'AUDIT_READ'],
  auditOnly: ['STAFF', 'AUDIT_READ'], client: ['CLIENT'], coach: ['COACH'],
  clientManager: ['STAFF', 'CLIENT_MANAGE'], clientSecond: ['CLIENT'], clientPending: ['CLIENT'],
};
const userPrefix = 'catalog-test-' + randomBytes(5).toString('hex');
const email = name => userPrefix + '-' + name.toLowerCase() + '@example.invalid';
const clientName = key => userPrefix + ' ' + key;
let control, fixture, api, dashboard, origin, created = false, exited;
let upstreamRequests = 0;
let backendConfig;
const signedIn = new Map();

function localUrls() {
  assert.ok(['test', 'development'].includes(process.env.NODE_ENV), 'Use a local test or development environment');
  const runtime = new URL(process.env.DATABASE_URL);
  const owner = new URL(process.env.MIGRATION_DATABASE_URL);
  for (const url of [runtime, owner]) {
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname), 'Only loopback PostgreSQL is supported');
    assert.equal(url.pathname, '/strength_studio', 'Use the documented local database');
  }
  assert.equal(owner.host, runtime.host);
  assert.equal(runtime.username, 'studio_api');
  assert.notEqual(owner.username, runtime.username);
  return { runtime, owner };
}

before(async () => {
  const { runtime, owner } = localUrls();
  const template = new PrismaClient({ datasourceUrl: owner.href });
  try {
    const [row] = await template.$queryRaw`SELECT to_regclass('public.package_version') IS NOT NULL AS available`;
    assert.ok(row.available, 'The local template must already contain the catalog schema. Only the disposable clone is upgraded.');
  } finally { await template.$disconnect(); }
  const controlUrl = new URL(owner);
  controlUrl.pathname = '/postgres';
  control = new PrismaClient({ datasourceUrl: controlUrl.href });
  await control.$executeRawUnsafe(`CREATE DATABASE "${dbName}" TEMPLATE "strength_studio"`);
  created = true;
  owner.pathname = '/' + dbName;
  runtime.pathname = '/' + dbName;
  require('../../backend/test/migrate-clone.cjs')(runtime,owner);
  fixture = new PrismaClient({ datasourceUrl: owner.href });
  const passwordHash = await hashPassword(fixturePassword);
  let adminId;
  for (const [key, [role, ...grants]] of Object.entries(roles)) {
    const pending = key === 'clientPending';
    const user = await fixture.user.create({ data: {
      normalizedEmail: email(key), role, accountState: pending ? 'PENDING_VERIFICATION' : 'ACTIVE',
      passwordHash, emailVerifiedAt: pending ? null : new Date(),
      ...(role === 'CLIENT' ? { client: { create: { displayName: clientName(key) } } } : {}),
      ...(role === 'COACH' ? { coach: { create: { displayName: key } } } : {}),
    } });
    if (role === 'ADMIN') adminId = user.id;
    if (grants.length) await fixture.staffGrant.createMany({ data: grants.map(permission => ({
      permission, staffUserId: user.id, changedById: adminId,
    })) });
  }

  const socket = createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  origin = 'http://127.0.0.1:' + port;
  backendConfig={...loadConfig({ ...process.env,DATABASE_URL:runtime.href,DASHBOARD_ORIGIN:origin }),host:'127.0.0.1',port:0,attendanceCaptureForTesting:true,notificationsForTesting:true};
  api=await startApp(backendConfig);
  backendConfig.port=new URL(await api.getUrl()).port*1;
  api.getHttpServer().on('request', () => { upstreamRequests++; });
  const project = resolve(__dirname, '..');
  dashboard = spawn(process.execPath, [resolve(project, 'node_modules/next/dist/bin/next'), 'start',
    '--hostname', '127.0.0.1', '--port', String(port)], {
    cwd: project, env: { ...process.env, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', DASHBOARD_ORIGIN: origin,
      API_BASE_URL: await api.getUrl(), DASHBOARD_CSRF_KEY: randomBytes(32).toString('hex') },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  exited = once(dashboard, 'exit');
  let stderr = '';
  dashboard.stderr.on('data', chunk => { stderr += chunk; });
  const end = Date.now() + 8000;
  while (Date.now() < end && dashboard.exitCode === null) {
    if ((await fetch(origin, { signal: AbortSignal.timeout(1000) }).catch(() => null))?.ok) return;
    await delay(100);
  }
  assert.fail('Dashboard did not start: ' + stderr);
});

// Independent cases share a fixture DB and server, but not auth-attempt counters
// or cached sessions. Limits remain enabled and unchanged within every case.
beforeEach(()=>{
  const storage=api.get(ThrottlerStorage);storage.onApplicationShutdown();storage.storage.clear();
  signedIn.clear();
});

after(async () => {
  if (dashboard && dashboard.exitCode === null) dashboard.kill('SIGTERM');
  await exited;
  await api?.close();
  await fixture?.$disconnect();
  if (created) await control.$executeRawUnsafe(`DROP DATABASE "${dbName}" WITH (FORCE)`);
  await control?.$disconnect();
});

function signIn(name) {
  if (!signedIn.has(name)) signedIn.set(name, login(name));
  return signedIn.get(name);
}

async function login(name) {
  const result = await fetch(origin + '/api/session/login', {
    method: 'POST', headers: { origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email(name), password: fixturePassword }),
  });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { ok: true });
  const cookies = result.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  for (const cookie of cookies) assert.match(cookie, /httponly/i);
  const cookie = cookies.map(value => value.split(';', 1)[0]).join('; ');
  const csrf = await fetch(origin + '/api/session/csrf', { headers: { cookie } });
  assert.equal(csrf.status, 200);
  return { cookie, csrf: (await csrf.json()).csrfToken, id: (await fixture.user.findUniqueOrThrow({where:{normalizedEmail:email(name)}})).id };
}

async function relay(actor, status, route, options = {}) {
  const { method = 'GET', payload, key = randomUUID(), csrf = actor.csrf, source = origin, headers = {}, allow = 'GET' } = options;
  const response = await fetch(origin + '/api/studio/v1/' + route, {
    method,
    headers: { cookie: actor.cookie, ...(method !== 'GET' ? { origin: source, 'x-csrf-token': csrf, 'idempotency-key': key, ...(options.headers === undefined ? { 'x-studio-actor': actor.id } : {}) } : {}),
      ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const raw = await response.text();
  assert.equal(response.status, status, route + ': ' + raw);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('authorization'), null);
  if (status === 405) assert.equal(response.headers.get('allow'), allow);
  assert(!/accessToken|refreshToken|__Host-ss_/.test(raw), 'Tokens must stay server-side');
  for (const part of actor.cookie.split('; ')) assert(!raw.includes(part.split('=')[1]));
  return raw ? JSON.parse(raw) : null;
}

test('catalog relay keeps origin, CSRF, route and input boundaries', async () => {
  await relay({ cookie: '' }, 401, 'packages');
  const admin = await signIn('admin');
  await relay(admin, 200, 'admin/commissions');
  await relay(admin, 404, 'auth/login', { method: 'POST', payload: {} });
  await relay(admin, 404, 'packages%2fmanagement');
  await relay(admin, 404, 'packages', { method: 'PATCH', payload: {} });
  await relay(admin, 400, 'packages?limit=2&limit=3');
  await relay(admin, 400, 'packages?upstream=http%3A%2F%2Flocalhost');
  const post = { method: 'POST', payload: {} };
  await relay(admin, 403, 'packages', { ...post, source: 'https://example.invalid' });
  await relay(admin, 403, 'packages', { ...post, csrf: '' });
  await relay(admin, 403, 'packages/' + randomUUID() + '/versions/' + randomUUID(), { ...post, method: 'PATCH', csrf: 'bad' });
  assert.equal((await relay(admin, 400, 'packages', { ...post, key: '' })).code, 'INVALID_IDEMPOTENCY_KEY');
  assert.equal((await relay(admin, 400, 'packages', { ...post, payload: [] })).code, 'INVALID_INPUT');
  await relay(admin, 413, 'packages', { ...post, payload: { description: 'x'.repeat(17_000) } });
});

test('authorized dashboard pages render Client directory filters, pagination, and detail', async () => {
  const admin = await signIn('admin');
  const manager = await signIn('clientManager');
  const list = 'clients?limit=1&q=' + userPrefix.toUpperCase() + '&accountState=ACTIVE&emailVerified=true';
  const first = await relay(admin, 200, list);
  assert.equal(first.items.length, 1);
  const { id, displayName, email: clientEmail } = first.items[0];
  assert.deepEqual(Object.keys(first.items[0]).sort(), ['accountState', 'createdAt', 'displayName', 'email', 'emailVerified', 'id']);
  assert.match(first.nextCursor, /^[A-Za-z0-9_-]{48}$/);

  async function page(path, actor = manager) {
    const response = await fetch(origin + path, { headers: { cookie: actor.cookie } });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control'), /no-store/);
    const html = await response.text();
    for (const part of actor.cookie.split('; ')) assert(!html.includes(part.split('=')[1]));
    return html;
  }

  const directory = await page('/' + list);
  assert.match(directory, /Client directory/);
  assert.match(directory, /name="q"/);
  assert.match(directory, /name="accountState"/);
  assert.match(directory, /name="emailVerified"/);
  assert.match(directory, new RegExp('/clients/' + id));
  assert.match(directory, /Next page/);
  assert.match(directory, new RegExp('href="/clients\\?[^"]*after=' + first.nextCursor));
  const next = await relay(manager, 200, list + '&after=' + first.nextCursor);
  assert.equal(next.items.length, 1);
  assert.notEqual(next.items[0].id, id);
  assert.equal(next.nextCursor, null);
  const nextPage = await page('/' + list + '&after=' + first.nextCursor);
  assert.match(nextPage, new RegExp('/clients/' + next.items[0].id));
  assert(!nextPage.includes('/clients/' + id));
  assert.match(nextPage, /First page/);
  const pending = await page('/clients?q=' + userPrefix + '&accountState=PENDING_VERIFICATION&emailVerified=false');
  assert(pending.includes(email('clientPending')));
  assert(!pending.includes(clientEmail));
  assert.match(await page('/clients?q=missing-client'), /No matching clients/);

  const details = await page('/clients/' + id);
  assert(details.includes(displayName));
  assert(details.includes(clientEmail));
  assert.match(details, /Account details/);
  assert.match(details, /Back to clients/);
  const detail = await relay(manager, 200, 'clients/' + id);
  assert.deepEqual(Object.keys(detail).sort(), [...Object.keys(first.items[0]), 'emailVerifiedAt'].sort());
  const client = await signIn('client');
  assert.deepEqual(await relay(client, 200, 'me/client-profile'), {
    id: (await relay(client, 200, 'me')).id, email: email('client'), displayName: clientName('client'),
  });
});

test('Client pages and relay reject unauthorized navigation and bound profile writes', async () => {
  const admin = await signIn('admin');
  const { items: [client] } = await relay(admin, 200, 'clients?limit=1');
  await relay({ cookie: '' }, 401, 'clients');
  for (const role of ['client', 'coach', 'noGrant', 'reader', 'auditOnly']) {
    const actor = await signIn(role);
    await relay(actor, 403, 'clients');
    await relay(actor, 403, 'clients/' + client.id);
    for (const path of ['/clients', '/clients/' + client.id]) {
      const response = await fetch(origin + path, { headers: { cookie: actor.cookie } });
      const html = await response.text();
      assert.match(html, /Your account does not have access to Client Management/);
      assert(!html.includes(client.email));
      assert.doesNotMatch(html, /<table|href="\/clients/);
    }
  }
  const anonymous = await fetch(origin + '/clients');
  assert.match(await anonymous.text(), /Sign in to continue/);
  await relay(admin, 404, 'clients/' + (await relay(admin, 200, 'me')).id);
  await relay(admin, 403, 'me/client-profile');
  await relay(admin, 400, 'me/client-profile?id=' + client.id);
  await relay(admin, 400, 'clients?limit=2&limit=3');
  await relay(admin, 400, 'clients?emailVerified=1');
  await relay(admin, 400, 'clients?q=' + 'a'.repeat(121));
  await relay(admin, 404, 'clients/' + client.id + '/audit');
  await relay(admin, 405, 'clients/' + client.id, { method: 'POST', allow: 'GET, PATCH' });
  await relay(admin, 403, 'clients/' + client.id, { method: 'PATCH', csrf: '' });
  await relay(admin, 400, 'clients/' + client.id, { method: 'PATCH' });
  await relay(admin, 200, 'clients', { source: 'https://example.invalid', csrf: '', headers: { origin: 'https://example.invalid' } });
});

test('Client relay enforces the method and path matrix before sending upstream requests', async () => {
  const admin = await signIn('admin');
  const client = await signIn('client');
  const { id } = await relay(client, 200, 'me/client-profile');
  const routes = [
    { path: 'clients', actor: admin, supported: true },
    { path: 'clients/' + id, actor: admin, supported: true },
    { path: 'clients/' + id + '/audit', actor: admin, supported: false },
    { path: 'me/client-profile', actor: client, supported: true },
  ];
  for (const method of ['GET', 'HEAD', 'OPTIONS', 'POST', 'PATCH', 'PUT', 'DELETE']) {
    for (const { path, actor, supported } of routes) {
      if (method === 'PATCH' && path === 'clients/' + id) {
        const actorId = (await relay(admin, 200, 'me')).id;
        const profile = await relay(admin, 200, path);
        const before = upstreamRequests;
        await relay(admin, 204, path, { method, payload: { displayName: profile.displayName, expectedDisplayName: profile.displayName }, headers: { 'x-studio-actor': actorId } });
        assert.equal(upstreamRequests - before, 2, method + ' ' + path);
        continue;
      }
      const forwards = method === 'GET' && supported;
      const status = forwards ? 200 : supported ? 405 : 404;
      const before = upstreamRequests;
      const body = await relay(actor, status, path, { method, allow: path === 'clients/' + id ? 'GET, PATCH' : 'GET' });
      assert.equal(upstreamRequests - before, forwards ? 1 : 0, method + ' ' + path);
      if (!forwards && method !== 'HEAD') assert.deepEqual(body, {
        code: supported ? 'METHOD_NOT_ALLOWED' : 'NOT_FOUND',
      });
    }
  }
  for (const path of ['packages', 'me']) {
    const before = upstreamRequests;
    assert.equal(await relay(admin, 200, path, { method: 'HEAD' }), null);
    assert.equal(upstreamRequests - before, 1);
    const options = await fetch(origin + '/api/studio/v1/' + path, { method: 'OPTIONS' });
    assert.equal(options.status, 204);
    assert.equal(options.headers.get('allow'), 'GET, HEAD, OPTIONS, PATCH, POST');
    assert.equal(upstreamRequests - before, 1);
  }
});

const browserTest = { skip: !process.env.STUDIO_TEST_CHROME, timeout: 60_000 };

async function browserSignIn(browser, name) {
  // The form is rendered before hydration. Wait for its React handler to accept the submit and reset it.
  await browser.until(`(() => {
    const form = document.querySelector('form');
    if (!form?.elements.email) return false;
    form.elements.email.value = ${JSON.stringify(email(name))};
    form.elements.password.value = ${JSON.stringify(fixturePassword)};
    form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
    return form.elements.password.value === '';
  })()`, 'handled sign-in form');
  await browser.until(`document.querySelector('[aria-label="Sign out"]') &&
    document.querySelector('.account').textContent.includes(${JSON.stringify(email(name))})`, 'signed-in dashboard');
}

const signedOut = 'document.querySelector("form [name=email]")';
const signOutButton = `document.querySelector('[aria-label="Sign out"]')`;
const clientVisible = `document.querySelector('.workspace-content')?.innerText.includes(${JSON.stringify(email('client'))})`;

async function browserSignOut(browser) {
  const documentId = await browser.evaluate('performance.timeOrigin');
  await browser.until(signOutButton, 'sign-out button');
  await browser.evaluate(`${signOutButton}.click(); true`);
  await browser.until(`performance.timeOrigin !== ${documentId} && ${signedOut}`, 'signed-out dashboard reload');
  assert.equal(await browser.evaluate(`fetch('/api/studio/v1/me').then(response => response.status)`), 401);
}

async function openClientPage(browser, { detail, linked, unhydrated } = {}) {
  await browser.go('/');
  await browserSignIn(browser, 'clientManager');
  const path = detail
    ? '/clients/' + (await relay(await signIn('client'), 200, 'me/client-profile')).id
    : '/clients';
  if (unhydrated) await browser.blockResources(['*/_next/static/chunks/*.js']);
  try {
    if (linked) {
      await browser.until(`document.querySelector('nav a[href="/clients"]')`, 'Client navigation');
      await browser.evaluate(`document.querySelector('nav a[href="/clients"]').click(); true`);
    } else {
      await browser.go(path);
    }
    await browser.until(`location.pathname === ${JSON.stringify(path)} && document.readyState === 'complete'
      && (${clientVisible})`, 'authorized Client page');
  } finally {
    if (unhydrated) await browser.blockResources([]);
  }
  return path;
}

function historyObservation(browser) {
  const lifecycle = browser.lifecycle.length;
  const responses = browser.responses.length;
  const cacheMisses = browser.cacheMisses.length;
  return () => ({
    lifecycle: browser.lifecycle.slice(lifecycle),
    responses: browser.responses.slice(responses),
    cacheMisses: browser.cacheMisses.slice(cacheMisses),
  });
}

async function traverseHistory(t, browser, direction, path, outcome, { denied = false, fresh = false } = {}) {
  const observe = historyObservation(browser);
  const documentId = await browser.evaluate('String(performance.timeOrigin)');
  await browser.traverse(direction === 'Back' ? -1 : 1);
  try {
    await browser.until(`location.pathname === ${JSON.stringify(path)} && document.readyState === 'complete'
      && getComputedStyle(document.documentElement).visibility === 'visible' && (${outcome})`, direction + ' to ' + path);
  } catch (error) {
    t.diagnostic(JSON.stringify(observe()));
    throw error;
  }
  // Give the document an opportunity to paint and deliver its pageshow and CDP response events.
  await browser.evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  const evidence = observe();
  const destinationEvents = evidence.lifecycle.filter(event => new URL(event.url).pathname === path);
  const pageshows = destinationEvents.filter(event => event.event === 'pageshow');
  const persisted = pageshows.some(event => event.persisted);
  const sameDocument = (await browser.evaluate('String(performance.timeOrigin)')) === documentId;
  const freshResponses = evidence.responses.filter(response =>
    new URL(response.url).pathname === path && response.status === 200 && !response.cached).map(response => response.type);
  const clientWasVisible = evidence.lifecycle.some(event => event.event !== 'pagehide' && event.visible);
  t.diagnostic(JSON.stringify({
    direction, path, kind: persisted ? 'BFCache' : sameDocument ? 'same-document' : 'document navigation',
    pageshows, freshResponses, cacheMisses: evidence.cacheMisses, clientWasVisible,
  }));
  if (!sameDocument) assert(pageshows.length, 'Expected a real pageshow on the destination document');
  if (denied) {
    assert(!clientWasVisible, 'Client fixture data became visible during history traversal');
    assert.equal(await browser.evaluate(`Boolean(${clientVisible})`), false);
  }
  if (path.startsWith('/clients') && persisted) {
    assert(pageshows.filter(event => event.persisted).every(event => !event.visible),
      'The protected snapshot must already be concealed on pageshow');
    assert(freshResponses.includes('Document'), 'A restored Client document must revalidate with the server');
  }
  if (fresh) assert(freshResponses.length, 'Expected a fresh server response');
  return { persisted, freshResponses };
}

const signInRequired = 'Sign in to continue.';
const forbidden = 'Your account does not have access to Client Management.';
const alertIs = message => `document.querySelector('[role="alert"]')?.textContent === ${JSON.stringify(message)}`;

for (const { title, detail, switchAccount, linked } of [
  { title: 'directory after logout' },
  { title: 'directory after an account switch', switchAccount: true },
  { title: 'directly loaded detail after logout', detail: true },
  { title: 'linked directory after logout', linked: true },
  { title: 'linked directory after an account switch', linked: true, switchAccount: true },
]) {
  test('Client browser history protects the ' + title, browserTest, async t => {
    await withChrome(origin, userPrefix, async browser => {
      const path = await openClientPage(browser, { detail, linked });
      if (linked) {
        await browser.evaluate(`document.querySelector('nav a[href="/"]').click(); true`);
      } else {
        await browser.go('/');
      }
      await browserSignOut(browser);
      if (switchAccount) await browserSignIn(browser, 'noGrant');
      const outcome = alertIs(switchAccount ? forbidden : signInRequired);
      const landing = switchAccount
        ? `document.querySelector('.account')?.textContent.includes(${JSON.stringify(email('noGrant'))})`
        : signedOut;
      await traverseHistory(t, browser, 'Back', path, outcome, { denied: true, fresh: true });
      await traverseHistory(t, browser, 'Forward', '/', landing, { denied: true });
    });
  });
}

test('Client browser history preserves authorized Catalog, directory, and detail navigation', browserTest, async t => {
  await withChrome(origin, userPrefix, async browser => {
    await browser.go('/');
    await browserSignIn(browser, 'clientManager');
    await browser.until(`document.querySelector('nav a[href="/clients"]')`, 'Client navigation');
    const documentId = await browser.evaluate('performance.timeOrigin');
    await browser.evaluate(`document.querySelector('nav a[href="/clients"]').click(); true`);
    await browser.until(clientVisible, 'linked Client directory');
    assert.equal(await browser.evaluate('performance.timeOrigin'), documentId, 'Expected a Next.js route transition');
    const detailPath = await browser.evaluate(`[...document.querySelectorAll('tbody a')].find(
      link => link.textContent.trim() === ${JSON.stringify(clientName('client'))}).pathname`);
    await browser.evaluate(`document.querySelector('a[href="' + ${JSON.stringify(detailPath)} + '"]').click(); true`);
    await browser.until(`location.pathname === ${JSON.stringify(detailPath)} && (${clientVisible})`, 'linked Client detail');
    assert.equal(await browser.evaluate('performance.timeOrigin'), documentId, 'Expected a Next.js route transition');
    await traverseHistory(t, browser, 'Back', '/clients', clientVisible);
    await traverseHistory(t, browser, 'Forward', detailPath, clientVisible);

    await browser.go('/');
    await browser.until(signOutButton, 'authorized Catalog document');
    await traverseHistory(t, browser, 'Back', detailPath, clientVisible);
    await traverseHistory(t, browser, 'Forward', '/', signOutButton);

    await traverseHistory(t, browser, 'Back', detailPath, clientVisible);
    // BFCache revalidation renders Client HTML before hydration. This scenario
    // exercises Next.js navigation with retained route data, so wait for the
    // boundary's layout effect before clicking the client-side link.
    await browser.until("document.documentElement.hasAttribute('data-client-history')", 'hydrated Client history boundary');
    const leavingClient = await browser.evaluate(`(() => {
      const state = { documentId: performance.timeOrigin, path: location.pathname, ready: document.readyState,
        marked: document.documentElement.hasAttribute('data-client-history'),
        workspace: !!document.querySelector('[data-client-workspace]') };
      document.querySelector('nav a[href="/"]').click();
      return state;
    })()`);
    await browser.until(signOutButton, 'Catalog after leaving the Client workspace');
    const catalogState = await browser.evaluate(`({ documentId: performance.timeOrigin, path: location.pathname,
      marked: document.documentElement.hasAttribute('data-client-history') })`);
    assert.equal(catalogState.documentId, leavingClient.documentId, 'Expected a Next.js route transition after Client revalidation');
    assert.equal(catalogState.marked, true, JSON.stringify({ leavingClient, catalogState }));
    await browser.go('/clients');
    await browser.until(`location.pathname === '/clients' && document.readyState === 'complete'
      && (${clientVisible})`, 'separate Client directory document');
    const { persisted, freshResponses } = await traverseHistory(t, browser, 'Back', '/', signOutButton);
    if (persisted) assert(freshResponses.includes('Document'), 'Catalog must discard restored Client route data');
  });
});

for (const direction of ['Back', 'Forward']) {
  const detail = direction === 'Back';
  test(`Client browser history revalidates the ${detail ? 'detail' : 'directory'} on ${direction} after grant revocation`, browserTest, async t => {
    await withChrome(origin, userPrefix, async browser => {
      const path = await openClientPage(browser, { detail, unhydrated: true });
      assert.equal(await browser.evaluate("document.documentElement.hasAttribute('data-client-history')"), false,
        'The protected document must still be unhydrated');
      if (detail) {
        await browser.go('/');
        await browser.until(signOutButton, 'authorized Catalog document');
      } else {
        await traverseHistory(t, browser, 'Back', '/', signOutButton);
      }
      // Leave browser cookies intact so Chrome can restore the protected document from BFCache.
      const { id } = await relay(await signIn('clientManager'), 200, 'me');
      const key = { staffUserId_permission: { staffUserId: id, permission: 'CLIENT_MANAGE' } };
      const grant = await fixture.staffGrant.delete({ where: key });
      try {
        await traverseHistory(t, browser, direction, path, alertIs(forbidden), { denied: true, fresh: true });
        await traverseHistory(t, browser, detail ? 'Forward' : 'Back', '/', signOutButton, { denied: true });
      } finally {
        await fixture.staffGrant.create({ data: grant });
      }
    });
  });
}

test('real catalog commands preserve roles, history and conflict codes through the dashboard relay', async () => {
  const actors = [];
  for (const role of ['admin', 'noGrant', 'reader', 'manager', 'auditor', 'auditOnly', 'client', 'coach']) {
    actors.push(await signIn(role));
  }
  const [admin, staff, reader, manager, auditor, auditOnly, client, coach] = actors;
  const post = payload => ({ method: 'POST', payload });
  for (const actor of [staff, reader, auditOnly, client, coach]) await relay(actor, 403, 'packages/management');
  const adminAccess = admin.cookie.split('; ').find(cookie => cookie.startsWith('__Host-ss_access=')).split('=')[1];
  await relay(staff, 403, 'packages/management', { headers: { Authorization: 'Bearer ' + adminAccess } });
  await relay(reader, 200, 'packages?limit=1');
  await relay(manager, 403, 'packages');
  await relay(manager, 403, 'session-types');
  await relay(manager, 403, 'session-types', post({ code: 'STAFF-TYPE', name: 'Denied', mode: 'GROUP' }));
  const code = 'DASH-' + randomBytes(4).toString('hex').toUpperCase();
  const { sessionTypeId } = await relay(admin, 201, 'session-types', post({ code, name: 'Dashboard training', mode: 'INDIVIDUAL' }));
  await relay(manager, 403, 'session-types/' + sessionTypeId + '/archive', post({}));
  const terms = { code, name: 'Dashboard package', description: '', price: '159.50', kind: 'SESSION',
    validityDays: 30, sessionAllowance: 10, sessionTypeIds: [sessionTypeId] };
  await relay(staff, 403, 'packages', post(terms));
  await relay(manager, 403, 'packages', { ...post(terms), csrf: admin.csrf });
  await relay(client, 403, 'packages', post(terms));
  await relay(coach, 403, 'packages', post(terms));
  const create = { ...post(terms), key: randomUUID() };
  const { packageId } = await relay(admin, 201, 'packages', create);
  assert.deepEqual(await relay(admin, 201, 'packages', create), { packageId });
  const path = 'packages/' + packageId;
  const { items: [draft] } = await relay(manager, 200, path + '/management');
  const version = path + '/versions/' + draft.id;
  await relay(client, 404, version);
  await relay(auditOnly, 403, path + '/management/audit');
  await relay(manager, 403, path + '/management/audit');
  assert.equal((await relay(auditor, 200, path + '/management/audit')).items[0].action, 'CATALOG_CREATED');
  await relay(admin, 204, version, { method: 'PATCH', payload: { expectedDraftRevision: 1, price: '200.00' } });
  assert.equal((await relay(manager, 409, version, { method: 'PATCH', payload: { expectedDraftRevision: 1, name: 'Stale edit' } })).code,
    'CATALOG_DRAFT_CHANGED');
  assert.equal((await relay(manager, 200, path + '/management')).items[0].draftRevision, 2);
  await relay(manager, 204, version + '/publish', post({ expectedDraftRevision: 2, expectedCurrentVersionId: null }));
  await relay(client, 200, version);
  assert.equal((await relay(admin, 409, version, { method: 'PATCH', payload: { expectedDraftRevision: 2, name: 'Issued edit' } })).code,
    'CATALOG_VERSION_ISSUED');
  const { versionId } = await relay(manager, 201, path + '/versions', post({ expectedCurrentVersionId: draft.id, terms: null }));
  const successor = path + '/versions/' + versionId;
  await relay(manager, 204, successor, { method: 'PATCH', payload: { expectedDraftRevision: 1, price: '0.00' } });
  const publish = post({ expectedDraftRevision: 2, expectedCurrentVersionId: draft.id });
  await relay(manager, 403, successor + '/publish', publish);
  await relay(admin, 204, successor + '/publish', publish);
  await relay(admin, 204, path + '/archive', post({ expectedCurrentVersionId: versionId, reason: 'Dashboard integration test' }));
  assert.equal((await relay(admin, 409, path + '/versions', post({ expectedCurrentVersionId: versionId, terms: null }))).code,
    'CATALOG_PACKAGE_ARCHIVED');
  await relay(admin, 409, successor + '/publish', publish);
  assert.equal((await relay(admin, 409, successor, { method: 'PATCH', payload: {
    expectedDraftRevision: 2, name: 'Archived edit',
  } })).code, 'CATALOG_PACKAGE_ARCHIVED');
  await relay(client, 404, successor);
  const history = await relay(auditor, 200, path + '/management/audit');
  assert(history.items.some(event => event.reason === 'Dashboard integration test'));
  await relay(admin, 204, 'session-types/' + sessionTypeId + '/archive', post({}));
  assert(!(await relay(admin, 200, 'session-types')).items.some(type => type.id === sessionTypeId));
  assert((await relay(admin, 200, path + '/management')).items.some(item => item.sessionTypes.some(type => type.id === sessionTypeId)));
});

test('S7 financial relays enforce exact paths, CSRF, actor binding and own Client redaction',async()=>{
 const f=await s1Fixture(),headers={'x-studio-actor':f.adminUser.id},path='finance/clients/'+f.client.id+'/credit',body={amount:'25.00',reason:'Private internal credit reason'};
 await relay(f.admin,405,path,{allow:'POST'});await relay(f.admin,403,path,{method:'POST',payload:body,headers,source:'https://wrong.example'});await relay(f.admin,403,path,{method:'POST',payload:body,headers:{'x-studio-actor':randomUUID()}});await relay(f.admin,400,path,{method:'POST',payload:{...body,balance:'999'},headers});
 const lot=await relay(f.admin,201,path,{method:'POST',payload:body,headers}),client=await signIn('client'),other=await signIn('clientSecond');
 const safe=await relay(client,200,'finance/credit-lots/'+lot.creditLotId);assert.equal(safe.balanceAmount,'25.00');assert.doesNotMatch(JSON.stringify(safe),/Private internal|actorId|reason|auditId|commission/);
 await relay(other,404,'finance/credit-lots/'+lot.creditLotId);await relay(await signIn('coach'),403,'finance/credit-lots');await relay(client,403,'finance/reconciliation');await relay(f.admin,404,'finance/refunds/not-a-uuid');
 const html=await(await fetch(origin+'/financial-integrity',{headers:{cookie:f.admin.cookie}})).text();assert.match(html,/Financial integrity/);assert(!html.includes(f.admin.cookie.split('=')[1]));
});
test('S7 in Chrome confirms manual credit, recovers a lost result once and shows own Client credit without Admin controls',browserTest,async()=>{
 const f=await s1Fixture();
 await withChrome(origin,userPrefix,async browser=>{
  for(const pair of f.admin.cookie.split('; '))await browser.setCookie(origin,pair);
  await browser.go('/financial-integrity');
  const form=`[...document.querySelectorAll('form')].find(f=>f.querySelector('h3')?.textContent==='Grant manual noncash credit')`;
  await browser.until(`${form}?.querySelector('fieldset:not(:disabled)')`,'credit controls');
  await browser.evaluate(`(()=>{const f=${form};for(const [name,value] of Object.entries({clientId:'${f.client.id}',amount:'12.34',reason:'Private credit approval note'})){const e=f.querySelector('[name='+name+']');e.value=value;}return true;})()`);
  await browser.evaluate(`window.dispatchEvent(new Event('focus'));true`);
  await browser.until(`document.querySelector('.m1-operations:not([hidden])')`,'same identity revalidated');
  assert.equal(await browser.evaluate(`${form}.querySelector('[name=clientId]').value`),f.client.id);
  await browser.evaluate(`window.s7Fetch=window.fetch;window.s7Attempts=[];window.s7Lost=false;window.fetch=async(input,options)=>{const r=await window.s7Fetch(input,options);if(String(input).endsWith('/credit')){window.s7Attempts.push({key:options.headers['Idempotency-Key'],body:options.body});if(r.ok&&!window.s7Lost){window.s7Lost=true;throw new TypeError('Lost credit result');}}return r;};true`);
  await browser.until(`${form}.querySelector('button:enabled')`,'enabled credit confirmation');browser.answerNextDialog(true);await browser.evaluate(`${form}.querySelector('button').click();true`);
  const retry=`[...document.querySelectorAll('button')].find(b=>b.textContent==='Retry the same financial request')`;
  await browser.until(`${retry}&&!${retry}.disabled`,'same credit recovery');await browser.evaluate(`${retry}.click();true`);
  await browser.until(`!${retry}`,'credit result confirmed');
  const attempts=await browser.evaluate('window.s7Attempts');assert.equal(attempts.length,2);assert.equal(attempts[0].key,attempts[1].key);assert.equal(attempts[0].body,attempts[1].body);
  const posts=await fixture.financeEntry.findMany({where:{clientId:f.client.id,reason:'Private credit approval note'}});assert.equal(posts.length,1);assert.equal(posts[0].amount.toFixed(2),'12.34');
  const client=await signIn('client');for(const pair of client.cookie.split('; '))await browser.setCookie(origin,pair);
  await browser.go('/financial-integrity');await browser.until(`document.querySelector('select:not(:disabled)')`,'own financial history');
  await browser.evaluate(`(()=>{const e=document.querySelector('select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,'credit-lots');e.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
  await browser.until(`document.querySelector('tbody')?.textContent.includes('${posts[0].creditLotId}')`,'own credit lot');
  assert.equal(await browser.evaluate(`document.body.textContent.includes('Private credit approval note')||document.body.textContent.includes('Grant manual noncash credit')`),false);
  if(process.env.STUDIO_EVIDENCE_DIR)require('node:fs').writeFileSync(resolve(process.env.STUDIO_EVIDENCE_DIR,'s7-own-credit.png'),Buffer.from(await browser.screenshot(),'base64'));
 });
});
const fundingPage = '/purchase-funding';
const fundingRoute = id => 'purchases/' + id + '/funding';
const activationRoute = id => 'purchases/' + id + '/activate-membership';
const membershipRoute = id => 'purchases/' + id + '/membership';

async function fundingFixtures() {
  const [admin, client] = await Promise.all([
    fixture.user.findUniqueOrThrow({ where: { normalizedEmail: email('admin') } }),
    fixture.user.findUniqueOrThrow({ where: { normalizedEmail: email('client') } }),
  ]);
  const purchases = {};
  for (const [name, price, allocated] of [
    ['unfunded', '1250.50', null], ['partial', '500.00', '200.25'], ['full', '500.00', '500.00'],
    ['complimentary', '0.00', null], ['overfunded', '100.00', '100.01'], ['malformed', 500, null],
  ]) {
    const { id: packageVersionId } = await fixture.packageVersion.create({ data: {
      package: { create: { code: 'FUND-' + randomBytes(5).toString('hex').toUpperCase() } }, version: 1,
      name: 'Funding fixture', description: '', price, kind: 'TIME', validityDays: 30,
    } });
    const purchase = await fixture.purchase.create({ data: {
      clientId: client.id, packageVersionId, type: name === 'complimentary' ? 'COMPLIMENTARY' : 'POSITIVE_PRICE',
      acceptedById: admin.id, acceptedAt: new Date(), terms: { price, currency: 'SAR', kind: 'TIME', validityDays: 30, sessionAllowance: null },
      acceptance: { create: { agreementMethod: 'VERBAL_AGREEMENT', agreementEvidence: 'Test agreement', purpose: 'Test purchase' } },
      membership: name === 'complimentary' ? { create: {} } : undefined,
    } });
    purchases[name] = purchase.id;
    if (allocated) {
      const payment = await fixture.payment.create({ data: {
        intakeId: randomUUID(), clientId: client.id, recordedById: admin.id, amount: allocated, currency: 'SAR',
        method: 'CASH', status: 'VERIFIED', receivedAt: new Date(), verifiedById: admin.id, verifiedAt: new Date(),
      } });
      await require('../../backend/test/payment-authorization-fixture.cjs')(fixture,payment.id,admin.id);
      if(name==='overfunded')await fixture.$executeRaw`ALTER TABLE payment_allocation DISABLE TRIGGER payment_guard_allocation`;
      try {await fixture.$executeRaw`
        INSERT INTO payment_allocation (payment_id, purchase_id, amount, allocated_by,currency)
        VALUES (${payment.id}::uuid, ${purchase.id}::uuid, ${allocated}::numeric, ${admin.id}::uuid,'SAR')`;}finally{if(name==='overfunded')await fixture.$executeRaw`ALTER TABLE payment_allocation ENABLE TRIGGER payment_guard_allocation`;}
    }
  }
  return purchases;
}

test('Purchase funding page and relay enforce Admin access and keep credentials server-side', async () => {
  const { unfunded, complimentary, overfunded, malformed } = await fundingFixtures();
  const staffUser = await fixture.user.findUniqueOrThrow({ where: { normalizedEmail: email('reader') } });
  const adminUser = await fixture.user.findUniqueOrThrow({ where: { normalizedEmail: email('admin') } });
  await fixture.staffGrant.createMany({ data: ['PURCHASE_READ', 'FINANCE_READ'].map(permission => ({
    permission, staffUserId: staffUser.id, changedById: adminUser.id,
  })) });
  for (const [role, message] of [
    ['admin', null], ['noGrant', 'Your account does not have access'],
    ['reader', 'Your account does not have access'],
    ['coach', 'Your account does not have access'], ['client', 'Your account does not have access'], [null, 'Sign in to continue'],
  ]) {
    const actor = role ? await signIn(role) : { cookie: '' };
    const page = await fetch(origin + fundingPage, { headers: { cookie: actor.cookie } });
    assert.equal(page.status, 200);
    assert.match(page.headers.get('cache-control'), /no-store/);
    const html = await page.text();
    assert.doesNotMatch(html, /accessToken|refreshToken|__Host-ss_/);
    for (const cookie of actor.cookie.split('; ').filter(Boolean)) assert(!html.includes(cookie.split('=')[1]));
    if (message) {
      assert(html.includes(message));
      assert.doesNotMatch(html, /name="purchaseId"/);
      assert.equal((await relay(actor, role ? 403 : 401, fundingRoute(unfunded))).code, role ? 'FORBIDDEN' : 'UNAUTHENTICATED');
    } else {
      assert.match(html, /name="purchaseId"/);
      assert.deepEqual(await relay(actor, 200, fundingRoute(unfunded.toUpperCase())), {
        purchaseId: unfunded, currency: 'SAR', purchasePrice: '1250.50', allocatedAmount: '0.00',
        remainingAmount: '1250.50', fundingStatus: 'UNFUNDED',
      });
      assert.deepEqual(await relay(actor, 200, fundingRoute(complimentary)), {
        purchaseId: complimentary, currency: 'SAR', purchasePrice: '0.00', allocatedAmount: '0.00',
        remainingAmount: '0.00', fundingStatus: 'FULLY_FUNDED',
      });
      for (const [status, id, code] of [
        [404, randomUUID(), 'PURCHASE_NOT_FOUND'], [409, overfunded, 'PURCHASE_OVERFUNDED'], [500, malformed, 'INTERNAL_ERROR'],
      ]) assert.deepEqual(await relay(actor, status, fundingRoute(id)), { code });
    }
  }
  const admin = await signIn('admin');
  const refresh = admin.cookie.split('; ').find(pair => pair.startsWith('__Host-ss_refresh='));
  for (const cookie of [refresh, '__Host-ss_access=expired; ' + refresh]) {
    const page = await fetch(origin + fundingPage, { headers: { cookie }, redirect: 'manual' });
    assert.equal(page.status, 307);
    assert.equal(page.headers.get('location'), '/?session=expired');
    assert.match(page.headers.get('cache-control'), /no-store/);
    const body = await page.text();
    assert.doesNotMatch(body, /name="purchaseId"|Funding summary/);
    assert(!body.includes(refresh));
  }
});

test('Purchase funding relay forwards only the exact GET route with a valid UUID', async () => {
  const admin = await signIn('admin'), staff = await signIn('noGrant');
  const id = randomUUID();
  const route = fundingRoute(id);
  const before = upstreamRequests;
  for (const method of ['HEAD', 'OPTIONS', 'POST', 'PATCH', 'PUT', 'DELETE']) {
    await relay(admin, 405, route, { method });
    assert.deepEqual(await relay(admin, 404, 'purchases/positive-price/unsupported', { method }),
      method === 'HEAD' ? null : { code: 'NOT_FOUND' });
  }
  for (const path of ['purchases', 'purchases/' + id, route + '/details', 'purchases/' + id + '/allocate']) {
    assert.deepEqual(await relay(admin, 404, path), { code: 'NOT_FOUND' });
  }
  for (const path of [fundingRoute('bad-id'), route + '?unexpected=1']) {
    assert.deepEqual(await relay(admin, 400, path), { code: 'INVALID_INPUT' });
  }
  assert.equal(upstreamRequests, before);
  const credential = admin.cookie.split('; ').find(cookie => cookie.startsWith('__Host-ss_access=')).split('=')[1];
  assert.deepEqual(await relay(staff, 403, route, { headers: { Authorization: 'Bearer ' + credential, 'x-studio-actor': staff.id } }), { code: 'FORBIDDEN' });
  assert.equal(upstreamRequests - before, 1);
});

test('Purchase funding viewer validates input, displays results, and handles service and session errors', browserTest, async () => {
  const ids = await fundingFixtures();
  await withChrome(origin, ids.full, async browser => {
    // Authenticate in the browser using a fixture session, without adding another API login to the suite's shared rate limit.
    const session = await signIn('admin');
    await browser.go('/');
    for (const pair of session.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go('/');
    await browser.until(`document.querySelector('nav a[href="${fundingPage}"]')`, 'Admin funding navigation');
    await browser.evaluate(`document.querySelector('nav a[href="${fundingPage}"]').click(); true`);
    await browser.until(`location.pathname === "${fundingPage}" && document.querySelector('input[name=purchaseId]:enabled')`, 'funding form');

    const alert = text => `document.querySelector('[role=alert]')?.textContent.includes(${JSON.stringify(text)})`;
    const submit = id => browser.evaluate(`(() => {
      const input = document.querySelector('input[name=purchaseId]');
      input.value = ${JSON.stringify(id)};
      input.form.requestSubmit();
      return true;
    })()`);
    const before = upstreamRequests;
    await submit('invalid');
    await browser.until(alert('Enter a valid Purchase UUID.'), 'client-side UUID validation');
    assert.equal(upstreamRequests, before);
    assert(!browser.responses.some(response => new URL(response.url).pathname.includes('/api/studio/v1/purchases/')));

    await browser.evaluate(`(() => {
      window.originalFundingFetch = window.fetch;
      window.fetch = (...args) => typeof args[0] === 'string' && args[0].startsWith('/api/studio/v1/purchases/')
        ? new Promise((resolve, reject) => { window.releaseFunding = () => window.originalFundingFetch(...args).then(resolve, reject); })
        : window.originalFundingFetch(...args);
      return true;
    })()`);
    await submit(' ' + ids.unfunded.toUpperCase() + ' ');
    await browser.until(`document.querySelector('form[aria-busy=true]') && document.querySelector('[role=status]').textContent.includes('Loading Purchase funding')`, 'loading state');
    assert.equal(await browser.evaluate('document.querySelector(".funding-summary") === null'), true);
    await browser.evaluate('window.fetch = window.originalFundingFetch; window.releaseFunding(); true');

    const fields = () => browser.evaluate(`Object.fromEntries([...document.querySelectorAll('.funding-summary dl > div')]
      .map(row => [row.querySelector('dt').textContent, row.querySelector('dd').textContent.trim()]))`);
    for (const [name, price, allocated, remaining, status] of [
      ['unfunded', '1,250.50', '0.00', '1,250.50', 'Unfunded'],
      ['partial', '500.00', '200.25', '299.75', 'Partially funded'],
      ['full', '500.00', '500.00', '0.00', 'Fully funded'],
      ['complimentary', '0.00', '0.00', '0.00', 'Fully funded'],
    ]) {
      if (name !== 'unfunded') await submit(ids[name]);
      await browser.until(`document.querySelector('.funding-summary')?.textContent.includes("${ids[name]}")`, name + ' result');
      assert.deepEqual(await fields(), {
        'Purchase ID': ids[name], 'Purchase price': 'SAR ' + price, 'Allocated amount': 'SAR ' + allocated,
        'Remaining amount': 'SAR ' + remaining, 'Funding status': status,
      });
      assert(browser.responses.some(response => response.url === origin + '/api/studio/v1/' + fundingRoute(ids[name]) && response.status === 200));
    }

    for (const [id, message] of [
      [randomUUID(), 'This Purchase could not be found.'],
      [ids.overfunded, 'Allocations exceed the frozen Purchase price.'],
      [ids.malformed, 'Purchase funding could not be loaded.'],
    ]) {
      await submit(id);
      await browser.until(alert(message), message);
      assert.equal(await browser.evaluate('document.querySelector(".funding-summary") === null'), true);
    }

    for (const [mockFetch, message] of [
      ["async () => Response.json({ code: 'INVALID_INPUT' }, { status: 400 })", 'Enter a valid Purchase UUID.'],
      ["async () => { throw new TypeError('Network failure'); }", 'Purchase funding is temporarily unavailable.'],
    ]) {
      await browser.evaluate(`window.fetch = ${mockFetch}; true`);
      await submit(ids.full);
      await browser.until(alert(message), message);
    }
    await browser.evaluate(`window.fetch = window.originalFundingFetch;
      [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Try again').click(); true`);
    await browser.until(`document.querySelector('.funding-summary')?.textContent.includes("${ids.full}")`, 'retry result');
    assert.equal(await browser.evaluate(`!/accessToken|refreshToken|__Host-ss_/.test(document.documentElement.outerHTML + document.cookie)`), true);

    const staff = await signIn('noGrant');
    for (const pair of staff.cookie.split('; ')) await browser.setCookie(origin, pair);
    await submit(ids.full);
    await browser.until(alert('Your account does not have access to Purchase funding.'), '403 access-denied state');
    assert.equal(await browser.evaluate('document.querySelector(".funding-summary, input[name=purchaseId]") === null'), true);
    await browser.go('/');
    await browser.until(`document.querySelector('[aria-label="Sign out"]')`, 'Staff catalog');
    assert.equal(await browser.evaluate(`document.querySelector('nav a[href="${fundingPage}"]') === null`), true);

    for (const pair of session.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go(fundingPage);
    await browser.until(`document.querySelector('input[name=purchaseId]:enabled')`, 'authorized form');
    await submit(ids.full);
    await browser.until(`document.querySelector('.funding-summary')?.textContent.includes("${ids.full}")`, 'authorized result');
    await browser.go('/');
    await browser.until(`location.pathname === '/' && document.querySelector('[aria-label="Sign out"]')`, 'return to Catalog');
    for (const pair of staff.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.traverse(-1);
    await browser.until(`location.pathname === "${fundingPage}" && ${alert('Your account does not have access to Purchase funding.')}`,
      'funding history rechecks Admin access');
    assert.equal(await browser.evaluate('document.querySelector(".funding-summary, input[name=purchaseId]") === null'), true);
    assert(browser.lifecycle.filter(event => event.event === 'pageshow' && new URL(event.url).pathname === fundingPage)
      .every(event => !event.visible), 'restored history must conceal the previous funding result');

    // Use a separate Admin session so restoring it cannot rotate the shared fixture's refresh token.
    const expiring = await login('admin');
    for (const pair of expiring.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go(fundingPage);
    await browser.until(`document.querySelector('input[name=purchaseId]:enabled')`, 'authorized form before expiry');
    await submit(ids.full);
    await browser.until(`document.querySelector('.funding-summary')?.textContent.includes("${ids.full}")`, 'funding result before expiry');
    await browser.setCookie(origin, '__Host-ss_access=expired');
    await submit(ids.full);
    await browser.until(`location.pathname === '/' && location.search === '?session=expired'
      && document.querySelector('form [name=email]')
      && document.querySelector('[role=status]')?.textContent.includes('Your session expired. Sign in or restore your session.')
      && [...document.querySelectorAll('button')].some(button => button.textContent === 'Restore existing session')`,
      '401 returns to dashboard sign-in and session restoration');
    assert(browser.responses.some(response => response.url === origin + '/api/studio/v1/' + fundingRoute(ids.full) && response.status === 401));
    assert.equal(await browser.evaluate('document.querySelector(".funding-summary, input[name=purchaseId]") === null'), true);
    await browser.evaluate(`[...document.querySelectorAll('button')].find(button => button.textContent === 'Restore existing session').click(); true`);
    await browser.until(`document.querySelector('[aria-label="Sign out"]') && document.querySelector('nav a[href="${fundingPage}"]')`,
      'existing session restoration returns to Admin Catalog');
    assert.equal(await browser.evaluate('document.querySelector(".funding-summary, input[name=purchaseId]") === null'), true);
  });
});

test('Membership activation relay requires Admin, CSRF, an exact path and an idempotency key', async () => {
  const ids = await fundingFixtures();
  const path = activationRoute(ids.full);
  const admin = await signIn('admin');
  const post = { method: 'POST', payload: {} };
  const before = upstreamRequests;
  assert.deepEqual(await relay({ cookie: '' }, 401, path, post), { code: 'UNAUTHENTICATED' });
  for (const options of [{ csrf: '' }, { source: 'https://foreign.invalid' }]) {
    assert.deepEqual(await relay(admin, 403, path, { ...post, ...options }), { code: 'CSRF_DENIED' });
  }
  assert.deepEqual(await relay(admin, 400, path, { ...post, key: ' ' }), { code: 'INVALID_IDEMPOTENCY_KEY' });
  assert.deepEqual(await relay(admin, 400, path + '?override=true', post), { code: 'INVALID_INPUT' });
  assert.deepEqual(await relay(admin, 404, path + '/extra', post), { code: 'NOT_FOUND' });
  const getActivation = await fetch(origin + '/api/studio/v1/' + path, { headers: { cookie: admin.cookie } });
  assert.equal(getActivation.status, 405);
  assert.equal(getActivation.headers.get('allow'), 'POST');
  assert.equal(upstreamRequests, before);

  for (const account of ['clientManager', 'coach', 'client']) {
    const actor = await signIn(account);
    const credential = admin.cookie.split('; ').find(cookie => cookie.startsWith('__Host-ss_access=')).split('=')[1];
    assert.deepEqual(await relay(actor, 403, path, { ...post, headers: { Authorization: 'Bearer ' + credential, 'x-studio-actor': actor.id } }), { code: 'FORBIDDEN' });
    assert.deepEqual(await relay(actor, 403, membershipRoute(ids.full)), { code: 'FORBIDDEN' });
    const page = await fetch(origin + fundingPage, { headers: { cookie: actor.cookie } });
    assert.doesNotMatch(await page.text(), /Confirm activation|Activate membership/);
  }
  assert.deepEqual(await relay(admin, 200, membershipRoute(ids.full)), { membershipId: null, status: 'NOT_CREATED' });
  assert.deepEqual(await relay(admin, 409, activationRoute(ids.partial), post), { code: 'ACTIVATION_OVERRIDE_REQUIRED' });
  const write = { ...post, key: randomUUID() };
  const result = await relay(admin, 200, path, write);
  assert.equal(result.membership.status, 'ACTIVE');
  assert.equal(result.membership.purchaseId, ids.full);
  assert.equal(result.overrideUsed, false);
  assert.equal(result.overrideReason, undefined);
  assert.deepEqual(await relay(admin, 200, path, write), result);
  assert.deepEqual(await relay(admin, 200, membershipRoute(ids.full)), { membershipId: result.membership.id, status: 'ACTIVE' });
});

test('Membership activation in Chrome confirms full, partial, unfunded, and complimentary purchases', browserTest, async () => {
  const ids = await fundingFixtures();
  const startingMember = await fixture.membership.findUniqueOrThrow({ where: { purchaseId: ids.complimentary } });
  const admin = await signIn('admin');
  await withChrome(origin, ids.full, async browser => {
    await browser.go('/');
    for (const pair of admin.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go(fundingPage);
    const selector = '.membership-activation';
    const findButton = text => `[...document.querySelectorAll('${selector} button')].find(button => button.textContent.trim() === "${text}")`;
    const click = async text => {
      await browser.until(`!!${findButton(text)}`, text);
      await browser.evaluate(`${findButton(text)}.click(); true`);
    };
    const lookup = async id => {
      await browser.until('document.querySelector("input[name=purchaseId]:enabled")', 'purchase lookup');
      await browser.evaluate(`var lookupInput = document.querySelector('input[name=purchaseId]'); lookupInput.value = "${id}"; lookupInput.form.requestSubmit(); true`);
      await browser.until(`document.querySelector(".funding-summary")?.textContent.includes("${id}")`, 'purchase summary');
    };
    for (const name of ['full', 'partial', 'unfunded', 'complimentary']) {
      const id = ids[name];
      await lookup(id);
      await browser.until(`document.querySelector('${selector}')?.textContent.includes('Pending activation')`, name + ' pending');
      assert.equal(browser.responses.filter(response => response.url.endsWith('/' + activationRoute(id))).length, 0);
      await click('Activate membership');
      await browser.until(`document.querySelector('${selector} h3')?.textContent.includes('Confirm membership activation')`, 'confirmation');
      assert.equal((await fixture.membership.findUnique({ where: { purchaseId: id } }))?.status,
        name === 'complimentary' ? 'PENDING_ACTIVATION' : undefined);
      if (name === 'full') {
        await click('Cancel');
        await click('Activate membership');
      }
      if (name === 'partial' || name === 'unfunded') {
        assert.equal(await browser.evaluate(`${findButton('Confirm activation')}.disabled`), true);
        await browser.evaluate(`document.querySelector('${selector} input[type=checkbox]').click(); true`);
        await browser.until(`document.querySelector('${selector} textarea')`, 'override reason');
        assert.equal(await browser.evaluate(`${findButton('Confirm activation')}.disabled`), true);
        await browser.evaluate(`(() => {
          const field = document.querySelector('${selector} textarea');
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, 'Admin approved the requested start.');
          field.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        })()`);
      } else {
        assert.equal(await browser.evaluate(`document.querySelector('${selector} input[type=checkbox]') === null`), true);
        if (name === 'complimentary') assert.match(await browser.evaluate(`document.querySelector('${selector}').textContent`), /No payment is required/);
      }
      await browser.until(`!${findButton('Confirm activation')}.disabled`, 'confirm enabled');
      await click('Confirm activation');
      await browser.until(`document.querySelector('${selector} [role=status]')?.textContent.includes('Membership activated')`, name + ' activation success');
      const membership = await fixture.membership.findUniqueOrThrow({ where: { purchaseId: id } });
      assert.equal(membership.status, 'ACTIVE');
      if (name === 'complimentary') assert.equal(membership.id, startingMember.id);
    }
    await browser.go(fundingPage);
    await lookup(ids.full);
    await browser.until(`document.querySelector('${selector}')?.textContent.includes('Active')`, 'active after refresh');
    assert.equal(await browser.evaluate(`!!${findButton('Activate membership')}`), false);
  });
});

test('Membership activation in Chrome reports stale funding and can refresh before confirmation', browserTest, async () => {
  const ids = await fundingFixtures();
  const admin = await signIn('admin');
  await withChrome(origin, ids.full, async browser => {
    await browser.go('/');
    for (const pair of admin.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go(fundingPage);
    await browser.until('document.querySelector("input[name=purchaseId]:enabled")', 'purchase lookup');
    await browser.evaluate(`const input = document.querySelector('input[name=purchaseId]');
      input.value = "${ids.full}"; input.form.requestSubmit(); true`);
    const activate = `[...document.querySelectorAll('.membership-activation button')].find(button => button.textContent === 'Activate membership')`;
    await browser.until(`!!${activate}`, 'activation available');
    await browser.evaluate(`${activate}.click(); true`);
    const purchase = await fixture.purchase.findUniqueOrThrow({ where: { id: ids.full } });
    const payment = await fixture.payment.create({ data: {
      intakeId: randomUUID(), clientId: purchase.clientId, recordedById: purchase.acceptedById, amount: 1,
      currency: 'SAR', method: 'CASH', status: 'VERIFIED', receivedAt: new Date(),
      verifiedById: purchase.acceptedById, verifiedAt: new Date(),
    } });
    await require('../../backend/test/payment-authorization-fixture.cjs')(fixture,payment.id,purchase.acceptedById);
    await fixture.$executeRaw`ALTER TABLE payment_allocation DISABLE TRIGGER payment_guard_allocation`;
    try{await fixture.$executeRaw`INSERT INTO payment_allocation (payment_id, purchase_id, amount, allocated_by,currency)
      VALUES (${payment.id}::uuid, ${purchase.id}::uuid, 1, ${purchase.acceptedById}::uuid,'SAR')`;}finally{await fixture.$executeRaw`ALTER TABLE payment_allocation ENABLE TRIGGER payment_guard_allocation`;}
    await browser.evaluate(`document.querySelector('.activation-confirmation button[type=submit]').click(); true`);
    const alert = text => `document.querySelector('[role=alert]')?.textContent.includes("${text}")`;
    await browser.until(alert('Activation could not proceed'), 'stale funding error');
    assert.equal(await fixture.membership.count({ where: { purchaseId: purchase.id } }), 0);
    await browser.evaluate(`document.querySelector('.membership-activation button').click(); true`);
    await browser.until(alert('Funding information cannot be displayed'), 'funding conflict after refresh');
  });
});

const schedulingPage = '/scheduling';
const scheduleApi = 'scheduling/sessions';
const nextSessionTime = (minutes = 0) => new Date(Date.now() + 48 * 3600_000 + minutes * 60_000).toISOString();
const scheduleWindow = () => '?from=' + encodeURIComponent(nextSessionTime(-1440)) + '&until=' + encodeURIComponent(nextSessionTime(1440));

async function dashboardScheduleFixture(admin) {
  const { sessionTypeId } = await relay(admin, 201, 'session-types', {
    method: 'POST', payload: { code: 'DASH-SCHED-' + randomUUID().slice(0, 8), name: 'Schedule fixture', mode: 'GROUP' },
  });
  const coach = await fixture.user.findUniqueOrThrow({ where: { normalizedEmail: email('coach') } });
  return { sessionTypeId, coachId: coach.id };
}

test('Scheduling relay and Admin workspace support settings, assignment, editing, conflicts and cancellation', async () => {
  const admin = await signIn('admin');
  const { sessionTypeId, coachId } = await dashboardScheduleFixture(admin);
  const settingsPath = 'scheduling/settings/' + sessionTypeId;
  const q = scheduleWindow();
  const body = { sessionTypeId, coachId, startsAt: nextSessionTime() };
  const settings = { method: 'PATCH', payload: { durationMinutes: 60, bufferMinutes: 10, groupCapacity: 6 } };
  const create = { method: 'POST', payload: body };
  const page = await fetch(origin + schedulingPage, { headers: { cookie: admin.cookie } });
  assert.match(await page.text(), /Scheduling settings/);
  const before = upstreamRequests;
  assert.deepEqual(await relay(admin, 403, settingsPath, { ...settings, source: 'https://invalid.example' }), { code: 'CSRF_DENIED' });
  assert.deepEqual(await relay(admin, 403, scheduleApi, { ...create, csrf: '' }), { code: 'CSRF_DENIED' });
  assert.deepEqual(await relay(admin, 400, scheduleApi, { ...create, key: '' }), { code: 'INVALID_IDEMPOTENCY_KEY' });
  assert.deepEqual(await relay(admin, 404, scheduleApi + '/bad-id/cancel', create), { code: 'NOT_FOUND' });
  assert.deepEqual(await relay(admin, 400, scheduleApi + q + '&extra=yes'), { code: 'INVALID_INPUT' });
  assert.equal(upstreamRequests, before);
  assert.equal((await relay(admin, 403, 'scheduling/my-sessions' + q)).code, 'FORBIDDEN');
  await relay({ cookie: '' }, 401, scheduleApi + q);
  for (const role of ['noGrant', 'coach', 'client']) {
    const actor = await signIn(role);
    const protectedPage = await fetch(origin + schedulingPage, { headers: { cookie: actor.cookie } });
    const html = await protectedPage.text();
    assert.match(html, /Your account does not have access to Scheduling/);
    assert.doesNotMatch(html, /Scheduling settings/);
    await relay(actor, 403, scheduleApi + q);
    await relay(actor, 403, scheduleApi, create);
  }

  await relay(admin, 204, settingsPath, settings);
  const defaults = await relay(admin, 200, 'scheduling/settings');
  assert(defaults.some(row => row.sessionTypeId === sessionTypeId && row.bufferMinutes === 10));
  const coaches = await relay(admin, 200, 'scheduling/coaches');
  assert(coaches.some(row => row.id === coachId));
  const { sessionId } = await relay(admin, 201, scheduleApi, create);
  assert.equal((await relay(admin, 409, scheduleApi, create)).code, 'COACH_SCHEDULE_CONFLICT');
  const idPath = scheduleApi + '/' + sessionId;
  const startsAt = new Date(Date.parse(body.startsAt) + 20 * 60_000).toISOString();
  await relay(admin, 204, idPath, { method: 'PATCH', payload: { coachId, startsAt, expectedRevision: 1 } });
  const listing = await relay(admin, 200, scheduleApi + q + '&coachId=' + coachId);
  const edited = listing.items.find(row => row.id === sessionId);
  assert.equal(edited.startsAt, startsAt);
  assert.equal(edited.revision, 2);
  assert.equal(edited.bufferMinutes, 10);
  await relay(admin, 204, idPath + '/cancel', { method: 'POST', payload: { expectedRevision: 2, reason: 'Schedule fixture changed' } });
  assert.equal((await relay(admin, 200, scheduleApi + q)).items.find(row => row.id === sessionId).status, 'CANCELLED');
});

test('Scheduling in Chrome protects navigation and handles conflicts, cancellation and session expiry', browserTest, async () => {
  const admin = await signIn('admin');
  const { sessionTypeId, coachId } = await dashboardScheduleFixture(admin);
  const startsAt = nextSessionTime(180);
  await withChrome(origin, 'Schedule fixture', async browser => {
    await browser.go('/');
    for (const pair of admin.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go('/');
    await browser.until(`document.querySelector('nav a[href="/scheduling"]')`, 'Admin scheduling navigation');
    await browser.evaluate(`document.querySelector('nav a[href="/scheduling"]').click(); true`);
    const settingsSelect = 'document.querySelector("#settings-heading + label select:enabled")';
    await browser.until(settingsSelect, 'settings type selection');
    await browser.evaluate(`(() => {
      const select = ${settingsSelect};
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, "${sessionTypeId}");
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);
    const settingsForm = `document.querySelector('form[aria-label="Scheduling settings"]')`;
    await browser.until(settingsForm, 'settings form');
    await browser.evaluate(`(() => {
      const form = ${settingsForm};
      form.elements.durationMinutes.value = "60";
      form.elements.bufferMinutes.value = "10";
      form.elements.groupCapacity.value = "7";
      form.requestSubmit();
      return true;
    })()`);
    const createButton = '[...document.querySelectorAll("button")].find(button => button.textContent === "Create session" && !button.disabled)';
    const editor = `document.querySelector('form[aria-label="Session editor"]')`;
    const localStart = new Date(Date.parse(startsAt) + 3 * 60 * 60_000).toISOString().slice(0, -1);
    const create = async () => {
      await browser.until(createButton, 'create session action');
      await browser.evaluate(`${createButton}.click(); true`);
      await browser.until(editor, 'session editor');
      await browser.evaluate(`(() => {
        const form = ${editor};
        form.elements.sessionTypeId.value = "${sessionTypeId}";
        form.elements.coachId.value = "${coachId}";
        form.elements.startsAt.value = "${localStart}";
        form.requestSubmit();
        return true;
      })()`);
    };
    await create();
    await browser.until(`document.querySelector(".notice.success")?.textContent.includes("Session scheduled")`, 'creation success');
    await create();
    await browser.until(`document.querySelector("[role=alert]")?.textContent.includes("post-session buffer")`, 'conflict feedback');

    const rowButton = text => `[...document.querySelectorAll(".schedule-table button")].find(button => !button.disabled && button.textContent === "${text}")`;
    await browser.evaluate(`${rowButton('Edit')}.click(); true`);
    await browser.until(`${editor}?.textContent.includes("Edit session")`, 'edit session');
    const later = new Date(Date.parse(localStart + 'Z') + 30 * 60_000).toISOString().slice(0, -1);
    await browser.evaluate(`(() => { const form = ${editor}; form.elements.startsAt.value = "${later}"; form.requestSubmit(); return true; })()`);
    await browser.until(`document.querySelector(".notice.success")?.textContent.includes("Session updated")`, 'edit success');
    await browser.until(rowButton('Cancel'), 'cancel session action');
    await browser.evaluate(`${rowButton('Cancel')}.click(); true`);
    await browser.until(`${editor}?.elements.reason`, 'cancel confirmation');
    await browser.evaluate(`(() => { const form = ${editor}; form.elements.reason.value = "Coach unavailable"; form.requestSubmit(); return true; })()`);
    await browser.until(`document.querySelector(".schedule-table")?.textContent.includes("Cancelled")`, 'cancellation success');

    // Invalidate only the access cookie to exercise the 401 redirect with a refresh session still present.
    await browser.setCookie(origin, '__Host-ss_access=invalid');
    await browser.evaluate(`document.querySelector('form[aria-label="Schedule filters"]').requestSubmit(); true`);
    await browser.until('location.pathname === "/" && location.search === "?session=expired"', 'expired scheduling session');
    const staff = await signIn('noGrant');
    for (const pair of staff.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go(schedulingPage);
    await browser.until(`document.querySelector("[role=alert]")?.textContent.includes("does not have access to Scheduling")`, 'Staff page denial');
    assert.equal(await browser.evaluate('document.querySelector("#settings-heading") === null'), true);
  });
});

const bookingsPath = '/bookings';
const bookingApi = 'bookings';
const bookingQuery = id => '?scheduledSessionId=' + id;
const approvalPath = id => bookingApi + '/' + id + '/approve';

async function dashboardBookingFixture(adminSession) {
  const admin = adminSession ?? await signIn('admin');
  const { sessionTypeId } = await dashboardScheduleFixture(admin);
  const { id: coachId } = await fixture.user.create({ data: {
    normalizedEmail: randomUUID() + '@coach.example', role: 'COACH', accountState: 'ACTIVE',
    emailVerifiedAt: new Date(), coach: { create: { displayName: 'Booking Coach' } },
  } });
  const [{ id: adminId }, { id: clientId }, { id: otherClient }] = await Promise.all(['admin', 'client', 'clientSecond'].map(key =>
    fixture.user.findUniqueOrThrow({ where: { normalizedEmail: email(key) }, select: { id: true } })));
  const bookingStart = new Date(nextSessionTime(480));
  const scheduledSession = await fixture.scheduledSession.create({ data: {
    sessionTypeId, coachId, startsAt: bookingStart, endsAt: new Date(+bookingStart + 3600_000), bufferMinutes: 0, capacity: 1,
  } });
  const dateInRiyadh = instant => new Date(new Intl.DateTimeFormat('en-CA', {
    dateStyle: 'short', timeZone: 'Asia/Riyadh',
  }).format(instant) + 'T00:00:00Z');
  async function activate(clientId, kind, expired = false) {
    const offer = await fixture.package.create({ data: { code: 'DASH-BOOK-' + randomUUID().slice(0, 8).toUpperCase() } });
    const activatedAt = new Date(Date.now() - (expired ? 4 * 86400_000 : 86400_000));
    const initialSessionAllowance = kind === 'SESSION' ? 2 : null;
    const version = await fixture.packageVersion.create({ data: {
      packageId: offer.id, version: 1, name: (expired ? 'Expired ' : '') + kind + ' booking package', description: 'Private fixture terms',
      kind, price: '0.00', validityDays: expired ? 1 : 6, sessionAllowance: initialSessionAllowance,
      eligibility: { create: { sessionTypeId } },
    } });
    await fixture.packageVersion.update({ where: { id: version.id }, data: { publishedAt: activatedAt } });
    const [{ terms }] = await fixture.$queryRaw`SELECT purchase_terms_for_version(${version.id}::uuid) AS terms`;
    const { membership } = await fixture.purchase.create({ data: {
      packageVersionId: version.id, clientId, acceptedById: adminId, acceptedAt: activatedAt, terms, type: 'COMPLIMENTARY',
      acceptance: { create: { agreementMethod: 'VERBAL_AGREEMENT', agreementEvidence: 'Private fixture', purpose: 'Fixture' } },
      membership: { create: { status: 'ACTIVE', activatedAt, validFrom: dateInRiyadh(activatedAt),
        validThrough: dateInRiyadh(new Date(+activatedAt + (expired ? 0 : 5 * 86400_000))), initialSessionAllowance } },
    }, select: { membership: true } });
    await require('../../backend/test/entitlement-fixture.cjs')(fixture,membership,adminId);
    return membership;
  }
  const membership = await activate(clientId, 'SESSION');
  const time = await activate(clientId, 'TIME');
  const expired = await activate(clientId, 'TIME', true);
  const otherMembership = await activate(otherClient, 'SESSION');
  return { admin, session: scheduledSession, clientId, otherClient, membership, time, expired, otherMembership };
}

test('Booking relay enforces Admin, CSRF, exact methods and paths, and financial field redaction', async () => {
  const { admin, session, clientId, membership } = await dashboardBookingFixture();
  const q = bookingQuery(session.id);
  const choicesPath = 'clients/' + clientId + '/booking-memberships';
  const body = { clientId, membershipId: membership.id, scheduledSessionId: session.id };
  const create = { method: 'POST', payload: body };
  const page = await fetch(origin + bookingsPath, { headers: { cookie: admin.cookie } });
  assert.match(page.headers.get('cache-control'), /no-store/);
  assert.match(await page.text(), /Select a scheduled session/);
  const before = upstreamRequests;
  assert.deepEqual(await relay(admin, 403, bookingApi, { ...create, source: 'https://invalid.example' }), { code: 'CSRF_DENIED' });
  assert.deepEqual(await relay(admin, 403, bookingApi, { ...create, csrf: '' }), { code: 'CSRF_DENIED' });
  assert.deepEqual(await relay(admin, 400, bookingApi, { ...create, key: '' }), { code: 'INVALID_IDEMPOTENCY_KEY' });
  assert.deepEqual(await relay(admin, 404, 'bookings/not-a-uuid/approve', { method: 'POST' }), { code: 'NOT_FOUND' });
  assert.deepEqual(await relay(admin, 404, 'bookings/' + session.id + '/reschedule', create), { code: 'NOT_FOUND' });
  for (const method of ['HEAD', 'OPTIONS', 'PUT', 'POST', 'DELETE', 'PATCH']) {
    await relay(admin, 405, choicesPath + q, { method });
  }
  for (const path of [bookingApi, bookingApi + q + '&scheduledSessionId=' + session.id, choicesPath + q + '&after=' + session.id]) {
    assert.deepEqual(await relay(admin, 400, path), { code: 'INVALID_INPUT' });
  }
  assert.equal(upstreamRequests, before);
  await relay({ cookie: '' }, 401, bookingApi + q);
  for (const role of ['noGrant', 'clientManager', 'coach', 'client']) {
    const actor = await signIn(role);
    const denied = await fetch(origin + bookingsPath, { headers: { cookie: actor.cookie } });
    assert.match(await denied.text(), /Your account does not have access to Booking management/);
    await relay(actor, 403, bookingApi + q);
    await relay(actor, 403, choicesPath + q);
    await relay(actor, 403, bookingApi, create);
    for (const action of ['approve', 'reject', 'cancel']) {
      await relay(actor, 403, 'bookings/' + session.id + '/' + action,
        { method: 'POST', ...(action === 'approve' ? {} : { payload: { reason: 'Fixture' } }) });
    }
  }
  const choices = await relay(admin, 200, choicesPath + q);
  assert(choices.some(choice => choice.membershipId === membership.id && choice.eligible));
  assert(choices.some(choice => choice.reason === 'MEMBERSHIP_EXPIRED'));
  assert.doesNotMatch(JSON.stringify(choices), /price|currency|payment|allocation|purchaseId|Private fixture/i);
  const { bookingId } = await relay(admin, 201, bookingApi, create);
  assert.equal((await relay(admin, 409, bookingApi, create)).code, 'BOOKING_ALREADY_EXISTS');
  await relay(admin, 204, approvalPath(bookingId), { method: 'POST' });
  const history = await relay(admin, 200, bookingApi + q);
  assert.equal(history.session.confirmedBookingCount, 1);
  assert.equal(history.items[0].status, 'CONFIRMED');
  assert.equal(history.items[0].membershipId, membership.id);
  assert.doesNotMatch(JSON.stringify(history), /price|currency|payment|allocation|purchaseId|Private fixture/i);
  await relay(admin, 204, bookingApi + '/' + bookingId + '/cancel', { method: 'POST', payload: { reason: 'Keep fixture history' } });
});

async function bookingBrowserSelect(browser, selector, id) {
  await browser.until(`document.querySelector(${JSON.stringify(selector)})?.querySelector("option[value='${id}']:enabled")`,
    'selectable booking option');
  await browser.evaluate(`(() => {
    const select = document.querySelector(${JSON.stringify(selector)});
    select.value = ${JSON.stringify(id)};
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
}

const bookingButton = text => `[...document.querySelectorAll('button')].find(button => !button.disabled && button.textContent === ${JSON.stringify(text)})`;
const bookingVisible = text => `document.querySelector('[aria-label="Session bookings"]')?.textContent.includes(${JSON.stringify(text)})`;

test('Booking management in Chrome displays transitions and handles stale conflicts and session expiry', browserTest, async () => {
  const { admin, session, clientId, otherClient, membership, time, otherMembership } = await dashboardBookingFixture();
  const { bookingId: otherBooking } = await relay(admin, 201, bookingApi, {
    method: 'POST', payload: { clientId: otherClient, membershipId: otherMembership.id, scheduledSessionId: session.id },
  });
  await withChrome(origin, clientName('client'), async browser => {
    for (const pair of admin.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go(schedulingPage);
    const link = `document.querySelector('a[href="/bookings?scheduledSessionId=${session.id}"]')`;
    await browser.until(link, 'Bookings link from Scheduling');
    await browser.evaluate(`${link}.click(); true`);
    await browser.until(bookingVisible('0 of 1 seats occupied'), 'available seat');
    await browser.evaluate(`(() => {
      const form = document.querySelector('form[aria-label="Find Client"]');
      form.elements.clientSearch.value = ${JSON.stringify(email('client'))};
      form.requestSubmit();
      return true;
    })()`);
    const clientSelect = '[aria-label="Session bookings"] > label select';
    const membershipSelect = '[aria-label="Create booking"] select';
    const createButton = 'Create pending booking';
    await bookingBrowserSelect(browser, clientSelect, clientId);
    await browser.until(bookingVisible('Membership has expired.'), 'expired membership reason');
    assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(membershipSelect)}).value`), '');
    assert.equal(await browser.evaluate(`Boolean(${bookingButton(createButton)})`), false);
    await bookingBrowserSelect(browser, membershipSelect, membership.id);

    async function click(text) {
      const target = bookingButton(text);
      await browser.until(target, text);
      await browser.evaluate(`${target}.click(); true`);
    }

    await click(createButton);
    await browser.until(bookingVisible('Booking created as pending.'), 'new pending booking');
    const own = await fixture.booking.findFirstOrThrow({ where: { scheduledSessionId: session.id, clientId } });
    assert.equal(own.membershipId, membership.id);
    assert.equal(own.status, 'PENDING');

    // Use a separate writer so the open dashboard still shows an available seat.
    await relay(admin, 204, approvalPath(otherBooking), { method: 'POST' });
    const ownApprove = `[...document.querySelectorAll('tr')].find(row =>
      row.querySelector('a[href="/clients/${clientId}"]'))?.querySelector('button:first-of-type:enabled')`;
    await browser.until(ownApprove, 'pending booking approval');
    await browser.evaluate(`${ownApprove}.click(); true`);
    await browser.until(bookingVisible('Capacity may have changed'), 'capacity conflict');
    await browser.until(bookingVisible('1 of 1 seats occupied'), 'reloaded capacity');
    await relay(admin, 204, bookingApi + '/' + otherBooking + '/cancel', { method: 'POST', payload: { reason: 'Seat released' } });
    await click('Refresh bookings');
    await browser.until(bookingVisible('0 of 1 seats occupied'), 'released capacity');

    // Simulate an open dashboard whose selected session has since started.
    await fixture.scheduledSession.update({ where: { id: session.id }, data: {
      startsAt: new Date(+session.startsAt - 4 * 86400_000), endsAt: new Date(+session.endsAt - 4 * 86400_000),
    } });
    await click('Approve');
    await browser.until(bookingVisible('The scheduled session has already started.'), 'started session conflict');
    assert.equal((await fixture.booking.findUniqueOrThrow({ where: { id: own.id } })).status, 'PENDING');
    await fixture.scheduledSession.update({ where: { id: session.id }, data: { startsAt: session.startsAt, endsAt: session.endsAt } });

    await fixture.membership.update({ where: { id: membership.id }, data: { validThrough: membership.validFrom } });
    await click('Approve');
    await browser.until(bookingVisible('no longer eligible for this session'), 'membership conflict');
    assert.equal((await fixture.booking.findUniqueOrThrow({ where: { id: own.id } })).status, 'PENDING');
    await fixture.membership.update({ where: { id: membership.id }, data: { validThrough: membership.validThrough } });
    await click('Approve');
    await browser.until(bookingVisible('Booking confirmed.'), 'confirmation displayed');

    const move = (offset, expectedRevision) => relay(admin, 204, scheduleApi + '/' + session.id, {
      method: 'PATCH', payload: { expectedRevision, coachId: session.coachId, startsAt: new Date(+session.startsAt + offset).toISOString() },
    });
    await move(10 * 86400_000, 1);
    await click('Refresh bookings');
    await browser.until(bookingVisible('Admin review required.'), 'review flag after move');
    assert(await browser.evaluate(bookingVisible('1 of 1 seats occupied')));

    const decision = "document.querySelector('form[aria-label=\"Booking decision\"]')";
    async function reason(action, value) {
      await click(action);
      await browser.until(`${decision}?.elements.reason`, 'booking reason form');
      await browser.evaluate(`(() => {
        const form = ${decision};
        form.elements.reason.value = ${JSON.stringify(value)};
        form.requestSubmit();
        return true;
      })()`);
    }
    await reason('Cancel booking', 'Membership no longer covers the moved session');
    await browser.until(bookingVisible('Booking cancelled.'), 'cancelled booking');
    await move(0, 2);
    await click('Refresh bookings');
    await bookingBrowserSelect(browser, membershipSelect, time.id);
    await click(createButton);
    await browser.until(bookingVisible('Booking created as pending.'), 'pending replacement');
    await reason('Reject', 'Client no longer wants to attend');
    await browser.until(bookingVisible('Booking rejected.'), 'rejection displayed');
    const terminal = await fixture.auditLog.findMany({
      where: { targetType: 'BOOKING', reason: { in: ['Membership no longer covers the moved session', 'Client no longer wants to attend'] } },
    });
    assert.deepEqual(terminal.map(row => row.action).sort(), ['BOOKING_CANCELLED', 'BOOKING_REJECTED']);

    await relay(admin, 204, scheduleApi + '/' + session.id + '/cancel', {
      method: 'POST', payload: { expectedRevision: 3, reason: 'Fixture finished' },
    });
    await click('Refresh bookings');
    await browser.until(bookingVisible('The scheduled session was cancelled.'), 'cancelled ScheduledSession');
    await browser.setCookie(origin, '__Host-ss_access=invalid');
    await click('Refresh bookings');
    await browser.until('location.pathname === "/" && location.search === "?session=expired"', 'expired booking session');
  });
});

test('Booking management in Chrome protects history after switching to a Staff account', browserTest, async t => {
  const { admin, session, clientId, membership } = await dashboardBookingFixture();
  await relay(admin, 201, bookingApi, { method: 'POST', payload: { clientId, membershipId: membership.id, scheduledSessionId: session.id } });
  await withChrome(origin, clientName('client'), async browser => {
    for (const pair of admin.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go(bookingsPath + bookingQuery(session.id));
    await browser.until(bookingVisible(clientName('client')), 'Admin booking data');
    await browser.evaluate(`document.querySelector('nav a[href="/"]').click(); true`);
    await browserSignOut(browser);
    await browserSignIn(browser, 'noGrant');
    await traverseHistory(t, browser, 'Back', bookingsPath,
      alertIs('Your account does not have access to Booking management.'), { denied: true, fresh: true });
    assert.equal(await browser.evaluate(`document.querySelector('[aria-label="Session bookings"]') === null`), true);
  });
});

const attendancePage = '/attendance';
const attendanceDetail = id => 'attendance/sessions/' + id;
const attendanceLink = id => attendancePage + bookingQuery(id);
const attendanceVisible = text => `document.querySelector('[aria-label="Attendance policy workspace"]')?.textContent.includes(${JSON.stringify(text)})`;

async function dashboardAttendanceFixture(minutesAgo, adminSession) {
  const { admin, session, clientId, otherClient, membership, otherMembership } = await dashboardBookingFixture(adminSession);
  const { id: coachId } = await fixture.user.findUniqueOrThrow({ where: { normalizedEmail: email('coach') } });
  let startsAt = new Date(Date.now() - minutesAgo * 60_000);
  while(await fixture.scheduledSession.findFirst({where:{coachId,cancelledAt:null,startsAt:{lt:new Date(+startsAt+3600000)},endsAt:{gt:startsAt}},select:{id:true}}))startsAt=new Date(+startsAt-3660000);
  const endsAt = new Date(+startsAt + 60 * 60_000);
  const own = await fixture.scheduledSession.update({ where: { id: session.id }, data: { coachId, startsAt, endsAt } });
  const foreign = await fixture.scheduledSession.create({ data: {
    coachId: session.coachId, sessionTypeId: session.sessionTypeId, startsAt, endsAt, capacity: 1, bufferMinutes: 0,
  } });
  const confirmed = await fixture.booking.create({ data: {
    clientId, membershipId: membership.id, scheduledSessionId: own.id, status: 'CONFIRMED',
  } });
  await fixture.booking.create({ data: {
    clientId: otherClient, membershipId: otherMembership.id, scheduledSessionId: own.id, status: 'PENDING',
  } });
  return { admin, coach: await signIn('coach'), own, foreign, confirmed };
}

test('Attendance relay enforces exact scope, methods, projection and write protections', async () => {
  const { admin, coach, own, foreign, confirmed } = await dashboardAttendanceFixture(180);
  const path = attendanceDetail(own.id);
  const submit = path + '/submit';
  const payload = { expectedScheduleRevision: own.revision,
    entries: [{ bookingId: confirmed.id, expectedRevision: 0, outcome: 'ATTENDED' }] };
  const post = { method: 'POST', payload, key: randomUUID() };
  const before = upstreamRequests;
  await relay(coach, 404, 'attendance/sessions/bad-id');
  await relay(coach, 404, path + '/verify', post);
  await relay(coach, 405, path, post);
  await relay(coach, 405, path, { method: 'OPTIONS' });
  const wrongMethod = await fetch(origin + '/api/studio/v1/' + submit);
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get('allow'), 'POST');
  assert.equal(wrongMethod.headers.get('cache-control'), 'no-store');
  await relay(coach, 400, path + '?limit=2&limit=3');
  await relay(coach, 400, 'scheduling/my-sessions' + scheduleWindow() + '&coachId=' + own.coachId);
  await relay(coach, 400, submit + '?extra=yes', post);
  assert.deepEqual(await relay(coach, 403, submit, { ...post, source: 'https://invalid.example' }), { code: 'CSRF_DENIED' });
  const forgedHost = await new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const request = httpRequest(origin + '/api/studio/v1/' + submit, {
      method: 'POST', headers: { host: 'invalid.example', origin, cookie: coach.cookie, 'x-csrf-token': coach.csrf,
        'idempotency-key': post.key, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
    }, response => {
      let raw = '';
      response.setEncoding('utf8').on('data', chunk => { raw += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, cache: response.headers['cache-control'], raw }));
      response.on('error', reject);
    });
    request.on('error', reject);
    request.end(body);
  });
  assert.deepEqual(forgedHost, { status: 403, cache: 'no-store', raw: '{"code":"CSRF_DENIED"}' });
  assert.deepEqual(await relay(coach, 403, submit, { ...post, csrf: admin.csrf }), { code: 'CSRF_DENIED' });
  assert.deepEqual(await relay(coach, 400, submit, { ...post, key: '' }), { code: 'INVALID_IDEMPOTENCY_KEY' });
  await relay(coach, 413, submit, { ...post, payload: { fields: 'x'.repeat(17_000) } });
  assert.equal(upstreamRequests, before);
  await relay({ cookie: '' }, 401, path);
  await relay(coach, 404, attendanceDetail(foreign.id));
  await relay(admin, 403, submit, post);
  const roster = await relay(coach, 200, path);
  assert.deepEqual(roster.items, [{ bookingId: confirmed.id, clientDisplayName: clientName('client'),
    bookingStatus: 'CONFIRMED', revision: 0, outcome: null, reviewStatus: 'UNSUBMITTED', submittedAt: null }]);
  assert.doesNotMatch(JSON.stringify(roster), /membership|payment|purchase|commission|private fixture/i);
  await relay(coach, 204, submit, post);
  await relay(coach, 204, submit, post);
  assert.equal((await relay(admin, 200, path)).items[0].reviewStatus, 'PENDING_REVIEW');
  assert.equal(await fixture.attendanceRevision.count({ where: { bookingId: confirmed.id } }), 1);
});

test('Attendance in Chrome supports Coach submission and Admin read-only review, including account switch', browserTest, async t => {
  const { admin, coach, own, foreign, confirmed } = await dashboardAttendanceFixture(90, await login('admin'));
  const staff = await signIn('noGrant');
  await withChrome(origin, clientName('client'), async browser => {
    async function useSession(actor) {
      for (const pair of actor.cookie.split('; ')) await browser.setCookie(origin, pair);
    }
    await useSession(coach);
    await browser.go('/');
    await browser.until(`document.querySelector('a[href="/attendance"]')?.textContent === 'Attendance'`, 'Coach attendance link');
    await browser.evaluate(`document.querySelector('a[href="/attendance"]').click(); true`);
    const ownLink = `document.querySelector('a[href="${attendanceLink(own.id)}"]')`;
    await browser.until(ownLink, 'assigned session on Coach list');
    assert.equal(await browser.evaluate(`!!document.querySelector('a[href="${attendanceLink(foreign.id)}"]')`), false);
    await browser.evaluate(ownLink + '.click(); true');
    await browser.until(attendanceVisible(clientName('client')), 'confirmed attendance roster');
    assert.equal(await browser.evaluate(`!!(${attendanceVisible(clientName('clientSecond'))})`), false);
    await browser.until(`[...document.querySelectorAll('button')].some(b=>b.textContent==='Submit for review'&&!b.disabled)`,'approved attendance form');
    await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Submit for review').click();true`);
    await browser.until(attendanceVisible('pending review'),'pending attendance after submission refresh');
    assert.equal(await fixture.attendanceRevision.count({ where: { bookingId: confirmed.id } }), 1);

    await browser.go(attendanceLink(foreign.id));
    await browser.until(alertIs('This scheduled session or participant could not be found.'), 'cross-Coach direct URL denial');
    assert.equal(await browser.evaluate(`document.querySelector('[aria-label="Attendance policy workspace"] table') === null`), true);

    await useSession(admin);
    await browser.go(schedulingPage);
    const reviewLink = `document.querySelector('a[href="${attendanceLink(own.id)}"]')`;
    const riyadhDate = new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeZone: 'Asia/Riyadh' }).format(own.startsAt);
    await browser.until(`document.querySelector('form[aria-label="Schedule filters"] input[name=from]:enabled')`, 'Admin scheduling filters');
    await browser.evaluate(`(() => {
      const filter = document.querySelector('form[aria-label="Schedule filters"]');
      filter.elements.from.value = ${JSON.stringify(riyadhDate)};
      filter.requestSubmit();
      return true;
    })()`);
    await browser.until(reviewLink, 'Admin review attendance link');
    await browser.evaluate(reviewLink + '.click(); true');
    await browser.until(`(${attendanceVisible(clientName('client'))}) && (${attendanceVisible('pending review')})`, 'Admin pending review');
    assert.equal(await browser.evaluate(`document.querySelector('input[name=actualStart]')===null`),true);
    await browser.evaluate(`document.querySelector('nav a[href="/"]').click(); true`);
    await browser.until('location.pathname === "/" && document.readyState === "complete"', 'returned to dashboard');
    await useSession(staff);
    await traverseHistory(t, browser, 'Back', attendancePage, alertIs('Your account does not have access to Attendance.'),
      { denied: true, fresh: true });
    assert.equal(await browser.evaluate(`document.querySelector('[aria-label="Attendance policy workspace"]') === null`), true);
  });
});

test('Attendance return and reaffirmation relay preserves participant history and all write protections', async () => {
  const { admin, coach, own, foreign, confirmed } = await dashboardAttendanceFixture(90);
  const path = attendanceDetail(own.id);
  const record = path + '/participants/' + confirmed.id;
  const second = await fixture.booking.findFirstOrThrow({ where: { scheduledSessionId: own.id, status: 'PENDING' } });
  await fixture.booking.update({ where: { id: second.id }, data: { status: 'CONFIRMED' } });
  await relay(coach, 204, path + '/submit', { method: 'POST', payload: { expectedScheduleRevision: own.revision,
    entries: [{ bookingId: confirmed.id, expectedRevision: 0, outcome: 'ATTENDED' },
      { bookingId: second.id, expectedRevision: 0, outcome: 'ATTENDED' }] } });
  const original = await relay(coach, 200, record);
  const payload = { expectedScheduleRevision: own.revision, expectedRevision: 1, reason: 'Recheck this participant completion.' };
  const intent = { method: 'POST', payload, key: randomUUID() };
  const before = upstreamRequests;
  await relay(admin, 403, record + '/return', { ...intent, source: 'https://wrong.example' });
  await relay(admin, 403, record + '/return', { ...intent, csrf: coach.csrf });
  const forgedHost = await new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const request = httpRequest(origin + '/api/studio/v1/' + record + '/return', {
      method: 'POST', headers: { host: 'wrong.example', origin, cookie: admin.cookie, 'x-csrf-token': admin.csrf,
        'idempotency-key': intent.key, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
    }, response => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
      response.on('error', reject);
    });
    request.on('error', reject);
    request.end(body);
  });
  assert.equal(forgedHost, 403);
  await relay(admin, 400, record + '/return', { ...intent, key: '' });
  await relay(admin, 400, record + '/return?extra=yes', intent);
  await relay(admin, 413, record + '/return', { ...intent, payload: { reason: 'x'.repeat(17_000) } });
  await relay(admin, 405, record + '/return', { allow: 'POST' });
  await relay(admin, 405, record + '/return', { method: 'PATCH', payload, allow: 'POST' });
  await relay(admin, 403, record + '/verify', { ...intent, headers: {} });
  await relay(admin, 404, record + '/return/extra', intent);
  await relay(admin, 400, record + '?limit=2&limit=3');
  assert.equal(upstreamRequests, before);
  await relay({ cookie: '' }, 401, record);
  await relay(coach, 403, record + '/return', intent);
  await relay(admin, 400, record + '/return', { ...intent, payload: { ...payload, reason: '  ' } });
  await relay(admin, 204, record + '/return', intent);
  await relay(admin, 204, record + '/return', intent);
  const detail = await relay(admin, 200, path);
  assert.equal(detail.items.find(row => row.bookingId === confirmed.id).reviewStatus, 'RETURNED');
  assert.equal(detail.items.find(row => row.bookingId === second.id).reviewStatus, 'PENDING_REVIEW');
  const returned = await relay(coach, 200, record);
  assert.equal(returned.items[0].reviewDecision.reason, payload.reason);
  assert.equal(returned.items[0].reviewDecision.decision, 'RETURNED');
  assert.doesNotMatch(JSON.stringify(returned), /membership|payment|purchase|commission|normalizedEmail/i);
  const reaffirm = { method: 'POST', key: randomUUID(), payload: { expectedScheduleRevision: own.revision,
    expectedRevision: 1, reviewedReturnId: returned.items[0].reviewDecision.id, outcome: 'ATTENDED' } };
  const beforeReaffirm = upstreamRequests;
  await relay(coach, 403, record + '/reaffirm', { ...reaffirm, source: 'https://wrong.example' });
  await relay(coach, 403, record + '/reaffirm', { ...reaffirm, csrf: admin.csrf });
  await relay(coach, 400, record + '/reaffirm', { ...reaffirm, key: '' });
  await relay(coach, 405, record + '/reaffirm', { allow: 'POST' });
  assert.equal(upstreamRequests, beforeReaffirm);
  await relay(admin, 403, record + '/reaffirm', reaffirm);
  for (const name of ['noGrant', 'client']) {
    const actor = await signIn(name);
    await relay(actor, 403, record);
    await relay(actor, 403, record + '/return', intent);
    await relay(actor, 403, record + '/reaffirm', reaffirm);
  }
  await relay(coach, 404, attendanceDetail(foreign.id) + '/participants/' + confirmed.id);
  await relay(coach, 404, attendanceDetail(foreign.id) + '/participants/' + confirmed.id + '/reaffirm', reaffirm);
  await relay(coach, 409, record + '/reaffirm', { ...reaffirm, payload: { ...reaffirm.payload, reviewedReturnId: randomUUID() } });
  await relay(coach, 204, record + '/reaffirm', reaffirm);
  await relay(coach, 204, record + '/reaffirm', reaffirm);
  assert.equal((await relay(admin, 200, path)).items.find(row => row.bookingId === confirmed.id).reviewStatus, 'PENDING_REVIEW');
  const history = await relay(admin, 200, record);
  assert.equal(history.items.length, 2);
  assert.deepEqual(history.items[1], returned.items[0]);
  assert.equal(history.items[0].submissionKind, 'REAFFIRMATION');
  assert.equal(original.items[0].id, history.items[1].id);
  const page = await relay(coach, 200, record + '?limit=1');
  assert.deepEqual((await relay(coach, 200, record + '?after=' + page.nextCursor)).items, [history.items[1]]);
  await relay(coach, 409, record + '/reaffirm', { ...reaffirm, key: randomUUID(), payload: { ...reaffirm.payload, expectedRevision: 2 } });
});

test('Attendance in Chrome requires the exact return reason before approved correction and preserves original history',browserTest,async()=>{
 const {admin,coach,own,confirmed}=await dashboardAttendanceFixture(300,await login('admin'));
 const path=attendanceDetail(own.id);
 await relay(coach,204,path+'/submit',{method:'POST',payload:{expectedScheduleRevision:own.revision,entries:[{bookingId:confirmed.id,expectedRevision:0,outcome:'ATTENDED'}]}}); // Historical source retained for correction.
 await withChrome(origin,clientName('client'),async browser=>{
  const button=label=>`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)})`;
  async function use(actor){for(const pair of actor.cookie.split('; '))await browser.setCookie(origin,pair);await browser.go(attendanceLink(own.id));await browser.until(attendanceVisible(clientName('client')),'scoped roster');}
  await use(admin);await browser.until(button('Return for correction'),'review form');
  const reason=`[...document.querySelectorAll('input[name=reason]')].find(x=>x.closest('form').textContent.includes('Return for correction'))`;
  assert.equal(await browser.evaluate(reason+'.required'),true);
  await browser.evaluate(`(${button('Return for correction')}).click();true`);assert.equal(await fixture.attendanceReviewDecision.count({where:{revision:{bookingId:confirmed.id}}}),0);
  await browser.evaluate(`(()=>{const x=${reason};Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(x,'Please review the participant completion.');x.dispatchEvent(new Event('input',{bubbles:true}));(${button('Return for correction')}).click();return true;})()`);
  await browser.until(attendanceVisible('returned'),'returned status');
  await use(coach);await browser.until(attendanceVisible('Please review the participant completion.'),'exact return explanation');
  await browser.until(`document.querySelector('input[name=reviewedReason]')`,'return acknowledgement');
  assert.equal(await browser.evaluate(`document.querySelector('input[name=reviewedReason]').required`),true);
  await browser.evaluate(`(${button('Correct and resubmit')}).click();true`);assert.equal(await fixture.attendanceRevision.count({where:{bookingId:confirmed.id}}),1);
  await browser.evaluate(`document.querySelector('input[name=reviewedReason]').click();(${button('Correct and resubmit')}).click();true`);
  await browser.until(attendanceVisible('pending review'),'resubmission');
  await browser.evaluate(`(${button('Attendance history')}).click();true`);await browser.until(`document.querySelector('[aria-label="Attendance history"]')?.textContent.includes('Revision 2')`,'append-only history');
  const h=await relay(admin,200,path+'/participants/'+confirmed.id);assert.equal(h.items.length,2);assert.equal(h.items[0].outcome,'COMPLETED');assert.equal(h.items[1].outcome,'ATTENDED');assert.equal(h.items[1].reviewDecision.reason,'Please review the participant completion.');
 });
});



async function s1Fixture(price = '20.00') {
  const admin = await signIn('admin');
  const [client, adminUser] = await Promise.all(['client','admin'].map(key => fixture.user.findUniqueOrThrow({ where: { normalizedEmail: email(key) } })));
  const code = 'S1-' + randomBytes(5).toString('hex');
  const { sessionTypeId } = await relay(admin, 201, 'session-types', { method: 'POST', payload: { code, name: code, mode: 'INDIVIDUAL' } });
  const { packageId } = await relay(admin, 201, 'packages', { method: 'POST', payload: { code, name: code, description: '', price, kind: 'TIME', validityDays: 30, sessionAllowance: null, sessionTypeIds: [sessionTypeId] } });
  const { items: [version] } = await relay(admin, 200, `packages/${packageId}/management`);
  await relay(admin, 204, `packages/${packageId}/versions/${version.id}/publish`, { method: 'POST', payload: { expectedCurrentVersionId: null, expectedDraftRevision: 1 } });
  return { admin, client, adminUser, packageId, version, sessionTypeId, acceptance: { clientId: client.id, packageId, packageVersionId: version.id,
    agreementMethod: 'SIGNED_AGREEMENT', agreementEvidence: 'Synthetic signed agreement', purpose: 'S1-A regression' } };
}

test('S1-A commercial page and relay enforce Admin, exact methods, CSRF, input and audit scope', async () => {
  const f = await s1Fixture();
  for (const role of [null,'noGrant','reader','auditOnly','coach','client']) {
    const actor = role ? await signIn(role) : { cookie: '' };
    const page = await fetch(origin+'/commercial', { headers: { cookie: actor.cookie } });
    const html = await page.text();
    assert(html.includes(role ? 'Your account does not have access to Purchase operations.' : 'Sign in to continue.'));
    assert(!html.includes('name="agreementEvidence"'));
    await relay(actor, role ? 403 : 401, 'purchases/positive-price', { method: 'POST', payload: f.acceptance });
  }
  await relay(f.admin, 403, 'purchases/positive-price', { method: 'POST', payload: f.acceptance, csrf: 'wrong' });
  await relay(f.admin, 403, 'purchases/positive-price', { method: 'POST', payload: f.acceptance, source: 'https://other.invalid' });
  await relay(f.admin, 400, 'purchases/positive-price', { method: 'POST', payload: { ...f.acceptance, role: 'ADMIN' } });
  await relay(f.admin, 400, 'purchases/positive-price?extra=1', { method: 'POST', payload: f.acceptance });
  await relay(f.admin, 400, 'purchases/positive-price', { method: 'POST', payload: f.acceptance, key: '' });
  await relay(f.admin, 405, 'purchases/positive-price', { allow: 'POST' });
  await relay(f.admin, 405, 'payments', { method: 'PUT', payload: {}, allow: 'POST' });
  await relay(f.admin, 404, 'payments/not-a-uuid/verify', { method: 'POST', payload: {} });
  await relay(f.admin, 404, 'purchases/positive-price/extra', { method: 'POST', payload: f.acceptance });
  const accept = { method: 'POST', payload: f.acceptance, key: randomUUID() };
  const { purchaseId } = await relay(f.admin, 201, 'purchases/positive-price', accept);
  assert.deepEqual(await relay(f.admin, 201, 'purchases/positive-price', accept), { purchaseId });
  const record = { method: 'POST', key: randomUUID(), payload: { clientId: f.client.id, intakeId: randomUUID(), amount: '25.00', currency: 'SAR', method: 'CASH', receivedAt: new Date().toISOString() } };
  const { paymentId } = await relay(f.admin, 201, 'payments', record);
  assert.deepEqual(await relay(f.admin, 201, 'payments', record), { paymentId, status: 'UNVERIFIED' });
  const verify = { method: 'POST', key: randomUUID(), payload: {} };
  await relay(f.admin, 200, `payments/${paymentId}/verify`, verify);
  await relay(f.admin, 200, `payments/${paymentId}/verify`, verify);
  await relay(f.admin,200,`payments/${paymentId}/authorize`,{method:'POST',payload:{evidenceExceptionReason:'Explicit fixture source evidence and duplicate review'}});
  assert.equal((await relay(f.admin, 409, `payments/${paymentId}/allocations`, { method: 'POST', payload: { purchaseId, amount:'20.01' } })).code, 'PAYMENT_ALLOCATION_EXCEEDS_PURCHASE_PRICE');
  const allocation = { method:'POST', key:randomUUID(), payload:{ purchaseId, amount:'20.00' } };
  const allocated = await relay(f.admin,201,`payments/${paymentId}/allocations`,allocation);
  assert.deepEqual(await relay(f.admin,201,`payments/${paymentId}/allocations`,allocation),allocated);
  assert.equal((await relay(f.admin,200,membershipRoute(purchaseId))).status,'NOT_CREATED');
  await relay(await signIn('coach'),403,activationRoute(purchaseId),{method:'POST',payload:{}});
  await relay(f.admin,200,activationRoute(purchaseId),{method:'POST',payload:{}});
  assert.equal((await relay(f.admin,200,membershipRoute(purchaseId))).status,'ACTIVE');
  let cursor; const events=[];
  do {
    const page=await relay(f.admin,200,`purchases/${purchaseId}/audit?limit=2`+(cursor?'&after='+cursor:''));
    events.push(...page.items);cursor=page.nextCursor;
  } while(cursor);
  assert.equal(events.length,6);
  assert(events.every(x=>Object.keys(x).sort().join(',')==='action,actorId,createdAt,id,reason,requestId,targetId,targetType'));
  for(const role of ['auditOnly','client','coach']) await relay(await signIn(role),403,`purchases/${purchaseId}/audit`);
  await relay(f.admin,400,`purchases/${purchaseId}/audit?limit=51`);
  await relay(f.admin,400,`purchases/${purchaseId}/audit?limit=2&limit=3`);
  await relay(f.admin,405,`purchases/${purchaseId}/audit`,{method:'POST',payload:{},allow:'GET'});
});

test('S1-A in Chrome resumes every interrupted command and read, activates explicitly and protects account switches', { ...browserTest, timeout: 60_000 }, async () => {
  const f=await s1Fixture();
  await withChrome(origin,userPrefix,async browser=>{
    for(const pair of f.admin.cookie.split('; ')) await browser.setCookie(origin,pair);
    await browser.go('/commercial');
    await browser.until(`document.querySelector('[name=clientSearch]:enabled') && document.querySelectorAll('[name=clientId] option').length>1`,'commercial search ready');
    await browser.evaluate(`(()=>{const e=document.querySelector('[name=clientSearch]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(f.client.normalizedEmail)});e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
    await browser.until(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent==='Search Clients');if(!b||b.disabled)return false;b.click();return true})()`,'Client search');
    await browser.until(`document.querySelector('[name=clientId] option[value="${f.client.id}"]')`,'scoped Client choice');
    await loadPackageChoice(browser,f.version.id);
    async function set(name,value,kind='input') {
      await browser.evaluate(`(()=>{const e=document.querySelector('[name="${name}"]'); const proto=e.tagName==='SELECT'?HTMLSelectElement.prototype:e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('${kind}',{bubbles:true}));return true})()`);
    }
    const button = text => `(()=>{const b=[...document.querySelectorAll('button')].find(e=>e.textContent.trim()===${JSON.stringify(text)});if(!b||b.disabled)return false;b.click();return true})()`;
    await set('clientId',f.client.id,'change');await set('packageVersionId',f.version.id,'change');
    await set('agreementEvidence','Signed synthetic agreement');await set('purpose','S1-A browser regression');
    await browser.evaluate(`(()=>{window.s1Fetch=window.fetch;window.s1Requests=[];window.s1Fail='acceptance';window.fetch=async(input,options)=>{
      const url=String(input);const stage=url==='/api/studio/v1/purchases/positive-price'?'acceptance':url==='/api/studio/v1/payments'?'record':/payments\\/[^/]+\\/verify$/.test(url)?'verify':/payments\\/[^/]+\\/authorize$/.test(url)?'authorize':/payments\\/[^/]+\\/allocations$/.test(url)?'allocate':/activate-membership$/.test(url)?'activation':/\\/funding$/.test(url)?'funding':/\\/membership$/.test(url)?'membership':/\\/audit[?]/.test(url)?'audit':null;
      if(stage)window.s1Requests.push({stage,key:options?.headers?.['Idempotency-Key'],body:options?.body});
      if(stage&&stage===window.s1Csrf){window.s1Csrf=null;return Response.json({code:'CSRF_DENIED'},{status:403});}
      const result=await window.s1Fetch(input,options);if(stage&&stage===window.s1Fail&&result.ok){window.s1Fail=null;throw new TypeError('Synthetic lost response');}return result;};return true})()`);
    await browser.until(button('Record purchase acceptance'),'acceptance submit');
    await browser.until(`document.querySelector('[role=alert]') && [...document.querySelectorAll('button')].some(b=>b.textContent==='Retry same acceptance'&&!b.disabled)`,'acceptance retry available');
    assert.equal(await fixture.purchase.count({where:{packageVersionId:f.version.id}}),1);
    await browser.until(button('Retry same acceptance'),'retry acceptance');
    await browser.until(`document.querySelector('[name=amount]:enabled')`,'payment form');
    for(const stage of ['record','verify']) {
      if(stage==='verify') {
        await browser.evaluate(`window.s1Csrf='verify';true`);
        await browser.until(button('Retry receipt verification'),'CSRF rejection');
        await browser.until(`document.querySelector('[role=alert]')?.textContent.includes('CSRF_DENIED') && document.querySelector('[data-payment-id]')`,'preserved workflow after CSRF rejection');
      }
      await browser.evaluate(`window.s1Fail=${JSON.stringify(stage)};true`);
      await browser.until(button(stage==='record'?'Record and verify payment':'Retry receipt verification'),stage+' submit');
      await browser.until(`document.querySelector('[role=alert]') && [...document.querySelectorAll('button')].some(b=>b.textContent==='Retry receipt verification'&&!b.disabled)`,stage+' retry');
    }
    await browser.until(button('Retry receipt verification'),'final payment recovery');
    await browser.until(`document.querySelector('[name=authorizationReason]:enabled')`,'separate authorization form');
    await set('authorizationReason','Explicit browser source evidence and duplicate review');
    for(const stage of ['authorize','allocate','funding','membership']){browser.answerNextDialog(true);await browser.evaluate(`window.s1Fail=${JSON.stringify(stage)};true`);await browser.until(button('Authorize and allocate verified payment'),stage+' submit');await browser.until(`document.querySelector('[role=alert]') && [...document.querySelectorAll('button')].some(b=>b.textContent==='Authorize and allocate verified payment'&&!b.disabled)`,stage+' retry');}
    browser.answerNextDialog(true);await browser.until(button('Authorize and allocate verified payment'),'final authorized allocation recovery');
    await browser.until(`document.querySelector('.membership-activation')?.textContent.includes('Pending activation')`,'explicit activation remains pending');
    const purchase=await fixture.purchase.findFirstOrThrow({where:{packageVersionId:f.version.id}});
    assert.equal(await fixture.membership.count({where:{purchaseId:purchase.id}}),0);
    const allocations=await fixture.paymentAllocation.findMany({where:{purchaseId:purchase.id}});assert.equal(allocations.length,1);
    const receipt=await fixture.payment.findUniqueOrThrow({where:{id:allocations[0].paymentId}});assert.equal(receipt.status,'VERIFIED');
    await browser.until(button('Activate membership'),'activation confirmation');
    await browser.evaluate(`window.s1Fail='activation';true`);
    await browser.until(button('Confirm activation'),'first activation');
    await browser.until(`document.querySelector('.membership-activation [role=alert]')`,'lost activation response');
    await browser.until(button('Confirm activation'),'activation replay');
    await browser.until(`document.querySelector('.membership-activation')?.textContent.includes('Membership activated.')`,'activated');
    await browser.evaluate(`window.s1Fail='audit';true`);
    await browser.until(button('Refresh history'),'audit request');
    await browser.until(`document.querySelector('[role=alert]')`,'audit retryable');
    await browser.until(button('Refresh history'),'audit retry');
    await browser.until(`document.querySelectorAll('.commercial-audit li').length===6`,'complete audit');
    if (process.env.STUDIO_TEST_SCREENSHOTS) await require('node:fs/promises').writeFile(resolve(process.env.STUDIO_TEST_SCREENSHOTS,'s1a-completed.png'), Buffer.from(await browser.screenshot(),'base64'));
    const requests=await browser.evaluate('window.s1Requests');
    for(const stage of ['acceptance','record','verify','authorize','allocate','activation']) {
      const attempts=requests.filter(x=>x.stage===stage);assert(attempts.length>=2,stage);assert.equal(new Set(attempts.map(x=>x.key)).size,1,stage+' key');assert.equal(new Set(attempts.map(x=>x.body)).size,1,stage+' body');
    }
    assert.equal(requests.filter(x=>x.stage==='allocate').length,2,'read failures must not replay acknowledged allocation');
    assert.equal(await fixture.membership.count({where:{purchaseId:purchase.id}}),1);
    const staff=await signIn('noGrant');for(const pair of staff.cookie.split('; ')) await browser.setCookie(origin,pair);
    await browser.until(button('Refresh history'),'account switch audit');
    await browser.until(`document.querySelector('[role=alert]')?.textContent==='Your account does not have access to Purchase operations.'`,'denied account switch');
    assert.equal(await browser.evaluate('document.querySelector("[data-purchase-id], [data-payment-id]")===null'),true);
    await browser.go('/commercial');
    await browser.until(`document.querySelector('[role=alert]')?.textContent==='Your account does not have access to Purchase operations.'`,'server page denies Staff');
  });
});

test('S1-A in Chrome pages active Clients and packages and requires a reasoned partial-funding activation', { ...browserTest, timeout:60_000 }, async()=>{
  const f=await s1Fixture('30.00');
  for(let n=0;n<24;n++) await fixture.user.create({data:{normalizedEmail:randomUUID()+'@example.invalid',role:'CLIENT',accountState:'ACTIVE',emailVerifiedAt:new Date(),client:{create:{displayName:'Paged Client '+n}}}});
  async function publishedFixture(code,price,id) {
    const pack=await fixture.package.create({data:{...(id?{id}:{}),code,versions:{create:{version:1,name:'Paged package',description:'',price,kind:'TIME',validityDays:30,eligibility:{create:{sessionTypeId:f.sessionTypeId}}}}},include:{versions:true}});
    await fixture.packageVersion.update({where:{id:pack.versions[0].id},data:{publishedAt:new Date()}});
    return pack;
  }
  for(let n=0;n<24;n++) await publishedFixture('PAGE-'+randomBytes(5).toString('hex').toUpperCase(),'0.00');
  const target=await publishedFixture('PAGE-TARGET','30.00','ffffffff-ffff-4fff-8fff-ffffffffffff');
  await withChrome(origin,userPrefix,async browser=>{
    for(const pair of f.admin.cookie.split('; ')) await browser.setCookie(origin,pair);
    await browser.go('/commercial');
    await browser.until(`document.querySelector('select[name=clientId]:enabled option:nth-child(2)')`,'first Client page');
    assert.equal(await browser.evaluate(`!!document.querySelector('select[name=clientId] option[value="${f.client.id}"]')`),false);
    for(const [field,value,label] of [['clientId',f.client.id,'Load more Clients'],['packageVersionId',target.versions[0].id,'Load more packages']]) {
      for(let page=0;page<8;page++) {
        if(await browser.evaluate(`!!document.querySelector('select[name=${field}] option[value="${value}"]')`)) break;
        await browser.until(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent===${JSON.stringify(label)});if(!b||b.disabled)return false;b.click();return true})()`,label);
        await browser.until(`document.querySelector('select[name=${field}]:enabled')`,'next page ready');
      }
      assert(await browser.evaluate(`!!document.querySelector('select[name=${field}] option[value="${value}"]')`));
    }
    const pending=await fixture.user.findUniqueOrThrow({where:{normalizedEmail:email('clientPending')}});
    assert.equal(await browser.evaluate(`!!document.querySelector('select[name=clientId] option[value="${pending.id}"]')`),false);
    async function set(name,value,event='input') {await browser.evaluate(`(()=>{const e=document.querySelector('[name=${name}]');const p=e.tagName==='SELECT'?HTMLSelectElement.prototype:e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('${event}',{bubbles:true}));return true})()`);}
    const click=text=>browser.until(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(text)});if(!b||b.disabled)return false;b.click();return true})()`,text);
    await set('clientId',f.client.id,'change');await set('packageVersionId',target.versions[0].id,'change');await set('agreementMethod','VERBAL_AGREEMENT','change');
    await set('agreementEvidence','Synthetic verbal agreement');await set('purpose','Pagination and partial funding');
    await click('Record purchase acceptance');await browser.until(`document.querySelector('[name=amount]:enabled')`,'payment');
    await set('amount','10.00');await click('Record and verify payment');
    await browser.until(`document.querySelector('[name=authorizationReason]:enabled')`,'separate source review');await set('authorizationReason','Explicit fixture evidence and duplicate review');browser.answerNextDialog(true);await click('Authorize and allocate verified payment');
    await browser.until(`document.querySelector('.membership-activation')`,'activation');
    await click('Activate membership');
    assert.equal(await browser.evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent==='Confirm activation').disabled`),true);
    await browser.evaluate(`document.querySelector('.activation-override input').click();true`);
    await browser.until(`document.querySelector('.activation-reason textarea')`,'reason');
    await browser.evaluate(`(()=>{const e=document.querySelector('.activation-reason textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'Approved synthetic partial funding');e.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
    await click('Confirm activation');await browser.until(`document.querySelector('.membership-activation')?.textContent.includes('Membership activated.')`,'active');
    const purchase=await fixture.purchase.findFirstOrThrow({where:{packageVersionId:target.versions[0].id}});
    const audit=await fixture.auditLog.findFirstOrThrow({where:{targetType:'MEMBERSHIP',action:'MEMBERSHIP_ACTIVATED',redactedDetails:{path:['purchaseId'],equals:purchase.id}}});
    assert.equal(audit.reason,'Approved synthetic partial funding');
    assert.equal(audit.redactedDetails.remainingAmount,'20.00');
    assert.equal(audit.redactedDetails.overrideUsed,true);
  });
});

async function commercialSet(browser, name, value, event = 'input') {
  await browser.evaluate(`(()=>{const e=document.querySelector('[name="${name}"]');
    const p=e.tagName==='SELECT'?HTMLSelectElement.prototype:e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(p,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('${event}',{bubbles:true}));return true})()`);
}

async function commercialClick(browser, label) {
  if(label==='Authorize and allocate verified payment')browser.answerNextDialog(true);
  await browser.until(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(label)});
    if(!b||b.disabled)return false;b.click();return true})()`,label);
}

async function completeCommercialPayment(browser, f) {
  for (const pair of f.admin.cookie.split('; ')) await browser.setCookie(origin,pair);
  await browser.go('/commercial');
  await browser.until(`document.querySelector('[name=clientSearch]:enabled') && document.querySelectorAll('select[name=clientId] option').length>1`, 'initial commercial choices');
  await commercialSet(browser,'clientSearch',f.client.normalizedEmail);
  await commercialClick(browser,'Search Clients');
  await browser.until(`document.querySelector('select[name=clientId]:enabled option[value="${f.client.id}"]')`, 'selected Client');
  for (let page=0;page<8;page++) {
    if (await browser.evaluate(`!!document.querySelector('select[name=packageVersionId] option[value="${f.version.id}"]')`)) break;
    await commercialClick(browser,'Load more packages');
    await browser.until(`document.querySelector('select[name=packageVersionId]:enabled')`, 'next package page');
  }
  await browser.until(`document.querySelector('select[name=packageVersionId] option[value="${f.version.id}"]')`, 'selected package');
  await commercialSet(browser,'clientId',f.client.id,'change');
  await commercialSet(browser,'packageVersionId',f.version.id,'change');
  await commercialSet(browser,'agreementEvidence','Synthetic review regression agreement');
  await commercialSet(browser,'purpose','S1-A review regression');
  await commercialClick(browser,'Record purchase acceptance');
  await browser.until(`document.querySelector('[name=amount]:enabled')`, 'purchase accepted');
  await commercialClick(browser,'Record and verify payment');
  await browser.until(`document.querySelector('[name=authorizationReason]:enabled')`,'authorization review');
  await commercialSet(browser,'authorizationReason','Explicit review of receipt evidence and duplicate source');
  await commercialClick(browser,'Authorize and allocate verified payment');
  await browser.until(`document.querySelector('.membership-activation')?.textContent.includes('Pending activation')`, 'payment complete');
  return browser.evaluate(`document.querySelector('[data-purchase-id]').textContent`);
}

const concealedCommercialData = `!document.querySelector('.commercial-workspace, [data-purchase-id], [data-payment-id], .commercial-audit, .terms, [name=clientId], [name=agreementEvidence]')`;
const commercialDenied = `document.querySelector('[role=alert]')?.textContent==='Your account does not have access to Purchase operations.'`;

test('S1-A in Chrome clears the entire commercial workflow after activation is denied to a changed account', { ...browserTest, timeout:60_000 }, async () => {
  const f=await s1Fixture();
  await withChrome(origin,userPrefix,async browser=>{
    const purchaseId=await completeCommercialPayment(browser,f);
    await commercialClick(browser,'Refresh history');
    await browser.until(`document.querySelectorAll('.commercial-audit li').length===5`, 'loaded commercial audit');
    await commercialClick(browser,'Activate membership');
    await browser.evaluate(`window.s1StaleConfirmation=document.querySelector('.activation-confirmation');true`);
    const coach=await signIn('coach');
    for(const pair of coach.cookie.split('; ')) await browser.setCookie(origin,pair);
    await commercialClick(browser,'Confirm activation');
    await browser.until(commercialDenied, 'parent workspace denied');
    assert.equal(await browser.evaluate(concealedCommercialData),true);
    assert.equal(await browser.evaluate(`document.querySelectorAll('form,button').length`),0);
    assert.equal(await fixture.membership.count({where:{purchaseId}}),0);
    const allocationCount=await fixture.paymentAllocation.count({where:{purchaseId}});
    // Restoring cookies alone must not resurrect the invalidated workflow or its old event handlers.
    for(const pair of f.admin.cookie.split('; ')) await browser.setCookie(origin,pair);
    await browser.evaluate(`window.s1StaleConfirmation.requestSubmit();true`);
    await browser.evaluate(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
    assert.equal(await browser.evaluate(`(${commercialDenied}) && (${concealedCommercialData})`),true);
    assert.equal(await fixture.membership.count({where:{purchaseId}}),0);
    assert.equal(await fixture.paymentAllocation.count({where:{purchaseId}}),allocationCount);
    await browser.go('/commercial');
    await browser.until(`document.querySelector('[data-purchase-id]')?.textContent===${JSON.stringify(purchaseId)}`, 'original actor recovery');
    assert.equal(await browser.evaluate(`document.querySelector('.commercial-workspace').textContent.includes('Unfinished workflow recovered for this account.')`),true);
    assert.equal(await browser.evaluate(`document.querySelectorAll('.commercial-audit li').length`),0);
    assert.equal(await fixture.membership.count({where:{purchaseId}}),0);
    assert.equal(await fixture.paymentAllocation.count({where:{purchaseId}}),allocationCount);
  });
});

test('S1-A in Chrome clears stale activation conflicts only after a successful authoritative refresh', { ...browserTest, timeout:60_000 }, async () => {
  const f=await s1Fixture();
  await withChrome(origin,userPrefix,async browser=>{
    const purchaseId=await completeCommercialPayment(browser,f);
    await relay(f.admin,200,`purchases/${purchaseId}/activate-membership`,{method:'POST',payload:{}});
    await commercialClick(browser,'Activate membership');await commercialClick(browser,'Confirm activation');
    await browser.until(`document.querySelector('.membership-activation [role=alert]')?.textContent.includes('already been activated')`, 'concurrent activation conflict');
    await browser.evaluate(`(()=>{const real=window.fetch;window.s1FailRefresh=true;window.fetch=(input,options)=>{
      if(window.s1FailRefresh && String(input).endsWith('/funding')){window.s1FailRefresh=false;return Promise.resolve(Response.json({code:'DASHBOARD_UNAVAILABLE'},{status:503}));}
      return real(input,options);};return true})()`);
    await commercialClick(browser,'Refresh purchase');
    await browser.until(`document.querySelector('.commercial-workspace')?.getAttribute('aria-busy')==='false' && document.querySelector('.membership-activation [role=alert]')`, 'failed refresh retains conflict');
    await commercialClick(browser,'Refresh purchase');
    await browser.until(`document.querySelector('.membership-activation p')?.textContent==='Active' && document.querySelector('.commercial-workspace')?.getAttribute('aria-busy')==='false'`, 'refreshed authoritative Membership');
    assert.equal(await browser.evaluate(`document.querySelector('.membership-activation [role=alert], .activation-confirmation')===null`),true);
    assert.equal(await browser.evaluate(`document.querySelectorAll('.membership-activation button').length`),0);
    assert.equal(await fixture.membership.count({where:{purchaseId}}),1);
  });
});

test('S1-A in Chrome invalidates Client pagination when the edited search query changes', { ...browserTest, timeout:60_000 }, async () => {
  const a='QUERY-A-'+randomBytes(4).toString('hex'),b='QUERY-B-'+randomBytes(4).toString('hex');
  for(const query of [a,b]) for(let n=0;n<22;n++) await fixture.user.create({data:{normalizedEmail:randomUUID()+'@example.invalid',role:'CLIENT',accountState:'ACTIVE',emailVerifiedAt:new Date(),client:{create:{displayName:query+' '+n}}}});
  const admin=await signIn('admin');
  await withChrome(origin,userPrefix,async browser=>{
    for(const pair of admin.cookie.split('; ')) await browser.setCookie(origin,pair);
    await browser.go('/commercial');
    await browser.until(`document.querySelector('[name=clientSearch]:enabled') && document.querySelectorAll('select[name=clientId] option').length>1`, 'search ready');
    await browser.evaluate(`(()=>{const real=window.fetch;window.s1ClientPages=[];window.fetch=async(input,options)=>{
      const response=await real(input,options);if(String(input).startsWith('/api/studio/v1/clients?')){
        const query=new URL(String(input),location.origin).searchParams;const page=await response.clone().json();
        window.s1ClientPages.push({q:query.get('q'),after:query.get('after'),next:page.nextCursor,status:response.status});}
      return response;};return true})()`);
    await commercialSet(browser,'clientSearch',a);await commercialClick(browser,'Search Clients');
    await browser.until(`document.querySelectorAll('select[name=clientId] option').length===21 && document.querySelector('[name=clientSearch]:enabled')`, 'first query A page');
    await browser.evaluate(`window.s1OldLoadMore=[...document.querySelectorAll('button')].find(x=>x.textContent==='Load more Clients');true`);
    await commercialSet(browser,'clientSearch',b);
    assert.equal(await browser.evaluate(`[...document.querySelectorAll('button')].some(x=>x.textContent==='Load more Clients')`),false);
    await browser.evaluate(`window.s1OldLoadMore.click();true`);
    assert.equal(await browser.evaluate('window.s1ClientPages.length'),1,'Editing the query must invalidate the old paging operation');
    await commercialClick(browser,'Search Clients');
    await browser.until(`document.querySelector('[name=clientSearch]:enabled') && document.querySelectorAll('select[name=clientId] option').length===21`, 'first query B page');
    await commercialClick(browser,'Load more Clients');
    await browser.until(`document.querySelectorAll('select[name=clientId] option').length===23 && document.querySelector('[name=clientSearch]:enabled')`, 'query B next page');
    const pages=await browser.evaluate('window.s1ClientPages');
    assert.deepEqual(pages.map(x=>[x.q,x.after,x.status]),[[a,null,200],[b,null,200],[b,pages[1].next,200]]);
    assert.notEqual(pages[0].next,pages[1].next);
    assert.equal(await browser.evaluate(`document.querySelector('[role=alert]')===null`),true);
  });
});

test('S1-A in Chrome discards delayed refresh data and aborts requests after authorization is lost', { ...browserTest, timeout:60_000 }, async () => {
  const f=await s1Fixture();
  await withChrome(origin,userPrefix,async browser=>{
    const purchaseId=await completeCommercialPayment(browser,f);
    await relay(f.admin,200,`purchases/${purchaseId}/activate-membership`,{method:'POST',payload:{}});
    await commercialClick(browser,'Activate membership');await commercialClick(browser,'Confirm activation');
    await browser.until(`document.querySelector('.membership-activation [role=alert]')`, 'activation conflict');
    await browser.evaluate(`(()=>{const real=window.fetch;window.fetch=async(input,options)=>{
      const url=String(input);
      if(url.endsWith('/funding')){const response=await real(input,options);const body=await response.json();
        window.s1RefreshSignal=options.signal;window.s1FundingReady=true;
        return new Promise(resolve=>{window.s1ReleaseFunding=()=>resolve(Response.json(body));});}
      if(url.endsWith('/membership')) await new Promise(resolve=>{window.s1ReleaseMembership=resolve;});
      return real(input,options);};return true})()`);
    await commercialClick(browser,'Refresh purchase');
    await browser.until(`window.s1FundingReady && !!window.s1ReleaseMembership`, 'held authorized funding response');
    const coach=await signIn('coach');
    for(const pair of coach.cookie.split('; ')) await browser.setCookie(origin,pair);
    await browser.evaluate(`window.s1ReleaseMembership();true`);
    await browser.until(commercialDenied, 'authorization loss invalidates workspace');
    assert.equal(await browser.evaluate('window.s1RefreshSignal?.aborted===true'),true);
    assert.equal(await browser.evaluate(concealedCommercialData),true);
    // Deliberately release a stale success despite the aborted signal to exercise the state guard.
    await browser.evaluate(`window.s1ReleaseFunding();new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
    assert.equal(await browser.evaluate(`(${commercialDenied}) && (${concealedCommercialData})`),true);
    assert.equal(await browser.evaluate(`document.querySelectorAll('form,button').length`),0);
    assert.equal(await fixture.membership.count({where:{purchaseId}}),1);
  });
});


async function profileFixture() {
  return fixture.user.create({ data: { normalizedEmail: randomUUID() + '@profile.example', role: 'CLIENT',
    accountState: 'ACTIVE', emailVerifiedAt: new Date(), client: { create: { displayName: 'Profile maintenance fixture' } } } });
}

test('S1-B1 relay protects origin, CSRF, current Admin identity, strict payloads and Client-only disablement', async () => {
  const target = await profileFixture(), admin = await signIn('admin');
  const actorId = (await relay(admin, 200, 'me')).id;
  const path = 'clients/' + target.id;
  const options = { method: 'PATCH', payload: { displayName: 'Updated Client', expectedDisplayName: 'Profile maintenance fixture' },
    headers: { 'x-studio-actor': actorId }, key: randomUUID() };
  for (const override of [{ source: 'https://example.invalid' }, { csrf: '' }]) {
    const count = upstreamRequests;
    await relay(admin, 403, path, { ...options, ...override });
    assert.equal(upstreamRequests, count);
  }
  const beforeHost = upstreamRequests;
  const forgedHost = await new Promise((resolve, reject) => {
    const body = JSON.stringify(options.payload);
    const request = httpRequest(origin + '/api/studio/v1/' + path, {
      method: 'PATCH', headers: { host: 'invalid.example', origin, cookie: admin.cookie,
        'x-csrf-token': admin.csrf, 'x-studio-actor': actorId, 'idempotency-key': options.key,
        'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
    }, response => {
      let raw = '';
      response.setEncoding('utf8').on('data', chunk => { raw += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, raw }));
      response.on('error', reject);
    });
    request.on('error', reject); request.end(body);
  });
  assert.deepEqual(forgedHost, { status: 403, raw: '{"code":"CSRF_DENIED"}' });
  assert.equal(upstreamRequests, beforeHost);
  for (const override of [{ key: '' }, { headers: {} }, { payload: { ...options.payload, email: 'other@example.invalid' } },
    { payload: { ...options.payload, displayName: 'x'.repeat(121) } }, { payload: { ...options.payload, displayName: '  ' } }]) {
    const count = upstreamRequests;
    await relay(admin, 400, path, { ...options, ...override });
    assert.equal(upstreamRequests, count);
  }
  for (const name of ['clientManager', 'client', 'coach']) {
    const actor = await signIn(name);
    const id = (await relay(actor, 200, 'me')).id;
    await relay(actor, 403, path, { ...options, headers: { 'x-studio-actor': id } });
  }
  await relay(admin, 403, path, { ...options, headers: { 'x-studio-actor': randomUUID() } });
  await relay(admin, 400, path + '?unsafe=true', options);
  await relay(admin, 204, path, options);
  await relay(admin, 204, path, options);
  assert.equal((await relay(admin, 200, path)).displayName, 'Updated Client');
  assert.equal((await relay(admin, 409, path, { ...options, key: randomUUID() })).code, 'CLIENT_PROFILE_CHANGED');
  assert.equal(await fixture.auditLog.count({ where: { action: 'CLIENT_PROFILE_UPDATED', targetId: target.id } }), 1);
  const disable = { method: 'POST', payload: {}, headers: options.headers, key: randomUUID() };
  const staffId = (await relay(await signIn('clientManager'), 200, 'me')).id;
  await relay(admin, 404, 'users/' + staffId + '/disable', disable);
  for (const method of ['GET', 'HEAD', 'OPTIONS', 'PATCH', 'PUT', 'DELETE']) {
    await relay(admin, 405, 'users/' + target.id + '/disable', { method, allow: 'POST' });
  }
  for (const path of ['users', 'users/' + target.id, 'clients/' + target.id + '/activate']) {
    await relay(admin, 404, path, { method: 'POST', payload: {} });
  }
  // S2-A enables this route; missing actor binding must still deny it.
  await relay(admin, 403, 'users/invite', { method: 'POST', payload: {}, headers: {} });
  await relay(admin, 204, 'users/' + target.id + '/disable', disable);
  await relay(admin, 204, 'users/' + target.id + '/disable', disable);
  assert.equal((await relay(admin, 200, path)).accountState, 'DISABLED');
  assert.equal(await fixture.auditLog.count({ where: { action: 'ACCOUNT_DISABLED', targetId: target.id } }), 1);
});

test('S1-B1 in Chrome saves, retries an ambiguous success, refreshes a stale edit and confirms account disablement', { ...browserTest, timeout: 60_000 }, async () => {
  const target = await profileFixture(), admin = await signIn('admin');
  await withChrome(origin, target.normalizedEmail, async browser => {
    for (const pair of admin.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go('/clients?' + new URLSearchParams({ q: target.normalizedEmail }));
    await browser.until(`document.querySelector('tbody a[href="/clients/${target.id}"]')`, 'directory target');
    await browser.evaluate(`document.querySelector('tbody a[href="/clients/${target.id}"]').click();true`);
    await browser.until(`document.querySelector('[name=displayName]:enabled')`, 'profile editor');
    if (process.env.STUDIO_TEST_ARTIFACT_DIR) {
      require('node:fs').mkdirSync(process.env.STUDIO_TEST_ARTIFACT_DIR, { recursive: true });
      require('node:fs').writeFileSync(resolve(process.env.STUDIO_TEST_ARTIFACT_DIR, 'profile-editor.png'), Buffer.from(await browser.screenshot(), 'base64'));
    }
    await commercialSet(browser, 'displayName', 'Saved Client');
    await browser.evaluate(`(()=>{const real=window.fetch;window.profileKeys=[];window.loseProfileResponse=true;window.fetch=async(input,options)=>{
      if(options?.method==='PATCH'){window.profileKeys.push(options.headers['Idempotency-Key']);const response=await real(input,options);
        if(window.loseProfileResponse){window.loseProfileResponse=false;throw new Error('Synthetic response loss');}return response;}
      return real(input,options);};return true})()`);
    await commercialClick(browser, 'Save display name');
    await browser.until(`document.querySelector('[role=alert]')?.textContent.includes('could not be confirmed')`, 'ambiguous save');
    assert.equal(await browser.evaluate(`document.querySelector('[name=displayName]').disabled`), true);
    await commercialClick(browser, 'Retry original request');
    await browser.until(`document.querySelector('[role=status]')?.textContent==='Display name saved.'`, 'confirmed retry');
    assert.equal(await browser.evaluate(`window.profileKeys.length===2 && window.profileKeys[0]===window.profileKeys[1]`), true);
    assert.equal(await fixture.auditLog.count({ where: { action: 'CLIENT_PROFILE_UPDATED', targetId: target.id } }), 1);
    await fixture.clientProfile.update({ where: { userId: target.id }, data: { displayName: 'Concurrent name' } });
    await commercialSet(browser, 'displayName', 'Stale overwrite');
    await commercialClick(browser, 'Save display name');
    await browser.until(`document.querySelector('[role=alert]')?.textContent.includes('This profile changed')`, 'stale edit conflict');
    assert.equal(await browser.evaluate(`document.querySelector('[name=displayName]').disabled`), true);
    await commercialClick(browser, 'Refresh profile');
    await commercialClick(browser, 'Discard changes and refresh');
    await browser.until(`document.querySelector('[name=displayName]:enabled')?.value==='Concurrent name' && !document.querySelector('[role=alert]')`, 'authoritative refresh');
    assert.equal(await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Disable account access').disabled`), true);
    await browser.evaluate(`document.querySelector('input[type=checkbox]').click();true`);
    await commercialClick(browser, 'Disable account access');
    await browser.until(`document.querySelector('.client-summary').textContent.includes('Disabled')`, 'disabled account');
    assert.equal(await fixture.auditLog.count({ where: { action: 'ACCOUNT_DISABLED', targetId: target.id } }), 1);
    await browser.evaluate(`document.querySelector('a.back').click();true`);
    await browser.until(`location.pathname==='/clients' && document.querySelector('tbody')?.textContent.includes('Concurrent name')`, 'directory reflects name through navigation');
  });
});

test('S1-B1 in Chrome conceals the profile and invalidates retained handlers after an account switch', { ...browserTest, timeout: 60_000 }, async () => {
  const target = await profileFixture(), admin = await signIn('admin');
  await withChrome(origin, target.normalizedEmail, async browser => {
    for (const pair of admin.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go('/clients/' + target.id);
    await browser.until(`document.querySelector('[name=displayName]:enabled')`, 'profile editor');
    await browser.evaluate(`window.oldProfileForm=document.querySelector('form');true`);
    const other = await signIn('coach');
    for (const pair of other.cookie.split('; ')) await browser.setCookie(origin, pair);
    await commercialClick(browser, 'Refresh profile');
    await browser.until(`document.querySelector('[role=alert]')?.textContent.includes('session or access changed')`, 'concealed denied profile');
    assert.equal(await browser.evaluate(`!document.querySelector('.client-summary,form,input') && !document.querySelector('.workspace-content').textContent.includes(${JSON.stringify(target.normalizedEmail)})`), true);
    for (const pair of admin.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.evaluate(`window.oldProfileForm.requestSubmit();true`);
    await browser.evaluate(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
    assert.equal(await fixture.auditLog.count({ where: { action: 'CLIENT_PROFILE_UPDATED', targetId: target.id } }), 0);
    assert.equal(await browser.evaluate(`!document.querySelector('form,input')`), true);
  });
});


test('S1-B1 in Chrome aborts and discards a delayed profile response when focus reveals an account switch', { ...browserTest, timeout: 60_000 }, async () => {
  const target = await profileFixture(), admin = await signIn('admin');
  await withChrome(origin, target.normalizedEmail, async browser => {
    for (const pair of admin.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go('/clients/' + target.id);
    await browser.until(`document.querySelector('[name=displayName]:enabled')`, 'profile editor');
    await browser.evaluate(`(()=>{const real=window.fetch;window.holdProfile=true;window.fetch=async(input,options)=>{
      if(window.holdProfile && String(input).endsWith('/clients/${target.id}')){window.holdProfile=false;
        const response=await real(input,options);const body=await response.json();window.heldProfileSignal=options.signal;
        return new Promise(resolve=>{window.releaseProfile=()=>resolve(Response.json(body));});}
      return real(input,options);};return true})()`);
    await commercialClick(browser, 'Refresh profile');
    await browser.until(`!!window.releaseProfile`, 'held authorized profile response');
    const other = await signIn('coach');
    for (const pair of other.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.evaluate(`dispatchEvent(new Event('focus'));true`);
    await browser.until(`document.querySelector('[role=alert]')?.textContent.includes('session or access changed')`, 'account switch invalidation');
    assert.equal(await browser.evaluate(`window.heldProfileSignal.aborted`), true);
    await browser.evaluate(`window.releaseProfile();new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))`);
    assert.equal(await browser.evaluate(`!document.querySelector('.client-summary,form,input') && !document.querySelector('.workspace-content').textContent.includes(${JSON.stringify(target.normalizedEmail)})`), true);
  });
});

test('S1-B1 in Chrome retains Staff reads without Admin controls and conceals data after grant revocation', { ...browserTest, timeout: 60_000 }, async () => {
  const target = await profileFixture(), staff = await signIn('clientManager');
  const user = await fixture.user.findUniqueOrThrow({ where: { normalizedEmail: email('clientManager') } });
  await withChrome(origin, target.normalizedEmail, async browser => {
    for (const pair of staff.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go('/clients/' + target.id);
    await browser.until(`document.querySelector('[data-client-profile][aria-busy="false"]') && document.querySelector('.client-summary')`, 'Staff profile read');
    assert.equal(await browser.evaluate(`document.querySelector('form,input,.client-maintenance')===null`), true);
    await fixture.staffGrant.update({ where: { staffUserId_permission: { staffUserId: user.id, permission: 'CLIENT_MANAGE' } }, data: { revokedAt: new Date() } });
    try {
      await commercialClick(browser, 'Refresh profile');
      await browser.until(`document.querySelector('[role=alert]')?.textContent.includes('session or access changed')`, 'grant denial clears profile');
      assert.equal(await browser.evaluate(`!document.querySelector('.client-summary') && !document.querySelector('.workspace-content').textContent.includes(${JSON.stringify(target.normalizedEmail)})`), true);
    } finally {
      await fixture.staffGrant.update({ where: { staffUserId_permission: { staffUserId: user.id, permission: 'CLIENT_MANAGE' } }, data: { revokedAt: null } });
    }
  });
});

test('S1-B1 draft in Chrome preserves dirty input and its original stale-edit precondition on focus and visibility', { ...browserTest, timeout: 60_000 }, async () => {
  const target = await profileFixture(), admin = await signIn('admin');
  await withChrome(origin, target.normalizedEmail, async browser => {
    for (const pair of admin.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go('/clients/' + target.id);
    await browser.until(`document.querySelector('[name=displayName]:enabled')`, 'profile editor');
    await commercialSet(browser, 'displayName', 'Unsaved Admin draft');
    await browser.evaluate(`(()=>{const real=window.fetch;window.profileWrites=[];window.profileReads=0;window.fetch=(input,options)=>{
      if(options?.method==='PATCH')window.profileWrites.push(JSON.parse(options.body));
      else if(String(input).endsWith('/clients/${target.id}'))window.profileReads++;return real(input,options);};return true})()`);
    for (const event of ['focus', 'visibilitychange']) {
      const concurrentName = 'Concurrent name after ' + event;
      await fixture.clientProfile.update({ where: { userId: target.id }, data: { displayName: concurrentName } });
      await browser.evaluate(event === 'focus' ? `dispatchEvent(new Event('focus'));true` : `document.dispatchEvent(new Event('visibilitychange'));true`);
      await browser.until(`document.querySelector('h1')?.textContent===${JSON.stringify(concurrentName)} && document.querySelector('[data-client-profile][aria-busy="false"]')`, 'automatic revalidation');
      assert.equal(await browser.evaluate(`document.querySelector('[name=displayName]').value`), 'Unsaved Admin draft');
    }
    await commercialClick(browser, 'Save display name');
    await browser.until(`document.querySelector('[role=alert]')?.textContent.includes('This profile changed')`, 'original draft conflicts with concurrent edit');
    assert.deepEqual(await browser.evaluate('window.profileWrites'), [{ displayName: 'Unsaved Admin draft', expectedDisplayName: 'Profile maintenance fixture' }]);
    const conflictReads = await browser.evaluate('window.profileReads');
    await browser.evaluate(`dispatchEvent(new Event('focus'));true`);
    await browser.until(`window.profileReads>${conflictReads} && document.querySelector('[data-client-profile][aria-busy="false"]') && !document.querySelector('[data-client-profile] [role=status]')`, 'conflicted draft revalidated');
    assert.equal(await browser.evaluate(`document.querySelector('[name=displayName]').value`), 'Unsaved Admin draft');
    assert.equal(await browser.evaluate(`document.querySelector('[name=displayName]').disabled`), true);
    assert.match(await browser.evaluate(`document.querySelector('[role=alert]').textContent`), /This profile changed/);
    assert.equal((await fixture.clientProfile.findUniqueOrThrow({ where: { userId: target.id } })).displayName, 'Concurrent name after visibilitychange');
    assert.equal(await fixture.auditLog.count({ where: { action: 'CLIENT_PROFILE_UPDATED', targetId: target.id } }), 0);
  });
});

test('S1-B1 draft in Chrome confirms explicit discard and resets the draft baseline after successful saves', { ...browserTest, timeout: 60_000 }, async () => {
  const target = await profileFixture(), admin = await signIn('admin');
  await withChrome(origin, target.normalizedEmail, async browser => {
    for (const pair of admin.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go('/clients/' + target.id);
    await browser.until(`document.querySelector('[name=displayName]:enabled')`, 'profile editor');
    await browser.evaluate(`(()=>{const real=window.fetch;window.profileWrites=[];window.profileReads=0;window.fetch=(input,options)=>{
      if(String(input).endsWith('/clients/${target.id}')){
        if(options?.method==='PATCH')window.profileWrites.push(JSON.parse(options.body));else window.profileReads++;
      }return real(input,options);};return true})()`);
    await commercialSet(browser, 'displayName', 'Do not discard silently');
    await fixture.clientProfile.update({ where: { userId: target.id }, data: { displayName: 'Latest saved name' } });
    const reads = await browser.evaluate('window.profileReads');
    await commercialClick(browser, 'Refresh profile');
    await browser.until(`document.querySelector('[aria-label="Confirm profile refresh"]')`, 'discard warning');
    assert.match(await browser.evaluate(`document.querySelector('[aria-label="Confirm profile refresh"]').textContent`), /discard.*unsaved/i);
    assert.equal(await browser.evaluate('window.profileReads'), reads, 'Opening confirmation must not refresh');
    await commercialClick(browser, 'Keep editing');
    await browser.until(`document.querySelector('[name=displayName]:enabled') && !document.querySelector('[aria-label="Confirm profile refresh"]')`, 'cancelled refresh');
    assert.equal(await browser.evaluate(`document.querySelector('[name=displayName]').value`), 'Do not discard silently');
    assert.equal(await browser.evaluate('window.profileReads'), reads, 'Cancelling must not refresh');
    await commercialClick(browser, 'Refresh profile');
    await commercialClick(browser, 'Discard changes and refresh');
    await browser.until(`document.querySelector('[name=displayName]:enabled')?.value==='Latest saved name'`, 'confirmed refresh');
    await commercialSet(browser, 'displayName', '  Saved draft  ');
    await commercialClick(browser, 'Save display name');
    await browser.until(`document.querySelector('[role=status]')?.textContent==='Display name saved.' && document.querySelector('[name=displayName]:enabled')?.value==='Saved draft'`, 'save resets draft');
    const savedReads = await browser.evaluate('window.profileReads');
    await commercialClick(browser, 'Refresh profile');
    await browser.until(`window.profileReads>${savedReads} && document.querySelector('[data-client-profile][aria-busy="false"]')`, 'pristine refresh needs no confirmation');
    assert.equal(await browser.evaluate(`document.querySelector('[aria-label="Confirm profile refresh"]')===null`), true);
    await commercialSet(browser, 'displayName', 'Second saved draft');
    await browser.evaluate(`dispatchEvent(new Event('focus'));true`);
    await browser.until(`document.querySelector('[data-client-profile][aria-busy="false"]') && document.querySelector('[name=displayName]:enabled')`, 'post-save revalidation');
    assert.equal(await browser.evaluate(`document.querySelector('[name=displayName]').value`), 'Second saved draft');
    await commercialClick(browser, 'Save display name');
    await browser.until(`document.querySelector('[role=status]')?.textContent==='Display name saved.' && document.querySelector('h1')?.textContent==='Second saved draft'`, 'second save');
    assert.deepEqual(await browser.evaluate('window.profileWrites'), [
      { displayName: 'Saved draft', expectedDisplayName: 'Latest saved name' },
      { displayName: 'Second saved draft', expectedDisplayName: 'Saved draft' },
    ]);
    assert.equal(await fixture.auditLog.count({ where: { action: 'CLIENT_PROFILE_UPDATED', targetId: target.id } }), 2);
  });
});

test('catalog relay returns a safe service unavailable response when the backend stops', async () => {
  const admin = await signIn('admin');
  await api.close();api=undefined;
  try {
    assert.equal((await relay(admin, 503, 'packages')).code, 'DASHBOARD_UNAVAILABLE');
    assert.deepEqual(await relay(admin, 503, fundingRoute(randomUUID())), { code: 'DASHBOARD_UNAVAILABLE' });
  }finally{api=await startApp(backendConfig);api.getHttpServer().on('request',()=>{upstreamRequests++;});}
});


test('S1-C complimentary relay preserves Admin boundaries, eligibility, replay and exact purchase audit scope', async () => {
  const f = await s1Fixture('0.00'), paid = await s1Fixture('20.00');
  for (const role of [null,'noGrant','reader','auditOnly','coach','client']) {
    const actor = role ? await signIn(role) : { cookie: '' };
    await relay(actor, role ? 403 : 401, 'purchases/complimentary', { method: 'POST', payload: f.acceptance });
  }
  for (const overrides of [{ csrf: 'wrong' }, { source: 'https://foreign.invalid' }]) {
    const before = upstreamRequests;
    await relay(f.admin, 403, 'purchases/complimentary', { method: 'POST', payload: f.acceptance, ...overrides });
    assert.equal(upstreamRequests, before, 'CSRF/Origin rejected before forwarding');
  }
  await relay(f.admin, 405, 'purchases/complimentary', { allow: 'POST' });
  await relay(f.admin, 404, 'purchases/complimentary/extra', { method: 'POST', payload: f.acceptance });
  await relay(f.admin, 400, 'purchases/complimentary?extra=1', { method: 'POST', payload: f.acceptance });
  await relay(f.admin, 400, 'purchases/complimentary', { method: 'POST', payload: { ...f.acceptance, clientId: 'invalid' } });
  await relay(f.admin, 404, 'purchases/complimentary', { method: 'POST', payload: { ...f.acceptance, clientId: randomUUID() } });
  const invalidSession = { ...f.admin, cookie: f.admin.cookie.replace(/__Host-ss_access=[^;]+/, '__Host-ss_access=invalid') };
  await relay(invalidSession, 401, 'purchases/complimentary', { method: 'POST', payload: f.acceptance });
  await relay(f.admin, 400, 'purchases/complimentary', { method: 'POST', payload: f.acceptance, key: '' });
  for (const invalid of [{ ...f.acceptance, purpose: ' ' }, { ...f.acceptance, agreementEvidence: '' }, { ...f.acceptance, state: 'ACTIVE' }]) {
    await relay(f.admin, 400, 'purchases/complimentary', { method: 'POST', payload: invalid });
  }
  await relay(f.admin, 413, 'purchases/complimentary', { method: 'POST', payload: { ...f.acceptance, purpose: 'x'.repeat(17000) } });
  assert.equal((await relay(f.admin, 409, 'purchases/complimentary', { method: 'POST', payload: paid.acceptance })).code, 'CATALOG_VERSION_NOT_ELIGIBLE');
  const intent = { method: 'POST', key: randomUUID(), payload: f.acceptance };
  const issued = await relay(f.admin, 201, 'purchases/complimentary', intent);
  const purchase = await fixture.purchase.findUniqueOrThrow({ where: { id: issued.purchaseId }, include: { membership: true, acceptance: true } });
  assert.deepEqual(issued, { purchaseId: purchase.id, acceptanceId: purchase.acceptance.id, membershipId: purchase.membership.id, status: 'PENDING_ACTIVATION' });
  assert.deepEqual(await relay(f.admin, 201, 'purchases/complimentary', intent), issued);
  assert.equal((await relay(f.admin, 409, 'purchases/complimentary', { method: 'POST', payload: f.acceptance })).code, 'COMPLIMENTARY_ACCEPTANCE_EXISTS');
  await relay(f.admin, 409, 'purchases/complimentary', { ...intent, payload: { ...f.acceptance, purpose: 'Changed retry' } });
  const initial = await relay(f.admin, 200, 'purchases/' + issued.purchaseId + '/audit');
  assert.equal(initial.items.length, 1); assert.equal(initial.items[0].targetId, issued.acceptanceId);
  for (const role of ['auditOnly','coach','client']) await relay(await signIn(role), 403, 'purchases/' + issued.purchaseId + '/audit');
  const other = await relay(f.admin, 201, 'purchases/complimentary', { method: 'POST', payload: (await s1Fixture('0.00')).acceptance });
  const otherAudit = await relay(f.admin, 200, 'purchases/' + other.purchaseId + '/audit');
  assert(initial.items.every(item => item.id !== otherAudit.items[0].id));
  await relay(f.admin, 400, 'purchases/' + issued.purchaseId + '/audit?after=' + otherAudit.items[0].id);
  const stale = await s1Fixture('0.00');
  await relay(stale.admin, 204, 'packages/' + stale.packageId + '/archive', { method: 'POST', payload: { expectedCurrentVersionId: stale.version.id } });
  await relay(stale.admin, 409, 'purchases/complimentary', { method: 'POST', payload: stale.acceptance });
});

test('S1-C in Chrome issues SAR 0 without payment, recovers lost replies and explicitly activates the same Membership', { ...browserTest, timeout: 60_000 }, async () => {
  const f = await s1Fixture('0.00'), paid = await s1Fixture('20.00');
  const paymentsBefore = await fixture.payment.count(), allocationsBefore = await fixture.paymentAllocation.count();
  await withChrome(origin, userPrefix, async browser => {
    for (const pair of f.admin.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go('/commercial');
    await browser.until(`document.querySelector('select[name=purchaseType]:enabled') && document.querySelectorAll('[name=clientId] option').length>1`, 'purchase choices');
    async function set(name, value, event = 'input') {
      await browser.evaluate(`(() => { const e = document.querySelector('[name="${name}"]'); const p = e.tagName === 'SELECT' ? HTMLSelectElement.prototype : e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(p, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('${event}', { bubbles: true })); return true; })()`);
    }
    const click = text => browser.until(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === ${JSON.stringify(text)}); if (!b || b.disabled) return false; b.click(); return true; })()`, text);
    await set('clientSearch',f.client.normalizedEmail);await click('Search Clients');
    await browser.until(`document.querySelector('[name=clientId] option[value="${f.client.id}"]')`,'scoped Client choice');
    await loadPackageChoice(browser,paid.version.id);
    assert.equal(await browser.evaluate(`!!document.querySelector('select[name=packageVersionId] option[value="${f.version.id}"]')`), false);
    await set('packageVersionId', paid.version.id, 'change');
    await set('purchaseType', 'COMPLIMENTARY', 'change');
    await loadPackageChoice(browser,f.version.id);
    assert.equal(await browser.evaluate(`document.querySelector('[name=packageVersionId]').value`), '');
    assert.equal(await browser.evaluate(`!!document.querySelector('select[name=packageVersionId] option[value="${paid.version.id}"]')`), false);
    await set('clientId', f.client.id, 'change'); await set('packageVersionId', f.version.id, 'change');
    await set('agreementEvidence', 'Synthetic complimentary agreement');
    assert.equal(await browser.evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Issue complimentary purchase').disabled`), true);
    await set('purpose', 'Approved complimentary trial');
    await browser.evaluate(`(() => { window.s1cFetch = window.fetch; window.s1cRequests = []; window.s1cFail = 'acceptance'; window.fetch = async(input, options) => {
      const url = String(input), stage = url === '/api/studio/v1/purchases/complimentary' ? 'acceptance' : /activate-membership$/.test(url) ? 'activation' : url.endsWith('/funding') ? 'funding' : null;
      window.s1cRequests.push({ url, stage, key: options?.headers?.['Idempotency-Key'], body: options?.body });
      const result = await window.s1cFetch(input, options); if (stage && stage === window.s1cFail && result.ok) { window.s1cFail = null; throw new TypeError('Synthetic lost response'); } return result;
    }; return true; })()`);
    await click('Issue complimentary purchase');
    await browser.until(`document.querySelector('[role=alert]') && [...document.querySelectorAll('button')].some(b => b.textContent === 'Retry same acceptance' && !b.disabled)`, 'issuance retry');
    assert.equal(await fixture.purchase.count({ where: { packageVersionId: f.version.id } }), 1);
    await browser.evaluate(`window.s1cFail = 'funding'; true`);
    await click('Retry same acceptance');
    await browser.until(`document.querySelector('[data-purchase-id]') && [...document.querySelectorAll('button')].some(b => b.textContent === 'Refresh funding and membership' && !b.disabled)`, 'read retry without repeating acknowledged issuance');
    assert.equal(await browser.evaluate(`document.querySelector('[name=amount]') === null`), true);
    await click('Refresh funding and membership');
    await browser.until(`document.querySelector('.membership-activation')?.textContent.includes('Pending activation')`, 'separate activation');
    const purchase = await fixture.purchase.findFirstOrThrow({ where: { packageVersionId: f.version.id }, include: { membership: true } });
    assert.equal(purchase.membership.status, 'PENDING_ACTIVATION');
    const membershipId = purchase.membership.id;
    await click('Activate membership');
    await browser.evaluate(`window.s1cFail = 'activation'; true`);
    await click('Confirm activation');
    await browser.until(`document.querySelector('.membership-activation [role=alert]')`, 'activation response lost');
    await click('Confirm activation');
    await browser.until(`document.querySelector('.membership-activation')?.textContent.includes('Membership activated.')`, 'activation recovered');
    await click('Refresh history');
    await browser.until(`document.querySelectorAll('.commercial-audit li').length === 2`, 'issuance and activation history');
    assert.equal(await fixture.membership.count({ where: { purchaseId: purchase.id } }), 1);
    assert.equal((await fixture.membership.findUniqueOrThrow({ where: { id: membershipId } })).status, 'ACTIVE');
    assert.equal(await fixture.payment.count(), paymentsBefore); assert.equal(await fixture.paymentAllocation.count(), allocationsBefore);
    const requests = await browser.evaluate('window.s1cRequests');
    assert(!requests.some(r => r.url.includes('/payments')));
    for (const stage of ['acceptance','activation']) {
      const attempts = requests.filter(r => r.stage === stage); assert.equal(attempts.length, 2);
      assert.equal(new Set(attempts.map(r => r.key)).size, 1); assert.equal(new Set(attempts.map(r => r.body)).size, 1);
    }
    assert.equal(requests.filter(r => r.stage === 'acceptance').length, 2, 'read recovery must not replay acknowledged issuance');
  });
});

test('S1-C in Chrome clears complimentary details after an account loses Admin access', { ...browserTest, timeout: 60_000 }, async () => {
  const f = await s1Fixture('0.00');
  await withChrome(origin, userPrefix, async browser => {
    for (const pair of f.admin.cookie.split('; ')) await browser.setCookie(origin, pair);
    await browser.go('/commercial');
    await browser.until(`document.querySelector('[name=purchaseType]:enabled') && document.querySelectorAll('[name=clientId] option').length>1`, 'workspace ready');
    async function set(name, value, event = 'input') { await browser.evaluate(`(() => { const e = document.querySelector('[name="${name}"]'), p = e.tagName === 'SELECT' ? HTMLSelectElement.prototype : e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(p,'value').set.call(e,${JSON.stringify(value)}); e.dispatchEvent(new Event('${event}',{bubbles:true})); return true; })()`); }
    const click = text => browser.until(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === ${JSON.stringify(text)}); if (!b || b.disabled) return false; b.click(); return true; })()`, text);
    await set('clientSearch',f.client.normalizedEmail);await click('Search Clients');
    await browser.until(`document.querySelector('[name=clientId] option[value="${f.client.id}"]')`,'scoped Client choice');
    await set('purchaseType', 'COMPLIMENTARY', 'change');
    await loadPackageChoice(browser,f.version.id);
    await set('clientId', f.client.id, 'change'); await set('packageVersionId', f.version.id, 'change');
    await set('agreementEvidence', 'Private synthetic evidence'); await set('purpose', 'Private synthetic purpose');
    await click('Issue complimentary purchase');
    await browser.until(`document.querySelector('.membership-activation')?.textContent.includes('Pending activation')`, 'pending complimentary Membership');
    const staff = await signIn('noGrant'); for (const pair of staff.cookie.split('; ')) await browser.setCookie(origin, pair);
    await click('Refresh history');
    await browser.until(`document.querySelector('[role=alert]')?.textContent === 'Your account does not have access to Purchase operations.'`, 'changed identity denied');
    assert.equal(await browser.evaluate(`document.querySelector('[data-purchase-id], .membership-activation, .commercial-audit, [name=agreementEvidence]') === null`), true);
    assert.equal((await fixture.purchase.findFirstOrThrow({ where: { packageVersionId: f.version.id }, include: { membership: true } })).membership.status, 'PENDING_ACTIVATION');
  });
});

async function loadPackageChoice(browser,id){
 await browser.until(`(()=>{if(document.querySelector('select[name=packageVersionId] option[value="${id}"]'))return true;
 const more=[...document.querySelectorAll('button')].find(b=>b.textContent==='Load more packages');if(more&&!more.disabled)more.click();return false;})()`,'package choice through pagination');
}

test('S5 relay enforces exact paths, actor/CSRF, Admin verification and Client ledger privacy', async()=>{
 const f=await dashboardAttendanceFixture(30),m=await fixture.membership.findUniqueOrThrow({where:{id:f.confirmed.membershipId}});
 const adminId=(await fixture.user.findUniqueOrThrow({where:{normalizedEmail:email('admin')}})).id;
 const path=attendanceDetail(f.own.id)+'/participants/'+f.confirmed.id+'/verify';
 const body={membershipId:m.id,expectedScheduleRevision:f.own.revision,expectedRevision:1};
 const post={method:'POST',payload:body,headers:{'x-studio-actor':adminId}};
 await relay(f.coach,204,attendanceDetail(f.own.id)+'/submit',{method:'POST',payload:{expectedScheduleRevision:f.own.revision,entries:[{bookingId:f.confirmed.id,expectedRevision:0,outcome:'ATTENDED'}]}});
 await relay(f.admin,405,path,{allow:'POST'});await relay(f.admin,400,path+'?extra=yes',post);
 await relay(f.admin,403,path,{...post,source:'https://wrong.example'});await relay(f.admin,403,path,{...post,headers:{'x-studio-actor':randomUUID()}});
 await relay(f.coach,403,'attendance/verification-queue');
 const pending=await relay(f.admin,200,'attendance/verification-queue?membershipId='+m.id);assert.equal(pending.items.length,1);
 const key=randomUUID();await relay(f.admin,204,path,{...post,key});await relay(f.admin,204,path,{...post,key});await relay(f.admin,409,path,post);
 const client=await signIn('client'),other=await signIn('clientSecond');
 const view=await relay(client,200,'entitlements/memberships/'+m.id);assert.equal(view.balance,1);assert.equal(view.entries.length,2);assert.doesNotMatch(JSON.stringify(view),/auditId|reason|agreement|payment|commission|sourceKey/);
 await relay(other,404,'entitlements/memberships/'+m.id);await relay(client,403,'attendance/verification-queue');
});
test('S5 in Chrome verifies with explicit confirmation, recovers a lost response and shows own Client balance/history',browserTest,async()=>{
 const f=await dashboardAttendanceFixture(90),m=await fixture.membership.findUniqueOrThrow({where:{id:f.confirmed.membershipId}});
 const config=await relay(f.admin,200,'attendance-policy/configuration');await relay(f.admin,201,'attendance-policy/configuration',{method:'POST',payload:{policy:{...config.policy,minimumMinutes:{...config.policy.minimumMinutes,[f.own.sessionTypeId]:20}},reason:'Approved duration fixture'}});
 await relay(f.coach,201,'attendance-policy/submissions',{method:'POST',payload:{bookingId:f.confirmed.id,expectedScheduleRevision:f.own.revision,expectedRevision:0,outcome:'COMPLETED',actualStart:f.own.startsAt.toISOString(),actualEnd:f.own.endsAt.toISOString()}});
 await withChrome(origin,clientName('client'),async browser=>{
  for(const pair of f.admin.cookie.split('; '))await browser.setCookie(origin,pair);
  await browser.go('/attendance?scheduledSessionId='+f.own.id);const row=`document.querySelector('[data-booking-id="${f.confirmed.id}"]')`;
  await browser.until(`${row}?.textContent.includes('Remaining sessions: 2')`,'pending exact-Membership review');
  await browser.evaluate(`window.s5Fetch=window.fetch;window.s5Attempts=[];window.s5Lost=false;window.fetch=async(input,options)=>{const result=await window.s5Fetch(input,options);if(String(input).endsWith('/verifications')){window.s5Attempts.push({key:options.headers['Idempotency-Key'],body:options.body});if(result.ok&&!window.s5Lost){window.s5Lost=true;throw new TypeError('Synthetic lost result');}}return result;};true`);
  const verify=`[...${row}.querySelectorAll('button')].find(b=>b.textContent.trim()==='Verify this record')`;
  await browser.evaluate(`(${verify}).click();true`);assert.equal(await fixture.attendanceVerification.count({where:{bookingId:f.confirmed.id}}),0);
  await browser.evaluate(`${row}.querySelector('input[name=confirmVerification]').click();(${verify}).click();true`);
  await browser.until(`[...document.querySelectorAll('button')].some(b=>b.textContent==='Retry original request'&&!b.disabled)`,'same request recovery');assert.equal(await fixture.attendanceVerification.count({where:{bookingId:f.confirmed.id}}),1);
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Retry original request').click();true`);await browser.until(`${row}?.textContent.includes('verified')&&!${row}.querySelector('input[name=confirmVerification]')`,'verified latest record');
  const attempts=await browser.evaluate('window.s5Attempts');assert.equal(attempts.length,2);assert.deepEqual(attempts[0],attempts[1]);
  const client=await signIn('client');for(const pair of client.cookie.split('; '))await browser.setCookie(origin,pair);
  await browser.go('/entitlements');const member=`document.querySelector('[data-membership-id="${m.id}"]')`;
  await browser.until(`${member}?.textContent.includes('ledger balance 1')`,'Client own remaining units');
  await browser.evaluate(`${member}.querySelector('button').click();true`);
  await browser.until(`document.body.textContent.includes('CONSUMPTION')&&document.body.textContent.includes('INITIAL_GRANT')`,'immutable usage history');
  assert.equal(await browser.evaluate(`document.body.textContent.includes('Separate Admin entitlement decision')`),false);
  if(process.env.STUDIO_EVIDENCE_DIR)require('node:fs').writeFileSync(require('node:path').join(process.env.STUDIO_EVIDENCE_DIR,'s5-client-history.png'),Buffer.from(await browser.screenshot(),'base64'));
 });
});

test('S6 finance relay preserves exact scope, actor/CSRF checks and original installment evidence',async()=>{
 const f=await s1Fixture('100.00'),{purchaseId}=await relay(f.admin,201,'purchases/positive-price',{method:'POST',payload:f.acceptance}),root='finance/purchases/'+purchaseId;
 const body={installments:[{amount:'40.00',dueOn:'2026-01-01'},{amount:'60.00',dueOn:'2090-01-01'}],agreementEvidence:'Synthetic separately agreed schedule'};
 const headers={'x-studio-actor':f.adminUser.id};
 await relay(f.admin,405,root+'/installments',{allow:'POST'});await relay(f.admin,400,root+'/installments?extra=yes',{method:'POST',payload:body,headers});await relay(f.admin,403,root+'/installments',{method:'POST',payload:body,headers,source:'https://wrong.invalid'});await relay(f.admin,403,root+'/installments',{method:'POST',payload:body,headers:{'x-studio-actor':randomUUID()}});
 const key=randomUUID();await relay(f.admin,201,root+'/installments',{method:'POST',payload:body,headers,key});await relay(f.admin,201,root+'/installments',{method:'POST',payload:body,headers,key});
 const detail=await relay(f.admin,200,root);assert.equal(detail.installments.length,2);assert.equal(detail.overdueAmount,'40.00');
 await relay(f.admin,201,'finance/installments/'+detail.installments[0].id+'/due-date',{method:'POST',payload:{expectedRevision:0,dueOn:'2090-02-01',reason:'Internal Admin extension note'},headers});
 const own=await signIn('client'),other=await signIn('clientSecond'),coach=await signIn('coach');
 const safe=await relay(own,200,root);assert.equal(safe.installments[0].originalDueOn,'2026-01-01');assert.equal(safe.installments[0].effectiveDueOn,'2090-02-01');assert.doesNotMatch(JSON.stringify(safe),/Internal Admin|reason|actorId|agreementEvidence|commission/);
 await relay(other,404,root);await relay(coach,403,root);await relay(own,403,root+'/installments',{method:'POST',payload:body,headers:{'x-studio-actor':f.client.id}});
});
test('S6 in Chrome records an immutable schedule, revises a due date with reason and exposes scoped Client history',browserTest,async()=>{
 const f=await s1Fixture('100.00'),{purchaseId}=await relay(f.admin,201,'purchases/positive-price',{method:'POST',payload:f.acceptance});
 await withChrome(origin,userPrefix,async browser=>{
  for(const pair of f.admin.cookie.split('; '))await browser.setCookie(origin,pair);
  await browser.go('/finance');const row=`document.querySelector('[data-purchase-id="${purchaseId}"]')`;
  for(let n=0;n<8;n++){await browser.until(`document.querySelector('[data-purchase-id] button:not(:disabled)')`,'receivables ready');if(await browser.evaluate(`!!${row}`))break;await commercialClick(browser,'Load more receivables');}
  await browser.until(`${row}?.querySelector('button:not(:disabled)')`,'purchase receivable');await browser.evaluate(`${row}.querySelector('button').click();true`);
  await browser.until(`document.querySelector('form[aria-label="Installment schedule"] [name="amount-0"]')`,'schedule entry');
  async function set(selector,value){await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));return true;})()`);}
  await set('[name="amount-0"]','40.00');await set('[name="due-0"]','2026-01-01');await set('[name="amount-1"]','60.00');await set('[name="due-1"]','2090-01-01');await set('[name="scheduleEvidence"]','Synthetic installment agreement');
  browser.answerNextDialog(true);await browser.evaluate(`document.querySelector('form[aria-label="Installment schedule"]').requestSubmit();true`);
  await browser.until(`document.querySelector('[aria-label="Purchase installment details"]')?.textContent.includes('Installment 1')&&!document.querySelector('[aria-label="Installment schedule"]')`,'immutable schedule persisted');
  const detail=await relay(f.admin,200,'finance/purchases/'+purchaseId),first=detail.installments[0];
  const form=`form[aria-label="Revise installment 1 due date"]`;
  await set(form+' [name=dueOn]','2090-02-01');await set(form+' [name=dueReason]','Private reason for agreed extension');
  browser.answerNextDialog(true);await browser.evaluate(`document.querySelector(${JSON.stringify(form)}).requestSubmit();true`);
  await browser.until(`document.querySelector('[data-installment-id="${first.id}"]')?.textContent.includes('Effective due 2090-02-01')`,'revised date preserves original');
  const client=await signIn('client');for(const pair of client.cookie.split('; '))await browser.setCookie(origin,pair);
  await browser.go('/finance');for(let n=0;n<8;n++){await browser.until(`document.querySelector('[data-purchase-id] button:not(:disabled)')`,'own receivables ready');if(await browser.evaluate(`!!${row}`))break;await commercialClick(browser,'Load more receivables');}await browser.until(`${row}?.querySelector('button:not(:disabled)')`,'own purchase summary');await browser.evaluate(`${row}.querySelector('button').click();true`);
  await browser.until(`document.querySelector('[data-installment-id="${first.id}"]')?.textContent.includes('Original due 2026-01-01')`,'own historical installment');
  assert.equal(await browser.evaluate(`!!document.querySelector('form[aria-label="Installment schedule"], form[aria-label="Revise installment 1 due date"]')`),false);assert.equal(await browser.evaluate(`document.body.textContent.includes('Private reason')`),false);
  if(process.env.STUDIO_EVIDENCE_DIR)require('node:fs').writeFileSync(require('node:path').join(process.env.STUDIO_EVIDENCE_DIR,'s6-client-installments.png'),Buffer.from(await browser.screenshot(),'base64'));
 });
});


test('S8 inbox relay enforces ownership, exact methods, CSRF and Admin-only operations',async()=>{
 const user=await fixture.user.findUniqueOrThrow({where:{normalizedEmail:email('client')}}),a=await fixture.auditLog.create({data:{actorId:user.id,action:'CATALOG_CREATED',targetType:'PACKAGE',targetId:randomUUID(),redactedDetails:{}}});
 const job=await fixture.notificationOutbox.create({data:{auditId:a.id,recipientId:user.id,resourceId:randomUUID(),category:'MEMBERSHIP',channel:'IN_APP',state:'PENDING',availableAt:new Date(0)}});
 await api.get(require('../../backend/dist/notifications/notification.service.js').Notifications).dispatch(1);
 const client=await signIn('client'),other=await signIn('clientSecond'),id=user.id,path='notifications/'+job.id+'/read',headers={'x-studio-actor':id};
 assert((await relay(client,200,'notifications')).items.some(x=>x.id===job.id));
 await relay(client,405,path,{allow:'POST'});await relay(client,403,path,{method:'POST',payload:{read:true},headers,source:'https://wrong.example'});await relay(client,400,path,{method:'POST',payload:{read:true,recipientId:id},headers});
 const otherUser=await fixture.user.findUniqueOrThrow({where:{normalizedEmail:email('clientSecond')}});await relay(other,404,path,{method:'POST',payload:{read:true},headers:{'x-studio-actor':otherUser.id}});
 await relay(client,204,path,{method:'POST',payload:{read:true},headers});await relay(client,403,'notifications/failures');await relay(client,400,'notifications?limit=101');
});
test('S8 in Chrome reads own bilingual inbox and saves preferences without external delivery',browserTest,async()=>{
 const user=await fixture.user.findUniqueOrThrow({where:{normalizedEmail:email('client')}}),a=await fixture.auditLog.create({data:{actorId:user.id,action:'CATALOG_CREATED',targetType:'PACKAGE',targetId:randomUUID(),reason:'Private admin note',redactedDetails:{}}});
 const job=await fixture.notificationOutbox.create({data:{auditId:a.id,recipientId:user.id,resourceId:randomUUID(),category:'BOOKING',channel:'IN_APP',state:'PENDING',availableAt:new Date(0)}});
 await api.get(require('../../backend/dist/notifications/notification.service.js').Notifications).dispatch(1);
 const client=await signIn('client');await withChrome(origin,userPrefix,async browser=>{
  for(const pair of client.cookie.split('; '))await browser.setCookie(origin,pair);await browser.go('/notifications');
  await browser.until(`document.querySelector('[data-notification-id="${job.id}"] button:not(:disabled)')`,'own inbox');
  assert.equal(await browser.evaluate(`document.body.textContent.includes('Private admin note')||document.body.textContent.includes('Delivery failures and paused jobs')`),false);
  await browser.evaluate(`document.querySelector('[data-notification-id="${job.id}"] button').click();true`);
  await browser.until(`document.querySelector('[data-notification-id="${job.id}"] button')?.textContent==='Mark unread'`,'read persisted');
  await browser.evaluate(`(()=>{const e=document.querySelector('select');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,'ar');e.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
  await browser.until(`document.querySelector('select').value==='ar'`,'Arabic preference');await browser.evaluate(`[...document.querySelectorAll('button')].find(e=>e.textContent==='Save notification preferences').click();true`);
  await browser.until(`document.querySelector('[data-notification-id="${job.id}"] h2')?.textContent.includes('الحجز')`,'Arabic inbox template');
  if(process.env.STUDIO_EVIDENCE_DIR)require('node:fs').writeFileSync(resolve(process.env.STUDIO_EVIDENCE_DIR,'s8-arabic-inbox.png'),Buffer.from(await browser.screenshot(),'base64'));
 });
 assert((await fixture.notificationInbox.findUniqueOrThrow({where:{id:job.id}})).readAt);assert.equal((await fixture.notificationPreference.findUniqueOrThrow({where:{userId:user.id}})).locale,'ar');
});

test('S9 Client booking relay binds the actor and exact Membership and keeps change approval Admin-only',async()=>{
 const f=await dashboardBookingFixture(),client=await signIn('client'),headers={'x-studio-actor':f.clientId},path='client-workflows/bookings',payload={scheduledSessionId:f.session.id,membershipId:f.membership.id};
 await relay(client,403,path,{method:'POST',payload,headers,source:'https://wrong.example'});await relay(client,400,path,{method:'POST',payload:{...payload,clientId:f.otherClient},headers});await relay(client,403,'client-workflows/pending-changes');
 const create={method:'POST',payload,headers,key:randomUUID()},b=await relay(client,201,path,create);assert.deepEqual(await relay(client,201,path,create),b);assert.equal((await fixture.booking.findUniqueOrThrow({where:{id:b.bookingId}})).status,'PENDING');
 const r=await relay(client,201,path+'/'+b.bookingId+'/changes',{method:'POST',payload:{kind:'CANCEL',reason:'Own request'},headers});assert.equal((await fixture.booking.findUniqueOrThrow({where:{id:b.bookingId}})).status,'PENDING');await relay(client,403,'client-workflows/changes/'+r.requestId+'/decision',{method:'POST',payload:{decision:'APPROVED',reason:'No Client authority'},headers});
 const adminUser=await fixture.user.findUniqueOrThrow({where:{normalizedEmail:email('admin')}});await relay(f.admin,200,'client-workflows/changes/'+r.requestId+'/decision',{method:'POST',payload:{decision:'APPROVED',reason:'Admin reviewed'},headers:{'x-studio-actor':adminUser.id}});assert.equal((await fixture.booking.findUniqueOrThrow({where:{id:b.bookingId}})).status,'CANCELLED');
});
test('S9 in Chrome recovers a Client booking once and lets Admin explicitly decide the Client cancellation request',browserTest,async()=>{
 const f=await dashboardBookingFixture(),client=await signIn('client');
 await withChrome(origin,userPrefix,async browser=>{
  for(const pair of client.cookie.split('; '))await browser.setCookie(origin,pair);await browser.go('/booking-workflows');
  await browser.until(`document.querySelector('select[name=scheduledSessionId]:enabled option[value="${f.session.id}"]')`,'own available session');
  await browser.evaluate(`(()=>{const s=document.querySelector('select[name=scheduledSessionId]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'${f.session.id}');s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
  await browser.until(`document.querySelector('select[name=membershipId]:enabled option[value="${f.membership.id}"]')`,'exact Membership');
  await browser.evaluate(`(()=>{const s=document.querySelector('select[name=membershipId]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'${f.membership.id}');s.dispatchEvent(new Event('change',{bubbles:true}));window.s9Fetch=window.fetch;window.s9Attempts=[];window.s9Lost=false;window.fetch=async(input,options)=>{const r=await window.s9Fetch(input,options);if(String(input).endsWith('/client-workflows/bookings')&&options?.method==='POST'){window.s9Attempts.push({key:options.headers['Idempotency-Key'],body:options.body});if(r.ok&&!window.s9Lost){window.s9Lost=true;throw new TypeError('Lost booking result');}}return r;};return true;})()`);
  const submit=`[...document.querySelectorAll('button')].find(b=>b.textContent==='Review booking request')`;browser.answerNextDialog(true);await browser.evaluate(`${submit}.click();true`);
  const retry=`[...document.querySelectorAll('button')].find(b=>b.textContent==='Retry the same booking request')`;await browser.until(`${retry}&&!${retry}.disabled`,'saved booking retry');await browser.evaluate(`${retry}.click();true`);await browser.until(`!${retry}&&document.querySelector('article[data-booking-record]')`,'pending own booking');
  const attempts=await browser.evaluate('window.s9Attempts');assert.equal(attempts.length,2);assert.deepEqual(attempts[0],attempts[1]);const bookings=await fixture.booking.findMany({where:{scheduledSessionId:f.session.id,clientId:f.clientId}});assert.equal(bookings.length,1);const b=bookings[0];assert.equal(b.membershipId,f.membership.id);assert.equal(b.status,'PENDING');
  await relay(f.admin,204,'bookings/'+b.id+'/approve',{method:'POST',payload:{}});
  await browser.evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Refresh bookings').click();true`);await browser.until(`document.querySelector('[data-booking-record="${b.id}"]')?.textContent.includes('CONFIRMED')`,'Admin confirmation visible');
  const form=`document.querySelector('[data-booking-record="${b.id}"] form')`;await browser.evaluate(`${form}.querySelector('[name=reason]').value='Client requested cancellation';true`);browser.answerNextDialog(true);await browser.evaluate(`${form}.requestSubmit();true`);await browser.until(`document.body.textContent.includes('Cancellation · PENDING')`,'own change history');assert.equal((await fixture.booking.findUniqueOrThrow({where:{id:b.id}})).status,'CONFIRMED');
  const r=await fixture.bookingChangeRequest.findFirstOrThrow({where:{bookingId:b.id}});for(const pair of f.admin.cookie.split('; '))await browser.setCookie(origin,pair);await browser.go('/booking-workflows');const review=`document.querySelector('[data-booking-record="${r.id}"] form')`;await browser.until(`${review}?.querySelector('fieldset:not(:disabled)')`,'Admin change review');
  await browser.evaluate(`(()=>{const f=${review};f.querySelector('[name=decision]').value='APPROVED';f.querySelector('[name=reason]').value='Reviewed cancellation separately';return true;})()`);browser.answerNextDialog(true);await browser.evaluate(`${review}.requestSubmit();true`);await browser.until(`!document.querySelector('[data-booking-record="${r.id}"]')`,'Admin decision completed');assert.equal((await fixture.booking.findUniqueOrThrow({where:{id:b.id}})).status,'CANCELLED');
  if(process.env.STUDIO_EVIDENCE_DIR)require('node:fs').writeFileSync(resolve(process.env.STUDIO_EVIDENCE_DIR,'s9-admin-booking-review.png'),Buffer.from(await browser.screenshot(),'base64'));
 });
});

test('S11 operational relay protects Admin snapshots, exact export bodies and current exporter downloads',async()=>{
 const admin=await signIn('admin'),u=await fixture.user.findUniqueOrThrow({where:{normalizedEmail:email('admin')}}),headers={'x-studio-actor':u.id},body={type:'REPORT',reason:'Operational export review'},path='operations/exports';
 await relay(await signIn('client'),403,'operations/report');await relay(await signIn('coach'),403,'operations/readiness');await relay(admin,405,path,{allow:'POST'});await relay(admin,403,path,{method:'POST',payload:body,headers,source:'https://wrong.example'});await relay(admin,403,path,{method:'POST',payload:body,headers:{'x-studio-actor':randomUUID()}});await relay(admin,400,path,{method:'POST',payload:{...body,rawSql:'secret'},headers});
 const command={method:'POST',payload:body,headers,key:randomUUID()},created=await relay(admin,201,path,command);assert.deepEqual(await relay(admin,201,path,command),created);
 const download=await fetch(origin+'/api/studio/v1/operations/exports/'+created.exportId,{headers:{cookie:admin.cookie}});assert.equal(download.status,200);assert.match(download.headers.get('content-disposition'),/attachment; filename="strength-studio-export-/);assert.match(download.headers.get('cache-control'),/no-store/);const data=await download.json();assert.equal(data.content.currency,'SAR');assert(!JSON.stringify(data).includes('commission'));
 await relay(admin,400,'operations/report?limit=2');await relay(admin,400,'operations/queues?kind=COMMISSION');await relay(admin,404,'operations/exports/not-a-uuid');assert.equal((await relay(admin,200,'operations/readiness')).backup.status,'UNATTESTED');
});
test('S11 in Chrome filters persisted queues, recovers an audited export once and shows honest readiness',browserTest,async()=>{
 const admin=await signIn('admin'),client=await fixture.user.findUniqueOrThrow({where:{normalizedEmail:email('client')}});const {paymentId}=await relay(admin,201,'payments',{method:'POST',payload:{clientId:client.id,intakeId:randomUUID(),amount:'42.50',currency:'SAR',method:'CASH',receivedAt:new Date().toISOString()}});
 await withChrome(origin,userPrefix,async browser=>{
  for(const pair of admin.cookie.split('; '))await browser.setCookie(origin,pair);await browser.go('/operations-center');
  const changeSelect=async(label,value)=>browser.evaluate(`(()=>{const e=document.querySelector('select[aria-label="${label}"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,'${value}');e.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
  await browser.until(`document.querySelector('select[aria-label="Queue filter"]:enabled')`,'operational queues');await changeSelect('Queue filter','PAYMENT_REVIEW');
  await browser.until(`document.querySelector('tbody')?.textContent.includes('${paymentId}')`,'real pending receipt queue');assert.match(await browser.evaluate(`document.querySelector('tbody').textContent`),/42.50/);
  const form=`[...document.querySelectorAll('form')].find(f=>f.querySelector('legend')?.textContent==='Audited JSON export')`;await browser.until(`${form}?.querySelector('fieldset:not(:disabled)')`,'export controls ready');
  await browser.evaluate(`(()=>{const f=${form};f.querySelector('[name=type]').value='QUEUES';f.querySelector('[name=reason]').value='Reviewed operation export';window.s11Fetch=window.fetch;window.s11Attempts=[];window.s11Lost=false;window.fetch=async(input,options)=>{const r=await window.s11Fetch(input,options);if(String(input).endsWith('/operations/exports')&&options?.method==='POST'){window.s11Attempts.push({key:options.headers['Idempotency-Key'],body:options.body});if(r.ok&&!window.s11Lost){window.s11Lost=true;throw new TypeError('Lost export result');}}return r;};return true;})()`);
  browser.answerNextDialog(true);await browser.evaluate(`${form}.requestSubmit();true`);const retry=`[...document.querySelectorAll('button')].find(b=>b.textContent==='Retry the same export request')`;await browser.until(`${retry}&&!${retry}.disabled`,'same export retry');await browser.evaluate(`${retry}.click();true`);await browser.until(`document.querySelector('a[download]')`,'own export link');const attempts=await browser.evaluate('window.s11Attempts');assert.equal(attempts.length,2);assert.deepEqual(attempts[0],attempts[1]);
  const artifact=await browser.evaluate(`fetch(document.querySelector('a[download]').href).then(r=>r.json())`);assert.equal(artifact.kind,'QUEUES');assert(artifact.content.items.length<=50);assert(artifact.content.items.every(r=>r.kind==='PAYMENT_REVIEW'));assert.equal(await fixture.operationalExport.count({where:{id:artifact.id}}),1);
  await changeSelect('Operations view','readiness');await browser.until(`document.body.textContent.includes('UNATTESTED')&&document.body.textContent.includes('NOT_AUTHORIZED')`,'honest production readiness');
  await changeSelect('Operations view','report');await browser.until(`document.body.textContent.includes('Authorized payment principal')`,'source-based financial report');if(process.env.STUDIO_EVIDENCE_DIR)require('node:fs').writeFileSync(resolve(process.env.STUDIO_EVIDENCE_DIR,'s11-operations-report.png'),Buffer.from(await browser.screenshot(),'base64'));
 });
});

async function prepareE3Commercial(browser, f) {
  for (const pair of f.admin.cookie.split('; ')) await browser.setCookie(origin, pair);
  await browser.go('/commercial');
  await browser.until(`document.querySelector('[name=clientSearch]:enabled')`, 'commercial ready');
  await commercialSet(browser, 'clientSearch', f.client.normalizedEmail);
  await commercialClick(browser, 'Search Clients');
  await browser.until(`document.querySelector('[name=clientId]:enabled option[value="${f.client.id}"]')`, 'client choice');
  await loadPackageChoice(browser, f.version.id);
  await commercialSet(browser, 'clientId', f.client.id, 'change');
  await commercialSet(browser, 'packageVersionId', f.version.id, 'change');
  await commercialSet(browser, 'agreementEvidence', 'Synthetic E3 agreement');
  await commercialSet(browser, 'purpose', 'E3 browser recovery');
}

test('E3-02 in Chrome deterministic receipt rejection releases inputs and authorization rejection releases its reason', { ...browserTest, timeout: 60000 }, async () => {
  const f = await s1Fixture();
  await withChrome(origin, userPrefix, async browser => {
    await prepareE3Commercial(browser, f);
    await commercialClick(browser, 'Record purchase acceptance');
    await browser.until(`document.querySelector('[name=amount]:enabled')`, 'payment ready');
    // The real backend rejects a syntactically valid but nonexistent controlled namespace.
    await browser.evaluate(`(() => { const inputs = [...document.querySelectorAll('.commercial-form input')];
      for (const [fragment,value] of [['Controlled receipt namespace',${JSON.stringify(randomUUID())}],['Exact physical receipt','E3-REJECTED']]) {
        const input = inputs.find(e => e.parentElement.textContent.includes(fragment));
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value); input.dispatchEvent(new Event('input',{bubbles:true}));
      } return true; })()`);
    await commercialClick(browser, 'Record and verify payment');
    await browser.until(`document.querySelector('[role=alert]')?.textContent.includes('CONFLICT')`, 'confirmed rejection');
    assert.equal(await browser.evaluate(`document.querySelector('[name=amount]').disabled`), false, 'confirmed failure must unlock editable receipt');
    await browser.evaluate(`(() => { for(const input of document.querySelectorAll('.commercial-form input')) if(input.parentElement.textContent.includes('namespace') || input.parentElement.textContent.includes('Exact physical')) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'');input.dispatchEvent(new Event('input',{bubbles:true}));} return true; })()`);
    await commercialClick(browser, 'Record and verify payment');
    await browser.until(`document.querySelector('[name=authorizationReason]:enabled')`, 'verified receipt');
    await commercialSet(browser, 'authorizationReason', 'First source review');
    await browser.evaluate(`window.e3OriginalFetch=window.fetch; window.e3AuthRequests=[];window.e3RejectAuth=true;
      window.fetch=async(input,options)=>{if(/payments\\/[^/]+\\/authorize$/.test(String(input))){window.e3AuthRequests.push({key:options.headers['Idempotency-Key'],body:options.body});if(window.e3RejectAuth){window.e3RejectAuth=false;return Response.json({code:'PAYMENT_EVIDENCE_REVIEW_REQUIRED'},{status:400});}}return window.e3OriginalFetch(input,options);};true`);
    await commercialClick(browser, 'Authorize and allocate verified payment');
    await browser.until(`document.querySelector('[role=alert]')?.textContent.includes('PAYMENT_EVIDENCE_REVIEW_REQUIRED')`, 'authorization rejected');
    assert.equal(await browser.evaluate(`document.querySelector('[name=authorizationReason]').disabled`), false);
    await commercialSet(browser, 'authorizationReason', 'Corrected source review');
    await commercialClick(browser, 'Authorize and allocate verified payment');
    await browser.until(`document.querySelector('.membership-activation')`, 'corrected authorization completes');
    const requests = await browser.evaluate('window.e3AuthRequests');
    assert.equal(requests.length, 2); assert.notEqual(requests[0].key, requests[1].key);
    assert.equal(JSON.parse(requests[1].body).evidenceExceptionReason, 'Corrected source review');
  });
});

test('E3-02 in Chrome lost acceptance response survives navigation with immutable retry and no duplicate purchase', { ...browserTest, timeout: 60000 }, async () => {
  const f = await s1Fixture();
  await withChrome(origin, userPrefix, async browser => {
    await prepareE3Commercial(browser, f);
    await browser.evaluate(`window.e3OriginalFetch=window.fetch;window.fetch=async(input,options)=>{
      const response=await window.e3OriginalFetch(input,options);if(String(input)==='/api/studio/v1/purchases/positive-price'&&response.ok){window.e3LostIntent={key:options.headers['Idempotency-Key'],body:options.body};throw new TypeError('Synthetic lost acknowledgement');}return response;};true`);
    await commercialClick(browser, 'Record purchase acceptance');
    await browser.until(`document.querySelector('[role=alert]')`, 'unknown acceptance outcome');
    const original = await browser.evaluate('window.e3LostIntent');
    assert.equal(await fixture.purchase.count({ where: { packageVersionId: f.version.id } }), 1);
    await browser.go('/commercial');
    await browser.until(`document.querySelector('.commercial-workspace[aria-busy=false]')`, 'restored workflow');
    assert.equal(await browser.evaluate(`[...document.querySelectorAll('button')].some(b=>b.textContent==='Retry same acceptance')`), true, 'navigation must retain unresolved original acceptance');
    await browser.evaluate(`window.e3RetryFetch=window.fetch;window.fetch=async(input,options)=>{if(String(input)==='/api/studio/v1/purchases/positive-price')window.e3RetriedIntent={key:options.headers['Idempotency-Key'],body:options.body};return window.e3RetryFetch(input,options);};true`);
    await commercialClick(browser, 'Retry same acceptance');
    await browser.until(`document.querySelector('[name=amount]:enabled')`, 'replayed purchase acknowledgement');
    assert.deepEqual(await browser.evaluate('window.e3RetriedIntent'), original);
    assert.equal(await fixture.purchase.count({ where: { packageVersionId: f.version.id } }), 1);
  });
});

test('E3-02 in Chrome lost receipt and authorization acknowledgements survive reload without duplicate money operations', { ...browserTest, timeout: 90000 }, async () => {
  for (const stage of ['record', 'verify', 'authorize', 'allocate']) {
    const f = await s1Fixture();
    const reference = 'E3-reload-' + randomUUID();
    await withChrome(origin, userPrefix, async browser => {
      await prepareE3Commercial(browser, f);
      await commercialClick(browser, 'Record purchase acceptance');
      await browser.until(`document.querySelector('[name=amount]:enabled')`, 'receipt ready');
      await commercialSet(browser, 'reference', reference);
      await browser.evaluate(`window.e3Fetch=window.fetch; window.e3Lost=null; window.e3Stage=${JSON.stringify(stage)};
        window.fetch=async(input,options)=>{const url=String(input);const stage=url==='/api/studio/v1/payments'?'record':/payments\\/[^/]+\\/verify$/.test(url)?'verify':/payments\\/[^/]+\\/authorize$/.test(url)?'authorize':/payments\\/[^/]+\\/allocations$/.test(url)?'allocate':null;
          const response=await window.e3Fetch(input,options);if(stage===window.e3Stage&&response.ok){window.e3Lost={path:url,key:options.headers['Idempotency-Key'],body:options.body};window.e3Stage=null;throw new TypeError('Lost financial acknowledgement');}return response;};true`);
      await commercialClick(browser, 'Record and verify payment');
      if (['authorize', 'allocate'].includes(stage)) {
        await browser.until(`document.querySelector('[name=authorizationReason]:enabled')`, 'source review');
        await commercialSet(browser, 'authorizationReason', 'Reviewed synthetic source evidence');
        await commercialClick(browser, 'Authorize and allocate verified payment');
      }
      await browser.until(`document.querySelector('[role=alert]')?.textContent.includes('unknown')`, 'unconfirmed financial result');
      const original = await browser.evaluate('window.e3Lost');
      assert(original, 'test must lose a real successful server response');
      await browser.go('/commercial');
      await browser.until(`document.querySelector('.commercial-workspace[aria-busy=false]')`, 'recovered checkpoints');
      await browser.evaluate(`window.e3RetryFetch=window.fetch;window.e3Retried=[];window.fetch=async(input,options)=>{if(options?.headers?.['Idempotency-Key'])window.e3Retried.push({path:String(input),key:options.headers['Idempotency-Key'],body:options.body});return window.e3RetryFetch(input,options);};true`);
      // A rejection of this retry cannot disprove the earlier committed, unacknowledged request.
      await browser.evaluate(`window.e3RejectPath=${JSON.stringify(original.path)};window.e3RejectFetch=window.fetch;window.fetch=async(input,options)=>{
        if(String(input)===window.e3RejectPath){window.e3RejectPath=null;return Response.json({code:'CSRF_DENIED'},{status:403});}return window.e3RejectFetch(input,options);};true`);
      await commercialClick(browser, ['record', 'verify'].includes(stage) ? 'Retry receipt verification' : 'Authorize and allocate verified payment');
      await browser.until(`document.querySelector('[role=alert]')?.textContent.includes('PRIOR_OUTCOME_UNKNOWN_CSRF_DENIED')`, 'prior outcome remains unknown after rejected retry');
      if (['record', 'verify'].includes(stage)) {
        assert.equal(await browser.evaluate(`document.querySelector('[name=amount]').disabled`), true);
        await commercialClick(browser, 'Retry receipt verification');
        await browser.until(`document.querySelector('[name=authorizationReason]:enabled')`, 'receipt resolved');
        await commercialSet(browser, 'authorizationReason', 'Reviewed synthetic source evidence');
      }
      await commercialClick(browser, 'Authorize and allocate verified payment');
      await browser.until(`document.querySelector('.membership-activation')`, 'allocation resolved');
      const retries = await browser.evaluate('window.e3Retried');
      assert.deepEqual(retries.find(r => r.path === original.path), original, stage + ' must replay the immutable request');
      const receipt = await fixture.payment.findMany({ where: { reference } });
      assert.equal(receipt.length, 1, 'one original receipt after lost ' + stage);
      assert.equal(await fixture.paymentAllocation.count({ where: { paymentId: receipt[0].id } }), 1);
      assert.equal(await fixture.paymentAuthorization.count({ where: { paymentId: receipt[0].id } }), 1);
    });
  }
});

test('E3 finance BFF projects nonempty settlement adjustments with explicit recent-history metadata', async () => {
  const f = await s1Fixture('200.00');
  const { purchaseId } = await relay(f.admin, 201, 'purchases/positive-price', { method: 'POST', payload: f.acceptance });
  const { creditLotId } = await relay(f.admin, 201, 'finance/clients/' + f.client.id + '/credit', { method: 'POST', payload: { amount: '10.00', reason: 'Synthetic credit source' } });
  const { entryId } = await relay(f.admin, 201, 'finance/credit-lots/' + creditLotId + '/apply', { method: 'POST', payload: { purchaseId, amount: '1.00', reason: 'Synthetic settlement evidence' } });
  const detail = await relay(f.admin, 200, 'finance/purchases/' + purchaseId);
  assert.equal(detail.settledAmount, '1.00');
  assert.deepEqual(detail.settlementAdjustments.map(({id, kind, amount}) => ({id, kind, amount})), [{id: entryId, kind: 'CREDIT_APPLY', amount: '1.00'}]);
  assert.equal(detail.settlementAdjustmentsHasMore, false);
});

test('Attendance policy BFF enforces CSRF, actor and reviewer boundaries and relays private dispute evidence without exposing internal notes',async()=>{
 const f=await dashboardAttendanceFixture(120),client=await signIn('client'),other=await signIn('clientSecond'),staff=await signIn('noGrant'),root='attendance-policy/';
 const selection={bookingId:f.confirmed.id,expectedRevision:1,expectedScheduleRevision:f.own.revision};
 await relay(f.coach,404,root+'history/not-a-uuid');await relay(f.admin,400,root+'queue?upstream=https://invalid.example');await relay(f.admin,400,root+'configuration?extra=1');
 await relay(f.coach,403,root+'submissions',{method:'POST',source:'https://invalid.example',payload:{}});
 await relay(f.coach,403,root+'submissions',{method:'POST',headers:{'x-studio-actor':f.admin.id},payload:{}});
 await relay(f.coach,400,root+'submissions',{method:'POST',payload:{...selection,outcome:'NO_SHOW',noShowConfirmed:true,role:'ADMIN'}});
 await relay(staff,403,root+'queue');await relay(client,403,root+'verifications',{method:'POST',payload:selection});
 const submission={...selection,expectedRevision:0,outcome:'COACH_ABSENT',coachAbsenceReason:'Coach unavailable',notes:''};const key=randomUUID();const capture=await relay(f.coach,201,root+'submissions',{method:'POST',payload:submission,key});assert.deepEqual(await relay(f.coach,201,root+'submissions',{method:'POST',payload:submission,key}),capture);
 await fixture.staffGrant.create({data:{staffUserId:staff.id,permission:'ATTENDANCE_VERIFY',changedById:f.admin.id}});
 const staffPage=await fetch(origin+'/attendance',{headers:{cookie:staff.cookie}});const staffHtml=await staffPage.text();assert(staffHtml.includes('Attendance review'));assert(!staffHtml.includes('Your account does not have access'));
 const verified=await relay(staff,201,root+'verifications',{method:'POST',payload:selection});const original=(await relay(client,200,root+'history/'+f.confirmed.id)).items[0];assert.equal(original.currentVerificationId,verified.reference);assert(!JSON.stringify(original).includes('Coach unavailable'));
 const d=await relay(client,201,root+'disputes',{method:'POST',payload:{bookingId:f.confirmed.id,verificationId:verified.reference,reason:'OTHER',explanation:'Please check this session'}});let dispute=(await relay(client,200,root+'disputes')).items.find(x=>x.id===d.reference);
 await relay(staff,201,root+'disputes/'+d.reference+'/actions',{method:'POST',payload:{action:'MORE_INFORMATION_REQUIRED',explanation:'Please attach evidence of the session.',internalNotes:'PRIVATE POLICY REVIEW NOTE',expectedEventId:dispute.events.at(-1).id}});
 dispute=(await relay(client,200,root+'disputes')).items.find(x=>x.id===d.reference);assert.equal(dispute.state,'MORE_INFORMATION_REQUIRED');assert(!JSON.stringify(dispute).includes('PRIVATE POLICY REVIEW NOTE'));
 const pdf=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n'),uploadPath=origin+'/api/studio/v1/'+root+'disputes/'+d.reference+'/evidence',uploadKey=randomUUID();
 async function upload(actor,extra={}){return fetch(uploadPath,{method:'POST',headers:{cookie:actor.cookie,origin,'x-csrf-token':actor.csrf,'x-studio-actor':actor.id,'idempotency-key':uploadKey,'content-type':'application/pdf',...extra},body:pdf});}
 assert.equal((await upload(client,{'x-studio-actor':other.id})).status,403);assert.equal((await upload(client,{'x-csrf-token':'wrong'})).status,403);const first=await upload(client);assert.equal(first.status,201);const evidence=await first.json();assert.deepEqual(await(await upload(client)).json(),evidence);assert.equal(await fixture.attendanceEvidence.count({where:{disputeId:d.reference}}),1);
 const fileUrl=origin+'/api/studio/v1/'+root+'evidence/'+evidence.reference;
 assert.equal((await fetch(fileUrl,{headers:{cookie:other.cookie}})).status,404);assert.equal((await fetch(fileUrl,{headers:{cookie:f.coach.cookie}})).status,404);
 for(const actor of [client,staff]){const r=await fetch(fileUrl,{headers:{cookie:actor.cookie}});assert.equal(r.status,200);assert.match(r.headers.get('content-disposition'),/^attachment/);assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.equal(r.headers.get('cache-control'),'private, no-store');assert.deepEqual(Buffer.from(await r.arrayBuffer()),pdf);}
 await fixture.staffGrant.update({where:{staffUserId_permission:{staffUserId:staff.id,permission:'ATTENDANCE_VERIFY'}},data:{revokedAt:new Date()}});await relay(staff,403,root+'queue');const denied=await(await fetch(origin+'/attendance',{headers:{cookie:staff.cookie}})).text();assert(denied.includes('Your account does not have access to Attendance.'));
});
