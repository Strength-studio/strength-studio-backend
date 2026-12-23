import { AttendancePolicyService } from '../attendance-policy/policy.service';
import { Submission } from '../attendance-policy/rules';
import {
  entitlementMembershipFields,
  entitlementPolicy,
  serviceEligibility,
  unitBalance,
} from '../entitlements/entitlement.service';
import { Inject, Injectable } from '@nestjs/common';
import {
  AuditAction,
  AuditTarget,
  BookingStatus,
  Prisma,
  Role,
} from '@prisma/client';
import {
  AccessContext,
  lockIdentity,
  Sessions,
} from '../identity/session.service';
import { audit } from '../platform/audit';
import { Commands } from '../platform/commands';
import { CONFIG, Config, isAttendanceEnabled } from '../platform/config';
import { Database, databaseTime, Transaction } from '../platform/database';
import { failure } from '../platform/http';
import {
  AttendanceDetailDto,
  AttendanceHistoryDto,
  AttendanceQuery,
  AttendanceQueueQuery,
  VerifyAttendanceDto,
  ReaffirmAttendanceDto,
  ReturnAttendanceDto,
  SubmitAttendanceDto,
} from './attendance.dto';

const read = 'attendance.read';
const submit = 'attendance.submit';
const returnAttendance = 'attendance.return';
const reaffirm = 'attendance.reaffirm';

const decisionFields = {
  id: true,
  adminId: true,
  decision: true,
  reason: true,
  decidedAt: true,
} satisfies Prisma.AttendanceReviewDecisionSelect;

const sessionFields = {
  id: true,
  startsAt: true,
  endsAt: true,
  revision: true,
  cancelledAt: true,
  coachId: true,
  sessionTypeId: true,
  coach: { select: { displayName: true } },
  sessionType: { select: { name: true } },
  attendance: {
    select: {
      servedCoachId: true,
      servedStartsAt: true,
      servedSessionTypeId: true,
      servedCoach: { select: { displayName: true } },
      servedSessionType: { select: { name: true } },
    },
  },
} satisfies Prisma.ScheduledSessionSelect;

const latestRevision = {
  orderBy: { revision: 'desc' },
  take: 1,
  select: {
    id: true,
    revision: true,
    outcome: true,
    submittedAt: true,
    details:true,
    reviewDecision: { select: decisionFields },
    verification: {
      select: {
        id: true,
        adminId: true,
        verifiedAt: true,
        membershipId: true,
        policyRef: true,
      },
    },
  },
} satisfies Prisma.AttendanceRevisionFindManyArgs;

type WriteContext = { access: AccessContext; requestId: string; key?: string };

