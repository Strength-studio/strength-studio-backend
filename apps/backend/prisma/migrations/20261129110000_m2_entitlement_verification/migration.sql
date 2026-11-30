BEGIN;
ALTER TYPE audit_action ADD VALUE 'ATTENDANCE_VERIFIED';
ALTER TYPE audit_action ADD VALUE 'ENTITLEMENT_ADJUSTED';
ALTER TYPE audit_target ADD VALUE 'ATTENDANCE_VERIFICATION';
ALTER TYPE audit_target ADD VALUE 'ENTITLEMENT_ENTRY';
ALTER TABLE booking ADD CONSTRAINT booking_membership_key UNIQUE(id,membership_id);
ALTER TABLE attendance_revision ADD CONSTRAINT attendance_revision_booking_key UNIQUE(id,booking_id);
CREATE TABLE attendance_verification (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 booking_id uuid NOT NULL UNIQUE REFERENCES booking(id) ON DELETE RESTRICT,
 revision_id uuid NOT NULL UNIQUE REFERENCES attendance_revision(id) ON DELETE RESTRICT,
 membership_id uuid NOT NULL REFERENCES membership(id) ON DELETE RESTRICT,
 admin_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 schedule_revision integer NOT NULL CHECK(schedule_revision>0),
 verified_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 policy_ref text NOT NULL CHECK(policy_ref='M23-S5-ATTENDED-v1'),
 FOREIGN KEY(booking_id,membership_id) REFERENCES booking(id,membership_id) ON DELETE RESTRICT,
 FOREIGN KEY(revision_id,booking_id) REFERENCES attendance_revision(id,booking_id) ON DELETE RESTRICT
);
CREATE INDEX ON attendance_verification(membership_id);
CREATE INDEX ON attendance_verification(admin_id);
CREATE TABLE entitlement_entry (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 membership_id uuid NOT NULL REFERENCES membership(id) ON DELETE RESTRICT,
 client_id uuid NOT NULL REFERENCES client_profile(user_id) ON DELETE RESTRICT,
 kind varchar(24) NOT NULL,
 units integer NOT NULL CHECK(units<>0),
 source_key text NOT NULL UNIQUE,
 activation_audit_id uuid UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 verification_id uuid UNIQUE REFERENCES attendance_verification(id) ON DELETE RESTRICT,
 reverses_id uuid UNIQUE REFERENCES entitlement_entry(id) ON DELETE RESTRICT,
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 audit_id uuid NOT NULL REFERENCES audit_log(id) ON DELETE RESTRICT,
 policy_ref text NOT NULL CHECK(length(policy_ref) BETWEEN 1 AND 120),
 reason varchar(1000),
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 CHECK (
 (kind='INITIAL_GRANT' AND units>0 AND activation_audit_id IS NOT NULL AND verification_id IS NULL AND reverses_id IS NULL)
 OR (kind='CONSUMPTION' AND units=-1 AND verification_id IS NOT NULL AND activation_audit_id IS NULL AND reverses_id IS NULL)
 OR (kind IN ('ADJUSTMENT','CORRECTION') AND activation_audit_id IS NULL AND verification_id IS NULL AND reverses_id IS NULL AND reason ~ '[^[:space:]]')
 OR (kind='REVERSAL' AND reverses_id IS NOT NULL AND activation_audit_id IS NULL AND verification_id IS NULL AND reason ~ '[^[:space:]]'))
);
CREATE UNIQUE INDEX entitlement_one_grant ON entitlement_entry(membership_id) WHERE kind='INITIAL_GRANT';
CREATE INDEX ON entitlement_entry(membership_id,created_at,id);
CREATE INDEX ON entitlement_entry(actor_id);
CREATE INDEX ON entitlement_entry(client_id);
CREATE INDEX ON entitlement_entry(audit_id);
CREATE FUNCTION guard_entitlement_entry() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE m record; original record; a record; total bigint;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'ledger needs READ COMMITTED'; END IF;
 SELECT m0.*,p.terms,p.client_id INTO m FROM public.membership m0 JOIN public.purchase p ON p.id=m0.purchase_id WHERE m0.id=NEW.membership_id FOR NO KEY UPDATE OF m0;
 IF m.client_id IS DISTINCT FROM NEW.client_id THEN RAISE EXCEPTION 'client membership mismatch'; END IF;
 IF m.terms->>'kind'<>'SESSION' OR m.initial_session_allowance IS NULL THEN RAISE EXCEPTION 'no numeric entitlement for TIME/pending'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND role='ADMIN') THEN RAISE EXCEPTION 'Admin source required'; END IF;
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
CREATE TRIGGER guard_entitlement_entry BEFORE INSERT ON entitlement_entry FOR EACH ROW EXECUTE FUNCTION guard_entitlement_entry();
-- Only evidence-matching legacy grants are adopted. Others remain visibly quarantined,
-- with zero spendable units until separately reviewed; no submission is verified/backcharged.
INSERT INTO entitlement_entry(membership_id,client_id,kind,units,source_key,activation_audit_id,actor_id,audit_id,policy_ref)
 SELECT m.id,p.client_id,'INITIAL_GRANT',m.initial_session_allowance,'activation:'||m.id,a.id,a.actor_id,a.id,'M23-S5-ATTENDED-v1'
 FROM membership m JOIN purchase p ON p.id=m.purchase_id
 JOIN LATERAL(SELECT a0.* FROM audit_log a0 WHERE a0.action='MEMBERSHIP_ACTIVATED' AND a0.target_id=m.id
  AND a0.redacted_details->>'membershipId'=m.id::text AND a0.redacted_details->>'initialSessionAllowance'=m.initial_session_allowance::text
  AND (a0.redacted_details->>'activatedAt')::timestamptz=m.activated_at ORDER BY a0.created_at,a0.id LIMIT 1) a ON true
 WHERE m.status='ACTIVE' AND p.terms->>'kind'='SESSION' AND m.initial_session_allowance::text=p.terms->>'sessionAllowance';
CREATE FUNCTION verification_requires_debit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE allowance integer; actual bigint;
BEGIN
 SELECT initial_session_allowance INTO allowance FROM public.membership WHERE id=NEW.membership_id;
 SELECT COALESCE(sum(units),0) INTO actual FROM public.entitlement_entry WHERE verification_id=NEW.id;
 IF (allowance IS NOT NULL AND actual<>-1) OR (allowance IS NULL AND actual<>0) THEN RAISE EXCEPTION 'verification/debit must commit together'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER verification_requires_debit AFTER INSERT ON attendance_verification DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verification_requires_debit();
REVOKE ALL ON attendance_verification,entitlement_entry FROM PUBLIC,studio_api,studio_reporting,studio_worker;
GRANT SELECT,INSERT ON attendance_verification,entitlement_entry TO studio_api;
REVOKE ALL ON FUNCTION guard_entitlement_entry(),verification_requires_debit() FROM PUBLIC;
COMMIT;
