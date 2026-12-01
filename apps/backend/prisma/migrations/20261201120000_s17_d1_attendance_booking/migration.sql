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
