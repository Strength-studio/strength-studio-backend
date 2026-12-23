import { AttendancePolicyService } from '../attendance-policy/policy.service';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  AccessContext,
  lockIdentity,
  Sessions,
} from '../identity/session.service';
import { Database, databaseTime, Transaction } from '../platform/database';
import { Commands } from '../platform/commands';
import { audit } from '../platform/audit';
import { failure } from '../platform/http';
import { BookingService } from '../bookings/booking.service';
import { AttendanceQuery } from '../attendance/attendance.dto';
import { ScheduleWindowDto } from '../scheduling/scheduling.dto';
import {
  BookingChangeDto,
  BookingChangeDecisionDto,
  OwnBookingDto,
  UpdateOwnProfileDto,
} from './client-workflow.dto';
type Context = { access: AccessContext; key?: string; requestId: string };
@Injectable()
export class ClientWorkflows {
  constructor(
    private readonly db: Database,
    private readonly sessions: Sessions,
    private readonly commands: Commands,
    private readonly bookings: BookingService,
    private readonly attendancePolicy:AttendancePolicyService,
  ) {}
  private async authorize(tx: Transaction, a: AccessContext, admin = false) {
    await lockIdentity(tx, a.userId, a.sessionId);
    await this.sessions.authorize(tx, a, [
      admin ? 'booking.approve' : 'booking.request',
    ]);
  }
  async available(a: AccessContext, q: ScheduleWindowDto) {
    return this.db.command(async (tx) => {
      await this.authorize(tx, a);
      const now = await databaseTime(tx),
        from = new Date(q.from),
        until = new Date(q.until);
      if (from >= until || until.valueOf() - from.valueOf() > 90 * 86400000)
        throw failure(400, 'INVALID_SCHEDULE_WINDOW');
      const where = {
        cancelledAt: null,
        startsAt: { gte: from > now ? from : now, lt: until },
      };
      if (
        q.after &&
        !(await tx.scheduledSession.findFirst({
          where: { ...where, id: q.after.toLowerCase() },
        }))
      )
        throw failure(400, 'INVALID_SCHEDULE_CURSOR');
      const rows = await tx.scheduledSession.findMany({
        where,
        take: (q.limit ?? 50) + 1,
        ...(q.after ? { cursor: { id: q.after.toLowerCase() }, skip: 1 } : {}),
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          sessionTypeId: true,
          startsAt: true,
          endsAt: true,
          capacity: true,
          sessionType: { select: { name: true } },
          coach: { select: { displayName: true } },
          _count: { select: { bookings: { where: { status: 'CONFIRMED' } } } },
        },
      });
      return {
        items: rows
          .slice(0, q.limit ?? 50)
          .map(({ sessionType, coach, _count, ...r }) => ({
            ...r,
            sessionTypeName: sessionType.name,
            coachName: coach.displayName,
            availableSeats: Math.max(0, r.capacity - _count.bookings),
          })),
        nextCursor:
          rows.length > (q.limit ?? 50) ? rows[(q.limit ?? 50) - 1].id : null,
        asOf: now,
      };
    });
  }
  async choices(a: AccessContext, id: string) {
    await this.db.command((tx) => this.authorize(tx, a));
    return { items: await this.bookings.choices(a.userId, id) };
  }
  async coaches(a: AccessContext) {
    return this.db.command(async (tx) => {
      await this.authorize(tx, a);
      const now = await databaseTime(tx);
      const rows = await tx.coachProfile.findMany({
        where: { user: { role: 'COACH', accountState: 'ACTIVE', emailVerifiedAt: { not: null } } },
        orderBy: [{ displayName: 'asc' }, { userId: 'asc' }],
        select: { userId: true, displayName: true },
      });
      const counts = rows.length
        ? await tx.scheduledSession.groupBy({
            by: ['coachId'],
            where: {
              coachId: { in: rows.map((r) => r.userId) },
              cancelledAt: null,
              startsAt: { gte: now },
            },
            _count: { id: true },
          })
        : [];
      const byCoach = new Map(counts.map((c) => [c.coachId, c._count.id]));
      return {
        items: rows.map((r) => ({
          coachId: r.userId,
          displayName: r.displayName,
          upcomingSessions: byCoach.get(r.userId) ?? 0,
        })),
        asOf: now,
      };
    });
  }
  async updateOwnProfile(ctx: Context, d: UpdateOwnProfileDto) {
    return this.db.command(async (tx) => {
      await this.authorize(tx, ctx.access);
      const before = await tx.clientProfile.findUniqueOrThrow({
        where: { userId: ctx.access.userId },
        select: { userId: true, displayName: true, user: { select: { normalizedEmail: true } } },
      });
      const updated = await tx.clientProfile.update({
        where: { userId: ctx.access.userId },
        data: { displayName: d.displayName },
        select: { userId: true, displayName: true },
      });
      if (before.displayName !== updated.displayName) {
        await audit(tx, {
          actorId: ctx.access.userId,
          requestId: ctx.requestId,
          action: 'CLIENT_PROFILE_UPDATED',
          targetType: 'USER',
          targetId: updated.userId,
          redactedDetails: { selfService: true, fields: ['displayName'] },
        });
      }
      return {
        userId: updated.userId,
        displayName: updated.displayName,
        email: before.user.normalizedEmail,
      };
    });
  }
  request(a: Context, d: OwnBookingDto) {
    return this.bookings.create(a, { ...d, clientId: a.access.userId }, true);
  }
  async ownBookings(a: AccessContext, q: AttendanceQuery) {
    return this.db.command(async (tx) => {
      await this.authorize(tx, a);
      const where = { clientId: a.userId };
      if (
        q.after &&
        !(await tx.booking.findFirst({
          where: { ...where, id: q.after.toLowerCase() },
        }))
      )
        throw failure(400, 'INVALID_BOOKING_CURSOR');
      const rows = await tx.booking.findMany({
        where,
        take: (q.limit ?? 50) + 1,
        ...(q.after ? { cursor: { id: q.after.toLowerCase() }, skip: 1 } : {}),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          membershipId: true,
          scheduledSessionId: true,
          status: true,
          createdAt: true,
          scheduledSession: {
            select: {
              startsAt: true,
              endsAt: true,
              cancelledAt: true,
              sessionType: { select: { name: true } },
              coach: { select: { displayName: true } },
            },
          },
          verification: {
            select: {
              verifiedAt: true,
              revision: { select: { outcome: true } },
            },
          },
        },
      });
      return {
        items: rows
          .slice(0, q.limit ?? 50)
          .map(({ scheduledSession: s, verification, ...r }) => ({
            ...r,
            startsAt: s.startsAt,
            endsAt: s.endsAt,
            sessionTypeName: s.sessionType.name,
            coachName: s.coach.displayName,
            sessionCancelled: s.cancelledAt !== null,
            attendanceStatus: verification ? 'VERIFIED' : 'NOT_VERIFIED',
            attendanceOutcome: verification?.revision.outcome ?? null,
          })),
        nextCursor:
          rows.length > (q.limit ?? 50) ? rows[(q.limit ?? 50) - 1].id : null,
      };
    });
  }
  async changes(a: AccessContext, q: AttendanceQuery, admin = false) {
    return this.db.command(async (tx) => {
      await this.authorize(tx, a, admin);
      const scope = admin
        ? Prisma.sql`AND d.id IS NULL`
        : Prisma.sql`AND r.client_id=${a.userId}::uuid`;
      const anchor = q.after
        ? (
            await tx.$queryRaw<
              { id: string; createdAt: Date }[]
            >`SELECT r.id, r.created_at AS "createdAt" FROM booking_change_request r LEFT JOIN booking_change_decision d ON d.request_id=r.id WHERE r.id=${q.after.toLowerCase()}::uuid ${scope}`
          )[0]
        : undefined;
      if (q.after && !anchor) throw failure(400, 'INVALID_BOOKING_CURSOR');
      // F-20.3: Chronological ordering (newest first) with deterministic id tie-breaker.
      const rows = await tx.$queryRaw<
        Record<string, unknown>[]
      >`SELECT r.id,r.booking_id AS "bookingId",r.client_id AS "clientId",cp.display_name AS "clientDisplayName",r.kind,r.target_session_id AS "targetSessionId",r.reason,r.created_at AS "createdAt",b.membership_id AS "membershipId",b.scheduled_session_id AS "sourceSessionId",s.starts_at AS "sourceStartsAt",t.starts_at AS "targetStartsAt",COALESCE(d.decision,'PENDING') AS status,d.replacement_booking_id AS "replacementBookingId" FROM booking_change_request r JOIN booking b ON b.id=r.booking_id JOIN client_profile cp ON cp.user_id=r.client_id JOIN scheduled_session s ON s.id=b.scheduled_session_id LEFT JOIN scheduled_session t ON t.id=r.target_session_id LEFT JOIN booking_change_decision d ON d.request_id=r.id WHERE true ${scope} ${anchor ? Prisma.sql`AND (r.created_at < ${anchor.createdAt} OR (r.created_at = ${anchor.createdAt} AND r.id < ${anchor.id}::uuid))` : Prisma.empty} ORDER BY r.created_at DESC, r.id DESC LIMIT ${(q.limit ?? 50) + 1}`;
      return {
        items: rows.slice(0, q.limit ?? 50),
        nextCursor:
          rows.length > (q.limit ?? 50) ? rows[(q.limit ?? 50) - 1].id : null,
      };
    });
  }
  private async locked(
    tx: Transaction,
    bookingId: string,
    targetSessionId?: string,
  ) {
    const source = await tx.booking.findUnique({
      where: { id: bookingId },
      select: { membershipId: true, scheduledSessionId: true, clientId: true },
    });
    if (!source) throw failure(404, 'BOOKING_NOT_FOUND');
    await tx.$queryRaw`SELECT id FROM membership WHERE id=${source.membershipId}::uuid FOR NO KEY UPDATE`;
    for (const id of [
      ...new Set([
        source.scheduledSessionId,
        ...(targetSessionId ? [targetSessionId] : []),
      ]),
    ].sort())
      await tx.$queryRaw`SELECT id FROM scheduled_session WHERE id=${id}::uuid FOR NO KEY UPDATE`;
    await tx.$queryRaw`SELECT id FROM booking WHERE id=${bookingId}::uuid FOR NO KEY UPDATE`;
    const row = await tx.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: {
        verification: { select: { id: true } },
        scheduledSession: { select: { startsAt: true, cancelledAt: true } },
      },
    });
    return row;
  }
  private assertChangeable(
    row: Awaited<ReturnType<ClientWorkflows['locked']>>,
    now: Date,
  ) {
    if (
      !['PENDING', 'CONFIRMED'].includes(row.status) ||
      row.verification ||
      row.scheduledSession.cancelledAt ||
      row.scheduledSession.startsAt <= now
    )
      throw failure(409, 'BOOKING_CHANGE_CONFLICT');
  }
  async change(ctx: Context, id: string, d: BookingChangeDto) {
    const target = d.targetSessionId?.toLowerCase();
    if ((d.kind === 'RESCHEDULE') !== !!target)
      throw failure(400, 'INVALID_BOOKING_CHANGE');
    const result = await this.commands.run({
      ...ctx,
      action: 'booking.request',
      operation: 'booking.change-request',
      args: [id, d.kind, target ?? null, d.reason],
      scope: async (tx) => {
        if (
          !(await tx.booking.findFirst({
            where: { id, clientId: ctx.access.userId },
          }))
        )
          throw failure(404, 'BOOKING_NOT_FOUND');
      },
      write: async (tx) => {
        const row = await this.locked(tx, id, target);
        await this.sessions.authorize(tx, ctx.access, ['booking.request']);
        const now = await databaseTime(tx);
        this.assertChangeable(row, now);
        if (target === row.scheduledSessionId)
          throw failure(400, 'INVALID_BOOKING_CHANGE');
        const [pending] = await tx.$queryRaw<
          unknown[]
        >`SELECT r.id FROM booking_change_request r WHERE r.booking_id=${id}::uuid AND NOT EXISTS(SELECT 1 FROM booking_change_decision d WHERE d.request_id=r.id)`;
        if (pending) throw failure(409, 'BOOKING_CHANGE_PENDING');
        if (target) {
          const targetSession = await this.bookings.session(tx, target);
          if (targetSession.cancelledAt)
            throw failure(409, 'SESSION_CANCELLED');
          if (targetSession.startsAt <= now)
            throw failure(409, 'SCHEDULE_START_IN_PAST');
        }
        const policySnapshot=await this.attendancePolicy.currentPolicy(tx);
        const changeId = randomUUID(),
          event = await audit(tx, {
            actorId: ctx.access.userId,
            action: 'BOOKING_CHANGE_REQUESTED',
            targetType: 'BOOKING_CHANGE_REQUEST',
            targetId: changeId,
            requestId: ctx.requestId,
            reason: d.reason,
            redactedDetails: { bookingId: id, kind: d.kind },
          });
        await tx.bookingChangeRequest.create({
          data: {
            id: changeId,
            bookingId: id,
            clientId: row.clientId,
            kind: d.kind,
            targetSessionId: target,
            reason: d.reason,
            auditId: event.id,
            policySnapshot:JSON.parse(JSON.stringify(policySnapshot)),
          },
        });
        if(d.kind==='CANCEL' && policySnapshot.policy.clientCancellation==='DIRECT'){
         await tx.booking.update({where:{id},data:{status:'CANCELLED',updatedAt:now}});
         const decision=await audit(tx,{actorId:ctx.access.userId,action:'BOOKING_CHANGE_DECIDED',targetType:'BOOKING_CHANGE_REQUEST',targetId:changeId,requestId:ctx.requestId,reason:d.reason,redactedDetails:{decision:'APPROVED',bookingId:id,actorRole:'CLIENT',permission:'booking.request',directCancellation:true,policyVersionId:policySnapshot.id,oldStatus:row.status,newStatus:'CANCELLED',entitlementTreatment:'REQUIRES_ATTENDANCE_VERIFICATION'}});
         await tx.bookingChangeDecision.create({data:{requestId:changeId,decision:'APPROVED',actorId:ctx.access.userId,reason:d.reason,auditId:decision.id}});
        }
        return { status: 201, reference: changeId };
      },
    });
    const decision=await this.db.bookingChangeDecision.findUnique({where:{requestId:result.reference!}});
    return { requestId: result.reference!, status: decision?.decision??'PENDING' };
  }
  async decide(ctx: Context, id: string, d: BookingChangeDecisionDto) {
    const result = await this.commands.run({
      ...ctx,
      action: 'booking.approve',
      operation: 'booking.change-decision',
      args: [id, d.decision, d.reason],
      write: async (tx) => {
        const request = await tx.bookingChangeRequest.findUnique({
          where: { id },
        });
        if (!request) throw failure(404, 'BOOKING_CHANGE_NOT_FOUND');
        const row = await this.locked(
          tx,
          request.bookingId,
          request.targetSessionId ?? undefined,
        );
        await this.sessions.authorize(tx, ctx.access, ['booking.approve']);
        if (
          await tx.bookingChangeDecision.findUnique({
            where: { requestId: id },
          })
        )
          throw failure(409, 'BOOKING_CHANGE_ALREADY_DECIDED');
        let replacementBookingId: string | undefined;
        if (d.decision === 'APPROVED') {
          const now = await databaseTime(tx);
          if(request.kind==='CANCEL'){
           if(!['PENDING','CONFIRMED'].includes(row.status)||row.verification)throw failure(409,'BOOKING_CHANGE_CONFLICT');
           const pending=await tx.attendanceRevision.findFirst({where:{bookingId:row.id},orderBy:{revision:'desc'},include:{reviewDecision:true,verification:true}});
           if(pending&&!pending.verification&&!pending.reviewDecision){
            await tx.attendanceReviewDecision.create({data:{revisionId:pending.id,adminId:ctx.access.userId,decision:'RETURNED',reason:d.reason,decidedAt:now}});
            await this.attendancePolicy.event(tx,ctx,'RETURNED',{reason:d.reason,sourceChangeId:id,old:'PENDING_REVIEW',new:'RETURNED',requiredOutcome:'CANCELLED'},row.id,pending.id);
           }
          }else this.assertChangeable(row, now);
          await tx.booking.update({
            where: { id: row.id },
            data: { status: 'CANCELLED', updatedAt: now },
          });
          if (request.kind === 'RESCHEDULE') {
            const session = await this.bookings.session(
              tx,
              request.targetSessionId!,
            );
            await this.bookings.requireAvailability(
              tx,
              session,
              row.clientId,
              row.membershipId,
              now,
            );
            if (
              await tx.booking.findFirst({
                where: {
                  clientId: row.clientId,
                  scheduledSessionId: session.id,
                  status: { in: ['PENDING', 'CONFIRMED'] },
                },
              })
            )
              throw failure(409, 'BOOKING_ALREADY_EXISTS');
            const [replacement] = await tx.$queryRaw<
              { id: string }[]
            >`INSERT INTO booking(client_id,membership_id,scheduled_session_id,created_at,updated_at) VALUES(${row.clientId}::uuid,${row.membershipId}::uuid,${session.id}::uuid,${now},${now}) ON CONFLICT(client_id,scheduled_session_id) WHERE status IN ('PENDING','CONFIRMED') DO NOTHING RETURNING id`;
            if (!replacement) throw failure(409, 'BOOKING_ALREADY_EXISTS');
            await tx.booking.update({
              where: { id: replacement.id },
              data: { status: 'CONFIRMED', updatedAt: now },
            });
            replacementBookingId = replacement.id;
            await audit(tx, {
              actorId: ctx.access.userId,
              action: 'BOOKING_CREATED',
              targetType: 'BOOKING',
              targetId: replacement.id,
              requestId: ctx.requestId,
              redactedDetails: {
                sourceChangeId: id,
                clientId: row.clientId,
                membershipId: row.membershipId,
                scheduledSessionId: session.id,
                status: 'PENDING',
              },
            });
            await audit(tx, {
              actorId: ctx.access.userId,
              action: 'BOOKING_APPROVED',
              targetType: 'BOOKING',
              targetId: replacement.id,
              requestId: ctx.requestId,
              reason: d.reason,
              redactedDetails: {
                sourceChangeId: id,
                previousStatus: null,
                status: 'CONFIRMED',
              },
            });
          }
          await audit(tx, {
            actorId: ctx.access.userId,
            action: 'BOOKING_CANCELLED',
            targetType: 'BOOKING',
            targetId: row.id,
            requestId: ctx.requestId,
            reason: d.reason,
            redactedDetails: {
              sourceChangeId: id,
              previousStatus: row.status,
              status: 'CANCELLED',
            },
          });
        }
        const event = await audit(tx, {
          actorId: ctx.access.userId,
          action: 'BOOKING_CHANGE_DECIDED',
          targetType: 'BOOKING_CHANGE_REQUEST',
          targetId: id,
          requestId: ctx.requestId,
          reason: d.reason,
          redactedDetails: {
            decision: d.decision,
            actorRole:(await tx.user.findUniqueOrThrow({where:{id:ctx.access.userId},select:{role:true}})).role,permission:'booking.approve',bookingId:row.id,oldStatus:row.status,newStatus:d.decision==='APPROVED'?'CANCELLED':row.status,policySnapshot:request.policySnapshot??null,entitlementTreatment:'REQUIRES_ATTENDANCE_VERIFICATION',
            ...(replacementBookingId ? { replacementBookingId } : {}),
          },
        });
        await tx.bookingChangeDecision.create({
          data: {
            requestId: id,
            decision: d.decision,
            replacementBookingId,
            actorId: ctx.access.userId,
            reason: d.reason,
            auditId: event.id,
          },
        });
        return { status: 200, reference: id };
      },
    });
    return { requestId: result.reference! };
  }
}
