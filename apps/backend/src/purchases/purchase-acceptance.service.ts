import { Injectable } from '@nestjs/common';
import { AccountState, AuditAction, AuditTarget, Prisma, PurchaseType, Role } from '@prisma/client';
import { unitBalance } from '../entitlements/entitlement.service';
import { AccessContext, Sessions } from '../identity/session.service';
import { effectiveStatus, projectionFields } from '../memberships/state';
import { audit } from '../platform/audit';
import { Commands } from '../platform/commands';
import { Database, databaseTime } from '../platform/database';
import { failure } from '../platform/http';
import { AcceptPackageDto } from './purchase-acceptance.dto';

const action = 'purchase.accept_record';

@Injectable()
export class PurchaseAcceptanceService {
  constructor(private readonly db: Database, private readonly commands: Commands, private readonly sessions: Sessions) {}

  async acceptComplimentary(access: AccessContext, requestId: string, key: string | undefined, dto: AcceptPackageDto) {
    const acceptanceId = await this.record(PurchaseType.COMPLIMENTARY, access, requestId, key, dto);
    const membership = await this.db.membership.findFirstOrThrow({
      where: { purchase: { acceptance: { id: acceptanceId } } }, select: { id: true, purchaseId: true },
    });
    // The acceptance response describes issuance, including on replay after activation.
    return { purchaseId: membership.purchaseId, acceptanceId, membershipId: membership.id, status: 'PENDING_ACTIVATION' as const };
  }

  async acceptPositivePrice(access: AccessContext, requestId: string, key: string | undefined, dto: AcceptPackageDto) {
    return { purchaseId: await this.record(PurchaseType.POSITIVE_PRICE, access, requestId, key, dto) };
  }

  private async record(type: PurchaseType, access: AccessContext, requestId: string, key: string | undefined, dto: AcceptPackageDto) {
    const complimentary = type === PurchaseType.COMPLIMENTARY;
    const operation = complimentary ? 'purchase.accept-complimentary' : 'purchase.accept-positive-price';
    const clientId = dto.clientId.toLowerCase();
    const packageId = dto.packageId.toLowerCase();
    const packageVersionId = dto.packageVersionId.toLowerCase();
    const { agreementMethod, agreementEvidence, purpose } = dto;
    const outcome = await this.commands.run({
      access, action, operation, key, targetUser: clientId,
      args: [clientId, packageId, packageVersionId, agreementMethod, agreementEvidence, purpose],
      scope: async tx => {
        const client = await tx.clientProfile.findFirst({
          where: { userId: clientId, user: { role: Role.CLIENT } }, select: { userId: true },
        });
        if (!client) throw failure(404, 'CLIENT_NOT_FOUND');
      },
      write: async tx => {
        if (!complimentary && !await tx.clientProfile.findFirst({
          where: { userId: clientId, user: { role: Role.CLIENT, accountState: AccountState.ACTIVE } }, select: { userId: true },
        })) throw failure(409, 'CLIENT_NOT_ACTIVE');
        // Catalog writes lock the parent before the version. Hold both through commit.
        const [offer] = await tx.$queryRaw<{ archived_at: Date | null }[]>`
          SELECT archived_at FROM package WHERE id = ${packageId}::uuid FOR SHARE`;
        const [version] = await tx.$queryRaw<{
          price: Prisma.Decimal; currency: string; published_at: Date | null; superseded_at: Date | null;
        }[]>`
          SELECT price, currency, published_at, superseded_at FROM package_version
          WHERE package_id = ${packageId}::uuid AND id = ${packageVersionId}::uuid FOR SHARE`;
        await this.sessions.authorize(tx, access, [action]);
        if (!offer || !version) throw failure(404, 'CATALOG_VERSION_NOT_FOUND');
        // The current catalog contains only public offers. Issued terms and eligibility are immutable.
        const eligiblePrice = complimentary ? version.currency === 'SAR' && version.price.isZero() : version.price.gt(0);
        if (offer.archived_at || !version.published_at || version.superseded_at || !eligiblePrice) {
          throw failure(409, 'CATALOG_VERSION_NOT_ELIGIBLE');
        }
        const [{ terms }] = await tx.$queryRaw<{ terms: Prisma.InputJsonObject }[]>`
          SELECT public.purchase_terms_for_version(${packageVersionId}::uuid) AS terms`;
        const acceptedAt = await databaseTime(tx);
        // F-11: Allow repeat renewal purchases once all prior purchases of this packageVersionId
        // are expired, terminated, or exhausted (0 session balance and 0 active commitments),
        // while still preventing duplicate active/pending purchases under targetUser lock.
        const priorPurchases = await tx.purchase.findMany({
          where: { clientId, packageVersionId, type },
          select: {
            id: true,
            membership: {
              select: {
                id: true,
                initialSessionAllowance: true,
                ...projectionFields,
              },
            },
          },
        });
        for (const prior of priorPurchases) {
          const m = prior.membership;
          if (!m) {
            throw failure(
              409,
              complimentary
                ? 'COMPLIMENTARY_ACCEPTANCE_EXISTS'
                : 'POSITIVE_PRICE_ACCEPTANCE_EXISTS',
            );
          }
          const st = effectiveStatus(m, acceptedAt);
          if (st === 'EXPIRED' || st === 'TERMINATED') continue;
          if (st === 'ACTIVE' && m.initialSessionAllowance !== null) {
            const [bal, commitments] = await Promise.all([
              unitBalance(tx, m.id),
              tx.booking.count({
                where: {
                  membershipId: m.id,
                  status: 'CONFIRMED',
                  scheduledSession: { cancelledAt: null },
                  verification: null,
                },
              }),
            ]);
            if (bal <= 0 && commitments === 0) continue;
          }
          throw failure(
            409,
            complimentary
              ? 'COMPLIMENTARY_ACCEPTANCE_EXISTS'
              : 'POSITIVE_PRICE_ACCEPTANCE_EXISTS',
          );
        }
        const purchase = await tx.purchase.create({
          data: {
            clientId, packageVersionId, type, acceptedById: access.userId,
            acceptedAt, createdAt: acceptedAt, terms,
            acceptance: { create: { agreementMethod, agreementEvidence, purpose } },
            membership: complimentary ? { create: { createdAt: acceptedAt } } : undefined,
          },
          select: { id: true, acceptance: { select: { id: true } } },
        }).catch(error => {
          const isUniqueConflict =
            error instanceof Prisma.PrismaClientKnownRequestError &&
            (error.code === 'P2002' ||
              (error.code === 'P2010' && error.meta?.code === '23505'));
          if (isUniqueConflict) {
            throw failure(409, complimentary ? 'COMPLIMENTARY_ACCEPTANCE_EXISTS' : 'POSITIVE_PRICE_ACCEPTANCE_EXISTS');
          }
          throw error;
        });
        const acceptanceId = purchase.acceptance!.id;
        await audit(tx, {
          actorId: access.userId, requestId, targetId: complimentary ? acceptanceId : purchase.id,
          action: AuditAction.PURCHASE_ACCEPTED_RECORDED,
          targetType: complimentary ? AuditTarget.COMPLIMENTARY_ACCEPTANCE : AuditTarget.PURCHASE,
          redactedDetails: { packageVersionId, agreementMethod, ...(complimentary ? { purchaseId: purchase.id } : { acceptanceId }) },
        });
        // Keep acceptance IDs in replay records so pre-migration keys can return the original result.
        return { status: 201, reference: complimentary ? acceptanceId : purchase.id };
      },
    });

    return outcome.reference!;
  }
}
