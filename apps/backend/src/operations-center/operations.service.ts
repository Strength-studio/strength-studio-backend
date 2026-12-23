import {loadAttendancePolicy} from '../attendance-policy/repository';
import {EXPECTED_MIGRATION} from '../platform/schema-version';
import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import {
  AccessContext,
  lockIdentity,
  Sessions,
} from "../identity/session.service";
import { Database, Transaction, databaseTime } from "../platform/database";
import { DeliveryWorkerService } from "../platform/delivery-worker.service";
import { Commands } from "../platform/commands";
import { audit } from "../platform/audit";
import { failure } from "../platform/http";
import {
  CONFIG,
  Config,
  isSandboxEmailEnabled,
  isSmtpEmailEnabled,
} from "../platform/config";
import { riyadhDate } from "../platform/riyadh-calendar";
import { OperationsQuery, ExportDto, queueKinds } from "./operations.dto";
import { memberStates, queueCte, operationalAuditActions } from "./queries";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
type Context = { access: AccessContext; key?: string; requestId: string };
@Injectable()
export class OperationsCenter {
  constructor(
    private readonly db: Database,
    private readonly sessions: Sessions,
    private readonly commands: Commands,
    private readonly worker: DeliveryWorkerService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}
  private async authorize(tx: Transaction, a: AccessContext) {
    await lockIdentity(tx, a.userId, a.sessionId);
    await this.sessions.authorize(tx, a, ["operations.read"]);
  }
  private cursor(value?: string, kind?: string): [string, string] | undefined {
    if (!value) return;
    try {
      const raw = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
      if (
        !Array.isArray(raw) ||
        raw.length !== 2 ||
        !queueKinds.includes(raw[0]) ||
        typeof raw[1] !== "string" ||
        !uuid.test(raw[1]) ||
        (kind && kind !== raw[0]) ||
        Buffer.from(JSON.stringify(raw)).toString("base64url") !== value
      )
        throw Error();
      return [raw[0], raw[1]];
    } catch {
      throw failure(400, "INVALID_OPERATIONS_CURSOR");
    }
  }
  private async queuePage(tx: Transaction, q: OperationsQuery) {
    const now = await databaseTime(tx),
      today = riyadhDate(now),
      cursor = this.cursor(q.after, q.kind),
      scope = q.kind ? Prisma.sql`AND kind=${q.kind}` : Prisma.empty,
      limit = q.limit ?? 50;
    const [result] = await tx.$queryRaw<
      {
        page: {
          valid: boolean;
          items: {
            kind: string;
            id: string;
            clientId: string | null;
            label: string;
            status: string;
            amount: string | null;
            startsAt: string | null;
            sourceSessionId: string | null;
          }[];
          more: boolean;
        };
      }[]
    >`${queueCte(today)},filtered AS(SELECT * FROM queues WHERE true ${scope}),page AS(SELECT * FROM filtered ${cursor ? Prisma.sql`WHERE(kind,id)>(${cursor[0]},${cursor[1]}::uuid)` : Prisma.empty} ORDER BY kind,id LIMIT ${limit + 1}) SELECT jsonb_build_object('valid',${cursor ? Prisma.sql`EXISTS(SELECT 1 FROM filtered WHERE kind=${cursor[0]} AND id=${cursor[1]}::uuid)` : Prisma.sql`true`},'items',COALESCE((SELECT jsonb_agg(jsonb_build_object('kind',kind,'id',id,'clientId',client_id,'label',label,'status',status,'amount',CASE WHEN amount IS NULL THEN NULL ELSE amount::numeric(30,2)::text END,'startsAt',starts_at,'sourceSessionId',source_session_id)ORDER BY kind,id)FROM page),'[]'::jsonb),'more',(SELECT count(*)>${limit} FROM page))AS page`;
    if (!result.page.valid) throw failure(400, "INVALID_OPERATIONS_CURSOR");
    const rows = result.page.items.slice(0, limit),
      last = rows[rows.length - 1];
    return {
      items: rows,
      nextCursor:
        result.page.more && last
          ? Buffer.from(JSON.stringify([last.kind, last.id])).toString(
              "base64url",
            )
          : null,
      asOf: now.toISOString(),
      businessDate: today,
    };
  }
  private async reportSnapshot(tx: Transaction) {
    const now = await databaseTime(tx),
      today = riyadhDate(now);
    const [result] = await tx.$queryRaw<
      { report: Prisma.JsonObject }[]
    >`WITH members AS(${memberStates(today)}) SELECT jsonb_build_object(
   'asOf',${now}::timestamptz,'businessDate',${today},'currency','SAR','scope','ALL_PERSISTED_RECORDS',
   'memberships',COALESCE((SELECT jsonb_object_agg(effective_status,n::text)FROM(SELECT effective_status,count(*)n FROM members GROUP BY effective_status)x),'{}'::jsonb),
   'bookings',COALESCE((SELECT jsonb_object_agg(status,n::text)FROM(SELECT status::text,count(*)n FROM booking GROUP BY status)x),'{}'::jsonb),
   'attendance',jsonb_build_object('submittedRevisions',(SELECT count(*)::text FROM attendance_revision),'verifiedParticipants',(SELECT count(*)::text FROM booking WHERE current_verification_id IS NOT NULL),
    'verificationEvents',(SELECT count(*)::text FROM attendance_verification),
    'verifiedCompletedSessions',(SELECT count(*)::text FROM booking b JOIN attendance_verification v ON v.id=b.current_verification_id JOIN attendance_revision r ON r.id=v.revision_id WHERE r.outcome::text IN ('COMPLETED','ATTENDED')),
    'verifiedActualDurationMinutes',(SELECT COALESCE(sum((r.details->>'durationMinutes')::numeric),0)::text FROM booking b JOIN attendance_verification v ON v.id=b.current_verification_id JOIN attendance_revision r ON r.id=v.revision_id WHERE r.outcome::text='COMPLETED'),
    'legacyCompletionsWithoutActualTimes',(SELECT count(*)::text FROM booking b JOIN attendance_verification v ON v.id=b.current_verification_id JOIN attendance_revision r ON r.id=v.revision_id WHERE r.outcome::text='ATTENDED')),
   'entitlements',jsonb_build_object('ledgerUnitsAllStatuses',(SELECT COALESCE(sum(units),0)::text FROM entitlement_entry),'grantCount',(SELECT count(*)::text FROM entitlement_entry WHERE kind='INITIAL_GRANT'),'consumptionCount',(SELECT count(*)::text FROM entitlement_entry WHERE kind='CONSUMPTION'),'note','Ledger units include expired/suspended Memberships; no TIME session units.'),
   'money',jsonb_build_object(
    'recordedReceipts',(SELECT COALESCE(sum(amount),0)::numeric(30,2)::text FROM payment),
    'verifiedReceipts',(SELECT COALESCE(sum(amount),0)::numeric(30,2)::text FROM payment WHERE status::text='VERIFIED'),
    'authorizedPrincipal',(SELECT COALESCE(sum(effective_principal),0)::numeric(30,2)::text FROM payment_position WHERE authorized),
    'netPurchaseSettlement',(SELECT COALESCE(sum(settlement_delta),0)::numeric(30,2)::text FROM financial_posting),
    'spendableUnapplied',(SELECT COALESCE(sum(available_amount),0)::numeric(30,2)::text FROM payment_position WHERE authorized),
    'creditBalance',(SELECT COALESCE(sum(balance_amount),0)::numeric(30,2)::text FROM credit_position),
    'refundHolds',(SELECT COALESCE(sum(amount),0)::numeric(30,2)::text FROM refund_hold),
    'actualRefundPayout',(SELECT COALESCE(sum(amount),0)::numeric(30,2)::text FROM finance_entry WHERE kind='REFUND_PAID'),
    'returnedPayout',(SELECT COALESCE(sum(amount),0)::numeric(30,2)::text FROM finance_entry WHERE kind='REFUND_RETURNED'),
    'outstandingReceivable',(SELECT COALESCE(sum(outstanding_amount),0)::numeric(30,2)::text FROM purchase_position),
    'overdueInstallments',(SELECT COALESCE(sum(outstanding_amount),0)::numeric(30,2)::text FROM installment_position WHERE outstanding_amount>0 AND effective_due_on<${today}::date),
    'purchasesRequiringReview',(SELECT count(*)::text FROM purchase WHERE jsonb_typeof(terms->'price') IS DISTINCT FROM 'string' OR terms->>'price' !~ '^(0|[1-9][0-9]{0,14})[.][0-9]{2}$' OR terms->>'currency' IS DISTINCT FROM 'SAR'),
    'note','Known persisted amounts; invalid frozen prices require separate review. Receipts and settlement are not revenue.'),
   'notifications',COALESCE((SELECT jsonb_object_agg(state,n::text)FROM(SELECT state,count(*)n FROM notification_outbox GROUP BY state)x),'{}'::jsonb)
  ) AS report`;
    return result.report;
  }
  private async auditPage(tx: Transaction, q: OperationsQuery) {
    if (q.kind || (q.after && !uuid.test(q.after)))
      throw failure(400, "INVALID_OPERATIONS_CURSOR");
    const limit = q.limit ?? 50,
      allowed = Prisma.join(operationalAuditActions);
    const [row] = await tx.$queryRaw<
      { page: { valid: boolean; items: Prisma.JsonObject[]; more: boolean } }[]
    >`WITH scoped AS(SELECT id,created_at AS "createdAt",actor_id AS "actorId",action::text,target_type::text AS "targetType",target_id AS "targetId",request_id AS "requestId",reason,COALESCE((SELECT jsonb_object_agg(k,v)FROM jsonb_each(redacted_details)entry(k,v)WHERE k IN('membershipId','purchaseId','paymentId','bookingId','scheduledSessionId','kind','amount','currency','status','previousStatus','revision','policyRef','decision','sourceChangeId','originalEntryId','originalAllocationId','exportId','scope','limit')AND jsonb_typeof(v)IN('string','number','boolean','null')),'{}'::jsonb) AS "details" FROM audit_log WHERE action::text IN(${allowed})),anchor AS(SELECT id,"createdAt" FROM scoped WHERE ${q.after ? Prisma.sql`id=${q.after.toLowerCase()}::uuid` : Prisma.sql`false`}),page AS(SELECT s.* FROM scoped s ${q.after ? Prisma.sql`JOIN anchor a ON (s."createdAt" < a."createdAt" OR (s."createdAt" = a."createdAt" AND s.id < a.id))` : Prisma.empty} ORDER BY s."createdAt" DESC, s.id DESC LIMIT ${limit + 1})SELECT jsonb_build_object('valid',${q.after ? Prisma.sql`EXISTS(SELECT 1 FROM anchor)` : Prisma.sql`true`},'items',COALESCE((SELECT jsonb_agg(to_jsonb(page)ORDER BY "createdAt" DESC, id DESC) FROM page),'[]'::jsonb),'more',(SELECT count(*)>${limit} FROM page))AS page`;
    if (!row.page.valid) throw failure(400, "INVALID_OPERATIONS_CURSOR");
    const items = row.page.items.slice(0, limit);
    return {
      items,
      nextCursor: row.page.more ? items[items.length - 1].id : null,
    };
  }
  queues(a: AccessContext, q: OperationsQuery) {
    return this.db.command(async (tx) => {
      await this.authorize(tx, a);
      return this.queuePage(tx, q);
    });
  }
  report(a: AccessContext) {
    return this.db.command(async (tx) => {
      await this.authorize(tx, a);
      return this.reportSnapshot(tx);
    });
  }
  audit(a: AccessContext, q: OperationsQuery) {
    return this.db.command(async (tx) => {
      await this.authorize(tx, a);
      return this.auditPage(tx, q);
    });
  }
  readiness(a: AccessContext) {
    return this.db.command(async (tx) => {
      await this.authorize(tx, a);
      const [row] = await tx.$queryRaw<
        { migration: Prisma.JsonObject; asOf: Date }[]
      >`SELECT studio_schema_readiness()AS migration,clock_timestamp()AS "asOf"`;
      const policy=await loadAttendancePolicy(tx);
      const missingMinimumTypes=await tx.sessionType.findMany({where:{archivedAt:null,...(Object.keys(policy.policy.minimumMinutes).length?{id:{notIn:Object.keys(policy.policy.minimumMinutes)}}:{})},select:{id:true,name:true},take:100});
      return {
        attendancePolicy:{status:policy.id?'ADMIN_CONFIGURED':'DEFAULTS_ONLY',versionId:policy.id,missingMinimumTypes,evidence:'PERSISTED_CONFIGURATION_NOT_LIVE_ACCEPTANCE',push:'UNAVAILABLE',sms:'UNAVAILABLE'},
        application: "AVAILABLE",
        database: row.migration.expectedMigration===EXPECTED_MIGRATION && row.migration.expectedApplied && row.migration.requiredTablesPresent && String(row.migration.unfinishedMigrations) === "0" ? "READY" : "SCHEMA_NOT_READY",
        worker: this.worker.snapshot(),
        operationalEvidence: "Configuration and outbox acceptance do not prove SMTP recipient delivery, production restore, device validation or go-live approval.",
        migration: row.migration,
        notificationDispatch: this.config.notificationsForTesting
          ? "INTERNAL_TEST_ONLY"
          : this.config.appEnv === "staging" &&
              this.config.staging?.notificationsEnabled
            ? "STAGING_ENABLED"
            : this.config.appEnv === "production" &&
                this.config.production?.notificationsEnabled
              ? "ENABLED"
              : "PAUSED",
        externalEmail: isSmtpEmailEnabled(this.config)
          ? "SMTP_CONFIGURED"
          : isSandboxEmailEnabled(this.config)
            ? "SANDBOX_ONLY"
            : "PAUSED",
        attendanceCapture: this.config.attendanceCaptureForTesting
          ? "INTERNAL_TEST_ONLY"
          : this.config.appEnv === "staging" &&
              this.config.staging?.attendanceEnabled
            ? "STAGING_ENABLED"
            : this.config.appEnv === "production" &&
                this.config.production?.attendanceEnabled
              ? "ENABLED"
              : "CLOSED",
        backup:
          this.config.appEnv === "production" &&
          this.config.production?.backupVerifiedAt
            ? {
                status: "OPERATOR_REPORTED",
                lastVerifiedProductionRestore: null,
                operatorReportedRestoreAt: this.config.production.backupVerifiedAt,
                evidence: "ENVIRONMENT_CLAIM_NOT_RUNTIME_VERIFICATION",
              }
            : { status: "UNATTESTED", lastVerifiedProductionRestore: null },
        deployment:
          this.config.appEnv === "production" &&
          this.config.production?.deploymentAuthorized
            ? "OPERATOR_AUTHORIZED"
            : "NOT_AUTHORIZED",
        asOf: row.asOf.toISOString(),
      };
    });
  }
  async export(ctx: Context, d: ExportDto) {
    if (d.type === "REPORT" && (d.after || d.kind || d.limit))
      throw failure(400, "INVALID_INPUT");
    const result = await this.commands.run({
      ...ctx,
      action: "operations.export",
      args: [d],
      write: async (tx) => {
        await this.sessions.authorize(tx, ctx.access, ["operations.export"]);
        const content =
            d.type === "REPORT"
              ? await this.reportSnapshot(tx)
              : d.type === "AUDIT"
                ? await this.auditPage(tx, d)
                : await this.queuePage(tx, d),
          id = randomUUID();
        const event = await audit(tx, {
          actorId: ctx.access.userId,
          action: "REPORT_EXPORTED",
          targetType: "OPERATIONAL_EXPORT",
          targetId: id,
          requestId: ctx.requestId,
          reason: d.reason,
          redactedDetails: {
            kind: d.type,
            scope: "BOUNDED_SNAPSHOT",
            limit: d.limit ?? 50,
          },
        });
        await tx.operationalExport.create({
          data: {
            id,
            actorId: ctx.access.userId,
            auditId: event.id,
            kind: d.type,
            content: JSON.parse(
              JSON.stringify(content),
            ) as Prisma.InputJsonObject,
          },
        });
        return { status: 201, reference: id };
      },
    });
    return {
      exportId: result.reference!,
      format: "JSON",
      scope: "BOUNDED_SNAPSHOT",
    };
  }
  download(a: AccessContext, id: string) {
    return this.db.command(async (tx) => {
      await this.authorize(tx, a);
      await this.sessions.authorize(tx, a, ["operations.export"]);
      const item = await tx.operationalExport.findFirst({
        where: { id, actorId: a.userId },
        select: { id: true, kind: true, createdAt: true, content: true },
      });
      if (!item) throw failure(404, "EXPORT_NOT_FOUND");
      return item;
    });
  }
}
