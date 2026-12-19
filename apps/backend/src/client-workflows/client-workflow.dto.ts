import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
export class OwnBookingDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() scheduledSessionId!: string;
  @ApiProperty({ format: 'uuid' }) @IsUUID() membershipId!: string;
}
export class BookingChangeDto {
  @ApiProperty({ enum: ['CANCEL', 'RESCHEDULE'] })
  @IsIn(['CANCEL', 'RESCHEDULE'])
  kind!: 'CANCEL' | 'RESCHEDULE';
  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  targetSessionId?: string;
  @ApiProperty({ maxLength: 500 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  reason!: string;
}
export class BookingChangeDecisionDto {
  @ApiProperty({ enum: ['APPROVED', 'REJECTED'] })
  @IsIn(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';
  @ApiProperty({ maxLength: 500 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  reason!: string;
}
export class UpdateOwnProfileDto {
  @ApiProperty({ maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  displayName!: string;
}
