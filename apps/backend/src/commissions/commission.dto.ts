import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type, Transform } from "class-transformer";
import {
  IsInt,
  IsString,
  IsUUID,
  IsISO8601,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator";
const money = /^(?=.*[1-9])(?:0|[1-9][0-9]{0,14})(?:\.[0-9]{1,2})?$/;
const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;
export class CommissionPageQuery {
  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 25 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 25;
  @ApiPropertyOptional({ format: "uuid" })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  after?: string;
}
export class AdminCommissionPageQuery extends CommissionPageQuery {
  @ApiPropertyOptional({ format: "uuid" })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  coachId?: string;
}
export class CommissionReason {
  @ApiProperty({ maxLength: 500 })
  @Transform(trim)
  @IsString()
  @Matches(/^[^\u0000]*[\p{L}\p{N}][^\u0000]*$/u)
  @MaxLength(500)
  reason!: string;
}
export class CommissionTerms extends CommissionReason {
  @ApiProperty({
    example: "150.00",
    description:
      "Positive manually assigned SAR amount, at most two decimal places",
  })
  @IsString()
  @Matches(money)
  amount!: string;
  @ApiProperty({ format: "date" })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  periodStart!: string;
  @ApiProperty({ format: "date" })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  periodEnd!: string;
  @ApiProperty({
    maxLength: 2000,
    description: "Visible to the assigned Coach; empty notes are allowed",
  })
  @IsString()
  @Matches(/^[^\u0000]*$/u)
  @MaxLength(2000)
  notes!: string;
}
export class AssignCommissionDto extends CommissionTerms {
  @ApiProperty({ format: "uuid" })
  @Transform(({ value }) =>
    typeof value === "string" ? value.toLowerCase() : value,
  )
  @IsUUID()
  coachId!: string;
}
export class ReviseCommissionDto extends CommissionTerms {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  expectedRevision!: number;
}
export class RecordCommissionPaymentDto extends CommissionReason {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  expectedRevision!: number;
  @ApiProperty({ example: "50.00" })
  @IsString()
  @Matches(money)
  amount!: string;
  @ApiProperty({
    format: "date-time",
    description:
      "Actual payment time with an explicit timezone, never in the future",
  })
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/)
  paidAt!: string;
  @ApiProperty({
    maxLength: 240,
    description:
      "Coach-visible manual payment reference; never credentials or account secrets",
  })
  @Transform(trim)
  @IsString()
  @Matches(/^[^\u0000]*\S[^\u0000]*$/u)
  @MaxLength(240)
  reference!: string;
  @ApiProperty({ maxLength: 2000, description: "Coach-visible payment notes" })
  @IsString()
  @Matches(/^[^\u0000]*$/u)
  @MaxLength(2000)
  notes!: string;
}
export class ReverseCommissionPaymentDto extends CommissionReason {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  expectedRevision!: number;
}
export class CommissionCommandResult {
  @ApiProperty({ format: "uuid" }) distributionId!: string;
  @ApiProperty({ format: "uuid" }) recordId!: string;
}
export class CommissionView {
  @ApiProperty({ format: "uuid" }) id!: string;
  @ApiProperty({ format: "uuid" }) coachId!: string;
  @ApiProperty() coachName!: string;
  @ApiProperty({ format: "date-time" }) createdAt!: string;
  @ApiProperty() revision!: number;
  @ApiProperty({ enum: ["SAR"] }) currency!: "SAR";
  @ApiProperty() amount!: string;
  @ApiProperty() paidAmount!: string;
  @ApiProperty() outstandingAmount!: string;
  @ApiProperty({ format: "date" }) periodStart!: string;
  @ApiProperty({ format: "date" }) periodEnd!: string;
  @ApiProperty() notes!: string;
  @ApiProperty({ enum: ["PENDING", "PARTIALLY_PAID", "PAID"] }) status!:
    | "PENDING"
    | "PARTIALLY_PAID"
    | "PAID";
}
export class CommissionPaymentView {
  @ApiProperty({ format: "uuid" }) id!: string;
  @ApiProperty() amount!: string;
  @ApiProperty({ format: "date-time" }) paidAt!: string;
  @ApiProperty({ format: "date-time" }) recordedAt!: string;
  @ApiProperty() reference!: string;
  @ApiProperty() notes!: string;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  reversedAt!: string | null;
}
export class CommissionRevisionView {
  @ApiProperty({ format: "uuid" }) id!: string;
  @ApiProperty() revision!: number;
  @ApiProperty() amount!: string;
  @ApiProperty({ format: "date" }) periodStart!: string;
  @ApiProperty({ format: "date" }) periodEnd!: string;
  @ApiProperty() notes!: string;
  @ApiProperty({ format: "date-time" }) recordedAt!: string;
}
export class CommissionPaymentPageView {
  @ApiProperty({ type: [CommissionPaymentView] })
  items!: CommissionPaymentView[];
  @ApiProperty({ type: String, format: "uuid", nullable: true }) nextCursor!:
    | string
    | null;
}
export class CommissionRevisionPageView {
  @ApiProperty({ type: [CommissionRevisionView] })
  items!: CommissionRevisionView[];
  @ApiProperty({ type: String, format: "uuid", nullable: true }) nextCursor!:
    | string
    | null;
}
export class CommissionDetailView extends CommissionView {
  @ApiProperty({ type: String, format: "uuid", nullable: true })
  paymentsNextCursor!: string | null;
  @ApiProperty({ type: String, format: "uuid", nullable: true })
  historyNextCursor!: string | null;
  @ApiProperty({ type: [CommissionPaymentView] })
  payments!: CommissionPaymentView[];
  @ApiProperty({ type: [CommissionRevisionView] })
  history!: CommissionRevisionView[];
}
export class CommissionPageView {
  @ApiProperty({ type: [CommissionView] }) items!: CommissionView[];
  @ApiProperty({ type: String, format: "uuid", nullable: true }) nextCursor!:
    | string
    | null;
}
export class VerifiedCommissionAttendanceQuery extends CommissionPageQuery {
  @ApiProperty({ format: "uuid" }) @IsUUID() coachId!: string;
}
export class VerifiedCommissionAttendanceView {
  @ApiProperty({ format: "uuid" }) id!: string;
  @ApiProperty({ format: "uuid" }) sessionId!: string;
  @ApiProperty({ format: "uuid" }) bookingId!: string;
  @ApiProperty({ format: "uuid" }) servedCoachId!: string;
  @ApiProperty() outcome!: string;
  @ApiProperty({ format: "date-time" }) verifiedAt!: string;
  @ApiProperty({ format: "date-time" }) servedStartsAt!: string;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  servedEndsAt!: string | null;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  actualStart!: string | null;
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  actualEnd!: string | null;
}
export class VerifiedCommissionAttendancePage {
  @ApiProperty({ type: [VerifiedCommissionAttendanceView] })
  items!: VerifiedCommissionAttendanceView[];
  @ApiProperty({ type: String, format: "uuid", nullable: true }) nextCursor!:
    | string
    | null;
  @ApiProperty({ enum: ["VERIFIED_PARTICIPANT_ATTENDANCE"] })
  unit!: "VERIFIED_PARTICIPANT_ATTENDANCE";
  @ApiProperty({ enum: [false] }) automaticCommission!: false;
}
