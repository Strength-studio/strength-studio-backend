import { runFinance } from "./ledger";
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { Sessions } from "../identity/session.service";
import { audit } from "../platform/audit";
import { Commands } from "../platform/commands";
import { Transaction } from "../platform/database";
import { failure } from "../platform/http";
import {
  CorrectionDto,
  FinanceDecisionDto,
  FinanceReasonDto,
} from "./integrity.dto";
import {
  FinanceContext,
  lockFinance,
  lockPaymentSource,
  lockPurchaseIds,
  money,
  paymentPosition,
  postFinance,
  postingKey,
} from "./ledger";

@Injectable()
export class CorrectionService {
  constructor(
    private readonly commands: Commands,
    private readonly sessions: Sessions,
  ) {}

  private async source(tx: Transaction, dto: CorrectionDto) {
    const out: {
      clientId: string;
      amount: Prisma.Decimal;
      paymentId?: string | null;
      allocationId?: string | null;
      originalEntryId?: string | null;
      purchaseId?: string | null;
      installmentId?: string | null;
    } = { clientId: "", amount: new Prisma.Decimal(0) };
    const provided = [
      "paymentId",
      "allocationId",
      "entryId",
      "purchaseId",
      "installmentId",
    ].filter((k) => dto[k as keyof CorrectionDto] !== undefined);
    const only = (allowed: string[]) => {
      if (provided.some((k) => !allowed.includes(k)))
        throw failure(400, "INVALID_CORRECTION_SOURCE");
    };
    if (dto.kind === "UNALLOCATE") {
      only(["allocationId"]);
      if (!dto.allocationId || !dto.amount)
        throw failure(400, "INVALID_CORRECTION_SOURCE");
      const a = await tx.paymentAllocation.findUnique({
        where: { id: dto.allocationId.toLowerCase() },
        include: { payment: { select: { clientId: true } } },
      });
      if (!a) throw failure(404, "PAYMENT_ALLOCATION_NOT_FOUND");
      Object.assign(out, {
        clientId: a.payment.clientId,
        amount: money(dto.amount),
        allocationId: a.id,
        paymentId: a.paymentId,
        purchaseId: a.purchaseId,
        installmentId: a.installmentId,
      });
      if (out.amount.gt(a.amount))
        throw failure(409, "ALLOCATION_AMOUNT_EXCEEDED");
    } else if (dto.kind === "REVERSE_ENTRY") {
      only(["entryId"]);
      if (!dto.entryId || dto.amount)
        throw failure(400, "INVALID_CORRECTION_SOURCE");
      const e = await tx.financeEntry.findUnique({
        where: { id: dto.entryId.toLowerCase() },
      });
      if (!e) throw failure(404, "FINANCE_ENTRY_NOT_FOUND");
      if (["REVERSAL", "REFUND_PAID", "REFUND_RETURNED"].includes(e.kind))
        throw failure(409, "ENTRY_NOT_REVERSIBLE");
      Object.assign(out, {
        clientId: e.clientId,
        amount: e.amount.negated(),
        originalEntryId: e.id,
        paymentId: e.paymentId,
        purchaseId: e.purchaseId,
        installmentId: e.installmentId,
      });
    } else if (
      dto.kind === "REVERSE_PAYMENT" ||
      dto.kind === "PAYMENT_ADJUSTMENT"
    ) {
      only(["paymentId"]);
      if (!dto.paymentId) throw failure(400, "INVALID_CORRECTION_SOURCE");
      const p = await paymentPosition(tx, dto.paymentId.toLowerCase());
      if (!p.authorized) throw failure(409, "PAYMENT_NOT_AUTHORIZED");
      Object.assign(out, {
        clientId: p.client_id,
        paymentId: p.id,
        amount: p.effective_principal,
      });
      if (dto.kind === "PAYMENT_ADJUSTMENT") {
        if (
          !dto.amount ||
          !dto.direction ||
          (!dto.evidenceRef && !dto.evidenceExceptionReason)
        )
          throw failure(400, "CORRECTING_EVIDENCE_REQUIRED");
        out.amount = money(dto.amount).mul(
          dto.direction === "DECREASE" ? -1 : 1,
        );
      } else if (dto.amount || !out.amount.gt(0))
        throw failure(400, "INVALID_CORRECTION_SOURCE");
    } else {
      only(["purchaseId", "installmentId"]);
      if (!dto.purchaseId || !dto.amount)
        throw failure(400, "INVALID_CORRECTION_SOURCE");
      const p = await tx.purchase.findUnique({
        where: { id: dto.purchaseId.toLowerCase() },
        select: { clientId: true },
      });
      if (!p) throw failure(404, "PURCHASE_NOT_FOUND");
      Object.assign(out, {
        clientId: p.clientId,
        amount: money(dto.amount).negated(),
        purchaseId: dto.purchaseId.toLowerCase(),
        installmentId: dto.installmentId?.toLowerCase(),
      });
    }
    if (
      dto.kind !== "PAYMENT_ADJUSTMENT" &&
      (dto.direction || dto.evidenceRef || dto.evidenceExceptionReason)
    )
      throw failure(400, "INVALID_CORRECTION_SOURCE");
    return out;
  }
  async create(ctx: FinanceContext, dto: CorrectionDto, staffRequest = false) {
    const action = staffRequest
      ? ("payment.correction.request" as const)
      : ("finance.correct" as const);
    const result = await runFinance(this.commands, {
      ...ctx,
      action,
      operation: staffRequest ? "correction.request" : "correction.create",
      args: [dto],
      write: async (tx) => {
        // Discovery reads immutable identity only; all amounts/state are read again after the account lock.
        const discovered = await this.source(tx, dto);
        await lockFinance(tx, discovered.clientId);
        if (discovered.paymentId)
          await lockPaymentSource(tx, discovered.paymentId);
        if (discovered.purchaseId)
          await lockPurchaseIds(tx, [discovered.purchaseId]);
        await this.sessions.authorize(tx, ctx.access, [action]);
        const s = await this.source(tx, dto),
          id = randomUUID();
        if (s.installmentId) {
          const i = await tx.installment.findFirst({
            where: { id: s.installmentId, purchaseId: s.purchaseId! },
          });
          if (!i) throw failure(409, "INSTALLMENT_TARGET_MISMATCH");
        }
        if (
          s.purchaseId &&
          (await tx.installmentPlan.findUnique({
            where: { purchaseId: s.purchaseId },
          })) &&
          !s.installmentId
        )
          throw failure(409, "INSTALLMENT_TARGET_REQUIRED");
        const event = await audit(tx, {
          actorId: ctx.access.userId,
          action: "CORRECTION_REQUESTED",
          targetType: "FINANCIAL_CORRECTION",
          targetId: id,
          requestId: ctx.requestId,
          reason: dto.reason,
          redactedDetails: {
            kind: dto.kind,
            clientId: s.clientId,
            amount: s.amount.toFixed(2),
          },
        });
        await tx.financialCorrection.create({
          data: {
            id,
            ...s,
            kind: dto.kind,
            actorId: ctx.access.userId,
            auditId: event.id,
            reason: dto.reason,
            evidenceRef: dto.evidenceRef,
            evidenceExceptionReason: dto.evidenceExceptionReason,
          },
        });
        if (!staffRequest) await this.initiateRow(tx, ctx, id, dto.reason);
        return { status: 201, reference: id };
      },
    });
    return { correctionId: result.reference! };
  }
  private async initiateRow(
    tx: Transaction,
    ctx: FinanceContext,
    id: string,
    reason: string,
  ) {
    const event = await audit(tx, {
      actorId: ctx.access.userId,
      action: "CORRECTION_INITIATED",
      targetType: "FINANCIAL_CORRECTION",
      targetId: id,
      requestId: ctx.requestId,
      reason,
    });
    await tx.correctionInitiation.create({
      data: {
        correctionId: id,
        actorId: ctx.access.userId,
        auditId: event.id,
        reason,
      },
    });
  }
  private async locked(tx: Transaction, ctx: FinanceContext, id: string) {
    const c = await tx.financialCorrection.findUnique({ where: { id } });
    if (!c) throw failure(404, "CORRECTION_NOT_FOUND");
    await lockFinance(tx, c.clientId);
    if (c.paymentId) await lockPaymentSource(tx, c.paymentId);
    const e = c.originalEntryId
      ? await tx.financeEntry.findUniqueOrThrow({
          where: { id: c.originalEntryId },
        })
      : null;
    if (e?.creditLotId)
      await tx.$queryRaw`SELECT public.lock_finance_record('credit',${e.creditLotId}::uuid)`;
    if (c.purchaseId) await lockPurchaseIds(tx, [c.purchaseId]);
    if (c.installmentId)
      await tx.$queryRaw`SELECT public.lock_installment(${c.installmentId}::uuid)`;
    await tx.$queryRaw`SELECT public.lock_finance_record('correction',${id}::uuid)`;
    await this.sessions.authorize(tx, ctx.access, ["finance.correct"]);
    if (await tx.correctionDecision.findUnique({ where: { correctionId: id } }))
      throw failure(409, "CORRECTION_ALREADY_DECIDED");
    return { c, e };
  }
  async initiate(ctx: FinanceContext, id: string, dto: FinanceReasonDto) {
    const r = await runFinance(this.commands, {
      ...ctx,
      action: "finance.correct",
      operation: "correction.initiate",
      args: [id, dto.reason],
      write: async (tx) => {
        await this.locked(tx, ctx, id);
        if (
          await tx.correctionInitiation.findUnique({
            where: { correctionId: id },
          })
        )
          throw failure(409, "CORRECTION_ALREADY_INITIATED");
        await this.initiateRow(tx, ctx, id, dto.reason);
        return { status: 201, reference: id };
      },
    });
    return { correctionId: r.reference! };
  }
  async decide(ctx: FinanceContext, id: string, dto: FinanceDecisionDto) {
    const r = await runFinance(this.commands, {
      ...ctx,
      action: "finance.correct",
      operation: "correction.decide",
      args: [id, dto.decision, dto.reason],
      write: async (tx) => {
        const { c, e } = await this.locked(tx, ctx, id);
        if (
          dto.decision === "APPROVED" &&
          !(await tx.correctionInitiation.findUnique({
            where: { correctionId: id },
          }))
        )
          throw failure(409, "CORRECTION_INITIATION_REQUIRED");
        const event = await audit(tx, {
          actorId: ctx.access.userId,
          action: "CORRECTION_DECIDED",
          targetType: "FINANCIAL_CORRECTION",
          targetId: id,
          requestId: ctx.requestId,
          reason: dto.reason,
          redactedDetails: { decision: dto.decision },
        });
        await tx.correctionDecision.create({
          data: {
            correctionId: id,
            decision: dto.decision,
            actorId: ctx.access.userId,
            auditId: event.id,
            reason: dto.reason,
          },
        });
        if (dto.decision === "APPROVED")
          await postFinance(tx, ctx, {
            clientId: c.clientId,
            kind: (
              {
                UNALLOCATE: "UNALLOCATION",
                REVERSE_ENTRY: "REVERSAL",
                REVERSE_PAYMENT: "PAYMENT_REVERSAL",
                RECEIVABLE_ADJUSTMENT: "RECEIVABLE_ADJUSTMENT",
                PAYMENT_ADJUSTMENT: "PAYMENT_ADJUSTMENT",
              } as Record<string, string>
            )[c.kind],
            amount: c.amount,
            paymentId: c.paymentId,
            purchaseId: c.purchaseId,
            installmentId: c.installmentId,
            correctionId: id,
            creditLotId: e?.creditLotId,
            originalAllocationId: c.allocationId ?? e?.originalAllocationId,
            originalEntryId: c.originalEntryId,
            bucket: e?.bucket,
            evidenceRef: c.evidenceRef,
            evidenceExceptionReason: c.evidenceExceptionReason,
            sourceKey: postingKey(ctx, "correction.decide"),
            reason: dto.reason,
          });
        return { status: 201, reference: id };
      },
    });
    return { correctionId: r.reference! };
  }
}
