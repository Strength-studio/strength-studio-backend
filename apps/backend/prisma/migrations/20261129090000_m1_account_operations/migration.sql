-- CreateEnum
CREATE TYPE "onboarding_origin" AS ENUM ('ADMIN_CLIENT', 'SELF_REGISTRATION', 'ADMIN_STAFF', 'ADMIN_COACH');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "audit_action" ADD VALUE 'TEAM_INVITED';
ALTER TYPE "audit_action" ADD VALUE 'TEAM_PROFILE_UPDATED';
ALTER TYPE "audit_action" ADD VALUE 'SELF_REGISTRATION_STARTED';
ALTER TYPE "audit_action" ADD VALUE 'COACH_ASSIGNMENT_CREATED';
ALTER TYPE "audit_action" ADD VALUE 'COACH_ASSIGNMENT_ENDED';

-- AlterEnum
ALTER TYPE "audit_target" ADD VALUE 'COACH_ASSIGNMENT';

-- AlterTable
ALTER TABLE "client_onboarding" ADD COLUMN     "origin" "onboarding_origin" NOT NULL DEFAULT 'ADMIN_CLIENT',
ALTER COLUMN "created_by" DROP NOT NULL;

-- CreateTable
CREATE TABLE "staff_profile" (
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "display_name" TEXT NOT NULL,

    CONSTRAINT "staff_profile_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "client_coach_assignment" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_id" UUID NOT NULL,
    "coach_id" UUID NOT NULL,
    "assigned_by" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" VARCHAR(500) NOT NULL,
    "ended_at" TIMESTAMPTZ(6),
    "ended_by" UUID,
    "end_reason" VARCHAR(500),

    CONSTRAINT "client_coach_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "client_coach_assignment_client_id_assigned_at_idx" ON "client_coach_assignment"("client_id", "assigned_at");

-- CreateIndex
CREATE INDEX "client_coach_assignment_coach_id_ended_at_idx" ON "client_coach_assignment"("coach_id", "ended_at");

-- AddForeignKey
ALTER TABLE "staff_profile" ADD CONSTRAINT "staff_profile_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "client_coach_assignment" ADD CONSTRAINT "client_coach_assignment_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "client_coach_assignment" ADD CONSTRAINT "client_coach_assignment_ended_by_fkey" FOREIGN KEY ("ended_by") REFERENCES "app_user"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "client_coach_assignment" ADD CONSTRAINT "client_coach_assignment_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "client_profile"("user_id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "client_coach_assignment" ADD CONSTRAINT "client_coach_assignment_coach_id_fkey" FOREIGN KEY ("coach_id") REFERENCES "coach_profile"("user_id") ON DELETE RESTRICT ON UPDATE NO ACTION;


-- Multiple current Coaches are allowed, but each individual pair is unique.
CREATE UNIQUE INDEX client_coach_assignment_current_pair ON public.client_coach_assignment(client_id,coach_id) WHERE ended_at IS NULL;
ALTER TABLE public.client_coach_assignment ADD CONSTRAINT assignment_shape CHECK (
 length(btrim(reason)) BETWEEN 1 AND 500 AND
 ((ended_at IS NULL AND ended_by IS NULL AND end_reason IS NULL) OR
 (ended_at IS NOT NULL AND ended_at >= assigned_at AND ended_by IS NOT NULL AND end_reason IS NOT NULL AND length(btrim(end_reason)) BETWEEN 1 AND 500)));
ALTER TABLE public.client_onboarding ADD CONSTRAINT onboarding_origin_actor CHECK (
 (origin='SELF_REGISTRATION' AND created_by IS NULL) OR (origin<>'SELF_REGISTRATION' AND created_by IS NOT NULL));
GRANT SELECT,INSERT ON public.staff_profile TO studio_api;
GRANT UPDATE(display_name) ON public.staff_profile, public.coach_profile TO studio_api;
GRANT SELECT,INSERT ON public.client_coach_assignment TO studio_api;
GRANT UPDATE(ended_at,ended_by,end_reason) ON public.client_coach_assignment TO studio_api;
-- Application role may close an assignment once; it cannot rewrite or reopen history.
CREATE FUNCTION public.guard_assignment_history() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.ended_at IS NOT NULL OR NEW.id<>OLD.id OR NEW.client_id<>OLD.client_id OR NEW.coach_id<>OLD.coach_id
 OR NEW.assigned_by<>OLD.assigned_by OR NEW.assigned_at<>OLD.assigned_at OR NEW.reason<>OLD.reason
 OR NEW.ended_at IS NULL THEN RAISE EXCEPTION 'immutable assignment history' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assignment_history BEFORE UPDATE ON public.client_coach_assignment FOR EACH ROW EXECUTE FUNCTION public.guard_assignment_history();

CREATE FUNCTION public.onboarding_create_team(actor uuid, email text, name text, team_role public.user_role) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result uuid;
BEGIN
 IF team_role NOT IN ('STAFF','COACH') OR NOT EXISTS (SELECT 1 FROM public.app_user WHERE id=actor AND role='ADMIN'
   AND account_state='ACTIVE' AND email_verified_at IS NOT NULL AND password_hash IS NOT NULL)
   OR email<>lower(btrim(email)) OR length(email)>254 OR length(btrim(name)) NOT BETWEEN 1 AND 120 THEN
   RAISE EXCEPTION 'invalid team provisioning' USING ERRCODE='23514'; END IF;
 INSERT INTO public.app_user(normalized_email,role,account_state) VALUES(email,team_role,'INVITED') RETURNING id INTO result;
 IF team_role='STAFF' THEN INSERT INTO public.staff_profile(user_id,display_name) VALUES(result,name);
 ELSE INSERT INTO public.coach_profile(user_id,display_name) VALUES(result,name); END IF;
 RETURN result;
END $$;
CREATE FUNCTION public.onboarding_register_client(email text, name text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE result uuid; enabled boolean;
BEGIN
 -- Serialize starts with policy closure; completions deliberately do not consult policy.
 SELECT coalesce(p.rules->'registrationEnabled'='true'::jsonb,false) INTO enabled
 FROM public.studio_settings s LEFT JOIN public.policy_revision p ON p.id=s.active_policy_id
 WHERE s.singleton_key='studio' FOR UPDATE OF s;
 IF enabled IS NOT TRUE THEN RETURN NULL; END IF;
 IF email<>lower(btrim(email)) OR length(email)>254 OR length(btrim(name)) NOT BETWEEN 1 AND 120 THEN
   RAISE EXCEPTION 'invalid registration' USING ERRCODE='23514'; END IF;
 INSERT INTO public.app_user(normalized_email,role,account_state) VALUES(email,'CLIENT','PENDING_VERIFICATION')
 ON CONFLICT(normalized_email) DO NOTHING RETURNING id INTO result;
 IF result IS NOT NULL THEN INSERT INTO public.client_profile(user_id,display_name) VALUES(result,name); END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.onboarding_create_team(uuid,text,text,public.user_role),public.onboarding_register_client(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.onboarding_create_team(uuid,text,text,public.user_role),public.onboarding_register_client(text,text) TO studio_api;

-- Same proof and state checks now support securely provisioned Staff and Coaches.
CREATE OR REPLACE FUNCTION public.onboarding_record_email(target uuid, proof uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.onboarding_challenge c
    JOIN public.client_onboarding o ON o.user_id=c.user_id
    WHERE c.id=proof AND c.user_id=target AND c.purpose='EMAIL' AND c.consumed_at IS NOT NULL
      AND c.revoked_at IS NULL AND c.expires_at>clock_timestamp() AND c.revision=o.revision
      AND o.revoked_at IS NULL AND o.completed_at IS NULL) THEN
    RAISE EXCEPTION 'invalid onboarding proof' USING ERRCODE='23514';
  END IF;
  UPDATE public.app_user SET email_verified_at=coalesce(email_verified_at,clock_timestamp())
    WHERE id=target AND role IN ('CLIENT','STAFF','COACH') AND account_state='PENDING_VERIFICATION' AND password_hash IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid onboarding target' USING ERRCODE='23514'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.onboarding_complete_password(target uuid, proof uuid, hashed text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
  IF hashed NOT LIKE '$argon2id$%' OR NOT EXISTS (SELECT 1 FROM public.onboarding_challenge c
    JOIN public.client_onboarding o ON o.user_id=c.user_id
    WHERE c.id=proof AND c.user_id=target AND c.purpose='PASSWORD' AND c.consumed_at IS NOT NULL
      AND c.revoked_at IS NULL AND c.expires_at>clock_timestamp() AND c.revision=o.revision
      AND o.revoked_at IS NULL AND o.completed_at IS NULL) THEN
    RAISE EXCEPTION 'invalid password authorization' USING ERRCODE='23514';
  END IF;
  UPDATE public.app_user SET password_hash=hashed,account_state='ACTIVE'
    WHERE id=target AND role IN ('CLIENT','STAFF','COACH') AND account_state='PENDING_VERIFICATION'
      AND password_hash IS NULL AND email_verified_at IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid onboarding target' USING ERRCODE='23514'; END IF;
END $$;
