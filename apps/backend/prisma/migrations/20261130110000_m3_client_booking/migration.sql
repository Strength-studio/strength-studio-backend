BEGIN;
ALTER TYPE audit_action ADD VALUE 'BOOKING_CHANGE_REQUESTED';
ALTER TYPE audit_action ADD VALUE 'BOOKING_CHANGE_DECIDED';
ALTER TYPE audit_target ADD VALUE 'BOOKING_CHANGE_REQUEST';
CREATE TABLE booking_change_request (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 booking_id uuid NOT NULL REFERENCES booking(id) ON DELETE RESTRICT,
 client_id uuid NOT NULL REFERENCES client_profile(user_id) ON DELETE RESTRICT,
 kind varchar(12) NOT NULL CHECK(kind IN ('CANCEL','RESCHEDULE')),
 target_session_id uuid REFERENCES scheduled_session(id) ON DELETE RESTRICT,
 reason varchar(500) NOT NULL CHECK(reason ~ '[^[:space:]]'),
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 CHECK((kind='RESCHEDULE')=(target_session_id IS NOT NULL))
);
CREATE INDEX booking_change_own ON booking_change_request(client_id,id);
CREATE INDEX booking_change_source ON booking_change_request(booking_id,id);
CREATE TABLE booking_change_decision (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL UNIQUE REFERENCES booking_change_request(id) ON DELETE RESTRICT,
 decision varchar(12) NOT NULL CHECK(decision IN ('APPROVED','REJECTED')),
 replacement_booking_id uuid UNIQUE REFERENCES booking(id) ON DELETE RESTRICT,
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 reason varchar(500) NOT NULL CHECK(reason ~ '[^[:space:]]'),
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 CHECK(decision='APPROVED' OR replacement_booking_id IS NULL)
);
CREATE INDEX booking_change_decision_actor ON booking_change_decision(actor_id);
CREATE FUNCTION guard_booking_change_request() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE b record;
BEGIN
 SELECT * INTO b FROM public.booking WHERE id=NEW.booking_id FOR NO KEY UPDATE;
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.client_id AND role::text='CLIENT' AND account_state::text='ACTIVE' AND email_verified_at IS NOT NULL) THEN RAISE EXCEPTION 'Active verified Client required'; END IF;
 IF b.client_id IS DISTINCT FROM NEW.client_id OR b.status::text NOT IN ('PENDING','CONFIRMED') OR EXISTS(SELECT 1 FROM public.attendance_verification WHERE booking_id=b.id) THEN RAISE EXCEPTION 'Ineligible booking change'; END IF;
 IF EXISTS(SELECT 1 FROM public.booking_change_request r WHERE r.booking_id=b.id AND NOT EXISTS(SELECT 1 FROM public.booking_change_decision d WHERE d.request_id=r.id)) THEN RAISE EXCEPTION 'Pending booking change exists'; END IF;
 IF NEW.target_session_id=b.scheduled_session_id THEN RAISE EXCEPTION 'Choose a different session'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=NEW.audit_id AND actor_id=NEW.client_id AND action::text='BOOKING_CHANGE_REQUESTED' AND target_id=NEW.id) THEN RAISE EXCEPTION 'Booking change audit mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_booking_change_request BEFORE INSERT ON booking_change_request FOR EACH ROW EXECUTE FUNCTION guard_booking_change_request();
CREATE FUNCTION booking_change_decision_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE r record; b record;
BEGIN
 SELECT * INTO r FROM public.booking_change_request WHERE id=NEW.request_id;
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND role::text='ADMIN' AND account_state::text='ACTIVE') OR NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=NEW.audit_id AND actor_id=NEW.actor_id AND action::text='BOOKING_CHANGE_DECIDED' AND target_id=r.id) THEN RAISE EXCEPTION 'Admin decision source required'; END IF;
 IF NEW.decision='APPROVED' THEN
  SELECT * INTO b FROM public.booking WHERE id=r.booking_id;
  IF b.status::text<>'CANCELLED' THEN RAISE EXCEPTION 'Decision must atomically cancel original'; END IF;
  IF r.kind='RESCHEDULE' THEN
   IF NOT EXISTS(SELECT 1 FROM public.booking n WHERE n.id=NEW.replacement_booking_id AND n.client_id=r.client_id AND n.membership_id=b.membership_id AND n.scheduled_session_id=r.target_session_id AND n.status::text='CONFIRMED') THEN RAISE EXCEPTION 'Exact confirmed replacement required'; END IF;
  ELSIF NEW.replacement_booking_id IS NOT NULL THEN RAISE EXCEPTION 'Cancellation has no replacement'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER booking_change_decision_guard AFTER INSERT ON booking_change_decision DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION booking_change_decision_guard();
