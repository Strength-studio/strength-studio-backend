BEGIN;
ALTER TABLE entitlement_entry ADD CONSTRAINT entitlement_reason_required CHECK(kind NOT IN ('ADJUSTMENT','CORRECTION','REVERSAL') OR(reason IS NOT NULL AND length(btrim(reason))>0));
ALTER TYPE staff_permission ADD VALUE 'payment.correction.request';
ALTER TYPE audit_action ADD VALUE 'PAYMENT_AUTHORIZED';
ALTER TYPE audit_action ADD VALUE 'FINANCE_POSTED';
ALTER TYPE audit_action ADD VALUE 'RECEIPT_NAMESPACE_CREATED';
ALTER TYPE audit_action ADD VALUE 'RECEIPT_NAMESPACE_DISABLED';
ALTER TYPE audit_action ADD VALUE 'CORRECTION_REQUESTED';
ALTER TYPE audit_action ADD VALUE 'CORRECTION_INITIATED';
ALTER TYPE audit_action ADD VALUE 'CORRECTION_DECIDED';
ALTER TYPE audit_action ADD VALUE 'REFUND_REQUESTED';
ALTER TYPE audit_action ADD VALUE 'REFUND_DECIDED';
ALTER TYPE audit_action ADD VALUE 'REFUND_EXECUTION_CLAIMED';
ALTER TYPE audit_action ADD VALUE 'REFUND_RESOLVED';
ALTER TYPE audit_target ADD VALUE 'FINANCE_ENTRY';
ALTER TYPE audit_target ADD VALUE 'PAYMENT_AUTHORIZATION';
ALTER TYPE audit_target ADD VALUE 'RECEIPT_NAMESPACE';
ALTER TYPE audit_target ADD VALUE 'FINANCIAL_CORRECTION';
ALTER TYPE audit_target ADD VALUE 'REFUND_CASE';
CREATE TABLE finance_account (
 client_id uuid PRIMARY KEY REFERENCES client_profile(user_id) ON DELETE RESTRICT,
 currency varchar(3) NOT NULL DEFAULT 'SAR' CHECK(currency='SAR'),
 lock_version integer NOT NULL DEFAULT 0 CHECK(lock_version=0),
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(client_id,currency)
);
INSERT INTO finance_account(client_id) SELECT user_id FROM client_profile;
CREATE TABLE receipt_namespace (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(40) NOT NULL UNIQUE,
 label varchar(120) NOT NULL CHECK(length(btrim(label))>0), method payment_method NOT NULL,
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(), disabled_at timestamptz(6),
 CHECK(code ~ '^[A-Z][A-Z0-9_.-]{0,39}$')
);
CREATE INDEX ON receipt_namespace(actor_id);
CREATE TABLE payment_identity_claim (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 namespace_id uuid NOT NULL REFERENCES receipt_namespace(id) ON DELETE RESTRICT,
 identifier varchar(200) NOT NULL CHECK(identifier ~ '[^[:space:]]' AND identifier !~ '[[:cntrl:]]'),
 payment_id uuid NOT NULL REFERENCES payment(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(namespace_id,identifier)
);
CREATE INDEX ON payment_identity_claim(payment_id);
CREATE TABLE payment_authorization (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), payment_id uuid NOT NULL UNIQUE REFERENCES payment(id) ON DELETE RESTRICT,
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 evidence_exception_reason varchar(1000),
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 CHECK(evidence_exception_reason IS NULL OR length(btrim(evidence_exception_reason))>0)
);
CREATE INDEX ON payment_authorization(actor_id);
ALTER TABLE payment_allocation ADD COLUMN posting_key text NOT NULL DEFAULT gen_random_uuid()::text;
CREATE UNIQUE INDEX payment_allocation_posting_key_key ON payment_allocation(posting_key);
GRANT INSERT(posting_key) ON payment_allocation TO studio_api;
CREATE TABLE credit_lot (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES finance_account(client_id) ON DELETE RESTRICT,
 kind varchar(12) NOT NULL CHECK(kind IN ('MANUAL','CASH')),
 payment_id uuid REFERENCES payment(id) ON DELETE RESTRICT,
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 audit_id uuid NOT NULL REFERENCES audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 CHECK((kind='MANUAL' AND payment_id IS NULL) OR (kind='CASH' AND payment_id IS NOT NULL))
);
CREATE INDEX ON credit_lot(client_id,created_at,id);
CREATE INDEX ON credit_lot(payment_id);
CREATE INDEX ON credit_lot(actor_id);
CREATE INDEX ON credit_lot(audit_id);
CREATE TABLE financial_correction (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES finance_account(client_id) ON DELETE RESTRICT,
 kind varchar(32) NOT NULL CHECK(kind IN ('UNALLOCATE','REVERSE_ENTRY','REVERSE_PAYMENT','RECEIVABLE_ADJUSTMENT','PAYMENT_ADJUSTMENT')),
 amount numeric(19,4) NOT NULL CHECK(amount<>0 AND abs(amount)<1000000000000000 AND amount=trunc(amount,2)),
 payment_id uuid REFERENCES payment(id) ON DELETE RESTRICT,
 allocation_id uuid REFERENCES payment_allocation(id) ON DELETE RESTRICT,
 original_entry_id uuid,
 purchase_id uuid REFERENCES purchase(id) ON DELETE RESTRICT,
 installment_id uuid REFERENCES installment(id) ON DELETE RESTRICT,
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 evidence_ref varchar(200), evidence_exception_reason varchar(1000),
 reason varchar(1000) NOT NULL CHECK(length(btrim(reason))>0),
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(installment_id,purchase_id) REFERENCES installment(id,purchase_id) ON DELETE RESTRICT,
 CHECK((kind='UNALLOCATE' AND allocation_id IS NOT NULL AND original_entry_id IS NULL AND amount>0)
 OR(kind='REVERSE_ENTRY' AND original_entry_id IS NOT NULL AND allocation_id IS NULL)
 OR(kind='REVERSE_PAYMENT' AND payment_id IS NOT NULL AND allocation_id IS NULL AND original_entry_id IS NULL AND amount>0)
 OR(kind='PAYMENT_ADJUSTMENT' AND payment_id IS NOT NULL AND purchase_id IS NULL AND installment_id IS NULL AND allocation_id IS NULL AND original_entry_id IS NULL)
 OR(kind='RECEIVABLE_ADJUSTMENT' AND purchase_id IS NOT NULL AND original_entry_id IS NULL AND allocation_id IS NULL AND amount<0))
);
CREATE INDEX ON financial_correction(client_id,created_at,id);
CREATE INDEX ON financial_correction(payment_id);
CREATE INDEX ON financial_correction(allocation_id);
CREATE INDEX ON financial_correction(original_entry_id);
CREATE INDEX ON financial_correction(purchase_id);
CREATE INDEX ON financial_correction(installment_id);
CREATE INDEX ON financial_correction(actor_id);
CREATE TABLE correction_initiation (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), correction_id uuid NOT NULL UNIQUE REFERENCES financial_correction(id) ON DELETE RESTRICT,
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 reason varchar(1000) NOT NULL CHECK(length(btrim(reason))>0),
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ON correction_initiation(actor_id);
CREATE TABLE correction_decision (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), correction_id uuid NOT NULL UNIQUE REFERENCES financial_correction(id) ON DELETE RESTRICT,
 decision varchar(12) NOT NULL CHECK(decision IN ('APPROVED','REJECTED')),
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 reason varchar(1000) NOT NULL CHECK(length(btrim(reason))>0),
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ON correction_decision(actor_id);
CREATE TABLE refund_case (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES finance_account(client_id) ON DELETE RESTRICT,
 payment_id uuid NOT NULL REFERENCES payment(id) ON DELETE RESTRICT,
 credit_lot_id uuid REFERENCES credit_lot(id) ON DELETE RESTRICT,
 bucket varchar(12) NOT NULL CHECK(bucket IN ('UNAPPLIED','CREDIT')),
 requested_amount numeric(19,4) NOT NULL CHECK(requested_amount>0 AND requested_amount<1000000000000000 AND requested_amount=trunc(requested_amount,2)),
 reason varchar(1000) NOT NULL CHECK(length(btrim(reason))>0),
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 CHECK((bucket='UNAPPLIED' AND credit_lot_id IS NULL) OR(bucket='CREDIT' AND credit_lot_id IS NOT NULL))
);
CREATE INDEX ON refund_case(client_id,created_at,id);
CREATE INDEX ON refund_case(payment_id);
CREATE INDEX ON refund_case(credit_lot_id);
CREATE INDEX ON refund_case(actor_id);
CREATE TABLE refund_decision (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), refund_id uuid NOT NULL UNIQUE REFERENCES refund_case(id) ON DELETE RESTRICT,
 decision varchar(12) NOT NULL CHECK(decision IN ('APPROVED','REJECTED')),
 amount numeric(19,4) NOT NULL CHECK(amount>=0 AND amount<1000000000000000 AND amount=trunc(amount,2)),
 reason varchar(1000) NOT NULL CHECK(length(btrim(reason))>0),
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 CHECK((decision='APPROVED' AND amount>0) OR(decision='REJECTED' AND amount=0))
);
CREATE INDEX ON refund_decision(actor_id);
CREATE TABLE refund_execution (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), refund_id uuid NOT NULL UNIQUE REFERENCES refund_case(id) ON DELETE RESTRICT,
 claim_token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(), method payment_method NOT NULL,
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ON refund_execution(actor_id);
CREATE TABLE refund_resolution (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), refund_id uuid NOT NULL REFERENCES refund_case(id) ON DELETE RESTRICT,
 state varchar(12) NOT NULL CHECK(state IN ('UNCERTAIN','PAID','PARTIAL','UNPAID','VOIDED')),
 actual_amount numeric(19,4) NOT NULL CHECK(actual_amount>=0 AND actual_amount<1000000000000000 AND actual_amount=trunc(actual_amount,2)),
 payout_at timestamptz(6), payout_namespace varchar(120), evidence_ref varchar(200), evidence_exception_reason varchar(1000),
 reason varchar(1000) NOT NULL CHECK(length(btrim(reason))>0),
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 CHECK((state IN ('PAID','PARTIAL') AND actual_amount>0 AND payout_at IS NOT NULL AND
   ((evidence_ref IS NOT NULL AND length(btrim(evidence_ref))>0) OR(evidence_exception_reason IS NOT NULL AND length(btrim(evidence_exception_reason))>0)))
  OR(state IN ('UNCERTAIN','UNPAID','VOIDED') AND actual_amount=0 AND payout_at IS NULL AND payout_namespace IS NULL AND evidence_ref IS NULL AND evidence_exception_reason IS NULL)),
 CHECK(payout_namespace IS NULL OR(evidence_ref IS NOT NULL AND length(btrim(payout_namespace))>0))
);
CREATE UNIQUE INDEX refund_one_terminal ON refund_resolution(refund_id) WHERE state<>'UNCERTAIN';
CREATE UNIQUE INDEX refund_payout_identity ON refund_resolution(payout_namespace,evidence_ref) WHERE state IN ('PAID','PARTIAL') AND payout_namespace IS NOT NULL;
CREATE INDEX ON refund_resolution(refund_id,created_at,id);
CREATE INDEX ON refund_resolution(actor_id);
CREATE TABLE finance_entry (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL,
 currency varchar(3) NOT NULL DEFAULT 'SAR' CHECK(currency='SAR'),
 kind varchar(32) NOT NULL CHECK(kind IN ('UNALLOCATION','CREDIT_GRANT','CREDIT_CONVERT','CREDIT_APPLY','CREDIT_DECREASE','RECEIVABLE_ADJUSTMENT','PAYMENT_ADJUSTMENT','PAYMENT_REVERSAL','REFUND_PAID','REFUND_RETURNED','REVERSAL')),
 amount numeric(19,4) NOT NULL CHECK(amount<>0 AND abs(amount)<1000000000000000 AND amount=trunc(amount,2)),
 payment_id uuid REFERENCES payment(id) ON DELETE RESTRICT,
 credit_lot_id uuid REFERENCES credit_lot(id) ON DELETE RESTRICT,
 purchase_id uuid REFERENCES purchase(id) ON DELETE RESTRICT,
 installment_id uuid REFERENCES installment(id) ON DELETE RESTRICT,
 refund_id uuid REFERENCES refund_case(id) ON DELETE RESTRICT,
 resolution_id uuid UNIQUE REFERENCES refund_resolution(id) ON DELETE RESTRICT,
 original_allocation_id uuid REFERENCES payment_allocation(id) ON DELETE RESTRICT,
 original_entry_id uuid REFERENCES finance_entry(id) ON DELETE RESTRICT,
 correction_id uuid UNIQUE REFERENCES financial_correction(id) ON DELETE RESTRICT,
 bucket varchar(12) CHECK(bucket IN ('UNAPPLIED','CREDIT')),
 source_key text NOT NULL UNIQUE,
 reason varchar(1000), evidence_ref varchar(200), evidence_exception_reason varchar(1000), effective_at timestamptz(6),
 actor_id uuid NOT NULL REFERENCES app_user(id) ON DELETE RESTRICT,
 audit_id uuid NOT NULL UNIQUE REFERENCES audit_log(id) ON DELETE RESTRICT,
 created_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(client_id,currency) REFERENCES finance_account(client_id,currency) ON DELETE RESTRICT,
 FOREIGN KEY(installment_id,purchase_id) REFERENCES installment(id,purchase_id) ON DELETE RESTRICT,
 CHECK(installment_id IS NULL OR purchase_id IS NOT NULL),
 CHECK(kind IN ('RECEIVABLE_ADJUSTMENT','PAYMENT_ADJUSTMENT','REVERSAL') OR amount>0),
 CHECK(kind<>'RECEIVABLE_ADJUSTMENT' OR amount<0),
 CHECK((kind IN ('REVERSAL','REFUND_RETURNED') AND original_entry_id IS NOT NULL) OR(kind NOT IN ('REVERSAL','REFUND_RETURNED') AND original_entry_id IS NULL)),
 CHECK(kind NOT IN ('UNALLOCATION','CREDIT_GRANT','CREDIT_CONVERT','CREDIT_DECREASE','RECEIVABLE_ADJUSTMENT','PAYMENT_ADJUSTMENT','PAYMENT_REVERSAL','REVERSAL','REFUND_RETURNED') OR(reason IS NOT NULL AND length(btrim(reason))>0))
);
ALTER TABLE financial_correction ADD CONSTRAINT correction_original_entry_fkey FOREIGN KEY(original_entry_id) REFERENCES finance_entry(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX finance_one_reversal ON finance_entry(original_entry_id) WHERE kind='REVERSAL';
CREATE UNIQUE INDEX finance_one_payment_reversal ON finance_entry(payment_id) WHERE kind='PAYMENT_REVERSAL';
CREATE UNIQUE INDEX finance_one_refund_post ON finance_entry(refund_id) WHERE kind='REFUND_PAID';
CREATE INDEX ON finance_entry(client_id,created_at,id);
CREATE INDEX ON finance_entry(payment_id);
CREATE INDEX ON finance_entry(credit_lot_id);
CREATE INDEX ON finance_entry(purchase_id);
CREATE INDEX ON finance_entry(installment_id);
CREATE INDEX ON finance_entry(refund_id);
CREATE INDEX ON finance_entry(original_allocation_id);
CREATE INDEX ON finance_entry(actor_id);

-- A hold is workflow evidence, not cash or a ledger debit.
CREATE VIEW refund_hold AS SELECT r.id,r.client_id,r.payment_id,r.credit_lot_id,r.bucket,d.amount
 FROM refund_case r JOIN refund_decision d ON d.refund_id=r.id AND d.decision='APPROVED'
 WHERE NOT EXISTS(SELECT 1 FROM refund_resolution x WHERE x.refund_id=r.id AND x.state<>'UNCERTAIN');
CREATE FUNCTION finance_deltas(kind text,amount numeric,bucket text,cash_backed boolean)
 RETURNS TABLE(unapplied numeric,credit numeric,settlement numeric,obligation numeric,cash numeric,restricted numeric)
 LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path=pg_catalog AS $$ SELECT
 CASE WHEN kind IN ('PAYMENT_ORIGIN','UNALLOCATION','PAYMENT_ADJUSTMENT') THEN amount WHEN kind IN ('PAYMENT_REVERSAL','ALLOCATION','CREDIT_CONVERT') THEN -amount WHEN kind='REFUND_PAID' AND bucket='UNAPPLIED' THEN -amount WHEN kind='REFUND_RETURNED' AND bucket='UNAPPLIED' THEN amount ELSE 0 END,
 CASE WHEN kind IN ('CREDIT_GRANT','CREDIT_CONVERT') THEN amount WHEN kind IN ('CREDIT_APPLY','CREDIT_DECREASE') THEN -amount WHEN kind='REFUND_PAID' AND bucket='CREDIT' THEN -amount WHEN kind='REFUND_RETURNED' AND bucket='CREDIT' THEN amount ELSE 0 END,
 CASE WHEN kind IN ('ALLOCATION','CREDIT_APPLY') THEN amount WHEN kind='UNALLOCATION' THEN -amount ELSE 0 END,
 CASE WHEN kind IN ('PURCHASE_CHARGE','RECEIVABLE_ADJUSTMENT') THEN amount ELSE 0 END,
 CASE WHEN kind IN ('PAYMENT_ORIGIN','REFUND_RETURNED','PAYMENT_ADJUSTMENT') THEN amount WHEN kind IN ('PAYMENT_REVERSAL','REFUND_PAID') THEN -amount ELSE 0 END,
 CASE WHEN kind='CREDIT_DECREASE' AND cash_backed THEN amount ELSE 0 END;
 $$;
CREATE VIEW finance_source AS
 SELECT p.id,p.client_id,'SAR'::varchar(3) AS currency,'PURCHASE_CHARGE'::text AS kind,'PURCHASE_CHARGE'::text AS effective_kind,
  CASE WHEN jsonb_typeof(p.terms->'price')='string' AND p.terms->>'price' ~ '^(0|[1-9][0-9]{0,14})[.][0-9]{2}$' AND p.terms->>'currency'='SAR' THEN (p.terms->>'price')::numeric END AS amount,NULL::uuid AS payment_id,NULL::uuid AS credit_lot_id,p.id AS purchase_id,NULL::uuid AS installment_id,NULL::uuid AS refund_id,NULL::uuid AS original_allocation_id,NULL::uuid AS original_entry_id,NULL::text AS bucket,p.accepted_by AS actor_id,p.accepted_at AS created_at
 FROM purchase p WHERE p.type='POSITIVE_PRICE'
 UNION ALL SELECT a.id,p.client_id,p.currency,'PAYMENT_ORIGIN','PAYMENT_ORIGIN',p.amount,p.id,NULL,NULL,NULL,NULL,NULL,NULL,NULL,a.actor_id,a.created_at FROM payment_authorization a JOIN payment p ON p.id=a.payment_id
 UNION ALL SELECT a.id,p.client_id,a.currency,'ALLOCATION','ALLOCATION',a.amount,a.payment_id,NULL,a.purchase_id,a.installment_id,NULL,a.id,NULL,NULL,a.allocated_by,a.created_at FROM payment_allocation a JOIN payment p ON p.id=a.payment_id
 UNION ALL SELECT e.id,e.client_id,e.currency,e.kind,CASE WHEN e.kind='REVERSAL' THEN original.kind ELSE e.kind END,e.amount,e.payment_id,e.credit_lot_id,e.purchase_id,e.installment_id,e.refund_id,e.original_allocation_id,e.original_entry_id,e.bucket,e.actor_id,e.created_at FROM finance_entry e LEFT JOIN finance_entry original ON original.id=e.original_entry_id;
CREATE VIEW financial_posting AS SELECT s.*,d.unapplied AS unapplied_delta,d.credit AS credit_delta,d.settlement AS settlement_delta,d.obligation AS obligation_delta,d.cash AS cash_delta,d.restricted AS restricted_delta
 FROM finance_source s CROSS JOIN LATERAL finance_deltas(s.effective_kind,s.amount,s.bucket,s.payment_id IS NOT NULL) d;
CREATE VIEW payment_position AS SELECT p.id,p.client_id,p.amount,p.currency,a.id IS NOT NULL AS authorized,
 COALESCE(e.unapplied,0) AS unapplied_amount,COALESCE(h.amount,0) AS held_amount,
 CASE WHEN a.id IS NOT NULL THEN COALESCE(e.unapplied,0)-COALESCE(h.amount,0) ELSE 0 END AS available_amount,
 COALESCE(e.credit,0) AS credit_amount,COALESCE(e.settlement,0) AS settled_amount,
 COALESCE(e.restricted,0) AS restricted_amount,COALESCE(e.cash,0) AS net_cash_amount,CASE WHEN a.id IS NOT NULL THEN p.amount+COALESCE(e.principal_adjustment,0) ELSE 0 END AS effective_principal
 FROM payment p LEFT JOIN payment_authorization a ON a.payment_id=p.id
 LEFT JOIN LATERAL(SELECT sum(unapplied_delta) AS unapplied,sum(credit_delta) AS credit,sum(settlement_delta) AS settlement,sum(restricted_delta) AS restricted,sum(cash_delta) AS cash,sum(CASE WHEN effective_kind='PAYMENT_ADJUSTMENT' THEN amount ELSE 0 END) AS principal_adjustment FROM financial_posting WHERE payment_id=p.id)e ON true
 LEFT JOIN LATERAL(SELECT sum(amount) AS amount FROM refund_hold WHERE payment_id=p.id AND bucket='UNAPPLIED')h ON true;
CREATE VIEW credit_position AS SELECT l.*,COALESCE(e.amount,0) AS balance_amount,COALESCE(h.amount,0) AS held_amount,COALESCE(e.amount,0)-COALESCE(h.amount,0) AS available_amount
 FROM credit_lot l LEFT JOIN LATERAL(SELECT sum(credit_delta) AS amount FROM financial_posting WHERE credit_lot_id=l.id)e ON true
 LEFT JOIN LATERAL(SELECT sum(amount) AS amount FROM refund_hold WHERE credit_lot_id=l.id AND bucket='CREDIT')h ON true;
CREATE VIEW purchase_position AS SELECT p.id,p.client_id,COALESCE(e.obligation,0) AS obligation_amount,COALESCE(e.settlement,0) AS settled_amount,COALESCE(e.obligation,0)-COALESCE(e.settlement,0) AS outstanding_amount,
 COALESCE(e.eligible_settlement,0) AS eligible_settled_amount
 FROM purchase p LEFT JOIN LATERAL(SELECT sum(obligation_delta) AS obligation,sum(settlement_delta) AS settlement,
  sum(CASE WHEN payment_id IS NULL OR EXISTS(SELECT 1 FROM payment_authorization WHERE payment_id=financial_posting.payment_id) THEN settlement_delta ELSE 0 END) AS eligible_settlement
  FROM financial_posting WHERE purchase_id=p.id)e ON true;
CREATE OR REPLACE VIEW installment_position AS SELECT i.*,
 COALESCE(d.due_on,i.original_due_on) AS effective_due_on,COALESCE(d.revision,0) AS due_revision,
 COALESCE(e.settlement,0) AS paid_amount,i.scheduled_amount+COALESCE(e.adjustment,0)-COALESCE(e.settlement,0) AS outstanding_amount,
 i.scheduled_amount+COALESCE(e.adjustment,0) AS obligation_amount
 FROM installment i LEFT JOIN LATERAL(SELECT due_on,revision FROM installment_due_revision WHERE installment_id=i.id ORDER BY revision DESC LIMIT 1)d ON true
 LEFT JOIN LATERAL(SELECT sum(settlement_delta) AS settlement,sum(obligation_delta) AS adjustment FROM financial_posting WHERE installment_id=i.id)e ON true;

CREATE FUNCTION lock_finance_record(kind text,record_id uuid) RETURNS boolean
 LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF kind='credit' THEN PERFORM id FROM public.credit_lot WHERE id=record_id FOR UPDATE;
 ELSIF kind='refund' THEN PERFORM id FROM public.refund_case WHERE id=record_id FOR UPDATE;
 ELSIF kind='correction' THEN PERFORM id FROM public.financial_correction WHERE id=record_id FOR UPDATE;
 ELSE RAISE EXCEPTION 'Unknown finance lock'; END IF;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION lock_finance_record(text,uuid),finance_deltas(text,numeric,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION lock_finance_record(text,uuid),finance_deltas(text,numeric,text,boolean) TO studio_api;
CREATE FUNCTION guard_finance_entry() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE actual_kind text; original record; receipt record; lot record; target record; source record; decision record; deltas record; position record; total numeric; changed numeric;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Finance requires READ COMMITTED' USING ERRCODE='0A000'; END IF;
 PERFORM client_id FROM public.finance_account WHERE client_id=NEW.client_id AND currency=NEW.currency FOR NO KEY UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Finance account missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND role='ADMIN' AND account_state='ACTIVE') THEN RAISE EXCEPTION 'Admin source required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=NEW.audit_id AND actor_id=NEW.actor_id AND action::text='FINANCE_POSTED' AND target_type::text='FINANCE_ENTRY' AND target_id=NEW.id) THEN RAISE EXCEPTION 'Posting audit mismatch'; END IF;
 IF NEW.payment_id IS NOT NULL THEN
  SELECT * INTO receipt FROM public.payment WHERE id=NEW.payment_id FOR NO KEY UPDATE;
  IF receipt.client_id IS DISTINCT FROM NEW.client_id THEN RAISE EXCEPTION 'Payment Client mismatch'; END IF;
 END IF;
 IF NEW.credit_lot_id IS NOT NULL THEN
  PERFORM public.lock_finance_record('credit',NEW.credit_lot_id);
  SELECT * INTO lot FROM public.credit_lot WHERE id=NEW.credit_lot_id;
  IF lot.client_id IS DISTINCT FROM NEW.client_id OR lot.payment_id IS DISTINCT FROM NEW.payment_id THEN RAISE EXCEPTION 'Credit provenance mismatch'; END IF;
 END IF;
 IF NEW.purchase_id IS NOT NULL THEN
  PERFORM public.lock_purchase_for_activation(NEW.purchase_id);
  SELECT * INTO target FROM public.purchase WHERE id=NEW.purchase_id;
  IF target.client_id IS DISTINCT FROM NEW.client_id THEN RAISE EXCEPTION 'Purchase Client mismatch'; END IF;
  IF jsonb_typeof(target.terms->'price') IS DISTINCT FROM 'string' OR target.terms->>'price' !~ '^(0|[1-9][0-9]{0,14})[.][0-9]{2}$' OR target.terms->>'currency' IS DISTINCT FROM 'SAR' THEN RAISE EXCEPTION 'Frozen purchase requires review' USING ERRCODE='SF011'; END IF;
 END IF;
 IF NEW.installment_id IS NOT NULL THEN PERFORM public.lock_installment(NEW.installment_id); END IF;
 IF NEW.refund_id IS NOT NULL THEN
  PERFORM public.lock_finance_record('refund',NEW.refund_id);
  SELECT * INTO source FROM public.refund_case WHERE id=NEW.refund_id;
  IF (source.client_id,source.payment_id,source.credit_lot_id,source.bucket) IS DISTINCT FROM (NEW.client_id,NEW.payment_id,NEW.credit_lot_id,NEW.bucket) THEN RAISE EXCEPTION 'Refund source mismatch'; END IF;
 END IF;
 IF NEW.kind='REVERSAL' THEN
  SELECT * INTO original FROM public.finance_entry WHERE id=NEW.original_entry_id;
  IF original.kind IN ('REVERSAL','REFUND_PAID','REFUND_RETURNED') OR original.amount IS NULL OR NEW.amount<>-original.amount OR
   (NEW.client_id,NEW.payment_id,NEW.credit_lot_id,NEW.purchase_id,NEW.installment_id,NEW.refund_id,NEW.original_allocation_id,NEW.bucket)
   IS DISTINCT FROM (original.client_id,original.payment_id,original.credit_lot_id,original.purchase_id,original.installment_id,original.refund_id,original.original_allocation_id,original.bucket)
   THEN RAISE EXCEPTION 'Invalid source reversal'; END IF;
  IF NEW.correction_id IS NULL THEN RAISE EXCEPTION 'Reversal authorization required'; END IF;
  actual_kind:=original.kind;
 ELSE actual_kind:=NEW.kind; END IF;
 IF NEW.correction_id IS NOT NULL THEN
  SELECT d.* INTO decision FROM public.correction_decision d WHERE d.correction_id=NEW.correction_id AND d.decision='APPROVED';
  SELECT * INTO original FROM public.financial_correction WHERE id=NEW.correction_id;
  IF decision.id IS NULL OR decision.actor_id<>NEW.actor_id OR original.client_id<>NEW.client_id OR original.amount<>NEW.amount OR
   NOT ((original.kind='UNALLOCATE' AND NEW.kind='UNALLOCATION' AND original.allocation_id=NEW.original_allocation_id)
    OR(original.kind='REVERSE_ENTRY' AND NEW.kind='REVERSAL' AND original.original_entry_id=NEW.original_entry_id)
    OR(original.kind='REVERSE_PAYMENT' AND NEW.kind='PAYMENT_REVERSAL' AND original.payment_id=NEW.payment_id)
    OR(original.kind='PAYMENT_ADJUSTMENT' AND NEW.kind='PAYMENT_ADJUSTMENT' AND original.payment_id=NEW.payment_id)
    OR(original.kind='RECEIVABLE_ADJUSTMENT' AND NEW.kind='RECEIVABLE_ADJUSTMENT' AND original.purchase_id=NEW.purchase_id AND original.installment_id IS NOT DISTINCT FROM NEW.installment_id))
   THEN RAISE EXCEPTION 'Correction authorization mismatch'; END IF;
 END IF;
 -- Closed source matrix, shared by ordinary entries and exact inverses.
 IF actual_kind='UNALLOCATION' THEN
  SELECT * INTO original FROM public.payment_allocation WHERE id=NEW.original_allocation_id;
  IF original.id IS NULL OR NEW.credit_lot_id IS NOT NULL OR NEW.refund_id IS NOT NULL OR NEW.bucket IS NOT NULL OR
   (original.payment_id,original.purchase_id,original.installment_id) IS DISTINCT FROM(NEW.payment_id,NEW.purchase_id,NEW.installment_id) THEN RAISE EXCEPTION 'Unallocation source mismatch'; END IF;
  SELECT COALESCE(sum(amount),0) INTO total FROM public.finance_source WHERE original_allocation_id=original.id AND effective_kind='UNALLOCATION';
  IF total+NEW.amount<0 OR total+NEW.amount>original.amount THEN RAISE EXCEPTION 'Unallocation exceeds original'; END IF;
 ELSIF actual_kind IN ('CREDIT_GRANT','CREDIT_CONVERT','CREDIT_APPLY','CREDIT_DECREASE') THEN
  IF NEW.credit_lot_id IS NULL OR NEW.refund_id IS NOT NULL OR NEW.bucket IS NOT NULL OR NEW.original_allocation_id IS NOT NULL THEN RAISE EXCEPTION 'Credit source required'; END IF;
  IF actual_kind='CREDIT_GRANT' AND lot.kind<>'MANUAL' THEN RAISE EXCEPTION 'Manual credit provenance required'; END IF;
  IF actual_kind='CREDIT_CONVERT' AND lot.kind<>'CASH' THEN RAISE EXCEPTION 'Cash credit provenance required'; END IF;
  IF (actual_kind='CREDIT_APPLY') IS DISTINCT FROM(NEW.purchase_id IS NOT NULL) THEN RAISE EXCEPTION 'Credit target mismatch'; END IF;
 ELSIF actual_kind='RECEIVABLE_ADJUSTMENT' THEN
  IF NEW.purchase_id IS NULL OR NEW.payment_id IS NOT NULL OR NEW.credit_lot_id IS NOT NULL OR NEW.refund_id IS NOT NULL OR NEW.original_allocation_id IS NOT NULL OR NEW.bucket IS NOT NULL OR NEW.correction_id IS NULL THEN RAISE EXCEPTION 'Receivable source mismatch'; END IF;
 ELSIF actual_kind='PAYMENT_ADJUSTMENT' THEN
  IF EXISTS(SELECT 1 FROM public.finance_source WHERE payment_id=NEW.payment_id AND effective_kind='PAYMENT_REVERSAL' GROUP BY payment_id HAVING sum(amount)<>0) THEN RAISE EXCEPTION 'Reverse payment correction before adjusting principal'; END IF;
  IF NEW.payment_id IS NULL OR NEW.purchase_id IS NOT NULL OR NEW.credit_lot_id IS NOT NULL OR NEW.refund_id IS NOT NULL OR NEW.original_allocation_id IS NOT NULL OR NEW.bucket IS NOT NULL OR NEW.correction_id IS NULL THEN RAISE EXCEPTION 'Receipt correction source mismatch'; END IF;
  IF NEW.kind<>'REVERSAL' AND NOT(COALESCE(length(btrim(NEW.evidence_ref)),0)>0 OR COALESCE(length(btrim(NEW.evidence_exception_reason)),0)>0) THEN RAISE EXCEPTION 'Correcting receipt evidence required'; END IF;
 ELSIF actual_kind='PAYMENT_REVERSAL' THEN
  IF NEW.payment_id IS NULL OR abs(NEW.amount)<>(SELECT effective_principal FROM public.payment_position WHERE id=NEW.payment_id) OR NEW.purchase_id IS NOT NULL OR NEW.credit_lot_id IS NOT NULL OR NEW.refund_id IS NOT NULL OR NEW.original_allocation_id IS NOT NULL OR NEW.bucket IS NOT NULL OR NEW.correction_id IS NULL THEN RAISE EXCEPTION 'Payment reversal source mismatch'; END IF;
  IF NEW.kind<>'REVERSAL' THEN
   SELECT * INTO position FROM public.payment_position WHERE id=NEW.payment_id;
   IF position.available_amount<>position.effective_principal OR position.credit_amount<>0 OR position.settled_amount<>0 OR position.restricted_amount<>0 THEN RAISE EXCEPTION 'Resolve payment dependencies before reversing'; END IF;
  END IF;
 ELSIF actual_kind='REFUND_PAID' THEN
  SELECT * INTO original FROM public.refund_resolution WHERE id=NEW.resolution_id AND refund_id=NEW.refund_id AND state IN ('PAID','PARTIAL');
  IF original.id IS NULL OR original.actual_amount<>NEW.amount OR NEW.purchase_id IS NOT NULL OR NEW.original_allocation_id IS NOT NULL OR NEW.original_entry_id IS NOT NULL OR NEW.correction_id IS NOT NULL THEN RAISE EXCEPTION 'Actual payout source required'; END IF;
 ELSIF actual_kind='REFUND_RETURNED' THEN
  SELECT * INTO original FROM public.finance_entry WHERE id=NEW.original_entry_id AND kind='REFUND_PAID';
  IF original.id IS NULL OR(NEW.client_id,NEW.payment_id,NEW.credit_lot_id,NEW.refund_id,NEW.bucket) IS DISTINCT FROM(original.client_id,original.payment_id,original.credit_lot_id,original.refund_id,original.bucket)
   OR NEW.purchase_id IS NOT NULL OR NEW.original_allocation_id IS NOT NULL OR NEW.correction_id IS NOT NULL OR NEW.resolution_id IS NOT NULL
   OR NEW.effective_at IS NULL OR NEW.effective_at<original.effective_at OR NEW.effective_at>clock_timestamp() OR NOT(COALESCE(length(btrim(NEW.evidence_ref)),0)>0 OR COALESCE(length(btrim(NEW.evidence_exception_reason)),0)>0) THEN RAISE EXCEPTION 'Returned payout evidence required'; END IF;
  SELECT COALESCE(sum(amount),0) INTO total FROM public.finance_entry WHERE original_entry_id=original.id AND kind='REFUND_RETURNED';
  IF total+NEW.amount>original.amount THEN RAISE EXCEPTION 'Return exceeds actual payout'; END IF;
 ELSE RAISE EXCEPTION 'Unknown financial kind'; END IF;
 IF NEW.resolution_id IS NOT NULL AND NEW.kind<>'REFUND_PAID' THEN RAISE EXCEPTION 'Unexpected payout resolution'; END IF;
 IF NEW.payment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.payment_authorization WHERE payment_id=NEW.payment_id)
  AND NOT(NEW.kind='UNALLOCATION' AND NEW.amount>0) THEN RAISE EXCEPTION 'Payment authorization required' USING ERRCODE='SF010'; END IF;
 SELECT * INTO deltas FROM public.finance_deltas(actual_kind,NEW.amount,NEW.bucket,NEW.payment_id IS NOT NULL);
 IF NEW.payment_id IS NOT NULL THEN
  SELECT * INTO position FROM public.payment_position WHERE id=NEW.payment_id;
  IF position.authorized AND position.available_amount+deltas.unapplied<0 THEN RAISE EXCEPTION 'Insufficient unapplied funds' USING ERRCODE='SF001'; END IF;
  changed:=position.effective_principal+CASE WHEN actual_kind='PAYMENT_ADJUSTMENT' THEN NEW.amount ELSE 0 END;
  IF changed<0 OR changed>=1000000000000000 OR position.net_cash_amount+deltas.cash<0 OR position.net_cash_amount+deltas.cash>changed THEN RAISE EXCEPTION 'Cash principal cap' USING ERRCODE='SF002'; END IF;
 END IF;
 IF NEW.credit_lot_id IS NOT NULL THEN
  SELECT * INTO position FROM public.credit_position WHERE id=NEW.credit_lot_id;
  IF position.available_amount+deltas.credit<0 THEN RAISE EXCEPTION 'Insufficient credit' USING ERRCODE='SF003'; END IF;
 END IF;
 IF NEW.purchase_id IS NOT NULL THEN
  SELECT * INTO position FROM public.purchase_position WHERE id=NEW.purchase_id;
  IF position.obligation_amount+deltas.obligation<0 OR position.outstanding_amount+deltas.obligation-deltas.settlement<0 THEN RAISE EXCEPTION 'Purchase obligation/settlement cap' USING ERRCODE='SF004'; END IF;
  IF EXISTS(SELECT 1 FROM public.installment_plan WHERE purchase_id=NEW.purchase_id) AND NEW.installment_id IS NULL THEN RAISE EXCEPTION 'Installment required' USING ERRCODE='SF005'; END IF;
 END IF;
 IF NEW.installment_id IS NOT NULL THEN
  SELECT * INTO position FROM public.installment_position WHERE id=NEW.installment_id;
  IF position.outstanding_amount+deltas.obligation-deltas.settlement<0 OR position.obligation_amount+deltas.obligation<0 THEN RAISE EXCEPTION 'Installment obligation/settlement cap' USING ERRCODE='SF006'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_finance_entry BEFORE INSERT ON finance_entry FOR EACH ROW EXECUTE FUNCTION guard_finance_entry();
