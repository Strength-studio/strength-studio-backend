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
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiTags,
} from "@nestjs/swagger";
import { RequireAction, StudioRequest } from "../platform/http";
import {
  AdminCommissionPageQuery,
  AssignCommissionDto,
  CommissionCommandResult,
  CommissionDetailView,
  CommissionPaymentPageView,
  CommissionRevisionPageView,
  CommissionPageQuery,
  CommissionPageView,
  RecordCommissionPaymentDto,
  ReviseCommissionDto,
  ReverseCommissionPaymentDto,
  VerifiedCommissionAttendanceQuery,
  VerifiedCommissionAttendancePage,
} from "./commission.dto";
import { EmptyOnboardingQuery } from "../onboarding/onboarding.dto";
import { Commissions } from "./commission.service";
@ApiTags("Manual Coach commissions")
@ApiBearerAuth()
@Controller("admin/commissions")
export class AdminCommissionController {
  constructor(private readonly service: Commissions) {}
  @Get()
  @RequireAction("commission.read")
  @ApiOkResponse({ type: CommissionPageView })
  list(@Req() r: StudioRequest, @Query() q: AdminCommissionPageQuery) {
    return this.service.read(r.access!, false, q);
  }
  @Get("verified-attendance")
  @RequireAction("commission.read")
  @ApiOkResponse({ type: VerifiedCommissionAttendancePage })
  verified(
    @Req() r: StudioRequest,
    @Query() q: VerifiedCommissionAttendanceQuery,
  ) {
    return this.service.verifiedAttendance(r.access!, q);
  }
  @Get(":id")
  @RequireAction("commission.read")
  @ApiOkResponse({ type: CommissionDetailView })
  detail(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.service.read(r.access!, false, { limit: 25 }, id.toLowerCase());
  }
  @Post()
  @RequireAction("commission.read")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  @ApiCreatedResponse({ type: CommissionCommandResult })
  assign(
    @Req() r: StudioRequest,
    @Headers("idempotency-key") key: string | undefined,
    @Body() d: AssignCommissionDto,
  ) {
    return this.service.write(r.access!, r.requestId, key, "assign", d);
  }
  @Post(":id/revisions")
  @RequireAction("commission.read")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  @ApiCreatedResponse({ type: CommissionCommandResult })
  revise(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Headers("idempotency-key") key: string | undefined,
    @Body() d: ReviseCommissionDto,
  ) {
    return this.service.write(
      r.access!,
      r.requestId,
      key,
      "revise",
      d,
      id.toLowerCase(),
    );
  }
  @Post(":id/payments")
  @RequireAction("commission.read")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  @ApiCreatedResponse({ type: CommissionCommandResult })
  pay(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Headers("idempotency-key") key: string | undefined,
    @Body() d: RecordCommissionPaymentDto,
  ) {
    return this.service.write(
      r.access!,
      r.requestId,
      key,
      "pay",
      d,
      id.toLowerCase(),
    );
  }
  @Post(":id/payments/:paymentId/reversal")
  @RequireAction("commission.read")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  @ApiCreatedResponse({ type: CommissionCommandResult })
  reverse(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("paymentId", ParseUUIDPipe) paymentId: string,
    @Headers("idempotency-key") key: string | undefined,
    @Body() d: ReverseCommissionPaymentDto,
  ) {
    return this.service.write(
      r.access!,
      r.requestId,
      key,
      "reverse",
      d,
      id.toLowerCase(),
      paymentId.toLowerCase(),
    );
  }
  @Get(":id/payments")
  @RequireAction("commission.read")
  @ApiOkResponse({ type: CommissionPaymentPageView })
  payments(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() q: CommissionPageQuery,
  ) {
    return this.service.events(
      r.access!,
      false,
      id.toLowerCase(),
      "payments",
      q,
    );
  }

  @Get(":id/history")
  @RequireAction("commission.read")
  @ApiOkResponse({ type: CommissionRevisionPageView })
  history(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() q: CommissionPageQuery,
  ) {
    return this.service.events(
      r.access!,
      false,
      id.toLowerCase(),
      "history",
      q,
    );
  }
}
@ApiTags("Own Coach financial profile")
@ApiBearerAuth()
@Controller("coach/commissions")
export class CoachCommissionController {
  constructor(private readonly service: Commissions) {}
  @Get()
  @RequireAction("commission.own.read")
  @ApiOkResponse({ type: CommissionPageView })
  list(@Req() r: StudioRequest, @Query() q: CommissionPageQuery) {
    return this.service.read(r.access!, true, q);
  }
  @Get(":id")
  @RequireAction("commission.own.read")
  @ApiOkResponse({ type: CommissionDetailView })
  detail(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.service.read(r.access!, true, { limit: 25 }, id.toLowerCase());
  }
  @Get(":id/payments")
  @RequireAction("commission.own.read")
  @ApiOkResponse({ type: CommissionPaymentPageView })
  payments(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() q: CommissionPageQuery,
  ) {
    return this.service.events(
      r.access!,
      true,
      id.toLowerCase(),
      "payments",
      q,
    );
  }

  @Get(":id/history")
  @RequireAction("commission.own.read")
  @ApiOkResponse({ type: CommissionRevisionPageView })
  history(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() q: CommissionPageQuery,
  ) {
    return this.service.events(r.access!, true, id.toLowerCase(), "history", q);
  }
}
