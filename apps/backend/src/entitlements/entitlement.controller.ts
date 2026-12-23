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
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { StudioRequest, RequireAction, failure } from '../platform/http';
import { EntitlementService } from './entitlement.service';
import {
  AdjustmentDto,
  EntitlementQuery,
  ReversalDto,
  EntitlementPageView,
  EntitlementDetailView,
} from './entitlement.dto';
import { EmptyOnboardingQuery } from '../onboarding/onboarding.dto';
@ApiTags('Entitlements')
@ApiBearerAuth()
@Controller('entitlements/memberships')
export class EntitlementController {
  constructor(private readonly service: EntitlementService) {}
  @Get()
  @RequireAction('entitlement.read')
  @ApiOkResponse({ type: EntitlementPageView })
  list(@Req() r: StudioRequest, @Query() q: EntitlementQuery) {
    return this.service.list(r.access!, q);
  }
  @Get(':id')
  @RequireAction('entitlement.read')
  @ApiOkResponse({ type: EntitlementDetailView })
  detail(
    @Req() r: StudioRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: EntitlementQuery,
  ) {
    return this.service.detail(r.access!, id.toLowerCase(), q);
  }
  @Post(':id/adjustments')
  @RequireAction('entitlement.adjust')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiCreatedResponse()
  adjust(
    @Req() r: StudioRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdjustmentDto,
    @Headers('idempotency-key') key: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    if (!r.is('application/json')) throw failure(400, 'INVALID_INPUT');
    return this.service.adjust(
      r.access!,
      id.toLowerCase(),
      dto,
      key,
      r.requestId,
    );
  }
  @Post(':id/entries/:entryId/reverse')
  @RequireAction('entitlement.adjust')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiCreatedResponse()
  reverse(
    @Req() r: StudioRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('entryId', ParseUUIDPipe) entryId: string,
    @Body() dto: ReversalDto,
    @Headers('idempotency-key') key: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    if (!r.is('application/json')) throw failure(400, 'INVALID_INPUT');
    return this.service.reverse(
      r.access!,
      id.toLowerCase(),
      entryId.toLowerCase(),
      dto.reason,
      key,
      r.requestId,
    );
  }
}
