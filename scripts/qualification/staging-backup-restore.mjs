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
const interruptedDb = `strength_studio_interrupt_staging_${suffix}`;
const occupiedDb = `strength_studio_occupied_staging_${suffix}`;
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

  // Before first migration, prove the new database is empty and qualify its encrypted logical snapshot.
  const emptyEnv={...process.env,STUDIO_BACKUP_SCOPE:'staging',APP_ENV:'staging',STUDIO_BACKUP_EXPECTED_DB:sourceDb,STUDIO_BACKUP_DATABASE_URL:srcMigUrl.href,STUDIO_BACKUP_KEY_FILE:keyFile,STUDIO_BACKUP_PRE_SCHEMA:'true'};
  const emptyBackup=JSON.parse(execFileSync('python3',[join(root,'infra/backup/studio_backup.py'),'backup','--directory',join(tempDir,'pre-schema')],{env:emptyEnv,encoding:'utf8'}));
  const emptyRestore=JSON.parse(execFileSync('python3',[join(root,'infra/backup/studio_backup.py'),'restore','--archive',emptyBackup.archive],{env:emptyEnv,encoding:'utf8'}));
  assert.equal(emptyRestore.status,'VERIFIED_PRE_SCHEMA_RESTORE');assert.deepEqual(emptyRestore.counts,{preSchemaUserObjects:0});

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
  // open/expired/consumed onboarding_challenge rows (RE-E-02: SETUP, EMAIL, PASSWORD),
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
  // RE-E-02: Seed synthetic invited users with SETUP, EMAIL, PASSWORD (valid), expired SETUP, and already-consumed EMAIL challenges
  const onboardingUser = await srcDbClient.user.create({
    data: {
      normalizedEmail: 'onboarding.restore@staging.local',
      role: 'CLIENT',
      accountState: 'INVITED',
    },
  });
  await srcDbClient.clientProfile.create({
    data: { userId: onboardingUser.id, displayName: 'Onboarding Restore Subject' },
  });
  await srcDbClient.clientOnboarding.create({
    data: { userId: onboardingUser.id, createdBy: adminUser.id, origin: 'ADMIN_CLIENT', revision: 1 },
  });
  const expiredOnboardingUser = await srcDbClient.user.create({
    data: {
      normalizedEmail: 'onboarding.expired@staging.local',
      role: 'CLIENT',
      accountState: 'INVITED',
    },
  });
  await srcDbClient.clientProfile.create({
    data: { userId: expiredOnboardingUser.id, displayName: 'Onboarding Expired Subject' },
  });
  await srcDbClient.clientOnboarding.create({
    data: { userId: expiredOnboardingUser.id, createdBy: adminUser.id, origin: 'ADMIN_CLIENT', revision: 1 },
  });
  const preBackupSetupToken = randomBytes(32).toString('base64url');
  const preBackupEmailToken = randomBytes(32).toString('base64url');
  const preBackupPasswordToken = randomBytes(32).toString('base64url');
  const preBackupExpiredSetupToken = randomBytes(32).toString('base64url');
  const alreadyConsumedToken = randomBytes(32).toString('base64url');
  const hashTok = (t) => createHash('sha256').update(t).digest('hex');
  await srcDbClient.onboardingChallenge.createMany({
    data: [
      {
        userId: onboardingUser.id,
        purpose: 'SETUP',
        revision: 1,
        digest: hashTok(preBackupSetupToken),
        expiresAt: new Date(Date.now() + 24 * 3600_000),
      },
      {
        userId: onboardingUser.id,
        purpose: 'EMAIL',
        revision: 1,
        digest: hashTok(preBackupEmailToken),
        expiresAt: new Date(Date.now() + 24 * 3600_000),
      },
      {
        userId: onboardingUser.id,
        purpose: 'PASSWORD',
        revision: 1,
        digest: hashTok(preBackupPasswordToken),
        expiresAt: new Date(Date.now() + 15 * 60_000),
      },
      {
        userId: expiredOnboardingUser.id,
        purpose: 'SETUP',
        revision: 1,
        digest: hashTok(preBackupExpiredSetupToken),
        createdAt: new Date(Date.now() - 2 * 3600_000),
        expiresAt: new Date(Date.now() - 3600_000),
      },
      {
        userId: onboardingUser.id,
        purpose: 'EMAIL',
        revision: 1,
        digest: hashTok(alreadyConsumedToken),
        createdAt: new Date(Date.now() - 120_000),
        expiresAt: new Date(Date.now() + 24 * 3600_000),
        consumedAt: new Date(Date.now() - 60_000),
      },
    ],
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

  // Manual commission records are private financial facts and must survive an encrypted/sanitized restore.
  const commissionCoach=await srcDbClient.user.findFirstOrThrow({where:{role:'COACH',accountState:'ACTIVE'}});
  const commissionId=randomUUID();
  async function commissionRecord(operation,revision,payload,action){
    const event=await srcDbClient.auditLog.create({data:{actorId:adminUser.id,action,targetType:'COMMISSION_DISTRIBUTION',targetId:commissionId,requestId:randomUUID(),reason:'Synthetic backup qualification',redactedDetails:{operation}}});
    const recordId=randomUUID();const [r]=await srcDbClient.$queryRaw`SELECT public.studio_commission_write(${adminUser.id}::uuid,${operation},${commissionId}::uuid,${revision}::integer,${JSON.stringify(payload)}::jsonb,${event.id}::uuid,${recordId}::uuid) AS result`;
    assert.equal(r.result,'OK');return recordId;
  }
  await commissionRecord('assign',0,{coachId:commissionCoach.id,amount:'100.01',periodStart:'2026-11-01',periodEnd:'2026-11-30',notes:'Synthetic private distribution'},'COMMISSION_ASSIGNED');
  const reversedPayment=await commissionRecord('pay',1,{amount:'40.01',paidAt:new Date(Date.now()-1000).toISOString(),reference:'Synthetic manual payout',notes:'Synthetic Coach-visible payment'},'COMMISSION_PAYMENT_RECORDED');
  await commissionRecord('reverse',2,{paymentId:reversedPayment},'COMMISSION_PAYMENT_REVERSED');
  await commissionRecord('pay',3,{amount:'20.00',paidAt:new Date(Date.now()-1000).toISOString(),reference:'Synthetic corrected payout',notes:''},'COMMISSION_PAYMENT_RECORDED');

  const deletionRequestId=randomUUID();
  const deletionAudit=await srcDbClient.auditLog.create({data:{actorId:clientUser.id,action:'ACCOUNT_DELETION_REQUESTED',targetType:'ACCOUNT_DELETION_REQUEST',targetId:deletionRequestId,requestId:randomUUID(),redactedDetails:{processingEnabled:false}}});
  await srcDbClient.accountDeletionRequest.create({data:{id:deletionRequestId,userId:clientUser.id,auditId:deletionAudit.id}});
  const deletionReason='Synthetic request receipt; processor remains disabled';
  const receiptAudit=await srcDbClient.auditLog.create({data:{actorId:adminUser.id,action:'ACCOUNT_DELETION_ACKNOWLEDGED',targetType:'ACCOUNT_DELETION_REQUEST',targetId:deletionRequestId,requestId:randomUUID(),reason:deletionReason,redactedDetails:{processingEnabled:false}}});
  await srcDbClient.accountDeletionAcknowledgement.create({data:{requestId:deletionRequestId,actorId:adminUser.id,auditId:receiptAudit.id,reason:deletionReason}});

  // 3. Execute real backup while another connection commits after the dump snapshot.
  const usersBeforeBackup = await srcDbClient.user.count();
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
      [join(root, 'scripts/qualification/backup_concurrency.py'), archiveDir],
      { env: backupEnv, encoding: 'utf8' },
    ),
  );
  console.log('[C4-BACKUP] Backup result:', JSON.stringify(backupOut));
  assert.equal(backupOut.scope, 'STAGING_OPERATIONAL');
  assert.equal(backupOut.database, sourceDb);
  assert.equal(await srcDbClient.user.count(), usersBeforeBackup + 1, 'E3-B01: concurrent source write must commit');
  const backupManifest = JSON.parse(readFileSync(backupOut.manifest, 'utf8'));
  assert.equal(backupManifest.countsAfterDump.users, usersBeforeBackup, 'E3-B01: manifest must use the dump snapshot, not later source state');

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

  // RE-E-I01: A real parent SIGINT after CREATE acknowledgement must still clean up.
  const interrupted = JSON.parse(execFileSync('python3', [
    join(root, 'scripts/qualification/restore_interrupt.py'), backupOut.archive, interruptedDb,
  ], { env: backupEnv, encoding: 'utf8' }));
  assert.equal(interrupted.interrupted, true);
  const [{ exists: interruptedTargetExists }] = await owner.$queryRaw`
    SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname = ${interruptedDb}) AS exists
  `;
  assert.equal(interruptedTargetExists, false, 'RE-E-I01: SIGINT after committed CREATE must not retain target');

  // Ownership is recorded only after successful CREATE: an existing database survives.
  await owner.$executeRawUnsafe(`CREATE DATABASE "${occupiedDb}"`);
  const [occupiedBefore] = await owner.$queryRaw`SELECT oid::text AS oid FROM pg_database WHERE datname = ${occupiedDb}`;
  assert.throws(() => execFileSync('python3', [
    join(root, 'infra/backup/studio_backup.py'), 'restore', '--archive', backupOut.archive,
    '--target-db', occupiedDb, '--keep-target', '--post-restore-sanitize',
  ], { env: backupEnv, stdio: 'pipe' }));
  const [occupiedAfter] = await owner.$queryRaw`SELECT oid::text AS oid FROM pg_database WHERE datname = ${occupiedDb}`;
  assert.deepEqual(occupiedAfter, occupiedBefore, 'RE-E-I01: failed CREATE must preserve the existing target');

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
  assert.ok(
    restoreOut.sanitized.revokedOnboardingChallenges >= 4,
    `RE-E-02: Restore sanitization must revoke open/expired onboarding_challenge rows, got ${JSON.stringify(restoreOut.sanitized)}`,
  );
  assert.ok(restoreOut.sanitized.pausedNotifications >= 1);

  // Verify zero active sessions, zero unconsumed auth_tokens, zero open onboarding_challenges,
  // consumed challenge preserved intact, and zero pending/leased notifications remain in restored DB
  rstDbClient = new PrismaClient({ datasourceUrl: rstMigUrl.href });
  assert.equal(await rstDbClient.user.count(), usersBeforeBackup, 'E3-B01: restored users must match the dump snapshot');
  assert.equal(await rstDbClient.user.findUnique({ where: { id: backupOut.concurrentUserId } }), null, 'E3-B01: later source commit must not leak into restored snapshot');
  const restoredAccountRequest=await rstDbClient.accountDeletionRequest.findUniqueOrThrow({where:{id:deletionRequestId},include:{acknowledgement:true}});
  assert.equal(restoredAccountRequest.userId,clientUser.id);assert(restoredAccountRequest.acknowledgement);assert.equal(restoredAccountRequest.acknowledgement.reason,deletionReason);
  assert.equal((await rstDbClient.user.findUniqueOrThrow({where:{id:clientUser.id}})).accountState,'ACTIVE');

  const [restoredCommission]=await rstDbClient.$queryRaw`SELECT public.studio_commission_read(${adminUser.id}::uuid,NULL,${commissionId}::uuid,25,NULL) AS value`;
  assert.equal(restoredCommission.value.amount,'100.01');assert.equal(restoredCommission.value.paidAmount,'20.00');assert.equal(restoredCommission.value.status,'PARTIALLY_PAID');
  assert.equal(restoredCommission.value.payments.length,2);assert.equal(restoredCommission.value.payments.filter(p=>p.reversedAt!==null).length,1);assert.equal(restoredCommission.value.history.length,1);
  const restoredApi=new PrismaClient({datasourceUrl:rstApiUrl.href});
  try{await assert.rejects(restoredApi.$queryRaw`SELECT * FROM commission_private.distribution`,e=>e.meta?.code==='42501');}finally{await restoredApi.$disconnect();}

  const [{ activeSessions, unconsumedTokens, openChallenges, preservedConsumed, pendingOutbox }] = await rstDbClient.$queryRaw`
    SELECT
      (SELECT count(*)::int FROM public.auth_session WHERE revoked_at IS NULL) AS "activeSessions",
      (SELECT count(*)::int FROM public.auth_token WHERE consumed_at IS NULL) AS "unconsumedTokens",
      (SELECT count(*)::int FROM public.onboarding_challenge WHERE consumed_at IS NULL AND revoked_at IS NULL) AS "openChallenges",
      (SELECT count(*)::int FROM public.onboarding_challenge WHERE consumed_at IS NOT NULL AND revoked_at IS NULL) AS "preservedConsumed",
      (SELECT count(*)::int FROM public.notification_outbox WHERE state IN ('PENDING', 'LEASED')) AS "pendingOutbox"
  `;
  assert.equal(activeSessions, 0, 'Restored DB must have zero resurrected active auth_sessions');
  assert.equal(unconsumedTokens, 0, 'ADV-08: Restored DB must have zero unconsumed auth_token rows');
  assert.equal(openChallenges, 0, 'RE-E-02: Restored DB must have zero open onboarding_challenge rows');
  assert.equal(preservedConsumed, 1, 'RE-E-02: Already-consumed onboarding_challenge must remain consumed and unrevoked');
  assert.equal(pendingOutbox, 0, 'Restored DB must have zero pending/leased notification_outbox rows');

  // RE-E-02: Prove sanitize_restored_database() is strictly idempotent on a second pass
  const secondSanitize = JSON.parse(
    execFileSync(
      'python3',
      [
        '-c',
        `import json, os, sys; sys.path.insert(0, ${JSON.stringify(join(root, 'infra/backup'))}); from studio_backup import sanitize_restored_database; env = {**os.environ, 'PGHOST': ${JSON.stringify(rstMigUrl.hostname)}, 'PGPORT': ${JSON.stringify(rstMigUrl.port || '5432')}, 'PGUSER': ${JSON.stringify(decodeURIComponent(rstMigUrl.username))}, 'PGPASSWORD': ${JSON.stringify(decodeURIComponent(rstMigUrl.password))}, 'PGDATABASE': ${JSON.stringify(restoredDb)}}; print(json.dumps(sanitize_restored_database(env)))`,
      ],
      { encoding: 'utf8' },
    ),
  );
  assert.deepEqual(secondSanitize, {
    revokedSessions: 0,
    consumedTokens: 0,
    revokedOnboardingChallenges: 0,
    pausedNotifications: 0,
    failedOnboardingDeliveries: 0,
    failedRecoveryDeliveries: 0,
  });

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

  // ADV-08 & RE-E-02: Prove pre-backup PASSWORD_RESET and SETUP/EMAIL/PASSWORD/expired onboarding
  // challenges are ALL rejected with HTTP 400 CHALLENGE_INVALID_OR_EXPIRED against the restored live app
  const replayChecks = [
    {
      label: 'PASSWORD_RESET',
      path: '/auth/reset-password',
      ip: '198.51.100.83',
      body: { token: preBackupResetToken, password: 'Attempted-Replay-After-Restore-2026!' },
    },
    {
      label: 'SETUP',
      path: '/auth/accept-invitation',
      ip: '198.51.100.84',
      body: { token: preBackupSetupToken },
    },
    {
      label: 'EMAIL',
      path: '/auth/verify-email',
      ip: '198.51.100.85',
      body: { token: preBackupEmailToken },
    },
    {
      label: 'PASSWORD',
      path: '/auth/setup-password',
      ip: '198.51.100.86',
      body: { token: preBackupPasswordToken, password: 'Attempted-Onboarding-Replay-2026!' },
    },
    {
      label: 'EXPIRED_SETUP',
      path: '/auth/accept-invitation',
      ip: '198.51.100.87',
      body: { token: preBackupExpiredSetupToken },
    },
  ];
  for (const check of replayChecks) {
    const res = await fetch(base + check.path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': check.ip },
      body: JSON.stringify(check.body),
    });
    const body = await res.json().catch(() => null);
    assert.equal(
      res.status,
      400,
      `RE-E-02: Pre-backup ${check.label} token must be rejected 400 after sanitized restore, got ${res.status} ${JSON.stringify(body)}`,
    );
    assert.equal(
      body?.code,
      'CHALLENGE_INVALID_OR_EXPIRED',
      `RE-E-02: Expected CHALLENGE_INVALID_OR_EXPIRED for ${check.label}, got ${JSON.stringify(body)}`,
    );
  }

  console.log('[C4-BACKUP] PASS: Staging encrypted backup, tamper guard, sanitized restore & live app startup verified.');
} finally {
  await owner.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${interruptedDb}" WITH (FORCE)`);
  await owner.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${occupiedDb}" WITH (FORCE)`);
  await app?.close();
  await rstDbClient?.$disconnect();
  await srcDbClient?.$disconnect();
  await owner.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${restoredDb}" WITH (FORCE)`).catch(() => {});
  await owner.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${sourceDb}" WITH (FORCE)`).catch(() => {});
  await owner.$disconnect();
  rmSync(tempDir, { recursive: true, force: true });
}
