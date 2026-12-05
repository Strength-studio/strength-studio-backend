CREATE INDEX commission_verified_attendance_cursor ON public.attendance_verification(verified_at DESC,id DESC);
-- Manual, private records only. No percentage calculation and no external money movement.
CREATE TABLE commission_private.distribution(
 id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 coach_id uuid NOT NULL REFERENCES public.coach_profile(user_id) ON DELETE RESTRICT,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0));
CREATE INDEX commission_distribution_coach ON commission_private.distribution(coach_id,created_at DESC,id DESC);
CREATE INDEX commission_distribution_cursor ON commission_private.distribution(created_at DESC,id DESC);
CREATE TABLE commission_private.distribution_revision(
 id uuid PRIMARY KEY, distribution_id uuid NOT NULL REFERENCES commission_private.distribution(id) ON DELETE RESTRICT,
 revision integer NOT NULL CHECK(revision>0), amount numeric(17,2) NOT NULL CHECK(amount>0),
 period_start date NOT NULL,period_end date NOT NULL CHECK(period_end>=period_start),notes varchar(2000) NOT NULL,
 actor_id uuid NOT NULL REFERENCES public.app_user(id) ON DELETE RESTRICT,
 audit_id uuid NOT NULL UNIQUE REFERENCES public.audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(distribution_id,revision));
