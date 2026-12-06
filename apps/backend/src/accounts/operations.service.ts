import { effectiveGrantWhere } from '../identity/permissions';
import { Injectable } from '@nestjs/common';
import { AuditAction, AuditTarget, Prisma } from '@prisma/client';
import { AccessContext, Sessions } from '../identity/session.service';
import { hasAction } from '../identity/permissions';
import { audit } from '../platform/audit';
import { Commands } from '../platform/commands';
import { Database, databaseTime, Transaction } from '../platform/database';
import { failure } from '../platform/http';
import {
  AssignmentDto,
  AssignmentQuery,
  ReasonDto,
  RegistrationPolicyDto,
  TeamNameDto,
  TeamQuery,
} from './accounts.dto';
import { currentRegistrationPolicy } from './registration-policy';

const teamFields = {
  id: true,
  normalizedEmail: true,
  role: true,
  accountState: true,
  emailVerifiedAt: true,
  staff: { select: { displayName: true } },
  coach: { select: { displayName: true } },
  grants: { where: effectiveGrantWhere, select: { permission: true } },
} satisfies Prisma.UserSelect;
const assignmentFields = {
  id: true,
  clientId: true,
  coachId: true,
  assignedBy: true,
  assignedAt: true,
  reason: true,
  endedAt: true,
  endedBy: true,
  endReason: true,
  client: { select: { displayName: true } },
  coach: { select: { displayName: true } },
};
@Injectable()
export class OperationsService {
  constructor(
    private readonly db: Database,
    private readonly commands: Commands,
    private readonly sessions: Sessions,
  ) {}
  async registrationPolicy(access?: AccessContext) {
    if (access)
      await this.sessions.authorize(this.db, access, ['studio.configure']);
    const result = await currentRegistrationPolicy(this.db);
    return {
      registrationEnabled: result.registrationEnabled,
      ...(access ? { policyId: result.policy?.id ?? null } : {}),
    };
  }
  async publish(
    dto: RegistrationPolicyDto,
    access: AccessContext,
    key: string | undefined,
    requestId: string,
  ) {
    const out = await this.commands.run({
      access,
      action: 'studio.configure',
      operation: 'registration.policy',
      key,
      args: [dto.expectedPolicyId, dto.registrationEnabled, dto.reason],
      write: async (tx) => {
        const { settings, policy } = await currentRegistrationPolicy(tx, true);
        await this.sessions.authorize(tx, access, ['studio.configure']);
        if ((policy?.id ?? null) !== dto.expectedPolicyId)
          throw failure(409, 'REGISTRATION_POLICY_CHANGED');
        const rules =
          policy?.rules &&
          typeof policy.rules === 'object' &&
          !Array.isArray(policy.rules)
            ? policy.rules
            : {};
        const last = await tx.policyRevision.findFirst({
          where: { studioId: settings.id },
          orderBy: { version: 'desc' },
        });
        const revision = await tx.policyRevision.create({
          data: {
            studioId: settings.id,
            version: (last?.version ?? 0) + 1,
            approvedById: access.userId,
            effectiveAt: await databaseTime(tx),
            timezone: policy?.timezone ?? 'Asia/Riyadh',
            defaultCurrency: policy?.defaultCurrency ?? 'SAR',
            rules: { ...rules, registrationEnabled: dto.registrationEnabled },
          },
        });
        await tx.studioSettings.update({
          where: { id: settings.id },
          data: { activePolicyId: revision.id },
        });
        const event = await audit(tx, {
          actorId: access.userId,
          action: AuditAction.STUDIO_POLICY_PUBLISHED,
          targetType: AuditTarget.POLICY_REVISION,
          targetId: revision.id,
          requestId,
          reason: dto.reason,
          redactedDetails: { registrationEnabled: dto.registrationEnabled },
        });
        return { status: 200, reference: event.id };
      },
    });
    const event = await this.db.auditLog.findUniqueOrThrow({
      where: { id: out.reference! },
    });
    return {
      policyId: event.targetId,
      registrationEnabled: (
        event.redactedDetails as { registrationEnabled: boolean }
      ).registrationEnabled,
    };
  }
  private teamView(row: Prisma.UserGetPayload<{ select: typeof teamFields }>) {
    return {
      id: row.id,
      email: row.normalizedEmail,
      role: row.role,
      accountState: row.accountState,
      emailVerified: !!row.emailVerifiedAt,
      displayName: row.staff?.displayName ?? row.coach?.displayName ?? null,
      permissions: row.grants
        .filter((g) =>
          hasAction(
            'STAFF',
            [g.permission],
            g.permission.toLowerCase().replaceAll('_', '.') as Parameters<
              typeof hasAction
            >[2],
          ),
        )
        .map((g) => g.permission.toLowerCase().replaceAll('_', '.')),
    };
  }
  async team(access: AccessContext, query: TeamQuery) {
    await this.sessions.authorize(this.db, access, ['user.manage']);
    const where: Prisma.UserWhereInput = {
      role: { in: ['STAFF', 'COACH'] },
      ...(query.q
        ? {
            OR: [
              { normalizedEmail: { startsWith: query.q.toLowerCase() } },
              {
                staff: {
                  displayName: { startsWith: query.q, mode: 'insensitive' },
                },
              },
              {
                coach: {
                  displayName: { startsWith: query.q, mode: 'insensitive' },
                },
              },
            ],
          }
        : {}),
    };
    if (
      query.after &&
      !(await this.db.user.findFirst({
        where: { ...where, id: query.after },
        select: { id: true },
      }))
    )
      throw failure(400, 'INVALID_TEAM_CURSOR');
    const rows = await this.db.user.findMany({
      where,
      select: teamFields,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.after ? { cursor: { id: query.after }, skip: 1 } : {}),
    });
    const items = rows.slice(0, query.limit).map((row) => this.teamView(row));
    return {
      items,
      nextCursor: rows.length > query.limit ? items.at(-1)!.id : null,
    };
  }
  async member(id: string, access: AccessContext) {
    await this.sessions.authorize(this.db, access, ['user.manage']);
    return this.teamView(await this.target(this.db, id));
  }
  async history(id: string, access: AccessContext, after?: string) {
    await this.sessions.authorize(this.db, access, ['user.manage']);
    await this.sessions.authorize(this.db, access, ['audit.read']);
    await this.target(this.db, id);
    const where: Prisma.AuditLogWhereInput = {
      OR: [
        { targetType: 'USER', targetId: id },
        {
          targetType: 'STAFF_GRANT',
          targetId: {
            in: (
              await this.db.staffGrant.findMany({
                where: { staffUserId: id },
                select: { id: true },
              })
            ).map((g) => g.id),
          },
        },
      ],
    };
    if (
      after &&
      !(await this.db.auditLog.findFirst({
        where: { ...where, id: after },
        select: { id: true },
      }))
    )
      throw failure(400, 'INVALID_TEAM_CURSOR');
    const rows = await this.db.auditLog.findMany({
      where,
      take: 51,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      select: {
        id: true,
        action: true,
        actorId: true,
        createdAt: true,
        reason: true,
        redactedDetails: true,
      },
    });
    const items = rows.slice(0, 50);
    return { items, nextCursor: rows.length > 50 ? items.at(-1)!.id : null };
  }
  async target(tx: Transaction, id: string) {
    const row = await tx.user.findFirst({
      where: { id, role: { in: ['STAFF', 'COACH'] } },
      select: teamFields,
    });
    if (!row) throw failure(404, 'TEAM_MEMBER_NOT_FOUND');
    return row;
  }
  async name(
    id: string,
    dto: TeamNameDto,
    access: AccessContext,
    key: string | undefined,
    requestId: string,
  ) {
    await this.commands.run({
      access,
      action: 'user.manage',
      operation: 'team.profile',
      key,
      targetUser: id,
      args: [id, dto.expectedName, dto.displayName, dto.reason],
      scope: (tx) => this.target(tx, id).then(() => {}),
      write: async (tx) => {
        const row = await this.target(tx, id),
          previous = row.staff?.displayName ?? row.coach?.displayName ?? null;
        if (previous !== dto.expectedName)
          throw failure(409, 'TEAM_PROFILE_CHANGED');
        if (row.role === 'STAFF')
          await tx.staffProfile.upsert({
            where: { userId: id },
            create: { userId: id, displayName: dto.displayName },
            update: { displayName: dto.displayName },
          });
        else if (!row.coach) throw failure(409, 'TEAM_PROFILE_UNAVAILABLE');
        else
          await tx.coachProfile.update({
            where: { userId: id },
            data: { displayName: dto.displayName },
          });
        await audit(tx, {
          actorId: access.userId,
          action: AuditAction.TEAM_PROFILE_UPDATED,
          targetType: AuditTarget.USER,
          targetId: id,
          requestId,
          reason: dto.reason,
          redactedDetails: { fields: ['displayName'] },
        });
        return { status: 204 };
      },
    });
  }
  async assignments(query: AssignmentQuery, access: AccessContext) {
    const { user } = await this.sessions.authorize(this.db, access, [
      'user.manage',
      'coach.clients.read',
    ]);
    const own = user.role === 'COACH';
    if (
      own &&
      ((query.coachId && query.coachId.toLowerCase() !== user.id) ||
        query.clientId)
    )
      throw failure(403, 'FORBIDDEN');
    const where: Prisma.ClientCoachAssignmentWhereInput = {
      ...(query.clientId ? { clientId: query.clientId } : {}),
      ...(own
        ? { coachId: user.id, endedAt: null }
        : { ...(query.coachId ? { coachId: query.coachId } : {}) }),
    };
    if (
      query.after &&
      !(await this.db.clientCoachAssignment.findFirst({
        where: { ...where, id: query.after },
        select: { id: true },
      }))
    )
      throw failure(400, 'INVALID_ASSIGNMENT_CURSOR');
    const rows = await this.db.clientCoachAssignment.findMany({
      where,
      select: assignmentFields,
      orderBy: [{ assignedAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      ...(query.after ? { cursor: { id: query.after }, skip: 1 } : {}),
    });
    const page = rows.slice(0, query.limit);
    return {
      items: own
        ? page.map((r) => ({
            id: r.id,
            clientId: r.clientId,
            client: r.client,
            assignedAt: r.assignedAt,
          }))
        : page,
      nextCursor: rows.length > query.limit ? page.at(-1)!.id : null,
    };
  }

  async assign(
    dto: AssignmentDto,
    access: AccessContext,
    key: string | undefined,
    requestId: string,
  ) {
    const clientId = dto.clientId.toLowerCase(),
      coachId = dto.coachId.toLowerCase();
    const out = await this.commands.run({
      access,
      action: 'user.manage',
      operation: 'client.coach.assign',
      key,
      targetUsers: [clientId, coachId],
      args: [clientId, coachId, dto.reason],
      write: async (tx) => {
        const users = await tx.user.findMany({
          where: {
            id: { in: [clientId, coachId] },
            accountState: 'ACTIVE',
            emailVerifiedAt: { not: null },
            passwordHash: { not: null },
          },
          select: {
            id: true,
            role: true,
            client: { select: { userId: true } },
            coach: { select: { userId: true } },
          },
        });
        if (
          !users.some(
            (u) => u.id === clientId && u.role === 'CLIENT' && u.client,
          ) ||
          !users.some((u) => u.id === coachId && u.role === 'COACH' && u.coach)
        )
          throw failure(409, 'ASSIGNMENT_NOT_ELIGIBLE');
        if (
          await tx.clientCoachAssignment.findFirst({
            where: { clientId, coachId, endedAt: null },
          })
        )
          throw failure(409, 'COACH_ALREADY_ASSIGNED');
        const row = await tx.clientCoachAssignment.create({
          data: {
            clientId,
            coachId,
            assignedBy: access.userId,
            reason: dto.reason,
            assignedAt: await databaseTime(tx),
          },
        });
        await audit(tx, {
          actorId: access.userId,
          action: AuditAction.COACH_ASSIGNMENT_CREATED,
          targetType: AuditTarget.COACH_ASSIGNMENT,
          targetId: row.id,
          requestId,
          reason: dto.reason,
          redactedDetails: { clientId, coachId },
        });
        return { status: 201, reference: row.id };
      },
    });
    return this.db.clientCoachAssignment.findUniqueOrThrow({
      where: { id: out.reference! },
      select: assignmentFields,
    });
  }
  async end(
    id: string,
    dto: ReasonDto,
    access: AccessContext,
    key: string | undefined,
    requestId: string,
  ) {
    const candidate = await this.db.clientCoachAssignment.findUnique({
      where: { id },
      select: { clientId: true, coachId: true },
    });
    if (!candidate) throw failure(404, 'ASSIGNMENT_NOT_FOUND');
    await this.commands.run({
      access,
      action: 'user.manage',
      operation: 'client.coach.end',
      key,
      targetUsers: [candidate.clientId, candidate.coachId],
      args: [id, dto.reason],
      write: async (tx) => {
        await tx.$queryRaw`SELECT id FROM client_coach_assignment WHERE id=${id}::uuid FOR UPDATE`;
        const row = await tx.clientCoachAssignment.findUniqueOrThrow({
          where: { id },
        });
        if (row.endedAt) throw failure(409, 'ASSIGNMENT_ALREADY_ENDED');
        await tx.clientCoachAssignment.update({
          where: { id },
          data: {
            endedAt: await databaseTime(tx),
            endedBy: access.userId,
            endReason: dto.reason,
          },
        });
        await audit(tx, {
          actorId: access.userId,
          action: AuditAction.COACH_ASSIGNMENT_ENDED,
          targetType: AuditTarget.COACH_ASSIGNMENT,
          targetId: id,
          requestId,
          reason: dto.reason,
          redactedDetails: candidate,
        });
        return { status: 204 };
      },
    });
  }
}
