BEGIN;

-- 1. Narrow studio_api UPDATE privileges on Foundation tables to strictly mutable lifecycle columns (F-16)
REVOKE UPDATE ON public.auth_session, public.auth_token, public.staff_grant, public.idempotency_key FROM studio_api;
GRANT UPDATE (revoked_at) ON public.auth_session TO studio_api;
GRANT UPDATE (consumed_at) ON public.auth_token TO studio_api;
GRANT UPDATE (revoked_at, changed_by) ON public.staff_grant TO studio_api;
GRANT UPDATE (result_status, result_reference) ON public.idempotency_key TO studio_api;

-- 2. Enforce STAFF role integrity on staff_profile inserts/updates (F-16)
CREATE FUNCTION public.guard_staff_profile_role() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.app_user u
    WHERE u.id = NEW.user_id AND u.role = 'STAFF'
  ) THEN
    RAISE EXCEPTION 'staff_profile requires STAFF role user' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_staff_profile_role
  BEFORE INSERT OR UPDATE ON public.staff_profile
  FOR EACH ROW EXECUTE FUNCTION public.guard_staff_profile_role();

REVOKE ALL ON FUNCTION public.guard_staff_profile_role() FROM PUBLIC;

-- 3. Harden notification_outbox lease/channel CHECK constraints and provenance immutability (F-16)
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT conname, pg_get_constraintdef(oid) AS def
    FROM pg_constraint
    WHERE conrelid = 'public.notification_outbox'::regclass
      AND contype = 'c'
  LOOP
    IF c.def LIKE '%lease_id IS NOT NULL AND lease_until IS NOT NULL%'
       OR c.def LIKE '%channel%EMAIL%SUPPRESSED%' THEN
      EXECUTE format('ALTER TABLE public.notification_outbox DROP CONSTRAINT %I', c.conname);
    END IF;
  END LOOP;
END $$;

ALTER TABLE public.notification_outbox
  ADD CONSTRAINT notification_outbox_lease_strict_check
  CHECK (
    (state = 'LEASED' AND lease_id IS NOT NULL AND lease_until IS NOT NULL)
    OR (state <> 'LEASED' AND lease_id IS NULL AND lease_until IS NULL)
  );

CREATE FUNCTION public.guard_notification_outbox_immutable() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.audit_id IS DISTINCT FROM OLD.audit_id
    OR NEW.recipient_id IS DISTINCT FROM OLD.recipient_id
    OR NEW.category IS DISTINCT FROM OLD.category
    OR NEW.template_version IS DISTINCT FROM OLD.template_version
    OR NEW.resource_id IS DISTINCT FROM OLD.resource_id
    OR NEW.channel IS DISTINCT FROM OLD.channel
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'Notification outbox provenance fields are immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_notification_outbox_immutable
  BEFORE UPDATE ON public.notification_outbox
  FOR EACH ROW EXECUTE FUNCTION public.guard_notification_outbox_immutable();

REVOKE ALL ON FUNCTION public.guard_notification_outbox_immutable() FROM PUBLIC;

-- 4. Guard numeric cast of purchase.terms->>'price' in guard_correction_source() (F-16)
CREATE OR REPLACE FUNCTION public.guard_correction_source() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  original record;
  allowed boolean;
