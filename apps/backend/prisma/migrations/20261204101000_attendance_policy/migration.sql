BEGIN;
-- DropIndex
ALTER TABLE attendance_verification DROP CONSTRAINT attendance_verification_booking_id_key;

-- AlterTable
ALTER TABLE "booking" ADD COLUMN     "current_verification_id" UUID;

-- AlterTable
ALTER TABLE "session_attendance" ADD COLUMN     "served_ends_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "attendance_revision" ADD COLUMN     "correction_of_verification_id" UUID,
ADD COLUMN     "details" JSONB;

-- AlterTable
ALTER TABLE "attendance_verification" ADD COLUMN     "debit_units" INTEGER,
ADD COLUMN     "details" JSONB;

-- AlterTable
ALTER TABLE "notification_preference" ADD COLUMN     "in_app_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "push_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sms_enabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "attendance_policy_version" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_id" UUID NOT NULL,
    "audit_id" UUID NOT NULL,
    "policy" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "attendance_policy_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_policy_event" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_id" UUID,
    "revision_id" UUID,
    "dispute_id" UUID,
    "actor_id" UUID,
    "audit_id" UUID NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "data" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "attendance_policy_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_dispute" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_id" UUID NOT NULL,
    "verification_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "reason" VARCHAR(40) NOT NULL,
    "explanation" VARCHAR(2000) NOT NULL,
    "late_exception_reason" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "due_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_dispute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_evidence" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "dispute_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "audit_id" UUID NOT NULL,
    "content_hash" VARCHAR(64) NOT NULL,
    "media_type" VARCHAR(40) NOT NULL,
    "bytes" INTEGER NOT NULL,
    "content" BYTEA NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "attendance_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_batch" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "actor_id" UUID NOT NULL,
    "audit_id" UUID NOT NULL,
    "selections" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_batch_result" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "batch_id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "result" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "attendance_batch_result_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_reminder" (
    "key" VARCHAR(180) NOT NULL,
    "audit_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "attendance_reminder_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "attendance_policy_version_audit_id_key" ON "attendance_policy_version"("audit_id");

-- CreateIndex
CREATE INDEX "attendance_policy_version_actor_id_idx" ON "attendance_policy_version"("actor_id");

-- CreateIndex
CREATE INDEX "attendance_policy_version_created_at_id_idx" ON "attendance_policy_version"("created_at" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "attendance_policy_event_audit_id_key" ON "attendance_policy_event"("audit_id");

-- CreateIndex
CREATE INDEX "attendance_policy_event_booking_id_created_at_id_idx" ON "attendance_policy_event"("booking_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "attendance_policy_event_revision_id_idx" ON "attendance_policy_event"("revision_id");

-- CreateIndex
CREATE INDEX "attendance_policy_event_dispute_id_created_at_id_idx" ON "attendance_policy_event"("dispute_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "attendance_policy_event_actor_id_idx" ON "attendance_policy_event"("actor_id");

-- CreateIndex
CREATE INDEX "attendance_dispute_booking_id_created_at_id_idx" ON "attendance_dispute"("booking_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "attendance_dispute_verification_id_idx" ON "attendance_dispute"("verification_id");

-- CreateIndex
CREATE INDEX "attendance_dispute_client_id_created_at_id_idx" ON "attendance_dispute"("client_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_evidence_audit_id_key" ON "attendance_evidence"("audit_id");

-- CreateIndex
CREATE INDEX "attendance_evidence_dispute_id_idx" ON "attendance_evidence"("dispute_id");

-- CreateIndex
CREATE INDEX "attendance_evidence_actor_id_idx" ON "attendance_evidence"("actor_id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_batch_audit_id_key" ON "attendance_batch"("audit_id");

-- CreateIndex
CREATE INDEX "attendance_batch_actor_id_idx" ON "attendance_batch"("actor_id");

-- CreateIndex
CREATE INDEX "attendance_batch_result_booking_id_idx" ON "attendance_batch_result"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_batch_result_batch_id_booking_id_key" ON "attendance_batch_result"("batch_id", "booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_reminder_audit_id_key" ON "attendance_reminder"("audit_id");

-- CreateIndex
CREATE UNIQUE INDEX "booking_current_verification_id_key" ON "booking"("current_verification_id");

-- CreateIndex
CREATE INDEX "attendance_revision_correction_of_verification_id_idx" ON "attendance_revision"("correction_of_verification_id");

-- CreateIndex
CREATE INDEX "attendance_verification_booking_id_idx" ON "attendance_verification"("booking_id");

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_current_verification_id_fkey" FOREIGN KEY ("current_verification_id") REFERENCES "attendance_verification"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;


-- Preserve prior verifications while maintaining the current projection without granting runtime pointer writes.
UPDATE booking b SET current_verification_id=v.id FROM attendance_verification v WHERE v.booking_id=b.id;
UPDATE session_attendance a SET served_ends_at=s.ends_at FROM scheduled_session s WHERE s.id=a.scheduled_session_id;
ALTER TABLE attendance_verification DROP CONSTRAINT attendance_verification_policy_ref_check;
ALTER TABLE attendance_verification ADD CHECK (policy_ref IN ('M23-S5-ATTENDED-v1','ABP-v1'));
ALTER TABLE attendance_verification ADD CHECK ((policy_ref='ABP-v1' AND details IS NOT NULL AND debit_units BETWEEN -1 AND 1) OR (policy_ref='M23-S5-ATTENDED-v1' AND debit_units IS NULL));
ALTER TABLE attendance_verification ADD CONSTRAINT attendance_verification_id_booking_key UNIQUE(id,booking_id);
ALTER TABLE booking ADD CONSTRAINT booking_current_verification_booking_fkey FOREIGN KEY(current_verification_id,id) REFERENCES attendance_verification(id,booking_id) ON DELETE RESTRICT;
ALTER TABLE attendance_revision ADD FOREIGN KEY(correction_of_verification_id,booking_id) REFERENCES attendance_verification(id,booking_id) ON DELETE RESTRICT;
ALTER TABLE attendance_policy_version ADD FOREIGN KEY(actor_id) REFERENCES app_user(id) ON DELETE RESTRICT;
ALTER TABLE attendance_policy_version ADD FOREIGN KEY(audit_id) REFERENCES audit_log(id) ON DELETE RESTRICT;
ALTER TABLE attendance_policy_event ADD FOREIGN KEY(booking_id) REFERENCES booking(id) ON DELETE RESTRICT;
ALTER TABLE attendance_policy_event ADD FOREIGN KEY(revision_id) REFERENCES attendance_revision(id) ON DELETE RESTRICT;
ALTER TABLE attendance_policy_event ADD FOREIGN KEY(dispute_id) REFERENCES attendance_dispute(id) ON DELETE RESTRICT;
ALTER TABLE attendance_policy_event ADD FOREIGN KEY(actor_id) REFERENCES app_user(id) ON DELETE RESTRICT;
ALTER TABLE attendance_policy_event ADD FOREIGN KEY(audit_id) REFERENCES audit_log(id) ON DELETE RESTRICT;
ALTER TABLE attendance_dispute ADD FOREIGN KEY(booking_id) REFERENCES booking(id) ON DELETE RESTRICT;
ALTER TABLE attendance_dispute ADD FOREIGN KEY(verification_id) REFERENCES attendance_verification(id) ON DELETE RESTRICT;
ALTER TABLE attendance_dispute ADD FOREIGN KEY(client_id) REFERENCES client_profile(user_id) ON DELETE RESTRICT;
ALTER TABLE attendance_evidence ADD FOREIGN KEY(dispute_id) REFERENCES attendance_dispute(id) ON DELETE RESTRICT;
ALTER TABLE attendance_evidence ADD FOREIGN KEY(actor_id) REFERENCES app_user(id) ON DELETE RESTRICT;
ALTER TABLE attendance_evidence ADD FOREIGN KEY(audit_id) REFERENCES audit_log(id) ON DELETE RESTRICT;
ALTER TABLE attendance_batch ADD FOREIGN KEY(actor_id) REFERENCES app_user(id) ON DELETE RESTRICT;
ALTER TABLE attendance_batch ADD FOREIGN KEY(audit_id) REFERENCES audit_log(id) ON DELETE RESTRICT;
ALTER TABLE attendance_batch_result ADD FOREIGN KEY(batch_id) REFERENCES attendance_batch(id) ON DELETE RESTRICT;
ALTER TABLE attendance_batch_result ADD FOREIGN KEY(booking_id) REFERENCES booking(id) ON DELETE RESTRICT;
ALTER TABLE attendance_reminder ADD FOREIGN KEY(audit_id) REFERENCES audit_log(id) ON DELETE RESTRICT;

ALTER TABLE attendance_dispute ADD CHECK (length(btrim(explanation)) BETWEEN 1 AND 2000 AND reason IN ('OUTCOME_INCORRECT','TIMING_INCORRECT','ENTITLEMENT_INCORRECT','OTHER'));
ALTER TABLE attendance_dispute ADD FOREIGN KEY(verification_id,booking_id) REFERENCES attendance_verification(id,booking_id);
ALTER TABLE attendance_evidence ADD CHECK (bytes BETWEEN 1 AND 5242880 AND octet_length(content)=bytes AND media_type IN ('image/png','image/jpeg','application/pdf') AND content_hash ~ '^[0-9a-f]{64}$');
CREATE FUNCTION attendance_current_verification() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN UPDATE public.booking SET current_verification_id=NEW.id WHERE id=NEW.booking_id; RETURN NEW; END $$;
CREATE TRIGGER attendance_current_verification AFTER INSERT ON attendance_verification FOR EACH ROW EXECUTE FUNCTION attendance_current_verification();
REVOKE ALL ON FUNCTION attendance_current_verification() FROM PUBLIC;
CREATE FUNCTION guard_attendance_policy_verification() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE u record; r record; current_id uuid; a record; prior integer:=0; target integer; numeric_membership boolean;
BEGIN
 SELECT * INTO u FROM public.app_user WHERE id=NEW.admin_id;
 IF u.account_state::text<>'ACTIVE' OR NOT (u.role::text='ADMIN' OR (u.role::text='STAFF' AND EXISTS(SELECT 1 FROM public.staff_grant WHERE staff_user_id=u.id AND permission::text='attendance.verify' AND revoked_at IS NULL))) THEN RAISE EXCEPTION 'attendance verification authority required'; END IF;
 SELECT * INTO r FROM public.attendance_revision WHERE id=NEW.revision_id;
 SELECT current_verification_id INTO current_id FROM public.booking WHERE id=NEW.booking_id FOR NO KEY UPDATE;
 IF NEW.policy_ref='ABP-v1' THEN
  IF EXISTS(SELECT 1 FROM public.attendance_revision x WHERE x.booking_id=NEW.booking_id AND x.revision>r.revision) OR EXISTS(SELECT 1 FROM public.attendance_review_decision WHERE revision_id=r.id) THEN RAISE EXCEPTION 'current pending revision required'; END IF;
  IF r.details->'flags' ? 'LATE_SUBMISSION' AND NOT EXISTS(SELECT 1 FROM public.attendance_policy_event e JOIN public.app_user au ON au.id=e.actor_id WHERE e.revision_id=r.id AND e.kind='LATE_APPROVED' AND au.role::text='ADMIN') THEN RAISE EXCEPTION 'late Admin approval required'; END IF;
  IF (SELECT kind FROM public.attendance_policy_event WHERE revision_id=r.id AND kind IN ('WITHDRAWAL_REQUESTED','WITHDRAWAL_APPROVED','WITHDRAWAL_DECLINED') ORDER BY created_at DESC,id DESC LIMIT 1)='WITHDRAWAL_REQUESTED' THEN RAISE EXCEPTION 'withdrawal unresolved'; END IF;
  SELECT (initial_session_allowance IS NOT NULL) INTO numeric_membership FROM public.membership WHERE id=NEW.membership_id;
  IF current_id IS NOT NULL THEN
   SELECT CASE WHEN EXISTS(SELECT 1 FROM public.entitlement_entry e WHERE e.id=COALESCE((v.details->>'consumptionEntryId')::uuid,(SELECT id FROM public.entitlement_entry WHERE verification_id=v.id AND kind='CONSUMPTION')) AND NOT EXISTS(SELECT 1 FROM public.entitlement_entry x WHERE x.reverses_id=e.id)) THEN 1 ELSE 0 END INTO prior FROM public.attendance_verification v WHERE v.id=current_id;
  END IF;
  target:=(NEW.details->>'chargeUnits')::integer;
  IF target IS NULL OR target NOT BETWEEN 0 AND 1 OR NEW.debit_units IS DISTINCT FROM prior-target OR (NOT numeric_membership AND target<>0) THEN RAISE EXCEPTION 'correction debit does not match prior/new charge'; END IF;
  IF r.outcome::text='COMPLETED' AND (r.details->>'actualStart' IS NULL OR r.details->>'actualEnd' IS NULL OR (r.details->>'actualEnd')::timestamptz<=(r.details->>'actualStart')::timestamptz) THEN RAISE EXCEPTION 'completed actual interval required'; END IF;
  SELECT * INTO a FROM public.audit_log WHERE id=(NEW.details->>'auditId')::uuid;
  IF a.actor_id IS DISTINCT FROM NEW.admin_id OR a.action::text<>'ATTENDANCE_VERIFIED' OR a.target_id IS DISTINCT FROM NEW.id THEN RAISE EXCEPTION 'verification audit mismatch'; END IF;
  IF r.details IS NULL OR r.outcome::text NOT IN ('COMPLETED','NO_SHOW','CANCELLED','COACH_ABSENT') THEN RAISE EXCEPTION 'approved submission required'; END IF;
  IF r.correction_of_verification_id IS DISTINCT FROM current_id THEN RAISE EXCEPTION 'stale correction source'; END IF;
  IF r.submitted_by_id=NEW.admin_id AND (u.role::text<>'ADMIN' OR NEW.details->>'selfVerification' IS DISTINCT FROM 'true' OR length(btrim(COALESCE(NEW.details->>'selfReason','')))=0) THEN RAISE EXCEPTION 'self verification prohibited'; END IF;
  IF (NEW.details->>'chargeUnits')::integer NOT BETWEEN 0 AND 1 OR (r.outcome::text='COACH_ABSENT' AND NEW.details->>'chargeUnits'<>'0') THEN RAISE EXCEPTION 'invalid attendance entitlement treatment'; END IF;
  IF COALESCE(jsonb_array_length(NEW.details->'failures'),0)>0 AND (u.role::text<>'ADMIN' OR length(btrim(COALESCE(NEW.details->>'exceptionReason','')))=0 OR NEW.details->>'treatment' NOT IN ('CHARGE_ONE','NO_CHARGE')) THEN RAISE EXCEPTION 'explicit Admin exception required'; END IF;
 ELSIF r.details IS NOT NULL OR r.outcome::text NOT IN ('ATTENDED','NO_SHOW','RETRACTED') OR current_id IS NOT NULL THEN RAISE EXCEPTION 'legacy verification cannot bypass approved policy';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_attendance_policy_verification BEFORE INSERT ON attendance_verification FOR EACH ROW EXECUTE FUNCTION guard_attendance_policy_verification();
REVOKE ALL ON FUNCTION guard_attendance_policy_verification() FROM PUBLIC;
CREATE OR REPLACE FUNCTION guard_entitlement_entry() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE m record; original record; a record; total bigint;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'ledger needs READ COMMITTED'; END IF;
 SELECT m0.*,p.terms,p.client_id INTO m FROM public.membership m0 JOIN public.purchase p ON p.id=m0.purchase_id WHERE m0.id=NEW.membership_id FOR NO KEY UPDATE OF m0;
 IF m.client_id IS DISTINCT FROM NEW.client_id THEN RAISE EXCEPTION 'client membership mismatch'; END IF;
 IF m.terms->>'kind'<>'SESSION' OR m.initial_session_allowance IS NULL THEN RAISE EXCEPTION 'no numeric entitlement for TIME/pending'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND role='ADMIN') THEN
  IF NEW.kind NOT IN ('CONSUMPTION','REVERSAL') OR NOT EXISTS(
   SELECT 1 FROM public.attendance_verification v JOIN public.app_user u ON u.id=v.admin_id
   JOIN public.staff_grant g ON g.staff_user_id=u.id AND g.permission::text='attendance.verify' AND g.revoked_at IS NULL
   WHERE v.membership_id=NEW.membership_id AND v.admin_id=NEW.actor_id AND u.role::text='STAFF' AND u.account_state::text='ACTIVE'
    AND v.policy_ref='ABP-v1' AND v.details->>'auditId'=NEW.audit_id::text
    AND ((NEW.kind='CONSUMPTION' AND v.id=NEW.verification_id) OR (NEW.kind='REVERSAL' AND v.details->>'reversesEntryId'=NEW.reverses_id::text))
  ) THEN RAISE EXCEPTION 'Admin or attendance verification source required'; END IF;
 END IF;
 SELECT * INTO a FROM public.audit_log WHERE id=NEW.audit_id;
 IF a.actor_id IS DISTINCT FROM NEW.actor_id THEN RAISE EXCEPTION 'audit actor mismatch'; END IF;
 IF NEW.kind='INITIAL_GRANT' THEN
  IF NEW.units<>m.initial_session_allowance OR NEW.units::text<>m.terms->>'sessionAllowance' OR NOT EXISTS(
   SELECT 1 FROM public.audit_log WHERE id=NEW.activation_audit_id AND action='MEMBERSHIP_ACTIVATED' AND target_id=m.id AND actor_id=NEW.actor_id
    AND redacted_details->>'membershipId'=m.id::text AND redacted_details->>'initialSessionAllowance'=NEW.units::text
    AND (redacted_details->>'activatedAt')::timestamptz=m.activated_at)
   THEN RAISE EXCEPTION 'grant lacks matching activation evidence'; END IF;
 ELSIF NEW.kind='CONSUMPTION' THEN
  IF NOT EXISTS(SELECT 1 FROM public.attendance_verification WHERE id=NEW.verification_id AND membership_id=m.id AND admin_id=NEW.actor_id)
   THEN RAISE EXCEPTION 'consumption source mismatch'; END IF;
 ELSIF NEW.kind='REVERSAL' THEN
  SELECT * INTO original FROM public.entitlement_entry WHERE id=NEW.reverses_id;
  IF original.membership_id IS DISTINCT FROM NEW.membership_id OR original.units::bigint<>-NEW.units::bigint OR original.kind='REVERSAL'
   THEN RAISE EXCEPTION 'invalid reversal'; END IF;
 END IF;
 SELECT COALESCE(sum(units),0) INTO total FROM public.entitlement_entry WHERE membership_id=NEW.membership_id;
 IF total+NEW.units<0 OR total+NEW.units>2147483647 THEN RAISE EXCEPTION 'entitlement out of range'; END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION verification_requires_debit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE allowance integer; actual bigint; outcome text;
BEGIN
 SELECT initial_session_allowance INTO allowance FROM public.membership WHERE id=NEW.membership_id;
 IF NEW.policy_ref='ABP-v1' THEN
  SELECT COALESCE(sum(units),0) INTO actual FROM public.entitlement_entry WHERE audit_id=(NEW.details->>'auditId')::uuid;
  IF actual<>NEW.debit_units OR (allowance IS NULL AND actual<>0) THEN RAISE EXCEPTION 'verification/correction ledger must commit together'; END IF;
 ELSE
  SELECT r.outcome::text INTO outcome FROM public.attendance_revision r WHERE id=NEW.revision_id;
  SELECT COALESCE(sum(units),0) INTO actual FROM public.entitlement_entry WHERE verification_id=NEW.id;
  IF actual<>(CASE WHEN allowance IS NOT NULL AND outcome='ATTENDED' THEN -1 ELSE 0 END) THEN RAISE EXCEPTION 'legacy verification/debit mismatch'; END IF;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION verification_requires_debit() FROM PUBLIC;
REVOKE ALL ON attendance_policy_version FROM PUBLIC,studio_api,studio_reporting,studio_worker;
GRANT SELECT,INSERT ON attendance_policy_version TO studio_api;
REVOKE ALL ON attendance_policy_event FROM PUBLIC,studio_api,studio_reporting,studio_worker;
GRANT SELECT,INSERT ON attendance_policy_event TO studio_api;
REVOKE ALL ON attendance_dispute FROM PUBLIC,studio_api,studio_reporting,studio_worker;
GRANT SELECT,INSERT ON attendance_dispute TO studio_api;
REVOKE ALL ON attendance_evidence FROM PUBLIC,studio_api,studio_reporting,studio_worker;
GRANT SELECT,INSERT ON attendance_evidence TO studio_api;
REVOKE ALL ON attendance_batch FROM PUBLIC,studio_api,studio_reporting,studio_worker;
GRANT SELECT,INSERT ON attendance_batch TO studio_api;
REVOKE ALL ON attendance_batch_result FROM PUBLIC,studio_api,studio_reporting,studio_worker;
GRANT SELECT,INSERT ON attendance_batch_result TO studio_api;
REVOKE ALL ON attendance_reminder FROM PUBLIC,studio_api,studio_reporting,studio_worker;
GRANT SELECT,INSERT ON attendance_reminder TO studio_api;
-- RE-E-I03: Report the actual candidate schema instead of the retired M3 marker.
-- A new migration preserves already-applied history and existing runtime grants.
CREATE OR REPLACE FUNCTION public.studio_schema_readiness()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT jsonb_build_object(
 'expectedMigration', '20261204101000_attendance_policy',
 'expectedApplied', EXISTS(
   SELECT 1 FROM public._prisma_migrations
   WHERE migration_name = '20261204101000_attendance_policy'
     AND finished_at IS NOT NULL AND rolled_back_at IS NULL
 ),
 'unfinishedMigrations', (
   SELECT count(*)::text FROM public._prisma_migrations
   WHERE finished_at IS NULL AND rolled_back_at IS NULL
 ),
 'requiredTablesPresent',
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

-- New attendance channels never masquerade as delivered when a provider is absent.
DO $$ DECLARE c record; BEGIN
 FOR c IN SELECT conname,pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid='public.notification_outbox'::regclass AND contype='c' LOOP
  IF c.d LIKE '%category%' OR c.d LIKE '%channel%' THEN EXECUTE format('ALTER TABLE public.notification_outbox DROP CONSTRAINT %I',c.conname); END IF;
 END LOOP;
END $$;
ALTER TABLE notification_outbox ADD CHECK(channel IN ('IN_APP','EMAIL','PUSH','SMS'));
ALTER TABLE notification_outbox ADD CHECK(category IN ('MEMBERSHIP','BOOKING','INSTALLMENT','ATTENDANCE','COACH_SCHEDULE','COACH_RETURN','ATTENDANCE_CORRECTED','ENTITLEMENT','ATTENDANCE_REMINDER','ATTENDANCE_DEADLINE','ATTENDANCE_OVERDUE','ATTENDANCE_REVIEW_OVERDUE','DISPUTE','DISPUTE_OVERDUE'));
GRANT UPDATE(in_app_enabled,push_enabled,sms_enabled) ON notification_preference TO studio_api;
CREATE FUNCTION attendance_notify(a uuid,r uuid,c text,resource uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE p record;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=r AND account_state::text='ACTIVE' AND email_verified_at IS NOT NULL) THEN RETURN; END IF;
 SELECT * INTO p FROM public.notification_preference WHERE user_id=r;
 INSERT INTO public.notification_outbox(audit_id,recipient_id,category,resource_id,channel,state) VALUES
 (a,r,c,resource,'IN_APP',CASE WHEN c IN ('COACH_RETURN','ATTENDANCE_REMINDER','ATTENDANCE_DEADLINE','ATTENDANCE_OVERDUE','ATTENDANCE_REVIEW_OVERDUE','DISPUTE_OVERDUE') OR COALESCE(p.in_app_enabled,true) THEN 'PENDING' ELSE 'SUPPRESSED' END),
 (a,r,c,resource,'EMAIL',CASE WHEN COALESCE(p.email_enabled,false) THEN 'PAUSED' ELSE 'SUPPRESSED' END),
 (a,r,c,resource,'PUSH',CASE WHEN COALESCE(p.push_enabled,false) THEN 'PAUSED' ELSE 'SUPPRESSED' END),
 (a,r,c,resource,'SMS',CASE WHEN COALESCE(p.sms_enabled,false) THEN 'PAUSED' ELSE 'SUPPRESSED' END)
 ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION attendance_notify(uuid,uuid,text,uuid) FROM PUBLIC;
CREATE FUNCTION attendance_event_notification() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE client uuid; coach uuid; a record; category text;
BEGIN
 SELECT b.client_id,s.coach_id INTO client,coach FROM public.booking b JOIN public.scheduled_session s ON s.id=b.scheduled_session_id WHERE b.id=NEW.booking_id;
 IF NEW.kind LIKE 'DISPUTE_%' AND NEW.kind<>'DISPUTE_OVERDUE' THEN
  SELECT client_id INTO client FROM public.attendance_dispute WHERE id=NEW.dispute_id;
  PERFORM public.attendance_notify(NEW.audit_id,client,'DISPUTE',NEW.dispute_id);
 ELSIF NEW.kind IN ('VERIFIED','CORRECTION_VERIFIED') AND COALESCE((NEW.data->>'debitUnits')::int,0)<>0 THEN
  PERFORM public.attendance_notify(NEW.audit_id,client,'ENTITLEMENT',NEW.booking_id);
 ELSIF NEW.kind IN ('RETURNED','WITHDRAWAL_APPROVED','WITHDRAWAL_DECLINED') THEN
  PERFORM public.attendance_notify(NEW.audit_id,coach,'COACH_RETURN',NEW.booking_id);
 ELSIF NEW.kind IN ('ATTENDANCE_REMINDER','ATTENDANCE_DEADLINE','ATTENDANCE_OVERDUE') THEN
  PERFORM public.attendance_notify(NEW.audit_id,coach,NEW.kind,NEW.booking_id);
 END IF;
 IF NEW.kind IN ('ATTENDANCE_OVERDUE','ATTENDANCE_REVIEW_OVERDUE','DISPUTE_OVERDUE') THEN
  FOR a IN SELECT id FROM public.app_user WHERE role::text='ADMIN' AND account_state::text='ACTIVE' LOOP
   PERFORM public.attendance_notify(NEW.audit_id,a.id,NEW.kind,COALESCE(NEW.dispute_id,NEW.booking_id));
  END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER attendance_event_notification AFTER INSERT ON attendance_policy_event FOR EACH ROW EXECUTE FUNCTION attendance_event_notification();
REVOKE ALL ON FUNCTION attendance_event_notification() FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.notification_enqueue()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  recipients uuid[];
  recipient uuid;
  category text;
  resource uuid := NEW.target_id;
  previous uuid;
  email_state text;
BEGIN
  CASE NEW.action::text
    WHEN 'MEMBERSHIP_ACTIVATED', 'MEMBERSHIP_LIFECYCLE_CHANGED' THEN
      SELECT ARRAY[p.client_id] INTO recipients
      FROM public.membership m
      JOIN public.purchase p ON p.id = m.purchase_id
      WHERE m.id = NEW.target_id;
      category := 'MEMBERSHIP';

    WHEN 'BOOKING_CHANGE_DECIDED' THEN
      -- Skip synthetic auto-close decisions superseded by direct Admin cancel/reject or session cancel
      -- (those already emit the single authoritative BOOKING_CANCELLED / BOOKING_REJECTED notification).
      IF COALESCE(NEW.redacted_details->>'supersededByDirectDecision', '') = 'true'
         OR COALESCE(NEW.redacted_details->>'scheduledSessionCancelled', '') = 'true' THEN
        RETURN NEW;
      END IF;
      SELECT ARRAY[r.client_id] INTO recipients
      FROM public.booking_change_request r
      WHERE r.id = NEW.target_id;
      category := 'BOOKING';

    WHEN 'BOOKING_APPROVED', 'BOOKING_REJECTED', 'BOOKING_CANCELLED' THEN
      -- Skip secondary audit events produced by compound BookingChangeRequest decisions
      -- (BOOKING_CHANGE_DECIDED emits the single authoritative client notification).
      IF COALESCE(NEW.redacted_details->>'sourceChangeId', '') <> '' THEN
        RETURN NEW;
      END IF;
      SELECT ARRAY[b.client_id] INTO recipients
      FROM public.booking b
      WHERE b.id = NEW.target_id;
      category := 'BOOKING';

    WHEN 'INSTALLMENT_SCHEDULE_CREATED' THEN
      SELECT ARRAY[p.client_id] INTO recipients
      FROM public.purchase p
      WHERE p.id = (NEW.redacted_details->>'purchaseId')::uuid;
      category := 'INSTALLMENT';

    WHEN 'INSTALLMENT_DUE_REVISED' THEN
      SELECT ARRAY[p.client_id] INTO recipients
      FROM public.installment i
      JOIN public.purchase p ON p.id = i.purchase_id
      WHERE i.id = NEW.target_id;
      category := 'INSTALLMENT';

    WHEN 'ENTITLEMENT_ADJUSTED' THEN
      SELECT ARRAY[p.client_id] INTO recipients FROM public.membership m JOIN public.purchase p ON p.id=m.purchase_id WHERE m.id=(NEW.redacted_details->>'membershipId')::uuid;
      category:='ENTITLEMENT';

    WHEN 'ATTENDANCE_VERIFIED' THEN
      SELECT ARRAY[b.client_id] INTO recipients
      FROM public.booking b
      WHERE b.id = (NEW.redacted_details->>'bookingId')::uuid;
      category := CASE WHEN COALESCE(NEW.redacted_details->>'previousVerificationId','')<>'' THEN 'ATTENDANCE_CORRECTED' ELSE 'ATTENDANCE' END;

    WHEN 'SCHEDULED_SESSION_CREATED', 'SCHEDULED_SESSION_EDITED', 'SCHEDULED_SESSION_CANCELLED' THEN
      SELECT ARRAY[s.coach_id] INTO recipients
      FROM public.scheduled_session s
      WHERE s.id = NEW.target_id;
      previous := (NEW.redacted_details->>'previousCoachId')::uuid;
      IF previous IS NOT NULL THEN
        recipients := array_append(recipients, previous);
      END IF;
      category := 'COACH_SCHEDULE';

    WHEN 'ATTENDANCE_RETURNED' THEN
      SELECT ARRAY[s.coach_id] INTO recipients
      FROM public.scheduled_session s
      WHERE s.id = (NEW.redacted_details->>'scheduledSessionId')::uuid;
      category := 'COACH_RETURN';

    ELSE
      RETURN NEW;
  END CASE;

  FOR recipient IN SELECT DISTINCT unnest(recipients) LOOP
    IF EXISTS (
      SELECT 1
      FROM public.app_user u
      WHERE u.id = recipient
        AND u.role::text IN ('CLIENT', 'COACH')
        AND u.account_state::text = 'ACTIVE'
        AND u.email_verified_at IS NOT NULL
    ) THEN
      IF (NEW.action::text='ATTENDANCE_VERIFIED' AND NEW.redacted_details ? 'newOutcome') OR NEW.action::text='ENTITLEMENT_ADJUSTED' THEN
        PERFORM public.attendance_notify(NEW.id,recipient,category,resource);
        CONTINUE;
      END IF;
      -- Mark EMAIL as SUPPRESSED immediately when email_enabled is false (default) so
      -- NOTIFICATION_PAUSED does not grow unboundedly for disabled channels.
      IF EXISTS (
        SELECT 1
        FROM public.notification_preference np
        WHERE np.user_id = recipient
          AND np.email_enabled = true
      ) THEN
        email_state := 'PAUSED';
      ELSE
        email_state := 'SUPPRESSED';
      END IF;

      INSERT INTO public.notification_outbox(audit_id, recipient_id, category, resource_id, channel, state)
      VALUES
        (NEW.id, recipient, category, resource, 'IN_APP', 'PENDING'),
        (NEW.id, recipient, category, resource, 'EMAIL', email_state)
      ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;

  -- F-18: Also notify Clients with active bookings when a scheduled session is cancelled.
  IF NEW.action::text = 'SCHEDULED_SESSION_CANCELLED' THEN
    FOR recipient, resource IN
      SELECT DISTINCT b.client_id, b.id
      FROM public.booking b
      JOIN public.app_user u ON u.id = b.client_id
      WHERE b.scheduled_session_id = NEW.target_id
        AND b.status IN ('PENDING', 'CONFIRMED')
        AND u.role::text = 'CLIENT'
        AND u.account_state::text = 'ACTIVE'
        AND u.email_verified_at IS NOT NULL
    LOOP
      IF EXISTS (
        SELECT 1 FROM public.notification_preference np
        WHERE np.user_id = recipient AND np.email_enabled = true
      ) THEN
        email_state := 'PAUSED';
      ELSE
        email_state := 'SUPPRESSED';
      END IF;
      INSERT INTO public.notification_outbox(audit_id, recipient_id, category, resource_id, channel, state)
      VALUES
        (NEW.id, recipient, 'BOOKING', resource, 'IN_APP', 'PENDING'),
        (NEW.id, recipient, 'BOOKING', resource, 'EMAIL', email_state)
      ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notification_enqueue() FROM PUBLIC;


ALTER TABLE booking_change_request ADD COLUMN policy_snapshot jsonb;
CREATE OR REPLACE FUNCTION booking_change_decision_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE r record; b record;
BEGIN
 SELECT * INTO r FROM public.booking_change_request WHERE id=NEW.request_id;
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND account_state::text='ACTIVE' AND (role::text='ADMIN' OR (id=r.client_id AND r.kind='CANCEL' AND r.policy_snapshot->'policy'->>'clientCancellation'='DIRECT'))) OR NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=NEW.audit_id AND actor_id=NEW.actor_id AND action::text='BOOKING_CHANGE_DECIDED' AND target_id=r.id) THEN RAISE EXCEPTION 'Admin decision source required'; END IF;
 IF NEW.decision='APPROVED' THEN
  SELECT * INTO b FROM public.booking WHERE id=r.booking_id;
  IF b.status::text<>'CANCELLED' THEN RAISE EXCEPTION 'Decision must atomically cancel original'; END IF;
  IF r.kind='RESCHEDULE' THEN
   IF NOT EXISTS(SELECT 1 FROM public.booking n WHERE n.id=NEW.replacement_booking_id AND n.client_id=r.client_id AND n.membership_id=b.membership_id AND n.scheduled_session_id=r.target_session_id AND n.status::text='CONFIRMED') THEN RAISE EXCEPTION 'Exact confirmed replacement required'; END IF;
  ELSIF NEW.replacement_booking_id IS NOT NULL THEN RAISE EXCEPTION 'Cancellation has no replacement'; END IF;
 END IF;
 RETURN NULL;
END $$;


-- Every append-only policy artifact must match its audit provenance.
CREATE FUNCTION attendance_policy_audit_source() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE a record;
BEGIN
 SELECT * INTO a FROM public.audit_log WHERE id=NEW.audit_id;
 IF a.action::text<>'ATTENDANCE_POLICY_EVENT' OR a.actor_id IS DISTINCT FROM NEW.actor_id OR a.target_type::text<>'ATTENDANCE_POLICY_RECORD' OR a.target_id IS DISTINCT FROM NEW.id THEN RAISE EXCEPTION 'attendance policy audit mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER attendance_policy_event_source BEFORE INSERT ON attendance_policy_event FOR EACH ROW EXECUTE FUNCTION attendance_policy_audit_source();
CREATE TRIGGER attendance_policy_version_source BEFORE INSERT ON attendance_policy_version FOR EACH ROW EXECUTE FUNCTION attendance_policy_audit_source();
CREATE TRIGGER attendance_batch_source BEFORE INSERT ON attendance_batch FOR EACH ROW EXECUTE FUNCTION attendance_policy_audit_source();
REVOKE ALL ON FUNCTION attendance_policy_audit_source() FROM PUBLIC;
COMMIT;
