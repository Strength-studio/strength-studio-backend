CREATE FUNCTION public.studio_actor_can(actor uuid, action text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT 1 FROM public.app_user u WHERE u.id=actor AND u.account_state::text='ACTIVE' AND u.email_verified_at IS NOT NULL AND
 (u.role::text='ADMIN' OR (u.role::text='STAFF' AND EXISTS(SELECT 1 FROM public.staff_grant g WHERE g.staff_user_id=u.id AND g.permission::text=action AND g.revoked_at IS NULL AND g.approved_at IS NOT NULL))));
$$;
REVOKE ALL ON FUNCTION public.studio_actor_can(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_actor_can(uuid,text) TO studio_api;
CREATE OR REPLACE FUNCTION guard_entitlement_entry() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE m record; original record; a record; total bigint;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'ledger needs READ COMMITTED'; END IF;
 SELECT m0.*,p.terms,p.client_id INTO m FROM public.membership m0 JOIN public.purchase p ON p.id=m0.purchase_id WHERE m0.id=NEW.membership_id FOR NO KEY UPDATE OF m0;
 IF m.client_id IS DISTINCT FROM NEW.client_id THEN RAISE EXCEPTION 'client membership mismatch'; END IF;
 IF m.terms->>'kind'<>'SESSION' OR m.initial_session_allowance IS NULL THEN RAISE EXCEPTION 'no numeric entitlement for TIME/pending'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND role='ADMIN') THEN
  IF NOT (NEW.kind='INITIAL_GRANT' AND public.studio_actor_can(NEW.actor_id,'membership.activate') AND EXISTS(SELECT 1 FROM public.audit_log WHERE id=NEW.activation_audit_id AND redacted_details->>'overrideUsed'='false')) AND (NEW.kind NOT IN ('CONSUMPTION','REVERSAL') OR NOT EXISTS(
   SELECT 1 FROM public.attendance_verification v JOIN public.app_user u ON u.id=v.admin_id
   JOIN public.staff_grant g ON g.staff_user_id=u.id AND g.permission::text='attendance.verify' AND g.revoked_at IS NULL
   WHERE v.membership_id=NEW.membership_id AND v.admin_id=NEW.actor_id AND u.role::text='STAFF' AND u.account_state::text='ACTIVE'
    AND v.policy_ref='ABP-v1' AND v.details->>'auditId'=NEW.audit_id::text
    AND ((NEW.kind='CONSUMPTION' AND v.id=NEW.verification_id) OR (NEW.kind='REVERSAL' AND v.details->>'reversesEntryId'=NEW.reverses_id::text))
  )) THEN RAISE EXCEPTION 'Admin or explicitly authorized entitlement source required'; END IF;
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
CREATE OR REPLACE FUNCTION guard_finance_entry() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE actual_kind text; original record; receipt record; lot record; target record; source record; decision record; deltas record; position record; total numeric; changed numeric;
BEGIN
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'Finance requires READ COMMITTED' USING ERRCODE='0A000'; END IF;
 PERFORM client_id FROM public.finance_account WHERE client_id=NEW.client_id AND currency=NEW.currency FOR NO KEY UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Finance account missing'; END IF;
 IF NOT public.studio_actor_can(NEW.actor_id, CASE WHEN NEW.kind IN ('REFUND_PAID','REFUND_RETURNED') THEN 'refund.reconcile' ELSE '__admin_only_finance_post' END) THEN RAISE EXCEPTION 'Admin source required'; END IF;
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
CREATE OR REPLACE FUNCTION guard_payment_authorization() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE p record;
BEGIN
 SELECT * INTO p FROM public.payment WHERE id=NEW.payment_id;
 PERFORM client_id FROM public.finance_account WHERE client_id=p.client_id FOR NO KEY UPDATE;
 PERFORM id FROM public.payment WHERE id=NEW.payment_id FOR NO KEY UPDATE;
 SELECT * INTO p FROM public.payment WHERE id=NEW.payment_id;
 IF p.status<>'VERIFIED' OR NOT public.studio_actor_can(NEW.actor_id,'payment.authorize') THEN RAISE EXCEPTION 'Verified receipt and Admin required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.payment_identity_claim WHERE payment_id=NEW.payment_id) AND COALESCE(length(btrim(NEW.evidence_exception_reason)),0)=0 THEN RAISE EXCEPTION 'Provisional receipt review required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=NEW.audit_id AND action::text='PAYMENT_AUTHORIZED' AND target_type::text='PAYMENT_AUTHORIZATION' AND target_id=NEW.id AND actor_id=NEW.actor_id) THEN RAISE EXCEPTION 'Authorization audit mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION guard_refund_workflow() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE r record; d record; x record; available numeric; terminal boolean;
