BEGIN;
ALTER TYPE audit_action ADD VALUE 'NOTIFICATION_REPLAYED';
ALTER TYPE audit_target ADD VALUE 'NOTIFICATION';
CREATE TABLE notification_outbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 audit_id uuid NOT NULL REFERENCES audit_log(id) ON DELETE RESTRICT,
 recipient_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 category varchar(32) NOT NULL CHECK(category IN ('MEMBERSHIP','BOOKING','INSTALLMENT','ATTENDANCE','COACH_SCHEDULE','COACH_RETURN')),
 template_version integer NOT NULL DEFAULT 1 CHECK(template_version=1),
 resource_id uuid NOT NULL,
 channel varchar(12) NOT NULL CHECK(channel IN ('IN_APP','EMAIL')),
 state varchar(12) NOT NULL CHECK(state IN ('PENDING','LEASED','DELIVERED','FAILED','PAUSED','SUPPRESSED')),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 8),
 available_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 lease_id uuid, lease_until timestamptz(6),
 failure_code varchar(40), delivered_at timestamptz(6),
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(audit_id,recipient_id,channel),
 CHECK((state='LEASED')=(lease_id IS NOT NULL AND lease_until IS NOT NULL)),
 CHECK((state='DELIVERED')=(delivered_at IS NOT NULL)),
 CHECK(channel<>'EMAIL' OR state IN ('PAUSED','PENDING','LEASED','DELIVERED','FAILED','SUPPRESSED'))
);
CREATE INDEX notification_dispatch ON notification_outbox(state,available_at,created_at,id);
CREATE INDEX notification_recipient ON notification_outbox(recipient_id,id);
CREATE TABLE notification_inbox (
 id uuid PRIMARY KEY REFERENCES notification_outbox(id) ON DELETE RESTRICT,
 recipient_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 read_at timestamptz(6), created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX notification_inbox_page ON notification_inbox(recipient_id,id);
CREATE TABLE notification_preference (
 user_id uuid PRIMARY KEY REFERENCES app_user(id) ON DELETE RESTRICT,
 locale varchar(2) NOT NULL DEFAULT 'en' CHECK(locale IN ('ar','en')),
 email_enabled boolean NOT NULL DEFAULT false,
 updated_at timestamptz(6) NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION notification_enqueue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE recipients uuid[]; recipient uuid; category text; resource uuid:=NEW.target_id; previous uuid;
BEGIN
 CASE NEW.action::text
 WHEN 'MEMBERSHIP_ACTIVATED','MEMBERSHIP_LIFECYCLE_CHANGED' THEN
  SELECT ARRAY[p.client_id] INTO recipients FROM public.membership m JOIN public.purchase p ON p.id=m.purchase_id WHERE m.id=NEW.target_id; category:='MEMBERSHIP';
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
CREATE TRIGGER notification_enqueue AFTER INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION notification_enqueue();
REVOKE ALL ON FUNCTION notification_enqueue() FROM PUBLIC;
CREATE FUNCTION guard_notification_inbox() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.notification_outbox o WHERE o.id=NEW.id AND o.recipient_id=NEW.recipient_id AND o.channel='IN_APP' AND o.state='LEASED') THEN RAISE EXCEPTION 'Inbox source mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_notification_inbox BEFORE INSERT ON notification_inbox FOR EACH ROW EXECUTE FUNCTION guard_notification_inbox();
REVOKE ALL ON notification_outbox,notification_inbox,notification_preference FROM PUBLIC,studio_api,studio_reporting,studio_worker;
GRANT SELECT ON notification_outbox,notification_inbox,notification_preference TO studio_api;
GRANT UPDATE(state,attempts,available_at,lease_id,lease_until,failure_code,delivered_at) ON notification_outbox TO studio_api;
GRANT INSERT ON notification_inbox,notification_preference TO studio_api;
GRANT UPDATE(read_at) ON notification_inbox TO studio_api;
GRANT UPDATE(locale,email_enabled,updated_at) ON notification_preference TO studio_api;
COMMIT;
