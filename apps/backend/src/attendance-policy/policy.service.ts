import { loadAttendancePolicy } from "./repository";
import {
  hasCompetingRenewal,
  lockClientForMembership,
} from "../memberships/renewal-guard";
import { Inject, Injectable } from "@nestjs/common";
import { randomUUID, createHash } from "node:crypto";
import { validateEvidence } from "./evidence";
import { Prisma, Role } from "@prisma/client";
import {
  entitlementMembershipFields,
  serviceEligibility,
  unitBalance,
} from "../entitlements/entitlement.service";
import { effectiveThrough } from "../memberships/state";
import {
  AccessContext,
  lockIdentity,
  Sessions,
} from "../identity/session.service";
import { Action, hasAction } from "../identity/permissions";
import { audit } from "../platform/audit";
import { Commands } from "../platform/commands";
import { CONFIG, Config, isAttendanceEnabled } from "../platform/config";
import { Database, databaseTime, Transaction } from "../platform/database";
import { failure } from "../platform/http";
import {
  capture,
  charge,
  checkedPolicy,
  defaultPolicy,
  note,
  outsideGrace,
  POLICY_REF,
  Policy,
  Snapshot,
  Submission,
} from "./rules";

export type WriteContext = {
  access: AccessContext;
  requestId: string;
  key?: string;
};
export type Selection = {
  bookingId: string;
  expectedRevision: number;
  expectedScheduleRevision: number;
};
export type VerifyInput = Selection & {
  exceptionReason?: string;
  treatment?: "CHARGE_ONE" | "NO_CHARGE";
  selfVerification?: boolean;
  selfReason?: string;
  overrideReason?: string;
};
export type SubmitInput = Selection &
  Submission & {
    correctionReason?: string;
    correctionOfVerificationId?: string;
    reviewedReturnId?: string;
  };
const json = (v: unknown) =>
  JSON.parse(JSON.stringify(v)) as Prisma.InputJsonObject;
const openStates = new Set([
  "RECEIVED",
  "IN_REVIEW",
  "MORE_INFORMATION_REQUIRED",
  "ACCEPTED",
]);
const revisionInclude = { verification: true, reviewDecision: true } as const;
const bookingInclude = {
  client: { select: { displayName: true } },
  scheduledSession: { include: { attendance: true, sessionType: true } },
  membership: { select: entitlementMembershipFields },
  verification: { include: { entry: true, revision: true } },
  attendanceParticipants: {
    include: {
      revisions: {
        orderBy: { revision: "desc" as const },
        take: 1,
        include: revisionInclude,
      },
    },
  },
} as const;
type Booking = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