BEGIN
  PERFORM client_id FROM public.finance_account WHERE client_id = NEW.client_id FOR NO KEY UPDATE;
  SELECT EXISTS(
    SELECT 1 FROM public.app_user u
    WHERE u.id = NEW.actor_id AND u.account_state = 'ACTIVE'
      AND (u.role = 'ADMIN' OR (u.role = 'STAFF' AND EXISTS(
        SELECT 1 FROM public.staff_grant g
        WHERE g.staff_user_id = u.id AND g.permission::text = 'payment.correction.request' AND g.revoked_at IS NULL
      )))
  ) INTO allowed;
  IF NOT allowed THEN RAISE EXCEPTION 'Correction request authority required'; END IF;
  IF NOT EXISTS(
    SELECT 1 FROM public.audit_log
    WHERE id = NEW.audit_id AND actor_id = NEW.actor_id
      AND action::text = 'CORRECTION_REQUESTED'
      AND target_type::text = 'FINANCIAL_CORRECTION'
      AND target_id = NEW.id
  ) THEN RAISE EXCEPTION 'Correction request audit mismatch'; END IF;

  IF NEW.kind = 'UNALLOCATE' THEN
    SELECT a.*, p.client_id INTO original
    FROM public.payment_allocation a JOIN public.payment p ON p.id = a.payment_id
    WHERE a.id = NEW.allocation_id;
    IF original.id IS NULL OR original.client_id <> NEW.client_id OR NEW.amount > original.amount
       OR (NEW.payment_id, NEW.purchase_id, NEW.installment_id) IS DISTINCT FROM (original.payment_id, original.purchase_id, original.installment_id)
    THEN RAISE EXCEPTION 'Correction allocation mismatch'; END IF;
  ELSIF NEW.kind = 'REVERSE_ENTRY' THEN
    SELECT * INTO original FROM public.finance_entry WHERE id = NEW.original_entry_id;
    IF original.id IS NULL OR original.kind IN ('REVERSAL', 'REFUND_PAID', 'REFUND_RETURNED')
       OR original.client_id <> NEW.client_id OR NEW.amount <> -original.amount
       OR (NEW.payment_id, NEW.purchase_id, NEW.installment_id) IS DISTINCT FROM (original.payment_id, original.purchase_id, original.installment_id)
    THEN RAISE EXCEPTION 'Correction original mismatch'; END IF;
  ELSIF NEW.kind = 'REVERSE_PAYMENT' THEN
    SELECT * INTO original FROM public.payment WHERE id = NEW.payment_id;
    IF original.id IS NULL OR original.client_id <> NEW.client_id
       OR NEW.amount <> (SELECT effective_principal FROM public.payment_position WHERE id = NEW.payment_id)
       OR NEW.purchase_id IS NOT NULL OR NEW.installment_id IS NOT NULL
    THEN RAISE EXCEPTION 'Correction payment mismatch'; END IF;
  ELSIF NEW.kind = 'PAYMENT_ADJUSTMENT' THEN
    SELECT * INTO original FROM public.payment WHERE id = NEW.payment_id;
    IF original.id IS NULL OR original.client_id <> NEW.client_id
       OR NEW.purchase_id IS NOT NULL OR NEW.installment_id IS NOT NULL
       OR NOT (COALESCE(length(btrim(NEW.evidence_ref)), 0) > 0 OR COALESCE(length(btrim(NEW.evidence_exception_reason)), 0) > 0)
    THEN RAISE EXCEPTION 'Receipt correction source/evidence mismatch'; END IF;
  ELSE
    SELECT * INTO original FROM public.purchase WHERE id = NEW.purchase_id;
    IF original.id IS NULL OR original.client_id <> NEW.client_id OR NEW.payment_id IS NOT NULL THEN
      RAISE EXCEPTION 'Correction receivable mismatch';
    END IF;
    IF jsonb_typeof(original.terms->'price') IS DISTINCT FROM 'string'
       OR original.terms->>'price' !~ '^(0|[1-9][0-9]{0,14})[.][0-9]{2}$'
       OR original.terms->>'currency' IS DISTINCT FROM 'SAR'
    THEN
      RAISE EXCEPTION 'Frozen purchase requires review' USING ERRCODE = 'SF011';
    END IF;
    IF abs(NEW.amount) > (original.terms->>'price')::numeric THEN
      RAISE EXCEPTION 'Correction receivable mismatch';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_correction_source() FROM PUBLIC;

-- 5. Add missing foreign key indexes & chronological feed indexes (F-16, F-20.3)
CREATE INDEX finance_entry_original_entry_id_idx ON public.finance_entry (original_entry_id);
CREATE INDEX client_coach_assignment_assigned_by_idx ON public.client_coach_assignment (assigned_by);
CREATE INDEX client_coach_assignment_ended_by_idx ON public.client_coach_assignment (ended_by);
CREATE INDEX payment_verified_by_idx ON public.payment (verified_by);
CREATE INDEX session_attendance_served_coach_id_idx ON public.session_attendance (served_coach_id);
CREATE INDEX session_attendance_served_session_type_id_idx ON public.session_attendance (served_session_type_id);
CREATE INDEX attendance_revision_booking_id_idx ON public.attendance_revision (booking_id);
CREATE INDEX attendance_revision_submitted_by_id_idx ON public.attendance_revision (submitted_by_id);
CREATE INDEX booking_change_request_target_session_id_idx ON public.booking_change_request (target_session_id);

CREATE INDEX notification_outbox_created_idx ON public.notification_outbox (created_at DESC, id DESC);
CREATE INDEX notification_inbox_recipient_created_idx ON public.notification_inbox (recipient_id, created_at DESC, id DESC);
CREATE INDEX booking_change_request_created_idx ON public.booking_change_request (created_at DESC, id DESC);

-- 6. Function search_path & EXECUTE privilege hygiene (F-21)
ALTER FUNCTION public.payment_guard_verification() SET search_path = pg_catalog, public;
REVOKE ALL ON FUNCTION
  public.payment_guard_verification(),
  public.guard_assignment_history(),
  public.guard_membership_history(),
  public.guard_suspension_history(),
  public.guard_notification_inbox()
FROM PUBLIC;

COMMIT;
