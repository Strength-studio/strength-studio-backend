import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  AccessContext,
  lockIdentity,
  Sessions,
} from "../identity/session.service";
import { Database, Transaction } from "../platform/database";
import { Commands } from "../platform/commands";
import { audit } from "../platform/audit";
import { failure } from "../platform/http";
import {
  AccountRequestPageQuery,
  AcknowledgeAccountDeletionDto,
} from "./account-request.dto";
const fields = {
  id: true,
  createdAt: true,
  userId: true,
  acknowledgement: { select: { createdAt: true } },
} as const;
function view(r: {
  id: string;
  createdAt: Date;
  acknowledgement: { createdAt: Date } | null;
}) {
  return {
    id: r.id,
    createdAt: r.createdAt,
    status: r.acknowledgement ? "ACKNOWLEDGED" : "REQUESTED",
    acknowledgedAt: r.acknowledgement?.createdAt ?? null,
  };
}
@Injectable()
export class AccountRequests {
  constructor(
    private readonly db: Database,
    private readonly sessions: Sessions,
    private readonly commands: Commands,
  ) {}
  private async own(tx: Database | Transaction, access: AccessContext) {
    const { user } = await this.sessions.authorize(tx, access, [
      "account.self",
    ]);
    if (!["CLIENT", "COACH"].includes(user.role))
      throw failure(403, "FORBIDDEN");
  }
  async status(access: AccessContext) {
    return this.db.$transaction(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      await this.own(tx, access);
      const r = await tx.accountDeletionRequest.findUnique({
        where: { userId: access.userId },
        select: fields,
      });
      return {
        request: r ? view(r) : null,
        processingEnabled: false,
        retentionPolicyConfigured: false,
      };
    });
  }
  async request(
    access: AccessContext,
    key: string | undefined,
    requestId: string,
  ) {
    const result = await this.commands.run({
      access,
      action: "account.self",
      operation: "account.deletion-request",
      targetUser: access.userId,
      key,
      args: [true],
      scope: (tx) => this.own(tx, access),
      write: async (tx) => {
        const prior = await tx.accountDeletionRequest.findUnique({
          where: { userId: access.userId },
          select: { id: true },
        });
        if (prior) return { status: 202, reference: prior.id };
        const id = randomUUID(),
          event = await audit(tx, {
            actorId: access.userId,
            action: "ACCOUNT_DELETION_REQUESTED",
            targetType: "ACCOUNT_DELETION_REQUEST",
            targetId: id,
            requestId,
            redactedDetails: { status: "REQUESTED", processingEnabled: false },
          });
        await tx.accountDeletionRequest.create({
          data: { id, userId: access.userId, auditId: event.id },
        });
        return { status: 202, reference: id };
      },
    });
    return { requestId: result.reference! };
  }
  async list(access: AccessContext, q: AccountRequestPageQuery) {
    return this.db.$transaction(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      await this.sessions.authorize(tx, access, ["user.manage"]);
      if (
        q.after &&
        !(await tx.accountDeletionRequest.findUnique({
          where: { id: q.after },
          select: { id: true },
        }))
      )
        throw failure(400, "INVALID_ACCOUNT_REQUEST_CURSOR");
      const rows = await tx.accountDeletionRequest.findMany({
        select: {
          ...fields,
          user: {
            select: {
              normalizedEmail: true,
              role: true,
              client: { select: { displayName: true } },
              coach: { select: { displayName: true } },
            },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: q.limit + 1,
        ...(q.after ? { cursor: { id: q.after }, skip: 1 } : {}),
      });
      const items = rows
        .slice(0, q.limit)
        .map((r) => ({
          ...view(r),
          userId: r.userId,
          email: r.user.normalizedEmail,
          role: r.user.role,
          displayName:
            r.user.client?.displayName ?? r.user.coach?.displayName ?? null,
        }));
      return {
        items,
        nextCursor: rows.length > q.limit ? items.at(-1)!.id : null,
        processingEnabled: false,
      };
    });
  }
  async acknowledge(
    access: AccessContext,
    key: string | undefined,
    requestId: string,
    id: string,
    dto: AcknowledgeAccountDeletionDto,
  ) {
    await this.sessions.authorize(this.db, access, ["user.manage"]);
    const target = await this.db.accountDeletionRequest.findUnique({
      where: { id },
      select: { userId: true },
    });
    if (!target) throw failure(404, "ACCOUNT_REQUEST_NOT_FOUND");
    const result = await this.commands.run({
      access,
      action: "user.manage",
      operation: "account.deletion-acknowledge",
      targetUser: target.userId,
      key,
      args: [id, dto.reason],
      write: async (tx) => {
        // Commands locks the requesting user exclusively, serializing acknowledgements without UPDATE privileges on immutable records.
        if (
          await tx.accountDeletionAcknowledgement.findUnique({
            where: { requestId: id },
          })
        )
          throw failure(409, "ACCOUNT_REQUEST_ALREADY_ACKNOWLEDGED");
        const event = await audit(tx, {
          actorId: access.userId,
          action: "ACCOUNT_DELETION_ACKNOWLEDGED",
          targetType: "ACCOUNT_DELETION_REQUEST",
          targetId: id,
          requestId,
          reason: dto.reason,
          redactedDetails: { status: "ACKNOWLEDGED", processingEnabled: false },
        });
        await tx.accountDeletionAcknowledgement.create({
          data: {
            requestId: id,
            actorId: access.userId,
            auditId: event.id,
            reason: dto.reason,
          },
        });
        return { status: 200, reference: id };
      },
    });
    return { requestId: result.reference! };
  }
}
