import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { hashPassword } from './identity/password';

// Offline one-time command. Never exposed as an API or run on ordinary startup.
export async function bootstrapProductionAdmin(env = process.env) {
  if (env.APP_ENV !== 'production' || env.PRODUCTION_BOOTSTRAP_CONFIRMED !== 'true')
    throw new Error('Explicit production bootstrap confirmation required');
  const url = new URL(env.MIGRATION_DATABASE_URL ?? '');
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['postgres', 'localhost', '127.0.0.1'].includes(url.hostname)
    || !/^[a-z0-9_]+$/.test(name) || name !== env.PRODUCTION_BOOTSTRAP_EXPECTED_DB)
    throw new Error('Bootstrap target must match the explicitly named local database');
  const email = env.PRODUCTION_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    throw new Error('Valid owner-controlled Admin email required');
  const file = env.PRODUCTION_BOOTSTRAP_PASSWORD_FILE;
  if (!file) throw new Error('Private password file required');
  const stat = lstatSync(file);
  if (!stat.isFile() || (stat.mode & 0o077)) throw new Error('Password file must be private and regular');
  const password = readFileSync(file, 'utf8').replace(/\r?\n$/, '');
  if (password.length < 20 || password.length > 256 || /[\r\n\0]/.test(password))
    throw new Error('Admin password must contain 20–256 characters');
  const db = new PrismaClient({ datasourceUrl: url.href });
  try {
    const [live] = await db.$queryRaw<{ name: string }[]>`SELECT current_database() AS name`;
    if (live.name !== name) throw new Error('Live bootstrap database mismatch');
    const passwordHash = await hashPassword(password);
    return await db.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(180018)`;
      // Repeated execution cannot overwrite an account, grant Admin or rotate its password.
      if (await tx.user.count({ where: { role: 'ADMIN' } })) throw new Error('An Admin already exists; bootstrap refused');
      const admin = await tx.user.create({ data: { normalizedEmail: email, passwordHash, role: 'ADMIN', accountState: 'ACTIVE', emailVerifiedAt: new Date() } });
      await tx.auditLog.create({ data: { actorId: admin.id, action: 'ACCOUNT_ENABLED', targetType: 'USER', targetId: admin.id,
        requestId: randomUUID(), reason: 'Explicit offline first-Admin bootstrap', redactedDetails: { productionBootstrap: true } } });
      return { event: 'production_admin_bootstrapped', adminCreated: true };
    });
  } finally { await db.$disconnect(); }
}
if (require.main === module) {
  void bootstrapProductionAdmin().then(result => process.stdout.write(JSON.stringify(result) + '\n')).catch(() => {
    process.stderr.write('Production bootstrap refused or failed; verify authorization, private inputs, target, schema and existing Admin.\n');
    process.exitCode = 1;
  });
}
