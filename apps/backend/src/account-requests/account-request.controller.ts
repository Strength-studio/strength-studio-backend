import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import {
  ApiAcceptedResponse,
  ApiBearerAuth,
  ApiHeader,
  ApiOkResponse,
  ApiTags,
} from "@nestjs/swagger";
import { RequireAction, StudioRequest } from "../platform/http";
import { EmptyOnboardingQuery } from "../onboarding/onboarding.dto";
import {
  AccountRequestCommandView,
  AccountRequestPageQuery,
  AccountRequestPageView,
  AcknowledgeAccountDeletionDto,
  OwnAccountRequestView,
  RequestAccountDeletionDto,
} from "./account-request.dto";
import { AccountRequests } from "./account-request.service";
@ApiBearerAuth()
@ApiTags("Account deletion requests — processor disabled")
@Controller()
export class AccountRequestController {
  constructor(private readonly service: AccountRequests) {}
  @Get("me/account-deletion-request")
  @RequireAction("account.self")
  @ApiOkResponse({ type: OwnAccountRequestView })
  own(@Req() r: StudioRequest, @Query() _q: EmptyOnboardingQuery) {
    return this.service.status(r.access!);
  }
  @Post("me/account-deletion-request")
  @RequireAction("account.self")
  @HttpCode(202)
  @ApiHeader({ name: "Idempotency-Key", required: true })
  @ApiAcceptedResponse({ type: AccountRequestCommandView })
  request(
    @Req() r: StudioRequest,
    @Body() _dto: RequestAccountDeletionDto,
    @Query() _q: EmptyOnboardingQuery,
    @Headers("idempotency-key") key: string | undefined,
  ) {
    return this.service.request(r.access!, key, r.requestId);
  }
  @Get("admin/account-deletion-requests")
  @RequireAction("user.manage")
  @ApiOkResponse({ type: AccountRequestPageView })
  list(@Req() r: StudioRequest, @Query() q: AccountRequestPageQuery) {
    return this.service.list(r.access!, q);
  }
  @Post("admin/account-deletion-requests/:id/acknowledge")
  @RequireAction("user.manage")
  @HttpCode(200)
  @ApiHeader({ name: "Idempotency-Key", required: true })
  @ApiOkResponse({ type: AccountRequestCommandView })
  acknowledge(
    @Req() r: StudioRequest,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() d: AcknowledgeAccountDeletionDto,
    @Query() _q: EmptyOnboardingQuery,
    @Headers("idempotency-key") key: string | undefined,
  ) {
    return this.service.acknowledge(
      r.access!,
      key,
      r.requestId,
      id.toLowerCase(),
      d,
    );
  }
}
