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
import { ApiBearerAuth, ApiHeader, ApiTags } from "@nestjs/swagger";
import { RequireAction, StudioRequest, failure } from "../platform/http";
import { EmptyOnboardingQuery } from "../onboarding/onboarding.dto";
import { OperationsCenter } from "./operations.service";
import { OperationsQuery, ExportDto } from "./operations.dto";
@ApiBearerAuth()
@ApiTags("Operations center")
@Controller("operations")
export class OperationsController {
  constructor(private readonly service: OperationsCenter) {}
  @Get("queues") @RequireAction("operations.read") queues(
    @Req() r: StudioRequest,
    @Query() q: OperationsQuery,
  ) {
    return this.service.queues(r.access!, q);
  }
  @Get("report") @RequireAction("operations.read") report(
    @Req() r: StudioRequest,
    @Query() q: EmptyOnboardingQuery,
  ) {
    return this.service.report(r.access!);
  }
  @Get("audit") @RequireAction("operations.read") audit(
    @Req() r: StudioRequest,
    @Query() q: OperationsQuery,
  ) {
    return this.service.audit(r.access!, q);
  }
  @Get("readiness") @RequireAction("operations.read") readiness(
    @Req() r: StudioRequest,
    @Query() q: EmptyOnboardingQuery,
  ) {
    return this.service.readiness(r.access!);
  }
  @Post("exports")
  @RequireAction("operations.export")
  @ApiHeader({ name: "Idempotency-Key", required: true })
  export(
    @Req() r: StudioRequest,
    @Body() d: ExportDto,
    @Headers("idempotency-key") key: string | undefined,
    @Query() q: EmptyOnboardingQuery,
  ) {
    if (!r.is("application/json")) throw failure(400, "INVALID_INPUT");
    return this.service.export(
      { access: r.access!, key, requestId: r.requestId },
      d,
    );
  }
  @Get("exports/:id") @RequireAction("operations.export") download(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() q: EmptyOnboardingQuery,
  ) {
    return this.service.download(r.access!, id.toLowerCase());
  }
}
