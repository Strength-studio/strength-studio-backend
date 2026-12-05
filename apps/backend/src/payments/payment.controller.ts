import { AuthorizePaymentDto } from "../finance/integrity.dto";
import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger";
import { failure, RequireAction, StudioRequest } from "../platform/http";
import {
  AllocatePaymentDto,
  PaymentAllocationDto,
  RecordedPaymentDto,
  RecordPaymentDto,
  VerifiedPaymentDto,
} from "./payment.dto";
import { PaymentService } from "./payment.service";

@ApiTags("Payments")
@ApiBearerAuth()
@Controller("payments")
export class PaymentController {
  constructor(private readonly payments: PaymentService) {}

  @Post()
  @RequireAction("payment.record")
  @ApiOperation({
    summary: "Record a reported SAR payment",
    description:
      "Requires payment.record. Creates an unverified and unallocated receipt record.",
  })
  @ApiHeader({ name: "Idempotency-Key", required: true })
  @ApiCreatedResponse({ type: RecordedPaymentDto })
  @ApiBadRequestResponse({ description: "Invalid request or idempotency key" })
  @ApiUnauthorizedResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse({ description: "Client not found" })
  @ApiConflictResponse({
    description:
      "Intake already recorded or idempotency key cannot be replayed",
  })
  record(
    @Body() dto: RecordPaymentDto,
    @Headers("idempotency-key") key: string | undefined,
    @Req() req: StudioRequest,
  ) {
    if (!req.is("application/json") || Object.keys(req.query).length)
      throw failure(400, "INVALID_INPUT");
    return this.payments.record(req.access!, req.requestId, key, dto);
  }

  @Post(":paymentId/verify")
  @RequireAction("payment.verify")
  @HttpCode(200)
  @ApiOperation({
    summary: "Verify a recorded payment",
    description:
      "Admin or Staff with payment.verify. Verifies an unverified receipt and records the authenticated verifier and server timestamp.",
  })
  @ApiParam({ name: "paymentId", schema: { type: "string", format: "uuid" } })
  @ApiHeader({ name: "Idempotency-Key", required: true })
  @ApiBody({
    required: false,
    schema: { type: "object", additionalProperties: false },
  })
  @ApiOkResponse({ type: VerifiedPaymentDto })
  @ApiBadRequestResponse({
    description: "Invalid payment ID, body, or idempotency key",
  })
  @ApiUnauthorizedResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse({ description: "Payment not found" })
  @ApiConflictResponse({
    description:
      "Payment is not unverified or idempotency key cannot be replayed",
  })
  verify(
    @Param("paymentId", ParseUUIDPipe) paymentId: string,
    @Body() body: unknown,
    @Headers("idempotency-key") key: string | undefined,
    @Req() req: StudioRequest,
  ) {
    if (
      body !== undefined &&
      (body === null ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        Object.keys(body).length)
    ) {
      throw failure(400, "INVALID_INPUT");
    }
    if (Object.keys(req.query).length) throw failure(400, "INVALID_INPUT");
    return this.payments.verify(req.access!, req.requestId, key, paymentId);
  }

  @Post(":paymentId/authorize")
  @RequireAction("payment.authorize")
  @HttpCode(200)
  @ApiHeader({ name: "Idempotency-Key", required: true })
  @ApiOperation({
    summary:
      "Explicitly authorize a verified receipt after evidence/duplicate review (Admin or explicitly authorized Staff)",
  })
  @ApiOkResponse({
    schema: {
      type: "object",
      required: ["paymentId", "status"],
      properties: {
        paymentId: { type: "string", format: "uuid" },
        status: { type: "string", enum: ["AUTHORIZED"] },
      },
      additionalProperties: false,
    },
  })
  authorize(
    @Param("paymentId", ParseUUIDPipe) id: string,
    @Body() dto: AuthorizePaymentDto,
    @Headers("idempotency-key") key: string | undefined,
    @Req() req: StudioRequest,
  ) {
    if (!req.is("application/json") || Object.keys(req.query).length)
      throw failure(400, "INVALID_INPUT");
    return this.payments.authorize(req.access!, req.requestId, key, id, dto);
  }

  @Post(":paymentId/allocations")
  @RequireAction("payment.allocate")
  @ApiOperation({
    summary: "Allocate authorized payment funds to a purchase",
    description:
      "Admin or Staff with payment.allocate. Records an allocation to an existing purchase for the same Client.",
  })
  @ApiParam({ name: "paymentId", schema: { type: "string", format: "uuid" } })
  @ApiHeader({ name: "Idempotency-Key", required: true })
  @ApiCreatedResponse({ type: PaymentAllocationDto })
  @ApiBadRequestResponse({ description: "Invalid request or idempotency key" })
  @ApiUnauthorizedResponse()
  @ApiForbiddenResponse()
  @ApiNotFoundResponse({ description: "Payment or purchase not found" })
  @ApiConflictResponse({
    description:
      "Payment is ineligible, purchase ownership differs, amount exceeds available funds, or idempotency key cannot be replayed",
  })
  allocate(
    @Param("paymentId", ParseUUIDPipe) paymentId: string,
    @Body() dto: AllocatePaymentDto,
    @Headers("idempotency-key") key: string | undefined,
    @Req() req: StudioRequest,
  ) {
    if (!req.is("application/json") || Object.keys(req.query).length)
      throw failure(400, "INVALID_INPUT");
    return this.payments.allocate(
      req.access!,
      req.requestId,
      key,
      paymentId,
      dto,
    );
  }
}
