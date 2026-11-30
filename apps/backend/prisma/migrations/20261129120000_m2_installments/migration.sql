BEGIN;
ALTER TYPE audit_action ADD VALUE 'INSTALLMENT_SCHEDULE_CREATED';
ALTER TYPE audit_action ADD VALUE 'INSTALLMENT_DUE_REVISED';
ALTER TYPE audit_target ADD VALUE 'INSTALLMENT_PLAN';
ALTER TYPE audit_target ADD VALUE 'INSTALLMENT';
CREATE TABLE installment_plan (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 purchase_id uuid NOT NULL UNIQUE REFERENCES purchase(id) ON DELETE RESTRICT,
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 agreement_evidence varchar(2000) NOT NULL CHECK(length(btrim(agreement_evidence))>0),
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(id,purchase_id)
);
CREATE INDEX ON installment_plan(actor_id);
CREATE TABLE installment (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 plan_id uuid NOT NULL REFERENCES installment_plan(id) ON DELETE RESTRICT,
 purchase_id uuid NOT NULL REFERENCES purchase(id) ON DELETE RESTRICT,
 sequence integer NOT NULL CHECK(sequence BETWEEN 1 AND 60),
 original_due_on date NOT NULL,
 scheduled_amount numeric(19,4) NOT NULL CHECK(scheduled_amount>0 AND scheduled_amount<1000000000000000 AND scheduled_amount=trunc(scheduled_amount,2)),
 currency varchar(3) NOT NULL DEFAULT 'SAR' CHECK(currency='SAR'),
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(plan_id,purchase_id) REFERENCES installment_plan(id,purchase_id) ON DELETE RESTRICT,
 UNIQUE(purchase_id,sequence), UNIQUE(id,purchase_id)
);
CREATE INDEX ON installment(plan_id);
CREATE INDEX ON installment(original_due_on);
CREATE TABLE installment_due_revision (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 installment_id uuid NOT NULL REFERENCES installment(id) ON DELETE RESTRICT,
 revision integer NOT NULL CHECK(revision>0),
 due_on date NOT NULL,
 reason varchar(500) NOT NULL CHECK(length(btrim(reason))>0),
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(installment_id,revision)
);
CREATE INDEX ON installment_due_revision(actor_id);
ALTER TABLE payment_allocation ADD COLUMN installment_id uuid;
ALTER TABLE payment_allocation ADD CONSTRAINT allocation_installment_purchase_fkey FOREIGN KEY(installment_id,purchase_id) REFERENCES installment(id,purchase_id) ON DELETE RESTRICT;
CREATE INDEX ON payment_allocation(installment_id);
GRANT INSERT(installment_id) ON payment_allocation TO studio_api;
CREATE VIEW installment_position AS SELECT i.*,
 COALESCE(d.due_on,i.original_due_on) AS effective_due_on,COALESCE(d.revision,0) AS due_revision,
 COALESCE(a.paid,0) AS paid_amount,i.scheduled_amount-COALESCE(a.paid,0) AS outstanding_amount
 FROM installment i LEFT JOIN LATERAL(SELECT due_on,revision FROM installment_due_revision WHERE installment_id=i.id ORDER BY revision DESC LIMIT 1)d ON true
 LEFT JOIN LATERAL(SELECT sum(amount) AS paid FROM payment_allocation WHERE installment_id=i.id)a ON true;
CREATE FUNCTION guard_installment_plan() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE total numeric; n integer; maximum integer; price numeric;
BEGIN
 PERFORM public.lock_purchase_for_activation(NEW.purchase_id);
 SELECT (terms->>'price')::numeric INTO price FROM public.purchase WHERE id=NEW.purchase_id AND type='POSITIVE_PRICE';
 SELECT sum(scheduled_amount),count(*),max(sequence) INTO total,n,maximum FROM public.installment WHERE purchase_id=NEW.purchase_id;
 IF price IS NULL OR total IS DISTINCT FROM price OR n NOT BETWEEN 1 AND 60 OR maximum<>n THEN RAISE EXCEPTION 'installment plan must reconcile exactly'; END IF;
 IF EXISTS(SELECT 1 FROM public.payment_allocation WHERE purchase_id=NEW.purchase_id AND installment_id IS NULL) THEN RAISE EXCEPTION 'existing purchase funds require explicit attribution'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER guard_installment_plan AFTER INSERT ON installment_plan DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION guard_installment_plan();
