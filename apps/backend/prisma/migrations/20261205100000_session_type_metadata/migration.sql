-- Additive metadata and optimistic editing; historical identifiers/modes and attendance policy snapshots remain unchanged.
ALTER TABLE public.session_type ADD COLUMN description varchar(2000) NOT NULL DEFAULT '';
ALTER TABLE public.session_type ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK (revision > 0);
CREATE FUNCTION public.guard_session_type_metadata() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.revision<>1 THEN RAISE EXCEPTION 'Session type starts at revision one' USING ERRCODE='23514'; END IF;
 ELSE
  IF OLD.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Archived session type is immutable' USING ERRCODE='23514'; END IF;
  IF NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Session type revision must advance once' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_session_type_metadata() FROM PUBLIC;
CREATE TRIGGER session_type_metadata_guard BEFORE INSERT OR UPDATE OF name,description,revision ON public.session_type
 FOR EACH ROW EXECUTE FUNCTION public.guard_session_type_metadata();
GRANT UPDATE(name,description,revision) ON public.session_type TO studio_api;
CREATE OR REPLACE FUNCTION public.studio_schema_readiness()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT jsonb_build_object(
 'expectedMigration', '20261205100000_session_type_metadata',
 'expectedApplied', EXISTS(
   SELECT 1 FROM public._prisma_migrations
   WHERE migration_name = '20261205100000_session_type_metadata'
     AND finished_at IS NOT NULL AND rolled_back_at IS NULL
 ),
 'unfinishedMigrations', (
   SELECT count(*)::text FROM public._prisma_migrations
   WHERE finished_at IS NULL AND rolled_back_at IS NULL
 ),
 'requiredTablesPresent',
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
