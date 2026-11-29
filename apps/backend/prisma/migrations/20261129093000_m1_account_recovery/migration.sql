-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "audit_action" ADD VALUE 'PASSWORD_RECOVERY_REQUESTED';
ALTER TYPE "audit_action" ADD VALUE 'PASSWORD_RECOVERY_COMPLETED';

-- CreateTable
CREATE TABLE "recovery_delivery" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "token_id" UUID NOT NULL,
    "ciphertext" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "available_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_id" UUID,
    "lease_until" TIMESTAMPTZ(6),
    "accepted_at" TIMESTAMPTZ(6),
    "failed_at" TIMESTAMPTZ(6),

    CONSTRAINT "recovery_delivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "recovery_delivery_token_id_key" ON "recovery_delivery"("token_id");

-- CreateIndex
CREATE INDEX "recovery_delivery_available_at_lease_until_idx" ON "recovery_delivery"("available_at", "lease_until");

-- AddForeignKey
ALTER TABLE "recovery_delivery" ADD CONSTRAINT "recovery_delivery_token_id_fkey" FOREIGN KEY ("token_id") REFERENCES "auth_token"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE public.recovery_delivery ADD CONSTRAINT recovery_delivery_shape CHECK (attempts>=0
 AND ((lease_id IS NULL)=(lease_until IS NULL)) AND NOT(accepted_at IS NOT NULL AND failed_at IS NOT NULL));
GRANT SELECT,INSERT ON public.recovery_delivery TO studio_api;
GRANT UPDATE(ciphertext,attempts,available_at,lease_id,lease_until,accepted_at,failed_at) ON public.recovery_delivery TO studio_api;
CREATE FUNCTION public.recovery_complete_password(target uuid, proof uuid, hashed text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF hashed NOT LIKE '$argon2id$%' OR NOT EXISTS(SELECT 1 FROM public.auth_token t
   WHERE t.id=proof AND t.user_id=target AND t.purpose='PASSWORD_RESET' AND t.session_id IS NULL
   AND t.consumed_at IS NOT NULL AND t.expires_at>clock_timestamp()) THEN
   RAISE EXCEPTION 'invalid recovery authorization' USING ERRCODE='23514'; END IF;
 UPDATE public.app_user SET password_hash=hashed WHERE id=target AND role IN ('CLIENT','ADMIN')
   AND account_state='ACTIVE' AND email_verified_at IS NOT NULL AND password_hash IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'invalid recovery target' USING ERRCODE='23514'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.recovery_complete_password(uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.recovery_complete_password(uuid,uuid,text) TO studio_api;
