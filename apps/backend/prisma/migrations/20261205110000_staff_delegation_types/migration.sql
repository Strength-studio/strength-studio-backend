ALTER TYPE public.staff_permission ADD VALUE IF NOT EXISTS 'payment.authorize';
ALTER TYPE public.staff_permission ADD VALUE IF NOT EXISTS 'refund.request';
ALTER TYPE public.staff_permission ADD VALUE IF NOT EXISTS 'refund.decide';
ALTER TYPE public.staff_permission ADD VALUE IF NOT EXISTS 'refund.execute';
ALTER TYPE public.staff_permission ADD VALUE IF NOT EXISTS 'refund.reconcile';
ALTER TYPE public.staff_permission ADD VALUE IF NOT EXISTS 'membership.manage';
ALTER TABLE public.staff_grant ADD COLUMN approved_at timestamptz;
GRANT UPDATE(approved_at) ON public.staff_grant TO studio_api;