CREATE FUNCTION lock_installment(installment_id uuid) RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.installment WHERE id=installment_id FOR UPDATE);
$$;
REVOKE ALL ON FUNCTION lock_installment(uuid),guard_installment_plan() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lock_installment(uuid) TO studio_api;
-- Extend the original allocation source, rather than introducing another settlement ledger.
CREATE OR REPLACE FUNCTION payment_guard_allocation() RETURNS trigger LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog AS $$
DECLARE receipt record; p record; scheduled record; spent numeric;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Payment allocation requires READ COMMITTED visibility' USING ERRCODE='0A000'; END IF;
 SELECT client_id,status,amount,currency INTO receipt FROM public.payment WHERE id=NEW.payment_id FOR NO KEY UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found' USING ERRCODE='SS001'; END IF;
 IF receipt.status<>'VERIFIED' THEN RAISE EXCEPTION 'Payment is not verified' USING ERRCODE='SS003'; END IF;
 IF NOT public.lock_purchase_for_activation(NEW.purchase_id) THEN RAISE EXCEPTION 'Purchase not found' USING ERRCODE='SS002'; END IF;
 SELECT client_id,terms INTO p FROM public.purchase WHERE id=NEW.purchase_id;
 IF p.client_id<>receipt.client_id THEN RAISE EXCEPTION 'Client mismatch' USING ERRCODE='SS004'; END IF;
 SELECT COALESCE(sum(amount),0) INTO spent FROM public.payment_allocation WHERE payment_id=NEW.payment_id;
 IF NEW.amount>receipt.amount-spent THEN RAISE EXCEPTION 'Insufficient receipt funds' USING ERRCODE='SS005'; END IF;
 SELECT COALESCE(sum(amount),0) INTO spent FROM public.payment_allocation WHERE purchase_id=NEW.purchase_id;
 IF NEW.amount>(p.terms->>'price')::numeric-spent THEN RAISE EXCEPTION 'Purchase would be overfunded' USING ERRCODE='SS006'; END IF;
 IF NEW.installment_id IS NULL THEN
  IF EXISTS(SELECT 1 FROM public.installment_plan WHERE purchase_id=NEW.purchase_id) THEN RAISE EXCEPTION 'Installment target required' USING ERRCODE='SS007'; END IF;
 ELSE
  PERFORM public.lock_installment(NEW.installment_id);
  SELECT scheduled_amount INTO scheduled FROM public.installment WHERE id=NEW.installment_id AND purchase_id=NEW.purchase_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Wrong installment' USING ERRCODE='SS008'; END IF;
  SELECT COALESCE(sum(amount),0) INTO spent FROM public.payment_allocation WHERE installment_id=NEW.installment_id;
  IF NEW.amount>scheduled.scheduled_amount-spent THEN RAISE EXCEPTION 'Installment would be overfunded' USING ERRCODE='SS009'; END IF;
 END IF;
 NEW.currency:=receipt.currency;NEW.created_at:=clock_timestamp();RETURN NEW;
END $$;
REVOKE ALL ON installment_plan,installment,installment_due_revision,installment_position FROM PUBLIC,studio_api,studio_reporting,studio_worker;
GRANT SELECT,INSERT ON installment_plan,installment,installment_due_revision TO studio_api;
GRANT SELECT ON installment_position TO studio_api;

-- Any later line insert must preserve the same complete agreed total as creation.
CREATE CONSTRAINT TRIGGER guard_installment_lines AFTER INSERT ON installment
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION guard_installment_plan();

COMMIT;
