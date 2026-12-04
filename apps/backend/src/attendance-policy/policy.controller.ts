import { IsUUID, ValidateIf } from "class-validator";
import { ApiTags, ApiBearerAuth } from "@nestjs/swagger";
import { Response } from "express";
import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { RequireAction, failure, StudioRequest } from "../platform/http";
import {
  AttendancePolicyService,
  Selection,
  SubmitInput,
  VerifyInput,
  WriteContext,
} from "./policy.service";
import { AttendanceQuery } from "../attendance/attendance.dto";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function body(
  value: unknown,
  keys: string[],
  required: string[] = keys,
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !keys.includes(k)) ||
    required.some((k) => !(k in value))
  )
    throw failure(400, "INVALID_INPUT");
  return value as Record<string, unknown>;
}
function id(v: unknown): string {
  if (typeof v !== "string" || !uuid.test(v))
    throw failure(400, "INVALID_INPUT");
  return v.toLowerCase();
}
export function selection(v: unknown): Selection {
  const d = v as Record<string, unknown>;
  if (
    !Number.isInteger(d.expectedRevision) ||
    Number(d.expectedRevision) < 0 ||
    Number(d.expectedRevision) > 2147483646 ||
    !Number.isInteger(d.expectedScheduleRevision) ||
    Number(d.expectedScheduleRevision) < 1 ||
    Number(d.expectedScheduleRevision) > 2147483647
  )
    throw failure(400, "INVALID_INPUT");
  return {
    bookingId: id(d.bookingId),
    expectedRevision: Number(d.expectedRevision),
    expectedScheduleRevision: Number(d.expectedScheduleRevision),
  };
}
const sel = ["bookingId", "expectedRevision", "expectedScheduleRevision"];
const fields = [
  "outcome",
  "actualStart",
  "actualEnd",
  "notes",
  "earlyCompletionReason",
  "lateStartReason",
  "lateSubmissionReason",
  "noShowConfirmed",
  "cancellationReason",
  "cancellationInitiator",
  "coachAbsenceReason",
  "correctionReason",
  "correctionOfVerificationId",
  "reviewedReturnId",
];
function ctx(req: StudioRequest, key?: string): WriteContext {
  if (!req.is("application/json") || Object.keys(req.query).length)
    throw failure(400, "INVALID_INPUT");
  return { access: req.access!, requestId: req.requestId, key };
}
class PolicyQueueQuery extends AttendanceQuery {
  @ValidateIf((_, v) => v !== undefined) @IsUUID() sessionId?: string;
}
function publicResult(
  task: Promise<{ status: number; reference?: string | null }>,
) {
  return task.then((v) => ({ reference: v.reference ?? null }));
}
@ApiTags("Attendance policy")
@ApiBearerAuth()
@Controller("attendance-policy")
export class AttendancePolicyController {
  constructor(private readonly policy: AttendancePolicyService) {}
  @Get("configuration") @RequireAction("account.self") configuration(
    @Req() r: StudioRequest,
  ) {
    return this.policy.policy(r.access!);
  }
  @Post("configuration") @RequireAction("studio.configure") configure(
    @Body() v: unknown,
    @Req() r: StudioRequest,
    @Headers("idempotency-key") k?: string,
  ) {
    const d = body(v, ["policy", "reason"]);
    return publicResult(
      this.policy.configure(ctx(r, k), d.policy, d.reason as string),
    );
  }
  @Get("queue") @RequireAction("attendance.verify") queue(
    @Req() r: StudioRequest,
    @Query() q: PolicyQueueQuery,
  ) {
    return this.policy.queue(r.access!, q.after, q.sessionId);
  }
  @Get("history") @RequireAction("account.self") history(
    @Req() r: StudioRequest,
    @Query() q: AttendanceQuery,
  ) {
    return this.policy.history(r.access!, undefined, q.after);
  }
  @Get("history/:bookingId") @RequireAction("account.self") record(
    @Param("bookingId", ParseUUIDPipe) i: string,
    @Req() r: StudioRequest,
  ) {
    return this.policy.history(r.access!, i.toLowerCase());
  }
  @Post("submissions") @RequireAction("account.self") submit(
    @Body() v: unknown,
    @Req() r: StudioRequest,
    @Headers("idempotency-key") k?: string,
  ) {
    const d = body(v, [...sel, ...fields], [...sel, "outcome"]);
    const s = { ...d, ...selection(d) } as SubmitInput;
    if (s.correctionOfVerificationId)
      s.correctionOfVerificationId = id(s.correctionOfVerificationId);
    if (s.reviewedReturnId) s.reviewedReturnId = id(s.reviewedReturnId);
    return publicResult(this.policy.submit(ctx(r, k), s));
  }
  @Post("reviews") @RequireAction("account.self") review(
    @Body() v: unknown,
    @Req() r: StudioRequest,
    @Headers("idempotency-key") k?: string,
  ) {
    const d = body(
        v,
        [...sel, "action", "reason", "requestId"],
        [...sel, "action", "reason"],
      ),
      s = selection(d),
      c = ctx(r, k);
    if (d.action === "RETURNED")
      return publicResult(this.policy.returnRecord(c, s, d.reason as string));
    if (
      ![
        "WITHDRAWAL_REQUESTED",
        "WITHDRAWAL_APPROVED",
        "WITHDRAWAL_DECLINED",
        "LATE_APPROVED",
      ].includes(String(d.action))
    )
      throw failure(400, "INVALID_INPUT");
    return publicResult(
      this.policy.reviewAction(
        c,
        s,
        d.action as "LATE_APPROVED",
        d.reason as string,
        d.requestId === undefined ? undefined : id(d.requestId),
      ),
    );
  }
  @Post("verifications") @RequireAction("attendance.verify") verify(
    @Body() v: unknown,
    @Req() r: StudioRequest,
    @Headers("idempotency-key") k?: string,
  ) {
    const d = body(
      v,
      [
        ...sel,
        "exceptionReason",
        "treatment",
        "selfVerification",
        "selfReason",
        "overrideReason",
      ],
      sel,
    );
    if (
      (d.treatment !== undefined &&
        !["CHARGE_ONE", "NO_CHARGE"].includes(String(d.treatment))) ||
      (d.selfVerification !== undefined &&
        typeof d.selfVerification !== "boolean")
    )
      throw failure(400, "INVALID_INPUT");
    return publicResult(
      this.policy.verify(ctx(r, k), {
        ...d,
        ...selection(d),
      } as VerifyInput),
    );
  }
  @Get("disputes") @RequireAction("account.self") disputes(
    @Req() r: StudioRequest,
    @Query() q: AttendanceQuery,
  ) {
    return this.policy.disputes(r.access!, q.after);
  }
  @Post("disputes") @RequireAction("account.self") dispute(
    @Body() v: unknown,
    @Req() r: StudioRequest,
    @Headers("idempotency-key") k?: string,
  ) {
    const d = body(
      v,
      [
        "bookingId",
        "verificationId",
        "reason",
        "explanation",
        "lateExceptionReason",
      ],
      ["bookingId", "verificationId", "reason", "explanation"],
    );
    return publicResult(
      this.policy.createDispute(ctx(r, k), {
        ...d,
        bookingId: id(d.bookingId),
        verificationId: id(d.verificationId),
      } as Parameters<AttendancePolicyService["createDispute"]>[1]),
    );
  }
  @Post("disputes/:id/actions") @RequireAction("account.self") action(
    @Param("id", ParseUUIDPipe) i: string,
    @Body() v: unknown,
    @Req() r: StudioRequest,
    @Headers("idempotency-key") k?: string,
  ) {
    const d = body(
      v,
      ["action", "explanation", "internalNotes", "expectedEventId"],
      ["action", "explanation", "expectedEventId"],
    );
    if (
      ![
        "ASSIGN",
        "ACCEPTED",
        "REJECTED",
        "MORE_INFORMATION_REQUIRED",
        "RESPOND",
        "WITHDRAW",
      ].includes(String(d.action))
    )
      throw failure(400, "INVALID_INPUT");
    return publicResult(
      this.policy.disputeAction(ctx(r, k), i.toLowerCase(), {
        ...d,
        expectedEventId: id(d.expectedEventId),
      } as Parameters<AttendancePolicyService["disputeAction"]>[2]),
    );
  }
  @Post("batches") @RequireAction("attendance.verify") preview(
    @Body() v: unknown,
    @Req() r: StudioRequest,
    @Headers("idempotency-key") k?: string,
  ) {
    const d = body(v, ["selections"]);
    if (!Array.isArray(d.selections) || d.selections.length > 50)
      throw failure(400, "INVALID_INPUT");
    return this.policy.preview(
      ctx(r, k),
      d.selections.map((v) => selection(body(v, sel))),
    );
  }
  @Get("batches/:id") @RequireAction("attendance.verify") batch(
    @Param("id", ParseUUIDPipe) i: string,
    @Req() r: StudioRequest,
  ) {
    return this.policy.batch(r.access!, i.toLowerCase());
  }
  @Post("batches/:id/execute") @RequireAction("attendance.verify") execute(
    @Param("id", ParseUUIDPipe) i: string,
    @Body() v: unknown,
    @Req() r: StudioRequest,
    @Headers("idempotency-key") k?: string,
  ) {
    const d = body(v, ["confirm"]);
    return this.policy.executeBatch(
      ctx(r, k),
      i.toLowerCase(),
      d.confirm === true,
    );
  }
  @Post("disputes/:id/evidence") @RequireAction("account.self") upload(
    @Param("id", ParseUUIDPipe) i: string,
    @Body() v: Buffer,
    @Req() r: StudioRequest,
    @Headers("idempotency-key") k?: string,
  ) {
    if (Object.keys(r.query).length) throw failure(400, "INVALID_INPUT");
    return publicResult(
      this.policy.uploadEvidence(
        { access: r.access!, requestId: r.requestId, key: k },
        i.toLowerCase(),
        v,
        String(r.headers["content-type"] ?? ""),
      ),
    );
  }
  @Get("evidence/:id") @RequireAction("account.self") async download(
    @Param("id", ParseUUIDPipe) i: string,
    @Req() r: StudioRequest,
    @Res() res: Response,
  ) {
    const d = await this.policy.downloadEvidence(
      { access: r.access!, requestId: r.requestId },
      i.toLowerCase(),
    );
    const ext =
      d.mediaType === "image/png"
        ? "png"
        : d.mediaType === "image/jpeg"
          ? "jpg"
          : "pdf";
    res.set({
      "Content-Type": d.mediaType,
      "Content-Disposition": `attachment; filename="evidence-${d.id}.${ext}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
    });
    res.send(d.content);
  }
}
