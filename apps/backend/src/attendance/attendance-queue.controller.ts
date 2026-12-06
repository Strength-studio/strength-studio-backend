import { Controller, Get, Query, Req } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RequireAction, StudioRequest } from '../platform/http';
import { AttendanceQueueQuery, AttendanceQueuePageDto } from './attendance.dto';
import { AttendanceService } from './attendance.service';
@ApiTags('Attendance')
@ApiBearerAuth()
@Controller('attendance/verification-queue')
export class AttendanceQueueController {
  constructor(private readonly attendance: AttendanceService) {}
  @Get()
  @RequireAction('attendance.verify')
  @ApiOperation({
    summary: 'Admin attendance review queue with exact Membership eligibility',
  })
  @ApiOkResponse({ type: AttendanceQueuePageDto })
  queue(@Req() r: StudioRequest, @Query() q: AttendanceQueueQuery) {
    return this.attendance.queue(r.access!, q);
  }
}
