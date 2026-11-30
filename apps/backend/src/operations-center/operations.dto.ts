import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsIn,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from "class-validator";
import { Transform } from "class-transformer";
import { AttendanceQuery } from "../attendance/attendance.dto";
export const queueKinds = [
  "BOOKING_REVIEW",
  "BOOKING_CHANGE",
  "ATTENDANCE_REVIEW",
  "ATTENDANCE_RETURNED",
  "MEMBERSHIP_EXPIRED",
  "MEMBERSHIP_SUSPENDED",
  "PAYMENT_REVIEW",
  "UNAPPLIED_FUNDS",
  "INSTALLMENT_OVERDUE",
  "REFUND_REVIEW",
  "REFUND_UNCERTAIN",
  "FINANCIAL_CORRECTION",
  "NOTIFICATION_FAILED",
  "NOTIFICATION_PAUSED",
] as const;
export class OperationsQuery {
  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @Transform(({ value }) =>
    typeof value === "string" && /^(?:[1-9][0-9]?|100)$/.test(value)
      ? Number(value)
      : value,
  )
  @ValidateIf((_, v) => v !== undefined)
  @IsIn(Array.from({ length: 100 }, (_, i) => i + 1))
  limit?: number;
  @ApiPropertyOptional({ maxLength: 250 })
  @ValidateIf((_, v) => v !== undefined)
  @IsString()
  @MaxLength(250)
  after?: string;
  @ApiPropertyOptional({ enum: queueKinds })
  @ValidateIf((_, v) => v !== undefined)
  @IsIn(queueKinds)
  kind?: string;
}
export class ExportDto extends OperationsQuery {
  @ApiProperty({ enum: ["QUEUES", "REPORT", "AUDIT"] })
  @IsIn(["QUEUES", "REPORT", "AUDIT"])
  type!: "QUEUES" | "REPORT" | "AUDIT";
  @ApiProperty({ maxLength: 500 })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  reason!: string;
}
