import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { PaymentMethod } from "@prisma/client";
import { Transform } from "class-transformer";
import {
  Equals,
  IsEnum,
  IsIn,
  IsISO8601,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from "class-validator";
import { sarAmount } from "./finance.dto";
const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;
export class FinanceReasonDto {
  @ApiProperty({ maxLength: 1000 })
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(1000)
  reason!: string;
}
export class FinanceMoneyDto extends FinanceReasonDto {
  @ApiProperty({ example: "100.00" })
  @IsString()
  @Matches(sarAmount)
  amount!: string;
}
export class ReceiptNamespaceDto {
  @ApiProperty({ maxLength: 40 })
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_.-]{0,39}$/)
  code!: string;
  @ApiProperty({ maxLength: 120 })
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  label!: string;
  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  method!: PaymentMethod;
  @ApiProperty({
    enum: [true],
    description:
      "Explicitly confirms review of the issuer/receiving-account or controlled receipt-series identity scope.",
  })
  @Equals(true)
  identityVerified!: true;
}
export class AuthorizePaymentDto {
  @ApiPropertyOptional({ maxLength: 1000 })
  @ValidateIf((_, v) => v !== undefined)
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(1000)
  evidenceExceptionReason?: string;
}
export class CreditApplyDto extends FinanceMoneyDto {
  @ApiProperty({ format: "uuid" }) @IsUUID() purchaseId!: string;
  @ApiPropertyOptional({ format: "uuid" })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  installmentId?: string;
}
export class ReallocateDto extends CreditApplyDto {}
export class CorrectionDto extends FinanceReasonDto {
  @ApiPropertyOptional({ enum: ["INCREASE", "DECREASE"] })
  @ValidateIf((_, v) => v !== undefined)
  @IsIn(["INCREASE", "DECREASE"])
  direction?: "INCREASE" | "DECREASE";
  @ApiPropertyOptional({ maxLength: 200 })
  @ValidateIf((_, v) => v !== undefined)
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(200)
  evidenceRef?: string;
  @ApiPropertyOptional({ maxLength: 1000 })
  @ValidateIf((_, v) => v !== undefined)
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(1000)
  evidenceExceptionReason?: string;

  @ApiProperty({
    enum: [
      "UNALLOCATE",
      "REVERSE_ENTRY",
      "REVERSE_PAYMENT",
      "RECEIVABLE_ADJUSTMENT",
      "PAYMENT_ADJUSTMENT",
    ],
  })
  @IsIn([
    "UNALLOCATE",
    "REVERSE_ENTRY",
    "REVERSE_PAYMENT",
    "RECEIVABLE_ADJUSTMENT",
    "PAYMENT_ADJUSTMENT",
  ])
  kind!:
    | "UNALLOCATE"
    | "REVERSE_ENTRY"
    | "REVERSE_PAYMENT"
    | "RECEIVABLE_ADJUSTMENT"
    | "PAYMENT_ADJUSTMENT";
  @ApiPropertyOptional({ example: "10.00" })
  @ValidateIf((_, v) => v !== undefined)
  @IsString()
  @Matches(sarAmount)
  amount?: string;
  @ApiPropertyOptional({ format: "uuid" })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  paymentId?: string;
  @ApiPropertyOptional({ format: "uuid" })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  allocationId?: string;
  @ApiPropertyOptional({ format: "uuid" })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  entryId?: string;
  @ApiPropertyOptional({ format: "uuid" })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  purchaseId?: string;
  @ApiPropertyOptional({ format: "uuid" })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  installmentId?: string;
}
export class FinanceDecisionDto extends FinanceReasonDto {
  @ApiProperty({ enum: ["APPROVED", "REJECTED"] })
  @IsIn(["APPROVED", "REJECTED"])
  decision!: "APPROVED" | "REJECTED";
}
export class RefundRequestDto extends FinanceMoneyDto {
  @ApiProperty({ format: "uuid" }) @IsUUID() paymentId!: string;
  @ApiProperty({ enum: ["UNAPPLIED", "CREDIT"] })
  @IsIn(["UNAPPLIED", "CREDIT"])
  bucket!: "UNAPPLIED" | "CREDIT";
  @ApiPropertyOptional({ format: "uuid" })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  creditLotId?: string;
}
export class RefundDecisionDto extends FinanceDecisionDto {
  @ApiPropertyOptional({ example: "100.00" })
  @ValidateIf((_, v) => v !== undefined)
  @IsString()
  @Matches(sarAmount)
  amount?: string;
}
export class RefundExecutionDto extends FinanceReasonDto {
  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  method!: PaymentMethod;
}
export class PayoutEvidenceDto extends FinanceReasonDto {
  @ApiPropertyOptional({ maxLength: 200 })
  @ValidateIf((_, v) => v !== undefined)
  @Transform(trim)
  @IsString()
  @Matches(/^[^\u0000-\u001f\u007f]+$/)
  @MaxLength(200)
  evidenceRef?: string;
  @ApiPropertyOptional({ maxLength: 120 })
  @ValidateIf((_, v) => v !== undefined)
  @Transform(trim)
  @IsString()
  @Matches(/^[^\u0000-\u001f\u007f]+$/)
  @MaxLength(120)
  payoutNamespace?: string;
  @ApiPropertyOptional({ maxLength: 1000 })
  @ValidateIf((_, v) => v !== undefined)
  @Transform(trim)
  @IsString()
  @Matches(/\S/)
  @MaxLength(1000)
  evidenceExceptionReason?: string;
}
export class RefundResolveDto extends PayoutEvidenceDto {
  @ApiProperty({ enum: ["UNCERTAIN", "PAID", "PARTIAL", "UNPAID", "VOIDED"] })
  @IsIn(["UNCERTAIN", "PAID", "PARTIAL", "UNPAID", "VOIDED"])
  state!: "UNCERTAIN" | "PAID" | "PARTIAL" | "UNPAID" | "VOIDED";
  @ApiPropertyOptional({ example: "100.00" })
  @ValidateIf((_, v) => v !== undefined)
  @IsString()
  @Matches(sarAmount)
  actualAmount?: string;
  @ApiPropertyOptional({ format: "date-time" })
  @ValidateIf((_, v) => v !== undefined)
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(
    /^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/,
  )
  payoutAt?: string;
}
export class RefundReturnDto extends PayoutEvidenceDto {
  @ApiProperty({ example: "100.00" })
  @IsString()
  @Matches(sarAmount)
  amount!: string;
  @ApiProperty({ format: "date-time" })
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(
    /^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/,
  )
  returnedAt!: string;
}
