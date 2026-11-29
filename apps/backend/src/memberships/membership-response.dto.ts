import { ApiProperty } from '@nestjs/swagger';
export class MembershipView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) purchaseId!: string;
  @ApiProperty({ format: 'uuid' }) clientId!: string;
  @ApiProperty() clientName!: string;
  @ApiProperty({ type: String, nullable: true }) packageName!: string | null;
  @ApiProperty({
    enum: [
      'PENDING_ACTIVATION',
      'SCHEDULED',
      'ACTIVE',
      'SUSPENDED',
      'EXPIRED',
      'TERMINATED',
    ],
  })
  status!: string;
  @ApiProperty({ minimum: 0 }) revision!: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  activatedAt!: string | null;
  @ApiProperty({ type: String, format: 'date', nullable: true }) validFrom!:
    | string
    | null;
  @ApiProperty({ type: String, format: 'date', nullable: true })
  originalValidThrough!: string | null;
  @ApiProperty({ type: String, format: 'date', nullable: true })
  effectiveValidThrough!: string | null;
  @ApiProperty({ type: String, format: 'date', nullable: true })
  suspendedFrom!: string | null;
  @ApiProperty({ type: String, format: 'date', nullable: true }) resumeOn!:
    | string
    | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  terminatedAt!: string | null;
  @ApiProperty({ type: Number, nullable: true }) initialSessionAllowance!:
    | number
    | null;
}
export class MembershipPageView {
  @ApiProperty({ type: [MembershipView] }) items!: MembershipView[];
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) nextCursor!:
    | string
    | null;
}
export class MembershipHistoryView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() revision!: number;
  @ApiProperty({ enum: ['EXTEND', 'SUSPEND', 'RESUME', 'TERMINATE'] })
  kind!: string;
  @ApiProperty({ format: 'uuid' }) actorId!: string;
  @ApiProperty() reason!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: Date;
  @ApiProperty({ type: MembershipView }) result!: MembershipView;
}
export class ConfirmedMembershipBookingView {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) scheduledSessionId!: string;
  @ApiProperty({ format: 'date-time' }) startsAt!: Date;
  @ApiProperty({ format: 'date-time' }) endsAt!: Date;
  @ApiProperty() sessionTypeName!: string;
}
export class ConfirmedMembershipBookingsView {
  @ApiProperty({ type: [ConfirmedMembershipBookingView] })
  items!: ConfirmedMembershipBookingView[];
  @ApiProperty() total!: number;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) nextCursor!:
    | string
    | null;
}
export class MembershipDetailView {
  @ApiProperty({ type: ConfirmedMembershipBookingsView })
  confirmedBookings!: ConfirmedMembershipBookingsView;
  @ApiProperty({ type: MembershipView }) membership!: MembershipView;
  @ApiProperty({ type: [MembershipHistoryView] })
  history!: MembershipHistoryView[];
}
export class MembershipChangeView {
  @ApiProperty({ format: 'uuid' }) eventId!: string;
  @ApiProperty() revision!: number;
  @ApiProperty({ enum: ['EXTEND', 'SUSPEND', 'RESUME', 'TERMINATE'] })
  kind!: string;
  @ApiProperty({ type: MembershipView }) membership!: MembershipView;
}
