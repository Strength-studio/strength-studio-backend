#!/usr/bin/env node
/**
 * S17-C4 Requalification Gate 1: Populated Database Upgrade (main 16 migrations -> all candidate migrations)
 * + Live NestJS Application Startup Verification against the Upgraded Database.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const root = resolve(process.cwd());
const candidateMigrations = readdirSync(join(root, 'apps/backend/prisma/migrations'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
const { PrismaClient } = require(join(root, 'apps/backend/node_modules/@prisma/client'));
const { startApp } = require(join(root, 'apps/backend/dist/app.js'));
const { loadConfig } = require(join(root, 'apps/backend/dist/platform/config.js'));
const { hashPassword } = require(join(root, 'apps/backend/dist/identity/password.js'));

const MAIN_16_MIGRATIONS = [
  '20261104000100_foundation',
  '20261110000100_public_catalog',
  '20261112000100_complimentary_acceptance',
  '20261112000200_purchase_records',
  '20261112000300_complimentary_purchase_uniqueness',
  '20261112000400_positive_price_purchase_type',
  '20261112000500_positive_price_purchase_uniqueness',
  '20261112000600_payment_recording',
  '20261113000100_payment_verification',
  '20261113000200_payment_allocation',
  '20261114000100_membership_activation',
  '20261114000200_scheduling_foundation',
  '20261116000100_booking_management',
  '20261117000100_attendance_submission',
  '20261123000100_attendance_return_reaffirmation',
  '20261127000100_client_profile_maintenance',
];

const dbName = 'studio_c4_upgrade_staging_' + randomBytes(4).toString('hex');
const adminPassword = 'legacy-upgrade-admin-passphrase-2026';
const prismaBin = join(root, 'apps/backend/node_modules/prisma/build/index.js');

const apiUrl = new URL(process.env.DATABASE_URL);
const migUrl = new URL(process.env.MIGRATION_DATABASE_URL);
assert(['127.0.0.1', 'localhost'].includes(apiUrl.hostname), 'Loopback PostgreSQL required');
const controlUrl = new URL(migUrl);
controlUrl.pathname = '/postgres';

apiUrl.pathname = '/' + dbName;
migUrl.pathname = '/' + dbName;

const owner = new PrismaClient({ datasourceUrl: controlUrl.href });
const tempDir = mkdtempSync(join(tmpdir(), 'studio-c4-upgrade-'));
let db, app;

function runMigrate(schemaPath) {
  execFileSync(process.execPath, [prismaBin, 'migrate', 'deploy', '--schema', schemaPath], {
    env: { ...process.env, DATABASE_URL: apiUrl.href, MIGRATION_DATABASE_URL: migUrl.href },
    stdio: 'inherit',
  });
}

try {
  console.log(`[C4-UPGRADE] Creating clean database ${dbName}`);
  await owner.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);

  // 1. Apply exact 16 main baseline migrations
  const mainMigDir = join(tempDir, 'migrations');
  mkdirSync(mainMigDir, { recursive: true });
  cpSync(join(root, 'apps/backend/prisma/migrations/migration_lock.toml'), join(mainMigDir, 'migration_lock.toml'));
  for (const name of MAIN_16_MIGRATIONS) {
    cpSync(join(root, 'apps/backend/prisma/migrations', name), join(mainMigDir, name), { recursive: true });
  }
  const tempSchema = join(tempDir, 'schema.prisma');
  writeFileSync(
    tempSchema,
    `datasource db {\n  provider = "postgresql"\n  url = env("MIGRATION_DATABASE_URL")\n}\n`,
  );
  console.log('[C4-UPGRADE] Applying 16 main baseline migrations...');
  runMigrate(tempSchema);

  db = new PrismaClient({ datasourceUrl: migUrl.href });
  const [{ count: preMigCount }] = await db.$queryRaw`
    SELECT count(*)::int AS count FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
  `;
  assert.equal(preMigCount, 16, `Expected 16 baseline migrations, found ${preMigCount}`);

  // 2. Populate realistic synthetic legacy main data
  console.log('[C4-UPGRADE] Populating realistic synthetic legacy main records...');
  const passwordHash = await hashPassword(adminPassword);
  const adminId = randomUUID();
  const staffId = randomUUID();
  const coachId = randomUUID();
  const clientId = randomUUID();
  const adminEmail = `legacy-admin-${randomBytes(3).toString('hex')}@staging.example`;

  await db.$executeRaw`
    INSERT INTO public.app_user (id, role, account_state, email_verified_at, password_hash, normalized_email)
    VALUES
      (${adminId}::uuid, 'ADMIN', 'ACTIVE', clock_timestamp(), ${passwordHash}, ${adminEmail}),
      (${staffId}::uuid, 'STAFF', 'ACTIVE', clock_timestamp(), ${passwordHash}, ${`legacy-staff-${randomBytes(3).toString('hex')}@staging.example`}),
      (${coachId}::uuid, 'COACH', 'ACTIVE', clock_timestamp(), ${passwordHash}, ${`legacy-coach-${randomBytes(3).toString('hex')}@staging.example`}),
      (${clientId}::uuid, 'CLIENT', 'ACTIVE', clock_timestamp(), ${passwordHash}, ${`legacy-client-${randomBytes(3).toString('hex')}@staging.example`})
  `;
  await db.$executeRaw`
    INSERT INTO public.coach_profile (user_id, display_name) VALUES (${coachId}::uuid, 'Legacy Coach')
  `;
  await db.$executeRaw`
    INSERT INTO public.client_profile (user_id, display_name) VALUES (${clientId}::uuid, 'Legacy Client')
  `;

  const stId = randomUUID();
  const pkgId = randomUUID();
  const verId = randomUUID();
  await db.$executeRaw`
    INSERT INTO public.session_type (id, code, name, mode) VALUES (${stId}::uuid, 'LEGACY-PT', 'Legacy PT', 'GROUP')
  `;
  await db.$executeRaw`
    INSERT INTO public.package (id, code) VALUES (${pkgId}::uuid, 'LEGACY-4')
  `;
  await db.$executeRaw`
    INSERT INTO public.package_version
      (id, package_id, version, name, description, price, currency, kind, validity_days, session_allowance, draft_revision)
    VALUES
      (${verId}::uuid, ${pkgId}::uuid, 1, 'Legacy 4-Pack', 'Legacy synthetic package', 250.00, 'SAR', 'SESSION', 30, 4, 1)
  `;
  await db.$executeRaw`
    INSERT INTO public.package_version_session_type (package_version_id, session_type_id)
    VALUES (${verId}::uuid, ${stId}::uuid)
  `;
  await db.$executeRaw`
    UPDATE public.package_version SET published_at = clock_timestamp() WHERE id = ${verId}::uuid
  `;

  const purchaseId = randomUUID();
  const acceptanceId = randomUUID();
  const membershipId = randomUUID();
  const paymentId = randomUUID();
  const allocationId = randomUUID();
  const sessionId = randomUUID();
  const bookingId = randomUUID();
  const auditId = randomUUID();

  await db.$executeRaw`
    INSERT INTO public.purchase (id, client_id, package_version_id, type, accepted_by, accepted_at, terms)
    VALUES (${purchaseId}::uuid, ${clientId}::uuid, ${verId}::uuid, 'POSITIVE_PRICE', ${adminId}::uuid, clock_timestamp(), public.purchase_terms_for_version(${verId}::uuid))
  `;
  await db.$executeRaw`
    INSERT INTO public.complimentary_acceptance (id, purchase_id, agreement_method, agreement_evidence, purpose)
    VALUES (${acceptanceId}::uuid, ${purchaseId}::uuid, 'SIGNED_AGREEMENT', 'Legacy signed contract', 'Legacy membership purchase')
  `;
  await db.$executeRaw`
    INSERT INTO public.payment (id, intake_id, client_id, recorded_by, amount, currency, method, status, received_at, verified_by, verified_at)
    VALUES (${paymentId}::uuid, ${randomUUID()}::uuid, ${clientId}::uuid, ${adminId}::uuid, 250.00, 'SAR', 'CASH', 'VERIFIED', clock_timestamp() - interval '1 minute', ${adminId}::uuid, clock_timestamp())
  `;
  await db.$executeRaw`
    INSERT INTO public.payment_allocation (id, payment_id, purchase_id, amount, currency, allocated_by)
    VALUES (${allocationId}::uuid, ${paymentId}::uuid, ${purchaseId}::uuid, 250.00, 'SAR', ${adminId}::uuid)
  `;
  await db.$executeRaw`
    INSERT INTO public.membership (id, purchase_id, status, activated_at, valid_from, valid_through, initial_session_allowance)
    VALUES (
      ${membershipId}::uuid,
      ${purchaseId}::uuid,
      'ACTIVE',
      clock_timestamp(),
      (clock_timestamp() AT TIME ZONE 'Asia/Riyadh')::date,
      ((clock_timestamp() AT TIME ZONE 'Asia/Riyadh')::date + 29),
      4
    )
  `;
  await db.$executeRaw`
    INSERT INTO public.scheduled_session (id, session_type_id, coach_id, starts_at, ends_at, buffer_minutes, capacity)
    VALUES (${sessionId}::uuid, ${stId}::uuid, ${coachId}::uuid, clock_timestamp() + interval '1 day', clock_timestamp() + interval '1 day 1 hour', 0, 4)
  `;
  await db.$executeRaw`
    INSERT INTO public.booking (id, client_id, scheduled_session_id, membership_id, status)
    VALUES (${bookingId}::uuid, ${clientId}::uuid, ${sessionId}::uuid, ${membershipId}::uuid, 'CONFIRMED')
  `;
  await db.$executeRaw`
    INSERT INTO public.audit_log (id, actor_id, action, target_type, target_id, request_id, redacted_details)
    VALUES (${auditId}::uuid, ${adminId}::uuid, 'MEMBERSHIP_ACTIVATED', 'MEMBERSHIP', ${membershipId}::uuid, ${randomUUID()}, '{}'::jsonb)
  `;

  const [preCounts] = await db.$queryRaw`
    SELECT
      (SELECT count(*)::int FROM app_user) AS users,
      (SELECT count(*)::int FROM purchase) AS purchases,
      (SELECT count(*)::int FROM payment) AS payments,
      (SELECT COALESCE(sum(amount),0)::text FROM payment) AS payment_total,
      (SELECT count(*)::int FROM payment_allocation) AS allocations,
      (SELECT COALESCE(sum(amount),0)::text FROM payment_allocation) AS allocation_total,
      (SELECT count(*)::int FROM membership) AS memberships,
      (SELECT count(*)::int FROM booking) AS bookings,
      (SELECT count(*)::int FROM audit_log) AS audits
  `;
  console.log('[C4-UPGRADE] Pre-upgrade snapshot:', JSON.stringify(preCounts));

  // 3. Upgrade populated database across all candidate migrations after the main baseline
  console.log(`[C4-UPGRADE] Upgrading populated database to full candidate schema (${candidateMigrations.length} migrations)...`);
  runMigrate(join(root, 'apps/backend/prisma/schema.prisma'));

  const [{ count: postMigCount, failed: failedMigs }] = await db.$queryRaw`
    SELECT
      count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS count,
      count(*) FILTER (WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)::int AS failed
    FROM _prisma_migrations
  `;
  assert.equal(failedMigs, 0, 'Zero failed migrations allowed');
  assert.equal(postMigCount, candidateMigrations.length, `Expected ${candidateMigrations.length} total migrations after upgrade, found ${postMigCount}`);
  const appliedMigrations = await db.$queryRaw`
    SELECT migration_name FROM _prisma_migrations
    WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name
  `;
  assert.deepEqual(appliedMigrations.map((row) => row.migration_name), candidateMigrations, 'Exact candidate migration set must be applied');

  const [postCounts] = await db.$queryRaw`
    SELECT
      (SELECT count(*)::int FROM app_user) AS users,
      (SELECT count(*)::int FROM purchase) AS purchases,
      (SELECT count(*)::int FROM payment) AS payments,
      (SELECT COALESCE(sum(amount),0)::text FROM payment) AS payment_total,
      (SELECT count(*)::int FROM payment_allocation) AS allocations,
      (SELECT COALESCE(sum(amount),0)::text FROM payment_allocation) AS allocation_total,
      (SELECT count(*)::int FROM membership) AS memberships,
      (SELECT count(*)::int FROM booking) AS bookings,
      (SELECT count(*)::int FROM audit_log) AS audits,
      (SELECT count(*)::int FROM finance_account WHERE client_id = ${clientId}::uuid) AS backfilled_finance_accounts,
      (SELECT count(*)::int FROM entitlement_entry WHERE membership_id = ${membershipId}::uuid) AS backfilled_entitlements
  `;
  console.log('[C4-UPGRADE] Post-upgrade snapshot:', JSON.stringify(postCounts));

  assert.equal(postCounts.users, preCounts.users);
  assert.equal(postCounts.purchases, preCounts.purchases);
  assert.equal(postCounts.payments, preCounts.payments);
  assert.equal(postCounts.payment_total, preCounts.payment_total);
  assert.equal(postCounts.allocations, preCounts.allocations);
  assert.equal(postCounts.allocation_total, preCounts.allocation_total);
  assert.equal(postCounts.memberships, preCounts.memberships);
  assert.equal(postCounts.bookings, preCounts.bookings);
  assert.ok(postCounts.audits >= preCounts.audits);
  assert.equal(postCounts.backfilled_finance_accounts, 1, 'Legacy client must have backfilled finance_account');

  const [{ readiness }] = await db.$queryRaw`SELECT public.studio_schema_readiness() AS readiness`;
  console.log('[C4-UPGRADE] Schema readiness:', JSON.stringify(readiness));
  assert.equal(readiness.expectedMigration, candidateMigrations.at(-1), 'E3-I03: readiness must name the final candidate migration');
  assert.equal(readiness.expectedApplied, true);
  assert.equal(readiness.unfinishedMigrations, '0');
  assert.equal(readiness.requiredTablesPresent, true);

  // 4. Boot live NestJS application against upgraded DB using least-privilege studio_api
  console.log('[C4-UPGRADE] Booting live NestJS app against upgraded database...');
  const cfg = loadConfig({
    ...process.env,
    NODE_ENV: 'staging',
    APP_ENV: 'staging',
    DATABASE_URL: apiUrl.href,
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

  const readyRes = await fetch(base + '/health/ready');
  assert.equal(readyRes.status, 200, 'Upgraded DB /health/ready must return 200');

  const loginRes = await fetch(base + '/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.81' },
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  assert.equal(loginRes.status, 200, 'Legacy Admin must log in against upgraded DB');
  const { accessToken } = await loginRes.json();

  const opsReady = await fetch(base + '/operations/readiness', {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  assert.equal(opsReady.status, 200, '/operations/readiness must return 200 on upgraded DB');

  const purchasesRes = await fetch(base + '/finance/purchases', {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  assert.equal(purchasesRes.status, 200);
  const purchasesJson = await purchasesRes.json();
  assert.ok(
    purchasesJson.items.some((p) => p.id === purchaseId),
    'Legacy purchase must be readable through Finance API after upgrade',
  );

  console.log(`[C4-UPGRADE] PASS: Populated 16 -> ${candidateMigrations.length} migration upgrade + live application startup verified.`);
} finally {
  await app?.close();
  await db?.$disconnect();
  await owner.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`).catch(() => {});
  await owner.$disconnect();
  rmSync(tempDir, { recursive: true, force: true });
}
