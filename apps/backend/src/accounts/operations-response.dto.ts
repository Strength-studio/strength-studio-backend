import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
export class PublicRegistrationPolicyView {
  @ApiProperty() registrationEnabled!: boolean;
}
export class RegistrationPolicyView extends PublicRegistrationPolicyView {
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) policyId!:
    | string
    | null;
}
export class TeamMemberView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'email' }) email!: string;
  @ApiProperty({ enum: ['STAFF', 'COACH'] }) role!: string;
  @ApiProperty({
    enum: ['INVITED', 'PENDING_VERIFICATION', 'ACTIVE', 'DISABLED'],
  })
  accountState!: string;
  @ApiProperty() emailVerified!: boolean;
  @ApiProperty({ type: String, nullable: true }) displayName!: string | null;
  @ApiProperty({
    type: [String],
    description:
      'Effective explicit delegated actions only; no implicit Staff authority.',
  })
  permissions!: string[];
}
export class TeamPageView {
  @ApiProperty({ type: [TeamMemberView] }) items!: TeamMemberView[];
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) nextCursor!:
    | string
    | null;
}
export class NamedProfileView {
  @ApiProperty() displayName!: string;
}
export class CoachAssignmentView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) clientId!: string;
  @ApiProperty({ type: NamedProfileView }) client!: NamedProfileView;
  @ApiProperty({ format: 'date-time' }) assignedAt!: Date;
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Admin-only assignment history field.',
  })
  coachId?: string;
  @ApiPropertyOptional({ type: NamedProfileView }) coach?: NamedProfileView;
  @ApiPropertyOptional({ format: 'uuid' }) assignedBy?: string;
  @ApiPropertyOptional() reason?: string;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'date-time' })
  endedAt?: Date | null;
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  endedBy?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true }) endReason?:
    | string
    | null;
}
export class CoachAssignmentPageView {
  @ApiProperty({ type: [CoachAssignmentView] }) items!: CoachAssignmentView[];
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) nextCursor!:
    | string
    | null;
}
export class TeamHistoryEventView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() action!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) actorId!:
    | string
    | null;
  @ApiProperty({ format: 'date-time' }) createdAt!: Date;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty({
    type: Object,
    description: 'Redacted operational evidence; no proof or credentials.',
  })
  redactedDetails!: object;
}
export class TeamHistoryPageView {
  @ApiProperty({ type: [TeamHistoryEventView] }) items!: TeamHistoryEventView[];
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) nextCursor!:
    | string
    | null;
}
