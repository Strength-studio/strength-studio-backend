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
import { RequireAction, StudioRequest, failure } from '../platform/http';
import { EmptyOnboardingQuery } from '../onboarding/onboarding.dto';
import { FinanceService } from './finance.service';
import {
  DueRevisionDto,
  FinanceQuery,
  ScheduleDto,
  FinancePurchasePageView,
  FinancePurchaseDetailView,
  FinanceReferenceView,
  DueHistoryPageView,
} from './finance.dto';
@ApiTags('Receivables and installments')
@ApiBearerAuth()
@Controller('finance')
export class FinanceController {
  constructor(private readonly service: FinanceService) {}
  @Get('purchases')
  @RequireAction('finance.read')
  @ApiOkResponse({ type: FinancePurchasePageView })
  list(@Req() r: StudioRequest, @Query() q: FinanceQuery) {
    return this.service.list(r.access!, q);
  }
  @Get('purchases/:id')
  @RequireAction('finance.read')
  @ApiOkResponse({ type: FinancePurchaseDetailView })
  detail(
    @Req() r: StudioRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: FinanceQuery,
  ) {
    return this.service.detail(r.access!, id.toLowerCase(), q);
  }
  @Get('installments/:id/history')
  @RequireAction('finance.read')
  @ApiOkResponse({ type: DueHistoryPageView })
  history(
    @Req() r: StudioRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: FinanceQuery,
  ) {
    return this.service.history(r.access!, id.toLowerCase(), q);
  }
  @Post('purchases/:id/installments')
  @RequireAction('installment.manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiCreatedResponse({ type: FinanceReferenceView })
  schedule(
    @Req() r: StudioRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ScheduleDto,
    @Headers('idempotency-key') key: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    if (!r.is('application/json')) throw failure(400, 'INVALID_INPUT');
    return this.service.schedule(
      r.access!,
      id.toLowerCase(),
      dto,
      key,
      r.requestId,
    );
  }
  @Post('installments/:id/due-date')
  @RequireAction('installment.manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiCreatedResponse({ type: FinanceReferenceView })
  due(
    @Req() r: StudioRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DueRevisionDto,
    @Headers('idempotency-key') key: string | undefined,
    @Query() _q: EmptyOnboardingQuery,
  ) {
    if (!r.is('application/json')) throw failure(400, 'INVALID_INPUT');
    return this.service.reviseDue(
      r.access!,
      id.toLowerCase(),
      dto,
      key,
      r.requestId,
    );
  }
}
