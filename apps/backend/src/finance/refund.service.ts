import { runFinance } from "./ledger";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { Sessions } from "../identity/session.service";
import { audit } from "../platform/audit";
import { Commands } from "../platform/commands";
import { Transaction, databaseTime } from "../platform/database";
import { failure } from "../platform/http";
import {
  RefundRequestDto,
  RefundDecisionDto,
  RefundExecutionDto,
  RefundResolveDto,
  RefundReturnDto,
} from "./integrity.dto";
import {
  FinanceContext,
  creditPosition,
  lockPaymentSource,
  money,
  paymentPosition,
  postFinance,
  postingKey,
} from "./ledger";

@Injectable()
export class RefundService {
  constructor(
    private readonly commands: Commands,
    private readonly sessions: Sessions,
  ) {}
  async request(ctx: FinanceContext, dto: RefundRequestDto) {
    const amount = money(dto.amount),
      paymentId = dto.paymentId.toLowerCase(),
      creditLotId = dto.creditLotId?.toLowerCase();
    if ((dto.bucket === "CREDIT") !== !!creditLotId)
      throw failure(400, "INVALID_REFUND_SOURCE");
    const r = await runFinance(this.commands, {
      ...ctx,
      action: "refund.request",
      args: [
        paymentId,
        creditLotId ?? null,
        dto.bucket,
        amount.toFixed(2),
        dto.reason,
      ],
      scope: async (tx) => {
        const u = await tx.user.findUniqueOrThrow({
          where: { id: ctx.access.userId },
          select: { role: true },
        });
        const p = await tx.payment.findUnique({
          where: { id: paymentId },
          select: { clientId: true },
        });
        if (!p || (u.role === "CLIENT" && p.clientId !== ctx.access.userId))
          throw failure(404, "PAYMENT_NOT_FOUND");
        if (u.role === "CLIENT" && dto.bucket !== "UNAPPLIED")
          throw failure(403, "FORBIDDEN");
      },
      write: async (tx) => {
        const clientId = await lockPaymentSource(tx, paymentId);
        await this.sessions.authorize(tx, ctx.access, ["refund.request"]);
        const p = await paymentPosition(tx, paymentId);
        if (amount.gt(Prisma.Decimal.max(p.amount, p.effective_principal)))
          throw failure(409, "REFUND_EXCEEDS_RECEIPT");
        if (creditLotId) {
          const l = await creditPosition(tx, creditLotId);
          if (
            l.client_id !== clientId ||
            l.payment_id !== paymentId ||
            l.kind !== "CASH"
          )
            throw failure(409, "CASH_CREDIT_SOURCE_REQUIRED");
        }
        const id = randomUUID(),
          event = await audit(tx, {
            actorId: ctx.access.userId,
            action: "REFUND_REQUESTED",
            targetType: "REFUND_CASE",
            targetId: id,
            requestId: ctx.requestId,
            reason: dto.reason,
            redactedDetails: {
              clientId,
              paymentId,
              bucket: dto.bucket,
              amount: amount.toFixed(2),
            },
          });
        await tx.refundCase.create({
          data: {
            id,
            clientId,
            paymentId,
            creditLotId,
            bucket: dto.bucket,
            requestedAmount: amount,
            actorId: ctx.access.userId,
            auditId: event.id,
            reason: dto.reason,
          },
        });
        return { status: 201, reference: id };
      },
    });
    return { refundId: r.reference! };
  }
  private async locked(
    tx: Transaction,
    ctx: FinanceContext,
    id: string,
    action: "refund.decide" | "refund.execute" | "refund.reconcile",
  ) {
    const r = await tx.refundCase.findUnique({ where: { id } });
    if (!r) throw failure(404, "REFUND_NOT_FOUND");
    await lockPaymentSource(tx, r.paymentId);
    if (r.creditLotId)
      await tx.$queryRaw`SELECT public.lock_finance_record('credit',${r.creditLotId}::uuid)`;
    await tx.$queryRaw`SELECT public.lock_finance_record('refund',${id}::uuid)`;
    await this.sessions.authorize(tx, ctx.access, [action]);
    const decision = await tx.refundDecision.findUnique({
        where: { refundId: id },
      }),
      execution = await tx.refundExecution.findUnique({
        where: { refundId: id },
      });
    const terminal = await tx.refundResolution.findFirst({
      where: { refundId: id, state: { not: "UNCERTAIN" } },
    });
    return { r, decision, execution, terminal };
  }
  async decide(ctx: FinanceContext, id: string, dto: RefundDecisionDto) {
    if (
      (dto.decision === "APPROVED" && !dto.amount) ||
      (dto.decision === "REJECTED" && dto.amount !== undefined)
    )
      throw failure(400, "INVALID_REFUND_DECISION");
    const amount = dto.amount ? money(dto.amount) : new Prisma.Decimal(0);
    const result = await runFinance(this.commands, {
      ...ctx,
      action: "refund.decide",
      args: [id, dto.decision, amount.toFixed(2), dto.reason],
      write: async (tx) => {
        const { r, decision } = await this.locked(tx, ctx, id, "refund.decide");
        if (decision) throw failure(409, "REFUND_ALREADY_DECIDED");
        if (amount.gt(r.requestedAmount))
          throw failure(409, "REFUND_EXCEEDS_REQUEST");
        if (dto.decision === "APPROVED") {
          const p = await paymentPosition(tx, r.paymentId);
          if (!p.authorized) throw failure(409, "PAYMENT_NOT_AUTHORIZED");
          const available =
            r.bucket === "CREDIT"
              ? (await creditPosition(tx, r.creditLotId!)).available_amount
              : p.available_amount;
          if (amount.gt(available))
            throw failure(409, "REFUND_SOURCE_UNAVAILABLE");
        }
        const event = await audit(tx, {
          actorId: ctx.access.userId,
          action: "REFUND_DECIDED",
          targetType: "REFUND_CASE",
          targetId: id,
          requestId: ctx.requestId,
          reason: dto.reason,
          redactedDetails: {
            decision: dto.decision,
            amount: amount.toFixed(2),
          },
        });
        await tx.refundDecision.create({
          data: {
            refundId: id,
            decision: dto.decision,
            amount,
            reason: dto.reason,
            actorId: ctx.access.userId,
            auditId: event.id,
          },
        });
        return { status: 201, reference: id };
      },
    });
    return { refundId: result.reference! };
  }
  async execute(ctx: FinanceContext, id: string, dto: RefundExecutionDto) {
    const result = await runFinance(this.commands, {
      ...ctx,
      action: "refund.execute",
      args: [id, dto.method, dto.reason],
      write: async (tx) => {
        const { decision, execution, terminal } = await this.locked(
          tx,
          ctx,
          id,
          "refund.execute",
        );
        if (decision?.decision !== "APPROVED" || terminal)
          throw failure(409, "REFUND_NOT_RESERVED");
        if (execution) throw failure(409, "REFUND_EXECUTION_ALREADY_CLAIMED");
        const event = await audit(tx, {
          actorId: ctx.access.userId,
          action: "REFUND_EXECUTION_CLAIMED",
          targetType: "REFUND_CASE",
          targetId: id,
          requestId: ctx.requestId,
          reason: dto.reason,
          redactedDetails: { method: dto.method },
        });
        await tx.refundExecution.create({
          data: {
            refundId: id,
            method: dto.method,
            actorId: ctx.access.userId,
            auditId: event.id,
          },
        });
        return { status: 201, reference: id };
      },
    });
    return { refundId: result.reference! };
  }
  async resolve(ctx: FinanceContext, id: string, dto: RefundResolveDto) {
    const paid = ["PAID", "PARTIAL"].includes(dto.state),
      amount =
        paid && dto.actualAmount
          ? money(dto.actualAmount)
          : new Prisma.Decimal(0);
    if (
      paid
        ? !dto.actualAmount ||
          !dto.payoutAt ||
          (!dto.evidenceRef && !dto.evidenceExceptionReason)
        : dto.actualAmount !== undefined ||
          dto.payoutAt !== undefined ||
          dto.evidenceRef !== undefined ||
          dto.evidenceExceptionReason !== undefined ||
          dto.payoutNamespace !== undefined
    )
      throw failure(400, "INVALID_PAYOUT_EVIDENCE");
    if (dto.payoutNamespace && !dto.evidenceRef)
      throw failure(400, "INVALID_PAYOUT_EVIDENCE");
    const result = await runFinance(this.commands, {
      ...ctx,
      action: "refund.reconcile",
      operation: "refund.resolve",
      args: [id, dto],
      write: async (tx) => {
        const { r, decision, execution, terminal } = await this.locked(
          tx,
          ctx,
          id,
          "refund.reconcile",
        );
        if (terminal) throw failure(409, "REFUND_ALREADY_RESOLVED");
        if (decision?.decision !== "APPROVED")
          throw failure(409, "REFUND_NOT_RESERVED");
        if (dto.state === "VOIDED" ? !!execution : !execution)
          throw failure(
            409,
            dto.state === "VOIDED"
              ? "CLAIMED_REFUND_REQUIRES_RECONCILIATION"
              : "REFUND_EXECUTION_REQUIRED",
          );
        if (
          amount.gt(decision.amount) ||
          (dto.state === "PAID" && !amount.eq(decision.amount)) ||
          (dto.state === "PARTIAL" && !amount.lt(decision.amount))
        )
          throw failure(409, "PAYOUT_AMOUNT_MISMATCH");
        const payoutAt = dto.payoutAt ? new Date(dto.payoutAt) : undefined;
        if (
          payoutAt &&
          (payoutAt < execution!.createdAt ||
            payoutAt > (await databaseTime(tx)))
        )
          throw failure(409, "PAYOUT_TIME_MISMATCH");
        if (
          dto.payoutNamespace &&
          (await tx.refundResolution.findFirst({
            where: {
              payoutNamespace: dto.payoutNamespace,
              evidenceRef: dto.evidenceRef,
              state: { in: ["PAID", "PARTIAL"] },
            },
          }))
        )
          throw failure(409, "PAYOUT_EVIDENCE_ALREADY_USED");
        const event = await audit(tx, {
          actorId: ctx.access.userId,
          action: "REFUND_RESOLVED",
          targetType: "REFUND_CASE",
          targetId: id,
          requestId: ctx.requestId,
          reason: dto.reason,
          redactedDetails: {
            state: dto.state,
            actualAmount: amount.toFixed(2),
          },
        });
        const resolution = await tx.refundResolution.create({
          data: {
            refundId: id,
            state: dto.state,
            actualAmount: amount,
            payoutAt,
            payoutNamespace: dto.payoutNamespace,
            evidenceRef: dto.evidenceRef,
            evidenceExceptionReason: dto.evidenceExceptionReason,
            actorId: ctx.access.userId,
            auditId: event.id,
            reason: dto.reason,
          },
        });
        if (paid)
          await postFinance(tx, ctx, {
            clientId: r.clientId,
            kind: "REFUND_PAID",
            amount,
            paymentId: r.paymentId,
            creditLotId: r.creditLotId,
            refundId: id,
            resolutionId: resolution.id,
            bucket: r.bucket,
            sourceKey: postingKey(ctx, "refund.resolve"),
            reason: dto.reason,
            effectiveAt: payoutAt,
          });
        return { status: 201, reference: id };
      },
    });
    return { refundId: result.reference! };
  }
  async returned(ctx: FinanceContext, id: string, dto: RefundReturnDto) {
    const amount = money(dto.amount),
      returnedAt = new Date(dto.returnedAt);
    if (!dto.evidenceRef && !dto.evidenceExceptionReason)
      throw failure(400, "PAYOUT_EVIDENCE_REQUIRED");
    if (dto.payoutNamespace)
      throw failure(400, "RETURN_NAMESPACE_NOT_SUPPORTED");
    const result = await runFinance(this.commands, {
      ...ctx,
      action: "refund.reconcile",
      operation: "refund.return",
      args: [id, dto],
      write: async (tx) => {
        const { r, terminal } = await this.locked(
          tx,
          ctx,
          id,
          "refund.reconcile",
        );
        const paid = await tx.financeEntry.findFirst({
          where: { refundId: id, kind: "REFUND_PAID" },
        });
        if (!paid || !terminal?.payoutAt)
          throw failure(409, "ACTUAL_PAYOUT_REQUIRED");
        if (
          returnedAt < terminal.payoutAt ||
          returnedAt > (await databaseTime(tx))
        )
          throw failure(409, "RETURN_TIME_MISMATCH");
        const returns =
          (
            await tx.financeEntry.aggregate({
              where: { originalEntryId: paid.id, kind: "REFUND_RETURNED" },
              _sum: { amount: true },
            })
          )._sum.amount ?? new Prisma.Decimal(0);
        if (amount.gt(paid.amount.minus(returns)))
          throw failure(409, "RETURN_EXCEEDS_PAYOUT");
        if (
          dto.evidenceRef &&
          (await tx.financeEntry.findFirst({
            where: {
              kind: "REFUND_RETURNED",
              evidenceRef: dto.evidenceRef,
              paymentId: r.paymentId,
            },
          }))
        )
          throw failure(409, "RETURN_EVIDENCE_ALREADY_USED");
        await postFinance(tx, ctx, {
          clientId: r.clientId,
          kind: "REFUND_RETURNED",
          amount,
          paymentId: r.paymentId,
          creditLotId: r.creditLotId,
          refundId: id,
          bucket: r.bucket,
          originalEntryId: paid.id,
          sourceKey: postingKey(ctx, "refund.return"),
          reason: dto.reason,
          evidenceRef: dto.evidenceRef,
          evidenceExceptionReason: dto.evidenceExceptionReason,
          effectiveAt: returnedAt,
        });
        return { status: 201, reference: id };
      },
    });
    return { refundId: result.reference! };
  }
}