CREATE UNIQUE INDEX finance_return_identity ON finance_entry(payment_id,evidence_ref) WHERE kind='REFUND_RETURNED' AND evidence_ref IS NOT NULL;
CREATE UNIQUE INDEX credit_one_origin ON finance_entry(credit_lot_id) WHERE kind IN ('CREDIT_GRANT','CREDIT_CONVERT');
DROP INDEX finance_one_payment_reversal;

CREATE FUNCTION guard_payment_authorization() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE p record;
BEGIN
 SELECT * INTO p FROM public.payment WHERE id=NEW.payment_id;
 PERFORM client_id FROM public.finance_account WHERE client_id=p.client_id FOR NO KEY UPDATE;
 PERFORM id FROM public.payment WHERE id=NEW.payment_id FOR NO KEY UPDATE;
 SELECT * INTO p FROM public.payment WHERE id=NEW.payment_id;
 IF p.status<>'VERIFIED' OR NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND role='ADMIN' AND account_state='ACTIVE') THEN RAISE EXCEPTION 'Verified receipt and Admin required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.payment_identity_claim WHERE payment_id=NEW.payment_id) AND COALESCE(length(btrim(NEW.evidence_exception_reason)),0)=0 THEN RAISE EXCEPTION 'Provisional receipt review required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=NEW.audit_id AND action::text='PAYMENT_AUTHORIZED' AND target_type::text='PAYMENT_AUTHORIZATION' AND target_id=NEW.id AND actor_id=NEW.actor_id) THEN RAISE EXCEPTION 'Authorization audit mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_payment_authorization BEFORE INSERT ON payment_authorization FOR EACH ROW EXECUTE FUNCTION guard_payment_authorization();
