import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { AttendanceQuery } from '../attendance/attendance.dto';
export class EntitlementQuery extends AttendanceQuery {
  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  clientId?: string;
}
export class AdjustmentDto {
  @ApiProperty({ type: 'integer', minimum: -2147483647, maximum: 2147483647 })
  @IsInt()
  @Min(-2147483647)
  @Max(2147483647)
  units!: number;
  @ApiProperty({ type: 'integer', minimum: 0, maximum: 2147483647 })
  @IsInt()
  @Min(0)
  @Max(2147483647)
  expectedBalance!: number;
  @ApiProperty({ enum: ['ADJUSTMENT', 'CORRECTION'] })
  @IsIn(['ADJUSTMENT', 'CORRECTION'])
  kind!: 'ADJUSTMENT' | 'CORRECTION';
  @ApiProperty({ maxLength: 1000 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(/\S/)
  @MaxLength(1000)
  reason!: string;
}
export class ReversalDto {
  @ApiProperty({ maxLength: 1000 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(/\S/)
  @MaxLength(1000)
  reason!: string;
}
export class EntitlementEntryView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() kind!: string;
  @ApiProperty() units!: number;
  @ApiProperty({ format: 'date-time' }) createdAt!: Date;
  @ApiProperty({ nullable: true }) verificationId!: string | null;
  @ApiProperty({ nullable: true }) reversesId!: string | null;
}
export class EntitlementMembershipView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) purchaseId!: string;
  @ApiProperty() packageName!: string;
  @ApiProperty() kind!: string;
  @ApiProperty() status!: string;
  @ApiProperty({ nullable: true }) validFrom!: string | null;
  @ApiProperty({ nullable: true }) validThrough!: string | null;
  @ApiProperty({ nullable: true }) allowance!: number | null;
  @ApiProperty({ nullable: true }) balance!: number | null;
  @ApiProperty({ nullable: true }) usedSessions!: number | null;
  @ApiProperty({ nullable: true }) usableSessions!: number | null;
  @ApiProperty() requiresGrantReview!: boolean;
}
export class EntitlementPageView {
  @ApiProperty({ type: [EntitlementMembershipView] })
  items!: EntitlementMembershipView[];
  @ApiProperty({ nullable: true }) nextCursor!: string | null;
}
export class EntitlementDetailView extends EntitlementMembershipView {
  @ApiProperty({ type: [EntitlementEntryView] })
  entries!: EntitlementEntryView[];
  @ApiProperty({ nullable: true }) nextCursor!: string | null;
}
