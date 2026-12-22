-- Allow a Coach cancelling their own assigned session to close superseded open booking change requests.
CREATE OR REPLACE FUNCTION booking_change_decision_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE r record; b record;
BEGIN
 SELECT * INTO r FROM public.booking_change_request WHERE id=NEW.request_id;
 IF NOT EXISTS(
   SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND account_state::text='ACTIVE' AND (
     public.studio_actor_can(NEW.actor_id,'booking.cancel.decide')
     OR public.studio_actor_can(NEW.actor_id,'booking.approve')
     OR (
       NEW.decision='REJECTED'
       AND (
         (public.studio_actor_can(NEW.actor_id,'schedule.manage') AND EXISTS(
           SELECT 1 FROM public.booking source_booking
           JOIN public.scheduled_session ss ON ss.id=source_booking.scheduled_session_id
           WHERE source_booking.id=r.booking_id
             AND (ss.cancelled_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.scheduled_session target WHERE target.id=r.target_session_id AND target.cancelled_at IS NOT NULL))
         ))
         OR (role::text='COACH' AND EXISTS(
           SELECT 1 FROM public.booking source_booking
           JOIN public.scheduled_session ss ON ss.id=source_booking.scheduled_session_id
           WHERE source_booking.id=r.booking_id
             AND ((ss.coach_id=NEW.actor_id AND ss.cancelled_at IS NOT NULL) OR EXISTS(SELECT 1 FROM public.scheduled_session target WHERE target.id=r.target_session_id AND target.coach_id=NEW.actor_id AND target.cancelled_at IS NOT NULL))
         ))
       )
     )
     OR (id=r.client_id AND r.kind='CANCEL' AND r.policy_snapshot->'policy'->>'clientCancellation'='DIRECT')
   )
 ) OR NOT EXISTS(
   SELECT 1 FROM public.audit_log WHERE id=NEW.audit_id AND actor_id=NEW.actor_id AND action::text='BOOKING_CHANGE_DECIDED' AND target_id=r.id
 ) THEN RAISE EXCEPTION 'Admin decision source required'; END IF;
 IF NEW.decision='APPROVED' THEN
  SELECT * INTO b FROM public.booking WHERE id=r.booking_id;
  IF b.status::text<>'CANCELLED' THEN RAISE EXCEPTION 'Decision must atomically cancel original'; END IF;
  IF r.kind='RESCHEDULE' THEN
   IF NOT EXISTS(SELECT 1 FROM public.booking n WHERE n.id=NEW.replacement_booking_id AND n.client_id=r.client_id AND n.membership_id=b.membership_id AND n.scheduled_session_id=r.target_session_id AND n.status::text='CONFIRMED') THEN RAISE EXCEPTION 'Exact confirmed replacement required'; END IF;
  ELSIF NEW.replacement_booking_id IS NOT NULL THEN RAISE EXCEPTION 'Cancellation has no replacement'; END IF;
 END IF;
 RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.studio_schema_readiness()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT jsonb_build_object(
 'expectedMigration', '20261223000000_coach_cancel_own_decision_guard',
 'expectedApplied', EXISTS(
   SELECT 1 FROM public._prisma_migrations
   WHERE migration_name = '20261223000000_coach_cancel_own_decision_guard'
     AND finished_at IS NOT NULL AND rolled_back_at IS NULL
 ),
 'unfinishedMigrations', (
   SELECT count(*)::text FROM public._prisma_migrations
   WHERE finished_at IS NULL AND rolled_back_at IS NULL
 ),
 'requiredTablesPresent',to_regclass('public.account_deletion_request') IS NOT NULL AND to_regclass('public.account_deletion_acknowledgement') IS NOT NULL AND to_regclass('commission_private.distribution') IS NOT NULL AND to_regclass('commission_private.payment_reversal') IS NOT NULL AND EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.staff_grant'::regclass AND attname='approved_at' AND NOT attisdropped) AND
   (SELECT count(*)=2 FROM pg_attribute WHERE attrelid='public.session_type'::regclass AND attname IN ('description','revision') AND NOT attisdropped) AND
   to_regclass('public.attendance_dispute') IS NOT NULL AND to_regclass('public.attendance_evidence') IS NOT NULL AND to_regclass('public.attendance_policy_event') IS NOT NULL AND to_regclass('public.attendance_batch') IS NOT NULL AND to_regclass('public.attendance_policy_version') IS NOT NULL AND to_regclass('public.notification_outbox') IS NOT NULL
   AND to_regclass('public.booking_change_decision') IS NOT NULL
   AND to_regclass('public.operational_export') IS NOT NULL
   AND to_regclass('public.onboarding_challenge') IS NOT NULL
   AND to_regclass('public.auth_session') IS NOT NULL
   AND to_regclass('public.auth_token') IS NOT NULL
   AND to_regclass('public.idempotency_key') IS NOT NULL
 )
$$;
REVOKE ALL ON FUNCTION public.studio_schema_readiness() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_schema_readiness() TO studio_api;