@Injectable()
export class AttendancePolicyService {
  constructor(
    private readonly db: Database,
    private readonly commands: Commands,
    private readonly sessions: Sessions,
    @Inject(CONFIG) private readonly config: Config,
  ) {}
  currentPolicy(tx: Transaction) {
    return loadAttendancePolicy(tx);
  }
  async policy(access: AccessContext) {
    return this.read(access, "account.self", async (tx) => ({
      ...(await this.currentPolicy(tx)),
      evidence: {
        types: ["image/png", "image/jpeg", "application/pdf"],
        maxBytes: 5242880,
        maxFiles: 5,
      },
      channelAvailability: {
        IN_APP: true,
        EMAIL: true,
        PUSH: false,
        SMS: false,
      },
    }));
  }
  async configure(ctx: WriteContext, policy: unknown, reason: string) {
    const checked = checkedPolicy(policy);
    reason = note(reason, true);
    return this.commands.run({
      ...ctx,
      action: "studio.configure",
      operation: "attendance.policy.configure",
      args: [checked, reason],
      write: async (tx) => {
        const ids = Object.keys(checked.minimumMinutes);
        if (
          ids.length &&
          (await tx.sessionType.count({ where: { id: { in: ids } } })) !==
            ids.length
        )
          throw failure(400, "SESSION_TYPE_NOT_FOUND");
        // Serialize versions, including the first one. Last-write wins only after each immutable version commits.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(81421,1)`;
        const before = await this.currentPolicy(tx),
          id = randomUUID();
        const e = await this.event(
          tx,
          ctx,
          "POLICY_CONFIGURED",
          { old: before, new: checked, reason },
          undefined,
          undefined,
          undefined,
          id,
        );
        await tx.attendancePolicyVersion.create({
          data: {
            id,
            actorId: ctx.access.userId,
            auditId: e.auditId,
            policy: json(checked),
          },
        });
        return { status: 201, reference: id };
      },
    });
  }
  private async read<T>(
    access: AccessContext,
    action: Action,
    fn: (tx: Transaction) => Promise<T>,
  ) {
    return this.db.command(async (tx) => {
      await lockIdentity(tx, access.userId, access.sessionId);
      await this.sessions.authorize(tx, access, [action]);
      return fn(tx);
    });
  }
  private async actor(tx: Transaction, ctx: WriteContext) {
    return (await this.sessions.authorize(tx, ctx.access, ["account.self"]))
      .user;
  }
  private enabled() {
    if (!isAttendanceEnabled(this.config))
      throw failure(409, "WORKFLOW_NOT_ENABLED");
  }
  async event(
    tx: Transaction,
    ctx: WriteContext | null,
    kind: string,
    data: unknown,
    bookingId?: string,
    revisionId?: string,
    disputeId?: string,
    id = randomUUID(),
  ) {
    const actor = ctx ? await this.actor(tx, ctx) : null;
    const payload = json({
      ...json(data),
      actorRole: actor?.role ?? "SYSTEM",
      permission:
        actor?.role === "STAFF"
          ? "ATTENDANCE_VERIFY"
          : (actor?.role ?? "SYSTEM"),
      bookingId: bookingId ?? null,
      revisionId: revisionId ?? null,
      disputeId: disputeId ?? null,
      kind,
    });
    const a = await audit(tx, {
      actorId: actor?.id ?? null,
      requestId: ctx?.requestId ?? randomUUID(),
      action: "ATTENDANCE_POLICY_EVENT",
      targetType: "ATTENDANCE_POLICY_RECORD",
      targetId: id,
      redactedDetails: payload,
      reason: typeof payload.reason === "string" ? payload.reason : undefined,
    });
    return tx.attendancePolicyEvent.create({
      data: {
        id,
        bookingId,
        revisionId,
        disputeId,
        actorId: actor?.id,
        auditId: a.id,
        kind,
        data: payload,
      },
    });
  }
  private async lock(tx: Transaction, id: string, membership = false) {
    const routing = await tx.booking.findUnique({
      where: { id },
      select: { membershipId: true, scheduledSessionId: true },
    });
    if (!routing) throw failure(404, "BOOKING_NOT_FOUND");
    if (membership) await lockClientForMembership(tx, routing.membershipId);
    if (membership)
      await tx.$queryRaw`SELECT id FROM membership WHERE id=${routing.membershipId}::uuid FOR NO KEY UPDATE`;
    await tx.$queryRaw`SELECT id FROM scheduled_session WHERE id=${routing.scheduledSessionId}::uuid FOR NO KEY UPDATE`;
    await tx.$queryRaw`SELECT id FROM booking WHERE id=${id}::uuid FOR NO KEY UPDATE`;
    return tx.booking.findUniqueOrThrow({
      where: { id },
      include: bookingInclude,
    });
  }
  private latest(b: Booking) {
    return b.attendanceParticipants[0]?.revisions[0];
  }
  private check(b: Booking, s: Selection) {
    if (b.scheduledSession.revision !== s.expectedScheduleRevision)
      throw failure(409, "SCHEDULED_SESSION_CHANGED");
    if ((this.latest(b)?.revision ?? 0) !== s.expectedRevision)
      throw failure(409, "ATTENDANCE_REVISION_STALE");
  }
  private async withdrawal(tx: Transaction, revisionId: string) {
    const rows = await tx.attendancePolicyEvent.findMany({
      where: {
        revisionId,
        kind: {
          in: [
            "WITHDRAWAL_REQUESTED",
            "WITHDRAWAL_APPROVED",
            "WITHDRAWAL_DECLINED",
          ],
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return rows[0]?.kind === "WITHDRAWAL_REQUESTED" ? rows[0] : null;
  }
  async submit(ctx: WriteContext, input: SubmitInput) {
    const correction = !!input.correctionOfVerificationId;
    return this.commands.run({
      ...ctx,
      action: correction ? "attendance.verify" : "attendance.submit",
      operation: correction ? "attendance.correct" : "attendance.capture",
      args: [input],
      scope: async (tx) => {
        const b = await this.lock(tx, input.bookingId);
        if (!correction && b.scheduledSession.coachId !== ctx.access.userId)
          throw failure(404, "BOOKING_NOT_FOUND");
      },
      write: async (tx) => {
        return this.submitWrite(tx, ctx, input);
      },
    });
  }
  private async submitWrite(
    tx: Transaction,
    ctx: WriteContext,
    input: SubmitInput,
  ) {
    const correction = !!input.correctionOfVerificationId;
    this.enabled();
    const b = await this.lock(tx, input.bookingId);
    this.check(b, input);
    const previous = this.latest(b),
      now = await databaseTime(tx),
      s = b.scheduledSession;
    if (now < s.startsAt) throw failure(409, "SESSION_NOT_STARTED");
    if (!["CONFIRMED", "CANCELLED"].includes(b.status))
      throw failure(409, "BOOKING_NOT_CONFIRMED");
    if (!correction && s.cancelledAt && input.outcome !== "CANCELLED")
      throw failure(409, "SESSION_CANCELLED");
    if (
      b.status === "CANCELLED" &&
      input.outcome !== "CANCELLED" &&
      !correction
    )
      throw failure(409, "CANCELLED_BOOKING_OUTCOME_REQUIRED");
    if (correction) {
      note(input.correctionReason, true);
      if (
        !b.verification ||
        b.verification.id !== input.correctionOfVerificationId ||
        (previous &&
          !previous.verification &&
          (!previous.reviewDecision ||
            previous.reviewDecision.id !== input.reviewedReturnId))
      )
        throw failure(409, "CORRECTION_SOURCE_STALE");
    } else if (previous) {
      if (
        previous.verification ||
        !previous.reviewDecision ||
        previous.reviewDecision.id !== input.reviewedReturnId
      )
        throw failure(409, "ATTENDANCE_RETURN_STALE");
    }
    const frozen = s.attendance;
    if (!correction && frozen && frozen.servedCoachId !== ctx.access.userId)
      throw failure(409, "ATTENDANCE_ATTRIBUTION_CHANGED");
    const current = await this.currentPolicy(tx),
      prior = previous?.details as Snapshot | null;
    const policy = prior?.policy ?? current.policy,
      versionId = prior?.versionId ?? current.id;
    const details = capture(
      policy,
      versionId,
      {
        startsAt: frozen?.servedStartsAt ?? s.startsAt,
        endsAt: frozen?.servedEndsAt ?? s.endsAt,
        sessionTypeId: frozen?.servedSessionTypeId ?? s.sessionTypeId,
      },
      input,
      now,
    );
    if (!frozen)
      await tx.sessionAttendance.create({
        data: {
          scheduledSessionId: s.id,
          servedCoachId: s.coachId,
          servedStartsAt: s.startsAt,
          servedEndsAt: s.endsAt,
          servedSessionTypeId: s.sessionTypeId,
        },
      });
    if (!b.attendanceParticipants.length)
      await tx.attendanceParticipant.create({
        data: { bookingId: b.id, scheduledSessionId: s.id },
      });
    const revision = await tx.attendanceRevision.create({
      data: {
        bookingId: b.id,
        revision: (previous?.revision ?? 0) + 1,
        outcome: input.outcome,
        submittedById: ctx.access.userId,
        submittedAt: now,
        details: json(details),
        correctionOfVerificationId: correction
          ? b.verification!.id
          : previous?.correctionOfVerificationId,
      },
    });
    await this.event(
      tx,
      ctx,
      correction
        ? "CORRECTION_SUBMITTED"
        : previous
          ? "RESUBMITTED"
          : "SUBMITTED",
      {
        oldRevisionId: previous?.id ?? null,
        newRevisionId: revision.id,
        outcome: revision.outcome,
        details,
        reason: input.correctionReason ?? null,
        correctionOfVerificationId: revision.correctionOfVerificationId,
      },
      b.id,
      revision.id,
    );
    return { status: 201, reference: revision.id };
  }
  async captureRoster(
    ctx: WriteContext,
    sessionId: string,
    expectedScheduleRevision: number,
    entries: (Submission & { bookingId: string; expectedRevision: number })[],
  ) {
    if (
      !entries.length ||
      entries.length > 50 ||
      new Set(entries.map((e) => e.bookingId.toLowerCase())).size !==
        entries.length
    )
      throw failure(400, "INVALID_INPUT");
    return this.commands.run({
      ...ctx,
      action: "attendance.submit",
      operation: "attendance.capture.roster",
      args: [sessionId, expectedScheduleRevision, entries],
      scope: async (tx) => {
        await tx.$queryRaw`SELECT id FROM scheduled_session WHERE id=${sessionId}::uuid FOR NO KEY UPDATE`;
        const s = await tx.scheduledSession.findFirst({
          where: { id: sessionId, coachId: ctx.access.userId },
        });
        if (!s) throw failure(404, "SCHEDULED_SESSION_NOT_FOUND");
      },
      write: async (tx) => {
        for (const e of [...entries].sort((a, b) =>
          a.bookingId.localeCompare(b.bookingId),
        )) {
          const b = await this.lock(tx, e.bookingId.toLowerCase());
          if (b.scheduledSessionId !== sessionId)
            throw failure(404, "BOOKING_NOT_FOUND");
          await this.submitWrite(tx, ctx, {
            ...e,
            bookingId: b.id,
            expectedScheduleRevision,
          });
        }
        return { status: 204 };
      },
    });
  }
  async returnRecord(ctx: WriteContext, selection: Selection, reason: string) {
    reason = note(reason, true);
    return this.commands.run({
      ...ctx,
      action: "attendance.return",
      operation: "attendance.policy.return",
      args: [selection, reason],
      scope: async (tx) => {
        await this.lock(tx, selection.bookingId);
      },
      write: async (tx) => {
        this.enabled();
        const b = await this.lock(tx, selection.bookingId);
        this.check(b, selection);
        const r = this.latest(b);
        if (!r || r.verification || r.reviewDecision)
          throw failure(409, "ATTENDANCE_STATE_CONFLICT");
        const pending = await this.withdrawal(tx, r.id);
        if (pending) throw failure(409, "WITHDRAWAL_REQUIRES_DECISION");
        await tx.attendanceReviewDecision.create({
          data: {
            revisionId: r.id,
            adminId: ctx.access.userId,
            decision: "RETURNED",
            reason,
            decidedAt: await databaseTime(tx),
          },
        });
        await this.event(
          tx,
          ctx,
          "RETURNED",
          { reason, old: "PENDING_REVIEW", new: "RETURNED" },
          b.id,
          r.id,
        );
        return { status: 204 };
      },
    });
  }
  async reviewAction(
    ctx: WriteContext,
    selection: Selection,
    kind:
      | "WITHDRAWAL_REQUESTED"
      | "WITHDRAWAL_APPROVED"
      | "WITHDRAWAL_DECLINED"
      | "LATE_APPROVED",
    reason: string,
    requestId?: string,
  ) {
    reason = note(reason, true);
    return this.commands.run({
      ...ctx,
      action:
        kind === "WITHDRAWAL_REQUESTED"
          ? "attendance.submit"
          : kind === "LATE_APPROVED"
            ? "studio.configure"
            : "attendance.verify",
      operation: "attendance.policy." + kind,
      args: [selection, reason, requestId],
      scope: async (tx) => {
        this.enabled();
        const b = await this.lock(tx, selection.bookingId);
        if (
          kind === "WITHDRAWAL_REQUESTED" &&
          b.scheduledSession.coachId !== ctx.access.userId
        )
          throw failure(404, "BOOKING_NOT_FOUND");
      },
      write: async (tx) => {
        this.enabled();
        const b = await this.lock(tx, selection.bookingId);
        this.check(b, selection);
        const r = this.latest(b);
        if (!r || r.reviewDecision || r.verification)
          throw failure(409, "ATTENDANCE_STATE_CONFLICT");
        const pending = await this.withdrawal(tx, r.id);
        if (
          kind === "WITHDRAWAL_REQUESTED" &&
          r.submittedById !== ctx.access.userId
        )
          throw failure(409, "WITHDRAWAL_REQUIRES_OWN_SUBMISSION");
        if (kind === "WITHDRAWAL_REQUESTED" && pending)
          throw failure(409, "WITHDRAWAL_ALREADY_PENDING");
        if (
          ["WITHDRAWAL_APPROVED", "WITHDRAWAL_DECLINED"].includes(kind) &&
          (!pending || requestId !== pending.id)
        )
          throw failure(409, "WITHDRAWAL_REQUEST_STALE");
        if (
          kind === "LATE_APPROVED" &&
          !(r.details as Snapshot | null)?.flags.includes("LATE_SUBMISSION")
        )
          throw failure(409, "NOT_LATE_SUBMISSION");
        if (kind === "WITHDRAWAL_APPROVED")
          await tx.attendanceReviewDecision.create({
            data: {
              revisionId: r.id,
              adminId: ctx.access.userId,
              decision: "RETURNED",
              reason,
              decidedAt: await databaseTime(tx),
            },
          });
        const e = await this.event(
          tx,
          ctx,
          kind,
          { reason, requestId: requestId ?? null },
          b.id,
          r.id,
        );
        return { status: 201, reference: e.id };
      },
    });
  }
  private async eligibility(
    tx: Transaction,
    b: Booking,
    actorId: string,
    now: Date,
  ) {
    const r = this.latest(b),
      s = b.scheduledSession,
      failures: string[] = [],
      blocks: string[] = [];
    if (!r || r.verification || r.reviewDecision)
      blocks.push("NOT_PENDING_REVIEW");
    if (!r?.details) blocks.push("LEGACY_RECORD_REQUIRES_CORRECTION");
    if (r && (await this.withdrawal(tx, r.id)))
      blocks.push("WITHDRAWAL_PENDING");
    const d = r?.details as Snapshot | null;
    if (d && !d.versionId && r?.outcome === "NO_SHOW")
      failures.push("CHARGING_POLICY_NOT_CONFIGURED");
    if (
      d?.flags.includes("LATE_SUBMISSION") &&
      !(await tx.attendancePolicyEvent.findFirst({
        where: { revisionId: r!.id, kind: "LATE_APPROVED" },
      }))
    )
      blocks.push("LATE_APPROVAL_PENDING");
    if (d) failures.push(...d.flags.filter((x) => x !== "LATE_SUBMISSION"));
    const interval =
      d?.actualStart && d.actualEnd
        ? {
            startsAt: new Date(d.actualStart),
            endsAt: new Date(d.actualEnd),
            sessionTypeId: s.attendance?.servedSessionTypeId ?? s.sessionTypeId,
          }
        : {
            startsAt: s.attendance?.servedStartsAt ?? s.startsAt,
            endsAt: s.attendance?.servedEndsAt ?? s.endsAt,
            sessionTypeId: s.attendance?.servedSessionTypeId ?? s.sessionTypeId,
          };
    const invalid = serviceEligibility(b.membership, interval, now);
    if (invalid) failures.push(invalid);
    const through = effectiveThrough(b.membership);
    if (d && through && outsideGrace(through, d.policy.graceDays, now))
      failures.push("OUTSIDE_VERIFICATION_GRACE");
    const cancellation = await tx.bookingChangeRequest.findFirst({
      where: {
        bookingId: b.id,
        kind: "CANCEL",
        decision: { decision: "APPROVED" },
      },
      orderBy: { createdAt: "asc" },
    });
    const cancelAudit = await tx.auditLog.findFirst({
      where: {
        OR: [
          { action: "BOOKING_CANCELLED", targetId: b.id },
          { action: "SCHEDULED_SESSION_CANCELLED", targetId: s.id },
        ],
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const sourceSnapshot =
      cancellation?.policySnapshot ??
      (
        cancelAudit?.redactedDetails as {
          policySnapshot?: Prisma.JsonValue;
        } | null
      )?.policySnapshot;
    const cancellationSnapshot = sourceSnapshot as unknown as {
      id?: string | null;
      policy?: Policy;
    } | null;
    const cancellationPolicy = cancellationSnapshot?.policy ?? d?.policy;
    if (
      d &&
      r?.outcome === "CANCELLED" &&
      (cancellationSnapshot?.policy ? !cancellationSnapshot.id : !d.versionId)
    )
      failures.push("CHARGING_POLICY_NOT_CONFIGURED");
    const cancellationAt = cancellation?.createdAt ?? cancelAudit?.createdAt;
    const needsPolicy = d
      ? r!.outcome === "CANCELLED"
        ? (cancellationPolicy ?? d.policy)
        : d.policy
      : null;
    let needsCharge =
      d && needsPolicy
        ? charge(
            r!.outcome,
            needsPolicy,
            new Date(d.scheduledStart),
            cancellationAt,
          )
        : false;
    if (
      r?.outcome === "CANCELLED" &&
      cancellationPolicy?.cancellationCharge === "SHORT_NOTICE" &&
      !cancellationAt
    )
      failures.push("CANCELLATION_TIME_REVIEW_REQUIRED");
    const prior = b.verification;
    const priorDetails = prior?.details as {
      chargeUnits?: number;
      consumptionEntryId?: string | null;
    } | null;
    let previousCharge =
      priorDetails?.chargeUnits ??
      (prior?.entry?.kind === "CONSUMPTION" ? 1 : 0);
    const previousEntryId =
      priorDetails?.consumptionEntryId ?? prior?.entry?.id ?? null;
    if (
      previousEntryId &&
      (await tx.entitlementEntry.findFirst({
        where: { reversesId: previousEntryId },
      }))
    )
      previousCharge = 0;
    const sessionBased = b.membership.initialSessionAllowance !== null;
    if (!sessionBased) needsCharge = false;
    const balance = sessionBased ? await unitBalance(tx, b.membershipId) : null;
    if (needsCharge && !previousCharge && balance !== null && balance < 1)
      failures.push("INSUFFICIENT_ENTITLEMENT");
    if (
      needsCharge &&
      !(await tx.entitlementEntry.findFirst({
        where: { membershipId: b.membershipId, kind: "INITIAL_GRANT" },
      }))
    )
      failures.push("ENTITLEMENT_GRANT_REVIEW_REQUIRED");
    const actor = await tx.user.findUniqueOrThrow({
      where: { id: actorId },
      select: { role: true },
    });
    if (r?.submittedById === actorId)
      blocks.push(
        actor.role === "ADMIN"
          ? "SELF_VERIFICATION_REASON_REQUIRED"
          : "SELF_VERIFICATION_PROHIBITED",
      );
    if (r?.correctionOfVerificationId !== b.currentVerificationId)
      blocks.push("CORRECTION_SOURCE_STALE");
    return {
      r,
      d,
      blocks,
      failures: [...new Set(failures)],
      needsCharge,
      previousCharge,
      previousEntryId,
      balance,
      sessionBased,
    };
  }
  async verify(ctx: WriteContext, input: VerifyInput) {
    return this.commands.run({
      ...ctx,
      action: "attendance.verify",
      operation: "attendance.policy.verify",
      args: [input],
      scope: async (tx) => {
        await this.lock(tx, input.bookingId, true);
      },
      write: async (tx) => {
        this.enabled();
        const b = await this.lock(tx, input.bookingId, true);
        this.check(b, input);
        const now = await databaseTime(tx),
          a = await this.actor(tx, ctx),
          e = await this.eligibility(tx, b, a.id, now);
        const self = e.r?.submittedById === a.id;
        const blocks = e.blocks.filter(
          (x) => x !== "SELF_VERIFICATION_REASON_REQUIRED",
        );
        if (blocks.length) throw failure(409, blocks[0]);
        if (self && (a.role !== "ADMIN" || input.selfVerification !== true))
          throw failure(409, "SELF_VERIFICATION_REASON_REQUIRED");
        if (self) note(input.selfReason, true);
        if (
          e.failures.length &&
          (a.role !== "ADMIN" || !input.exceptionReason || !input.treatment)
        )
          throw failure(409, "ADMIN_EXCEPTION_REQUIRED");
        if (input.exceptionReason || input.treatment || input.overrideReason) {
          if (a.role !== "ADMIN")
            throw failure(403, "ADMIN_EXCEPTION_REQUIRED");
          note(input.exceptionReason ?? input.overrideReason, true);
          if (!input.treatment)
            throw failure(400, "ENTITLEMENT_TREATMENT_REQUIRED");
        }
        let target = e.needsCharge ? 1 : 0;
        if (input.treatment) target = input.treatment === "CHARGE_ONE" ? 1 : 0;
        if (!e.sessionBased || e.r!.outcome === "COACH_ABSENT") {
          if (input.treatment === "CHARGE_ONE")
            throw failure(409, "OUTCOME_CANNOT_CHARGE");
          target = 0;
        }
        if (target && !e.previousCharge && (e.balance ?? 0) < 1)
          throw failure(409, "INSUFFICIENT_ENTITLEMENT_NO_NEGATIVE_EXCEPTION");
        if (
          target &&
          !e.previousCharge &&
          !(await tx.entitlementEntry.findFirst({
            where: { membershipId: b.membershipId, kind: "INITIAL_GRANT" },
          }))
        )
          throw failure(409, "ENTITLEMENT_GRANT_REVIEW_REQUIRED");
        if (
          e.previousCharge > target &&
          (await hasCompetingRenewal(tx, {
            purchaseId: b.membership.purchaseId,
            clientId: b.clientId,
            packageVersionId: b.membership.purchase.packageVersionId,
            type: b.membership.purchase.type,
          }))
        )
          throw failure(409, "MEMBERSHIP_TRANSITION_INVALID");
        const id = randomUUID(),
          entryId = target && !e.previousCharge ? randomUUID() : null,
          delta = e.previousCharge - target;
        const details = {
          auditId: "",
          failures: e.failures,
          exceptionReason: note(input.exceptionReason) || null,
          overrideReason: note(input.overrideReason) || null,
          treatment: input.treatment ?? (target ? "CHARGE_ONE" : "NO_CHARGE"),
          selfVerification: self,
          selfReason: self ? note(input.selfReason, true) : null,
          actorRole: a.role,
          permission: a.role === "STAFF" ? "ATTENDANCE_VERIFY" : "ADMIN",
          authorizedAt: now.toISOString(),
          previousVerificationId: b.currentVerificationId,
          chargeUnits: target,
          consumptionEntryId: target ? (entryId ?? e.previousEntryId) : null,
          reversesEntryId: delta === 1 ? e.previousEntryId : null,
        };
        const av = await audit(tx, {
          actorId: a.id,
          requestId: ctx.requestId,
          action: "ATTENDANCE_VERIFIED",
          targetType: "ATTENDANCE_VERIFICATION",
          targetId: id,
          reason: input.exceptionReason ?? input.overrideReason,
          redactedDetails: json({
            ...details,
            bookingId: b.id,
            revisionId: e.r!.id,
            oldOutcome: b.verification?.revision.outcome ?? null,
            newOutcome: e.r!.outcome,
            debitUnits: delta,
          }),
        });
        details.auditId = av.id;
        await tx.attendanceVerification.create({
          data: {
            id,
            bookingId: b.id,
            revisionId: e.r!.id,
            membershipId: b.membershipId,
            adminId: a.id,
            scheduleRevision: input.expectedScheduleRevision,
            verifiedAt: now,
            policyRef: POLICY_REF,
            details: json(details),
            debitUnits: delta,
          },
        });
        if (delta === -1)
          await tx.entitlementEntry.create({
            data: {
              id: entryId!,
              membershipId: b.membershipId,
              clientId: b.clientId,
              kind: "CONSUMPTION",
              units: -1,
              sourceKey: "attendance:" + id,
              verificationId: id,
              actorId: a.id,
              auditId: av.id,
              policyRef: POLICY_REF,
            },
          });
        if (delta === 1) {
          if (!e.previousEntryId)
            throw failure(409, "CORRECTION_LEDGER_SOURCE_MISSING");
          await tx.entitlementEntry.create({
            data: {
              membershipId: b.membershipId,
              clientId: b.clientId,
              kind: "REVERSAL",
              units: 1,
              sourceKey: "attendance-correction:" + id,
              reversesId: e.previousEntryId,
              actorId: a.id,
              auditId: av.id,
              policyRef: POLICY_REF,
              reason: note(
                input.exceptionReason ??
                  input.overrideReason ??
                  "Verified attendance correction",
                true,
              ),
            },
          });
        }
        await this.event(
          tx,
          ctx,
          b.currentVerificationId ? "CORRECTION_VERIFIED" : "VERIFIED",
          {
            ...details,
            verificationId: id,
            oldVerificationId: b.currentVerificationId,
            newOutcome: e.r!.outcome,
            debitUnits: delta,
          },
          b.id,
          e.r!.id,
        );
        if (b.currentVerificationId)
          await this.finishDisputes(tx, ctx, b.id, b.currentVerificationId, id);
        return { status: 201, reference: id };
      },
    });
  }
  async queue(access: AccessContext, after?: string, sessionId?: string) {
    return this.read(access, "attendance.verify", async (tx) => {
      const now = await databaseTime(tx),
        policy = await this.currentPolicy(tx);
      const rows = await tx.booking.findMany({
        where: {
          OR: [
            { attendanceParticipants: { some: {} } },
            {
              status: { in: ["CONFIRMED", "CANCELLED"] },
              scheduledSession: {
                startsAt: {
                  lt: new Date(
                    now.valueOf() - policy.policy.submissionHours * 3600000,
                  ),
                },
              },
            },
          ],
          ...(sessionId ? { scheduledSessionId: sessionId } : {}),
          ...(after ? { id: { gt: after } } : {}),
        },
        include: bookingInclude,
        orderBy: { id: "asc" },
        take: 51,
      });
      return {
        serverTime: now,
        items: await Promise.all(
          rows.slice(0, 50).map(async (b) => {
            if (!this.latest(b))
              return {
                clientDisplayName: b.client.displayName,
                sessionTypeName: b.scheduledSession.sessionType.name,
                scheduledStart: b.scheduledSession.startsAt,
                scheduledEnd: b.scheduledSession.endsAt,
                currentVerificationId: null,
                bookingId: b.id,
                sessionId: b.scheduledSessionId,
                membershipId: b.membershipId,
                expectedRevision: 0,
                expectedScheduleRevision: b.scheduledSession.revision,
                outcome: null,
                submittedById: null,
                submittedAt: null,
                dueAt: new Date(
                  b.scheduledSession.startsAt.valueOf() +
                    policy.policy.submissionHours * 3600000,
                ),
                overdue: true,
                status: "OVERDUE",
                details: null,
                returnDecision: null,
                withdrawal: null,
                failures: [],
                blocks: ["ATTENDANCE_NOT_SUBMITTED"],
                balance:
                  b.membership.initialSessionAllowance === null
                    ? null
                    : await unitBalance(tx, b.membershipId),
                chargeUnits: 0,
              };
            const e = await this.eligibility(tx, b, access.userId, now),
              r = e.r!;
            return {
              clientDisplayName: b.client.displayName,
              sessionTypeName: b.scheduledSession.sessionType.name,
              scheduledStart: b.scheduledSession.startsAt,
              scheduledEnd: b.scheduledSession.endsAt,
              currentVerificationId: b.currentVerificationId,
              bookingId: b.id,
              sessionId: b.scheduledSessionId,
              membershipId: b.membershipId,
              expectedRevision: r.revision,
              expectedScheduleRevision: b.scheduledSession.revision,
              outcome: r.outcome,
              submittedById: r.submittedById,
              submittedAt: r.submittedAt,
              dueAt: new Date(
                r.submittedAt.valueOf() +
                  (e.d?.policy.reviewHours ?? 48) * 3600000,
              ),
              overdue:
                now.valueOf() >
                r.submittedAt.valueOf() +
                  (e.d?.policy.reviewHours ?? 48) * 3600000,
              status: r.verification
                ? "VERIFIED"
                : r.reviewDecision
                  ? "RETURNED"
                  : "PENDING_REVIEW",
              details: e.d,
              returnDecision: r.reviewDecision,
              withdrawal: await this.withdrawal(tx, r.id),
              failures: e.failures,
              blocks: e.blocks,
              balance: e.balance,
              chargeUnits: e.needsCharge ? 1 : 0,
            };
          }),
        ),
        nextCursor: rows.length > 50 ? rows[49].id : null,
      };
    });
  }
  async history(access: AccessContext, bookingId?: string, after?: string) {
    return this.read(access, "account.self", async (tx) => {
      const { user } = await this.sessions.authorize(tx, access, [
        "account.self",
      ]);
      const reviewer = hasAction(
        user.role,
        user.grants.map((g) => g.permission),
        "attendance.verify",
      );
      if (after) {
        const cursor = await tx.booking.findFirst({
          where: {
            id: after,
            ...(user.role === "CLIENT"
              ? { clientId: user.id }
              : user.role === "COACH"
                ? {
                    scheduledSession: {
                      coachId: user.id,
                      OR: [
                        { attendance: { is: null } },
                        { attendance: { is: { servedCoachId: user.id } } },
                      ],
                    },
                  }
                : reviewer
                  ? {}
                  : { id: "00000000-0000-0000-0000-000000000000" }),
          },
          select: { id: true },
        });
        if (!cursor) throw failure(400, "INVALID_ATTENDANCE_CURSOR");
      }
      const rows = await tx.booking.findMany({
        where: {
          ...(bookingId ? { id: bookingId } : {}),
          ...(user.role === "CLIENT"
            ? { clientId: user.id }
            : user.role === "COACH"
              ? {
                  scheduledSession: {
                    coachId: user.id,
                    OR: [
                      { attendance: { is: null } },
                      { attendance: { is: { servedCoachId: user.id } } },
                    ],
                  },
                }
              : reviewer
                ? {}
                : { id: "00000000-0000-0000-0000-000000000000" }),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 51,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        include: {
          membership: { select: { initialSessionAllowance: true } },
          scheduledSession: true,
          verification: { include: { revision: true } },
          attendanceParticipants: {
            include: {
              revisions: {
                orderBy: { revision: "asc" },
                include: revisionInclude,
              },
            },
          },
        },
      });
      if (bookingId && !rows.length) throw failure(404, "BOOKING_NOT_FOUND");
      return {
        nextCursor: rows.length > 50 ? rows[49].id : null,
        items: await Promise.all(
          rows.slice(0, 50).map(async (b) => ({
            bookingId: b.id,
            sessionId: b.scheduledSessionId,
            scheduledStart: b.scheduledSession.startsAt,
            scheduledEnd: b.scheduledSession.endsAt,
            bookingStatus: b.status,
            balance:
              b.membership.initialSessionAllowance === null
                ? null
                : await unitBalance(tx, b.membershipId),
            currentVerificationId: b.currentVerificationId,
            revisions:
              b.attendanceParticipants[0]?.revisions.map((r) => {
                const d = r.details as Snapshot | null;
                return {
                  id: r.id,
                  revision: r.revision,
                  outcome: r.outcome,
                  submittedAt: r.submittedAt,
                  verifiedAt: r.verification?.verifiedAt ?? null,
                  verificationId: r.verification?.id ?? null,
                  status: r.verification
                    ? "VERIFIED"
                    : r.reviewDecision
                      ? "RETURNED"
                      : "PENDING_REVIEW",
                  actualStart: d?.actualStart ?? null,
                  actualEnd: d?.actualEnd ?? null,
                  durationMinutes: d?.durationMinutes ?? null,
                  correctionOfVerificationId: r.correctionOfVerificationId,
                  ...(user.role !== "CLIENT"
                    ? { details: d, returnDecision: r.reviewDecision }
                    : {}),
                };
              }) ?? [],
          })),
        ),
      };
    });
  }
  private async disputeState(tx: Transaction, id: string) {
    const events = await tx.attendancePolicyEvent.findMany({
      where: { disputeId: id, kind: { not: "EVIDENCE_ACCESSED" } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    let state = "RECEIVED",
      reviewerId: string | null = null,
      correctionVerificationId: string | null = null;
    for (const e of events) {
      const d = e.data as Record<string, unknown>;
      if (typeof d.state === "string") state = d.state;
      if (typeof d.reviewerId === "string") reviewerId = d.reviewerId;
      if (typeof d.correctionVerificationId === "string")
        correctionVerificationId = d.correctionVerificationId;
    }
    return { state, reviewerId, correctionVerificationId, events };
  }
  private async disputeAccess(
    tx: Transaction,
    access: AccessContext,
    id: string,
    reviewer = false,
  ) {
    const d = await tx.attendanceDispute.findUnique({ where: { id } });
    if (!d) throw failure(404, "DISPUTE_NOT_FOUND");
    const { user } = await this.sessions.authorize(tx, access, [
      reviewer ? "attendance.verify" : "account.self",
    ]);
    if (user.role === "CLIENT") {
      if (reviewer || user.id !== d.clientId)
        throw failure(404, "DISPUTE_NOT_FOUND");
    } else if (
      !hasAction(
        user.role,
        user.grants.map((g) => g.permission),
        "attendance.verify",
      )
    )
      throw failure(404, "DISPUTE_NOT_FOUND");
    return d;
  }
  async disputes(access: AccessContext, after?: string) {
    return this.read(access, "account.self", async (tx) => {
      const { user } = await this.sessions.authorize(tx, access, [
        "account.self",
      ]);
      const reviewer = hasAction(
        user.role,
        user.grants.map((g) => g.permission),
        "attendance.verify",
      );
      if (user.role !== "CLIENT" && !reviewer) throw failure(403, "FORBIDDEN");
      const scope = !reviewer ? { clientId: user.id } : {};
      if (after) {
        const anchor = await tx.attendanceDispute.findFirst({
          where: { id: after, ...scope },
          select: { id: true },
        });
        if (!anchor) throw failure(400, "INVALID_ATTENDANCE_CURSOR");
      }
      const rows = await tx.attendanceDispute.findMany({
        where: scope,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: 51,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      });
      return {
        items: await Promise.all(
          rows.slice(0, 50).map(async (d) => {
            const s = await this.disputeState(tx, d.id);
            return {
              ...d,
              lateExceptionReason: reviewer ? d.lateExceptionReason : undefined,
              state: s.state,
              reviewerId: reviewer ? s.reviewerId : undefined,
              correctionVerificationId: s.correctionVerificationId,
              overdue:
                openStates.has(s.state) &&
                !s.correctionVerificationId &&
                d.dueAt < (await databaseTime(tx)),
              events: s.events.map((e) => {
                const v = e.data as Record<string, unknown>;
                return {
                  id: e.id,
                  kind: e.kind,
                  createdAt: e.createdAt,
                  state: v.state,
                  publicExplanation: v.publicExplanation,
                  ...(reviewer ? { actorId: e.actorId, data: v } : {}),
                };
              }),
              evidence: await tx.attendanceEvidence.findMany({
                where: { disputeId: d.id },
                select: {
                  id: true,
                  mediaType: true,
                  bytes: true,
                  createdAt: true,
                },
              }),
            };
          }),
        ),
        nextCursor: rows.length > 50 ? rows[49].id : null,
      };
    });
  }
  async createDispute(
    ctx: WriteContext,
    input: {
      bookingId: string;
      verificationId: string;
      reason: string;
      explanation: string;
      lateExceptionReason?: string;
    },
  ) {
    if (
      ![
        "OUTCOME_INCORRECT",
        "TIMING_INCORRECT",
        "ENTITLEMENT_INCORRECT",
        "OTHER",
      ].includes(input.reason)
    )
      throw failure(400, "INVALID_DISPUTE_REASON");
    const explanation = note(input.explanation, true, 2000);
    return this.commands.run({
      ...ctx,
      action: "account.self",
      operation: "attendance.dispute.create",
      args: [input],
      scope: async (tx) => {
        const b = await this.lock(tx, input.bookingId);
        const a = await this.actor(tx, ctx);
        if (
          (a.role !== "CLIENT" && a.role !== "ADMIN") ||
          (a.role === "CLIENT" && b.clientId !== a.id)
        )
          throw failure(404, "BOOKING_NOT_FOUND");
      },
      write: async (tx) => {
        const b = await this.lock(tx, input.bookingId),
          a = await this.actor(tx, ctx),
          now = await databaseTime(tx);
        const v = await tx.attendanceVerification.findFirst({
          where: { id: input.verificationId, bookingId: b.id },
        });
        if (!v) throw failure(404, "VERIFICATION_NOT_FOUND");
        const late = now.valueOf() > v.verifiedAt.valueOf() + 14 * 86400000;
        if (late && a.role !== "ADMIN")
          throw failure(409, "DISPUTE_DEADLINE_EXPIRED");
        if (late) note(input.lateExceptionReason, true);
        const d = await tx.attendanceDispute.create({
          data: {
            bookingId: b.id,
            verificationId: v.id,
            clientId: b.clientId,
            reason: input.reason,
            explanation,
            lateExceptionReason: late
              ? note(input.lateExceptionReason, true)
              : null,
            createdAt: now,
            dueAt: new Date(now.valueOf() + 48 * 3600000),
          },
        });
        await this.event(
          tx,
          ctx,
          "DISPUTE_RECEIVED",
          {
            state: "RECEIVED",
            publicExplanation: explanation,
            reason: input.reason,
            lateExceptionReason: d.lateExceptionReason,
          },
          b.id,
          undefined,
          d.id,
        );
        return { status: 201, reference: d.id };
      },
    });
  }
  async disputeAction(
    ctx: WriteContext,
    id: string,
    input: {
      action:
        | "ASSIGN"
        | "ACCEPTED"
        | "REJECTED"
        | "MORE_INFORMATION_REQUIRED"
        | "RESPOND"
        | "WITHDRAW";
      explanation: string;
      internalNotes?: string;
      expectedEventId: string;
    },
  ) {
    const client = ["RESPOND", "WITHDRAW"].includes(input.action),
      explanation = note(input.explanation, true, 2000),
      internalNotes = note(input.internalNotes);
    if (client && input.internalNotes !== undefined)
      throw failure(400, "INVALID_INPUT");
    return this.commands.run({
      ...ctx,
      action: client ? "account.self" : "attendance.verify",
      operation: "attendance.dispute." + input.action,
      args: [id, input],
      scope: async (tx) => {
        const d = await this.disputeAccess(tx, ctx.access, id, !client);
        await this.lock(tx, d.bookingId);
        if (client && d.clientId !== ctx.access.userId)
          throw failure(404, "DISPUTE_NOT_FOUND");
      },
      write: async (tx) => {
        const d = await this.disputeAccess(tx, ctx.access, id, !client),
          s = await this.disputeState(tx, id);
        await this.lock(tx, d.bookingId);
        if (s.events.at(-1)?.id !== input.expectedEventId)
          throw failure(409, "DISPUTE_STATE_STALE");
        if (
          !["RECEIVED", "IN_REVIEW", "MORE_INFORMATION_REQUIRED"].includes(
            s.state,
          )
        )
          throw failure(409, "DISPUTE_TERMINAL");
        let state: string,
          reviewerId = s.reviewerId;
        if (client) {
          if (input.action === "RESPOND") {
            if (s.state !== "MORE_INFORMATION_REQUIRED")
              throw failure(409, "INFORMATION_NOT_REQUESTED");
            state = reviewerId ? "IN_REVIEW" : "RECEIVED";
          } else state = "WITHDRAWN";
        } else {
          // FIFO is per attendance record, across independently identified disputes.
          const earlier = await tx.attendanceDispute.findMany({
            where: {
              bookingId: d.bookingId,
              OR: [
                { createdAt: { lt: d.createdAt } },
                { createdAt: d.createdAt, id: { lt: d.id } },
              ],
            },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          });
          for (const e of earlier) {
            const es = await this.disputeState(tx, e.id);
            if (openStates.has(es.state) && !es.correctionVerificationId)
              throw failure(409, "DISPUTE_FIFO_PENDING");
          }
          if (reviewerId && reviewerId !== ctx.access.userId)
            throw failure(409, "DISPUTE_ASSIGNED_TO_ANOTHER_REVIEWER");
          reviewerId = ctx.access.userId;
          state = input.action === "ASSIGN" ? "IN_REVIEW" : input.action;
          if (
            ![
              "IN_REVIEW",
              "ACCEPTED",
              "REJECTED",
              "MORE_INFORMATION_REQUIRED",
            ].includes(state)
          )
            throw failure(400, "INVALID_DISPUTE_DECISION");
        }
        const e = await this.event(
          tx,
          ctx,
          "DISPUTE_" + state,
          {
            old: s.state,
            state,
            reviewerId,
            publicExplanation: explanation,
            internalNotes,
          },
          d.bookingId,
          undefined,
          id,
        );
        if (state === "ACCEPTED")
          await this.event(
            tx,
            ctx,
            "CORRECTION_REQUESTED",
            {
              disputeId: id,
              verificationId: d.verificationId,
              reason: explanation,
            },
            d.bookingId,
          );
        return { status: 201, reference: e.id };
      },
    });
  }
  private async finishDisputes(
    tx: Transaction,
    ctx: WriteContext,
    bookingId: string,
    oldVerificationId: string,
    newVerificationId: string,
  ) {
    const rows = await tx.attendanceDispute.findMany({
      where: { bookingId },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    let accepted: string | null = null;
    for (const d of rows) {
      const s = await this.disputeState(tx, d.id);
      if (s.state === "ACCEPTED" && !s.correctionVerificationId) {
        accepted = d.id;
        await this.event(
          tx,
          ctx,
          "DISPUTE_CORRECTION_COMPLETED",
          {
            state: "ACCEPTED",
            correctionVerificationId: newVerificationId,
            publicExplanation:
              "The accepted dispute was resolved through a verified attendance correction.",
          },
          bookingId,
          undefined,
          d.id,
        );
        break;
      }
    }
    for (const d of rows) {
      if (d.id === accepted) continue;
      const s = await this.disputeState(tx, d.id);
      if (openStates.has(s.state) && !s.correctionVerificationId)
        await this.event(
          tx,
          ctx,
          "DISPUTE_SUPERSEDED",
          {
            old: s.state,
            state: "SUPERSEDED",
            correctionVerificationId: newVerificationId,
            publicExplanation:
              "A verified correction has replaced the attendance record covered by this dispute.",
          },
          bookingId,
          undefined,
          d.id,
        );
    }
  }
  async preview(ctx: WriteContext, selections: Selection[]) {
    if (
      !Array.isArray(selections) ||
      !selections.length ||
      selections.length > 50 ||
      new Set(selections.map((s) => s.bookingId)).size !== selections.length
    )
      throw failure(400, "INVALID_BATCH_SELECTION");
    const result = await this.commands.run({
      ...ctx,
      action: "attendance.verify",
      operation: "attendance.batch.preview",
      args: [selections],
      write: async (tx) => {
        const now = await databaseTime(tx),
          items = [];
        for (const s of [...selections].sort((a, b) =>
          a.bookingId.localeCompare(b.bookingId),
        )) {
          const b = await tx.booking.findUnique({
            where: { id: s.bookingId },
            include: bookingInclude,
          });
          if (!b) {
            items.push({
              ...s,
              eligible: false,
              exclusions: ["BOOKING_NOT_FOUND"],
            });
            continue;
          }
          const e = await this.eligibility(tx, b, ctx.access.userId, now);
          const exclusions = [...e.blocks, ...e.failures];
          if (s.expectedRevision !== e.r?.revision)
            exclusions.push("ATTENDANCE_REVISION_STALE");
          if (s.expectedScheduleRevision !== b.scheduledSession.revision)
            exclusions.push("SCHEDULED_SESSION_CHANGED");
          items.push({
            ...s,
            outcome: e.r?.outcome,
            chargeUnits: e.needsCharge ? 1 : 0,
            eligible: !exclusions.length,
            exclusions,
          });
        }
        const id = randomUUID(),
          event = await this.event(
            tx,
            ctx,
            "BULK_PREVIEWED",
            { items },
            undefined,
            undefined,
            undefined,
            id,
          );
        await tx.attendanceBatch.create({
          data: {
            id,
            actorId: ctx.access.userId,
            auditId: event.auditId,
            selections: json({ items }),
            createdAt: now,
            expiresAt: new Date(now.valueOf() + 5 * 60000),
          },
        });
        return { status: 201, reference: id };
      },
    });
    return this.batch(ctx.access, result.reference!);
  }
  async batch(access: AccessContext, id: string) {
    return this.read(access, "attendance.verify", async (tx) => {
      const b = await tx.attendanceBatch.findFirst({
        where: { id, actorId: access.userId },
      });
      if (!b) throw failure(404, "BATCH_NOT_FOUND");
      return {
        ...b,
        results: await tx.attendanceBatchResult.findMany({
          where: { batchId: id },
          orderBy: { bookingId: "asc" },
        }),
      };
    });
  }
  async executeBatch(ctx: WriteContext, id: string, confirm: boolean) {
    if (confirm !== true) throw failure(400, "BATCH_CONFIRMATION_REQUIRED");
    const batch = await this.batch(ctx.access, id),
      items = (
        batch.selections as unknown as {
          items: (Selection & { eligible: boolean; exclusions: string[] })[];
        }
      ).items;
    const existing = await this.db.attendanceBatchResult.count({
      where: { batchId: id },
    });
    const started = await this.db.attendancePolicyEvent.findFirst({
      where: {
        actorId: ctx.access.userId,
        kind: "BULK_CONFIRMED",
        data: { path: ["batchId"], equals: id },
      },
      select: { id: true },
    });
    const now = await this.db.command(databaseTime);
    if (!existing && !started && batch.expiresAt < now)
      throw failure(409, "BATCH_PREVIEW_EXPIRED");
    await this.commands.run({
      ...ctx,
      action: "attendance.verify",
      operation: "attendance.batch.confirm",
      args: [id, confirm],
      write: async (tx) => {
        await this.event(tx, ctx, "BULK_CONFIRMED", {
          batchId: id,
          selections: items,
        });
        return { status: 204 };
      },
    });
    for (const s of items) {
      if (
        await this.db.attendanceBatchResult.findUnique({
          where: { batchId_bookingId: { batchId: id, bookingId: s.bookingId } },
        })
      )
        continue;
      let result: Record<string, unknown>;
      if (!s.eligible)
        result = { status: "EXCLUDED", exclusions: s.exclusions };
      else
        try {
          const v = await this.verify(
            { ...ctx, key: "batch." + id + "." + s.bookingId },
            {
              bookingId: s.bookingId,
              expectedRevision: s.expectedRevision,
              expectedScheduleRevision: s.expectedScheduleRevision,
            },
          );
          result = { status: "VERIFIED", verificationId: v.reference };
        } catch (error) {
          if (!(error && typeof error === "object" && "getResponse" in error))
            throw error;
          const body = (
            error as { getResponse: () => { code?: string } }
          ).getResponse();
          result = {
            status: "FAILED",
            code: body.code ?? "VERIFICATION_FAILED",
          };
        }
      await this.commands.run({
        ...ctx,
        key: "batch.result." + id + "." + s.bookingId,
        action: "attendance.verify",
        operation: "attendance.batch.result",
        args: [id, s.bookingId, result],
        write: async (tx) => {
          await tx.attendanceBatchResult.createMany({
            data: { batchId: id, bookingId: s.bookingId, result: json(result) },
            skipDuplicates: true,
          });
          await this.event(
            tx,
            ctx,
            "BULK_RESULT",
            { batchId: id, selection: s, result },
            s.bookingId,
          );
          return { status: 204 };
        },
      });
    }
    return this.batch(ctx.access, id);
  }
  async uploadEvidence(
    ctx: WriteContext,
    disputeId: string,
    content: Buffer,
    type: string,
  ) {
    content = validateEvidence(content, type);
    const hash = createHash("sha256").update(content).digest("hex");
    return this.commands.run({
      ...ctx,
      action: "account.self",
      operation: "attendance.dispute.evidence",
      args: [disputeId, hash, type, content.length],
      scope: async (tx) => {
        const d = await this.disputeAccess(tx, ctx.access, disputeId);
        if (d.clientId !== ctx.access.userId)
          throw failure(404, "DISPUTE_NOT_FOUND");
        await this.lock(tx, d.bookingId);
      },
      write: async (tx) => {
        const d = await this.disputeAccess(tx, ctx.access, disputeId),
          state = await this.disputeState(tx, disputeId);
        if (
          !["RECEIVED", "IN_REVIEW", "MORE_INFORMATION_REQUIRED"].includes(
            state.state,
          )
        )
          throw failure(409, "DISPUTE_TERMINAL");
        if ((await tx.attendanceEvidence.count({ where: { disputeId } })) >= 5)
          throw failure(409, "EVIDENCE_LIMIT_REACHED");
        const id = randomUUID(),
          e = await this.event(
            tx,
            ctx,
            "EVIDENCE_ADDED",
            {
              evidenceId: id,
              contentHash: hash,
              mediaType: type,
              bytes: content.length,
            },
            d.bookingId,
            undefined,
            d.id,
          );
        await tx.attendanceEvidence.create({
          data: {
            id,
            disputeId,
            actorId: ctx.access.userId,
            auditId: e.auditId,
            contentHash: hash,
            mediaType: type,
            bytes: content.length,
            content: new Uint8Array(content),
          },
        });
        return { status: 201, reference: id };
      },
    });
  }
  async downloadEvidence(ctx: WriteContext, id: string) {
    return this.read(ctx.access, "account.self", async (tx) => {
      const meta = await tx.attendanceEvidence.findUnique({
        where: { id },
        select: { id: true, disputeId: true, mediaType: true, bytes: true },
      });
      if (!meta) throw failure(404, "EVIDENCE_NOT_FOUND");
      const d = await this.disputeAccess(tx, ctx.access, meta.disputeId);
      await this.event(
        tx,
        ctx,
        "EVIDENCE_ACCESSED",
        { evidenceId: id },
        d.bookingId,
        undefined,
        d.id,
      );
      const row = await tx.attendanceEvidence.findUniqueOrThrow({
        where: { id },
        select: { content: true },
      });
      return { ...meta, content: Buffer.from(row.content) };
    });
  }

  // Persistent deadlines create notifications only. No outcome, approval, assignment or ledger mutation occurs here.
  async sweep(limit = 50, shouldContinue: () => boolean = () => true) {
    if (!isAttendanceEnabled(this.config)) return { processed: 0 };
    const policy = await this.db.command((tx) => this.currentPolicy(tx)),
      p = policy.policy,
      max = Math.min(50, Math.max(1, limit));
    const candidates = await this.db.$queryRaw<
      {
        bookingId: string;
        kind: string;
        key: string;
        revisionId: string | null;
        disputeId: string | null;
      }[]
    >`
   WITH missing AS (
    SELECT b.id AS "bookingId",stage.kind,('submission.'||b.id||'.'||stage.kind) AS key,NULL::uuid AS "revisionId",NULL::uuid AS "disputeId"
    FROM booking b JOIN scheduled_session s ON s.id=b.scheduled_session_id
    CROSS JOIN (VALUES ('ATTENDANCE_REMINDER',${Math.min(...p.reminderHours)}::integer),('ATTENDANCE_DEADLINE',${p.submissionHours}::integer),('ATTENDANCE_OVERDUE',${p.submissionHours}::integer)) stage(kind,hours)
    WHERE b.status IN ('CONFIRMED','CANCELLED') AND s.starts_at+make_interval(hours=>stage.hours)<=clock_timestamp()
     AND (stage.kind<>'ATTENDANCE_OVERDUE' OR s.starts_at+make_interval(hours=>stage.hours)<clock_timestamp())
     AND NOT EXISTS(SELECT 1 FROM attendance_revision r WHERE r.booking_id=b.id)
   ), reviews AS (
    SELECT b.id,'ATTENDANCE_REVIEW_OVERDUE',('review.'||r.id),r.id,NULL::uuid FROM booking b
    JOIN LATERAL(SELECT r0.* FROM attendance_revision r0 WHERE r0.booking_id=b.id ORDER BY revision DESC LIMIT 1) r ON true
    WHERE NOT EXISTS(SELECT 1 FROM attendance_verification v WHERE v.revision_id=r.id) AND NOT EXISTS(SELECT 1 FROM attendance_review_decision d WHERE d.revision_id=r.id)
     AND r.submitted_at+make_interval(hours=>COALESCE((r.details->'policy'->>'reviewHours')::integer,48))<clock_timestamp()
   ), disputes AS (
    SELECT d.booking_id,'DISPUTE_OVERDUE',('dispute.'||d.id),NULL::uuid,d.id FROM attendance_dispute d
    LEFT JOIN LATERAL(SELECT e.data FROM attendance_policy_event e WHERE e.dispute_id=d.id AND e.data ? 'state' ORDER BY created_at DESC,id DESC LIMIT 1) last ON true
    WHERE d.due_at<clock_timestamp() AND COALESCE(last.data->>'state','RECEIVED') IN ('RECEIVED','IN_REVIEW','MORE_INFORMATION_REQUIRED','ACCEPTED') AND NOT COALESCE(last.data ? 'correctionVerificationId',false)
   ), all_candidates AS(SELECT * FROM missing UNION ALL SELECT * FROM reviews UNION ALL SELECT * FROM disputes)
   SELECT c.* FROM all_candidates c WHERE NOT EXISTS(SELECT 1 FROM attendance_reminder r WHERE r.key=c.key) ORDER BY c.key LIMIT ${max}`;
    let processed = 0;
    for (const c of candidates) {
      if (!shouldContinue()) break;
      await this.db.command(async (tx) => {
        const b = await this.lock(tx, c.bookingId),
          r = this.latest(b);
        if (await tx.attendanceReminder.findUnique({ where: { key: c.key } }))
          return;
        if (
          c.kind.startsWith("ATTENDANCE_") &&
          c.kind !== "ATTENDANCE_REVIEW_OVERDUE" &&
          r
        )
          return;
        if (
          c.kind === "ATTENDANCE_REVIEW_OVERDUE" &&
          (!r || r.id !== c.revisionId || r.verification || r.reviewDecision)
        )
          return;
        if (c.disputeId) {
          const d = await this.disputeState(tx, c.disputeId);
          if (!openStates.has(d.state) || d.correctionVerificationId) return;
        }
        const e = await this.event(
          tx,
          null,
          c.kind,
          { policyVersionId: policy.id },
          c.bookingId,
          c.revisionId ?? undefined,
          c.disputeId ?? undefined,
        );
        await tx.attendanceReminder.create({
          data: { key: c.key, auditId: e.auditId },
        });
        processed++;
      });
    }
    return { processed };
  }
}
