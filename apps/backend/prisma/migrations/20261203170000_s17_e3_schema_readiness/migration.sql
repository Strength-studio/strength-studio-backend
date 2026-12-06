-- RE-E-I03: Report the actual candidate schema instead of the retired M3 marker.
-- A new migration preserves already-applied history and existing runtime grants.
BEGIN;
CREATE OR REPLACE FUNCTION public.studio_schema_readiness()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT jsonb_build_object(
 'expectedMigration', '20261203170000_s17_e3_schema_readiness',
 'expectedApplied', EXISTS(
   SELECT 1 FROM public._prisma_migrations
   WHERE migration_name = '20261203170000_s17_e3_schema_readiness'
     AND finished_at IS NOT NULL AND rolled_back_at IS NULL
 ),
 'unfinishedMigrations', (
   SELECT count(*)::text FROM public._prisma_migrations
   WHERE finished_at IS NULL AND rolled_back_at IS NULL
 ),
 'requiredTablesPresent',
   to_regclass('public.notification_outbox') IS NOT NULL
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
COMMIT;
