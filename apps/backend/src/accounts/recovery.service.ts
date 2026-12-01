import { Inject, Injectable } from '@nestjs/common';
import { AuditAction, AuditTarget, Prisma } from '@prisma/client';
import { AccessEvents } from '../identity/access-events';
import { hashPassword } from '../identity/password';
import { digest, lockIdentity } from '../identity/session.service';
import { CONFIG, Config } from '../platform/config';
import { Database, databaseTime, Transaction } from '../platform/database';
import { failure } from '../platform/http';
import { audit } from '../platform/audit';
import { seal, secret, validSecret } from '../onboarding/security';
const invalid = () => failure(400, 'CHALLENGE_INVALID_OR_EXPIRED');
const eligible = (
  u: {
    role: string;
    accountState: string;
    emailVerifiedAt: Date | null;
    passwordHash: string | null;
  } | null,
) =>
  !!u &&
  ['CLIENT', 'ADMIN', 'STAFF', 'COACH'].includes(u.role) &&
  u.accountState === 'ACTIVE' &&
  !!u.emailVerifiedAt &&
  !!u.passwordHash;
@Injectable()
export class RecoveryService {
  private hashing = 0;
  constructor(
    private readonly db: Database,
    private readonly events: AccessEvents,
    @Inject(CONFIG) private readonly config: Config,
  ) {}
  private available() {
    if (!this.config.onboardingKey || !this.config.dashboardOrigin)
      throw failure(503, 'ONBOARDING_UNAVAILABLE');
  }
  private async invalidate(tx: Transaction, userId: string, now: Date) {
    await tx.authToken.updateMany({
      where: { userId, purpose: 'PASSWORD_RESET', consumedAt: null },
      data: { consumedAt: now },
    });
    await tx.recoveryDelivery.updateMany({
      where: { token: { userId }, acceptedAt: null, failedAt: null },
      data: {
        ciphertext: null,
        failedAt: now,
        leaseId: null,
        leaseUntil: null,
      },
    });
  }
  async request(email: string, requestId: string) {
    this.available();
    const started = performance.now();
    try {
      const user = await this.db.user.findUnique({
        where: { normalizedEmail: email },
        select: { id: true },
      });
      if (user)
        await this.db.command(async (tx) => {
          await lockIdentity(tx, user.id, undefined, { targetUser: user.id });
          const target = await tx.user.findUnique({ where: { id: user.id } });
          if (!eligible(target)) return;
          const now = await databaseTime(tx);
          const latest = await tx.authToken.findFirst({
            where: { userId: user.id, purpose: 'PASSWORD_RESET' },
            orderBy: { createdAt: 'desc' },
          });
          if (latest && now.valueOf() - latest.createdAt.valueOf() < 60000)
            return;
          if (
            (await tx.authToken.count({
              where: {
                userId: user.id,
                purpose: 'PASSWORD_RESET',
                createdAt: { gt: new Date(now.valueOf() - 3600000) },
              },
            })) >= 5
          )
            return;
          await this.invalidate(tx, user.id, now);
          const value = secret();
          const proof = await tx.authToken.create({
            data: {
              userId: user.id,
              purpose: 'PASSWORD_RESET',
              digest: digest(value),
              createdAt: now,
              expiresAt: new Date(now.valueOf() + 1800000),
            },
          });
          await tx.recoveryDelivery.create({
            data: {
              tokenId: proof.id,
              ciphertext: seal(this.config.onboardingKey!, proof.id, {
                to: email,
                url:
                  this.config.dashboardOrigin +
                  '/reset-password#token=' +
                  value,
                subject: 'Recover your account | استعادة الحساب',
                text: 'Set a new password using this single-use link within 30 minutes. / عيّن كلمة مرور جديدة خلال 30 دقيقة.',
              }),
            },
          });
          await audit(tx, {
            actorId: null,
            action: AuditAction.PASSWORD_RECOVERY_REQUESTED,
            targetType: AuditTarget.USER,
            targetId: user.id,
            requestId,
            redactedDetails: { outcome: 'QUEUED' },
          });
        });
      return { accepted: true };
    } finally {
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(0, 80 - (performance.now() - started))),
      );
    }
  }
  async complete(value: string, password: string, requestId: string) {
    this.available();
    if (!validSecret(value)) throw invalid();
    const candidate = await this.db.authToken.findUnique({
      where: { digest: digest(value) },
    });
    if (
      !candidate ||
      candidate.purpose !== 'PASSWORD_RESET' ||
      candidate.sessionId ||
      candidate.consumedAt ||
      candidate.expiresAt <= (await databaseTime(this.db))
    )
      throw invalid();
    if (this.hashing >= 2) throw failure(429, 'AUTH_BUSY');
    this.hashing++;
    let hashed: string;
    try {
      hashed = await hashPassword(password);
    } finally {
      this.hashing--;
    }
    try {
      await this.db.command(async (tx) => {
        await lockIdentity(tx, candidate.userId, undefined, {
          targetUser: candidate.userId,
          revokeTargetSessions: true,
        });
        const proof = await tx.authToken.findUniqueOrThrow({
            where: { id: candidate.id },
            include: { user: true },
          }),
          now = await databaseTime(tx);
        if (proof.consumedAt || proof.expiresAt <= now || !eligible(proof.user))
          throw invalid();
        await tx.authToken.update({
          where: { id: proof.id },
          data: { consumedAt: now },
        });
        await tx.$executeRaw`SELECT public.recovery_complete_password(${proof.userId}::uuid,${proof.id}::uuid,${hashed})`;
        await this.invalidate(tx, proof.userId, now);
        await tx.authSession.updateMany({
          where: { userId: proof.userId, revokedAt: null },
          data: { revokedAt: now },
        });
        await audit(tx, {
          actorId: proof.userId,
          action: AuditAction.PASSWORD_RECOVERY_COMPLETED,
          targetType: AuditTarget.USER,
          targetId: proof.userId,
          requestId,
          redactedDetails: { outcome: 'CREDENTIAL_UPDATED_SESSIONS_REVOKED' },
        });
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === 'P2010' &&
        e.meta?.code === '23514'
      )
        throw invalid();
      throw e;
    }
    this.events.revoke(candidate.userId);
  }
}