CREATE FUNCTION guard_financial_workflow_commit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_TABLE_NAME='correction_decision' AND NEW.decision='APPROVED' THEN
  IF NOT EXISTS(SELECT 1 FROM public.finance_entry WHERE correction_id=NEW.correction_id) THEN RAISE EXCEPTION 'Correction authorization and posting must commit together'; END IF;
 ELSIF TG_TABLE_NAME='refund_resolution' AND NEW.state IN ('PAID','PARTIAL') THEN
  IF NOT EXISTS(SELECT 1 FROM public.finance_entry WHERE resolution_id=NEW.id AND amount=NEW.actual_amount AND kind='REFUND_PAID') THEN RAISE EXCEPTION 'Payout resolution and posting must commit together'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER correction_requires_post AFTER INSERT ON correction_decision DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION guard_financial_workflow_commit();
CREATE CONSTRAINT TRIGGER refund_requires_post AFTER INSERT ON refund_resolution DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION guard_financial_workflow_commit();

CREATE FUNCTION guard_refund_workflow() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE r record; d record; x record; available numeric; terminal boolean;
BEGIN
 SELECT * INTO r FROM public.refund_case WHERE id=NEW.refund_id;
 PERFORM client_id FROM public.finance_account WHERE client_id=r.client_id FOR NO KEY UPDATE;
 PERFORM id FROM public.payment WHERE id=r.payment_id FOR NO KEY UPDATE;
 IF r.credit_lot_id IS NOT NULL THEN PERFORM public.lock_finance_record('credit',r.credit_lot_id); END IF;
 PERFORM public.lock_finance_record('refund',r.id);
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND role='ADMIN' AND account_state='ACTIVE') THEN RAISE EXCEPTION 'Admin refund authority required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.audit_log a WHERE a.id=NEW.audit_id AND a.actor_id=NEW.actor_id AND a.target_type::text='REFUND_CASE' AND a.target_id=r.id
  AND a.action::text=CASE TG_TABLE_NAME WHEN 'refund_decision' THEN 'REFUND_DECIDED' WHEN 'refund_execution' THEN 'REFUND_EXECUTION_CLAIMED' ELSE 'REFUND_RESOLVED' END) THEN RAISE EXCEPTION 'Refund workflow audit mismatch'; END IF;
 SELECT * INTO d FROM public.refund_decision WHERE refund_id=r.id;
 SELECT EXISTS(SELECT 1 FROM public.refund_resolution WHERE refund_id=r.id AND state<>'UNCERTAIN') INTO terminal;
 IF TG_TABLE_NAME='refund_decision' THEN
  IF NEW.amount>r.requested_amount THEN RAISE EXCEPTION 'Approval exceeds request'; END IF;
  IF NEW.decision='APPROVED' THEN
   IF NOT EXISTS(SELECT 1 FROM public.payment_authorization WHERE payment_id=r.payment_id) THEN RAISE EXCEPTION 'Payment authorization required'; END IF;
   IF r.bucket='UNAPPLIED' THEN SELECT available_amount INTO available FROM public.payment_position WHERE id=r.payment_id;
   ELSE
    SELECT available_amount INTO available FROM public.credit_position WHERE id=r.credit_lot_id AND kind='CASH' AND payment_id=r.payment_id AND client_id=r.client_id;
   END IF;
   IF available IS NULL OR available<NEW.amount THEN RAISE EXCEPTION 'Refund source unavailable' USING ERRCODE='SF007'; END IF;
  END IF;
 ELSIF TG_TABLE_NAME='refund_execution' THEN
  IF d.decision IS DISTINCT FROM 'APPROVED' OR terminal THEN RAISE EXCEPTION 'Refund not reserved'; END IF;
 ELSIF TG_TABLE_NAME='refund_resolution' THEN
  IF d.decision IS DISTINCT FROM 'APPROVED' OR terminal THEN RAISE EXCEPTION 'Refund already resolved or not reserved'; END IF;
  SELECT * INTO x FROM public.refund_execution WHERE refund_id=r.id;
  IF NEW.state='VOIDED' THEN IF x.id IS NOT NULL THEN RAISE EXCEPTION 'Claimed payout requires actual reconciliation'; END IF;
  ELSE IF x.id IS NULL THEN RAISE EXCEPTION 'Execution claim required'; END IF; END IF;
  IF NEW.actual_amount>d.amount OR (NEW.state='PAID' AND NEW.actual_amount<>d.amount) OR (NEW.state='PARTIAL' AND NEW.actual_amount>=d.amount) THEN RAISE EXCEPTION 'Actual payout amount mismatch'; END IF;
  IF NEW.payout_at IS NOT NULL AND(NEW.payout_at<x.created_at OR NEW.payout_at>clock_timestamp()) THEN RAISE EXCEPTION 'Actual payout time mismatch'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_refund_decision BEFORE INSERT ON refund_decision FOR EACH ROW EXECUTE FUNCTION guard_refund_workflow();
