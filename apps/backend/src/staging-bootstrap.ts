import {
  AccountState,
  AuditAction,
  AuditTarget,
  PackageKind,
  PrismaClient,
  Role,
  StaffPermission,
} from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';
import { hashPassword } from './identity/password';
import { DEFAULT_SANDBOX_ALLOWLIST } from './platform/config';
import {
  extractRecipientDomain,
  isAllowedSandboxDomain,
} from './platform/sandbox-email';

export interface StagingBootstrapOptions {
  migrationDatabaseUrl: string;
  expectedDatabaseName: string;
  adminEmail: string;
  adminPassword: string;
  syntheticDomain: string;
  syntheticPassword?: string;
}

export interface StagingBootstrapSummary {
  event: 'staging_bootstrap_complete';
  adminCreated: boolean;
  syntheticAccountsCreated: number;
  catalogCreated: boolean;
  sessionCreated: boolean;
  assignmentCreated: boolean;
  idempotentReplay: boolean;
}

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DB_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,62}$/i;
const STAGING_DB_PATTERN = /(?:^|[_-])staging(?:$|[_-])/i;
const PROD_DB_PATTERN = /(?:prod(?:uction)?|(?:^|[_-])live(?:$|[_-]))/i;
const CONNECTION_URI_PATTERN = /postgres(?:ql)?:\/\/\S+/gi;
const WEAK_PASSWORD_FRAGMENTS = [
  'password',
  'admin123',
  'changeme',
  'qwerty',
  'letmein',
  '12345678',
  'strengthstudio',
];

function assertAuthorizedStagingDatabaseName(name: string, label: string): void {
  if (!DB_NAME_PATTERN.test(name)) {
    throw new Error(`${label} must be a valid PostgreSQL database name`);
  }
  if (PROD_DB_PATTERN.test(name)) {
    throw new Error(
      `Staging bootstrap refuses production-like database names in ${label}`,
    );
  }
  if (!STAGING_DB_PATTERN.test(name)) {
    throw new Error(
      `${label} must explicitly identify a staging database (containing a "staging" segment)`,
    );
  }
}

