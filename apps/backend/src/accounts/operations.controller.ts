import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AccessContext } from '../identity/session.service';
import {
  CurrentAccess,
  failure,
  Public,
  RequireAction,
  StudioRequest,
} from '../platform/http';
import {
  AcceptedDto,
  EmptyOnboardingQuery,
  InvitationDto,
  InviteDto,
  OnboardingCommandDto,
  OnboardingStatusDto,
} from '../onboarding/onboarding.dto';
import { OnboardingService } from '../onboarding/onboarding.service';
import {
  AssignmentDto,
  HistoryQuery,
  AssignmentQuery,
  ReasonDto,
  RegistrationPolicyDto,
  TeamNameDto,
  TeamQuery,
} from './accounts.dto';
import { RecoveryService } from './recovery.service';
import { PasswordSetupDto, ResendProofDto } from '../onboarding/onboarding.dto';
import {
  CoachAssignmentPageView,
  CoachAssignmentView,
  PublicRegistrationPolicyView,
  RegistrationPolicyView,
  TeamHistoryPageView,
  TeamMemberView,
  TeamPageView,
} from './operations-response.dto';
import { OperationsService } from './operations.service';
@ApiTags('Account operations')
@ApiBadRequestResponse()
@ApiConflictResponse()
@ApiForbiddenResponse()
@ApiUnauthorizedResponse()
@Controller()
export class OperationsController {
  constructor(
    private readonly service: OperationsService,
    private readonly onboarding: OnboardingService,
    private readonly recovery: RecoveryService,
  ) {}
  @Post('auth/request-password-reset')
  @Public()
  @HttpCode(202)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiAcceptedResponse({ type: AcceptedDto })
  requestReset(
    @Body() dto: ResendProofDto,
    @Query() _q: EmptyOnboardingQuery,
    @Req() req: StudioRequest,
  ) {
    return this.recovery.request(dto.email, req.requestId);
  }
  @Post('auth/reset-password')
  @Public()
  @HttpCode(204)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiNoContentResponse()
  reset(
    @Body() dto: PasswordSetupDto,
    @Query() _q: EmptyOnboardingQuery,
    @Req() req: StudioRequest,
  ) {
    return this.recovery.complete(dto.token, dto.password, req.requestId);
  }
  @Get('auth/registration-policy')
  @Public()
  @ApiOkResponse({ type: PublicRegistrationPolicyView })
  policy(@Query() _q: EmptyOnboardingQuery) {
    return this.service.registrationPolicy();
  }
  @Post('auth/register')
  @Public()
  @HttpCode(202)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @ApiAcceptedResponse({ type: AcceptedDto })
  register(
    @Body() dto: InviteDto,
    @Query() _q: EmptyOnboardingQuery,
    @Req() req: StudioRequest,
  ) {
    return this.onboarding.register(dto, req.requestId);
  }
  @Get('studio-settings/onboarding')
  @ApiBearerAuth()
  @RequireAction('studio.configure')
  @ApiOkResponse({ type: RegistrationPolicyView })
  settings(
    @Query() _q: EmptyOnboardingQuery,
    @CurrentAccess() access: AccessContext,
  ) {
    return this.service.registrationPolicy(access);
  }
  @Put('studio-settings/onboarding')
  @ApiBearerAuth()
  @RequireAction('studio.configure')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOkResponse({ type: RegistrationPolicyView })
  publish(
    @Body() dto: RegistrationPolicyDto,
    @Query() _q: EmptyOnboardingQuery,
    @CurrentAccess() access: AccessContext,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: StudioRequest,
  ) {
    return this.service.publish(dto, access, key, req.requestId);
  }
  @Get('team')
  @ApiBearerAuth()
  @RequireAction('user.manage')
  @ApiOkResponse({ type: TeamPageView })
  team(@Query() query: TeamQuery, @CurrentAccess() access: AccessContext) {
    return this.service.team(access, query);
  }
  @Get('team/:id')
  @ApiBearerAuth()
  @RequireAction('user.manage')
  @ApiOkResponse({ type: TeamMemberView })
  member(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() _q: EmptyOnboardingQuery,
    @CurrentAccess() access: AccessContext,
  ) {
    return this.service.member(id.toLowerCase(), access);
  }
  @Get('team/:id/history')
  @ApiBearerAuth()
  @RequireAction('user.manage')
  @ApiOkResponse({ type: TeamHistoryPageView })
  history(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: HistoryQuery,
    @CurrentAccess() access: AccessContext,
  ) {
    return this.service.history(id.toLowerCase(), access, query.after);
  }
  @Post('team/staff')
  @ApiBearerAuth()
  @RequireAction('user.manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiCreatedResponse({ type: InvitationDto })
  staff(
    @Body() dto: InviteDto,
    @Query() _q: EmptyOnboardingQuery,
    @CurrentAccess() access: AccessContext,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: StudioRequest,
  ) {
    return this.onboarding.invite(dto, access, key, req.requestId, 'STAFF');
  }
  @Post('team/coaches')
  @ApiBearerAuth()
  @RequireAction('user.manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiCreatedResponse({ type: InvitationDto })
  coach(
    @Body() dto: InviteDto,
    @Query() _q: EmptyOnboardingQuery,
    @CurrentAccess() access: AccessContext,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: StudioRequest,
  ) {
    return this.onboarding.invite(dto, access, key, req.requestId, 'COACH');
  }
  @Patch('team/:id')
  @ApiBearerAuth()
  @RequireAction('user.manage')
  @HttpCode(204)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiNoContentResponse()
  name(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TeamNameDto,
    @Query() _q: EmptyOnboardingQuery,
    @CurrentAccess() access: AccessContext,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: StudioRequest,
  ) {
    return this.service.name(id.toLowerCase(), dto, access, key, req.requestId);
  }
  @Get('team/:id/onboarding')
  @ApiBearerAuth()
  @RequireAction('user.manage')
  @ApiOkResponse({ type: OnboardingStatusDto })
  status(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() _q: EmptyOnboardingQuery,
    @CurrentAccess() access: AccessContext,
  ) {
    return this.onboarding.status(id.toLowerCase(), access, true);
  }
  @Post('team/:id/onboarding/reissue')
  @ApiBearerAuth()
  @RequireAction('user.manage')
  @HttpCode(200)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOkResponse({ type: InvitationDto })
  reissue(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OnboardingCommandDto,
    @Query() _q: EmptyOnboardingQuery,
    @CurrentAccess() access: AccessContext,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: StudioRequest,
  ) {
    return this.onboarding.manage(
      id.toLowerCase(),
      'reissue',
      dto,
      access,
      key,
      req.requestId,
      true,
    );
  }
  @Post('team/:id/onboarding/revoke')
  @ApiBearerAuth()
  @RequireAction('user.manage')
  @HttpCode(204)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiNoContentResponse()
  revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: OnboardingCommandDto,
    @Query() _q: EmptyOnboardingQuery,
    @CurrentAccess() access: AccessContext,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: StudioRequest,
  ) {
    return this.onboarding.manage(
      id.toLowerCase(),
      'revoke',
      dto,
      access,
      key,
      req.requestId,
      true,
    );
  }
  @Get('coach-assignments')
  @ApiBearerAuth()
  @RequireAction('user.manage', 'coach.clients.read')
  @ApiOkResponse({ type: CoachAssignmentPageView })
  assignments(
    @Query() query: AssignmentQuery,
    @CurrentAccess() access: AccessContext,
  ) {
    return this.service.assignments(query, access);
  }
  @Post('coach-assignments')
  @ApiBearerAuth()
  @RequireAction('user.manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiCreatedResponse({ type: CoachAssignmentView })
  assign(
    @Body() dto: AssignmentDto,
    @Query() _q: EmptyOnboardingQuery,
    @CurrentAccess() access: AccessContext,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: StudioRequest,
  ) {
    return this.service.assign(dto, access, key, req.requestId);
  }
  @Post('coach-assignments/:id/end')
  @ApiBearerAuth()
  @RequireAction('user.manage')
  @HttpCode(204)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiNoContentResponse()
  end(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @Query() _q: EmptyOnboardingQuery,
    @CurrentAccess() access: AccessContext,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: StudioRequest,
  ) {
    return this.service.end(id.toLowerCase(), dto, access, key, req.requestId);
  }
}
