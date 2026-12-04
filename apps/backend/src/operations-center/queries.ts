import { Prisma } from "@prisma/client";
export function memberStates(today: string) {
  return Prisma.sql`SELECT m.*,CASE WHEN terminated_at IS NOT NULL THEN 'TERMINATED' WHEN status::text<>'ACTIVE' OR valid_from IS NULL OR valid_through IS NULL THEN 'PENDING_ACTIVATION' WHEN ${today}::date>COALESCE(effective_valid_through,valid_through) THEN 'EXPIRED' WHEN ${today}::date<valid_from THEN 'SCHEDULED' WHEN suspended_from IS NOT NULL AND ${today}::date>=suspended_from AND(resume_on IS NULL OR ${today}::date<resume_on) THEN 'SUSPENDED' ELSE 'ACTIVE' END AS effective_status FROM membership m`;
}
export function queueCte(today: string) {
  return Prisma.sql`WITH members AS(${memberStates(today)}),latest AS(SELECT DISTINCT ON(booking_id) * FROM attendance_revision ORDER BY booking_id,revision DESC),queues(kind,id,client_id,label,status,amount,starts_at,source_session_id)AS(
 SELECT 'BOOKING_REVIEW',b.id,b.client_id,c.display_name,b.status::text,NULL::numeric,s.starts_at,s.id FROM booking b JOIN scheduled_session s ON s.id=b.scheduled_session_id JOIN client_profile c ON c.user_id=b.client_id WHERE b.status::text='PENDING' AND s.cancelled_at IS NULL
 UNION ALL SELECT 'BOOKING_CHANGE',r.id,r.client_id,c.display_name,r.kind,NULL::numeric,s.starts_at,s.id FROM booking_change_request r JOIN booking b ON b.id=r.booking_id JOIN scheduled_session s ON s.id=b.scheduled_session_id JOIN client_profile c ON c.user_id=r.client_id WHERE NOT EXISTS(SELECT 1 FROM booking_change_decision d WHERE d.request_id=r.id)
 UNION ALL SELECT CASE WHEN d.id IS NULL THEN 'ATTENDANCE_REVIEW' ELSE 'ATTENDANCE_RETURNED' END,b.id,b.client_id,c.display_name,CASE WHEN d.id IS NULL THEN 'PENDING_REVIEW' ELSE 'RETURNED' END,NULL::numeric,s.starts_at,s.id FROM latest a JOIN booking b ON b.id=a.booking_id JOIN scheduled_session s ON s.id=b.scheduled_session_id JOIN client_profile c ON c.user_id=b.client_id LEFT JOIN attendance_review_decision d ON d.revision_id=a.id WHERE b.status::text IN ('CONFIRMED','CANCELLED') AND NOT EXISTS(SELECT 1 FROM attendance_verification v WHERE v.revision_id=a.id)
 UNION ALL SELECT CASE WHEN m.effective_status='EXPIRED' THEN 'MEMBERSHIP_EXPIRED' ELSE 'MEMBERSHIP_SUSPENDED' END,m.id,p.client_id,c.display_name,m.effective_status,NULL::numeric,NULL::timestamptz,NULL::uuid FROM members m JOIN purchase p ON p.id=m.purchase_id JOIN client_profile c ON c.user_id=p.client_id WHERE m.effective_status IN ('EXPIRED','SUSPENDED')
 UNION ALL SELECT 'PAYMENT_REVIEW',p.id,p.client_id,c.display_name,'UNVERIFIED',p.amount,p.received_at,NULL::uuid FROM payment p JOIN client_profile c ON c.user_id=p.client_id WHERE p.status::text='UNVERIFIED'
 UNION ALL SELECT 'UNAPPLIED_FUNDS',p.id,p.client_id,c.display_name,'AUTHORIZED',p.available_amount,NULL::timestamptz,NULL::uuid FROM payment_position p JOIN client_profile c ON c.user_id=p.client_id WHERE p.authorized AND p.available_amount>0
 UNION ALL SELECT 'INSTALLMENT_OVERDUE',i.id,p.client_id,c.display_name,'OVERDUE',i.outstanding_amount,NULL::timestamptz,NULL::uuid FROM installment_position i JOIN purchase p ON p.id=i.purchase_id JOIN client_profile c ON c.user_id=p.client_id WHERE i.outstanding_amount>0 AND i.effective_due_on<${today}::date
 UNION ALL SELECT 'REFUND_REVIEW',r.id,r.client_id,c.display_name,'REQUESTED',r.requested_amount,NULL::timestamptz,NULL::uuid FROM refund_case r JOIN client_profile c ON c.user_id=r.client_id WHERE NOT EXISTS(SELECT 1 FROM refund_decision d WHERE d.refund_id=r.id)
 UNION ALL SELECT 'REFUND_UNCERTAIN',r.id,r.client_id,c.display_name,'UNCERTAIN',h.amount,NULL::timestamptz,NULL::uuid FROM refund_case r JOIN refund_hold h ON h.id=r.id JOIN client_profile c ON c.user_id=r.client_id WHERE EXISTS(SELECT 1 FROM refund_resolution x WHERE x.refund_id=r.id AND x.state='UNCERTAIN')
 UNION ALL SELECT 'FINANCIAL_CORRECTION',r.id,r.client_id,c.display_name,r.kind,r.amount,NULL::timestamptz,NULL::uuid FROM financial_correction r JOIN client_profile c ON c.user_id=r.client_id WHERE NOT EXISTS(SELECT 1 FROM correction_decision d WHERE d.correction_id=r.id)
 UNION ALL SELECT CASE WHEN o.state='FAILED' THEN 'NOTIFICATION_FAILED' ELSE 'NOTIFICATION_PAUSED' END,o.id,NULL::uuid,o.category,o.state,NULL::numeric,o.created_at,NULL::uuid FROM notification_outbox o WHERE o.state IN ('FAILED','PAUSED')
)`;
}
export const operationalAuditActions = [
  "ATTENDANCE_POLICY_EVENT",
  "MEMBERSHIP_ACTIVATED",
  "MEMBERSHIP_LIFECYCLE_CHANGED",
  "BOOKING_CREATED",
  "BOOKING_APPROVED",
  "BOOKING_CANCELLED",
  "BOOKING_REJECTED",
  "BOOKING_CHANGE_REQUESTED",
  "BOOKING_CHANGE_DECIDED",
  "ATTENDANCE_SUBMITTED",
  "ATTENDANCE_RETURNED",
  "ATTENDANCE_REAFFIRMED",
  "ATTENDANCE_VERIFIED",
  "ENTITLEMENT_ADJUSTED",
  "INSTALLMENT_SCHEDULE_CREATED",
  "INSTALLMENT_DUE_REVISED",
  "PAYMENT_RECORDED",
  "PAYMENT_VERIFIED",
  "PAYMENT_AUTHORIZED",
  "PAYMENT_ALLOCATED",
  "FINANCE_POSTED",
  "CORRECTION_REQUESTED",
  "CORRECTION_INITIATED",
  "CORRECTION_DECIDED",
  "REFUND_REQUESTED",
  "REFUND_DECIDED",
  "REFUND_EXECUTION_CLAIMED",
  "REFUND_RESOLVED",
  "SCHEDULED_SESSION_CREATED",
  "SCHEDULED_SESSION_EDITED",
  "SCHEDULED_SESSION_CANCELLED",
  "NOTIFICATION_REPLAYED",
  "NOTIFICATION_DISMISSED",
  "REPORT_EXPORTED",
];