REVOKE ALL ON booking_change_request,booking_change_decision FROM PUBLIC,studio_api,studio_reporting,studio_worker;
GRANT SELECT,INSERT ON booking_change_request,booking_change_decision TO studio_api;
REVOKE ALL ON FUNCTION guard_booking_change_request(),booking_change_decision_guard() FROM PUBLIC;
CREATE OR REPLACE FUNCTION notification_enqueue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE recipients uuid[]; recipient uuid; category text; resource uuid:=NEW.target_id; previous uuid;
BEGIN
 CASE NEW.action::text
 WHEN 'MEMBERSHIP_ACTIVATED','MEMBERSHIP_LIFECYCLE_CHANGED' THEN
  SELECT ARRAY[p.client_id] INTO recipients FROM public.membership m JOIN public.purchase p ON p.id=m.purchase_id WHERE m.id=NEW.target_id; category:='MEMBERSHIP';
 WHEN 'BOOKING_CHANGE_DECIDED' THEN
  SELECT ARRAY[r.client_id] INTO recipients FROM public.booking_change_request r WHERE r.id=NEW.target_id; category:='BOOKING';
 WHEN 'BOOKING_APPROVED','BOOKING_REJECTED','BOOKING_CANCELLED' THEN
  SELECT ARRAY[b.client_id] INTO recipients FROM public.booking b WHERE b.id=NEW.target_id; category:='BOOKING';
 WHEN 'INSTALLMENT_SCHEDULE_CREATED' THEN
  SELECT ARRAY[p.client_id] INTO recipients FROM public.purchase p WHERE p.id=(NEW.redacted_details->>'purchaseId')::uuid; category:='INSTALLMENT';
 WHEN 'INSTALLMENT_DUE_REVISED' THEN
  SELECT ARRAY[p.client_id] INTO recipients FROM public.installment i JOIN public.purchase p ON p.id=i.purchase_id WHERE i.id=NEW.target_id; category:='INSTALLMENT';
 WHEN 'ATTENDANCE_VERIFIED' THEN
  SELECT ARRAY[b.client_id] INTO recipients FROM public.booking b WHERE b.id=(NEW.redacted_details->>'bookingId')::uuid; category:='ATTENDANCE';
 WHEN 'SCHEDULED_SESSION_CREATED','SCHEDULED_SESSION_EDITED','SCHEDULED_SESSION_CANCELLED' THEN
  SELECT ARRAY[s.coach_id] INTO recipients FROM public.scheduled_session s WHERE s.id=NEW.target_id;
  previous:=(NEW.redacted_details->>'previousCoachId')::uuid;
  IF previous IS NOT NULL THEN recipients:=array_append(recipients,previous); END IF; category:='COACH_SCHEDULE';
 WHEN 'ATTENDANCE_RETURNED' THEN
  SELECT ARRAY[s.coach_id] INTO recipients FROM public.scheduled_session s WHERE s.id=(NEW.redacted_details->>'scheduledSessionId')::uuid; category:='COACH_RETURN';
 ELSE RETURN NEW;
 END CASE;
 FOR recipient IN SELECT DISTINCT unnest(recipients) LOOP
  IF EXISTS(SELECT 1 FROM public.app_user u WHERE u.id=recipient AND u.role::text IN ('CLIENT','COACH') AND u.account_state::text='ACTIVE' AND u.email_verified_at IS NOT NULL) THEN
   INSERT INTO public.notification_outbox(audit_id,recipient_id,category,resource_id,channel,state)
    VALUES(NEW.id,recipient,category,resource,'IN_APP','PENDING'),(NEW.id,recipient,category,resource,'EMAIL','PAUSED') ON CONFLICT DO NOTHING;
  END IF;
 END LOOP;
 RETURN NEW;
END $$;
COMMIT;