CREATE TRIGGER guard_refund_execution BEFORE INSERT ON refund_execution FOR EACH ROW EXECUTE FUNCTION guard_refund_workflow();
CREATE TRIGGER guard_refund_resolution BEFORE INSERT ON refund_resolution FOR EACH ROW EXECUTE FUNCTION guard_refund_workflow();
CREATE FUNCTION guard_refund_request() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE p record; l record;
BEGIN
 PERFORM client_id FROM public.finance_account WHERE client_id=NEW.client_id FOR NO KEY UPDATE;
 SELECT * INTO p FROM public.payment WHERE id=NEW.payment_id FOR NO KEY UPDATE;
 IF p.client_id IS DISTINCT FROM NEW.client_id OR NEW.requested_amount>GREATEST(p.amount,(SELECT effective_principal FROM public.payment_position WHERE id=NEW.payment_id)) THEN RAISE EXCEPTION 'Refund receipt scope/amount mismatch'; END IF;
 IF NEW.bucket='CREDIT' THEN
  SELECT * INTO l FROM public.credit_lot WHERE id=NEW.credit_lot_id;
  IF l.kind IS DISTINCT FROM 'CASH' OR(l.payment_id,l.client_id) IS DISTINCT FROM(NEW.payment_id,NEW.client_id) THEN RAISE EXCEPTION 'Cash credit provenance required'; END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND account_state='ACTIVE' AND(role='ADMIN' OR(role='CLIENT' AND id=NEW.client_id AND NEW.bucket='UNAPPLIED'))) THEN RAISE EXCEPTION 'Refund request authority required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=NEW.audit_id AND actor_id=NEW.actor_id AND action::text='REFUND_REQUESTED' AND target_type::text='REFUND_CASE' AND target_id=NEW.id) THEN RAISE EXCEPTION 'Refund request audit mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_refund_request BEFORE INSERT ON refund_case FOR EACH ROW EXECUTE FUNCTION guard_refund_request();
