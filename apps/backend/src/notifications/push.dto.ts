import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

export class PushCapabilitiesDto {
  @ApiProperty({ enum: ['UNSELECTED'] }) provider!: 'UNSELECTED';
  @ApiProperty({ enum: ['DISABLED'] }) registration!: 'DISABLED';
  @ApiProperty({ enum: ['PAUSED'] }) delivery!: 'PAUSED';
  @ApiProperty() nativeSdkConfigured!: boolean;
  @ApiProperty() requiredForPublicRelease!: boolean;
  @ApiProperty() smsRequiredForPublicRelease!: boolean;
}
export class PushRegistrationDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() installationId!: string;
  @ApiProperty({ enum: ['IOS', 'ANDROID'] }) @IsIn(['IOS', 'ANDROID']) platform!: 'IOS' | 'ANDROID';
  @ApiProperty({ writeOnly: true, minLength: 16, maxLength: 4096 })
  @IsString() @MinLength(16) @MaxLength(4096) @Matches(/^\S+$/)
  token!: string;
}
