-- RE-E-I04: Preserve terminal proof evidence, matching auth_token monotonicity.
-- This forward-only guard does not rewrite existing rows or grant new privileges.
BEGIN;
CREATE FUNCTION public.guard_onboarding_challenge_monotonic()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at THEN
    RAISE EXCEPTION 'Consumed onboarding_challenge cannot be reset or altered'
      USING ERRCODE = '23514', CONSTRAINT = 'onboarding_challenge_consumed_monotonic';
  END IF;
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'Revoked onboarding_challenge cannot be reset or altered'
      USING ERRCODE = '23514', CONSTRAINT = 'onboarding_challenge_revoked_monotonic';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_onboarding_challenge_monotonic() FROM PUBLIC;
CREATE TRIGGER onboarding_challenge_guard_monotonic
  BEFORE UPDATE OF consumed_at, revoked_at ON public.onboarding_challenge
  FOR EACH ROW EXECUTE FUNCTION public.guard_onboarding_challenge_monotonic();
COMMIT;