CREATE FUNCTION guard_correction_source() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE original record; allowed boolean;
BEGIN
 PERFORM client_id FROM public.finance_account WHERE client_id=NEW.client_id FOR NO KEY UPDATE;
 SELECT EXISTS(SELECT 1 FROM public.app_user u WHERE u.id=NEW.actor_id AND u.account_state='ACTIVE' AND(u.role='ADMIN' OR(u.role='STAFF' AND EXISTS(SELECT 1 FROM public.staff_grant g WHERE g.staff_user_id=u.id AND g.permission::text='payment.correction.request' AND g.revoked_at IS NULL)))) INTO allowed;
 IF NOT allowed THEN RAISE EXCEPTION 'Correction request authority required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=NEW.audit_id AND actor_id=NEW.actor_id AND action::text='CORRECTION_REQUESTED' AND target_type::text='FINANCIAL_CORRECTION' AND target_id=NEW.id) THEN RAISE EXCEPTION 'Correction request audit mismatch'; END IF;
 IF NEW.kind='UNALLOCATE' THEN
  SELECT a.*,p.client_id INTO original FROM public.payment_allocation a JOIN public.payment p ON p.id=a.payment_id WHERE a.id=NEW.allocation_id;
  IF original.id IS NULL OR original.client_id<>NEW.client_id OR NEW.amount>original.amount OR(NEW.payment_id,NEW.purchase_id,NEW.installment_id) IS DISTINCT FROM(original.payment_id,original.purchase_id,original.installment_id) THEN RAISE EXCEPTION 'Correction allocation mismatch'; END IF;
 ELSIF NEW.kind='REVERSE_ENTRY' THEN
  SELECT * INTO original FROM public.finance_entry WHERE id=NEW.original_entry_id;
  IF original.id IS NULL OR original.kind IN ('REVERSAL','REFUND_PAID','REFUND_RETURNED') OR original.client_id<>NEW.client_id OR NEW.amount<>-original.amount OR(NEW.payment_id,NEW.purchase_id,NEW.installment_id) IS DISTINCT FROM(original.payment_id,original.purchase_id,original.installment_id) THEN RAISE EXCEPTION 'Correction original mismatch'; END IF;
 ELSIF NEW.kind='REVERSE_PAYMENT' THEN
  SELECT * INTO original FROM public.payment WHERE id=NEW.payment_id;
  IF original.id IS NULL OR original.client_id<>NEW.client_id OR NEW.amount<>(SELECT effective_principal FROM public.payment_position WHERE id=NEW.payment_id) OR NEW.purchase_id IS NOT NULL OR NEW.installment_id IS NOT NULL THEN RAISE EXCEPTION 'Correction payment mismatch'; END IF;
 ELSIF NEW.kind='PAYMENT_ADJUSTMENT' THEN
  SELECT * INTO original FROM public.payment WHERE id=NEW.payment_id;
  IF original.id IS NULL OR original.client_id<>NEW.client_id OR NEW.purchase_id IS NOT NULL OR NEW.installment_id IS NOT NULL OR NOT(COALESCE(length(btrim(NEW.evidence_ref)),0)>0 OR COALESCE(length(btrim(NEW.evidence_exception_reason)),0)>0) THEN RAISE EXCEPTION 'Receipt correction source/evidence mismatch'; END IF;
 ELSE
  SELECT * INTO original FROM public.purchase WHERE id=NEW.purchase_id;
  IF original.id IS NULL OR original.client_id<>NEW.client_id OR abs(NEW.amount)>(original.terms->>'price')::numeric OR NEW.payment_id IS NOT NULL THEN RAISE EXCEPTION 'Correction receivable mismatch'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_correction_source BEFORE INSERT ON financial_correction FOR EACH ROW EXECUTE FUNCTION guard_correction_source();
