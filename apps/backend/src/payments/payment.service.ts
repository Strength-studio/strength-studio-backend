import { randomUUID } from "node:crypto";
import {
  lockFinance,
  lockPaymentSource,
  paymentPosition,
  postingKey,
  purchasePosition,
  requireAvailableTarget,
} from "../finance/ledger";
import { AuthorizePaymentDto } from "../finance/integrity.dto";
import { Injectable } from "@nestjs/common";
import {
  AuditAction,
  AuditTarget,
  PaymentStatus,
  Prisma,
  PurchaseType,
  Role,
} from "@prisma/client";
import { AccessContext, Sessions } from "../identity/session.service";
import { audit } from "../platform/audit";
import { Commands } from "../platform/commands";
import { databaseTime } from "../platform/database";
import { failure } from "../platform/http";
import {
  AllocatePaymentDto,
  PaymentAllocationDto,
  RecordPaymentDto,
} from "./payment.dto";

const action = "payment.record";

@Injectable()
export class PaymentService {
  constructor(
    private readonly commands: Commands,
    private readonly sessions: Sessions,
  ) {}

  async record(
    access: AccessContext,
    requestId: string,
    key: string | undefined,
    dto: RecordPaymentDto,
  ) {
    if (
      (dto.receiptNamespaceId === undefined) !==
      (dto.receiptIdentifier === undefined)
    )
      throw failure(400, "INVALID_INPUT");
    const receiptNamespaceId = dto.receiptNamespaceId?.toLowerCase();
    const clientId = dto.clientId.toLowerCase();
    const intakeId = dto.intakeId.toLowerCase();
    const amount = new Prisma.Decimal(dto.amount);
    if (!amount.gt(0)) throw failure(400, "INVALID_INPUT");
    const receivedAt = new Date(dto.receivedAt);
    if (
      !Number.isFinite(receivedAt.valueOf()) ||
      receivedAt.getUTCFullYear() < 1
    )
      throw failure(400, "INVALID_INPUT");
    const { currency, method, reference = null, evidence = null } = dto;
    const outcome = await this.commands.run({
      access,
      action,
      key,
      targetUser: clientId,
      args: [
        clientId,
        intakeId,
        amount.toFixed(2),
        currency,
        method,
        receivedAt.toISOString(),
        reference,
        evidence,
        ...(receiptNamespaceId
          ? [receiptNamespaceId, dto.receiptIdentifier]
          : []),
      ],
      scope: async (tx) => {
        const client = await tx.clientProfile.findFirst({
          where: { userId: clientId, user: { role: Role.CLIENT } },
          select: { userId: true },
        });
        if (!client) throw failure(404, "CLIENT_NOT_FOUND");
      },
      write: async (tx) => {
        await lockFinance(tx, clientId);
        const paymentId = randomUUID();
        if (receiptNamespaceId) {
          await tx.$queryRaw`SELECT id FROM receipt_namespace WHERE id=${receiptNamespaceId}::uuid FOR SHARE`;
          const namespace = await tx.receiptNamespace.findUnique({
            where: { id: receiptNamespaceId },
          });
          if (
            !namespace ||
            namespace.disabledAt ||
            namespace.method !== dto.method
          )
            throw failure(409, "RECEIPT_NAMESPACE_NOT_ELIGIBLE");
          const claimed = await tx.paymentIdentityClaim.createMany({
            data: {
              namespaceId: receiptNamespaceId,
              identifier: dto.receiptIdentifier!,
              paymentId,
            },
            skipDuplicates: true,
          });
          await this.sessions.authorize(tx, access, [action]);
          if (!claimed.count) throw failure(409, "PAYMENT_IDENTITY_EXISTS");
        }
        const createdAt = await databaseTime(tx);
        if (receivedAt > createdAt) throw failure(400, "INVALID_INPUT");
        const payment = await tx.payment
          .create({
            data: {
              id: paymentId,
              clientId,
              intakeId,
              amount,
              currency,
              method,
              receivedAt,
              createdAt,
              reference,
              evidence,
              recordedById: access.userId,
            },
            select: { id: true },
          })
          .catch((error) => {
            if (
              error instanceof Prisma.PrismaClientKnownRequestError &&
              error.code === "P2002" &&
              Array.isArray(error.meta?.target) &&
              error.meta.target.includes("intake_id")
            ) {
              throw failure(409, "PAYMENT_INTAKE_EXISTS");
            }
            throw error;
          });
        // The unique intake check can wait on a concurrent recording for another Client.
        await this.sessions.authorize(tx, access, [action]);
        await audit(tx, {
          actorId: access.userId,
          requestId,
          targetId: payment.id,
          action: AuditAction.PAYMENT_RECORDED,
          targetType: AuditTarget.PAYMENT,
        });
        return { status: 201, reference: payment.id };
      },
    });
    return { paymentId: outcome.reference!, status: PaymentStatus.UNVERIFIED };
  }

