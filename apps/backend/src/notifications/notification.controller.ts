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
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags, ApiOkResponse } from '@nestjs/swagger';
import { RequireAction, StudioRequest, failure } from '../platform/http';
import { EmptyOnboardingQuery } from '../onboarding/onboarding.dto';
import { Notifications } from './notification.service';
import { PushCapabilitiesDto, PushRegistrationDto } from './push.dto';
import {
  InboxQuery,
  InboxReadDto,
  PreferenceDto,
  NotificationReplayDto,
} from './notification.dto';
function write(r: StudioRequest) {
  if (!r.is('application/json')) throw failure(400, 'INVALID_INPUT');
}
@ApiTags('Notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationController {
  constructor(private readonly service: Notifications) {}
  @Get() @RequireAction('account.self') list(
    @Req() r: StudioRequest,
    @Query() q: InboxQuery,
  ) {
    return this.service.list(r.access!, q);
  }
  @Get('push') @RequireAction('account.self')
  @ApiOkResponse({ type: PushCapabilitiesDto })
  pushCapabilities(@Req() r: StudioRequest, @Query() q: EmptyOnboardingQuery) {
    return this.service.pushCapabilities(r.access!);
  }
  @Post('push/registrations') @RequireAction('account.self')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  registerPush(
    @Req() r: StudioRequest,
    @Body() d: PushRegistrationDto,
    @Headers('idempotency-key') k: string | undefined,
    @Query() q: EmptyOnboardingQuery,
  ) {
    write(r);
    return this.service.registerPush(r.access!, k);
  }
  @Get('preferences') @RequireAction('account.self') preferences(
    @Req() r: StudioRequest,
    @Query() q: EmptyOnboardingQuery,
  ) {
    return this.service.preferences(r.access!);
  }
  @Post('preferences')
  @HttpCode(204)
  @RequireAction('account.self')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  setPreferences(
    @Req() r: StudioRequest,
    @Body() d: PreferenceDto,
    @Headers('idempotency-key') k: string | undefined,
    @Query() q: EmptyOnboardingQuery,
  ) {
    write(r);
    return this.service.setPreferences(r.access!, d, k);
  }
  @Get('failures') @RequireAction('notification.manage') failures(
    @Req() r: StudioRequest,
    @Query() q: InboxQuery,
  ) {
    return this.service.failures(r.access!, q);
  }
  @Post(':id/read')
  @HttpCode(204)
  @RequireAction('account.self')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  read(
    @Req() r: StudioRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() d: InboxReadDto,
    @Headers('idempotency-key') k: string | undefined,
    @Query() q: EmptyOnboardingQuery,
  ) {
    write(r);
    return this.service.mark(r.access!, id.toLowerCase(), d.read, k);
  }
  @Post(':id/replay')
  @HttpCode(204)
  @RequireAction('notification.manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  replay(
    @Req() r: StudioRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() d: NotificationReplayDto,
    @Headers('idempotency-key') k: string | undefined,
    @Query() q: EmptyOnboardingQuery,
  ) {
    write(r);
    return this.service.replay(
      r.access!,
      id.toLowerCase(),
      d.reason,
      k,
      r.requestId,
    );
  }
  @Post(':id/dismiss')
  @HttpCode(204)
  @RequireAction('notification.manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  dismiss(
    @Req() r: StudioRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() d: NotificationReplayDto,
    @Headers('idempotency-key') k: string | undefined,
    @Query() q: EmptyOnboardingQuery,
  ) {
    write(r);
    return this.service.dismiss(
      r.access!,
      id.toLowerCase(),
      d.reason,
      k,
      r.requestId,
    );
  }
}