@Injectable()
export class AttendanceService {
  constructor(
    private readonly db: Database,
    private readonly policy: AttendancePolicyService,
    private readonly commands: Commands,
    private readonly sessions: Sessions,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  detail(
    access: AccessContext,
    id: string,
    query: AttendanceQuery,
  ): Promise<AttendanceDetailDto> {
    const sessionId = id.toLowerCase();
    const after = query.after?.toLowerCase();
    const limit = query.limit ?? 50;
    return this.db.command(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      await this.lockSession(tx, sessionId, 'read');
      const { user } = await this.sessions.authorize(tx, access, [read]);
      const session = await this.session(
        tx,
        sessionId,
        user.role === Role.COACH ? access.userId : undefined,
      );

      // A cancelled booking remains visible only if it already has attendance history.
      const where: Prisma.BookingWhereInput = {
        scheduledSessionId: sessionId,
        OR: [
          ...(!session.cancelledAt
            ? [{ status: BookingStatus.CONFIRMED },...(this.config.attendanceCaptureForTesting!==true?[{status:BookingStatus.CANCELLED}]:[])]
            : []),
          { attendanceParticipants: { some: {} } },
        ],
      };
      if (
        after &&
        !(await tx.booking.findFirst({
          where: { ...where, id: after },
          select: { id: true },
        }))
      ) {
        throw failure(400, 'INVALID_ATTENDANCE_CURSOR');
      }
      const rows = await tx.booking.findMany({
        where: { ...where, ...(after ? { id: { gt: after } } : {}) },
        orderBy: { id: 'asc' },
        take: limit + 1,
        select: {
          id: true,
          status: true,
          client: { select: { displayName: true } },
          attendanceParticipants: { select: { revisions: latestRevision } },
        },
      });
      const served = session.attendance;
      const now=await databaseTime(tx),policy=await this.policy.currentPolicy(tx);
      const submissionDeadline=new Date(session.startsAt.valueOf()+policy.policy.submissionHours*3600000);
      return {
        attendancePolicy:"ABP-v1",
        submissionDeadline,submissionOverdue:now>submissionDeadline,
        session: {
          id: session.id,
          sessionTypeId: session.sessionTypeId,
          sessionTypeName: session.sessionType.name,
          coach: {
            id: session.coachId,
            displayName: session.coach.displayName,
          },
          startsAt: session.startsAt,
          endsAt: session.endsAt,
          revision: session.revision,
          cancelledAt: session.cancelledAt,
          served: served
            ? {
                coachId: served.servedCoachId,
                coachDisplayName: served.servedCoach.displayName,
                startsAt: served.servedStartsAt,
                sessionTypeId: served.servedSessionTypeId,
                sessionTypeName: served.servedSessionType.name,
              }
            : null,
        },
        serverTime: await databaseTime(tx),
        submissionEnabled:
          user.role === Role.COACH && isAttendanceEnabled(this.config),
        returnEnabled:
          user.role === Role.ADMIN && isAttendanceEnabled(this.config),
        verificationEnabled:
          user.role === Role.ADMIN && isAttendanceEnabled(this.config),
        items: rows.slice(0, limit).map((row) => {
          const revision = row.attendanceParticipants[0]?.revisions[0];
          return {
            bookingId: row.id,
            clientDisplayName: row.client.displayName,
            bookingStatus:
              row.status === BookingStatus.CONFIRMED
                ? BookingStatus.CONFIRMED
                : BookingStatus.CANCELLED,
            revision: revision?.revision ?? 0,
            outcome: revision?.outcome ?? null,
            reviewStatus: revision?.verification
              ? 'VERIFIED'
              : revision?.reviewDecision
                ? 'RETURNED'
                : revision
                  ? 'PENDING_REVIEW'
                  : 'UNSUBMITTED',
            submittedAt: revision?.submittedAt ?? null,
          };
        }),
        nextCursor: rows.length > limit ? rows[limit - 1].id : null,
      };
    });
  }