  async verify(
    access: AccessContext,
    requestId: string,
    key: string | undefined,
    id: string,
  ) {
    const paymentId = id.toLowerCase();
    const action = "payment.verify";
    const outcome = await this.commands.run({
      access,
      action,
      key,
      args: [paymentId],
      write: async (tx) => {
        await lockPaymentSource(tx, paymentId);
        const [payment] = await tx.$queryRaw<{ status: PaymentStatus }[]>`
          SELECT status FROM payment WHERE id = ${paymentId}::uuid FOR UPDATE`;
        // Recheck authorization after waiting for a competing verification.
        await this.sessions.authorize(tx, access, [action]);
        if (!payment) throw failure(404, "PAYMENT_NOT_FOUND");
        if (payment.status !== PaymentStatus.UNVERIFIED)
          throw failure(409, "PAYMENT_NOT_UNVERIFIED");
        const verifiedAt = await databaseTime(tx);
        await tx.payment.update({
          where: { id: paymentId },
          data: {
            status: PaymentStatus.VERIFIED,
            verifiedById: access.userId,
            verifiedAt,
          },
          select: { id: true },
        });
        await audit(tx, {
          actorId: access.userId,
          requestId,
          targetId: paymentId,
          action: AuditAction.PAYMENT_VERIFIED,
          targetType: AuditTarget.PAYMENT,
        });
        return { status: 200, reference: paymentId };
      },
    });
    return { paymentId: outcome.reference!, status: PaymentStatus.VERIFIED };
  }

  async authorize(
    access: AccessContext,
    requestId: string,
    key: string | undefined,
    id: string,
    dto: AuthorizePaymentDto,
  ) {
    const paymentId = id.toLowerCase();
    await this.commands.run({
      access,
      action: "payment.authorize",
      key,
      args: [paymentId, dto.evidenceExceptionReason ?? null],
      write: async (tx) => {
        await lockPaymentSource(tx, paymentId);
        await this.sessions.authorize(tx, access, ["payment.authorize"]);
        const receipt = await tx.payment.findUniqueOrThrow({
          where: { id: paymentId },
          select: { status: true },
        });
        if (receipt.status !== "VERIFIED")
          throw failure(409, "PAYMENT_NOT_VERIFIED");
        if (await tx.paymentAuthorization.findUnique({ where: { paymentId } }))
          throw failure(409, "PAYMENT_ALREADY_AUTHORIZED");
        if (
          !(await tx.paymentIdentityClaim.findFirst({
            where: { paymentId },
            select: { id: true },
          })) &&
          !dto.evidenceExceptionReason
        )
          throw failure(409, "PAYMENT_EVIDENCE_REVIEW_REQUIRED");
        const authorizationId = randomUUID();
        const event = await audit(tx, {
          actorId: access.userId,
          action: "PAYMENT_AUTHORIZED",
          targetType: "PAYMENT_AUTHORIZATION",
          targetId: authorizationId,
          requestId,
          reason: dto.evidenceExceptionReason,
          redactedDetails: { paymentId, policyRef: "M23-FINANCE-v1" },
        });
        await tx.paymentAuthorization.create({
          data: {
            id: authorizationId,
            paymentId,
            actorId: access.userId,
            auditId: event.id,
            evidenceExceptionReason: dto.evidenceExceptionReason,
          },
        });
        return { status: 200, reference: authorizationId };
      },
    });
    return { paymentId, status: "AUTHORIZED" as const };
  }

