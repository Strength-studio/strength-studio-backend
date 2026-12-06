import { Injectable } from "@nestjs/common";
import { Prisma, Role } from "@prisma/client";
import {
  AccessContext,
  lockIdentity,
  Sessions,
} from "../identity/session.service";
import { Database, Transaction } from "../platform/database";
import { failure } from "../platform/http";
import { FinanceQuery } from "./finance.dto";
import { paymentPosition, creditPosition } from "./ledger";

type Collection =
  | "payments"
  | "credit-lots"
  | "history"
  | "corrections"
  | "refunds";
const tables: Record<Collection, string> = {
  payments: "payment",
  "credit-lots": "credit_lot",
  history: "financial_posting",
  corrections: "financial_correction",
  refunds: "refund_case",
};
@Injectable()
export class IntegrityReadService {
  constructor(
    private readonly db: Database,
    private readonly sessions: Sessions,
  ) {}
  private async scope(
    tx: Transaction,
    access: AccessContext,
    collection: Collection,
    q: FinanceQuery,
  ) {
    await this.sessions.authorize(tx, access, [
      collection === "corrections" ? "finance.correct" : "finance.read",
    ]);
    const user = await tx.user.findUniqueOrThrow({
      where: { id: access.userId },
      select: { role: true },
    });
    if (q.overdue) throw failure(400, "INVALID_INPUT");
    if (
      user.role === Role.CLIENT &&
      q.clientId &&
      q.clientId.toLowerCase() !== access.userId
    )
      throw failure(403, "FORBIDDEN");
    return {
      internal: user.role === Role.ADMIN,
      clientId:
        user.role === Role.CLIENT ? access.userId : q.clientId?.toLowerCase(),
    };
  }
  async list(access: AccessContext, collection: Collection, q: FinanceQuery) {
    return this.db.command(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      const scope = await this.scope(tx, access, collection, q),
        table = Prisma.raw(tables[collection]);
      const where = scope.clientId
        ? Prisma.sql`AND client_id=${scope.clientId}::uuid`
        : Prisma.empty;
      if (
        q.after &&
        !(
          await tx.$queryRaw<
            { id: string }[]
          >`SELECT id FROM ${table} WHERE id=${q.after.toLowerCase()}::uuid ${where}`
        ).length
      )
        throw failure(400, "INVALID_FINANCE_CURSOR");
      const rows = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM ${table} WHERE true ${where} ${q.after ? Prisma.sql`AND id>${q.after.toLowerCase()}::uuid` : Prisma.empty} ORDER BY id LIMIT ${(q.limit ?? 50) + 1}`;
      // Source identities are immutable; lock accounts in UUID order before projecting changing balances.
      const owners = await tx.$queryRaw<
        { client_id: string }[]
      >`SELECT DISTINCT client_id FROM ${table} WHERE id IN (${Prisma.join(rows.map((r) => Prisma.sql`${r.id}::uuid`).length ? rows.map((r) => Prisma.sql`${r.id}::uuid`) : [Prisma.sql`NULL::uuid`])}) ORDER BY client_id`;
      for (const owner of owners)
        await tx.$queryRaw`SELECT client_id FROM finance_account WHERE client_id=${owner.client_id}::uuid FOR SHARE`;
      await this.scope(tx, access, collection, q);
      const items = await Promise.all(
        rows
          .slice(0, q.limit ?? 50)
          .map((r) => this.project(tx, collection, r.id, scope.internal)),
      );
      return {
        items,
        nextCursor:
          rows.length > (q.limit ?? 50) ? rows[(q.limit ?? 50) - 1].id : null,
      };
    });
  }
  async detail(access: AccessContext, collection: Collection, id: string) {
    return this.db.command(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      const scope = await this.scope(tx, access, collection, {});
      const table = Prisma.raw(tables[collection]),
        [row] = await tx.$queryRaw<
          { client_id: string }[]
        >`SELECT client_id FROM ${table} WHERE id=${id}::uuid`;
      if (!row || (scope.clientId && row.client_id !== scope.clientId))
        throw failure(404, "FINANCE_RECORD_NOT_FOUND");
      await tx.$queryRaw`SELECT client_id FROM finance_account WHERE client_id=${row.client_id}::uuid FOR SHARE`;
      await this.scope(tx, access, collection, {});
      return this.project(tx, collection, id, scope.internal);
    });
  }
  private async project(
    tx: Transaction,
    c: Collection,
    id: string,
    internal: boolean,
  ): Promise<unknown> {
    if (c === "payments") {
      const p = await tx.payment.findUniqueOrThrow({
          where: { id },
          include: {
            authorization: true,
            identityClaims: {
              include: { namespace: { select: { code: true, label: true } } },
            },
          },
        }),
        b = await paymentPosition(tx, id);
      return {
        id,
        clientId: p.clientId,
        amount: p.amount.toFixed(2),
        effectivePrincipal: internal
          ? b.effective_principal.toFixed(2)
          : undefined,
        currency: "SAR",
        createdAt: p.createdAt,
        status: internal ? p.status : b.authorized ? "AUTHORIZED" : "RECORDED",
        authorized: b.authorized,
        availableAmount: b.available_amount.toFixed(2),
        heldAmount: b.held_amount.toFixed(2),
        creditAmount: b.credit_amount.toFixed(2),
        settledAmount: b.settled_amount.toFixed(2),
        ...(internal
          ? {
              method: p.method,
              reference: p.reference,
              requiresReview: !b.authorized,
              netCashAmount: b.net_cash_amount.toFixed(2),
              restrictedAmount: b.restricted_amount.toFixed(2),
              authorization: p.authorization,
              identityClaims: p.identityClaims.map((a) => ({
                identifier: a.identifier,
                namespace: a.namespace,
              })),
            }
          : {}),
      };
    }
    if (c === "credit-lots") {
      const p = await creditPosition(tx, id);
      return {
        id,
        clientId: p.client_id,
        kind: p.kind,
        paymentId: p.payment_id,
        currency: "SAR",
        balanceAmount: p.balance_amount.toFixed(2),
        heldAmount: p.held_amount.toFixed(2),
        availableAmount: p.available_amount.toFixed(2),
        createdAt: p.created_at,
      };
    }
    if (c === "history") {
      const [p] = await tx.$queryRaw<
        {
          id: string;
          client_id: string;
          kind: string;
          amount: Prisma.Decimal;
          purchase_id: string | null;
          installment_id: string | null;
          created_at: Date;
          actor_id: string;
        }[]
      >`SELECT * FROM financial_posting WHERE id=${id}::uuid`;
      return {
        id,
        clientId: p.client_id,
        kind: p.kind,
        amount: p.amount?.toFixed(2) ?? null,
        currency: "SAR",
        purchaseId: p.purchase_id,
        installmentId: p.installment_id,
        createdAt: p.created_at,
        ...(internal ? { actorId: p.actor_id } : {}),
      };
    }
    if (c === "corrections") {
      const p = await tx.financialCorrection.findUniqueOrThrow({
        where: { id },
        include: {
          initiation: true,
          decision: true,
          posting: { select: { id: true } },
        },
      });
      return {
        ...p,
        amount: p.amount.toFixed(2),
        status:
          p.decision?.decision ?? (p.initiation ? "INITIATED" : "REQUESTED"),
      };
    }
    const p = await tx.refundCase.findUniqueOrThrow({
      where: { id },
      include: {
        decision: true,
        execution: true,
        resolutions: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 20,
        },
        entries: {
          orderBy: { createdAt: "desc" },
          take: 20,
          select: { id: true, kind: true, amount: true, createdAt: true },
        },
      },
    });
    const resolution =
      p.resolutions.find((r) => r.state !== "UNCERTAIN") ?? p.resolutions[0];
    const status =
      resolution?.state ??
      (p.execution
        ? "EXECUTION_CLAIMED"
        : (p.decision?.decision ?? "REQUESTED"));
    return {
      id,
      clientId: p.clientId,
      paymentId: p.paymentId,
      creditLotId: p.creditLotId,
      bucket: p.bucket,
      requestedAmount: p.requestedAmount.toFixed(2),
      approvedAmount: p.decision?.amount.toFixed(2) ?? null,
      currency: "SAR",
      status,
      createdAt: p.createdAt,
      entries: p.entries.map((e) => ({ ...e, amount: e.amount.toFixed(2) })),
      ...(internal
        ? {
            reason: p.reason,
            actorId: p.actorId,
            auditId: p.auditId,
            decision: p.decision
              ? { ...p.decision, amount: p.decision.amount.toFixed(2) }
              : null,
            execution: p.execution,
            resolutions: p.resolutions.map((r) => ({
              ...r,
              actualAmount: r.actualAmount.toFixed(2),
            })),
          }
        : { actualAmount: resolution?.actualAmount.toFixed(2) ?? "0.00" }),
    };
  }
  async reconciliation(access: AccessContext) {
    return this.db.command(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      await this.sessions.authorize(tx, access, ["finance.reconcile"]);
      // One SQL snapshot. Independent source totals are compared with the canonical projection;
      // the report never creates authorization, allocation, corrections or balancing entries.
      const [row] = await tx.$queryRaw<
        { report: Prisma.JsonObject }[]
      >`WITH sources AS (
    SELECT p.id,p.amount,p.status,a.id IS NOT NULL authorized,
      COALESCE((SELECT sum(x.amount) FROM finance_entry x WHERE x.payment_id=p.id AND x.kind='PAYMENT_ADJUSTMENT'),0)+
      COALESCE((SELECT sum(x.amount) FROM finance_entry x JOIN finance_entry o ON x.original_entry_id=o.id WHERE x.payment_id=p.id AND x.kind='REVERSAL' AND o.kind='PAYMENT_ADJUSTMENT'),0) adjusted,
      COALESCE((SELECT sum(x.amount) FROM payment_allocation x WHERE x.payment_id=p.id),0) allocations,
      COALESCE((SELECT sum(x.amount) FROM finance_entry x WHERE x.payment_id=p.id AND x.kind='UNALLOCATION'),0)+COALESCE((SELECT sum(x.amount) FROM finance_entry x JOIN finance_entry o ON o.id=x.original_entry_id WHERE x.payment_id=p.id AND x.kind='REVERSAL' AND o.kind='UNALLOCATION'),0) released
    FROM payment p LEFT JOIN payment_authorization a ON a.payment_id=p.id
   ), issues AS (
    SELECT 'INVALID_FROZEN_PRICE' code,p.id FROM purchase p WHERE jsonb_typeof(p.terms->'price') IS DISTINCT FROM 'string' OR p.terms->>'price' !~ '^(0|[1-9][0-9]{0,14})[.][0-9]{2}$' OR p.terms->>'currency' IS DISTINCT FROM 'SAR'
    UNION ALL SELECT 'LEGACY_AUTHORIZATION_REVIEW' code,p.id FROM sources p WHERE NOT authorized AND allocations-released<>0
    UNION ALL SELECT 'SOURCE_CONSERVATION',p.id FROM payment_position p WHERE authorized AND (net_cash_amount<>unapplied_amount+credit_amount+settled_amount+restricted_amount OR available_amount<0 OR credit_amount<0 OR restricted_amount<0)
    UNION ALL SELECT 'SOURCE_SETTLEMENT_MISMATCH',p.id FROM payment_position p JOIN sources s ON s.id=p.id WHERE p.settled_amount<>s.allocations-s.released+COALESCE((SELECT sum(x.amount) FROM finance_source x WHERE x.payment_id=p.id AND x.effective_kind='CREDIT_APPLY'),0)
    UNION ALL SELECT 'PURCHASE_CAP',id FROM purchase_position WHERE settled_amount<0 OR outstanding_amount<0 OR obligation_amount<0
    UNION ALL SELECT 'CREDIT_CAP',id FROM credit_position WHERE balance_amount<0 OR available_amount<0
    UNION ALL SELECT 'CREDIT_ORIGIN_MISSING',l.id FROM credit_lot l WHERE NOT EXISTS(SELECT 1 FROM finance_entry e WHERE e.credit_lot_id=l.id AND e.kind IN ('CREDIT_GRANT','CREDIT_CONVERT'))
    UNION ALL SELECT 'PAYOUT_POST_MISMATCH',r.id FROM refund_resolution r WHERE r.state IN ('PAID','PARTIAL') AND NOT EXISTS(SELECT 1 FROM finance_entry e WHERE e.resolution_id=r.id AND e.kind='REFUND_PAID' AND e.amount=r.actual_amount)
   ) SELECT jsonb_build_object('currency','SAR','asOf',clock_timestamp(),
    'recordedAmount',(SELECT COALESCE(sum(amount),0)::text FROM sources),'verifiedAmount',(SELECT COALESCE(sum(amount),0)::text FROM sources WHERE status='VERIFIED'),
    'authorizedOriginalAmount',(SELECT COALESCE(sum(amount),0)::text FROM sources WHERE authorized),'authorizedCorrectedPrincipal',(SELECT COALESCE(sum(amount+adjusted),0)::text FROM sources WHERE authorized),
    'approvedRefundHoldAmount',(SELECT COALESCE(sum(amount),0)::text FROM refund_hold),
    'actualPayoutAmount',(SELECT COALESCE(sum(actual_amount),0)::text FROM refund_resolution WHERE state IN ('PAID','PARTIAL')),
    'returnedPayoutAmount',(SELECT COALESCE(sum(amount),0)::text FROM finance_entry WHERE kind='REFUND_RETURNED'),
    'manualCreditGranted',(SELECT COALESCE(sum(amount),0)::text FROM finance_source WHERE effective_kind='CREDIT_GRANT'),
    'outstandingReceivable',(SELECT COALESCE(sum(outstanding_amount),0)::text FROM purchase_position),
    'issueCount',(SELECT count(*) FROM issues),'issues',COALESCE((SELECT jsonb_agg(x) FROM(SELECT * FROM issues ORDER BY code,id LIMIT 200)x),'[]'::jsonb)) report`;
      return row.report;
    });
  }
}
