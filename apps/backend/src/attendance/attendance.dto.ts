import { AttendanceOutcome, BookingStatus } from '@prisma/client';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsISO8601,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { EligibleCoachDto } from '../scheduling/scheduling.dto';

const maxInt = 2_147_483_647;

export class AttendanceQuery {
  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: 100,
    default: 50,
  })
  @ValidateIf((_, value) => value !== undefined)
  @Transform(({ value }) =>
    typeof value === 'string' && /^(?:[1-9][0-9]?|100)$/.test(value)
      ? Number(value)
      : value,
  )
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf((_, value) => value !== undefined)
  @IsUUID()
  after?: string;
}

export class PolicyFieldsDto {
  @ValidateIf((_,v)=>v!==undefined) @IsString() @MaxLength(100) actualStart?:string;
  @ValidateIf((_,v)=>v!==undefined) @IsString() @MaxLength(100) actualEnd?:string;
  @ValidateIf((_,v)=>v!==undefined) @IsString() @MaxLength(1000) notes?:string;
  @ValidateIf((_,v)=>v!==undefined) @IsString() @MaxLength(1000) earlyCompletionReason?:string;
  @ValidateIf((_,v)=>v!==undefined) @IsString() @MaxLength(1000) lateStartReason?:string;
  @ValidateIf((_,v)=>v!==undefined) @IsString() @MaxLength(1000) lateSubmissionReason?:string;
  @ValidateIf((_,v)=>v!==undefined) @IsBoolean() noShowConfirmed?:boolean;
  @ValidateIf((_,v)=>v!==undefined) @IsString() @MaxLength(1000) cancellationReason?:string;
  @ValidateIf((_,v)=>v!==undefined) @IsIn(['CLIENT','COACH','ADMIN','STUDIO']) cancellationInitiator?:'CLIENT'|'COACH'|'ADMIN'|'STUDIO';
  @ValidateIf((_,v)=>v!==undefined) @IsString() @MaxLength(1000) coachAbsenceReason?:string;
}
class SubmissionEntryDto extends PolicyFieldsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  bookingId!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 0,
    maximum: maxInt,
    description: 'Use zero for the first submission.',
  })
  @IsInt()
  @Min(0)
  @Max(maxInt)
  expectedRevision!: number;

  @ApiProperty({ enum: [AttendanceOutcome.COMPLETED,AttendanceOutcome.NO_SHOW,AttendanceOutcome.CANCELLED,AttendanceOutcome.COACH_ABSENT] })
  @IsIn([AttendanceOutcome.ATTENDED, AttendanceOutcome.NO_SHOW,AttendanceOutcome.COMPLETED,AttendanceOutcome.CANCELLED,AttendanceOutcome.COACH_ABSENT])
  outcome!: AttendanceOutcome;
}

export class SubmitAttendanceDto {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: maxInt })
  @IsInt()
  @Min(1)
  @Max(maxInt)
  expectedScheduleRevision!: number;

  @ApiProperty({ type: [SubmissionEntryDto], minItems: 1, maxItems: 50 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => SubmissionEntryDto)
  entries!: SubmissionEntryDto[];
}

class AttendanceRevisionCommandDto extends PolicyFieldsDto {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: maxInt })
  @IsInt()
  @Min(1)
  @Max(maxInt)
  expectedScheduleRevision!: number;

  @ApiProperty({ type: 'integer', minimum: 1, maximum: maxInt })
  @IsInt()
  @Min(1)
  @Max(maxInt)
  expectedRevision!: number;
}

export class ReturnAttendanceDto extends AttendanceRevisionCommandDto {
  @ApiProperty({
    minLength: 1,
    maxLength: 1000,
    description: 'Mandatory Admin reason, trimmed before validation.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(/\S/)
  @MaxLength(1000)
  reason!: string;
}

export class ReaffirmAttendanceDto extends AttendanceRevisionCommandDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Acknowledges reviewing the reason on this exact return decision.',
  })
  @IsUUID()
  reviewedReturnId!: string;

  @ApiProperty({ enum: AttendanceOutcome })
  @IsIn([
    AttendanceOutcome.ATTENDED,
    AttendanceOutcome.NO_SHOW,
    AttendanceOutcome.RETRACTED,AttendanceOutcome.COMPLETED,AttendanceOutcome.CANCELLED,AttendanceOutcome.COACH_ABSENT,
  ])
  outcome!: AttendanceOutcome;
}

