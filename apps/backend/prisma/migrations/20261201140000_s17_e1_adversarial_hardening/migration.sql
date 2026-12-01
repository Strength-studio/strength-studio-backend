-- S17 Wave E (ADV-01, ADV-11, ADV-14):
-- 1. Add dedicated NOTIFICATION_DISMISSED audit action enum value (ADV-14).
-- 2. Harden guard_purchase_active_duplicate() with per-client row locking, COALESCE(effective_valid_through, valid_through),
--    active SESSION commitment check, and explicit CONSTRAINT = 'purchase_active_duplicate' (ADV-01).
-- 3. Add monotonic BEFORE UPDATE triggers on auth_session, auth_token, and idempotency_key (ADV-11).

ALTER TYPE "audit_action" ADD VALUE IF NOT EXISTS 'NOTIFICATION_DISMISSED';

-- ADV-01: Harden purchase active-duplicate guard for extended memberships, active commitments, and concurrent inserts.
CREATE OR REPLACE FUNCTION public.guard_purchase_active_duplicate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF NEW.type::text NOT IN ('COMPLIMENTARY', 'POSITIVE_PRICE') THEN
    RETURN NEW;
  END IF;

  -- Serialize concurrent purchase inserts per client at the PostgreSQL layer under READ COMMITTED.
  PERFORM 1 FROM public.app_user WHERE id = NEW.client_id FOR NO KEY UPDATE;

  IF EXISTS (
    SELECT 1
    FROM public.purchase p
    LEFT JOIN public.membership m ON m.purchase_id = p.id
    WHERE p.client_id = NEW.client_id
      AND p.package_version_id = NEW.package_version_id
      AND p.type = NEW.type
      AND (
        m.id IS NULL
        OR m.status = 'PENDING_ACTIVATION'
        OR (
          m.status = 'ACTIVE'
          AND m.terminated_at IS NULL
          AND (
            COALESCE(m.effective_valid_through, m.valid_through) IS NULL
            OR COALESCE(m.effective_valid_through, m.valid_through) >= (clock_timestamp() AT TIME ZONE 'Asia/Riyadh')::date
          )
          AND (
            m.initial_session_allowance IS NULL
            OR (
              SELECT COALESCE(SUM(e.units), 0)
              FROM public.entitlement_entry e
              WHERE e.membership_id = m.id
            ) > 0
            OR EXISTS (
              SELECT 1
              FROM public.booking b
              JOIN public.scheduled_session s ON s.id = b.scheduled_session_id
              LEFT JOIN public.attendance_verification v ON v.booking_id = b.id
              WHERE b.membership_id = m.id
                AND b.status = 'CONFIRMED'
                AND s.cancelled_at IS NULL
                AND v.id IS NULL
            )
          )
        )
      )
  ) THEN
    RAISE EXCEPTION 'Duplicate active or pending purchase for client and package version'
      USING ERRCODE = '23505', CONSTRAINT = 'purchase_active_duplicate';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_purchase_active_duplicate() FROM PUBLIC;

-- ADV-11: Monotonic security-state guards preventing rollback of revoked sessions, consumed tokens, and settled idempotency keys.
CREATE OR REPLACE FUNCTION public.guard_auth_session_monotonic()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'Revoked auth_session cannot be reactivated or altered'
      USING ERRCODE = '23514', CONSTRAINT = 'auth_session_revoked_monotonic';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_auth_session_monotonic() FROM PUBLIC;

DROP TRIGGER IF EXISTS auth_session_guard_monotonic ON public.auth_session;
CREATE TRIGGER auth_session_guard_monotonic
  BEFORE UPDATE OF revoked_at ON public.auth_session
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_auth_session_monotonic();

CREATE OR REPLACE FUNCTION public.guard_auth_token_monotonic()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at THEN
    RAISE EXCEPTION 'Consumed auth_token cannot be reset or altered'
      USING ERRCODE = '23514', CONSTRAINT = 'auth_token_consumed_monotonic';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_auth_token_monotonic() FROM PUBLIC;

DROP TRIGGER IF EXISTS auth_token_guard_monotonic ON public.auth_token;
CREATE TRIGGER auth_token_guard_monotonic
  BEFORE UPDATE OF consumed_at ON public.auth_token
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_auth_token_monotonic();

CREATE OR REPLACE FUNCTION public.guard_idempotency_key_monotonic()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF OLD.result_status IS NOT NULL
     AND (
       NEW.result_status IS DISTINCT FROM OLD.result_status
       OR NEW.result_reference IS DISTINCT FROM OLD.result_reference
     ) THEN
    RAISE EXCEPTION 'Settled idempotency_key result is immutable'
      USING ERRCODE = '23514', CONSTRAINT = 'idempotency_key_result_monotonic';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_idempotency_key_monotonic() FROM PUBLIC;

DROP TRIGGER IF EXISTS idempotency_key_guard_monotonic ON public.idempotency_key;
CREATE TRIGGER idempotency_key_guard_monotonic
  BEFORE UPDATE OF result_status, result_reference ON public.idempotency_key
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_idempotency_key_monotonic();
