-- Workstream C (S17-D3): F-12 extend password recovery to active verified STAFF and COACH accounts.

CREATE OR REPLACE FUNCTION public.recovery_complete_password(target uuid, proof uuid, hashed text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF hashed NOT LIKE '$argon2id$%' OR NOT EXISTS (
    SELECT 1 FROM public.auth_token t
    WHERE t.id = proof
      AND t.user_id = target
      AND t.purpose = 'PASSWORD_RESET'
      AND t.session_id IS NULL
      AND t.consumed_at IS NOT NULL
      AND t.expires_at > clock_timestamp()
  ) THEN
    RAISE EXCEPTION 'invalid recovery authorization' USING ERRCODE = '23514';
  END IF;

  UPDATE public.app_user
  SET password_hash = hashed
  WHERE id = target
    AND role IN ('CLIENT', 'ADMIN', 'STAFF', 'COACH')
    AND account_state = 'ACTIVE'
    AND email_verified_at IS NOT NULL
    AND password_hash IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid recovery target' USING ERRCODE = '23514';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.recovery_complete_password(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.recovery_complete_password(uuid, uuid, text) TO studio_api;
