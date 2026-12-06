import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
export class ReasonDto {
  @ApiProperty({ maxLength: 500 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 500)
  reason!: string;
}
export class RegistrationPolicyDto extends ReasonDto {
  @ApiProperty() @IsBoolean() registrationEnabled!: boolean;
  @ApiProperty({ nullable: true, format: 'uuid' })
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  expectedPolicyId!: string | null;
}
export class TeamNameDto extends ReasonDto {
  @ApiProperty({ maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(/^[^\u0000-\u001f\u007f]{1,120}$/)
  displayName!: string;
  @ApiProperty({ maxLength: 120, nullable: true })
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Length(1, 120)
  expectedName!: string | null;
}
export class AssignmentDto extends ReasonDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() clientId!: string;
  @ApiProperty({ format: 'uuid' }) @IsUUID() coachId!: string;
}
export class AssignmentQuery {
  @ApiProperty({ required: false, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  after?: string;
  @ApiProperty({ required: false, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  clientId?: string;
  @ApiProperty({ required: false, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  coachId?: string;
  @ApiProperty({ required: false, default: 100, maximum: 200 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(200)
  limit = 100;
}

export class TeamQuery {
  @ApiProperty({ required: false, maxLength: 120 })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 120)
  q?: string;
  @ApiProperty({ required: false, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  after?: string;
  @ApiProperty({ required: false, maximum: 200, default: 200 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(200)
  limit = 200;
}

export class HistoryQuery {
  @ApiProperty({ required: false, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  after?: string;
}
