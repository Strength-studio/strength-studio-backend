"use client";
import { useCallback, useEffect, useRef, useState } from "react";
export type Actor = { id: string; role: string; permissions?: string[] };
type Intent = {
  path: string;
  method: "POST" | "PUT" | "PATCH";
  body: string;
  key: string;
};
export function useOperations(actor: Actor) {
  const [ready, setReady] = useState(false),
    [denied, setDenied] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessageValue] = useState(""),
    [pending, setPending] = useState(false);
  function setMessage(value: string) {
    const errors: Record<string, string> = {
      COMMISSION_CHANGED:'This distribution changed. Refresh and review its current revision before submitting a new decision.',
      COMMISSION_AMOUNT_BELOW_PAID:'The assigned amount cannot be reduced below recorded unreversed payments.',
      COMMISSION_PAYMENT_EXCEEDS_OUTSTANDING:'The payment exceeds the outstanding assigned amount. Review the payment history.',
      COMMISSION_PAYMENT_IN_FUTURE:'Use the actual payment timestamp, including its timezone. Future payments cannot be recorded.',
      COMMISSION_PAYMENT_ALREADY_REVERSED:'This payment record was already reversed. Refresh its immutable history.',
      COACH_NOT_ELIGIBLE:'Select an active, verified Coach. Existing financial history remains available for Admin settlement.',

      SCHEDULED_SESSION_NOT_FOUND:'This scheduled session or participant could not be found.',
      BOOKING_NOT_FOUND:'This scheduled session or participant could not be found.',

      ADMIN_EXCEPTION_REQUIRED:'Validation failed. Review each failure and record an Admin reason with an explicit entitlement treatment.',
      LATE_APPROVAL_PENDING:'An Admin must approve this late submission before it can be verified.',
      WITHDRAWAL_PENDING:'Decide the Coach withdrawal request before verification.',
      SELF_VERIFICATION_PROHIBITED:'Staff cannot verify their own submissions. Another authorized reviewer must decide.',
      SELF_VERIFICATION_REASON_REQUIRED:'Admin self-verification requires an explicit flag and a reason.',
      DISPUTE_FIFO_PENDING:'An earlier dispute on this record must be resolved first.',
      DISPUTE_ASSIGNED_TO_ANOTHER_REVIEWER:'This dispute remains with its original reviewer.',
      DISPUTE_DEADLINE_EXPIRED:'The 14-day window has ended. A late dispute requires an Admin exception.',
      ATTENDANCE_REASON_REQUIRED:'Provide the explanation required for this outcome or deadline.',
      INVALID_ACTUAL_SESSION_TIME:'The actual end must follow the start and cannot be in the future.',
      ENTITLEMENT_TREATMENT_REQUIRED:'Choose an explicit whole-session charge or no-charge treatment.',
      INSUFFICIENT_ENTITLEMENT_NO_NEGATIVE_EXCEPTION:'The balance cannot become negative. Resolve entitlement or explicitly waive the charge.',

      INSTALLMENT_TOTAL_MISMATCH:
        "The installment amounts must exactly match the agreed purchase amount.",
      INSTALLMENT_SCHEDULE_EXISTS:
        "An immutable schedule already exists. Refresh its history.",
      INSTALLMENT_UNAPPORTIONED_FUNDS:
        "This purchase already has allocations. Resolve their attribution through separate explicit financial decisions before recording a schedule.",
      INSTALLMENT_TARGET_REQUIRED:
        "Select the exact installment to receive these funds.",
      INSTALLMENT_TARGET_MISMATCH:
        "The installment does not belong to this purchase.",
      INSTALLMENT_OVERALLOCATED:
        "This allocation would exceed the installment balance.",
      INSTALLMENT_DUE_CHANGED:
        "The due date changed. Refresh its history before deciding again.",
      INSUFFICIENT_ENTITLEMENT:
        "There are insufficient units on this exact Membership. Resolve through a separate approved entitlement decision, then retry.",
      ENTITLEMENT_BALANCE_CHANGED:
        "The balance changed. Refresh and review before submitting again.",
      ENTITLEMENT_GRANT_REVIEW_REQUIRED:
        "The original grant requires Admin reconciliation; units remain unavailable.",
      ATTENDANCE_STATE_CONFLICT:
        "Attendance was returned or already verified. Refresh its latest history.",
      MEMBERSHIP_EXPIRED:
        "This Membership has expired. Verification was rejected without a debit.",
      MEMBERSHIP_SUSPENDED:
        "This Membership is suspended. Verification was rejected without a debit.",
      MEMBERSHIP_TERMINATED:
        "This Membership was terminated. Verification was rejected without a debit.",
      INVALID_INPUT: "Check the form fields and try again.",
      TEAM_IDENTITY_CONFLICT:
        "This email already belongs to an account. Review that account before provisioning.",
      TEAM_PROFILE_CHANGED:
        "The profile changed. Refresh and review the latest name before saving.",
      TEAM_PROFILE_UNAVAILABLE:
        "This account has no Coach profile. Review its provisioning history.",
      TEAM_MEMBER_NOT_FOUND: "This Team account could not be found.",
      MEMBERSHIP_CHANGED:
        "The Membership changed. Refresh and review its current revision before confirming.",
      MEMBERSHIP_DATE_INVALID:
        "Choose valid future dates within the Membership rules. Suspension end must follow its start; extension must move expiration later.",
      MEMBERSHIP_TRANSITION_INVALID:
        "This operation is unavailable in the current Membership state. Refresh and review its status.",
      CONFIRMED_BOOKINGS_REQUIRE_DECISION:
        "This change affects upcoming or in-progress confirmed bookings. Make explicit booking decisions first, then retry. No booking was cancelled.",
      REGISTRATION_POLICY_CHANGED:
        "The registration policy changed. Refresh it before making a new decision.",
      ASSIGNMENT_NOT_ELIGIBLE:
        "Select an active, verified Client and Coach with completed account setup.",
      COACH_ALREADY_ASSIGNED:
        "This Coach already has a current assignment to this Client.",
      ASSIGNMENT_ALREADY_ENDED:
        "This assignment has already ended. Refresh its history.",
      IDEMPOTENCY_KEY_REUSED:
        "This confirmation conflicts with an earlier request. Refresh before making another decision.",
      IDEMPOTENCY_KEY_EXPIRED:
        "This confirmation expired. Refresh before making another decision.",
      CSRF_DENIED:
        "The confirmation could not be verified. Refresh and try again.",
      RATE_LIMITED: "Too many requests. Wait a moment and retry.",
      RETRY_TRANSACTION:
        "The operation is busy. Retry the original request to confirm its result.",
      BOOKING_ATTENDANCE_VERIFIED:
        "Attendance for this booking is already verified, so the booking cannot be cancelled.",
      CLIENT_NOT_ACTIVE:
        "This Client account is not active. Review account status before booking or purchasing.",
      SESSION_CANCELLED:
        "This scheduled session is cancelled and cannot accept bookings.",
      SCHEDULE_START_IN_PAST:
        "Choose a future scheduled session.",
      SLOT_FULL:
        "This session has reached capacity.",
      BOOKING_ALREADY_EXISTS:
        "An active booking already exists for this Client on this session.",
      BOOKING_CHANGE_PENDING:
        "A booking change request is already awaiting review.",
      BOOKING_CHANGE_CONFLICT:
        "The booking state changed. Refresh before deciding.",
      NOTIFICATION_DISMISS_CONFLICT:
        "Only paused or failed notifications can be dismissed.",
      INVALID_STAFF_PERMISSION:
        "Only active Staff permissions can be granted.",
      ACTOR_CHANGED:
        "Your signed-in session changed in another tab. Refresh the page before retrying.",
    };
    setMessageValue(
      errors[value] ??
        (/^[A-Z_]+$/.test(value)
          ? "This request could not be completed. Refresh and try again."
          : value),
    );
  }
  const active = useRef(true),
    intent = useRef<Intent | null>(null),
    loading = useRef(false);
  const guard = useCallback(async () => {
    const response = await fetch("/api/studio/v1/me", { cache: "no-store" });
    if (!response.ok && response.status !== 401 && response.status !== 403)
      throw new Error(
        response.status === 429 ? "RATE_LIMITED" : "DASHBOARD_UNAVAILABLE",
      );
    const current = response.ok ? await response.json() : null;
    if (!current || current.id !== actor.id || current.role !== actor.role) {
      intent.current = null;
      setPending(false);
      setDenied(true);
      setReady(false);
      throw new Error("Access changed. Sign in again.");
    }
  }, [actor.id, actor.role]);
  useEffect(() => {
    active.current = true;
    const check = () => {
      // Conceal while checking identity without remounting same-actor form drafts.
      document.querySelector(".m1-operations")?.setAttribute("hidden", "");
      if (document.visibilityState === "visible")
        void guard()
          .then(() => {
            if (active.current) {
              setReady(true);
              document
                .querySelector(".m1-operations")
                ?.removeAttribute("hidden");
            }
          })
          .catch((e) => {
            if (active.current) {
              setReady(false);
              setMessage(e.message);
            }
          });
    };
    const conceal = () => {
      document.querySelector(".m1-operations")?.setAttribute("hidden", "");
      setReady(false);
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    window.addEventListener("pagehide", conceal);
    window.addEventListener("pageshow", restore);
    check();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      active.current = false;
      intent.current = null;
      window.removeEventListener("pagehide", conceal);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [guard]);
  async function read(path: string) {
    await guard();
    const response = await fetch("/api/studio/v1/" + path, {
      cache: "no-store",
    });
    if (!active.current) throw new Error("Page closed");
    if (response.status === 401 || response.status === 403) {
      setDenied(true);
      throw new Error("Access changed. Sign in again.");
    }
    const body = await response.json();
    if (!response.ok) throw new Error(body.code ?? "Request unavailable");
    return body;
  }
  async function send(
    path?: string,
    body?: object,
    method: Intent["method"] = "POST",
  ) {
    if (loading.current || !active.current) return null;
    loading.current = true;
    setBusy(true);
    setMessage("");
    try {
      await guard();
      if (!intent.current && path && body)
        intent.current = {
          path,
          body: JSON.stringify(body),
          method,
          key: crypto.randomUUID(),
        };
      const original = intent.current;
      if (!original) return null;
      setPending(true);
      const challenge = await fetch("/api/session/csrf", { cache: "no-store" });
      if (!challenge.ok) throw new Error("Sign in again.");
      const { csrfToken } = await challenge.json();
      const response = await fetch("/api/studio/v1/" + original.path, {
        method: original.method,
        body: original.body,
        headers: {
          "Content-Type": "application/json",
          "X-Studio-Actor": actor.id,
          "X-CSRF-Token": csrfToken,
          "Idempotency-Key": original.key,
        },
      });
      const result = response.status === 204 ? {} : await response.json();
      if (!active.current) return null;
      if (!response.ok) {
        if (response.status < 500 && response.status !== 429) {
          intent.current = null;
          setPending(false);
        }
        if (response.status === 401 || response.status === 403) setDenied(true);
        throw new Error(result.code ?? "Request unavailable");
      }
      intent.current = null;
      setPending(false);
      setMessage("Saved.");
      return result;
    } catch (e) {
      if (active.current)
        setMessage(e instanceof Error ? e.message : "Request unavailable");
      return null;
    } finally {
      loading.current = false;
      if (active.current) setBusy(false);
    }
  }
  return { ready, denied, busy, pending, message, read, send, setMessage };
}
export function OperationsNavigation() {
  return (
    <nav className="button-row">
      <a href="/">Dashboard</a>
      <a href="/operations-center">Operations center</a>
      <a href="/notifications">Notifications</a>
      <a href="/clients">Clients</a>
      <a href="/clients/new">Client intake</a>
      <a href="/team">Team and assignments</a>
      <a href="/memberships">Memberships</a>
      <a href="/entitlements">Session entitlements</a>
      <a href="/scheduling">Schedule</a>
      <a href="/bookings">Bookings</a>
      <a href="/attendance">Attendance</a>
      <a href="/commercial">Commercial</a>
      <a href="/purchase-funding">Purchase funding</a>
      <a href="/finance">Receivables</a>
      <a href="/financial-integrity">Financial integrity</a>
    </nav>
  );
}
