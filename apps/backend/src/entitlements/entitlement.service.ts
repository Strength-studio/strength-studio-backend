import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Prisma, Role } from '@prisma/client';
import {
  AccessContext,
  lockIdentity,
  Sessions,
} from '../identity/session.service';
import { Commands } from '../platform/commands';
import { Database, databaseTime, Transaction } from '../platform/database';
import { audit } from '../platform/audit';
import { failure } from '../platform/http';
import { dateOnly, riyadhDate } from '../platform/riyadh-calendar';
import {
  effectiveStatus,
  effectiveThrough,
  lifecycleCovers,
  projectionFields,
} from '../memberships/state';
import {
  hasCompetingRenewal,
  lockClientForMembership,
} from '../memberships/renewal-guard';
import { AdjustmentDto, EntitlementQuery } from './entitlement.dto';
export const entitlementPolicy = 'M23-S5-ATTENDED-v1';
export const entitlementMembershipFields = {
  id: true,
  purchaseId: true,
  initialSessionAllowance: true,
  activatedAt: true,
  ...projectionFields,
  purchase: {
    select: {
      clientId: true,
      packageVersionId: true,
      type: true,
      terms: true,
    },
  },
  suspensions: { select: { startsOn: true, resumeOn: true } },
} satisfies Prisma.MembershipSelect;
export type EntitlementMembership = Prisma.MembershipGetPayload<{
  select: typeof entitlementMembershipFields;
}>;
export async function unitBalance(tx: Transaction, id: string) {
  const sum = await tx.entitlementEntry.aggregate({
    where: { membershipId: id },
    _sum: { units: true },
  });
  return sum._sum.units ?? 0;
}
export function serviceEligibility(
  m: EntitlementMembership,
  s: { startsAt: Date; endsAt: Date; sessionTypeId: string },
  _now: Date,
) {
  // ADV-03: Evaluate termination against the served session interval (matching lifecycleCovers),
  // allowing delayed verification of sessions legitimately served on or before terminatedAt.
  if (m.terminatedAt && s.endsAt > m.terminatedAt)
    return 'MEMBERSHIP_TERMINATED';
  const through = effectiveThrough(m);
  if (m.status !== 'ACTIVE' || !m.validFrom || !through)
    return 'MEMBERSHIP_PENDING_ACTIVATION';
  const terms = m.purchase.terms as {
    kind?: string;
    sessionAllowance?: number | null;
    sessionTypes?: { id: string }[];
  };
  if (
    !['TIME', 'SESSION'].includes(terms.kind ?? '') ||
    !terms.sessionTypes?.some((t) => t.id === s.sessionTypeId)
  )
    return 'SESSION_TYPE_NOT_ALLOWED';
  if (
    (terms.kind === 'SESSION' &&
      (!m.initialSessionAllowance ||
        terms.sessionAllowance !== m.initialSessionAllowance)) ||
    (terms.kind === 'TIME' &&
      (m.initialSessionAllowance !== null || terms.sessionAllowance !== null))
  )
    return 'MEMBERSHIP_NOT_ELIGIBLE';
  if (!m.activatedAt || s.startsAt < m.activatedAt)
    return 'MEMBERSHIP_NOT_ELIGIBLE';
  // F-07: Evaluate validity window & suspension overlap against the served session interval,
  // allowing delayed Admin verification (e.g. Day N+1) of legitimately served sessions.
  const sessionStartDay = riyadhDate(s.startsAt);
  const sessionLastDay = riyadhDate(new Date(s.endsAt.valueOf() - 1));
  if (sessionStartDay < dateOnly(m.validFrom)) return 'MEMBERSHIP_SCHEDULED';
  if (sessionLastDay > dateOnly(through)) return 'MEMBERSHIP_EXPIRED';
  if (!lifecycleCovers(m, s.startsAt, s.endsAt)) return 'MEMBERSHIP_SUSPENDED';
  return null;
}
@Injectable()
export class EntitlementService {
  constructor(
    private readonly db: Database,
    private readonly sessions: Sessions,
    private readonly commands: Commands,
  ) {}
  private async authorize(tx: Transaction, access: AccessContext, id?: string) {
    await this.sessions.authorize(tx, access, ['entitlement.read']);
    const user = await tx.user.findUniqueOrThrow({
      where: { id: access.userId },
      select: { role: true },
    });
    if (
      id &&
      !(await tx.membership.findFirst({
        where: {
          id,
          ...(user.role === Role.CLIENT
            ? { purchase: { clientId: access.userId } }
            : {}),
        },
        select: { id: true },
      }))
    )
      throw failure(404, 'MEMBERSHIP_NOT_FOUND');
    return user;
  }
  async project(tx: Transaction, m: EntitlementMembership) {
    const terms = m.purchase.terms as { name?: string; kind: string };
    const now = await databaseTime(tx),
      status = effectiveStatus(m, now),
      numeric = terms.kind === 'SESSION' && m.status === 'ACTIVE';
    const [balance, consumed, grant, commitments] = numeric
      ? await Promise.all([
          unitBalance(tx, m.id),
          tx.entitlementEntry.aggregate({
            where: {
              membershipId: m.id,
              OR: [
                { kind: 'CONSUMPTION' },
                { kind: 'REVERSAL', original: { kind: 'CONSUMPTION' } },
              ],
            },
            _sum: { units: true },
          }),
          tx.entitlementEntry.count({
            where: { membershipId: m.id, kind: 'INITIAL_GRANT' },
          }),
          tx.booking.count({
            where: {
              membershipId: m.id,
              status: 'CONFIRMED',
              scheduledSession: { cancelledAt: null },
              verification: null,
            },
          }),
        ])
      : [null, null, 1, null];
    return {
      id: m.id,
      purchaseId: m.purchaseId,
      packageName: terms.name ?? 'Membership',
      kind: terms.kind,
      status,
      validFrom: m.validFrom && dateOnly(m.validFrom),
      validThrough: effectiveThrough(m) && dateOnly(effectiveThrough(m)!),
      allowance: numeric ? m.initialSessionAllowance : null,
      balance,
      usedSessions: numeric ? -(consumed?._sum.units ?? 0) : null,
      confirmedCommitments: commitments,
      availableCommitments: numeric
        ? status === 'ACTIVE' && grant === 1
          ? Math.max(0, (balance ?? 0) - (commitments ?? 0))
          : 0
        : null,
      usableSessions: numeric
        ? status === 'ACTIVE' && grant === 1
          ? balance
          : 0
        : null,
      requiresGrantReview: numeric && grant !== 1,
    };
  }
  list(access: AccessContext, q: EntitlementQuery) {
    return this.db.command(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      const user = await this.authorize(tx, access);
      if (
        user.role === Role.CLIENT &&
        q.clientId &&
        q.clientId.toLowerCase() !== access.userId
      )
        throw failure(403, 'FORBIDDEN');
      const clientId =
        user.role === Role.CLIENT ? access.userId : q.clientId?.toLowerCase();
      const where = { ...(clientId ? { purchase: { clientId } } : {}) };
      if (
        q.after &&
        !(await tx.membership.findFirst({
          where: { ...where, id: q.after.toLowerCase() },
          select: { id: true },
        }))
      )
        throw failure(400, 'INVALID_ENTITLEMENT_CURSOR');
      const candidates = await tx.membership.findMany({
        where: {
          ...where,
          ...(q.after ? { id: { gt: q.after.toLowerCase() } } : {}),
        },
        orderBy: { id: 'asc' },
        take: (q.limit ?? 50) + 1,
        select: { id: true },
      });
      if (candidates.length)
        await tx.$queryRaw(
          Prisma.sql`SELECT id FROM membership WHERE id IN (${Prisma.join(candidates.map((x) => Prisma.sql`${x.id}::uuid`))}) ORDER BY id FOR SHARE`,
        );
      await this.sessions.authorize(tx, access, ['entitlement.read']);
      const rows = await tx.membership.findMany({
        where: { id: { in: candidates.map((x) => x.id) } },
        orderBy: { id: 'asc' },
        select: entitlementMembershipFields,
      });
      return {
        items: await Promise.all(
          rows.slice(0, q.limit ?? 50).map((m) => this.project(tx, m)),
        ),
        nextCursor:
          rows.length > (q.limit ?? 50) ? rows[(q.limit ?? 50) - 1].id : null,
      };
    });
  }
  detail(access: AccessContext, id: string, q: EntitlementQuery) {
    return this.db.command(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      await this.authorize(tx, access, id);
      if (q.clientId) throw failure(400, 'INVALID_INPUT');
      await tx.$queryRaw`SELECT id FROM membership WHERE id=${id}::uuid FOR SHARE`;
      await this.authorize(tx, access, id);
      const m = await tx.membership.findUniqueOrThrow({
        where: { id },
        select: entitlementMembershipFields,
      });
      if (
        q.after &&
        !(await tx.entitlementEntry.findFirst({
          where: { id: q.after.toLowerCase(), membershipId: id },
          select: { id: true },
        }))
      )
        throw failure(400, 'INVALID_ENTITLEMENT_CURSOR');
      const rows = await tx.entitlementEntry.findMany({
        where: { membershipId: id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: (q.limit ?? 50) + 1,
        ...(q.after ? { cursor: { id: q.after.toLowerCase() }, skip: 1 } : {}),
        select: {
          id: true,
          kind: true,
          units: true,
          createdAt: true,
          verificationId: true,
          reversesId: true,
        },
      });
      // Deliberately excludes Admin reasons, audit/request IDs, payment and agreement data.
      return {
        ...(await this.project(tx, m)),
        entries: rows.slice(0, q.limit ?? 50),
        nextCursor:
          rows.length > (q.limit ?? 50) ? rows[(q.limit ?? 50) - 1].id : null,
      };
    });
  }
  async adjust(
    access: AccessContext,
    id: string,
    dto: AdjustmentDto,
    key: string | undefined,
    requestId: string,
  ) {
    if (!dto.units) throw failure(400, 'INVALID_INPUT');
    const result = await this.commands.run({
      access,
      action: 'entitlement.adjust',
      key,
      args: [id, dto],
      write: async (tx) => {
        if (dto.units > 0) {
          await lockClientForMembership(tx, id);
        }
        await tx.$queryRaw`SELECT id FROM membership WHERE id=${id}::uuid FOR NO KEY UPDATE`;
        await this.sessions.authorize(tx, access, ['entitlement.adjust']);
        const m = await tx.membership.findUnique({
          where: { id },
          select: entitlementMembershipFields,
        });
        if (!m || m.initialSessionAllowance === null)
          throw failure(409, 'MEMBERSHIP_NOT_ELIGIBLE');
        const balance = await unitBalance(tx, id);
        if (balance !== dto.expectedBalance)
          throw failure(409, 'ENTITLEMENT_BALANCE_CHANGED');
        const nextBalance = balance + dto.units;
        if (nextBalance < 0 || nextBalance > 2147483647)
          throw failure(409, 'INSUFFICIENT_ENTITLEMENT');
        if (dto.units > 0) {
          const now = await databaseTime(tx);
          const status = effectiveStatus(m, now);
          // RE-E-L09: Reject positive adjustments on terminal/expired memberships or when re-animating
          // an exhausted SESSION membership alongside an active/pending renewal.
          if (status === 'TERMINATED' || status === 'EXPIRED') {
            throw failure(409, 'MEMBERSHIP_TRANSITION_INVALID');
          }
          if (
            balance === 0 &&
            (await hasCompetingRenewal(tx, {
              purchaseId: m.purchaseId,
              clientId: m.purchase.clientId,
              packageVersionId: m.purchase.packageVersionId,
              type: m.purchase.type,
            }))
          ) {
            throw failure(409, 'MEMBERSHIP_TRANSITION_INVALID');
          }
        }
        if (dto.units < 0) {
          const commitments = await tx.booking.count({
            where: {
              membershipId: id,
              status: 'CONFIRMED',
              scheduledSession: { cancelledAt: null },
              verification: null,
            },
          });
          if (nextBalance < commitments)
            throw failure(409, 'INSUFFICIENT_ENTITLEMENT');
        }
        if (
          !(await tx.entitlementEntry.findFirst({
            where: { membershipId: id, kind: 'INITIAL_GRANT' },
          }))
        )
          throw failure(409, 'ENTITLEMENT_GRANT_REVIEW_REQUIRED');
        const entryId = randomUUID();
        const event = await audit(tx, {
          actorId: access.userId,
          action: 'ENTITLEMENT_ADJUSTED',
          targetType: 'ENTITLEMENT_ENTRY',
          targetId: entryId,
          requestId,
          reason: dto.reason,
          redactedDetails: {
            membershipId: id,
            kind: dto.kind,
            units: dto.units,
            before: balance,
            after: balance + dto.units,
            policyRef: entitlementPolicy,
          },
        });
        await tx.entitlementEntry.create({
          data: {
            id: entryId,
            membershipId: id,
            clientId: m.purchase.clientId,
            kind: dto.kind,
            units: dto.units,
            sourceKey: 'adjustment:' + entryId,
            actorId: access.userId,
            auditId: event.id,
            reason: dto.reason,
            policyRef: entitlementPolicy,
          },
        });
        return { status: 201, reference: entryId };
      },
    });
    return { entryId: result.reference! };
  }
  async reverse(
    access: AccessContext,
    id: string,
    entryId: string,
    reason: string,
    key: string | undefined,
    requestId: string,
  ) {
    const result = await this.commands.run({
      access,
      action: 'entitlement.adjust',
      operation: 'entitlement.reverse',
      key,
      args: [id, entryId, reason],
      write: async (tx) => {
        await lockClientForMembership(tx, id);
        await tx.$queryRaw`SELECT id FROM membership WHERE id=${id}::uuid FOR NO KEY UPDATE`;
        await this.sessions.authorize(tx, access, ['entitlement.adjust']);
        const m = await tx.membership.findUnique({
          where: { id },
          select: entitlementMembershipFields,
        });
        const original = await tx.entitlementEntry.findFirst({
          where: { id: entryId, membershipId: id },
          include: { reversal: true },
        });
        if (!original) throw failure(404, 'ENTITLEMENT_ENTRY_NOT_FOUND');
        if (original.kind === 'REVERSAL' || original.reversal)
          throw failure(409, 'ENTITLEMENT_ALREADY_REVERSED');
        const currentBalance = await unitBalance(tx, id);
        const nextBalance = currentBalance - original.units;
        if (nextBalance < 0 || nextBalance > 2147483647)
          throw failure(409, 'INSUFFICIENT_ENTITLEMENT');
        if (original.units < 0 && m) {
          const now = await databaseTime(tx);
          const status = effectiveStatus(m, now);
          // RE-E-L09: Prevent positive reversals from re-animating a terminated/expired membership
          // or an exhausted membership that already has a competing renewal.
          if (status === 'TERMINATED' || status === 'EXPIRED') {
            throw failure(409, 'MEMBERSHIP_TRANSITION_INVALID');
          }
          if (
            currentBalance === 0 &&
            (await hasCompetingRenewal(tx, {
              purchaseId: m.purchaseId,
              clientId: m.purchase.clientId,
              packageVersionId: m.purchase.packageVersionId,
              type: m.purchase.type,
            }))
          ) {
            throw failure(409, 'MEMBERSHIP_TRANSITION_INVALID');
          }
        }
        if (original.units > 0) {
          const commitments = await tx.booking.count({
            where: {
              membershipId: id,
              status: 'CONFIRMED',
              scheduledSession: { cancelledAt: null },
              verification: null,
            },
          });
          if (nextBalance < commitments)
            throw failure(409, 'INSUFFICIENT_ENTITLEMENT');
        }
        const reversalId = randomUUID();
        const event = await audit(tx, {
          actorId: access.userId,
          action: 'ENTITLEMENT_ADJUSTED',
          targetType: 'ENTITLEMENT_ENTRY',
          targetId: reversalId,
          requestId,
          reason,
          redactedDetails: {
            membershipId: id,
            reversesId: entryId,
            units: -original.units,
            policyRef: entitlementPolicy,
          },
        });
        await tx.entitlementEntry.create({
          data: {
            id: reversalId,
            membershipId: id,
            clientId: original.clientId,
            kind: 'REVERSAL',
            units: -original.units,
            sourceKey: 'reversal:' + entryId,
            reversesId: entryId,
            actorId: access.userId,
            auditId: event.id,
            reason,
            policyRef: entitlementPolicy,
          },
        });
        return { status: 201, reference: reversalId };
      },
    });
    return { entryId: result.reference! };
  }
}
