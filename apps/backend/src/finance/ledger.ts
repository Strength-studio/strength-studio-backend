import { Commands } from "../platform/commands";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { AccessContext } from "../identity/session.service";
import { audit } from "../platform/audit";
import { Transaction } from "../platform/database";
import { failure } from "../platform/http";
export type FinanceContext = {
  access: AccessContext;
  key?: string;
  requestId: string;
};
export type PaymentPosition = {
  id: string;
  client_id: string;
  amount: Prisma.Decimal;
  authorized: boolean;
  unapplied_amount: Prisma.Decimal;
  held_amount: Prisma.Decimal;
  available_amount: Prisma.Decimal;
  credit_amount: Prisma.Decimal;
  settled_amount: Prisma.Decimal;
  restricted_amount: Prisma.Decimal;
  net_cash_amount: Prisma.Decimal;
  effective_principal: Prisma.Decimal;
};
export type CreditPosition = {
  id: string;
  client_id: string;
  kind: "MANUAL" | "CASH";
  payment_id: string | null;
  balance_amount: Prisma.Decimal;
  held_amount: Prisma.Decimal;
  available_amount: Prisma.Decimal;
  created_at: Date;
};
export type PurchasePosition = {
  id: string;
  client_id: string;
  obligation_amount: Prisma.Decimal;
  settled_amount: Prisma.Decimal;
  outstanding_amount: Prisma.Decimal;
  eligible_settled_amount: Prisma.Decimal;
};
export async function lockFinance(tx: Transaction, clientId: string) {
  if (
    !(await tx.clientProfile.findFirst({
      where: { userId: clientId, user: { role: "CLIENT" } },
      select: { userId: true },
    }))
  )
    throw failure(404, "CLIENT_NOT_FOUND");
  await tx.financeAccount.createMany({
    data: { clientId, currency: "SAR" },
    skipDuplicates: true,
  });
  await tx.$queryRaw`SELECT client_id FROM finance_account WHERE client_id=${clientId}::uuid FOR NO KEY UPDATE`;
}
export async function paymentPosition(tx: Transaction, id: string) {
  const [row] = await tx.$queryRaw<
    PaymentPosition[]
  >`SELECT * FROM payment_position WHERE id=${id}::uuid`;
  if (!row) throw failure(404, "PAYMENT_NOT_FOUND");
  return row;
}
export async function creditPosition(tx: Transaction, id: string) {
  const [row] = await tx.$queryRaw<
    CreditPosition[]
  >`SELECT * FROM credit_position WHERE id=${id}::uuid`;
  if (!row) throw failure(404, "CREDIT_LOT_NOT_FOUND");
  return row;
}
export async function purchasePosition(tx: Transaction, id: string) {
  const [row] = await tx.$queryRaw<
    PurchasePosition[]
  >`SELECT * FROM purchase_position WHERE id=${id}::uuid`;
  if (!row) throw failure(404, "PURCHASE_NOT_FOUND");
  return row;
}
export async function lockPaymentSource(tx: Transaction, id: string) {
  const source = await tx.payment.findUnique({
    where: { id },
    select: { clientId: true },
  });
  if (!source) throw failure(404, "PAYMENT_NOT_FOUND");
  await lockFinance(tx, source.clientId);
  await tx.$queryRaw`SELECT id FROM payment WHERE id=${id}::uuid FOR NO KEY UPDATE`;
  return source.clientId;
}
export function postingKey(
  ctx: FinanceContext,
  operation: string,
  suffix = "",
) {
  return (
    operation +
    ":" +
    ctx.access.userId +
    ":" +
    ctx.key +
    (suffix ? ":" + suffix : "")
  );
}
export function money(value: string) {
  const amount = new Prisma.Decimal(value);
  if (
    !amount.gt(0) ||
    amount.gte("1000000000000000") ||
    amount.decimalPlaces() > 2
  )
    throw failure(400, "INVALID_INPUT");
  return amount;
}
export type Posting = Omit<
  Prisma.FinanceEntryUncheckedCreateInput,
  "id" | "actorId" | "auditId" | "currency" | "createdAt"
