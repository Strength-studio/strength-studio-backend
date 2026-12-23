import { Injectable } from '@nestjs/common';
import { AuditAction, AuditTarget, Prisma } from '@prisma/client';
import { AccessContext, Sessions } from '../identity/session.service';
import { Commands } from '../platform/commands';
import { Database, databaseTime, Transaction } from '../platform/database';
import { audit } from '../platform/audit';
import { failure } from '../platform/http';
import { dateOnly, riyadhDate } from '../platform/riyadh-calendar';
import {
  LifecycleDto,
  MembershipListQuery,
  MembershipBookingsQuery,
} from './membership.dto';
import {
  calendarDate,
  effectiveStatus,
  effectiveThrough,
  suspensionOverlaps,
} from './state';
import {
  hasCompetingRenewal,
  lockClientForMembership,
} from './renewal-guard';
const fields = {
  id: true,
  purchaseId: true,
  createdAt: true,
  status: true,
  activatedAt: true,
  validFrom: true,
  validThrough: true,
  initialSessionAllowance: true,
  effectiveValidThrough: true,
  suspendedFrom: true,
  resumeOn: true,
  terminatedAt: true,
  lifecycleRevision: true,
  purchase: {
    select: {
      clientId: true,
      packageVersionId: true,
      type: true,
      client: { select: { displayName: true } },
      terms: true,
    },
  },
} satisfies Prisma.MembershipSelect;
type Member = Prisma.MembershipGetPayload<{ select: typeof fields }>;
function view(row: Member, now: Date) {
  const terms = row.purchase.terms as { name?: string };
  return {
    id: row.id,
    purchaseId: row.purchaseId,
    clientId: row.purchase.clientId,
    clientName: row.purchase.client.displayName,
    packageName: typeof terms?.name === 'string' ? terms.name : null,
    status: effectiveStatus(row, now),
    revision: row.lifecycleRevision,
    activatedAt: row.activatedAt,
    validFrom: row.validFrom && dateOnly(row.validFrom),
    originalValidThrough: row.validThrough && dateOnly(row.validThrough),
    effectiveValidThrough:
      effectiveThrough(row) && dateOnly(effectiveThrough(row)!),
    suspendedFrom: row.suspendedFrom && dateOnly(row.suspendedFrom),
    resumeOn: row.resumeOn && dateOnly(row.resumeOn),
    terminatedAt: row.terminatedAt,
    initialSessionAllowance: row.initialSessionAllowance,
  };
}
@Injectable()
export class MembershipService {
  constructor(
    private readonly db: Database,
    private readonly commands: Commands,
    private readonly sessions: Sessions,
  ) {}
  async list(query: MembershipListQuery, access: AccessContext) {
    await this.sessions.authorize(this.db, access, ['membership.manage']);
    const where = query.clientId
      ? { purchase: { clientId: query.clientId } }
      : {};
    if (
      query.after &&
      !(await this.db.membership.findFirst({
        where: { ...where, id: query.after },
        select: { id: true },
      }))
    )
      throw failure(400, 'INVALID_MEMBERSHIP_CURSOR');
    const rows = await this.db.membership.findMany({
      where,
      select: fields,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.after ? { cursor: { id: query.after }, skip: 1 } : {}),
    });
    const now = await databaseTime(this.db),
      items = rows.slice(0, query.limit).map((r) => view(r, now));
    return {
      items,
      nextCursor: rows.length > query.limit ? items.at(-1)!.id : null,
    };
  }
  async detail(id: string, access: AccessContext) {
    await this.sessions.authorize(this.db, access, ['membership.manage']);
    return this.db.$transaction(
      async (tx) => {
        const row = await tx.membership.findUnique({
          where: { id },
          select: fields,
        });
        if (!row) throw failure(404, 'MEMBERSHIP_NOT_FOUND');
        const history = await tx.membershipLifecycleEvent.findMany({
          where: { membershipId: id },
          orderBy: { revision: 'asc' },
          select: {
            id: true,
            kind: true,
            revision: true,
            actorId: true,
            reason: true,
            createdAt: true,
            result: true,
          },
        });
        const now = await databaseTime(tx);
        return {
          membership: view(row, now),
          history,
          confirmedBookings: await this.confirmedPage(
            tx,
            id,
            { limit: 50 },
            now,
          ),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  private async confirmedPage(
    tx: Transaction,
    id: string,
    query: MembershipBookingsQuery,
    now: Date,
  ) {
    const where: Prisma.BookingWhereInput = {
      membershipId: id,
      status: 'CONFIRMED',
      scheduledSession: { cancelledAt: null, endsAt: { gt: now } },
    };
    if (
      query.after &&
      !(await tx.booking.findFirst({
        where: { ...where, id: query.after },
        select: { id: true },
      }))
    )
      throw failure(400, 'INVALID_MEMBERSHIP_BOOKING_CURSOR');
    const rows = await tx.booking.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.after ? { cursor: { id: query.after }, skip: 1 } : {}),
      select: {
        id: true,
        scheduledSessionId: true,
        scheduledSession: {
          select: {
            startsAt: true,
            endsAt: true,
            sessionType: { select: { name: true } },
          },
        },
      },
    });
    const items = rows
      .slice(0, query.limit)
      .map((row) => ({
        id: row.id,
        scheduledSessionId: row.scheduledSessionId,
        startsAt: row.scheduledSession.startsAt,
        endsAt: row.scheduledSession.endsAt,
        sessionTypeName: row.scheduledSession.sessionType.name,
      }));
    return {
      items,
      total: await tx.booking.count({ where }),
      nextCursor: rows.length > query.limit ? items.at(-1)!.id : null,
    };
  }
  async confirmedBookings(
    id: string,
    query: MembershipBookingsQuery,
    access: AccessContext,
  ) {
    await this.sessions.authorize(this.db, access, ['membership.manage']);
    return this.db.$transaction(
      async (tx) => {
        if (
          !(await tx.membership.findUnique({
            where: { id },
            select: { id: true },
          }))
        )
          throw failure(404, 'MEMBERSHIP_NOT_FOUND');
        return this.confirmedPage(tx, id, query, await databaseTime(tx));
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  async change(
    id: string,
    kind: 'extend' | 'suspend' | 'resume' | 'terminate',
    dto: LifecycleDto,
    access: AccessContext,
    key: string | undefined,
    requestId: string,
  ) {
    const has = (k: 'validThrough' | 'startsOn' | 'resumeOn') =>
      dto[k] !== undefined;
    if (
      kind === 'extend'
        ? !has('validThrough') || has('startsOn') || has('resumeOn')
        : kind === 'suspend'
          ? !has('startsOn') || has('validThrough')
          : has('startsOn') || has('validThrough') || has('resumeOn')
    )
      throw failure(400, 'INVALID_INPUT');
    const out = await this.commands.run({
      access,
      action: 'membership.manage',
      operation: 'membership.' + kind,
      key,
      args: [
        id,
        dto.expectedRevision,
        dto.reason,
        dto.validThrough,
        dto.startsOn,
        dto.resumeOn,
      ],
      write: async (tx) => {
        if (kind === 'extend') {
          await lockClientForMembership(tx, id);
        }
        await tx.$queryRaw`SELECT id FROM membership WHERE id=${id}::uuid FOR NO KEY UPDATE`;
        await this.sessions.authorize(tx, access, ['membership.manage']);
        const row = await tx.membership.findUnique({
          where: { id },
          select: fields,
        });
        if (!row) throw failure(404, 'MEMBERSHIP_NOT_FOUND');
        if (row.lifecycleRevision !== dto.expectedRevision)
          throw failure(409, 'MEMBERSHIP_CHANGED');
        const now = await databaseTime(tx),
          today = riyadhDate(now),
          end = effectiveThrough(row),
          status = effectiveStatus(row, now);
        if (
          row.status !== 'ACTIVE' ||
          !row.validThrough ||
          !row.activatedAt ||
          !row.validFrom ||
          !end ||
          row.terminatedAt
        )
          throw failure(409, 'MEMBERSHIP_TRANSITION_INVALID');
        let update: Prisma.MembershipUpdateInput = {
          lifecycleRevision: { increment: 1 },
        };
        if (kind === 'extend') {
          const date = calendarDate(dto.validThrough!);
          if (!date || date <= end || dateOnly(date) < today)
            throw failure(409, 'MEMBERSHIP_DATE_INVALID');
          // RE-E-L09: Prevent re-animating an EXPIRED membership when a newer active/pending renewal exists.
          if (
            status === 'EXPIRED' &&
            (await hasCompetingRenewal(tx, {
              purchaseId: row.purchaseId,
              clientId: row.purchase.clientId,
              packageVersionId: row.purchase.packageVersionId,
              type: row.purchase.type,
            }))
          ) {
            throw failure(409, 'MEMBERSHIP_TRANSITION_INVALID');
          }
          update.effectiveValidThrough = date;
        } else if (kind === 'suspend') {
          const start = calendarDate(dto.startsOn!),
            resume = dto.resumeOn ? calendarDate(dto.resumeOn) : null;
          if (
            !start ||
            dateOnly(start) < today ||
            start < row.validFrom ||
            start > end ||
            (dto.resumeOn && (!resume || resume <= start)) ||
            (row.suspendedFrom &&
              (!row.resumeOn || dateOnly(row.resumeOn) > today))
          )
            throw failure(409, 'MEMBERSHIP_DATE_INVALID');
          update.suspendedFrom = start;
          update.resumeOn = resume;
        } else if (kind === 'resume') {
          const hasScheduledSuspension =
            !!row.suspendedFrom && dateOnly(row.suspendedFrom) > today;
          if (status !== 'SUSPENDED' && !hasScheduledSuspension)
            throw failure(409, 'MEMBERSHIP_TRANSITION_INVALID');
          if (hasScheduledSuspension) {
            update.suspendedFrom = null;
            update.resumeOn = null;
          } else {
            update.resumeOn = new Date(today + 'T00:00:00Z');
          }
        } else {
          if (
            status !== 'ACTIVE' &&
            status !== 'SUSPENDED' &&
            status !== 'SCHEDULED'
          )
            throw failure(409, 'MEMBERSHIP_TRANSITION_INVALID');
          update.terminatedAt = now;
        }
        if (kind === 'suspend' || kind === 'terminate') {
          const proposed = {
            suspendedFrom:
              kind === 'suspend'
                ? (update.suspendedFrom as Date)
                : row.suspendedFrom,
            resumeOn:
              kind === 'suspend'
                ? (update.resumeOn as Date | null)
                : row.resumeOn,
          };
          // Same Membership lock as booking creation/approval; session locks coordinate with rescheduling.
          const bookings = await tx.$queryRaw<
            { id: string; startsAt: Date; endsAt: Date }[]
          >`SELECT b.id,s.starts_at AS "startsAt",s.ends_at AS "endsAt"
       FROM booking b JOIN scheduled_session s ON s.id=b.scheduled_session_id
       WHERE b.membership_id=${id}::uuid AND b.status='CONFIRMED' AND s.cancelled_at IS NULL AND s.ends_at>${now}
       ORDER BY s.id FOR SHARE OF s`;
          if (
            bookings.some(
              (b) =>
                kind === 'terminate' ||
                suspensionOverlaps(proposed, b.startsAt, b.endsAt),
            )
          )
            throw failure(409, 'CONFIRMED_BOOKINGS_REQUIRE_DECISION');
        }
        if (kind === 'suspend')
          await tx.membershipSuspension.create({
            data: {
              membershipId: id,
              startsOn: update.suspendedFrom as Date,
              resumeOn: update.resumeOn as Date | null,
            },
          });
        if (kind === 'resume' && row.suspendedFrom) {
          // ADV-02: Target only the exact active/scheduled suspension row so previously
          // resumed/cancelled rows sharing startsOn are never mutated.
          const hasScheduledSuspension = dateOnly(row.suspendedFrom) > today;
          const activeSuspension = await tx.membershipSuspension.findFirst({
            where: {
              membershipId: id,
              startsOn: row.suspendedFrom,
              ...(row.resumeOn ? { resumeOn: row.resumeOn } : { resumeOn: null }),
            },
            orderBy: { id: 'desc' },
            select: { id: true },
          });
          if (activeSuspension) {
            await tx.membershipSuspension.update({
              where: { id: activeSuspension.id },
              data: {
                resumeOn: hasScheduledSuspension
                  ? row.suspendedFrom
                  : (update.resumeOn as Date),
              },
            });
          }
        }
        const updated = await tx.membership.update({
          where: { id },
          data: update,
          select: fields,
        });
        const result = JSON.parse(
          JSON.stringify(view(updated, now)),
        ) as Prisma.InputJsonObject;
        const event = await tx.membershipLifecycleEvent.create({
          data: {
            membershipId: id,
            revision: updated.lifecycleRevision,
            kind: kind.toUpperCase(),
            actorId: access.userId,
            reason: dto.reason,
            createdAt: now,
            result,
          },
        });
        await audit(tx, {
          actorId: access.userId,
          action: AuditAction.MEMBERSHIP_LIFECYCLE_CHANGED,
          targetType: AuditTarget.MEMBERSHIP,
          targetId: id,
          requestId,
          reason: dto.reason,
          redactedDetails: {
            eventId: event.id,
            revision: updated.lifecycleRevision,
            kind: kind.toUpperCase(),
            purchaseId: row.purchaseId,
            originalValidThrough: dateOnly(row.validThrough),
            effectiveValidThrough: dateOnly(effectiveThrough(updated)!),
            suspendedFrom:
              updated.suspendedFrom && dateOnly(updated.suspendedFrom),
            resumeOn: updated.resumeOn && dateOnly(updated.resumeOn),
            terminatedAt: updated.terminatedAt?.toISOString() ?? null,
          },
        });
        return { status: 200, reference: event.id };
      },
    });
    const event = await this.db.membershipLifecycleEvent.findUniqueOrThrow({
      where: { id: out.reference! },
      select: { id: true, revision: true, kind: true, result: true },
    });
    return {
      eventId: event.id,
      kind: event.kind,
      revision: event.revision,
      membership: event.result,
    };
  }
}