export class AttendanceReturnDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) adminId!: string;
  @ApiProperty({ enum: ['RETURNED'] }) decision!: 'RETURNED';
  @ApiProperty() reason!: string;
  @ApiProperty({ type: String, format: 'date-time' }) decidedAt!: Date;
}

export class AttendanceHistoryItemDto {
 @ApiPropertyOptional() details?:unknown;
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() revision!: number;
  @ApiProperty({ enum: AttendanceOutcome }) outcome!: AttendanceOutcome;
  @ApiProperty({ enum: ['ORIGINAL', 'REAFFIRMATION'] }) submissionKind!:
    | 'ORIGINAL'
    | 'REAFFIRMATION';
  @ApiProperty({ format: 'uuid' }) submittedById!: string;
  @ApiProperty({ type: String, format: 'date-time' }) submittedAt!: Date;
  @ApiProperty({ type: AttendanceReturnDto, nullable: true })
  reviewDecision!: AttendanceReturnDto | null;
  @ApiProperty({ type: () => AttendanceVerificationView, nullable: true })
  verification!: AttendanceVerificationView | null;
}

export class AttendanceHistoryDto {
  @ApiProperty({ format: 'uuid' }) bookingId!: string;
  @ApiProperty({ type: [AttendanceHistoryItemDto] })
  items!: AttendanceHistoryItemDto[];
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) nextCursor!:
    | string
    | null;
}

class ServedAttributionDto {
  @ApiProperty({ format: 'uuid' }) coachId!: string;
  @ApiProperty() coachDisplayName!: string;
  @ApiProperty({ type: String, format: 'date-time' }) startsAt!: Date;
  @ApiProperty({ format: 'uuid' }) sessionTypeId!: string;
  @ApiProperty() sessionTypeName!: string;
}

class AttendanceSessionDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) sessionTypeId!: string;
  @ApiProperty() sessionTypeName!: string;
  @ApiProperty({ type: EligibleCoachDto }) coach!: EligibleCoachDto;
  @ApiProperty({ type: String, format: 'date-time' }) startsAt!: Date;
  @ApiProperty({ type: String, format: 'date-time' }) endsAt!: Date;
  @ApiProperty() revision!: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  cancelledAt!: Date | null;
  @ApiProperty({ type: ServedAttributionDto, nullable: true })
  served!: ServedAttributionDto | null;
}

class AttendanceItemDto {
  @ApiProperty({ format: 'uuid' }) bookingId!: string;
  @ApiProperty() clientDisplayName!: string;
  @ApiProperty({ enum: [BookingStatus.CONFIRMED, BookingStatus.CANCELLED] })
  bookingStatus!:
    | typeof BookingStatus.CONFIRMED
    | typeof BookingStatus.CANCELLED;
  @ApiProperty() revision!: number;
  @ApiProperty({ enum: AttendanceOutcome, nullable: true })
  outcome!: AttendanceOutcome | null;
  @ApiProperty({
    enum: ['UNSUBMITTED', 'PENDING_REVIEW', 'RETURNED', 'VERIFIED'],
  })
  reviewStatus!: 'UNSUBMITTED' | 'PENDING_REVIEW' | 'RETURNED' | 'VERIFIED';
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  submittedAt!: Date | null;
}

export class AttendanceDetailDto {
 @ApiProperty({format:"date-time"}) submissionDeadline!:Date;
 @ApiProperty() submissionOverdue!:boolean;
 @ApiProperty({enum:["ABP-v1"]}) attendancePolicy!:string;
  @ApiProperty({ type: AttendanceSessionDto }) session!: AttendanceSessionDto;
  @ApiProperty({ type: String, format: 'date-time' }) serverTime!: Date;
  @ApiProperty() submissionEnabled!: boolean;
  @ApiProperty() returnEnabled!: boolean;
  @ApiProperty() verificationEnabled!: boolean;
  @ApiProperty({ type: [AttendanceItemDto] }) items!: AttendanceItemDto[];
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) nextCursor!:
    | string
    | null;
}