CREATE FUNCTION guard_correction_workflow() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE c record;
BEGIN
 SELECT * INTO c FROM public.financial_correction WHERE id=NEW.correction_id;
 PERFORM client_id FROM public.finance_account WHERE client_id=c.client_id FOR NO KEY UPDATE;
 PERFORM public.lock_finance_record('correction',c.id);
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND role='ADMIN' AND account_state='ACTIVE') THEN RAISE EXCEPTION 'Admin correction authority required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.audit_log a WHERE a.id=NEW.audit_id AND a.actor_id=NEW.actor_id AND a.target_type::text='FINANCIAL_CORRECTION' AND a.target_id=c.id
  AND a.action::text=CASE TG_TABLE_NAME WHEN 'correction_initiation' THEN 'CORRECTION_INITIATED' ELSE 'CORRECTION_DECIDED' END) THEN RAISE EXCEPTION 'Correction workflow audit mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM public.correction_decision WHERE correction_id=c.id) THEN RAISE EXCEPTION 'Correction already decided'; END IF;
 IF TG_TABLE_NAME='correction_decision' THEN
  IF NEW.decision='APPROVED' AND NOT EXISTS(SELECT 1 FROM public.correction_initiation WHERE correction_id=c.id) THEN RAISE EXCEPTION 'Admin initiation required'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_correction_initiation BEFORE INSERT ON correction_initiation FOR EACH ROW EXECUTE FUNCTION guard_correction_workflow();
