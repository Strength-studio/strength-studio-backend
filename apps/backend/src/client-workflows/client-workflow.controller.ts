import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  HttpCode,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { RequireAction, StudioRequest, failure } from '../platform/http';
import { AttendanceQuery } from '../attendance/attendance.dto';
import { EmptyOnboardingQuery } from '../onboarding/onboarding.dto';
import { ScheduleWindowDto } from '../scheduling/scheduling.dto';
import { ClientWorkflows } from './client-workflow.service';
import {
  OwnBookingDto,
  BookingChangeDto,
  BookingChangeDecisionDto,
  UpdateOwnProfileDto,
} from './client-workflow.dto';
function context(r: StudioRequest, key?: string) {
  if ((r.method === 'POST' || r.method === 'PATCH') && !r.is('application/json'))
    throw failure(400, 'INVALID_INPUT');
  return { access: r.access!, key, requestId: r.requestId };
}
@ApiTags('Client booking workflows')
@ApiBearerAuth()
@Controller('client-workflows')
export class ClientWorkflowController {
  constructor(private readonly service: ClientWorkflows) {}
  @Get('sessions') @RequireAction('booking.request') sessions(
    @Req() r: StudioRequest,
    @Query() q: ScheduleWindowDto,
  ) {
    return this.service.available(r.access!, q);
  }
  @Get('coaches') @RequireAction('booking.request') coaches(
    @Req() r: StudioRequest,
    @Query() q: EmptyOnboardingQuery,
  ) {
    return this.service.coaches(r.access!);
  }
  @Patch('profile')
  @RequireAction('booking.request')
  updateProfile(
    @Req() r: StudioRequest,
    @Body() d: UpdateOwnProfileDto,
    @Query() q: EmptyOnboardingQuery,
  ) {
    return this.service.updateOwnProfile(context(r), d);
  }
  @Get('sessions/:id/memberships') @RequireAction('booking.request') choices(
    @Req() r: StudioRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: EmptyOnboardingQuery,
  ) {
    return this.service.choices(r.access!, id.toLowerCase());
  }
  @Get('bookings') @RequireAction('booking.request') bookings(
    @Req() r: StudioRequest,
    @Query() q: AttendanceQuery,
  ) {
    return this.service.ownBookings(r.access!, q);
  }
  @Post('bookings')
  @RequireAction('booking.request')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  request(
    @Req() r: StudioRequest,
    @Body() d: OwnBookingDto,
    @Headers('idempotency-key') k: string | undefined,
    @Query() q: EmptyOnboardingQuery,
  ) {
    return this.service.request(context(r, k), d);
  }
  @Post('bookings/:id/changes')
  @RequireAction('booking.request')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  change(
    @Req() r: StudioRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() d: BookingChangeDto,
    @Headers('idempotency-key') k: string | undefined,
    @Query() q: EmptyOnboardingQuery,
  ) {
    return this.service.change(context(r, k), id.toLowerCase(), d);
  }
  @Get('changes') @RequireAction('booking.request') changes(
    @Req() r: StudioRequest,
    @Query() q: AttendanceQuery,
  ) {
    return this.service.changes(r.access!, q);
  }
  @Get('pending-changes') @RequireAction('booking.approve') pending(
    @Req() r: StudioRequest,
    @Query() q: AttendanceQuery,
  ) {
    return this.service.changes(r.access!, q, true);
  }
  @Post('changes/:id/decision')
  @HttpCode(200)
  @RequireAction('booking.approve')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  decide(
    @Req() r: StudioRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() d: BookingChangeDecisionDto,
    @Headers('idempotency-key') k: string | undefined,
    @Query() q: EmptyOnboardingQuery,
  ) {
    return this.service.decide(context(r, k), id.toLowerCase(), d);
  }
}
