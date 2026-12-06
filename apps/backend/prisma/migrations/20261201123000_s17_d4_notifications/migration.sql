-- Workstream D (S17-D4): F-13 eliminate duplicate booking-change notifications and stop
-- unbounded NOTIFICATION_PAUSED growth when a recipient's email channel is disabled.

CREATE OR REPLACE FUNCTION public.notification_enqueue()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  recipients uuid[];
  recipient uuid;
  category text;
  resource uuid := NEW.target_id;
  previous uuid;
  email_state text;
BEGIN
  CASE NEW.action::text
    WHEN 'MEMBERSHIP_ACTIVATED', 'MEMBERSHIP_LIFECYCLE_CHANGED' THEN
      SELECT ARRAY[p.client_id] INTO recipients
      FROM public.membership m
      JOIN public.purchase p ON p.id = m.purchase_id
      WHERE m.id = NEW.target_id;
      category := 'MEMBERSHIP';

    WHEN 'BOOKING_CHANGE_DECIDED' THEN
      -- Skip synthetic auto-close decisions superseded by direct Admin cancel/reject or session cancel
      -- (those already emit the single authoritative BOOKING_CANCELLED / BOOKING_REJECTED notification).
      IF COALESCE(NEW.redacted_details->>'supersededByDirectDecision', '') = 'true'
         OR COALESCE(NEW.redacted_details->>'scheduledSessionCancelled', '') = 'true' THEN
        RETURN NEW;
      END IF;
      SELECT ARRAY[r.client_id] INTO recipients
      FROM public.booking_change_request r
      WHERE r.id = NEW.target_id;
      category := 'BOOKING';

    WHEN 'BOOKING_APPROVED', 'BOOKING_REJECTED', 'BOOKING_CANCELLED' THEN
      -- Skip secondary audit events produced by compound BookingChangeRequest decisions
      -- (BOOKING_CHANGE_DECIDED emits the single authoritative client notification).
      IF COALESCE(NEW.redacted_details->>'sourceChangeId', '') <> '' THEN
        RETURN NEW;
      END IF;
      SELECT ARRAY[b.client_id] INTO recipients
      FROM public.booking b
      WHERE b.id = NEW.target_id;
      category := 'BOOKING';

    WHEN 'INSTALLMENT_SCHEDULE_CREATED' THEN
      SELECT ARRAY[p.client_id] INTO recipients
      FROM public.purchase p
      WHERE p.id = (NEW.redacted_details->>'purchaseId')::uuid;
      category := 'INSTALLMENT';

    WHEN 'INSTALLMENT_DUE_REVISED' THEN
      SELECT ARRAY[p.client_id] INTO recipients
      FROM public.installment i
      JOIN public.purchase p ON p.id = i.purchase_id
      WHERE i.id = NEW.target_id;
      category := 'INSTALLMENT';

    WHEN 'ATTENDANCE_VERIFIED' THEN
      SELECT ARRAY[b.client_id] INTO recipients
      FROM public.booking b
      WHERE b.id = (NEW.redacted_details->>'bookingId')::uuid;
      category := 'ATTENDANCE';

    WHEN 'SCHEDULED_SESSION_CREATED', 'SCHEDULED_SESSION_EDITED', 'SCHEDULED_SESSION_CANCELLED' THEN
      SELECT ARRAY[s.coach_id] INTO recipients
      FROM public.scheduled_session s
      WHERE s.id = NEW.target_id;
      previous := (NEW.redacted_details->>'previousCoachId')::uuid;
      IF previous IS NOT NULL THEN
        recipients := array_append(recipients, previous);
      END IF;
      category := 'COACH_SCHEDULE';

    WHEN 'ATTENDANCE_RETURNED' THEN
      SELECT ARRAY[s.coach_id] INTO recipients
      FROM public.scheduled_session s
      WHERE s.id = (NEW.redacted_details->>'scheduledSessionId')::uuid;
      category := 'COACH_RETURN';

    ELSE
      RETURN NEW;
  END CASE;

  FOR recipient IN SELECT DISTINCT unnest(recipients) LOOP
    IF EXISTS (
      SELECT 1
      FROM public.app_user u
      WHERE u.id = recipient
        AND u.role::text IN ('CLIENT', 'COACH')
        AND u.account_state::text = 'ACTIVE'
        AND u.email_verified_at IS NOT NULL
    ) THEN
      -- Mark EMAIL as SUPPRESSED immediately when email_enabled is false (default) so
      -- NOTIFICATION_PAUSED does not grow unboundedly for disabled channels.
      IF EXISTS (
        SELECT 1
        FROM public.notification_preference np
        WHERE np.user_id = recipient
          AND np.email_enabled = true
      ) THEN
        email_state := 'PAUSED';
      ELSE
        email_state := 'SUPPRESSED';
      END IF;

      INSERT INTO public.notification_outbox(audit_id, recipient_id, category, resource_id, channel, state)
      VALUES
        (NEW.id, recipient, category, resource, 'IN_APP', 'PENDING'),
        (NEW.id, recipient, category, resource, 'EMAIL', email_state)
      ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;

  -- F-18: Also notify Clients with active bookings when a scheduled session is cancelled.
  IF NEW.action::text = 'SCHEDULED_SESSION_CANCELLED' THEN
    FOR recipient, resource IN
      SELECT DISTINCT b.client_id, b.id
      FROM public.booking b
      JOIN public.app_user u ON u.id = b.client_id
      WHERE b.scheduled_session_id = NEW.target_id
        AND b.status IN ('PENDING', 'CONFIRMED')
        AND u.role::text = 'CLIENT'
        AND u.account_state::text = 'ACTIVE'
        AND u.email_verified_at IS NOT NULL
    LOOP
      IF EXISTS (
        SELECT 1 FROM public.notification_preference np
        WHERE np.user_id = recipient AND np.email_enabled = true
      ) THEN
        email_state := 'PAUSED';
      ELSE
        email_state := 'SUPPRESSED';
      END IF;
      INSERT INTO public.notification_outbox(audit_id, recipient_id, category, resource_id, channel, state)
      VALUES
        (NEW.id, recipient, 'BOOKING', resource, 'IN_APP', 'PENDING'),
        (NEW.id, recipient, 'BOOKING', resource, 'EMAIL', email_state)
      ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notification_enqueue() FROM PUBLIC;