CREATE TRIGGER guard_correction_decision BEFORE INSERT ON correction_decision FOR EACH ROW EXECUTE FUNCTION guard_correction_workflow();
CREATE OR REPLACE FUNCTION guard_financial_workflow_commit() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_TABLE_NAME='correction_decision' THEN
  IF NEW.decision='APPROVED' AND NOT EXISTS(SELECT 1 FROM public.finance_entry WHERE correction_id=NEW.correction_id) THEN RAISE EXCEPTION 'Correction authorization and posting must commit together'; END IF;
 ELSIF TG_TABLE_NAME='refund_resolution' THEN
  IF NEW.state IN ('PAID','PARTIAL') AND NOT EXISTS(SELECT 1 FROM public.finance_entry WHERE resolution_id=NEW.id AND amount=NEW.actual_amount AND kind='REFUND_PAID') THEN RAISE EXCEPTION 'Payout resolution and posting must commit together'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION payment_guard_allocation() RETURNS trigger LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog AS $$
DECLARE receipt record; target record; scheduled record;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Payment allocation requires READ COMMITTED visibility' USING ERRCODE='0A000'; END IF;
 SELECT client_id INTO receipt FROM public.payment WHERE id=NEW.payment_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found' USING ERRCODE='SS001'; END IF;
 PERFORM client_id FROM public.finance_account WHERE client_id=receipt.client_id FOR NO KEY UPDATE;
 SELECT * INTO receipt FROM public.payment WHERE id=NEW.payment_id FOR NO KEY UPDATE;
 IF receipt.status<>'VERIFIED' THEN RAISE EXCEPTION 'Payment is not verified' USING ERRCODE='SS003'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.payment_authorization WHERE payment_id=NEW.payment_id) THEN RAISE EXCEPTION 'Payment authorization required' USING ERRCODE='SS010'; END IF;
 IF NOT public.lock_purchase_for_activation(NEW.purchase_id) THEN RAISE EXCEPTION 'Purchase not found' USING ERRCODE='SS002'; END IF;
 SELECT * INTO target FROM public.purchase_position WHERE id=NEW.purchase_id;
 IF target.client_id<>receipt.client_id THEN RAISE EXCEPTION 'Client mismatch' USING ERRCODE='SS004'; END IF;
 IF NEW.amount>(SELECT available_amount FROM public.payment_position WHERE id=NEW.payment_id) THEN RAISE EXCEPTION 'Insufficient receipt funds' USING ERRCODE='SS005'; END IF;
 IF NEW.amount>target.outstanding_amount THEN RAISE EXCEPTION 'Purchase would be overfunded' USING ERRCODE='SS006'; END IF;
 IF NEW.installment_id IS NULL THEN
  IF EXISTS(SELECT 1 FROM public.installment_plan WHERE purchase_id=NEW.purchase_id) THEN RAISE EXCEPTION 'Installment target required' USING ERRCODE='SS007'; END IF;
 ELSE
  PERFORM public.lock_installment(NEW.installment_id);
  SELECT * INTO scheduled FROM public.installment_position WHERE id=NEW.installment_id AND purchase_id=NEW.purchase_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Wrong installment' USING ERRCODE='SS008'; END IF;
  IF NEW.amount>scheduled.outstanding_amount THEN RAISE EXCEPTION 'Installment would be overfunded' USING ERRCODE='SS009'; END IF;
 END IF;
 NEW.currency:=receipt.currency;NEW.created_at:=clock_timestamp();RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION guard_installment_plan() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE total numeric; n integer; maximum integer; price numeric; position record;
