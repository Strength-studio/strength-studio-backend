-- A request and Admin receipt acknowledgement never delete, anonymize or cancel any business record.
CREATE TABLE public.account_deletion_request(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),user_id uuid NOT NULL UNIQUE REFERENCES public.app_user(id) ON DELETE RESTRICT,audit_id uuid NOT NULL UNIQUE REFERENCES public.audit_log(id) ON DELETE RESTRICT);
CREATE INDEX account_deletion_request_created_at_id_idx ON public.account_deletion_request(created_at DESC,id DESC);
CREATE TABLE public.account_deletion_acknowledgement(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),request_id uuid NOT NULL UNIQUE REFERENCES public.account_deletion_request(id) ON DELETE RESTRICT,actor_id uuid NOT NULL REFERENCES public.app_user(id) ON DELETE RESTRICT,audit_id uuid NOT NULL UNIQUE REFERENCES public.audit_log(id) ON DELETE RESTRICT,reason varchar(500) NOT NULL CHECK(length(btrim(reason))>0));
CREATE INDEX account_deletion_acknowledgement_actor_id_idx ON public.account_deletion_acknowledgement(actor_id);
CREATE FUNCTION public.guard_account_deletion_request() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Account request history is append-only' USING ERRCODE='23514'; END IF;
 IF TG_TABLE_NAME='account_deletion_request' THEN
  IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.user_id AND role::text IN ('CLIENT','COACH') AND account_state::text='ACTIVE' AND email_verified_at IS NOT NULL) OR NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=NEW.audit_id AND actor_id=NEW.user_id AND action::text='ACCOUNT_DELETION_REQUESTED' AND target_type::text='ACCOUNT_DELETION_REQUEST' AND target_id=NEW.id) THEN RAISE EXCEPTION 'Authenticated own account request required' USING ERRCODE='23514'; END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND role::text='ADMIN' AND account_state::text='ACTIVE' AND email_verified_at IS NOT NULL) OR NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=NEW.audit_id AND actor_id=NEW.actor_id AND action::text='ACCOUNT_DELETION_ACKNOWLEDGED' AND target_type::text='ACCOUNT_DELETION_REQUEST' AND target_id=NEW.request_id AND reason=NEW.reason) THEN RAISE EXCEPTION 'Reasoned Admin receipt acknowledgement required' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_account_deletion_request() FROM PUBLIC;
CREATE TRIGGER account_deletion_request_guard BEFORE INSERT OR UPDATE OR DELETE ON public.account_deletion_request FOR EACH ROW EXECUTE FUNCTION public.guard_account_deletion_request();
CREATE TRIGGER account_deletion_acknowledgement_guard BEFORE INSERT OR UPDATE OR DELETE ON public.account_deletion_acknowledgement FOR EACH ROW EXECUTE FUNCTION public.guard_account_deletion_request();
REVOKE ALL ON public.account_deletion_request,public.account_deletion_acknowledgement FROM PUBLIC,studio_api,studio_worker,studio_reporting;
GRANT SELECT,INSERT ON public.account_deletion_request,public.account_deletion_acknowledgement TO studio_api;
CREATE OR REPLACE FUNCTION public.studio_schema_readiness()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT jsonb_build_object(
 'expectedMigration', '20261205131000_account_deletion_requests',
 'expectedApplied', EXISTS(
   SELECT 1 FROM public._prisma_migrations
   WHERE migration_name = '20261205131000_account_deletion_requests'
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
