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
  HttpCode,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AccessContext } from '../identity/session.service';
import {
  CurrentAccess,
  failure,
  RequireAction,
  StudioRequest,
} from '../platform/http';
import { EmptyOnboardingQuery } from '../onboarding/onboarding.dto';
import {
  LifecycleDto,
  MembershipListQuery,
  MembershipBookingsQuery,
} from './membership.dto';
import {
  ConfirmedMembershipBookingsView,
  MembershipChangeView,
  MembershipDetailView,
  MembershipPageView,
} from './membership-response.dto';
import { MembershipService } from './membership.service';
@ApiTags('Membership lifecycle')
@ApiBadRequestResponse()
@ApiConflictResponse()
@ApiForbiddenResponse()
@ApiUnauthorizedResponse()
@ApiBearerAuth()
@Controller('memberships')
export class MembershipController {
  constructor(private readonly service: MembershipService) {}
  @Get()
  @RequireAction('membership.manage')
  @ApiOkResponse({ type: MembershipPageView })
  list(
    @Query() query: MembershipListQuery,
    @CurrentAccess() access: AccessContext,
  ) {
    return this.service.list(query, access);
  }
  @Get(':id')
  @RequireAction('membership.manage')
  @ApiOkResponse({ type: MembershipDetailView })
  detail(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() _q: EmptyOnboardingQuery,
    @CurrentAccess() access: AccessContext,
  ) {
    return this.service.detail(id.toLowerCase(), access);
  }
  @Get(':id/confirmed-bookings')
  @RequireAction('membership.manage')
  @ApiOkResponse({ type: ConfirmedMembershipBookingsView })
  confirmedBookings(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: MembershipBookingsQuery,
    @CurrentAccess() access: AccessContext,
  ) {
    return this.service.confirmedBookings(id.toLowerCase(), query, access);
  }
  @Post(':id/lifecycle/:kind')
  @HttpCode(200)
  @RequireAction('membership.manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOkResponse({ type: MembershipChangeView })
  change(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('kind') kind: string,
    @Body() dto: LifecycleDto,
    @Query() _q: EmptyOnboardingQuery,
    @CurrentAccess() access: AccessContext,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: StudioRequest,
  ) {
    if (
      kind !== 'extend' &&
      kind !== 'suspend' &&
      kind !== 'resume' &&
      kind !== 'terminate'
    )
      throw failure(404, 'OPERATION_NOT_FOUND');
    return this.service.change(
      id.toLowerCase(),
      kind,
      dto,
      access,
      key,
      req.requestId,
    );
  }
}
