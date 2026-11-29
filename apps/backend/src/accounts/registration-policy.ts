import { Prisma } from '@prisma/client';
import { Transaction } from '../platform/database';

export function registrationEnabled(
  rules: Prisma.JsonValue | undefined,
): boolean {
  return (
    !!rules &&
    typeof rules === 'object' &&
    !Array.isArray(rules) &&
    rules.registrationEnabled === true
  );
}
export async function currentRegistrationPolicy(tx: Transaction, lock = false) {
  if (lock)
    await tx.$queryRaw`SELECT id FROM studio_settings WHERE singleton_key='studio' FOR UPDATE`;
  const settings = await tx.studioSettings.findUniqueOrThrow({
    where: { singletonKey: 'studio' },
    include: { activePolicy: true },
  });
  return {
    settings,
    policy: settings.activePolicy,
    registrationEnabled: registrationEnabled(settings.activePolicy?.rules),
  };
}
