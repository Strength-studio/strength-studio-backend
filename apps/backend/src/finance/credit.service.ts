import { runFinance } from "./ledger";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { audit } from "../platform/audit";
import { Commands } from "../platform/commands";
import { Database, databaseTime } from "../platform/database";
import { failure } from "../platform/http";
import { Sessions } from "../identity/session.service";
import {
  CreditApplyDto,
  FinanceMoneyDto,
  ReallocateDto,
} from "./integrity.dto";
import {
  FinanceContext,
  creditPosition,
  lockFinance,
  lockPaymentSource,
  lockPurchaseIds,
  money,
  paymentPosition,
  postFinance,
  postingKey,
  requireAvailableTarget,
} from "./ledger";
@Injectable()
export class CreditService {
  constructor(
    private readonly db: Database,
    private readonly commands: Commands,
    private readonly sessions: Sessions,
  ) {}
  async grant(ctx: FinanceContext, clientId: string, dto: FinanceMoneyDto) {
    const amount = money(dto.amount);
    const result = await runFinance(this.commands, {
      ...ctx,
      action: "credit.adjust",
      operation: "credit.grant",
      args: [clientId, amount.toFixed(2), dto.reason],
      write: async (tx) => {
        await lockFinance(tx, clientId);
        await this.sessions.authorize(tx, ctx.access, ["credit.adjust"]);
        const lotId = randomUUID(),
          entryId = randomUUID();
        const event = await audit(tx, {
          actorId: ctx.access.userId,
          action: "FINANCE_POSTED",
          targetType: "FINANCE_ENTRY",
          targetId: entryId,
          requestId: ctx.requestId,
          reason: dto.reason,
          redactedDetails: {
            clientId,
            creditLotId: lotId,
            kind: "CREDIT_GRANT",
            amount: amount.toFixed(2),
            currency: "SAR",
            policyRef: "M23-FINANCE-v1",
          },
        });
        await tx.creditLot.create({
          data: {
            id: lotId,
            clientId,
            kind: "MANUAL",
            actorId: ctx.access.userId,
            auditId: event.id,
          },
        });
        await tx.financeEntry.create({
          data: {
            id: entryId,
            clientId,
            kind: "CREDIT_GRANT",
            amount,
            creditLotId: lotId,
            sourceKey: postingKey(ctx, "credit.grant"),
            reason: dto.reason,
            actorId: ctx.access.userId,
            auditId: event.id,
          },
        });
        return { status: 201, reference: lotId };
      },
    });
    return { creditLotId: result.reference! };
  }
  async convert(ctx: FinanceContext, paymentId: string, dto: FinanceMoneyDto) {
    const amount = money(dto.amount);
    const result = await runFinance(this.commands, {
      ...ctx,
      action: "credit.convert",
      args: [paymentId, amount.toFixed(2), dto.reason],
      write: async (tx) => {
        const clientId = await lockPaymentSource(tx, paymentId);
        await this.sessions.authorize(tx, ctx.access, ["credit.convert"]);
        const p = await paymentPosition(tx, paymentId);
        if (!p.authorized) throw failure(409, "PAYMENT_NOT_AUTHORIZED");
        if (amount.gt(p.available_amount))
          throw failure(409, "INSUFFICIENT_UNAPPLIED_FUNDS");
        const lotId = randomUUID(),
          entryId = randomUUID();
        const event = await audit(tx, {
          actorId: ctx.access.userId,
          action: "FINANCE_POSTED",
          targetType: "FINANCE_ENTRY",
          targetId: entryId,
          requestId: ctx.requestId,
          reason: dto.reason,
          redactedDetails: {
            clientId,
            paymentId,
            creditLotId: lotId,
            kind: "CREDIT_CONVERT",
            amount: amount.toFixed(2),
            currency: "SAR",
            policyRef: "M23-FINANCE-v1",
          },
        });
        await tx.creditLot.create({
          data: {
            id: lotId,
            clientId,
            paymentId,
            kind: "CASH",
            actorId: ctx.access.userId,
            auditId: event.id,
          },
        });
        await tx.financeEntry.create({
          data: {
            id: entryId,
            clientId,
            paymentId,
            kind: "CREDIT_CONVERT",
            amount,
            creditLotId: lotId,
            sourceKey: postingKey(ctx, "credit.convert"),
            reason: dto.reason,
            actorId: ctx.access.userId,
            auditId: event.id,
          },
        });
        return { status: 201, reference: lotId };
      },
    });
    return { creditLotId: result.reference! };
  }
  private async lot(tx: Prisma.TransactionClient, id: string) {
    const lot = await tx.creditLot.findUnique({ where: { id } });
    if (!lot) throw failure(404, "CREDIT_LOT_NOT_FOUND");
    await lockFinance(tx, lot.clientId);
    if (lot.paymentId)
      await tx.$queryRaw`SELECT id FROM payment WHERE id=${lot.paymentId}::uuid FOR NO KEY UPDATE`;
    await tx.$queryRaw`SELECT public.lock_finance_record('credit',${id}::uuid)`;
    return lot;
  }
  async apply(ctx: FinanceContext, lotId: string, dto: CreditApplyDto) {
    const amount = money(dto.amount),
      purchaseId = dto.purchaseId.toLowerCase(),
      installmentId = dto.installmentId?.toLowerCase();
    const result = await runFinance(this.commands, {
      ...ctx,
      action: "credit.apply",
      args: [
        lotId,
        purchaseId,
        installmentId ?? null,
        amount.toFixed(2),
        dto.reason,
      ],
      write: async (tx) => {
        const lot = await this.lot(tx, lotId);
        await lockPurchaseIds(tx, [purchaseId]);
        await this.sessions.authorize(tx, ctx.access, ["credit.apply"]);
        const position = await creditPosition(tx, lotId);
        if (amount.gt(position.available_amount))
          throw failure(409, "INSUFFICIENT_CREDIT");
        await requireAvailableTarget(
          tx,
          purchaseId,
          installmentId,
          lot.clientId,
          amount,
        );
        const entry = await postFinance(tx, ctx, {
          clientId: lot.clientId,
          kind: "CREDIT_APPLY",
          amount,
          paymentId: lot.paymentId,
          creditLotId: lotId,
          purchaseId,
          installmentId,
          sourceKey: postingKey(ctx, "credit.apply"),
          reason: dto.reason,
        });
        return { status: 201, reference: entry.id };
      },
    });
    return { entryId: result.reference! };
  }
  async decrease(ctx: FinanceContext, lotId: string, dto: FinanceMoneyDto) {
    const amount = money(dto.amount);
    const result = await runFinance(this.commands, {
      ...ctx,
      action: "credit.adjust",
      operation: "credit.decrease",
      args: [lotId, amount.toFixed(2), dto.reason],
      write: async (tx) => {
        const lot = await this.lot(tx, lotId);
        await this.sessions.authorize(tx, ctx.access, ["credit.adjust"]);
        const position = await creditPosition(tx, lotId);
        if (amount.gt(position.available_amount))
          throw failure(409, "INSUFFICIENT_CREDIT");
        const entry = await postFinance(tx, ctx, {
          clientId: lot.clientId,
          kind: "CREDIT_DECREASE",
          amount,
          paymentId: lot.paymentId,
          creditLotId: lotId,
          sourceKey: postingKey(ctx, "credit.decrease"),
          reason: dto.reason,
        });
        return { status: 201, reference: entry.id };
      },
    });
    return { entryId: result.reference! };
  }
  async reallocate(
    ctx: FinanceContext,
    allocationId: string,
    dto: ReallocateDto,
  ) {
    const amount = money(dto.amount),
      purchaseId = dto.purchaseId.toLowerCase(),
      installmentId = dto.installmentId?.toLowerCase();
    const result = await runFinance(this.commands, {
      ...ctx,
      action: "payment.reallocate",
      args: [
        allocationId,
        purchaseId,
        installmentId ?? null,
        amount.toFixed(2),
        dto.reason,
      ],
      write: async (tx) => {
        const original = await tx.paymentAllocation.findUnique({
          where: { id: allocationId },
          include: { payment: { select: { clientId: true } } },
        });
        if (!original) throw failure(404, "PAYMENT_ALLOCATION_NOT_FOUND");
        const clientId = await lockPaymentSource(tx, original.paymentId);
        await lockPurchaseIds(tx, [original.purchaseId, purchaseId]);
        for (const id of [
          ...new Set(
            [original.installmentId, installmentId].filter(
              (v): v is string => !!v,
            ),
          ),
        ].sort())
          await tx.$queryRaw`SELECT public.lock_installment(${id}::uuid)`;
        await this.sessions.authorize(tx, ctx.access, ["payment.reallocate"]);
        const source = await paymentPosition(tx, original.paymentId);
        if (!source.authorized) throw failure(409, "PAYMENT_NOT_AUTHORIZED");
        const [{ released }] = await tx.$queryRaw<
          { released: Prisma.Decimal }[]
        >`SELECT COALESCE(sum(amount),0) AS released FROM finance_source WHERE original_allocation_id=${allocationId}::uuid AND effective_kind='UNALLOCATION'`;
        if (amount.gt(original.amount.minus(released)))
          throw failure(409, "ALLOCATION_ALREADY_RELEASED");
        await postFinance(tx, ctx, {
          clientId,
          kind: "UNALLOCATION",
          amount,
          paymentId: original.paymentId,
          purchaseId: original.purchaseId,
          installmentId: original.installmentId,
          originalAllocationId: allocationId,
          sourceKey: postingKey(ctx, "reallocation", "release"),
          reason: dto.reason,
        });
        await requireAvailableTarget(
          tx,
          purchaseId,
          installmentId,
          clientId,
          amount,
        );
        const [allocated] = await tx.$queryRaw<
          { id: string }[]
        >`INSERT INTO payment_allocation(payment_id,purchase_id,installment_id,amount,allocated_by,posting_key) VALUES(${original.paymentId}::uuid,${purchaseId}::uuid,${installmentId ?? null}::uuid,${amount},${ctx.access.userId}::uuid,${postingKey(ctx, "payment.reallocate")}) RETURNING id`;
        await audit(tx, {
          actorId: ctx.access.userId,
          action: "PAYMENT_ALLOCATED",
          targetType: "PAYMENT_ALLOCATION",
          targetId: allocated.id,
          requestId: ctx.requestId,
          reason: dto.reason,
          redactedDetails: {
            paymentId: original.paymentId,
            purchaseId,
            originalAllocationId: allocationId,
            ...(installmentId ? { installmentId } : {}),
          },
        });
        return { status: 201, reference: allocated.id };
      },
    });
    return {
      allocationId: result.reference!,
      purchaseId,
      amount: amount.toFixed(2),
      currency: "SAR",
    };
  }
}
