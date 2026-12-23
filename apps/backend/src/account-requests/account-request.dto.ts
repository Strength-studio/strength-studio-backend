import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  Equals,
  IsBoolean,
  IsInt,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from "class-validator";
import { Transform, Type } from "class-transformer";
export class RequestAccountDeletionDto {
  @ApiProperty({
    enum: [true],
    description:
      "Explicit request to Studio Admin; does not mean erasure is complete",
  })
  @IsBoolean()
  @Equals(true)
  confirm!: true;
}
export class AcknowledgeAccountDeletionDto {
  @ApiProperty({ maxLength: 500 })
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @Matches(/^[^\u0000]*[\p{L}\p{N}][^\u0000]*$/u)
  @MaxLength(500)
  reason!: string;
}
export class AccountRequestPageQuery {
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
export class AccountRequestView {
  @ApiProperty({ format: "uuid" }) id!: string;
  @ApiProperty({ format: "date-time" }) createdAt!: string;
  @ApiProperty({ enum: ["REQUESTED", "ACKNOWLEDGED"] }) status!:
    | "REQUESTED"
    | "ACKNOWLEDGED";
  @ApiProperty({ type: String, format: "date-time", nullable: true })
  acknowledgedAt!: string | null;
}
export class OwnAccountRequestView {
  @ApiProperty({ enum: [false] }) processingEnabled!: false;
  @ApiProperty({ enum: [false] }) retentionPolicyConfigured!: false;
  @ApiProperty({ type: AccountRequestView, nullable: true })
  request!: AccountRequestView | null;
}
export class AdminAccountRequestView extends AccountRequestView {
  @ApiProperty({ format: "uuid" }) userId!: string;
  @ApiProperty({ format: "email" }) email!: string;
  @ApiProperty() role!: string;
  @ApiProperty({ type: String, nullable: true }) displayName!: string | null;
}
export class AccountRequestPageView {
  @ApiProperty({ type: [AdminAccountRequestView] })
  items!: AdminAccountRequestView[];
  @ApiProperty({ type: String, format: "uuid", nullable: true }) nextCursor!:
    | string
    | null;
  @ApiProperty({ enum: [false] }) processingEnabled!: false;
}
export class AccountRequestCommandView {
  @ApiProperty({ format: "uuid" }) requestId!: string;
}