CREATE INDEX commission_revision_actor ON commission_private.distribution_revision(actor_id);
CREATE TABLE commission_private.payment(
 id uuid PRIMARY KEY,distribution_id uuid NOT NULL REFERENCES commission_private.distribution(id) ON DELETE RESTRICT,
 amount numeric(17,2) NOT NULL CHECK(amount>0),paid_at timestamptz NOT NULL,reference varchar(240) NOT NULL CHECK(length(btrim(reference))>0),notes varchar(2000) NOT NULL,
 actor_id uuid NOT NULL REFERENCES public.app_user(id) ON DELETE RESTRICT,
 audit_id uuid NOT NULL UNIQUE REFERENCES public.audit_log(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX commission_payment_distribution ON commission_private.payment(distribution_id,created_at,id);
CREATE INDEX commission_payment_actor ON commission_private.payment(actor_id);
CREATE TABLE commission_private.payment_reversal(
 id uuid PRIMARY KEY,payment_id uuid NOT NULL UNIQUE REFERENCES commission_private.payment(id) ON DELETE RESTRICT,
 actor_id uuid NOT NULL REFERENCES public.app_user(id) ON DELETE RESTRICT,
 audit_id uuid NOT NULL UNIQUE REFERENCES public.audit_log(id) ON DELETE RESTRICT,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX commission_reversal_actor ON commission_private.payment_reversal(actor_id);
-- The runtime has no schema usage or table access. Access is confined to these audited/scoped functions.
REVOKE ALL ON SCHEMA commission_private FROM PUBLIC,studio_api,studio_reporting,studio_worker;
REVOKE ALL ON ALL TABLES IN SCHEMA commission_private FROM PUBLIC,studio_api,studio_reporting,studio_worker;
CREATE FUNCTION commission_private.immutable_record() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN RAISE EXCEPTION 'Commission history is append-only' USING ERRCODE='23514'; END $$;
REVOKE ALL ON FUNCTION commission_private.immutable_record() FROM PUBLIC;
CREATE TRIGGER commission_revision_immutable BEFORE UPDATE OR DELETE ON commission_private.distribution_revision FOR EACH ROW EXECUTE FUNCTION commission_private.immutable_record();
CREATE TRIGGER commission_payment_immutable BEFORE UPDATE OR DELETE ON commission_private.payment FOR EACH ROW EXECUTE FUNCTION commission_private.immutable_record();
CREATE TRIGGER commission_reversal_immutable BEFORE UPDATE OR DELETE ON commission_private.payment_reversal FOR EACH ROW EXECUTE FUNCTION commission_private.immutable_record();
CREATE FUNCTION commission_private.summary(distribution_uuid uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',d.id,'coachId',d.coach_id,'coachName',c.display_name,'createdAt',d.created_at,'revision',d.revision,
 'currency','SAR','amount',r.amount::text,'periodStart',r.period_start::text,'periodEnd',r.period_end::text,'notes',r.notes,
 'paidAmount',paid.total::numeric(17,2)::text,'outstandingAmount',(r.amount-paid.total)::numeric(17,2)::text,
 'status',CASE WHEN paid.total=0 THEN 'PENDING' WHEN paid.total=r.amount THEN 'PAID' ELSE 'PARTIALLY_PAID' END)
 FROM commission_private.distribution d JOIN public.coach_profile c ON c.user_id=d.coach_id
 CROSS JOIN LATERAL(SELECT * FROM commission_private.distribution_revision v WHERE v.distribution_id=d.id ORDER BY revision DESC LIMIT 1)r
 CROSS JOIN LATERAL(SELECT coalesce(sum(p.amount),0) total FROM commission_private.payment p WHERE p.distribution_id=d.id AND NOT EXISTS(SELECT 1 FROM commission_private.payment_reversal x WHERE x.payment_id=p.id))paid
 WHERE d.id=distribution_uuid;
$$;
REVOKE ALL ON FUNCTION commission_private.summary(uuid) FROM PUBLIC;
CREATE FUNCTION commission_private.event_page(distribution_uuid uuid,event_kind text,page_limit integer,cursor_uuid uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE cursor_time timestamptz; cursor_id uuid; ids uuid[];
BEGIN
 IF page_limit IS NULL OR page_limit NOT BETWEEN 1 AND 100 OR event_kind IS NULL OR event_kind NOT IN ('payments','history') THEN RAISE EXCEPTION 'Invalid event page' USING ERRCODE='22023'; END IF;
 IF event_kind='payments' THEN
  IF cursor_uuid IS NOT NULL THEN SELECT created_at,id INTO cursor_time,cursor_id FROM commission_private.payment WHERE id=cursor_uuid AND distribution_id=distribution_uuid;IF NOT FOUND THEN RAISE EXCEPTION 'Invalid event cursor' USING ERRCODE='22023';END IF;END IF;
  SELECT array_agg(q.id ORDER BY q.created_at,q.id) INTO ids FROM(SELECT p.id,p.created_at FROM commission_private.payment p WHERE p.distribution_id=distribution_uuid AND(cursor_uuid IS NULL OR(p.created_at,p.id)>(cursor_time,cursor_id)) ORDER BY p.created_at,p.id LIMIT page_limit+1)q;
  RETURN jsonb_build_object('items',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'amount',p.amount::text,'paidAt',p.paid_at,'recordedAt',p.created_at,'reference',p.reference,'notes',p.notes,'reversedAt',x.created_at) ORDER BY u.ordinality),'[]'::jsonb) FROM unnest(ids[1:page_limit]) WITH ORDINALITY u(id,ordinality) JOIN commission_private.payment p ON p.id=u.id LEFT JOIN commission_private.payment_reversal x ON x.payment_id=p.id),'nextCursor',CASE WHEN array_length(ids,1)>page_limit THEN ids[page_limit] ELSE NULL END);
 END IF;
 IF cursor_uuid IS NOT NULL THEN SELECT created_at,id INTO cursor_time,cursor_id FROM commission_private.distribution_revision WHERE id=cursor_uuid AND distribution_id=distribution_uuid;IF NOT FOUND THEN RAISE EXCEPTION 'Invalid event cursor' USING ERRCODE='22023';END IF;END IF;
 SELECT array_agg(q.id ORDER BY q.created_at,q.id) INTO ids FROM(SELECT v.id,v.created_at FROM commission_private.distribution_revision v WHERE v.distribution_id=distribution_uuid AND(cursor_uuid IS NULL OR(v.created_at,v.id)>(cursor_time,cursor_id)) ORDER BY v.created_at,v.id LIMIT page_limit+1)q;
 RETURN jsonb_build_object('items',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',v.id,'revision',v.revision,'amount',v.amount::text,'periodStart',v.period_start::text,'periodEnd',v.period_end::text,'notes',v.notes,'recordedAt',v.created_at) ORDER BY u.ordinality),'[]'::jsonb) FROM unnest(ids[1:page_limit]) WITH ORDINALITY u(id,ordinality) JOIN commission_private.distribution_revision v ON v.id=u.id),'nextCursor',CASE WHEN array_length(ids,1)>page_limit THEN ids[page_limit] ELSE NULL END);
END $$;
REVOKE ALL ON FUNCTION commission_private.event_page(uuid,text,integer,uuid) FROM PUBLIC;
CREATE FUNCTION public.studio_commission_read(actor uuid,coach_filter uuid,distribution_uuid uuid,page_limit integer,cursor_uuid uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor_role text; cursor_time timestamptz; cursor_id uuid; result jsonb; ids uuid[]; payments_page jsonb; history_page jsonb;
BEGIN
 SELECT role::text INTO actor_role FROM public.app_user WHERE id=actor AND account_state::text='ACTIVE' AND email_verified_at IS NOT NULL;
 IF actor_role IS NULL OR actor_role NOT IN ('ADMIN','COACH') THEN RAISE EXCEPTION 'Commission access denied' USING ERRCODE='42501'; END IF;
 IF actor_role='COACH' THEN
  IF coach_filter IS NOT NULL AND coach_filter<>actor THEN RAISE EXCEPTION 'Own Coach scope required' USING ERRCODE='42501'; END IF;
  coach_filter:=actor;
 END IF;
 IF distribution_uuid IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM commission_private.distribution WHERE id=distribution_uuid AND (coach_filter IS NULL OR coach_id=coach_filter)) THEN RETURN NULL; END IF;
  result:=commission_private.summary(distribution_uuid);
  payments_page:=commission_private.event_page(distribution_uuid,'payments',50,NULL);history_page:=commission_private.event_page(distribution_uuid,'history',50,NULL);
  RETURN result||jsonb_build_object('payments',payments_page->'items','paymentsNextCursor',payments_page->'nextCursor','history',history_page->'items','historyNextCursor',history_page->'nextCursor');
 END IF;
 IF page_limit IS NULL OR page_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid page size' USING ERRCODE='22023'; END IF;
 IF cursor_uuid IS NOT NULL THEN
  SELECT created_at,id INTO cursor_time,cursor_id FROM commission_private.distribution WHERE id=cursor_uuid AND(coach_filter IS NULL OR coach_id=coach_filter);
  IF NOT FOUND THEN RAISE EXCEPTION 'Invalid commission cursor' USING ERRCODE='22023'; END IF;
 END IF;
 SELECT array_agg(q.id ORDER BY q.created_at DESC,q.id DESC) INTO ids FROM(SELECT d.id,d.created_at FROM commission_private.distribution d WHERE(coach_filter IS NULL OR d.coach_id=coach_filter) AND(cursor_uuid IS NULL OR(d.created_at,d.id)<(cursor_time,cursor_id)) ORDER BY d.created_at DESC,d.id DESC LIMIT page_limit+1)q;
 RETURN jsonb_build_object('items',(SELECT coalesce(jsonb_agg(commission_private.summary(u.id) ORDER BY u.ordinality),'[]'::jsonb) FROM unnest(ids[1:page_limit]) WITH ORDINALITY u(id,ordinality)), 'nextCursor',CASE WHEN array_length(ids,1)>page_limit THEN ids[page_limit] ELSE NULL END);
END $$;
REVOKE ALL ON FUNCTION public.studio_commission_read(uuid,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_commission_read(uuid,uuid,uuid,integer,uuid) TO studio_api;
CREATE FUNCTION public.studio_commission_events(actor uuid,distribution_uuid uuid,event_kind text,page_limit integer,cursor_uuid uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF public.studio_commission_read(actor,NULL,distribution_uuid,1,NULL) IS NULL THEN RETURN NULL; END IF;
 RETURN commission_private.event_page(distribution_uuid,event_kind,page_limit,cursor_uuid);
END $$;
REVOKE ALL ON FUNCTION public.studio_commission_events(uuid,uuid,text,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_commission_events(uuid,uuid,text,integer,uuid) TO studio_api;
CREATE FUNCTION public.studio_commission_write(actor uuid,operation text,distribution_uuid uuid,expected_revision integer,payload jsonb,audit_uuid uuid,record_uuid uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE d record; assigned numeric; paid numeric; amount_value numeric; next_revision integer; action_name text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=actor AND role::text='ADMIN' AND account_state::text='ACTIVE' AND email_verified_at IS NOT NULL) THEN RAISE EXCEPTION 'Admin commission authority required' USING ERRCODE='42501'; END IF;
 action_name:=CASE operation WHEN 'assign' THEN 'COMMISSION_ASSIGNED' WHEN 'revise' THEN 'COMMISSION_REVISED' WHEN 'pay' THEN 'COMMISSION_PAYMENT_RECORDED' WHEN 'reverse' THEN 'COMMISSION_PAYMENT_REVERSED' END;
 IF action_name IS NULL OR NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=audit_uuid AND actor_id=actor AND action::text=action_name AND target_type::text='COMMISSION_DISTRIBUTION' AND target_id=distribution_uuid AND length(btrim(reason))>0) THEN RAISE EXCEPTION 'Matching reasoned commission audit required' USING ERRCODE='23514'; END IF;
 IF operation='assign' THEN
  IF NOT EXISTS(SELECT 1 FROM public.coach_profile c JOIN public.app_user u ON u.id=c.user_id WHERE c.user_id=(payload->>'coachId')::uuid AND u.role::text='COACH' AND u.account_state::text='ACTIVE' AND u.email_verified_at IS NOT NULL) THEN RETURN 'COACH_NOT_ELIGIBLE'; END IF;
  next_revision:=1;
 ELSE
  SELECT * INTO d FROM commission_private.distribution WHERE id=distribution_uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN 'COMMISSION_NOT_FOUND'; END IF;
  IF d.revision<>expected_revision THEN RETURN 'COMMISSION_CHANGED'; END IF;
  next_revision:=d.revision+1;
  SELECT amount INTO assigned FROM commission_private.distribution_revision WHERE distribution_id=d.id ORDER BY revision DESC LIMIT 1;
  SELECT coalesce(sum(p.amount),0) INTO paid FROM commission_private.payment p WHERE p.distribution_id=d.id AND NOT EXISTS(SELECT 1 FROM commission_private.payment_reversal x WHERE x.payment_id=p.id);
 END IF;
 IF operation IN ('assign','revise') THEN
  IF NOT(payload->>'amount' ~ '^(0|[1-9][0-9]{0,14})([.][0-9]{1,2})?$') THEN RETURN 'INVALID_INPUT'; END IF;
  amount_value:=(payload->>'amount')::numeric;
  IF amount_value<=0 OR amount_value<coalesce(paid,0) THEN RETURN 'COMMISSION_AMOUNT_BELOW_PAID'; END IF;
  IF payload->>'periodStart' IS NULL OR payload->>'periodEnd' IS NULL OR payload->>'notes' IS NULL THEN RETURN 'INVALID_INPUT'; END IF;
  IF operation='assign' THEN INSERT INTO commission_private.distribution(id,coach_id) VALUES(distribution_uuid,(payload->>'coachId')::uuid); END IF;
  INSERT INTO commission_private.distribution_revision(id,distribution_id,revision,amount,period_start,period_end,notes,actor_id,audit_id) VALUES(record_uuid,distribution_uuid,next_revision,amount_value,(payload->>'periodStart')::date,(payload->>'periodEnd')::date,payload->>'notes',actor,audit_uuid);
 ELSIF operation='pay' THEN
  IF NOT(payload->>'amount' ~ '^(0|[1-9][0-9]{0,14})([.][0-9]{1,2})?$') THEN RETURN 'INVALID_INPUT'; END IF;
  amount_value:=(payload->>'amount')::numeric;
  IF amount_value<=0 OR paid+amount_value>assigned THEN RETURN 'COMMISSION_PAYMENT_EXCEEDS_OUTSTANDING'; END IF;
  IF (payload->>'paidAt')::timestamptz>clock_timestamp() THEN RETURN 'COMMISSION_PAYMENT_IN_FUTURE'; END IF;
  INSERT INTO commission_private.payment(id,distribution_id,amount,paid_at,reference,notes,actor_id,audit_id) VALUES(record_uuid,distribution_uuid,amount_value,(payload->>'paidAt')::timestamptz,payload->>'reference',payload->>'notes',actor,audit_uuid);
 ELSIF operation='reverse' THEN
  IF NOT EXISTS(SELECT 1 FROM commission_private.payment WHERE id=(payload->>'paymentId')::uuid AND distribution_id=distribution_uuid) THEN RETURN 'COMMISSION_PAYMENT_NOT_FOUND'; END IF;
  IF EXISTS(SELECT 1 FROM commission_private.payment_reversal WHERE payment_id=(payload->>'paymentId')::uuid) THEN RETURN 'COMMISSION_PAYMENT_ALREADY_REVERSED'; END IF;
  INSERT INTO commission_private.payment_reversal(id,payment_id,actor_id,audit_id) VALUES(record_uuid,(payload->>'paymentId')::uuid,actor,audit_uuid);
 END IF;
 IF operation<>'assign' THEN UPDATE commission_private.distribution SET revision=next_revision WHERE id=distribution_uuid; END IF;
 RETURN 'OK';
END $$;
REVOKE ALL ON FUNCTION public.studio_commission_write(uuid,text,uuid,integer,jsonb,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_commission_write(uuid,text,uuid,integer,jsonb,uuid,uuid) TO studio_api;
CREATE OR REPLACE FUNCTION public.studio_schema_readiness()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT jsonb_build_object(
 'expectedMigration', '20261205121000_manual_commissions',
 'expectedApplied', EXISTS(
   SELECT 1 FROM public._prisma_migrations
   WHERE migration_name = '20261205121000_manual_commissions'
     AND finished_at IS NOT NULL AND rolled_back_at IS NULL
 ),
 'unfinishedMigrations', (
   SELECT count(*)::text FROM public._prisma_migrations
   WHERE finished_at IS NULL AND rolled_back_at IS NULL
 ),
 'requiredTablesPresent', to_regclass('commission_private.distribution') IS NOT NULL AND to_regclass('commission_private.payment_reversal') IS NOT NULL AND EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.staff_grant'::regclass AND attname='approved_at' AND NOT attisdropped) AND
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
