import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CONFIG, Config } from '../platform/config';
import { Database, databaseTime } from '../platform/database';
import { lockIdentity } from '../identity/session.service';
import { unseal } from '../onboarding/security';
import {
  VerificationTransport,
  VerificationEmail,
} from '../onboarding/delivery.service';

// There is deliberately no provider adapter or default sender. Dispatch is driven
// by an explicitly supplied adapter, e.g. a fake in an isolated test harness.
@Injectable()
export class RecoveryDeliveryService {
  constructor(
    private readonly db: Database,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  async dispatch(transport: VerificationTransport, limit = 10, shouldContinue: () => boolean = () => true) {
    if (!this.config.onboardingKey)
      throw new Error('Onboarding delivery key unavailable');
    let processed = 0;
    for (let i = 0; i < Math.min(limit, 100) && shouldContinue(); i++) {
      const now = await databaseTime(this.db);
      const candidate = await this.db.recoveryDelivery.findFirst({
        where: {
          acceptedAt: null,
          failedAt: null,
          availableAt: { lte: now },
          OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }],
        },
        orderBy: { createdAt: 'asc' },
        select: { id: true, token: { select: { userId: true } } },
      });
      if (!candidate) break;
      const leaseId = randomUUID();
      const claimed = await this.db.command(async (tx) => {
        await lockIdentity(tx, candidate.token.userId, undefined, {
          targetUser: candidate.token.userId,
        });
        await tx.$queryRaw`SELECT id FROM recovery_delivery WHERE id = ${candidate.id}::uuid FOR UPDATE`;
        const row = await tx.recoveryDelivery.findUniqueOrThrow({
          where: { id: candidate.id },
          include: { token: { include: { user: true } } },
        });
        const time = await databaseTime(tx),
          c = row.token,
          user = c.user;
        if (
          row.acceptedAt ||
          row.failedAt ||
          row.availableAt > time ||
          (row.leaseUntil && row.leaseUntil > time)
        )
          return null;
        if (
          c.consumedAt ||
          c.expiresAt <= time ||
          c.purpose !== 'PASSWORD_RESET' ||
          c.sessionId ||
          !['CLIENT', 'ADMIN', 'STAFF', 'COACH'].includes(user.role) ||
          user.accountState !== 'ACTIVE' ||
          !user.emailVerifiedAt ||
          !user.passwordHash ||
          row.attempts >= 8
        ) {
          await tx.recoveryDelivery.update({
            where: { id: row.id },
            data: {
              failedAt: time,
              ciphertext: null,
              leaseId: null,
              leaseUntil: null,
            },
          });
          return null;
        }
        await tx.recoveryDelivery.update({
          where: { id: row.id },
          data: {
            leaseId,
            leaseUntil: new Date(time.valueOf() + 30_000),
            attempts: { increment: 1 },
          },
        });
        return row;
      });
      if (!claimed) continue;
      let success = false;
      try {
        const message = unseal<VerificationEmail>(
          this.config.onboardingKey,
          claimed.tokenId,
          claimed.ciphertext!,
        );
        await transport.send({ ...message, deliveryId: claimed.id });
        success = true;
      } catch {
        /* Provider exceptions and their potentially secret-bearing text never enter logs. */
      }
      await this.db.command(async (tx) => {
        await lockIdentity(tx, candidate.token.userId, undefined, {
          targetUser: candidate.token.userId,
        });
        const time = await databaseTime(tx);
        await tx.recoveryDelivery.updateMany({
          where: { id: claimed.id, leaseId },
          data: success
            ? {
                acceptedAt: time,
                ciphertext: null,
                leaseId: null,
                leaseUntil: null,
              }
            : {
                availableAt: new Date(
                  time.valueOf() +
                    Math.min(3600, 30 * 2 ** claimed.attempts) * 1000,
                ),
                leaseId: null,
                leaseUntil: null,
              },
        });
      });
      processed++;
    }
    return processed;
  }
}
