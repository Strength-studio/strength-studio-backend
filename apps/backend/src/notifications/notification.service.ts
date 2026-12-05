import { Inject, Injectable, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  CONFIG,
  Config,
  isNotificationDispatchEnabled,
  isSandboxEmailEnabled,
  isSmtpEmailEnabled,
} from '../platform/config';
import { SandboxEmailTransport } from '../platform/sandbox-email';
import { SmtpEmailTransport } from '../platform/smtp-email';
import { Database, databaseTime, Transaction } from '../platform/database';
import {
  AccessContext,
  lockIdentity,
  Sessions,
} from '../identity/session.service';
import { Commands } from '../platform/commands';
import { audit } from '../platform/audit';
import { failure } from '../platform/http';
import { InboxQuery, PreferenceDto } from './notification.dto';
import { notificationText } from './templates';
import { DisabledPushBoundary } from './push-boundary';
type Job = {
  id: string;
  recipient_id: string;
  category: string;
  channel: string;
  state: string;
  attempts: number;
  resource_id: string;
  lease_id: string;
};
export interface TestNotificationTransport {
  send(message: {
    deduplicationKey: string;
    to: string;
    subject: string;
    text: string;
  }): Promise<void>;
}
@Injectable()
export class Notifications {
  private readonly push = new DisabledPushBoundary();
  constructor(
    private readonly db: Database,
    private readonly sessions: Sessions,
    private readonly commands: Commands,
    @Inject(CONFIG) private readonly config: Config,
    @Optional() private readonly sandboxEmail?: SandboxEmailTransport,
    @Optional() private readonly smtpEmail?: SmtpEmailTransport,
  ) {}
  private async own(tx: Transaction, a: AccessContext) {
    await lockIdentity(tx, a.userId, a.sessionId);
    await this.sessions.authorize(tx, a, ['account.self']);
  }
  async list(a: AccessContext, q: InboxQuery) {
    return this.db.command(async (tx) => {
      await this.own(tx, a);
      const unread =
        q.unread === 'true'
          ? Prisma.sql`AND i.read_at IS NULL`
          : q.unread === 'false'
            ? Prisma.sql`AND i.read_at IS NOT NULL`
            : Prisma.empty;
      const anchor = q.after
        ? (
            await tx.$queryRaw<
              { id: string; createdAt: Date }[]
            >`SELECT i.id, i.created_at AS "createdAt" FROM notification_inbox i WHERE i.id=${q.after.toLowerCase()}::uuid AND i.recipient_id=${a.userId}::uuid ${unread}`
          )[0]
        : undefined;
      if (q.after && !anchor) throw failure(400, 'INVALID_NOTIFICATION_CURSOR');
      const preference = await tx.notificationPreference.findUnique({
        where: { userId: a.userId },
      });
      // F-20.3: Chronological ordering (newest first) with deterministic tie-breaker on id.
      const rows = await tx.$queryRaw<
        {
          id: string;
          category: string;
          resourceId: string;
          readAt: Date | null;
          createdAt: Date;
        }[]
      >`SELECT i.id,o.category,o.resource_id AS "resourceId",i.read_at AS "readAt",i.created_at AS "createdAt" FROM notification_inbox i JOIN notification_outbox o ON o.id=i.id WHERE i.recipient_id=${a.userId}::uuid ${unread} ${anchor ? Prisma.sql`AND (i.created_at < ${anchor.createdAt} OR (i.created_at = ${anchor.createdAt} AND i.id < ${anchor.id}::uuid))` : Prisma.empty} ORDER BY i.created_at DESC, i.id DESC LIMIT ${(q.limit ?? 50) + 1}`;
      const [{ count }] = await tx.$queryRaw<
        { count: bigint }[]
      >`SELECT count(*) FROM notification_inbox WHERE recipient_id=${a.userId}::uuid AND read_at IS NULL`;
      return {
        items: rows
          .slice(0, q.limit ?? 50)
          .map((r) => ({
            ...r,
            ...notificationText(
              r.category,
              preference?.locale === 'ar' ? 'ar' : 'en',
            ),
          })),
        nextCursor:
          rows.length > (q.limit ?? 50) ? rows[(q.limit ?? 50) - 1].id : null,
        unreadCount: Number(count),
      };
    });
  }
  async preferences(a: AccessContext) {
    return this.db.command(async (tx) => {
      await this.own(tx, a);
      const p = await tx.notificationPreference.findUnique({
        where: { userId: a.userId },
      });
      return {
        locale: p?.locale ?? 'en',
        emailEnabled: p?.emailEnabled ?? false,
        inAppEnabled:p?.inAppEnabled??true,pushEnabled:p?.pushEnabled??false,smsEnabled:p?.smsEnabled??false,
        pushDelivery:'UNAVAILABLE',smsDelivery:'UNAVAILABLE',
        emailDelivery: isSmtpEmailEnabled(this.config)
          ? 'SMTP'
          : isSandboxEmailEnabled(this.config)
            ? 'SANDBOX'
            : 'PAUSED',
        policy: 'M23-D03',
        mandatoryCategoriesConfigured: false,
      };
    });
  }
  async pushCapabilities(a: AccessContext) {
    return this.db.command(async (tx) => {
      await this.own(tx, a);
      return this.push.capabilities();
    });
  }
  async registerPush(a: AccessContext, key: string | undefined) {
    if (!key || !/^[a-zA-Z0-9._-]{1,128}$/.test(key))
      throw failure(400, 'INVALID_IDEMPOTENCY_KEY');
    return this.db.command(async (tx) => {
      await this.own(tx, a);
      // No token is persisted or enqueued while the provider remains unselected.
      return this.push.register();
    });
  }
  async setPreferences(
    a: AccessContext,
    d: PreferenceDto,
    key: string | undefined,
  ) {
    await this.commands.run({
      access: a,
      key,
      action: 'account.self',
      operation: 'notifications.preferences',
      args: [d],
      write: async (tx) => {
        await tx.notificationPreference.upsert({
          where: { userId: a.userId },
          create: { userId: a.userId, ...d },
          update: { ...d, updatedAt: await databaseTime(tx) },
        });
        return { status: 204 };
      },
    });
  }
  async mark(
    a: AccessContext,
    id: string,
    read: boolean,
    key: string | undefined,
  ) {
    await this.commands.run({
      access: a,
      key,
      action: 'account.self',
      operation: 'notifications.read',
      args: [id, read],
      scope: async (tx) => {
        if (
          !(await tx.notificationInbox.findFirst({
            where: { id, recipientId: a.userId },
          }))
        )
          throw failure(404, 'NOTIFICATION_NOT_FOUND');
      },
      write: async (tx) => {
        await tx.notificationInbox.updateMany({
          where: { id, recipientId: a.userId },
          data: { readAt: read ? await databaseTime(tx) : null },
        });
        return { status: 204 };
      },
    });
  }
  async failures(a: AccessContext, q: InboxQuery) {
    return this.db.command(async (tx) => {
      await this.own(tx, a);
      await this.sessions.authorize(tx, a, ['notification.manage']);
      if (q.unread) throw failure(400, 'INVALID_INPUT');
      const anchor = q.after
        ? await tx.notificationOutbox.findFirst({
            where: {
              id: q.after.toLowerCase(),
              state: { in: ['FAILED', 'PAUSED'] },
            },
            select: { id: true, createdAt: true },
          })
        : null;
      if (q.after && !anchor) throw failure(400, 'INVALID_NOTIFICATION_CURSOR');
      // F-20.3: Chronological ordering (newest first) with deterministic tie-breaker on id.
      const rows = await tx.notificationOutbox.findMany({
        where: {
          state: { in: ['FAILED', 'PAUSED'] },
          ...(anchor
            ? {
                OR: [
                  { createdAt: { lt: anchor.createdAt } },
                  { createdAt: anchor.createdAt, id: { lt: anchor.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: (q.limit ?? 50) + 1,
        select: {
          id: true,
          category: true,
          channel: true,
          state: true,
          attempts: true,
          failureCode: true,
          createdAt: true,
        },
      });
      return {
        items: rows.slice(0, q.limit ?? 50),
        nextCursor:
          rows.length > (q.limit ?? 50) ? rows[(q.limit ?? 50) - 1].id : null,
        dispatchEnabled: isNotificationDispatchEnabled(this.config),
        emailDelivery: isSmtpEmailEnabled(this.config)
          ? 'SMTP'
          : isSandboxEmailEnabled(this.config)
            ? 'SANDBOX'
            : 'PAUSED',
      };
    });
  }
  async replay(
    a: AccessContext,
    id: string,
    reason: string,
    key: string | undefined,
    requestId: string,
  ) {
    if (!isNotificationDispatchEnabled(this.config))
      throw failure(409, 'NOTIFICATION_DELIVERY_PAUSED');
    await this.commands.run({
      access: a,
      key,
      action: 'notification.manage',
      operation: 'notifications.replay',
      args: [id, reason],
      write: async (tx) => {
        const [row] = await tx.$queryRaw<
          { state: string; channel: string }[]
        >`SELECT state,channel FROM notification_outbox WHERE id=${id}::uuid FOR NO KEY UPDATE`;
        if (!row) throw failure(404, 'NOTIFICATION_NOT_FOUND');
        const replayableChannel =
          row.channel === 'IN_APP' ||
          (row.channel === 'EMAIL' &&
            (isSmtpEmailEnabled(this.config) ||
              isSandboxEmailEnabled(this.config)));
        if (row.state !== 'FAILED' || !replayableChannel)
          throw failure(409, 'NOTIFICATION_NOT_REPLAYABLE');
        await tx.notificationOutbox.update({
          where: { id },
          data: {
            state: 'PENDING',
            attempts: 0,
            failureCode: null,
            availableAt: await databaseTime(tx),
          },
        });
        await audit(tx, {
          actorId: a.userId,
          action: 'NOTIFICATION_REPLAYED',
          targetType: 'NOTIFICATION',
          targetId: id,
          requestId,
          reason,
        });
        return { status: 204 };
      },
    });
  }
  async dismiss(
    a: AccessContext,
    id: string,
    reason: string,
    key: string | undefined,
    requestId: string,
  ) {
    await this.commands.run({
      access: a,
      key,
      action: 'notification.manage',
      operation: 'notifications.dismiss',
      args: [id, reason],
      write: async (tx) => {
        const [row] = await tx.$queryRaw<
          { state: string; channel: string }[]
        >`SELECT state,channel FROM notification_outbox WHERE id=${id}::uuid FOR NO KEY UPDATE`;
        if (!row) throw failure(404, 'NOTIFICATION_NOT_FOUND');
        if (!['PAUSED', 'FAILED'].includes(row.state))
          throw failure(409, 'NOTIFICATION_NOT_DISMISSIBLE');
        await tx.notificationOutbox.update({
          where: { id },
          data: {
            state: 'SUPPRESSED',
            leaseId: null,
            leaseUntil: null,
            failureCode: null,
          },
        });
        await audit(tx, {
          actorId: a.userId,
          action: 'NOTIFICATION_DISMISSED',
          targetType: 'NOTIFICATION',
          targetId: id,
          requestId,
          reason,
          redactedDetails: { outcome: 'DISMISSED_TO_SUPPRESSED', previousState: row.state },
        });
        return { status: 204 };
      },
    });
  }
  // Bounded outbox claim boundary for isolated tests and explicitly opted-in staging workers.
  async claim(): Promise<Job | null> {
    if (!isNotificationDispatchEnabled(this.config))
      throw failure(409, 'NOTIFICATION_DELIVERY_PAUSED');
    const token = randomUUID();
    const includePausedEmail =
      isSmtpEmailEnabled(this.config) || isSandboxEmailEnabled(this.config)
        ? Prisma.sql`OR (channel='EMAIL' AND state='PAUSED' AND available_at<=clock_timestamp())`
        : Prisma.empty;
    return this.db.command(async (tx) => {
      const [job] = await tx.$queryRaw<
        Job[]
      >`WITH candidate AS(SELECT id FROM notification_outbox WHERE (state='PENDING' AND available_at<=clock_timestamp() OR state='LEASED' AND lease_until<=clock_timestamp() ${includePausedEmail}) ORDER BY available_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
    UPDATE notification_outbox o SET state=CASE WHEN o.attempts>=8 THEN 'FAILED' ELSE 'LEASED' END,attempts=LEAST(8,o.attempts+1),lease_id=CASE WHEN o.attempts>=8 THEN NULL ELSE ${token}::uuid END,lease_until=CASE WHEN o.attempts>=8 THEN NULL ELSE clock_timestamp()+interval '30 seconds' END,failure_code=CASE WHEN o.attempts>=8 THEN 'RETRY_EXHAUSTED' ELSE NULL END FROM candidate c WHERE o.id=c.id RETURNING o.*`;
      return job ?? null;
    });
  }
  async complete(job: Job, transport?: TestNotificationTransport) {
    if (!isNotificationDispatchEnabled(this.config))
      throw failure(409, 'NOTIFICATION_DELIVERY_PAUSED');
    if (job.state !== 'LEASED') return;
    const effectiveTransport =
      transport ??
      (isSmtpEmailEnabled(this.config) && this.smtpEmail
        ? this.smtpEmail.notificationTransport()
        : isSandboxEmailEnabled(this.config) && this.sandboxEmail
          ? this.sandboxEmail.notificationTransport()
          : undefined);
    const user = await this.db.user.findUnique({
        where: { id: job.recipient_id },
        select: {
          accountState: true,
          emailVerifiedAt: true,
          normalizedEmail: true,
        },
      }),
      preference = await this.db.notificationPreference.findUnique({
        where: { userId: job.recipient_id },
      });
    const suppressed =
      !user ||
      user.accountState !== 'ACTIVE' ||
      !user.emailVerifiedAt ||
      (job.channel === 'EMAIL' && !preference?.emailEnabled) ||
      (['ATTENDANCE','ATTENDANCE_CORRECTED','ENTITLEMENT','DISPUTE'].includes(job.category) && job.channel==='IN_APP' && preference?.inAppEnabled===false) ||
      (job.channel==='PUSH'&&!preference?.pushEnabled)||(job.channel==='SMS'&&!preference?.smsEnabled);
    let success = false,
      paused = !['IN_APP','EMAIL'].includes(job.channel);
    if (!suppressed && job.channel === 'PUSH') {
      const acceptance = await this.push.send({
        deduplicationKey: job.id, recipientId: job.recipient_id,
        category: job.category, resourceId: job.resource_id,
      });
      // An unavailable adapter cannot manufacture delivery or provider evidence.
      paused = acceptance.outcome === 'PAUSED';
    }
    if (!suppressed && job.channel === 'EMAIL') {
      if (!effectiveTransport) paused = true;
      else {
        const t = notificationText(
          job.category,
          preference?.locale === 'ar' ? 'ar' : 'en',
        );
        try {
          await effectiveTransport.send({
            deduplicationKey: job.id,
            to: user.normalizedEmail,
            subject: t.title,
            text: t.text,
          });
          success = true;
        } catch {
          /* No provider text or capabilities retained. */
        }
      }
    }
    await this.db.command(async (tx) => {
      await lockIdentity(tx, job.recipient_id);
      const [current] = await tx.$queryRaw<
        Job[]
      >`SELECT * FROM notification_outbox WHERE id=${job.id}::uuid FOR NO KEY UPDATE`;
      if (current?.state !== 'LEASED' || current.lease_id !== job.lease_id)
        return;
      const now = await databaseTime(tx);
      let finalSuppressed = suppressed;
      if (current.channel === 'IN_APP' && !finalSuppressed) {
        // Recipient state is checked again under identity lock before creating visible data.
        // F-20.2: Concurrently disabled/unverified recipients transition to SUPPRESSED, never TRANSPORT_FAILED.
        const active = await tx.user.findFirst({
          where: {
            id: job.recipient_id,
            accountState: 'ACTIVE',
            emailVerifiedAt: { not: null },
          },
        });
        if (active) {
          await tx.notificationInbox.createMany({
            data: { id: job.id, recipientId: job.recipient_id },
            skipDuplicates: true,
          });
          success = true;
        } else {
          finalSuppressed = true;
        }
      }
      const state = finalSuppressed
        ? 'SUPPRESSED'
        : paused
          ? 'PAUSED'
          : success
            ? 'DELIVERED'
            : current.attempts >= 8
              ? 'FAILED'
              : 'PENDING';
      await tx.notificationOutbox.update({
        where: { id: job.id },
        data: {
          state,
          leaseId: null,
          leaseUntil: null,
          deliveredAt: state === 'DELIVERED' ? now : null,
          failureCode:
            state === 'FAILED'
              ? 'RETRY_EXHAUSTED'
              : state === 'PENDING'
                ? 'TRANSPORT_FAILED'
                : null,
          availableAt: new Date(
            now.valueOf() + Math.min(3600, 30 * 2 ** current.attempts) * 1000,
          ),
        },
      });
    });
  }
  async dispatch(
    limit = 25,
    transport?: TestNotificationTransport,
    concurrency = 1,
    shouldContinue: () => boolean = () => true,
  ) {
    if (!isNotificationDispatchEnabled(this.config))
      throw failure(409, 'NOTIFICATION_DELIVERY_PAUSED');
    const maxJobs = Math.min(100, Math.max(0, Math.floor(limit)));
    if (maxJobs === 0) return { processed: 0 };
    const lanes = Math.min(maxJobs, Math.min(4, Math.max(1, Math.floor(concurrency))));
    let remaining = maxJobs;
    let processed = 0;
    const worker = async () => {
      while (remaining > 0 && shouldContinue()) {
        remaining--;
        const job = await this.claim();
        if (!job) break;
        await this.complete(job, transport);
        processed++;
      }
    };
    await Promise.all(Array.from({ length: lanes }, () => worker()));
    return { processed };
  }
}