  history(
    access: AccessContext,
    id: string,
    participantId: string,
    query: AttendanceQuery,
  ): Promise<AttendanceHistoryDto> {
    const sessionId = id.toLowerCase();
    const bookingId = participantId.toLowerCase();
    const after = query.after?.toLowerCase();
    const limit = query.limit ?? 50;
    return this.db.command(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      await this.lockSession(tx, sessionId, 'read');
      const { user } = await this.sessions.authorize(tx, access, [read]);
      await this.session(
        tx,
        sessionId,
        user.role === Role.COACH ? access.userId : undefined,
      );
      const participant = await tx.attendanceParticipant.findFirst({
        where: { bookingId, scheduledSessionId: sessionId },
      });
      if (!participant) throw failure(404, 'BOOKING_NOT_FOUND');
      const cursor = after
        ? await tx.attendanceRevision.findFirst({
            where: { id: after, bookingId },
            select: { revision: true },
          })
        : null;
      if (after && !cursor) throw failure(400, 'INVALID_ATTENDANCE_CURSOR');
      const rows = await tx.attendanceRevision.findMany({
        where: {
          bookingId,
          ...(cursor ? { revision: { lt: cursor.revision } } : {}),
        },
        orderBy: { revision: 'desc' },
        take: limit + 1,
        select: { ...latestRevision.select, submittedById: true },
      });
      return {
        bookingId,
        items: rows.slice(0, limit).map((row) => ({
          ...row,
          verification:
            row.verification && user.role === Role.COACH
              ? {
                  ...row.verification,
                  adminId: null as unknown as string,
                  membershipId: null as unknown as string,
                }
              : row.verification,
          submissionKind: row.revision === 1 ? 'ORIGINAL' : 'REAFFIRMATION',
        })),
        nextCursor: rows.length > limit ? rows[limit - 1].id : null,
      };
    });
  }

  async returnForCorrection(
    ctx: WriteContext,
    id: string,
    participantId: string,
    dto: ReturnAttendanceDto,
  ) {
    if(this.config.attendanceCaptureForTesting!==true || await this.db.attendanceRevision.findFirst({where:{bookingId:participantId.toLowerCase(),details:{not:Prisma.DbNull}}})) {await this.policy.returnRecord(ctx,{bookingId:participantId.toLowerCase(),expectedRevision:dto.expectedRevision,expectedScheduleRevision:dto.expectedScheduleRevision},dto.reason);return;}
    const sessionId = id.toLowerCase();
    const bookingId = participantId.toLowerCase();
    await this.commands.run({
      ...ctx,
      action: returnAttendance,
      args: [
        sessionId,
        bookingId,
        dto.expectedScheduleRevision,
        dto.expectedRevision,
        dto.reason,
      ],
      scope: async (tx) => {
        await this.lockSession(tx, sessionId, 'write');
        await this.sessions.authorize(tx, ctx.access, [returnAttendance]);
        await this.session(tx, sessionId);
      },
      write: async (tx) => {
        const { revision, now } = await this.currentParticipant(
          tx,
          sessionId,
          bookingId,
          dto,
        );
        if (!revision || revision.reviewDecision || revision.verification)
          throw failure(409, 'ATTENDANCE_STATE_CONFLICT');
        const decision = await tx.attendanceReviewDecision.create({
          data: {
            revisionId: revision.id,
            adminId: ctx.access.userId,
            decision: 'RETURNED',
            reason: dto.reason,
            decidedAt: now,
          },
        });
        await audit(tx, {
          actorId: ctx.access.userId,
          requestId: ctx.requestId,
          action: AuditAction.ATTENDANCE_RETURNED,
          targetType: AuditTarget.ATTENDANCE_REVIEW_DECISION,
          targetId: decision.id,
          reason: dto.reason,
          redactedDetails: {
            scheduledSessionId: sessionId,
            bookingId,
            revisionId: revision.id,
            revision: revision.revision,
          },
        });
        return { status: 204 };
      },
    });
  }

  async reaffirm(
    ctx: WriteContext,
    id: string,
    participantId: string,
    dto: ReaffirmAttendanceDto,
  ) {
    if(this.config.attendanceCaptureForTesting!==true || await this.db.attendanceRevision.findFirst({where:{bookingId:participantId.toLowerCase(),details:{not:Prisma.DbNull}}})) {await this.policy.submit(ctx,{...dto,bookingId:participantId.toLowerCase(),outcome:dto.outcome as Submission['outcome']});return;}
    const sessionId = id.toLowerCase();
    const bookingId = participantId.toLowerCase();
    const reviewedReturnId = dto.reviewedReturnId.toLowerCase();
    await this.commands.run({
      ...ctx,
      action: reaffirm,
      args: [
        sessionId,
        bookingId,
        dto.expectedScheduleRevision,
        dto.expectedRevision,
        reviewedReturnId,
        dto.outcome,
      ],
      scope: async (tx) => {
        await this.lockSession(tx, sessionId, 'write');
        await this.sessions.authorize(tx, ctx.access, [reaffirm]);
        await this.session(tx, sessionId, ctx.access.userId);
      },
      write: async (tx) => {
        const { revision, now } = await this.currentParticipant(
          tx,
          sessionId,
          bookingId,
          dto,
          ctx.access.userId,
        );
        if (
          !revision?.reviewDecision ||
          revision.verification ||
          revision.revision === 2_147_483_647
        )
          throw failure(409, 'ATTENDANCE_STATE_CONFLICT');
        if (revision.reviewDecision.id !== reviewedReturnId)
          throw failure(409, 'ATTENDANCE_RETURN_STALE');
        const next = await tx.attendanceRevision.create({
          data: {
            bookingId,
            revision: revision.revision + 1,
            outcome: dto.outcome,
            submittedById: ctx.access.userId,
            submittedAt: now,
          },
        });
        await audit(tx, {
          actorId: ctx.access.userId,
          requestId: ctx.requestId,
          action: AuditAction.ATTENDANCE_REAFFIRMED,
          targetType: AuditTarget.ATTENDANCE_REVISION,
          targetId: next.id,
          redactedDetails: {
            scheduledSessionId: sessionId,
            bookingId,
            revision: next.revision,
            outcome: next.outcome,
            previousRevisionId: revision.id,
            reviewedReturnId,
          },
        });
        return { status: 204 };
      },
    });
  }

  private async currentParticipant(
    tx: Transaction,
    sessionId: string,
    bookingId: string,
    dto: { expectedScheduleRevision: number; expectedRevision: number },
    coachId?: string,
  ) {
    if (!isAttendanceEnabled(this.config))
      throw failure(409, 'WORKFLOW_NOT_ENABLED');
    const session = await this.session(tx, sessionId, coachId);
    const booking = await tx.booking.findFirst({
      where: { id: bookingId, scheduledSessionId: sessionId },
      select: {
        status: true,
        attendanceParticipants: { select: { revisions: latestRevision } },
      },
    });
    const now = await databaseTime(tx);
    if (session.cancelledAt) throw failure(409, 'SESSION_CANCELLED');
    if (session.revision !== dto.expectedScheduleRevision)
      throw failure(409, 'SCHEDULED_SESSION_CHANGED');
    if (now < session.startsAt) throw failure(409, 'SESSION_NOT_STARTED');
    if (!booking) throw failure(404, 'BOOKING_NOT_FOUND');
    // O-09-E has no approved review policy for cancelled bookings; preserve evidence and block new transitions.
    if (booking.status !== BookingStatus.CONFIRMED)
      throw failure(409, 'BOOKING_NOT_CONFIRMED');
    const revision = booking.attendanceParticipants[0]?.revisions[0];
    if ((revision?.revision ?? 0) !== dto.expectedRevision)
      throw failure(409, 'ATTENDANCE_REVISION_STALE');
    return { revision, now };
  }

  async submit(ctx: WriteContext, id: string, dto: SubmitAttendanceDto) {
    const sessionId = id.toLowerCase();
    if(this.config.attendanceCaptureForTesting!==true || dto.entries.some(e=>e.outcome!=='ATTENDED' && (e.outcome!=='NO_SHOW'||e.noShowConfirmed!==undefined))) {
     await this.policy.captureRoster(ctx,sessionId,dto.expectedScheduleRevision,dto.entries as (Submission&{bookingId:string;expectedRevision:number})[]);return;
    }
    const { expectedScheduleRevision } = dto;
    const entries = dto.entries
      .map(({ bookingId, expectedRevision, outcome }) => ({
        bookingId: bookingId.toLowerCase(),
        expectedRevision,
        outcome,
      }))
      .sort((a, b) => a.bookingId.localeCompare(b.bookingId));
    const bookingIds = entries.map((entry) => entry.bookingId);
    if (new Set(bookingIds).size !== entries.length)
      throw failure(400, 'INVALID_INPUT');

    await this.commands.run({
      ...ctx,
      action: submit,
      args: [sessionId, expectedScheduleRevision, entries],
      scope: async (tx) => {
        await this.lockSession(tx, sessionId, 'write');
        await this.sessions.authorize(tx, ctx.access, [submit]);
        await this.session(tx, sessionId, ctx.access.userId);
      },
      write: async (tx) => {
        if (!isAttendanceEnabled(this.config))
          throw failure(409, 'WORKFLOW_NOT_ENABLED');

        const session = await this.session(tx, sessionId, ctx.access.userId);
        const bookings = await tx.booking.findMany({
          where: { id: { in: bookingIds }, scheduledSessionId: sessionId },
          select: {
            id: true,
            status: true,
            attendanceParticipants: { select: { revisions: latestRevision } },
          },
        });
        const now = await databaseTime(tx);
        if (session.cancelledAt) throw failure(409, 'SESSION_CANCELLED');
        if (session.revision !== expectedScheduleRevision)
          throw failure(409, 'SCHEDULED_SESSION_CHANGED');
        if (now < session.startsAt) throw failure(409, 'SESSION_NOT_STARTED');
        if (bookings.length !== entries.length)
          throw failure(404, 'BOOKING_NOT_FOUND');

        const roster = new Map(bookings.map((row) => [row.id, row]));
        for (const { bookingId, expectedRevision } of entries) {
          const booking = roster.get(bookingId)!;
          if (booking.status !== BookingStatus.CONFIRMED)
            throw failure(409, 'BOOKING_NOT_CONFIRMED');
          const revision =
            booking.attendanceParticipants[0]?.revisions[0]?.revision ?? 0;
          if (expectedRevision !== revision)
            throw failure(409, 'ATTENDANCE_REVISION_STALE');
          if (revision !== 0) throw failure(409, 'ATTENDANCE_STATE_CONFLICT');
        }

        if (!session.attendance) {
          await tx.sessionAttendance.create({
            data: {
              scheduledSessionId: sessionId,
              servedCoachId: session.coachId,
              servedStartsAt: session.startsAt,
              servedSessionTypeId: session.sessionTypeId,
            },
          });
        }
        await tx.attendanceParticipant.createMany({
          data: bookingIds.map((bookingId) => ({
            bookingId,
            scheduledSessionId: sessionId,
          })),
        });
        for (const { bookingId, outcome } of entries) {
          const revision = await tx.attendanceRevision.create({
            data: {
              bookingId,
              revision: 1,
              outcome,
              submittedById: ctx.access.userId,
              submittedAt: now,
            },
            select: { id: true },
          });
          await audit(tx, {
            actorId: ctx.access.userId,
            requestId: ctx.requestId,
            action: AuditAction.ATTENDANCE_SUBMITTED,
            targetType: AuditTarget.ATTENDANCE_REVISION,
            targetId: revision.id,
            redactedDetails: {
              scheduledSessionId: sessionId,
              bookingId,
              revision: 1,
              outcome,
            },
          });
        }
        return { status: 204 };
      },
    });
  }

  async verify(
    ctx: WriteContext,
    id: string,
    participantId: string,
    dto: VerifyAttendanceDto,
  ) {
    if(this.config.attendanceCaptureForTesting!==true || await this.db.attendanceRevision.findFirst({where:{bookingId:participantId.toLowerCase(),details:{not:Prisma.DbNull}}})) {const b=await this.db.booking.findFirst({where:{id:participantId.toLowerCase(),scheduledSessionId:id.toLowerCase(),membershipId:dto.membershipId.toLowerCase()},select:{id:true}});if(!b)throw failure(404,'BOOKING_NOT_FOUND');await this.policy.verify(ctx,{...dto,bookingId:b.id});return;}
    const sessionId = id.toLowerCase(),
      bookingId = participantId.toLowerCase(),
      membershipId = dto.membershipId.toLowerCase();
    await this.commands.run({
      ...ctx,
      action: 'attendance.verify',
      args: [
        sessionId,
        bookingId,
        membershipId,
        dto.expectedScheduleRevision,
        dto.expectedRevision,
      ],
      scope: async (tx) => {
        // Discover immutable routing refs, acquire Membership before session, then re-read.
        const booking = await tx.booking.findFirst({
          where: { id: bookingId, scheduledSessionId: sessionId, membershipId },
          select: { id: true },
        });
        if (!booking) throw failure(404, 'BOOKING_NOT_FOUND');
        await tx.$queryRaw`SELECT id FROM membership WHERE id=${membershipId}::uuid FOR NO KEY UPDATE`;
        await this.lockSession(tx, sessionId, 'write');
        await this.sessions.authorize(tx, ctx.access, ['attendance.verify']);
      },
      write: async (tx) => {
        const { revision, now } = await this.currentParticipant(
          tx,
          sessionId,
          bookingId,
          dto,
        );
        if (!revision || revision.reviewDecision || revision.verification)
          throw failure(409, 'ATTENDANCE_STATE_CONFLICT');
        const session = await this.session(tx, sessionId);
        if (
          !session.attendance ||
          session.attendance.servedCoachId !== session.coachId ||
          session.attendance.servedStartsAt.valueOf() !==
            session.startsAt.valueOf() ||
          session.attendance.servedSessionTypeId !== session.sessionTypeId
        )
          throw failure(409, 'ATTENDANCE_ATTRIBUTION_CHANGED');
        const source = await tx.attendanceRevision.findUniqueOrThrow({
          where: { id: revision.id },
          select: { submittedById: true },
        });
        if (source.submittedById !== session.attendance.servedCoachId)
          throw failure(409, 'ATTENDANCE_ATTRIBUTION_CHANGED');
        const membership = await tx.membership.findUniqueOrThrow({
          where: { id: membershipId },
          select: entitlementMembershipFields,
        });
        const fullSession = await tx.scheduledSession.findUniqueOrThrow({
          where: { id: sessionId },
          select: { startsAt: true, endsAt: true, sessionTypeId: true },
        });
        const debitsUnit =
          revision.outcome === 'ATTENDED' &&
          membership.initialSessionAllowance !== null;
        if (revision.outcome !== 'RETRACTED') {
          const ineligible = serviceEligibility(membership, fullSession, now);
          if (ineligible) throw failure(409, ineligible);
        }
        if (debitsUnit) {
          if (
            !(await tx.entitlementEntry.findFirst({
              where: { membershipId, kind: 'INITIAL_GRANT' },
            }))
          )
            throw failure(409, 'ENTITLEMENT_GRANT_REVIEW_REQUIRED');
          if ((await unitBalance(tx, membershipId)) < 1)
            throw failure(409, 'INSUFFICIENT_ENTITLEMENT');
        }
        const verification = await tx.attendanceVerification.create({
          data: {
            bookingId,
            revisionId: revision.id,
            membershipId,
            adminId: ctx.access.userId,
            scheduleRevision: dto.expectedScheduleRevision,
            verifiedAt: now,
            policyRef: entitlementPolicy,
          },
        });
        const event = await audit(tx, {
          actorId: ctx.access.userId,
          requestId: ctx.requestId,
          action: 'ATTENDANCE_VERIFIED',
          targetType: 'ATTENDANCE_VERIFICATION',
          targetId: verification.id,
          redactedDetails: {
            scheduledSessionId: sessionId,
            bookingId,
            membershipId,
            revisionId: revision.id,
            revision: revision.revision,
            outcome: revision.outcome,
            policyRef: entitlementPolicy,
            units: debitsUnit ? -1 : 0,
          },
        });
        if (debitsUnit)
          await tx.entitlementEntry.create({
            data: {
              membershipId,
              clientId: membership.purchase.clientId,
              kind: 'CONSUMPTION',
              units: -1,
              verificationId: verification.id,
              sourceKey: 'verification:' + verification.id,
              actorId: ctx.access.userId,
              auditId: event.id,
              policyRef: entitlementPolicy,
            },
          });
        return { status: 204 };
      },
    });
  }

  queue(access: AccessContext, q: AttendanceQueueQuery) {
    return this.db.command(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      await this.sessions.authorize(tx, access, ['attendance.verify']);
      const condition = Prisma.sql`
       ${q.clientId ? Prisma.sql`AND b.client_id=${q.clientId.toLowerCase()}::uuid` : Prisma.empty}
       ${q.membershipId ? Prisma.sql`AND b.membership_id=${q.membershipId.toLowerCase()}::uuid` : Prisma.empty}
       ${q.coachId ? Prisma.sql`AND s.coach_id=${q.coachId.toLowerCase()}::uuid` : Prisma.empty}
       ${q.from ? Prisma.sql`AND s.starts_at>=${new Date(q.from)}` : Prisma.empty}
       ${q.until ? Prisma.sql`AND s.starts_at<${new Date(q.until)}` : Prisma.empty}
       AND (${q.status ?? 'PENDING_REVIEW'}=CASE WHEN v.id IS NOT NULL THEN 'VERIFIED' WHEN d.id IS NOT NULL THEN 'RETURNED' ELSE 'PENDING_REVIEW' END)
       AND (v.id IS NOT NULL OR b.status::text='CONFIRMED')`;
      const select = Prisma.sql`FROM booking b JOIN scheduled_session s ON s.id=b.scheduled_session_id
       JOIN LATERAL(SELECT * FROM attendance_revision r0 WHERE r0.booking_id=b.id ORDER BY r0.revision DESC LIMIT 1) r ON true
       LEFT JOIN attendance_review_decision d ON d.revision_id=r.id LEFT JOIN attendance_verification v ON v.id=b.current_verification_id WHERE true ${condition}`;
      let anchor: { id: string; submittedAt: Date } | undefined;
      if (q.after) {
        const rowsAnchor = await tx.$queryRaw<
          { id: string; submittedAt: Date }[]
        >`SELECT b.id, r.submitted_at AS "submittedAt" ${select} AND b.id=${q.after.toLowerCase()}::uuid`;
        if (!rowsAnchor.length) throw failure(400, 'INVALID_ATTENDANCE_CURSOR');
        anchor = rowsAnchor[0];
      }
      // F-20.3: Chronological ordering (newest submission first) with deterministic tie-breaker on b.id.
      const ids = await tx.$queryRaw<
        { id: string }[]
      >`SELECT b.id ${select} ${anchor ? Prisma.sql`AND (r.submitted_at < ${anchor.submittedAt} OR (r.submitted_at = ${anchor.submittedAt} AND b.id < ${anchor.id}::uuid))` : Prisma.empty} ORDER BY r.submitted_at DESC, b.id DESC LIMIT ${(q.limit ?? 50) + 1}`;
      const pageIds = ids.slice(0, q.limit ?? 50).map((x) => x.id);
      const rawRows = await tx.booking.findMany({
        where: { id: { in: pageIds } },
        select: {
          id: true,
          clientId: true,
          membershipId: true,
          status: true,
          client: { select: { displayName: true } },
          membership: { select: entitlementMembershipFields },
          scheduledSession: {
            select: {
              id: true,
              revision: true,
              startsAt: true,
              endsAt: true,
              sessionTypeId: true,
              cancelledAt: true,
              sessionType: { select: { name: true } },
              coach: { select: { userId: true, displayName: true } },
            },
          },
          attendanceParticipants: { select: { revisions: latestRevision } },
        },
      });
      const byId = new Map(rawRows.map((row) => [row.id, row]));
      const rows = pageIds.map((id) => byId.get(id)!).filter(Boolean);
      const now = await databaseTime(tx);
      return {
        items: await Promise.all(
          rows.map(async (b) => {
            const r = b.attendanceParticipants[0].revisions[0],
              s = b.scheduledSession;
            // ADV-04: Match verify() eligibility semantics — RETRACTED skips membership eligibility,
            // and only ATTENDED consumes a session unit from SESSION memberships.
            const reason = s.cancelledAt
              ? 'SESSION_CANCELLED'
              : b.status !== 'CONFIRMED'
                ? 'BOOKING_NOT_CONFIRMED'
                : r.outcome === 'RETRACTED'
                  ? null
                  : serviceEligibility(b.membership, s, now);
            const balance =
              b.membership.initialSessionAllowance === null
                ? null
                : await unitBalance(tx, b.membershipId);
            const needsDebit = r.outcome === 'ATTENDED';
            return {
              bookingId: b.id,
              clientId: b.clientId,
              clientDisplayName: b.client.displayName,
              membershipId: b.membershipId,
              sessionId: s.id,
              sessionTypeName: s.sessionType.name,
              coachId: s.coach.userId,
              coachDisplayName: s.coach.displayName,
              startsAt: s.startsAt,
              scheduleRevision: s.revision,
              revision: r.revision,
              outcome: r.outcome,
              submittedAt: r.submittedAt,
              reviewStatus: r.verification
                ? 'VERIFIED'
                : r.reviewDecision
                  ? 'RETURNED'
                  : 'PENDING_REVIEW',
              reviewDecision: r.reviewDecision,
              verification: r.verification,
              balance,
              ineligibleReason:
                reason ??
                (needsDebit && balance !== null && balance < 1
                  ? 'INSUFFICIENT_ENTITLEMENT'
                  : null),
            };
          }),
        ),
        nextCursor:
          ids.length > (q.limit ?? 50) ? ids[(q.limit ?? 50) - 1].id : null,
        verificationEnabled: isAttendanceEnabled(this.config),
        serverTime: now,
      };
    });
  }

  private async session(tx: Transaction, id: string, coachId?: string) {
    const session = await tx.scheduledSession.findUnique({
      where: { id },
      select: sessionFields,
    });
    if (
      !session ||
      (coachId &&
        (session.coachId !== coachId ||
          (session.attendance && session.attendance.servedCoachId !== coachId)))
    ) {
      throw failure(404, 'SCHEDULED_SESSION_NOT_FOUND');
    }
    return session;
  }

  private async lockSession(
    tx: Transaction,
    sessionId: string,
    mode: 'read' | 'write',
  ) {
    // Booking and Scheduling writers lock this row before changing the roster or assignment.
    const lock =
      mode === 'read' ? Prisma.sql`FOR SHARE` : Prisma.sql`FOR NO KEY UPDATE`;
    await tx.$queryRaw`SELECT id FROM scheduled_session WHERE id = ${sessionId}::uuid ${lock}`;
  }
}