export class VerifyAttendanceDto extends AttendanceRevisionCommandDto {
 @ValidateIf((_,v)=>v!==undefined) @IsString() @MaxLength(1000) exceptionReason?:string;
 @ValidateIf((_,v)=>v!==undefined) @IsString() @MaxLength(1000) overrideReason?:string;
 @ValidateIf((_,v)=>v!==undefined) @IsIn(['CHARGE_ONE','NO_CHARGE']) treatment?:'CHARGE_ONE'|'NO_CHARGE';
 @ValidateIf((_,v)=>v!==undefined) @IsBoolean() selfVerification?:boolean;
 @ValidateIf((_,v)=>v!==undefined) @IsString() @MaxLength(1000) selfReason?:string;
  @ApiProperty({ format: 'uuid' }) @IsUUID() membershipId!: string;
}
export class AttendanceQueueQuery extends AttendanceQuery {
  @ApiPropertyOptional({ enum: ['PENDING_REVIEW', 'RETURNED', 'VERIFIED'] })
  @ValidateIf((_, v) => v !== undefined)
  @IsIn(['PENDING_REVIEW', 'RETURNED', 'VERIFIED'])
  status?: string;
  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  clientId?: string;
  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  coachId?: string;
  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  membershipId?: string;
  @ApiPropertyOptional({ format: 'date-time' })
  @ValidateIf((_, v) => v !== undefined)
  @IsISO8601({ strict: true })
  from?: string;
  @ApiPropertyOptional({ format: 'date-time' })
  @ValidateIf((_, v) => v !== undefined)
  @IsISO8601({ strict: true })
  until?: string;
}
export class AttendanceVerificationView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) adminId!: string;
  @ApiProperty({ format: 'date-time' }) verifiedAt!: Date;
  @ApiProperty({ format: 'uuid' }) membershipId!: string;
  @ApiProperty() policyRef!: string;
}
export class AttendanceQueueItemDto {
  @ApiProperty({ format: 'uuid' }) bookingId!: string;
  @ApiProperty({ format: 'uuid' }) clientId!: string;
  @ApiProperty() clientDisplayName!: string;
  @ApiProperty({ format: 'uuid' }) membershipId!: string;
  @ApiProperty({ format: 'uuid' }) sessionId!: string;
  @ApiProperty() sessionTypeName!: string;
  @ApiProperty({ format: 'uuid' }) coachId!: string;
  @ApiProperty() coachDisplayName!: string;
  @ApiProperty({ format: 'date-time' }) startsAt!: Date;
  @ApiProperty() scheduleRevision!: number;
  @ApiProperty() revision!: number;
  @ApiProperty({ enum: AttendanceOutcome }) outcome!: AttendanceOutcome;
  @ApiProperty({ format: 'date-time' }) submittedAt!: Date;
  @ApiProperty({ enum: ['PENDING_REVIEW', 'RETURNED', 'VERIFIED'] })
  reviewStatus!: string;
  @ApiProperty({ type: AttendanceReturnDto, nullable: true })
  reviewDecision!: AttendanceReturnDto | null;
  @ApiProperty({ type: AttendanceVerificationView, nullable: true })
  verification!: AttendanceVerificationView | null;
  @ApiProperty({ type: Number, nullable: true }) balance!: number | null;
  @ApiProperty({ type: String, nullable: true }) ineligibleReason!:
    | string
    | null;
}
export class AttendanceQueuePageDto {
  @ApiProperty({ type: [AttendanceQueueItemDto] })
  items!: AttendanceQueueItemDto[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
  @ApiProperty() verificationEnabled!: boolean;
  @ApiProperty({ format: 'date-time' }) serverTime!: Date;
}
