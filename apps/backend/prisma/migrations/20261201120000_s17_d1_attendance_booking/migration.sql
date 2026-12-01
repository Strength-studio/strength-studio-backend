-- Workstream A (S17-D1): F-06 verified-booking cancellation guard & F-14 NO_SHOW / RETRACTED attendance outcomes.
-- Additive migration preserving all historical records.

ALTER TYPE "attendance_outcome" ADD VALUE IF NOT EXISTS 'NO_SHOW';
ALTER TYPE "attendance_outcome" ADD VALUE IF NOT EXISTS 'RETRACTED';

CREATE OR REPLACE FUNCTION public.guard_verified_booking_cancel()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.status = 'CANCELLED'::booking_status
     AND OLD.status IS DISTINCT FROM NEW.status
     AND EXISTS (
       SELECT 1
       FROM public.attendance_verification v
       WHERE v.booking_id = NEW.id
     ) THEN
    RAISE EXCEPTION 'Verified booking cannot be cancelled'
      USING ERRCODE = '23514', CONSTRAINT = 'booking_verified_cancel_forbidden';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_verified_booking_cancel() FROM PUBLIC;

DROP TRIGGER IF EXISTS booking_guard_verified_cancel ON public.booking;
CREATE TRIGGER booking_guard_verified_cancel
  BEFORE UPDATE OF status ON public.booking
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_verified_booking_cancel();

-- F-14: Require -1 entitlement debit only for ATTENDED on SESSION memberships; enforce 0 debit for NO_SHOW/RETRACTED.
CREATE OR REPLACE FUNCTION public.verification_requires_debit()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  allowance integer;
  actual bigint;
  rev_outcome text;
BEGIN
  SELECT initial_session_allowance INTO allowance FROM public.membership WHERE id = NEW.membership_id;
  SELECT outcome::text INTO rev_outcome FROM public.attendance_revision WHERE id = NEW.revision_id;
  SELECT COALESCE(sum(units), 0) INTO actual FROM public.entitlement_entry WHERE verification_id = NEW.id;
  IF rev_outcome = 'ATTENDED' THEN
    IF (allowance IS NOT NULL AND actual <> -1) OR (allowance IS NULL AND actual <> 0) THEN
      RAISE EXCEPTION 'verification/debit must commit together';
    END IF;
  ELSE
    IF actual <> 0 THEN
      RAISE EXCEPTION 'non-attended verification must not debit entitlement units';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.verification_requires_debit() FROM PUBLIC;

-- F-18: Allow early resume / cancellation of active or scheduled fixed-end suspensions
-- while keeping completed historical suspensions strictly immutable.
CREATE OR REPLACE FUNCTION public.guard_suspension_history()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  today_riyadh date := (clock_timestamp() AT TIME ZONE 'Asia/Riyadh')::date;
BEGIN
  IF NEW.resume_on IS NULL
     OR (NEW.id, NEW.membership_id, NEW.starts_on) IS DISTINCT FROM (OLD.id, OLD.membership_id, OLD.starts_on)
  THEN
    RAISE EXCEPTION 'immutable suspension history' USING ERRCODE = '23514';
  END IF;
  IF OLD.resume_on IS NOT NULL THEN
    IF OLD.resume_on <= today_riyadh OR NEW.resume_on >= OLD.resume_on OR NEW.resume_on < OLD.starts_on THEN
      RAISE EXCEPTION 'immutable suspension history' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_suspension_history() FROM PUBLIC;