BEGIN
 PERFORM public.lock_purchase_for_activation(NEW.purchase_id);
 SELECT(terms->>'price')::numeric INTO price FROM public.purchase WHERE id=NEW.purchase_id AND type='POSITIVE_PRICE';
 SELECT sum(scheduled_amount),count(*),max(sequence) INTO total,n,maximum FROM public.installment WHERE purchase_id=NEW.purchase_id;
 SELECT * INTO position FROM public.purchase_position WHERE id=NEW.purchase_id;
 IF price IS NULL OR total IS DISTINCT FROM price OR n NOT BETWEEN 1 AND 60 OR maximum<>n OR position.obligation_amount<>price THEN RAISE EXCEPTION 'installment plan must reconcile exactly'; END IF;
 IF EXISTS(SELECT 1 FROM public.financial_posting WHERE purchase_id=NEW.purchase_id AND installment_id IS NULL AND settlement_delta<>0 GROUP BY purchase_id HAVING sum(settlement_delta)<>0) THEN RAISE EXCEPTION 'existing funds require attribution'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON finance_account,receipt_namespace,payment_identity_claim,payment_authorization,credit_lot,financial_correction,correction_initiation,correction_decision,refund_case,refund_decision,refund_execution,refund_resolution,finance_entry,refund_hold,finance_source,financial_posting,payment_position,credit_position,purchase_position FROM PUBLIC,studio_api,studio_reporting,studio_worker;
GRANT SELECT,INSERT ON finance_account,receipt_namespace,payment_identity_claim,payment_authorization,credit_lot,financial_correction,correction_initiation,correction_decision,refund_case,refund_decision,refund_execution,refund_resolution,finance_entry TO studio_api;
GRANT UPDATE(lock_version) ON finance_account TO studio_api;
GRANT UPDATE(disabled_at) ON receipt_namespace TO studio_api;
GRANT SELECT ON refund_hold,finance_source,financial_posting,payment_position,credit_position,purchase_position TO studio_api;
CREATE FUNCTION guard_credit_origin() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.finance_entry e WHERE e.credit_lot_id=NEW.id AND e.kind=CASE NEW.kind WHEN 'MANUAL' THEN 'CREDIT_GRANT' ELSE 'CREDIT_CONVERT' END AND e.client_id=NEW.client_id AND e.payment_id IS NOT DISTINCT FROM NEW.payment_id AND e.actor_id=NEW.actor_id AND e.audit_id=NEW.audit_id) THEN RAISE EXCEPTION 'Credit lot and evidenced origin must commit together'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER credit_requires_origin AFTER INSERT ON credit_lot DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION guard_credit_origin();
REVOKE ALL ON FUNCTION guard_credit_origin() FROM PUBLIC;
REVOKE ALL ON FUNCTION guard_finance_entry(),guard_payment_authorization(),guard_financial_workflow_commit(),guard_refund_workflow(),guard_refund_request(),guard_correction_source(),guard_correction_workflow() FROM PUBLIC;
COMMIT;
