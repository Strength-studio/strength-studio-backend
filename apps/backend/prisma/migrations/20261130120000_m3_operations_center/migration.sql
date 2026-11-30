BEGIN;
ALTER TYPE audit_action ADD VALUE 'REPORT_EXPORTED';
ALTER TYPE audit_target ADD VALUE 'OPERATIONAL_EXPORT';
CREATE TABLE operational_export (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 kind varchar(12) NOT NULL CHECK(kind IN ('QUEUES','REPORT','AUDIT')),
 content jsonb NOT NULL CHECK(jsonb_typeof(content)='object' AND octet_length(content::text)<=1048576),
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX operational_export_actor ON operational_export(actor_id,id);
CREATE FUNCTION guard_operational_export() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND role::text='ADMIN' AND account_state::text='ACTIVE') OR
 NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=NEW.audit_id AND actor_id=NEW.actor_id AND action::text='REPORT_EXPORTED' AND target_type::text='OPERATIONAL_EXPORT' AND target_id=NEW.id) THEN RAISE EXCEPTION 'Export requires exact Admin audit'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_operational_export BEFORE INSERT ON operational_export FOR EACH ROW EXECUTE FUNCTION guard_operational_export();
CREATE FUNCTION studio_schema_readiness() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object(
 'expectedMigration','20261130120000_m3_operations_center',
 'expectedApplied',EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261130120000_m3_operations_center' AND finished_at IS NOT NULL AND rolled_back_at IS NULL),
 'unfinishedMigrations',(SELECT count(*)::text FROM public._prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL),
 'requiredTablesPresent',to_regclass('public.notification_outbox') IS NOT NULL AND to_regclass('public.booking_change_decision') IS NOT NULL AND to_regclass('public.operational_export') IS NOT NULL)
$$;
REVOKE ALL ON operational_export FROM PUBLIC,studio_api,studio_reporting,studio_worker;
GRANT SELECT,INSERT ON operational_export TO studio_api;
REVOKE ALL ON FUNCTION guard_operational_export(),studio_schema_readiness() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION studio_schema_readiness() TO studio_api;
COMMIT;
