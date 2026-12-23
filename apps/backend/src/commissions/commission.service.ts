import { Injectable } from "@nestjs/common";
import { AuditAction, AuditTarget, Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import {
  AccessContext,
  lockIdentity,
  Sessions,
} from "../identity/session.service";
import { audit } from "../platform/audit";
import { Commands } from "../platform/commands";
import { Database, Transaction } from "../platform/database";
import { failure } from "../platform/http";
import {
  AdminCommissionPageQuery,
  AssignCommissionDto,
  CommissionCommandResult,
  CommissionDetailView,
  CommissionPageQuery,
  CommissionPageView,
  RecordCommissionPaymentDto,
  ReviseCommissionDto,
  ReverseCommissionPaymentDto,
  VerifiedCommissionAttendanceQuery,
  VerifiedCommissionAttendancePage,
} from "./commission.dto";
@Injectable()
export class Commissions {
  constructor(
    private readonly db: Database,
    private readonly commands: Commands,
    private readonly sessions: Sessions,
  ) {}
  async read(
    access: AccessContext,
    own: boolean,
    query: AdminCommissionPageQuery | CommissionPageQuery,
    id?: string,
  ): Promise<CommissionPageView | CommissionDetailView> {
    try {
      return await this.db.$transaction(async (tx) => {
        await lockIdentity(tx, access.userId, access.sessionId);
        await this.sessions.authorize(tx, access, [
          own ? "commission.own.read" : "commission.read",
        ]);
        const coachId = own
          ? access.userId
          : "coachId" in query
            ? query.coachId
            : null;
        const [row] = await tx.$queryRaw<
          { value: CommissionPageView | CommissionDetailView | null }[]
        >`SELECT public.studio_commission_read(${access.userId}::uuid,${coachId ?? null}::uuid,${id ?? null}::uuid,${query.limit}::integer,${query.after ?? null}::uuid) AS value`;
        if (!row.value) throw failure(404, "COMMISSION_NOT_FOUND");
        return row.value;
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === "P2010" &&
        e.meta?.code === "22023"
      )
        throw failure(400, "INVALID_COMMISSION_CURSOR");
      throw e;
    }
  }
  async verifiedAttendance(
    access: AccessContext,
    q: VerifiedCommissionAttendanceQuery,
  ): Promise<VerifiedCommissionAttendancePage> {
    return this.db.$transaction(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      await this.sessions.authorize(tx, access, ["commission.read"]);
      const where: Prisma.AttendanceVerificationWhereInput = {
        revision: {
          outcome: { in: ["ATTENDED", "COMPLETED"] },
          participant: { sessionAttendance: { servedCoachId: q.coachId } },
        },
        OR: [
          { currentFor: { isNot: null } },
          {
            policyRef: { not: "ABP-v1" },
            booking: { currentVerificationId: null },
          },
        ],
      };
      if (
        q.after &&
        !(await tx.attendanceVerification.findFirst({
          where: { ...where, id: q.after },
          select: { id: true },
        }))
      )
        throw failure(400, "INVALID_COMMISSION_CURSOR");
      const rows = await tx.attendanceVerification.findMany({
        where,
        orderBy: [{ verifiedAt: "desc" }, { id: "desc" }],
        take: q.limit + 1,
        ...(q.after ? { cursor: { id: q.after }, skip: 1 } : {}),
        select: {
          id: true,
          bookingId: true,
          verifiedAt: true,
          revision: {
            select: {
              outcome: true,
              details: true,
              participant: {
                select: {
                  sessionAttendance: {
                    select: {
                      scheduledSessionId: true,
                      servedCoachId: true,
                      servedStartsAt: true,
                      servedEndsAt: true,
                    },
                  },
                },
              },
            },
          },
        },
      });
      const items = rows.slice(0, q.limit).map((v) => {
        const s = v.revision.participant.sessionAttendance,
          d = v.revision.details as {
            actualStart?: unknown;
            actualEnd?: unknown;
          } | null;
        return {
          id: v.id,
          bookingId: v.bookingId,
          sessionId: s.scheduledSessionId,
          servedCoachId: s.servedCoachId,
          verifiedAt: v.verifiedAt.toISOString(),
          outcome: v.revision.outcome,
          servedStartsAt: s.servedStartsAt.toISOString(),
          servedEndsAt: s.servedEndsAt?.toISOString() ?? null,
          actualStart:
            typeof d?.actualStart === "string" ? d.actualStart : null,
          actualEnd: typeof d?.actualEnd === "string" ? d.actualEnd : null,
        };
      });
      return {
        items,
        nextCursor: rows.length > q.limit ? items.at(-1)!.id : null,
        unit: "VERIFIED_PARTICIPANT_ATTENDANCE",
        automaticCommission: false,
      };
    });
  }
  async events(
    access: AccessContext,
    own: boolean,
    id: string,
    kind: "payments" | "history",
    q: CommissionPageQuery,
  ) {
    try {
      return await this.db.$transaction(async (tx) => {
        await lockIdentity(tx, access.userId, access.sessionId);
        await this.sessions.authorize(tx, access, [
          own ? "commission.own.read" : "commission.read",
        ]);
        const [r] = await tx.$queryRaw<
          { value: unknown }[]
        >`SELECT public.studio_commission_events(${access.userId}::uuid,${id}::uuid,${kind},${q.limit}::integer,${q.after ?? null}::uuid) AS value`;
        if (!r.value) throw failure(404, "COMMISSION_NOT_FOUND");
        return r.value;
      });
    } catch (e) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError &&
        e.code === "P2010" &&
        e.meta?.code === "22023"
      )
        throw failure(400, "INVALID_COMMISSION_CURSOR");
      throw e;
    }
  }
  async write(
    access: AccessContext,
    requestId: string,
    key: string | undefined,
    operation: "assign" | "revise" | "pay" | "reverse",
    dto:
      | AssignCommissionDto
      | ReviseCommissionDto
      | RecordCommissionPaymentDto
      | ReverseCommissionPaymentDto,
    id?: string,
    paymentId?: string,
  ): Promise<CommissionCommandResult> {
    const distributionId = id ?? randomUUID(),
      recordId = randomUUID();
    if ("periodStart" in dto && dto.periodEnd < dto.periodStart)
      throw failure(400, "INVALID_COMMISSION_PERIOD");
    const expectedRevision =
      "expectedRevision" in dto ? dto.expectedRevision : 0;
    const { reason, ...fields } = dto;
    const actions = {
      assign: AuditAction.COMMISSION_ASSIGNED,
      revise: AuditAction.COMMISSION_REVISED,
      pay: AuditAction.COMMISSION_PAYMENT_RECORDED,
      reverse: AuditAction.COMMISSION_PAYMENT_REVERSED,
    };
    const result = await this.commands.run({
      access,
      action: "commission.read",
      operation: "commission." + operation,
      key,
      args: [...(id ? [id] : []), ...(paymentId ? [paymentId] : []), dto],
      ...("coachId" in dto ? { targetUser: dto.coachId } : {}),
      scope: async (tx) => {
        if (id) {
          const [r] = await tx.$queryRaw<
            { present: boolean }[]
          >`SELECT public.studio_commission_read(${access.userId}::uuid,NULL,${id}::uuid,1,NULL) IS NOT NULL AS present`;
          if (!r.present) throw failure(404, "COMMISSION_NOT_FOUND");
        }
      },
      write: async (tx: Transaction) => {
        const event = await audit(tx, {
          actorId: access.userId,
          requestId,
          action: actions[operation],
          targetType: AuditTarget.COMMISSION_DISTRIBUTION,
          targetId: distributionId,
          reason,
          redactedDetails: { operation, recordId },
        });
        const payload = JSON.stringify({
          ...fields,
          ...(paymentId ? { paymentId } : {}),
        });
        const [r] = await tx.$queryRaw<
          { result: string }[]
        >`SELECT public.studio_commission_write(${access.userId}::uuid,${operation},${distributionId}::uuid,${expectedRevision}::integer,${payload}::jsonb,${event.id}::uuid,${recordId}::uuid) AS result`;
        if (r.result !== "OK")
          throw failure(
            r.result.includes("NOT_FOUND")
              ? 404
              : r.result === "INVALID_INPUT"
                ? 400
                : 409,
            r.result,
          );
        return {
          status: 201,
          reference: JSON.stringify({ distributionId, recordId }),
        };
      },
    });
    return JSON.parse(result.reference!) as CommissionCommandResult;
  }
}
