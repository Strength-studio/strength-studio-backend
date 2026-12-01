import { purchasePosition } from "./ledger";
import { Injectable } from "@nestjs/common";
import { Prisma, Role } from "@prisma/client";
import { randomUUID } from "node:crypto";
import {
  AccessContext,
  lockIdentity,
  Sessions,
} from "../identity/session.service";
import { audit } from "../platform/audit";
import { Commands } from "../platform/commands";
import { Database, databaseTime, Transaction } from "../platform/database";
import { failure } from "../platform/http";
import { dateOnly, riyadhDate } from "../platform/riyadh-calendar";
import { calendarDate } from "../memberships/state";
import { DueRevisionDto, FinanceQuery, ScheduleDto } from "./finance.dto";
export type InstallmentPosition = {
  id: string;
  sequence: number;
  original_due_on: Date;
  effective_due_on: Date;
  due_revision: number;
  scheduled_amount: Prisma.Decimal;
  obligation_amount: Prisma.Decimal;
  paid_amount: Prisma.Decimal;
  outstanding_amount: Prisma.Decimal;
};
export async function lockPurchase(tx: Transaction, id: string) {
  const [row] = await tx.$queryRaw<
    { locked: boolean }[]
  >`SELECT public.lock_purchase_for_activation(${id}::uuid) AS locked`;
  if (!row.locked) throw failure(404, "PURCHASE_NOT_FOUND");
}
export async function purchasePrice(tx: Transaction, id: string) {
  const p = await tx.purchase.findUnique({
    where: { id },
    select: {
      clientId: true,
      type: true,
      terms: true,
      client: { select: { displayName: true } },
    },
  });
  if (!p) throw failure(404, "PURCHASE_NOT_FOUND");
  const terms = p.terms as {
    price?: unknown;
    currency?: unknown;
    name?: string;
  };
  if (
    typeof terms.price !== "string" ||
    !/^(?:0|[1-9][0-9]{0,14})\.[0-9]{2}$/.test(terms.price) ||
    terms.currency !== "SAR"
  )
    throw failure(500, "INTERNAL_ERROR");
  return {
    ...p,
    amount: new Prisma.Decimal(terms.price),
    packageName: terms.name ?? "Purchase",
  };
}
@Injectable()
export class FinanceService {
  constructor(
    private readonly db: Database,
    private readonly commands: Commands,
    private readonly sessions: Sessions,
  ) {}
  async authorize(tx: Transaction, access: AccessContext, id?: string) {
    await this.sessions.authorize(tx, access, ["finance.read"]);
    const user = await tx.user.findUniqueOrThrow({
      where: { id: access.userId },
      select: { role: true },
    });
    if (
      id &&
      !(await tx.purchase.findFirst({
        where: {
          id,
          ...(user.role === Role.CLIENT ? { clientId: access.userId } : {}),
        },
        select: { id: true },
      }))
    )
      throw failure(404, "PURCHASE_NOT_FOUND");
    return user;
  }
  async projection(
    tx: Transaction,
    id: string,
    today: string,
    internal = false,
    details = true,
  ) {
    const source = await tx.purchase.findUniqueOrThrow({
      where: { id },
      select: {
        clientId: true,
        terms: true,
        client: { select: { displayName: true } },
      },
    });
    const frozen = source.terms as {
      price?: unknown;
      currency?: unknown;
      name?: unknown;
    };
    if (
      typeof frozen?.price !== "string" ||
      !/^(?:0|[1-9][0-9]{0,14})\.[0-9]{2}$/.test(frozen.price) ||
      frozen.currency !== "SAR"
    )
      return {
        id,
        clientId: source.clientId,
        clientDisplayName: source.client.displayName,
        packageName:
          typeof frozen?.name === "string"
            ? frozen.name
            : "Purchase requiring review",
        currency: "SAR" as const,
        originalAmount: null,
        obligationAmount: null,
        settledAmount: null,
        outstandingAmount: null,
        overdueAmount: null,
        planId: null,
        installments: [],
        requiresReview: true,
      };
    const p = await purchasePrice(tx, id);
    const position = await purchasePosition(tx, id),
      settled = position.settled_amount;
    const [plan, positions] = await Promise.all([
      tx.installmentPlan.findUnique({
        where: { purchaseId: id },
        select: { id: true },
      }),
      tx.$queryRaw<
        InstallmentPosition[]
      >`SELECT * FROM installment_position WHERE purchase_id=${id}::uuid ORDER BY sequence`,
    ]);
    const installments = await Promise.all(
      (details ? positions : []).map(async (i) => ({
        id: i.id,
        sequence: i.sequence,
        originalDueOn: dateOnly(i.original_due_on),
        effectiveDueOn: dateOnly(i.effective_due_on),
        dueRevision: i.due_revision,
        scheduledAmount: i.scheduled_amount.toFixed(2),
        obligationAmount: i.obligation_amount.toFixed(2),
        paidAmount: i.paid_amount.toFixed(2),
        outstandingAmount: i.outstanding_amount.toFixed(2),
        status: i.outstanding_amount.isZero()
          ? "SETTLED"
          : dateOnly(i.effective_due_on) < today
            ? "OVERDUE"
            : i.paid_amount.gt(0)
              ? "PARTIALLY_PAID"
              : "DUE",
        dueHistory: (
          await tx.installmentDueRevision.findMany({
            where: { installmentId: i.id },
            orderBy: { revision: "desc" },
            take: 5,
            select: {
              id: true,
              revision: true,
              dueOn: true,
              createdAt: true,
              ...(internal ? { reason: true, actorId: true } : {}),
            },
          })
        ).map((r) => ({ ...r, dueOn: dateOnly(r.dueOn) })),
      })),
    );
    const overdue = positions.reduce(
      (sum, i) =>
        dateOnly(i.effective_due_on) < today && i.outstanding_amount.gt(0)
          ? sum.plus(i.outstanding_amount)
          : sum,
      new Prisma.Decimal(0),
    );
    return {
      id,
      clientId: p.clientId,
      clientDisplayName: p.client.displayName,
      packageName: p.packageName,
      currency: "SAR" as const,
      originalAmount: p.amount.toFixed(2),
      obligationAmount: position.obligation_amount.toFixed(2),
      settledAmount: settled.toFixed(2),
      outstandingAmount: position.outstanding_amount.toFixed(2),
      overdueAmount: overdue.toFixed(2),
      planId: plan?.id ?? null,
      installments,
    };
  }
  list(access: AccessContext, q: FinanceQuery) {
    return this.db.command(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      const user = await this.authorize(tx, access);
      if (
        user.role === Role.CLIENT &&
        q.clientId &&
        q.clientId.toLowerCase() !== access.userId
      )
        throw failure(403, "FORBIDDEN");
      const clientId =
          user.role === Role.CLIENT ? access.userId : q.clientId?.toLowerCase(),
        today = riyadhDate(await databaseTime(tx));
      const filter = Prisma.sql`${clientId ? Prisma.sql`AND p.client_id=${clientId}::uuid` : Prisma.empty} ${q.overdue ? Prisma.sql`AND ${q.overdue === "true"}=EXISTS(SELECT 1 FROM installment_position i WHERE i.purchase_id=p.id AND i.effective_due_on<${today}::date AND i.outstanding_amount>0)` : Prisma.empty}`;
      if (q.after) {
        const cursor = await tx.$queryRaw<
          { id: string }[]
        >`SELECT p.id FROM purchase p WHERE p.id=${q.after.toLowerCase()}::uuid ${filter}`;
        if (!cursor.length) throw failure(400, "INVALID_FINANCE_CURSOR");
      }
      const ids = await tx.$queryRaw<
        { id: string }[]
      >`SELECT p.id FROM purchase p WHERE true ${filter} ${q.after ? Prisma.sql`AND p.id>${q.after.toLowerCase()}::uuid` : Prisma.empty} ORDER BY p.id LIMIT ${(q.limit ?? 50) + 1}`;
      // F-08: Read-only finance list uses batch FOR SHARE instead of exclusive FOR UPDATE so concurrent reads & writes do not block.
      if (ids.length) {
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM purchase WHERE id IN (${Prisma.join(ids.map((row) => Prisma.sql`${row.id}::uuid`))}) ORDER BY id FOR SHARE`,
        );
      }
      await this.sessions.authorize(tx, access, ["finance.read"]);
      return {
        items: await Promise.all(
          ids
            .slice(0, q.limit ?? 50)
            .map((row) =>
              this.projection(
                tx,
                row.id,
                today,
                user.role === Role.ADMIN,
                false,
              ),
            ),
        ),
        nextCursor:
          ids.length > (q.limit ?? 50) ? ids[(q.limit ?? 50) - 1].id : null,
        businessDate: today,
      };
    });
  }
  detail(access: AccessContext, id: string, q: FinanceQuery) {
    return this.db.command(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      const user = await this.authorize(tx, access, id);
      if (q.clientId || q.overdue) throw failure(400, "INVALID_INPUT");
      // F-08: Read-only purchase detail acquires FOR SHARE rather than exclusive FOR UPDATE.
      const [exists] = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM purchase WHERE id=${id}::uuid FOR SHARE`;
      if (!exists) throw failure(404, "PURCHASE_NOT_FOUND");
      await this.authorize(tx, access, id);
      if (
        q.after &&
        !(await tx.paymentAllocation.findFirst({
          where: { id: q.after.toLowerCase(), purchaseId: id },
          select: { id: true },
        }))
      )
        throw failure(400, "INVALID_FINANCE_CURSOR");
      const rows = await tx.paymentAllocation.findMany({
        where: { purchaseId: id },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: (q.limit ?? 50) + 1,
        ...(q.after ? { cursor: { id: q.after.toLowerCase() }, skip: 1 } : {}),
        select: {
          id: true,
          amount: true,
          installmentId: true,
          createdAt: true,
        },
      });
      // F-20.1: Also surface UNALLOCATION / CREDIT_APPLY settlement adjustments so detail reconciles with settledAmount.
      const settlementEntries = await tx.financeEntry.findMany({
        where: {
          purchaseId: id,
          kind: { in: ["UNALLOCATION", "CREDIT_APPLY"] },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 100,
        select: {
          id: true,
          kind: true,
          amount: true,
          installmentId: true,
          createdAt: true,
        },
      });
      return {
        ...(await this.projection(
          tx,
          id,
          riyadhDate(await databaseTime(tx)),
          user.role === Role.ADMIN,
        )),
        allocations: rows
          .slice(0, q.limit ?? 50)
          .map((a) => ({ ...a, amount: a.amount.toFixed(2) })),
        settlementAdjustments: settlementEntries.map((e) => ({
          id: e.id,
          kind: e.kind,
          amount: e.amount.toFixed(2),
          installmentId: e.installmentId,
          createdAt: e.createdAt,
        })),
        nextCursor:
          rows.length > (q.limit ?? 50) ? rows[(q.limit ?? 50) - 1].id : null,
      };
    });
  }
  history(access: AccessContext, id: string, q: FinanceQuery) {
    return this.db.command(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      if (q.clientId || q.overdue) throw failure(400, "INVALID_INPUT");
      const source = await tx.installment.findUnique({
        where: { id },
        select: { purchaseId: true },
      });
      if (!source) throw failure(404, "INSTALLMENT_NOT_FOUND");
      const user = await this.authorize(tx, access, source.purchaseId);
      // F-08: Read-only installment history acquires FOR SHARE rather than exclusive FOR UPDATE.
      await tx.$queryRaw`SELECT id FROM purchase WHERE id=${source.purchaseId}::uuid FOR SHARE`;
      await this.authorize(tx, access, source.purchaseId);
      const anchor = q.after
        ? await tx.installmentDueRevision.findFirst({
            where: { id: q.after.toLowerCase(), installmentId: id },
            select: { revision: true },
          })
        : null;
      if (q.after && !anchor) throw failure(400, "INVALID_FINANCE_CURSOR");
      const rows = await tx.installmentDueRevision.findMany({
        where: {
          installmentId: id,
          ...(anchor ? { revision: { lt: anchor.revision } } : {}),
        },
        orderBy: { revision: "desc" },
        take: (q.limit ?? 50) + 1,
        select: {
          id: true,
          revision: true,
          dueOn: true,
          createdAt: true,
          ...(user.role === Role.ADMIN ? { reason: true, actorId: true } : {}),
        },
      });
      return {
        items: rows
          .slice(0, q.limit ?? 50)
          .map((r) => ({ ...r, dueOn: dateOnly(r.dueOn) })),
        nextCursor:
          rows.length > (q.limit ?? 50) ? rows[(q.limit ?? 50) - 1].id : null,
      };
    });
  }
  async schedule(
    access: AccessContext,
    id: string,
    dto: ScheduleDto,
    key: string | undefined,
    requestId: string,
  ) {
    const lines = dto.installments.map((line, index) => {
      const due = calendarDate(line.dueOn),
        amount = new Prisma.Decimal(line.amount);
      if (!due || !amount.gt(0)) throw failure(400, "INVALID_INPUT");
      return { sequence: index + 1, due, amount };
    });
    const result = await this.commands.run({
      access,
      action: "installment.manage",
      operation: "installment.schedule",
      key,
      args: [
        id,
        lines.map((x) => [
          x.sequence,
          x.due.toISOString(),
          x.amount.toFixed(2),
        ]),
        dto.agreementEvidence,
      ],
      write: async (tx) => {
        await lockPurchase(tx, id);
        await this.sessions.authorize(tx, access, ["installment.manage"]);
        const p = await purchasePrice(tx, id);
        if (!p.amount.gt(0)) throw failure(409, "INSTALLMENT_NOT_ELIGIBLE");
        if (await tx.installmentPlan.findUnique({ where: { purchaseId: id } }))
          throw failure(409, "INSTALLMENT_SCHEDULE_EXISTS");
        const position = await purchasePosition(tx, id),
          settled = position.settled_amount;
        if (!position.obligation_amount.eq(p.amount))
          throw failure(409, "INSTALLMENT_OBLIGATION_ADJUSTED");
        if (!settled.isZero())
          throw failure(409, "INSTALLMENT_UNAPPORTIONED_FUNDS");
        if (
          !lines
            .reduce((sum, x) => sum.plus(x.amount), new Prisma.Decimal(0))
            .eq(p.amount)
        )
          throw failure(409, "INSTALLMENT_TOTAL_MISMATCH");
        const planId = randomUUID();
        const event = await audit(tx, {
          actorId: access.userId,
          action: "INSTALLMENT_SCHEDULE_CREATED",
          targetType: "INSTALLMENT_PLAN",
          targetId: planId,
          requestId,
          redactedDetails: {
            purchaseId: id,
            total: p.amount.toFixed(2),
            currency: "SAR",
            count: lines.length,
          },
        });
        await tx.installmentPlan.create({
          data: {
            id: planId,
            purchaseId: id,
            actorId: access.userId,
            agreementEvidence: dto.agreementEvidence,
            auditId: event.id,
          },
        });
        await tx.installment.createMany({
          data: lines.map((x) => ({
            planId,
            purchaseId: id,
            sequence: x.sequence,
            originalDueOn: x.due,
            scheduledAmount: x.amount,
            currency: "SAR",
          })),
        });
        return { status: 201, reference: planId };
      },
    });
    return { id: result.reference! };
  }
  async reviseDue(
    access: AccessContext,
    id: string,
    dto: DueRevisionDto,
    key: string | undefined,
    requestId: string,
  ) {
    const due = calendarDate(dto.dueOn);
    if (!due) throw failure(400, "INVALID_INPUT");
    const result = await this.commands.run({
      access,
      action: "installment.manage",
      operation: "installment.due-revise",
      key,
      args: [id, dto.expectedRevision, dto.dueOn, dto.reason],
      write: async (tx) => {
        const source = await tx.installment.findUnique({
          where: { id },
          select: { purchaseId: true },
        });
        if (!source) throw failure(404, "INSTALLMENT_NOT_FOUND");
        await lockPurchase(tx, source.purchaseId);
        await tx.$queryRaw`SELECT public.lock_installment(${id}::uuid)`;
        await this.sessions.authorize(tx, access, ["installment.manage"]);
        const previous = await tx.installmentDueRevision.findFirst({
          where: { installmentId: id },
          orderBy: { revision: "desc" },
        });
        if ((previous?.revision ?? 0) !== dto.expectedRevision)
          throw failure(409, "INSTALLMENT_DUE_CHANGED");
        const revisionId = randomUUID();
        const event = await audit(tx, {
          actorId: access.userId,
          action: "INSTALLMENT_DUE_REVISED",
          targetType: "INSTALLMENT",
          targetId: id,
          requestId,
          reason: dto.reason,
          redactedDetails: {
            purchaseId: source.purchaseId,
            revision: dto.expectedRevision + 1,
            dueOn: dto.dueOn,
          },
        });
        await tx.installmentDueRevision.create({
          data: {
            id: revisionId,
            installmentId: id,
            revision: dto.expectedRevision + 1,
            dueOn: due,
            reason: dto.reason,
            actorId: access.userId,
            auditId: event.id,
          },
        });
        return { status: 201, reference: revisionId };
      },
    });
    return { id: result.reference! };
  }
}