>;
export async function postFinance(
  tx: Transaction,
  ctx: FinanceContext,
  data: Posting,
) {
  const id = randomUUID();
  const references = Object.fromEntries(
    Object.entries(data).filter(
      ([key, value]) =>
        [
          "clientId",
          "kind",
          "paymentId",
          "creditLotId",
          "purchaseId",
          "installmentId",
          "refundId",
          "originalAllocationId",
          "originalEntryId",
          "correctionId",
          "resolutionId",
          "bucket",
        ].includes(key) && value !== undefined,
    ),
  );
  const event = await audit(tx, {
    actorId: ctx.access.userId,
    action: "FINANCE_POSTED",
    targetType: "FINANCE_ENTRY",
    targetId: id,
    requestId: ctx.requestId,
    reason: data.reason ?? undefined,
    redactedDetails: {
      ...references,
      amount: new Prisma.Decimal(String(data.amount)).toFixed(2),
      currency: "SAR",
      policyRef: "M23-FINANCE-v1",
    } as Prisma.InputJsonObject,
  });
  const [entry] = await tx.$queryRaw<
    { id: string }[]
  >`INSERT INTO finance_entry(id,client_id,kind,amount,payment_id,credit_lot_id,purchase_id,installment_id,refund_id,resolution_id,original_allocation_id,original_entry_id,correction_id,bucket,source_key,reason,evidence_ref,evidence_exception_reason,effective_at,actor_id,audit_id)
 VALUES(${id}::uuid,${data.clientId}::uuid,${data.kind},${new Prisma.Decimal(String(data.amount))},${data.paymentId ?? null}::uuid,${data.creditLotId ?? null}::uuid,${data.purchaseId ?? null}::uuid,${data.installmentId ?? null}::uuid,${data.refundId ?? null}::uuid,${data.resolutionId ?? null}::uuid,${data.originalAllocationId ?? null}::uuid,${data.originalEntryId ?? null}::uuid,${data.correctionId ?? null}::uuid,${data.bucket ?? null},${data.sourceKey},${data.reason ?? null},${data.evidenceRef ?? null},${data.evidenceExceptionReason ?? null},${data.effectiveAt ?? null}::timestamptz,${ctx.access.userId}::uuid,${event.id}::uuid) RETURNING id`;
  return entry;
}
export async function requireAvailableTarget(
  tx: Transaction,
  purchaseId: string,
  installmentId: string | undefined,
  clientId: string,
  amount: Prisma.Decimal,
) {
  const p = await purchasePosition(tx, purchaseId);
  if (p.client_id !== clientId)
    throw failure(409, "PAYMENT_PURCHASE_CLIENT_MISMATCH");
  if (amount.gt(p.outstanding_amount))
    throw failure(409, "PAYMENT_ALLOCATION_EXCEEDS_PURCHASE_PRICE");
  const plan = await tx.installmentPlan.findUnique({
    where: { purchaseId },
    select: { id: true },
  });
  if (plan && !installmentId) throw failure(409, "INSTALLMENT_TARGET_REQUIRED");
  if (installmentId) {
    await tx.$queryRaw`SELECT public.lock_installment(${installmentId}::uuid)`;
    const [i] = await tx.$queryRaw<
      { outstanding_amount: Prisma.Decimal }[]
    >`SELECT outstanding_amount FROM installment_position WHERE id=${installmentId}::uuid AND purchase_id=${purchaseId}::uuid`;
    if (!i) throw failure(409, "INSTALLMENT_TARGET_MISMATCH");
    if (amount.gt(i.outstanding_amount))
      throw failure(409, "INSTALLMENT_OVERALLOCATED");
  }
}
export async function lockPurchaseIds(tx: Transaction, ids: string[]) {
  for (const id of [...new Set(ids)].sort()) {
    const [row] = await tx.$queryRaw<
      { locked: boolean }[]
    >`SELECT public.lock_purchase_for_activation(${id}::uuid) AS locked`;
    if (!row.locked) throw failure(404, "PURCHASE_NOT_FOUND");
  }
}

export async function runFinance(
  commands: Commands,
  input: Parameters<Commands["run"]>[0],
) {
  try {
    return await commands.run(input);
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2002" ||
        error.code === "P2004" ||
        (error.code === "P2010" &&
          (String(error.meta?.code).startsWith("SF") ||
            error.meta?.code === "P0001" ||
            error.meta?.code === "23505" ||
            error.meta?.code === "23514")))
    )
      throw failure(409, "FINANCIAL_SOURCE_CONFLICT");
    throw error;
  }
}