function resolveDatabaseNameFromUrl(rawUrl: string | undefined): {
  href: string;
  dbName: string;
} {
  if (!rawUrl || !rawUrl.trim()) {
    throw new Error('MIGRATION_DATABASE_URL must be a valid PostgreSQL URL');
  }
  let dbUrl: URL;
  try {
    dbUrl = new URL(rawUrl.trim());
  } catch {
    throw new Error('MIGRATION_DATABASE_URL must be a valid PostgreSQL URL');
  }
  if (!['postgres:', 'postgresql:'].includes(dbUrl.protocol) || !dbUrl.hostname) {
    throw new Error('MIGRATION_DATABASE_URL must be a valid PostgreSQL URL');
  }
  const rawPath = dbUrl.pathname.replace(/^\//, '');
  if (!rawPath || rawPath.includes('/')) {
    throw new Error('MIGRATION_DATABASE_URL must specify a single target database name');
  }
  let dbName: string;
  try {
    dbName = decodeURIComponent(rawPath);
  } catch {
    throw new Error('MIGRATION_DATABASE_URL contains an invalid database name');
  }
  if (!DB_NAME_PATTERN.test(dbName)) {
    throw new Error('MIGRATION_DATABASE_URL contains an invalid database name');
  }
  return { href: dbUrl.href, dbName };
}

export function sanitizeBootstrapErrorMessage(error: unknown): string {
  const fallback =
    'Staging bootstrap failed. Check APP_ENV=staging, STAGING_BOOTSTRAP_ENABLED=true, STAGING_BOOTSTRAP_EXPECTED_DB, and synthetic inputs.';
  if (!(error instanceof Error) || !error.message) {
    return fallback;
  }
  return error.message.replace(CONNECTION_URI_PATTERN, '[REDACTED_DATABASE_URL]');
}

function validatePasswordStrength(name: string, value: string | undefined): string {
  if (!value || value.length < 16 || value.length > 256) {
    throw new Error(`${name} must be between 16 and 256 characters`);
  }
  const lower = value.toLowerCase();
  if (WEAK_PASSWORD_FRAGMENTS.some((fragment) => lower.includes(fragment))) {
    throw new Error(`${name} must not contain predictable weak sequences`);
  }
  if (new Set(value).size < 6) {
    throw new Error(`${name} does not meet minimum character diversity`);
  }
  return value;
}

function parseAllowlist(raw: string | undefined): string[] {
  if (!raw || raw.trim() === '') return [...DEFAULT_SANDBOX_ALLOWLIST];
  const entries = raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
  if (entries.length === 0) return [...DEFAULT_SANDBOX_ALLOWLIST];
  return entries;
}

export function parseStagingBootstrapConfig(
  env: NodeJS.ProcessEnv = process.env,
): StagingBootstrapOptions {
  if (env.NODE_ENV === 'production' || env.APP_ENV === 'production') {
    throw new Error('Staging bootstrap is strictly forbidden in production');
  }
  if (env.APP_ENV !== 'staging') {
    throw new Error('Staging bootstrap requires APP_ENV=staging');
  }
  if (env.NODE_ENV && env.NODE_ENV !== 'staging') {
    throw new Error(
      'Staging bootstrap is forbidden when NODE_ENV is not staging',
    );
  }
  if (env.STAGING_BOOTSTRAP_ENABLED !== 'true') {
    throw new Error(
      'Staging bootstrap requires explicit authorization (STAGING_BOOTSTRAP_ENABLED=true)',
    );
  }

  const expectedDatabaseName = env.STAGING_BOOTSTRAP_EXPECTED_DB?.trim() ?? '';
  if (!expectedDatabaseName) {
    throw new Error(
      'STAGING_BOOTSTRAP_EXPECTED_DB must explicitly name the authorized staging database',
    );
  }
  assertAuthorizedStagingDatabaseName(
    expectedDatabaseName,
    'STAGING_BOOTSTRAP_EXPECTED_DB',
  );

  const resolvedDb = resolveDatabaseNameFromUrl(env.MIGRATION_DATABASE_URL);
  assertAuthorizedStagingDatabaseName(
    resolvedDb.dbName,
    'MIGRATION_DATABASE_URL',
  );
  if (resolvedDb.dbName !== expectedDatabaseName) {
    throw new Error(
      'Staging bootstrap refused: target database does not match STAGING_BOOTSTRAP_EXPECTED_DB',
    );
  }

  const allowlist = parseAllowlist(env.STAGING_EMAIL_SANDBOX_ALLOWLIST);
  const adminEmail = env.STAGING_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase() ?? '';
  if (!EMAIL_PATTERN.test(adminEmail) || adminEmail.length > 254) {
    throw new Error('STAGING_BOOTSTRAP_ADMIN_EMAIL must be a valid email address');
  }
  const adminDomain = extractRecipientDomain(adminEmail);
  if (!adminDomain || !isAllowedSandboxDomain(adminDomain, allowlist)) {
    throw new Error(
      'STAGING_BOOTSTRAP_ADMIN_EMAIL must use an allowlisted non-production domain',
    );
  }

  const adminPassword = validatePasswordStrength(
    'STAGING_BOOTSTRAP_ADMIN_PASSWORD',
    env.STAGING_BOOTSTRAP_ADMIN_PASSWORD,
  );

  const syntheticDomain = (
    env.STAGING_BOOTSTRAP_SYNTHETIC_DOMAIN?.trim().toLowerCase() ||
    'staging.local'
  ).replace(/^\.+/, '');
  if (!syntheticDomain || !isAllowedSandboxDomain(syntheticDomain, allowlist)) {
    throw new Error(
      'STAGING_BOOTSTRAP_SYNTHETIC_DOMAIN must belong to STAGING_EMAIL_SANDBOX_ALLOWLIST',
    );
  }

  const syntheticPasswordRaw = env.STAGING_BOOTSTRAP_SYNTHETIC_PASSWORD;
  const syntheticPassword =
    syntheticPasswordRaw !== undefined && syntheticPasswordRaw !== ''
      ? validatePasswordStrength(
          'STAGING_BOOTSTRAP_SYNTHETIC_PASSWORD',
          syntheticPasswordRaw,
        )
      : undefined;

  return {
    migrationDatabaseUrl: resolvedDb.href,
    expectedDatabaseName,
    adminEmail,
    adminPassword,
    syntheticDomain,
    syntheticPassword,
  };
}

export async function runStagingBootstrap(
  options: StagingBootstrapOptions,
): Promise<StagingBootstrapSummary> {
  assertAuthorizedStagingDatabaseName(
    options.expectedDatabaseName,
    'STAGING_BOOTSTRAP_EXPECTED_DB',
  );
  const resolvedDb = resolveDatabaseNameFromUrl(options.migrationDatabaseUrl);
  assertAuthorizedStagingDatabaseName(
    resolvedDb.dbName,
    'MIGRATION_DATABASE_URL',
  );
  if (resolvedDb.dbName !== options.expectedDatabaseName) {
    throw new Error(
      'Staging bootstrap refused: target database does not match STAGING_BOOTSTRAP_EXPECTED_DB',
    );
  }

  const db = new PrismaClient({ datasourceUrl: resolvedDb.href });
  const now = new Date();
  let adminCreated = false;
  let syntheticAccountsCreated = 0;
  let catalogCreated = false;
  let sessionCreated = false;
  let assignmentCreated = false;

  try {
    // 0. Server-side positive identity proof before any write occurs
    const identityRows = await db.$queryRaw<Array<{ db_name: string }>>`
      SELECT current_database() AS db_name
    `;
    const actualDatabase = identityRows[0]?.db_name ?? '';
    assertAuthorizedStagingDatabaseName(actualDatabase, 'current_database()');
    if (actualDatabase !== options.expectedDatabaseName) {
      throw new Error(
        'Staging bootstrap refused: connected PostgreSQL database does not match STAGING_BOOTSTRAP_EXPECTED_DB',
      );
    }

    // 1. Idempotent Staging Admin
    let admin = await db.user.findUnique({
      where: { normalizedEmail: options.adminEmail },
      select: { id: true, role: true },
    });
    if (admin) {
      if (admin.role !== Role.ADMIN) {
        throw new Error('STAGING_BOOTSTRAP_ADMIN_EMAIL already belongs to a non-Admin account');
      }
    } else {
      admin = await db.user.create({
        data: {
          normalizedEmail: options.adminEmail,
          passwordHash: await hashPassword(options.adminPassword),
          role: Role.ADMIN,
          accountState: AccountState.ACTIVE,
          emailVerifiedAt: now,
        },
        select: { id: true, role: true },
      });
      adminCreated = true;
    }

    // 2. Idempotent synthetic QA personas (Coach, Staff, Client) with non-predictable credentials
    const makePasswordHash = async () =>
      hashPassword(
        options.syntheticPassword ?? randomBytes(32).toString('base64url'),
      );

    const coachEmail = `coach.qa@${options.syntheticDomain}`;
    let coach = await db.user.findUnique({
      where: { normalizedEmail: coachEmail },
      select: { id: true },
    });
    if (!coach) {
      coach = await db.user.create({
        data: {
          normalizedEmail: coachEmail,
          passwordHash: await makePasswordHash(),
          role: Role.COACH,
          accountState: AccountState.ACTIVE,
          emailVerifiedAt: now,
          coach: { create: { displayName: 'Synthetic Staging Coach' } },
        },
        select: { id: true },
      });
      syntheticAccountsCreated++;
    }

    const staffEmail = `staff.qa@${options.syntheticDomain}`;
    let staff = await db.user.findUnique({
      where: { normalizedEmail: staffEmail },
      select: { id: true },
    });
    if (!staff) {
      staff = await db.user.create({
        data: {
          normalizedEmail: staffEmail,
          passwordHash: await makePasswordHash(),
          role: Role.STAFF,
          accountState: AccountState.ACTIVE,
          emailVerifiedAt: now,
          staff: { create: { displayName: 'Synthetic Staging Staff' } },
        },
        select: { id: true },
      });
      for (const permission of [
        StaffPermission.CLIENT_MANAGE,
        StaffPermission.CATALOG_READ,
        StaffPermission.PAYMENT_RECORD,
      ]) {
        await db.staffGrant.upsert({
          where: {
            staffUserId_permission: {
              staffUserId: staff.id,
              permission,
            },
          },
          create: {
            staffUserId: staff.id,
            permission,
            changedById: admin.id,
          },
          update: { revokedAt: null, changedById: admin.id },
        });
      }
      syntheticAccountsCreated++;
    }

    const clientEmail = `client.qa@${options.syntheticDomain}`;
    let client = await db.user.findUnique({
      where: { normalizedEmail: clientEmail },
      select: { id: true },
    });
    if (!client) {
      client = await db.user.create({
        data: {
          normalizedEmail: clientEmail,
          passwordHash: await makePasswordHash(),
          role: Role.CLIENT,
          accountState: AccountState.ACTIVE,
          emailVerifiedAt: now,
          client: { create: { displayName: 'Synthetic Staging Client' } },
        },
        select: { id: true },
      });
      syntheticAccountsCreated++;
    }

    // 3. Idempotent synthetic Coach-Client assignment
    const existingAssignment = await db.clientCoachAssignment.findFirst({
      where: { clientId: client.id, coachId: coach.id, endedAt: null },
      select: { id: true },
    });
    if (!existingAssignment) {
      await db.clientCoachAssignment.create({
        data: {
          clientId: client.id,
          coachId: coach.id,
          assignedBy: admin.id,
          reason: 'Authorized synthetic staging bootstrap',
        },
      });
      assignmentCreated = true;
    }

    // 4. Idempotent synthetic SessionType & published Package
    let sessionType = await db.sessionType.findUnique({
      where: { code: 'STAGING-STRENGTH-GROUP' },
      select: { id: true },
    });
    if (!sessionType) {
      sessionType = await db.sessionType.create({
        data: {
          code: 'STAGING-STRENGTH-GROUP',
          name: 'Synthetic Staging Strength Group',
          mode: 'GROUP',
        },
        select: { id: true },
      });
      catalogCreated = true;
    }

    let pkg = await db.package.findUnique({
      where: { code: 'STAGING-PACK-10' },
      select: { id: true },
    });
    if (!pkg) {
      pkg = await db.package.create({
        data: { code: 'STAGING-PACK-10' },
        select: { id: true },
      });
      const version = await db.packageVersion.create({
        data: {
          packageId: pkg.id,
          version: 1,
          name: 'Synthetic Staging 10-Session Pack',
          description: 'Synthetic staging catalog fixture (not production data)',
          price: '500.00',
          kind: PackageKind.SESSION,
          validityDays: 30,
          sessionAllowance: 10,
          eligibility: { create: { sessionTypeId: sessionType.id } },
        },
        select: { id: true },
      });
      await db.packageVersion.update({
        where: { id: version.id },
        data: { publishedAt: now },
      });
      catalogCreated = true;
    }

    // 5. Idempotent synthetic upcoming scheduled session
    const existingSession = await db.scheduledSession.findFirst({
      where: {
        sessionTypeId: sessionType.id,
        coachId: coach.id,
        cancelledAt: null,
        startsAt: { gt: now },
      },
      select: { id: true },
    });
    if (!existingSession) {
      const startsAt = new Date(now.valueOf() + 7 * 86_400_000);
      startsAt.setUTCMinutes(0, 0, 0);
      await db.scheduledSession.create({
        data: {
          sessionTypeId: sessionType.id,
          coachId: coach.id,
          startsAt,
          endsAt: new Date(startsAt.valueOf() + 3_600_000),
          capacity: 6,
          bufferMinutes: 0,
        },
      });
      sessionCreated = true;
    }

    const changed =
      adminCreated ||
      syntheticAccountsCreated > 0 ||
      catalogCreated ||
      sessionCreated ||
      assignmentCreated;

    if (changed) {
      await db.auditLog.create({
        data: {
          actorId: admin.id,
          action: AuditAction.ACCOUNT_ENABLED,
          targetType: AuditTarget.USER,
          targetId: admin.id,
          requestId: randomUUID(),
          reason: 'Authorized synthetic staging bootstrap',
          redactedDetails: {
            syntheticStagingBootstrap: true,
            adminCreated,
            syntheticAccountsCreated,
            catalogCreated,
            sessionCreated,
            assignmentCreated,
          },
        },
      });
    }

    return {
      event: 'staging_bootstrap_complete',
      adminCreated,
      syntheticAccountsCreated,
      catalogCreated,
      sessionCreated,
      assignmentCreated,
      idempotentReplay: !changed,
    };
  } finally {
    await db.$disconnect();
  }
}

async function main() {
  const options = parseStagingBootstrapConfig(process.env);
  const summary = await runStagingBootstrap(options);
  process.stdout.write(JSON.stringify(summary) + '\n');
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    const message = sanitizeBootstrapErrorMessage(error);
    process.stderr.write(
      JSON.stringify({ event: 'staging_bootstrap_failed', message }) + '\n',
    );
    process.exitCode = 1;
  });
}
