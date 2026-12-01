#!/usr/bin/env node
/**
 * S17-C4 Requalification Gate 2: Operational Staging Backup & Sanitized Restore (F-15)
 * + Live NestJS Application Startup Verification against the Restored Database.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const root = resolve(process.cwd());
const { PrismaClient } = require(join(root, 'apps/backend/node_modules/@prisma/client'));
const { startApp } = require(join(root, 'apps/backend/dist/app.js'));
const { loadConfig } = require(join(root, 'apps/backend/dist/platform/config.js'));

const suffix = randomBytes(4).toString('hex');
const sourceDb = `strength_studio_staging_${suffix}`;
const restoredDb = `strength_studio_restore_staging_${suffix}`;
const adminEmail = 'admin.staging@staging.local';
const adminPassword = 'Synthetic-Staging-Restore-Passphrase-2026!';
const prismaBin = join(root, 'apps/backend/node_modules/prisma/build/index.js');

const baseApi = new URL(process.env.DATABASE_URL);
const baseMig = new URL(process.env.MIGRATION_DATABASE_URL);
assert(['127.0.0.1', 'localhost'].includes(baseApi.hostname), 'Loopback PostgreSQL required');
const controlUrl = new URL(baseMig);
controlUrl.pathname = '/postgres';

const srcApiUrl = new URL(baseApi);
srcApiUrl.pathname = '/' + sourceDb;
const srcMigUrl = new URL(baseMig);
srcMigUrl.pathname = '/' + sourceDb;

const rstApiUrl = new URL(baseApi);
rstApiUrl.pathname = '/' + restoredDb;
const rstMigUrl = new URL(baseMig);
rstMigUrl.pathname = '/' + restoredDb;

const owner = new PrismaClient({ datasourceUrl: controlUrl.href });
const tempDir = mkdtempSync(join(tmpdir(), 'studio-c4-backup-'));
chmodSync(tempDir, 0o700);
const archiveDir = join(tempDir, 'archives');
mkdirSync(archiveDir, { mode: 0o700 });
const keyFile = join(tempDir, 'backup.key');
writeFileSync(keyFile, randomBytes(32), { mode: 0o600 });

let srcDbClient, rstDbClient, app;

try {
  console.log(`[C4-BACKUP] Creating staging source database ${sourceDb}`);
  await owner.$executeRawUnsafe(`CREATE DATABASE "${sourceDb}"`);

  // 1. Migrate + run explicit staging bootstrap
  execFileSync(
    process.execPath,
    [prismaBin, 'migrate', 'deploy', '--schema', join(root, 'apps/backend/prisma/schema.prisma')],
    { env: { ...process.env, DATABASE_URL: srcApiUrl.href, MIGRATION_DATABASE_URL: srcMigUrl.href }, stdio: 'inherit' },
  );
  execFileSync(process.execPath, [join(root, 'apps/backend/dist/staging-bootstrap.js')], {
    env: {
      ...process.env,
      NODE_ENV: 'staging',
      APP_ENV: 'staging',
      DATABASE_URL: srcApiUrl.href,
      MIGRATION_DATABASE_URL: srcMigUrl.href,
      DASHBOARD_ORIGIN: 'https://staging.strength-studio.invalid',
      AUTH_SIGNING_KEY: randomBytes(32).toString('hex'),
      ONBOARDING_DELIVERY_KEY: randomBytes(32).toString('hex'),
      TRUSTED_PROXIES: '127.0.0.1/32',
      STAGING_BOOTSTRAP_ENABLED: 'true',
      STAGING_BOOTSTRAP_EXPECTED_DB: sourceDb,
      STAGING_BOOTSTRAP_ADMIN_EMAIL: adminEmail,
      STAGING_BOOTSTRAP_ADMIN_PASSWORD: adminPassword,
      STAGING_BOOTSTRAP_SYNTHETIC_DOMAIN: 'staging.local',
    },
    stdio: 'inherit',
  });

  // 2. Seed an active auth_session, unconsumed PASSWORD_RESET auth_token (ADV-08),
  // and PENDING notification_outbox row to prove post-restore sanitization
  srcDbClient = new PrismaClient({ datasourceUrl: srcMigUrl.href });
  const adminUser = await srcDbClient.user.findUniqueOrThrow({ where: { normalizedEmail: adminEmail } });
  const clientUser = await srcDbClient.user.findFirstOrThrow({ where: { role: 'CLIENT' } });
  const preBackupResetToken = randomBytes(32).toString('base64url');
  const preBackupResetDigest = createHash('sha256').update(preBackupResetToken).digest('hex');
  await srcDbClient.authToken.create({
    data: {
      userId: clientUser.id,
      purpose: 'PASSWORD_RESET',
      digest: preBackupResetDigest,
      expiresAt: new Date(Date.now() + 1800_000),
    },
  });
  await srcDbClient.authSession.create({
    data: {
      userId: adminUser.id,
      expiresAt: new Date(Date.now() + 3600_000),
    },
  });
  const auditRow = await srcDbClient.auditLog.findFirstOrThrow();
  await srcDbClient.$executeRaw`
    INSERT INTO public.notification_outbox (audit_id, recipient_id, category, resource_id, channel, state)
    VALUES (${auditRow.id}::uuid, ${clientUser.id}::uuid, 'BOOKING', ${randomUUID()}::uuid, 'IN_APP', 'PENDING')
  `;

  // 3. Execute operational staging backup
  const backupEnv = {
    ...process.env,
    STUDIO_BACKUP_SCOPE: 'staging',
    APP_ENV: 'staging',
    STUDIO_BACKUP_EXPECTED_DB: sourceDb,
    STUDIO_BACKUP_DATABASE_URL: srcMigUrl.href,
    STUDIO_BACKUP_KEY_FILE: keyFile,
  };
  const backupOut = JSON.parse(
    execFileSync(
      'python3',
      [join(root, 'infra/backup/studio_backup.py'), 'backup', '--directory', archiveDir],
      { env: backupEnv, encoding: 'utf8' },
    ),
  );
  console.log('[C4-BACKUP] Backup result:', JSON.stringify(backupOut));
  assert.equal(backupOut.scope, 'STAGING_OPERATIONAL');
  assert.equal(backupOut.database, sourceDb);

  // 4. Verify MAC-authenticated retention dry-run
  const retentionOut = JSON.parse(
    execFileSync(
      'python3',
      [join(root, 'infra/backup/studio_backup.py'), 'retention', '--directory', archiveDir],
      { env: backupEnv, encoding: 'utf8' },
    ),
  );
  assert.equal(retentionOut.macVerified, true);
  assert.equal(retentionOut.scope, 'STAGING_OPERATIONAL');
  assert.equal(retentionOut.retain.length, 1);

  // 5. Prove tampered copy fails BEFORE target DB creation
  const tamperedArchive = backupOut.archive.replace('.bak.gcm', '-tampered.bak.gcm');
  const rawBytes = readFileSync(backupOut.archive);
  rawBytes[rawBytes.length - 1] ^= 0xff;
  writeFileSync(tamperedArchive, rawBytes, { mode: 0o600 });
  copyFileSync(backupOut.manifest, tamperedArchive + '.json');
  let tamperFailed = false;
  try {
    execFileSync(
      'python3',
      [
        join(root, 'infra/backup/studio_backup.py'),
        'restore',
        '--archive',
        tamperedArchive,
        '--target-db',
        restoredDb,
        '--keep-target',
        '--post-restore-sanitize',
      ],
      { env: backupEnv, stdio: 'pipe' },
    );
  } catch {
    tamperFailed = true;
  }
  assert.equal(tamperFailed, true, 'Tampered staging backup MUST fail before creating target DB');
  const [{ exists: targetCreatedOnTamper }] = await owner.$queryRaw`
    SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname = ${restoredDb}) AS exists
  `;
  assert.equal(targetCreatedOnTamper, false, 'Target DB must not be created when archive authentication fails');

  // 6. Execute operational sanitized restore retaining target DB for live app boot
  const restoreOut = JSON.parse(
    execFileSync(
      'python3',
      [
        join(root, 'infra/backup/studio_backup.py'),
        'restore',
        '--archive',
        backupOut.archive,
        '--target-db',
        restoredDb,
        '--keep-target',
        '--post-restore-sanitize',
      ],
      { env: backupEnv, encoding: 'utf8' },
    ),
  );
  console.log('[C4-BACKUP] Restore result:', JSON.stringify(restoreOut));
  assert.equal(restoreOut.status, 'VERIFIED_STAGING_RESTORE');
  assert.equal(restoreOut.retained, true);
  assert.equal(restoreOut.runtimeAppendOnlyVerified, true);
  assert.ok(restoreOut.sanitized.revokedSessions >= 1);
  assert.ok(restoreOut.sanitized.consumedTokens >= 1, 'ADV-08: Restore sanitization must consume unconsumed auth_token rows');
  assert.ok(restoreOut.sanitized.pausedNotifications >= 1);

  // Verify zero active sessions, zero unconsumed auth_tokens, and zero pending/leased notifications remain in restored DB
  rstDbClient = new PrismaClient({ datasourceUrl: rstMigUrl.href });
  const [{ activeSessions, unconsumedTokens, pendingOutbox }] = await rstDbClient.$queryRaw`
    SELECT
      (SELECT count(*)::int FROM public.auth_session WHERE revoked_at IS NULL) AS "activeSessions",
      (SELECT count(*)::int FROM public.auth_token WHERE consumed_at IS NULL) AS "unconsumedTokens",
      (SELECT count(*)::int FROM public.notification_outbox WHERE state IN ('PENDING', 'LEASED')) AS "pendingOutbox"
  `;
  assert.equal(activeSessions, 0, 'Restored DB must have zero resurrected active auth_sessions');
  assert.equal(unconsumedTokens, 0, 'ADV-08: Restored DB must have zero unconsumed auth_token rows');
  assert.equal(pendingOutbox, 0, 'Restored DB must have zero pending/leased notification_outbox rows');

  // 7. Boot LIVE NestJS application against the restored DB using least-privilege studio_api
  console.log(`[C4-BACKUP] Booting live NestJS application against restored database ${restoredDb}...`);
  const cfg = loadConfig({
    ...process.env,
    NODE_ENV: 'staging',
    APP_ENV: 'staging',
    DATABASE_URL: rstApiUrl.href,
    DASHBOARD_ORIGIN: 'https://staging.strength-studio.invalid',
    AUTH_SIGNING_KEY: randomBytes(32).toString('hex'),
    ONBOARDING_DELIVERY_KEY: randomBytes(32).toString('hex'),
    TRUSTED_PROXIES: '127.0.0.1/32',
    EMAIL_TRANSPORT: 'sandbox',
    STAGING_ATTENDANCE_ENABLED: 'true',
    STAGING_NOTIFICATIONS_ENABLED: 'true',
    STAGING_EMAIL_SANDBOX_MODE: 'memory',
    STAGING_WORKERS_ENABLED: 'false',
  });
  app = await startApp({ ...cfg, host: '127.0.0.1', port: 0 });
  const base = (await app.getUrl()) + '/api/v1';

  const healthRes = await fetch(base + '/health/ready');
  assert.equal(healthRes.status, 200, 'Restored DB /health/ready must return 200');

  const loginRes = await fetch(base + '/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.82' },
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  assert.equal(loginRes.status, 200, 'Bootstrapped Admin must log in against restored DB');
  const { accessToken } = await loginRes.json();

  const opsReady = await fetch(base + '/operations/readiness', {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  assert.equal(opsReady.status, 200);

  const pkgsRes = await fetch(base + '/packages/management', {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  assert.equal(pkgsRes.status, 200);
  const pkgsJson = await pkgsRes.json();
  assert.ok(pkgsJson.items.length >= 1, 'Restored synthetic catalog packages must be readable');

  // ADV-08: Prove the pre-backup PASSWORD_RESET token cannot be replayed against the restored live app
  const replayResetRes = await fetch(base + '/auth/reset-password', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.83' },
    body: JSON.stringify({
      token: preBackupResetToken,
      password: 'Attempted-Replay-After-Restore-2026!',
    }),
  });
  assert.equal(
    replayResetRes.status,
    400,
    'ADV-08: Pre-backup PASSWORD_RESET token must be rejected after sanitized restore',
  );

  console.log('[C4-BACKUP] PASS: Staging encrypted backup, tamper guard, sanitized restore & live app startup verified.');
} finally {
  await app?.close();
  await rstDbClient?.$disconnect();
  await srcDbClient?.$disconnect();
  await owner.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${restoredDb}" WITH (FORCE)`).catch(() => {});
  await owner.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${sourceDb}" WITH (FORCE)`).catch(() => {});
  await owner.$disconnect();
  rmSync(tempDir, { recursive: true, force: true });
}
