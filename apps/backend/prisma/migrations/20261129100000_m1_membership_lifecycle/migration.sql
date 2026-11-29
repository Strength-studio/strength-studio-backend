-- AlterEnum
ALTER TYPE "audit_action" ADD VALUE 'MEMBERSHIP_LIFECYCLE_CHANGED';

-- AlterTable
ALTER TABLE "membership" ADD COLUMN     "effective_valid_through" DATE,
ADD COLUMN     "lifecycle_revision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "resume_on" DATE,
ADD COLUMN     "suspended_from" DATE,
ADD COLUMN     "terminated_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "membership_lifecycle_event" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "membership_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "actor_id" UUID NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "result" JSONB NOT NULL,

    CONSTRAINT "membership_lifecycle_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "membership_suspension" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "membership_id" UUID NOT NULL,
    "starts_on" DATE NOT NULL,
    "resume_on" DATE,

    CONSTRAINT "membership_suspension_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "membership_lifecycle_event_actor_id_idx" ON "membership_lifecycle_event"("actor_id");

-- CreateIndex
CREATE UNIQUE INDEX "membership_lifecycle_event_membership_id_revision_key" ON "membership_lifecycle_event"("membership_id", "revision");

-- CreateIndex
CREATE INDEX "membership_suspension_membership_id_starts_on_idx" ON "membership_suspension"("membership_id", "starts_on");

-- AddForeignKey
ALTER TABLE "membership_lifecycle_event" ADD CONSTRAINT "membership_lifecycle_event_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "membership"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "membership_lifecycle_event" ADD CONSTRAINT "membership_lifecycle_event_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "membership_suspension" ADD CONSTRAINT "membership_suspension_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "membership"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE public.membership ADD CONSTRAINT membership_lifecycle_shape CHECK (
 lifecycle_revision>=0 AND (effective_valid_through IS NULL OR (valid_through IS NOT NULL AND effective_valid_through>valid_through))
 AND (resume_on IS NULL OR (suspended_from IS NOT NULL AND resume_on>=suspended_from))
 AND (suspended_from IS NULL OR activated_at IS NOT NULL) AND (terminated_at IS NULL OR activated_at IS NOT NULL));
ALTER TABLE public.membership_lifecycle_event ADD CONSTRAINT membership_lifecycle_event_shape CHECK (
 revision>0 AND kind IN ('EXTEND','SUSPEND','RESUME','TERMINATE') AND length(btrim(reason)) BETWEEN 1 AND 500);
GRANT UPDATE(effective_valid_through,suspended_from,resume_on,terminated_at,lifecycle_revision) ON public.membership TO studio_api;
GRANT SELECT,INSERT ON public.membership_lifecycle_event TO studio_api;
ALTER TABLE public.membership_suspension ADD CONSTRAINT membership_suspension_shape CHECK (resume_on IS NULL OR resume_on>=starts_on);
CREATE UNIQUE INDEX membership_one_open_suspension ON public.membership_suspension(membership_id) WHERE resume_on IS NULL;
GRANT SELECT,INSERT ON public.membership_suspension TO studio_api;
GRANT UPDATE(resume_on) ON public.membership_suspension TO studio_api;
CREATE FUNCTION public.guard_membership_history() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF current_user='studio_api' AND OLD.status='ACTIVE' AND
 (NEW.activated_at,NEW.valid_from,NEW.valid_through,NEW.initial_session_allowance,NEW.status)
 IS DISTINCT FROM (OLD.activated_at,OLD.valid_from,OLD.valid_through,OLD.initial_session_allowance,OLD.status)
 THEN RAISE EXCEPTION 'immutable activation history' USING ERRCODE='23514'; END IF;
 IF OLD.terminated_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN
 RAISE EXCEPTION 'terminal membership' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER membership_history BEFORE UPDATE ON public.membership FOR EACH ROW EXECUTE FUNCTION public.guard_membership_history();
CREATE FUNCTION public.guard_suspension_history() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.resume_on IS NOT NULL OR NEW.resume_on IS NULL OR
 (NEW.id,NEW.membership_id,NEW.starts_on) IS DISTINCT FROM (OLD.id,OLD.membership_id,OLD.starts_on)
 THEN RAISE EXCEPTION 'immutable suspension history' USING ERRCODE='23514'; END IF;RETURN NEW;
END $$;
CREATE TRIGGER suspension_history BEFORE UPDATE ON public.membership_suspension FOR EACH ROW EXECUTE FUNCTION public.guard_suspension_history();

-- Approval time remains immutable; an approved future start has a distinct date.
ALTER TABLE public.membership DROP CONSTRAINT membership_activation_shape_check;
ALTER TABLE public.membership ADD CONSTRAINT membership_activation_shape_check CHECK (
 (status='PENDING_ACTIVATION' AND activated_at IS NULL AND valid_from IS NULL AND valid_through IS NULL AND initial_session_allowance IS NULL)
 OR (status::text='ACTIVE' AND activated_at IS NOT NULL AND valid_from IS NOT NULL AND valid_through IS NOT NULL AND valid_through>=valid_from
 AND valid_from>=(activated_at AT TIME ZONE 'Asia/Riyadh')::date AND (initial_session_allowance IS NULL OR initial_session_allowance>0)));
