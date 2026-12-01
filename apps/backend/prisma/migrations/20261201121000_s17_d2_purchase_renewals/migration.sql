-- S17-D2 (F-11): Allow repeat package renewals after prior memberships expire, terminate, or exhaust.
-- Active/pending duplicate prevention is enforced both in PurchaseAcceptanceService under targetUser lock
-- AND at the PostgreSQL layer via guard_purchase_active_duplicate() raising ERRCODE '23505'.
BEGIN;

DROP INDEX IF EXISTS public.purchase_positive_price_client_version_key;
DROP INDEX IF EXISTS public.purchase_complimentary_client_version_key;

CREATE INDEX IF NOT EXISTS purchase_client_version_type_idx
  ON public.purchase (client_id, package_version_id, type);

CREATE FUNCTION public.guard_purchase_active_duplicate() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.type::text NOT IN ('COMPLIMENTARY', 'POSITIVE_PRICE') THEN
    RETURN NEW;
  END IF;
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
          AND (m.valid_through IS NULL OR m.valid_through >= (clock_timestamp() AT TIME ZONE 'Asia/Riyadh')::date)
          AND (
            m.initial_session_allowance IS NULL
            OR (
              SELECT COALESCE(SUM(e.units), 0)
              FROM public.entitlement_entry e
              WHERE e.membership_id = m.id
            ) > 0
          )
        )
      )
  ) THEN
    RAISE EXCEPTION 'Duplicate active or pending purchase for client and package version'
      USING ERRCODE = '23505';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_purchase_active_duplicate
  BEFORE INSERT ON public.purchase
  FOR EACH ROW EXECUTE FUNCTION public.guard_purchase_active_duplicate();

REVOKE ALL ON FUNCTION public.guard_purchase_active_duplicate() FROM PUBLIC;

COMMIT;
