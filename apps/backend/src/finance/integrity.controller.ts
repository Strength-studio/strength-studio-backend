import {
  Body,
  Controller,
  Get,
  HttpCode,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiHeader,
  ApiTags,
  ApiCreatedResponse,
  ApiOkResponse,
} from "@nestjs/swagger";
import { EmptyOnboardingQuery } from "../onboarding/onboarding.dto";
import { RequireAction, StudioRequest, failure } from "../platform/http";
import { CorrectionService } from "./correction.service";
import { CreditService } from "./credit.service";
import { FinanceQuery } from "./finance.dto";
import { IntegrityReadService } from "./integrity-read.service";
import {
  CorrectionDto,
  CreditApplyDto,
  FinanceDecisionDto,
  FinanceMoneyDto,
  FinanceReasonDto,
  ReallocateDto,
  ReceiptNamespaceDto,
  RefundDecisionDto,
  RefundExecutionDto,
  RefundRequestDto,
  RefundResolveDto,
  RefundReturnDto,
} from "./integrity.dto";
import { ReceiptNamespaceService } from "./receipt-namespace.service";
import { RefundService } from "./refund.service";
function context(r: StudioRequest, key?: string) {
  if (r.method === "POST" && !r.is("application/json"))
    throw failure(400, "INVALID_INPUT");
  return { access: r.access!, key, requestId: r.requestId };
}
function collection(c: string) {
  if (
    !["payments", "credit-lots", "history", "corrections", "refunds"].includes(
      c,
    )
  )
    throw failure(404, "NOT_FOUND");
  return c as
    | "payments"
    | "credit-lots"
    | "history"
    | "corrections"
    | "refunds";
}
@ApiTags("Financial integrity")
@ApiBearerAuth()
@Controller("finance")
export class IntegrityController {
  constructor(
    private readonly read: IntegrityReadService,
    private readonly credit: CreditService,
    private readonly correction: CorrectionService,
    private readonly refund: RefundService,
    private readonly namespaces: ReceiptNamespaceService,
  ) {}
  @Get("reconciliation")
  @RequireAction("finance.reconcile")
  @ApiOkResponse({
    description:
      "Independent source totals and discrepancies; no automatic repair or revenue claim.",
  })
  reconciliation(@Req() r: StudioRequest, @Query() _q: EmptyOnboardingQuery) {
    return this.read.reconciliation(r.access!);
  }
  @Get("receipt-namespaces")
  @RequireAction("receipt.configure")
  namespacesList(@Req() r: StudioRequest, @Query() q: FinanceQuery) {
    return this.namespaces.list(r.access!, q);
  }
  @Post("receipt-namespaces")
  @RequireAction("receipt.configure")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  namespaceCreate(
    @Req() r: StudioRequest,
    @Body() d: ReceiptNamespaceDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.namespaces.create(context(r, k), d);
  }
  @Post("receipt-namespaces/:id/disable")
  @HttpCode(204)
  @RequireAction("receipt.configure")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  namespaceDisable(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: FinanceReasonDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.namespaces.disable(context(r, k), id.toLowerCase(), d.reason);
  }
  @Post("clients/:id/credit")
  @RequireAction("credit.adjust")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  grant(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: FinanceMoneyDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.credit.grant(context(r, k), id.toLowerCase(), d);
  }
  @Post("payments/:id/convert-credit")
  @RequireAction("credit.convert")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  convert(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: FinanceMoneyDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.credit.convert(context(r, k), id.toLowerCase(), d);
  }
  @Post("credit-lots/:id/apply")
  @RequireAction("credit.apply")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  apply(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: CreditApplyDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.credit.apply(context(r, k), id.toLowerCase(), d);
  }
  @Post("credit-lots/:id/decrease")
  @RequireAction("credit.adjust")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  decrease(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: FinanceMoneyDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.credit.decrease(context(r, k), id.toLowerCase(), d);
  }
  @Post("allocations/:id/reallocate")
  @RequireAction("payment.reallocate")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  reallocate(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: ReallocateDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.credit.reallocate(context(r, k), id.toLowerCase(), d);
  }
  @Post("correction-requests")
  @RequireAction("payment.correction.request")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  requestCorrection(
    @Req() r: StudioRequest,
    @Body() d: CorrectionDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.correction.create(context(r, k), d, true);
  }
  @Post("corrections")
  @RequireAction("finance.correct")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  createCorrection(
    @Req() r: StudioRequest,
    @Body() d: CorrectionDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.correction.create(context(r, k), d);
  }
  @Post("corrections/:id/initiate")
  @RequireAction("finance.correct")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  initiateCorrection(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: FinanceReasonDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.correction.initiate(context(r, k), id.toLowerCase(), d);
  }
  @Post("corrections/:id/decision")
  @RequireAction("finance.correct")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  decideCorrection(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: FinanceDecisionDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.correction.decide(context(r, k), id.toLowerCase(), d);
  }
  @Post("refunds")
  @RequireAction("refund.request")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  requestRefund(
    @Req() r: StudioRequest,
    @Body() d: RefundRequestDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.refund.request(context(r, k), d);
  }
  @Post("refunds/:id/decision")
  @RequireAction("refund.decide")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  decideRefund(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: RefundDecisionDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.refund.decide(context(r, k), id.toLowerCase(), d);
  }
  @Post("refunds/:id/execution")
  @RequireAction("refund.execute")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  executeRefund(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: RefundExecutionDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.refund.execute(context(r, k), id.toLowerCase(), d);
  }
  @Post("refunds/:id/resolution")
  @RequireAction("refund.reconcile")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  resolveRefund(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: RefundResolveDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.refund.resolve(context(r, k), id.toLowerCase(), d);
  }
  @Post("refunds/:id/returned")
  @RequireAction("refund.reconcile")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  returnRefund(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: RefundReturnDto,
    @Headers("idempotency-key") k: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.refund.returned(context(r, k), id.toLowerCase(), d);
  }
  @Get(":collection")
  @RequireAction("finance.read", "finance.correct")
  @ApiOkResponse({
    description:
      "Scoped cursor page; exact safe field contract is documented in milestone-2-financial-contract.md.",
  })
  list(
    @Req() r: StudioRequest,
    @Param("collection") c: string,
    @Query() q: FinanceQuery,
  ) {
    return this.read.list(r.access!, collection(c), q);
  }
  @Get(":collection/:id")
  @RequireAction("finance.read", "finance.correct")
  detail(
    @Req() r: StudioRequest,
    @Param("collection") c: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    return this.read.detail(r.access!, collection(c), id.toLowerCase());
  }
}
