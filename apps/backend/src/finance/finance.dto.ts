import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { AttendanceQuery } from "../attendance/attendance.dto";
export const sarAmount = /^(?:0|[1-9][0-9]{0,14})(?:\.[0-9]{1,2})?$/;
export class FinanceQuery extends AttendanceQuery {
  @ApiPropertyOptional({ format: "uuid" })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  clientId?: string;
  @ApiPropertyOptional({ enum: ["true", "false"] })
  @ValidateIf((_, v) => v !== undefined)
  @IsIn(["true", "false"])
  overdue?: string;
}
class ScheduleLineDto {
  @ApiProperty({ example: "100.00" })
  @IsString()
  @Matches(sarAmount)
  amount!: string;
  @ApiProperty({ format: "date" })
  @IsString()
  @Matches(/^(?!0000)\d{4}-\d{2}-\d{2}$/)
  dueOn!: string;
}
export class ScheduleDto {
  @ApiProperty({ type: [ScheduleLineDto], minItems: 1, maxItems: 60 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(60)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ScheduleLineDto)
  installments!: ScheduleLineDto[];
  @ApiProperty({
    maxLength: 2000,
    description:
      "Reference to the separately agreed installment arrangement; preserved with the original purchase.",
  })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Matches(/\S/)
  @MaxLength(2000)
  agreementEvidence!: string;
}
export class DueRevisionDto {
  @ApiProperty({ minimum: 0, maximum: 2147483646 })
  @IsInt()
  @Min(0)
  @Max(2147483646)
  expectedRevision!: number;
  @ApiProperty({ format: "date" })
  @IsString()
  @Matches(/^(?!0000)\d{4}-\d{2}-\d{2}$/)
  dueOn!: string;
  @ApiProperty({ maxLength: 500 })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  reason!: string;
}
export class DueHistoryView {
  @ApiProperty({ format: "uuid" }) id!: string;
  @ApiPropertyOptional() reason?: string;
  @ApiPropertyOptional({ format: "uuid" }) actorId?: string;
  @ApiProperty() revision!: number;
  @ApiProperty({ format: "date" }) dueOn!: string;
  @ApiProperty({ format: "date-time" }) createdAt!: Date;
}
export class InstallmentView {
  @ApiProperty({ format: "uuid" }) id!: string;
  @ApiProperty() sequence!: number;
  @ApiProperty({ format: "date" }) originalDueOn!: string;
  @ApiProperty({ format: "date" }) effectiveDueOn!: string;
  @ApiProperty() dueRevision!: number;
  @ApiProperty() scheduledAmount!: string;
  @ApiProperty() paidAmount!: string;
  @ApiProperty() outstandingAmount!: string;
  @ApiProperty({ enum: ["DUE", "PARTIALLY_PAID", "SETTLED", "OVERDUE"] })
  status!: string;
  @ApiProperty({ type: [DueHistoryView] }) dueHistory!: DueHistoryView[];
}
export class FinancePurchaseView {
  @ApiProperty() clientDisplayName!: string;
  @ApiProperty({ format: "uuid" }) id!: string;
  @ApiProperty({ format: "uuid" }) clientId!: string;
  @ApiProperty() packageName!: string;
  @ApiProperty({ enum: ["SAR"] }) currency!: "SAR";
  @ApiProperty({ type: String, nullable: true }) originalAmount!: string | null;
  @ApiProperty({ type: String, nullable: true }) obligationAmount!: string | null;
  @ApiProperty({ type: String, nullable: true }) settledAmount!: string | null;
  @ApiProperty({ type: String, nullable: true }) outstandingAmount!: string | null;
  @ApiProperty({ type: String, nullable: true }) overdueAmount!: string | null;
  @ApiPropertyOptional() requiresReview?: boolean;
  @ApiProperty({ type: String, nullable: true }) planId!: string | null;
  @ApiProperty({ type: [InstallmentView] }) installments!: InstallmentView[];
}
export class FinancePurchasePageView {
  @ApiProperty({ type: [FinancePurchaseView] }) items!: FinancePurchaseView[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
  @ApiProperty({ format: "date" }) businessDate!: string;
}
export class FinanceAllocationView {
  @ApiProperty({ format: "uuid" }) id!: string;
  @ApiProperty() amount!: string;
  @ApiProperty({ type: String, nullable: true }) installmentId!: string | null;
  @ApiProperty({ format: "date-time" }) createdAt!: Date;
}
export class FinanceSettlementAdjustmentView extends FinanceAllocationView {
  @ApiProperty({ enum: ["UNALLOCATION", "CREDIT_APPLY", "REVERSAL"] })
  kind!: string;
}
export class FinancePurchaseDetailView extends FinancePurchaseView {
  @ApiProperty({ type: [FinanceAllocationView] })
  allocations!: FinanceAllocationView[];
  @ApiProperty({ type: [FinanceSettlementAdjustmentView] })
  settlementAdjustments!: FinanceSettlementAdjustmentView[];
  @ApiProperty({ description: 'True when the latest 100 settlement adjustments are a partial history. Purchase settled totals always include all entries.' })
  settlementAdjustmentsHasMore!: boolean;
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}
export class FinanceReferenceView {
  @ApiProperty({ format: "uuid" }) id!: string;
}

export class DueHistoryPageView {
  @ApiProperty({ type: [DueHistoryView] }) items!: DueHistoryView[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}
