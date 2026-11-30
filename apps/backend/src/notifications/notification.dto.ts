import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { AttendanceQuery } from '../attendance/attendance.dto';
export class InboxQuery extends AttendanceQuery {
  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @ValidateIf((_, v) => v !== undefined)
  @IsIn(['true', 'false'])
  unread?: string;
}
export class InboxReadDto {
  @ApiProperty() @IsBoolean() read!: boolean;
}
export class PreferenceDto {
  @ApiProperty({ enum: ['ar', 'en'] }) @IsIn(['ar', 'en']) locale!: 'ar' | 'en';
  @ApiProperty() @IsBoolean() emailEnabled!: boolean;
}
export class NotificationReplayDto {
  @ApiProperty({ maxLength: 500 })
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  reason!: string;
}
