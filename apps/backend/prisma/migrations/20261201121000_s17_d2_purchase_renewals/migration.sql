-- Workstream B (S17-D2): F-11 allow legitimate repeat/renewal purchases of unchanged package versions.
-- Preserves all historical purchase records; active/pending duplicate protection is enforced transactionally under targetUser lock.

DROP INDEX IF EXISTS public.purchase_positive_price_client_version_key;
DROP INDEX IF EXISTS public.purchase_complimentary_client_version_key;

-- Keep fast non-unique lookup index for client/version renewal checks.
CREATE INDEX IF NOT EXISTS purchase_client_version_type_idx
  ON public.purchase (client_id, package_version_id, type);
