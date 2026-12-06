import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import {
  AccessContext,
  lockIdentity,
  Sessions,
} from "../identity/session.service";
import { audit } from "../platform/audit";
import { Commands } from "../platform/commands";
import { Database, databaseTime } from "../platform/database";
import { failure } from "../platform/http";
import { FinanceQuery } from "./finance.dto";
import { FinanceContext } from "./ledger";
import { ReceiptNamespaceDto } from "./integrity.dto";
@Injectable()
export class ReceiptNamespaceService {
  constructor(
    private readonly db: Database,
    private readonly commands: Commands,
    private readonly sessions: Sessions,
  ) {}
  list(access: AccessContext, q: FinanceQuery) {
    return this.db.command(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      await this.sessions.authorize(tx, access, ["receipt.configure"]);
      if (q.clientId || q.overdue) throw failure(400, "INVALID_INPUT");
      if (
        q.after &&
        !(await tx.receiptNamespace.findUnique({
          where: { id: q.after.toLowerCase() },
        }))
      )
        throw failure(400, "INVALID_FINANCE_CURSOR");
      const rows = await tx.receiptNamespace.findMany({
        where: q.after ? { id: { gt: q.after.toLowerCase() } } : {},
        orderBy: { id: "asc" },
        take: (q.limit ?? 50) + 1,
        select: {
          id: true,
          code: true,
          label: true,
          method: true,
          createdAt: true,
          disabledAt: true,
        },
      });
      return {
        items: rows.slice(0, q.limit ?? 50),
        nextCursor:
          rows.length > (q.limit ?? 50) ? rows[(q.limit ?? 50) - 1].id : null,
      };
    });
  }
  async create(ctx: FinanceContext, dto: ReceiptNamespaceDto) {
    const result = await this.commands.run({
      ...ctx,
      action: "receipt.configure",
      operation: "receipt.namespace-create",
      args: [dto.code, dto.label, dto.method, dto.identityVerified],
      write: async (tx) => {
        const id = randomUUID();
        const event = await audit(tx, {
          actorId: ctx.access.userId,
          action: "RECEIPT_NAMESPACE_CREATED",
          targetType: "RECEIPT_NAMESPACE",
          targetId: id,
          requestId: ctx.requestId,
          redactedDetails: {
            code: dto.code,
            method: dto.method,
            normalization: "EXACT",
            identityVerified: true,
          },
        });
        await tx.receiptNamespace
          .create({
            data: {
              id,
              code: dto.code,
              label: dto.label,
              method: dto.method,
              actorId: ctx.access.userId,
              auditId: event.id,
            },
          })
          .catch((error) => {
            if (
              error instanceof Prisma.PrismaClientKnownRequestError &&
              error.code === "P2002"
            )
              throw failure(409, "RECEIPT_NAMESPACE_EXISTS");
            throw error;
          });
        return { status: 201, reference: id };
      },
    });
    return { id: result.reference! };
  }
  async disable(ctx: FinanceContext, id: string, reason: string) {
    await this.commands.run({
      ...ctx,
      action: "receipt.configure",
      operation: "receipt.namespace-disable",
      args: [id, reason],
      write: async (tx) => {
        await tx.$queryRaw`SELECT id FROM receipt_namespace WHERE id=${id}::uuid FOR NO KEY UPDATE`;
        await this.sessions.authorize(tx, ctx.access, ["receipt.configure"]);
        const row = await tx.receiptNamespace.findUnique({ where: { id } });
        if (!row) throw failure(404, "RECEIPT_NAMESPACE_NOT_FOUND");
        if (row.disabledAt) throw failure(409, "RECEIPT_NAMESPACE_DISABLED");
        await tx.receiptNamespace.update({
          where: { id },
          data: { disabledAt: await databaseTime(tx) },
        });
        await audit(tx, {
          actorId: ctx.access.userId,
          action: "RECEIPT_NAMESPACE_DISABLED",
          targetType: "RECEIPT_NAMESPACE",
          targetId: id,
          requestId: ctx.requestId,
          reason,
        });
        return { status: 204 };
      },
    });
  }
}