  async allocate(
    access: AccessContext,
    requestId: string,
    key: string | undefined,
    id: string,
    dto: AllocatePaymentDto,
  ): Promise<PaymentAllocationDto> {
    const paymentId = id.toLowerCase();
    const purchaseId = dto.purchaseId.toLowerCase();
    const installmentId = dto.installmentId?.toLowerCase();
    const requestedAmount = new Prisma.Decimal(dto.amount);
    if (!requestedAmount.gt(0)) throw failure(400, "INVALID_INPUT");
    const amount = requestedAmount.toFixed(2);
    const action = "payment.allocate";
    const outcome = await this.commands.run({
      access,
      action,
      key,
      args: [
        paymentId,
        purchaseId,
        amount,
        ...(installmentId ? [installmentId] : []),
      ],
      write: async (tx) => {
        await lockPaymentSource(tx, paymentId);
        // Lock receipt before purchase, matching the allocation trigger and activation's purchase lock.
        const [receipt] = await tx.$queryRaw<
          { clientId: string; status: PaymentStatus; amount: Prisma.Decimal }[]
        >`
          SELECT client_id AS "clientId", status, amount FROM payment WHERE id = ${paymentId}::uuid FOR NO KEY UPDATE`;
        if (!receipt) throw failure(404, "PAYMENT_NOT_FOUND");
        if (receipt.status !== PaymentStatus.VERIFIED)
          throw failure(409, "PAYMENT_NOT_VERIFIED");
        const sourcePosition = await paymentPosition(tx, paymentId);
        if (!sourcePosition.authorized)
          throw failure(409, "PAYMENT_NOT_AUTHORIZED");
        const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`
          SELECT public.lock_purchase_for_activation(${purchaseId}::uuid) AS locked`;
        if (!locked) throw failure(404, "PURCHASE_NOT_FOUND");
        await this.sessions.authorize(tx, access, [action]);
        const purchase = await tx.purchase.findUniqueOrThrow({
          where: { id: purchaseId },
          select: { clientId: true, type: true, terms: true },
        });
        if (purchase.clientId !== receipt.clientId)
          throw failure(409, "PAYMENT_PURCHASE_CLIENT_MISMATCH");
        if (requestedAmount.gt(sourcePosition.available_amount))
          throw failure(409, "PAYMENT_ALLOCATION_EXCEEDS_AVAILABLE");
        const terms = purchase.terms as {
          price?: unknown;
          currency?: unknown;
        } | null;
        if (
          typeof terms?.price !== "string" ||
          !/^(?:0|[1-9][0-9]{0,14})\.[0-9]{2}$/.test(terms.price) ||
          terms.currency !== "SAR"
        )
          throw failure(500, "INTERNAL_ERROR");
        await requireAvailableTarget(
          tx,
          purchaseId,
          installmentId,
          receipt.clientId,
          requestedAmount,
        );
        // The trigger independently checks receipt eligibility, ownership and remaining receipt funds.
        const [allocation] = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO payment_allocation (payment_id, purchase_id, amount, allocated_by, installment_id, posting_key)
          VALUES (${paymentId}::uuid, ${purchaseId}::uuid, ${requestedAmount}, ${access.userId}::uuid, ${installmentId ?? null}::uuid, ${postingKey({ access, key, requestId }, action)})
          RETURNING id`.catch((error) => {
          if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === "P2010"
          ) {
            switch (error.meta?.code) {
              case "SS001":
                throw failure(404, "PAYMENT_NOT_FOUND");
              case "SS002":
                throw failure(404, "PURCHASE_NOT_FOUND");
              case "SS003":
                throw failure(409, "PAYMENT_NOT_VERIFIED");
              case "SS004":
                throw failure(409, "PAYMENT_PURCHASE_CLIENT_MISMATCH");
              case "SS010":
                throw failure(409, "PAYMENT_NOT_AUTHORIZED");
              case "23505":
                throw failure(409, "POSTING_ALREADY_EXISTS");
              case "SS006":
                throw failure(409, "PAYMENT_ALLOCATION_EXCEEDS_PURCHASE_PRICE");
              case "SS007":
                throw failure(409, "INSTALLMENT_TARGET_REQUIRED");
              case "SS008":
                throw failure(409, "INSTALLMENT_TARGET_MISMATCH");
              case "SS009":
                throw failure(409, "INSTALLMENT_OVERALLOCATED");
              case "SS005":
                throw failure(409, "PAYMENT_ALLOCATION_EXCEEDS_AVAILABLE");
            }
          }
          throw error;
        });
        await this.sessions.authorize(tx, access, [action]);
        await audit(tx, {
          actorId: access.userId,
          requestId,
          targetId: allocation.id,
          action: AuditAction.PAYMENT_ALLOCATED,
          targetType: AuditTarget.PAYMENT_ALLOCATION,
          redactedDetails: {
            paymentId,
            purchaseId,
            ...(installmentId ? { installmentId } : {}),
          },
        });
        return { status: 201, reference: allocation.id };
      },
    });
    return {
      allocationId: outcome.reference!,
      paymentId,
      purchaseId,
      amount,
      currency: "SAR",
      ...(installmentId ? { installmentId } : {}),
    };
  }
}