BEGIN
 SELECT * INTO r FROM public.refund_case WHERE id=NEW.refund_id;
 PERFORM client_id FROM public.finance_account WHERE client_id=r.client_id FOR NO KEY UPDATE;
 PERFORM id FROM public.payment WHERE id=r.payment_id FOR NO KEY UPDATE;
 IF r.credit_lot_id IS NOT NULL THEN PERFORM public.lock_finance_record('credit',r.credit_lot_id); END IF;
 PERFORM public.lock_finance_record('refund',r.id);
 IF NOT public.studio_actor_can(NEW.actor_id,CASE TG_TABLE_NAME WHEN 'refund_decision' THEN 'refund.decide' WHEN 'refund_execution' THEN 'refund.execute' ELSE 'refund.reconcile' END) THEN RAISE EXCEPTION 'Admin refund authority required'; END IF;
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
CREATE OR REPLACE FUNCTION guard_refund_request() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE p record; l record;
BEGIN
 PERFORM client_id FROM public.finance_account WHERE client_id=NEW.client_id FOR NO KEY UPDATE;
 SELECT * INTO p FROM public.payment WHERE id=NEW.payment_id FOR NO KEY UPDATE;
 IF p.client_id IS DISTINCT FROM NEW.client_id OR NEW.requested_amount>GREATEST(p.amount,(SELECT effective_principal FROM public.payment_position WHERE id=NEW.payment_id)) THEN RAISE EXCEPTION 'Refund receipt scope/amount mismatch'; END IF;
 IF NEW.bucket='CREDIT' THEN
  SELECT * INTO l FROM public.credit_lot WHERE id=NEW.credit_lot_id;
  IF l.kind IS DISTINCT FROM 'CASH' OR(l.payment_id,l.client_id) IS DISTINCT FROM(NEW.payment_id,NEW.client_id) THEN RAISE EXCEPTION 'Cash credit provenance required'; END IF;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND account_state='ACTIVE' AND(public.studio_actor_can(NEW.actor_id,'refund.request') OR(role='CLIENT' AND id=NEW.client_id AND NEW.bucket='UNAPPLIED'))) THEN RAISE EXCEPTION 'Refund request authority required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=NEW.audit_id AND actor_id=NEW.actor_id AND action::text='REFUND_REQUESTED' AND target_type::text='REFUND_CASE' AND target_id=NEW.id) THEN RAISE EXCEPTION 'Refund request audit mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION booking_change_decision_guard() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE r record; b record;
BEGIN
 SELECT * INTO r FROM public.booking_change_request WHERE id=NEW.request_id;
 IF NOT EXISTS(SELECT 1 FROM public.app_user WHERE id=NEW.actor_id AND account_state::text='ACTIVE' AND (public.studio_actor_can(NEW.actor_id,'booking.cancel.decide') OR public.studio_actor_can(NEW.actor_id,'booking.approve') OR (NEW.decision='REJECTED' AND public.studio_actor_can(NEW.actor_id,'schedule.manage') AND EXISTS(SELECT 1 FROM public.booking source_booking JOIN public.scheduled_session ss ON ss.id=source_booking.scheduled_session_id WHERE source_booking.id=r.booking_id AND (ss.cancelled_at IS NOT NULL OR EXISTS(SELECT 1 FROM public.scheduled_session target WHERE target.id=r.target_session_id AND target.cancelled_at IS NOT NULL)))) OR (id=r.client_id AND r.kind='CANCEL' AND r.policy_snapshot->'policy'->>'clientCancellation'='DIRECT'))) OR NOT EXISTS(SELECT 1 FROM public.audit_log WHERE id=NEW.audit_id AND actor_id=NEW.actor_id AND action::text='BOOKING_CHANGE_DECIDED' AND target_id=r.id) THEN RAISE EXCEPTION 'Admin decision source required'; END IF;
 IF NEW.decision='APPROVED' THEN
  SELECT * INTO b FROM public.booking WHERE id=r.booking_id;
  IF b.status::text<>'CANCELLED' THEN RAISE EXCEPTION 'Decision must atomically cancel original'; END IF;
  IF r.kind='RESCHEDULE' THEN
   IF NOT EXISTS(SELECT 1 FROM public.booking n WHERE n.id=NEW.replacement_booking_id AND n.client_id=r.client_id AND n.membership_id=b.membership_id AND n.scheduled_session_id=r.target_session_id AND n.status::text='CONFIRMED') THEN RAISE EXCEPTION 'Exact confirmed replacement required'; END IF;
  ELSIF NEW.replacement_booking_id IS NOT NULL THEN RAISE EXCEPTION 'Cancellation has no replacement'; END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.studio_schema_readiness()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
 SELECT jsonb_build_object(
 'expectedMigration', '20261205111000_staff_delegation_authority',
 'expectedApplied', EXISTS(
   SELECT 1 FROM public._prisma_migrations
   WHERE migration_name = '20261205111000_staff_delegation_authority'
     AND finished_at IS NOT NULL AND rolled_back_at IS NULL
 ),
 'unfinishedMigrations', (
   SELECT count(*)::text FROM public._prisma_migrations
   WHERE finished_at IS NULL AND rolled_back_at IS NULL
 ),
 'requiredTablesPresent', EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.staff_grant'::regclass AND attname='approved_at' AND NOT attisdropped) AND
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
