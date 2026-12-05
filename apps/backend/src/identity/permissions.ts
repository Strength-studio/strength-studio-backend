import { Prisma, Role, StaffPermission } from "@prisma/client";

export type Action = "operations.read" | "operations.export" | "booking.request" | "notification.manage"
  | "payment.authorize"
  | "payment.reallocate"
  | "payment.correction.request"
  | "finance.correct"
  | "credit.adjust"
  | "credit.apply"
  | "credit.convert"
  | "refund.request"
  | "refund.decide"
  | "refund.execute"
  | "refund.reconcile"
  | "finance.reconcile"
  | "receipt.configure"
  | "finance.read"
  | "installment.manage"
  | "attendance.verify"
  | "entitlement.read"
  | "entitlement.adjust"
  | "coach.clients.read"
  | "account.self"
  | "client.manage"
  | "user.manage"
  | "staff.grant.manage"
  | "membership.manage"
  | "studio.configure"
  | "membership.activate"
  | "membership.activate_exception"
  | "commission.read"
  | "commission.own.read"
  | "catalog.read"
  | "catalog.manage"
  | "audit.read"
  | "purchase.accept_record"
  | "purchase.funding.read"
  | "payment.record"
  | "payment.verify"
  | "payment.allocate"
  | "schedule.read"
  | "schedule.manage"
  | "schedule.read_own"
  | "booking.read"
  | "booking.assist"
  | "booking.approve"
  | "booking.cancel.decide"
  | "attendance.read"
  | "attendance.submit"
  | "attendance.return"
  | "attendance.reaffirm";

export const legacyStaffActions = [
  "attendance.verify",
  "payment.correction.request",
  "client.manage",
  "catalog.read",
  "catalog.manage",
  "audit.read",
  "payment.record",
] as const;
const delegatedStaffActions = [
  "finance.read", "installment.manage", "payment.verify", "payment.allocate", "payment.authorize",
  "membership.activate", "membership.manage", "schedule.read", "schedule.manage",
  "booking.read", "booking.assist", "booking.approve", "booking.cancel.decide", "attendance.read",
  "refund.request", "refund.decide", "refund.execute", "refund.reconcile",
] as const;
const staffActions = new Set<Action>([...legacyStaffActions, ...delegatedStaffActions]);
const legacyPermissions = legacyStaffActions.map(a => a.toUpperCase().replaceAll(".", "_") as StaffPermission);
// Existing dormant rows never gain authority through an upgrade. New actions require explicit Admin reapproval.
export const effectiveGrantWhere = { revokedAt: null, OR: [
  { permission: { in: legacyPermissions } }, { approvedAt: { not: null } },
] } satisfies Prisma.StaffGrantWhereInput;

// F-17: Reject all dormant/unimplemented Staff grants; only effective staffActions are assignable.
export const allStaffPermissions = new Map<string, StaffPermission>(
  Object.values(StaffPermission).map(
    (value) => [value.toLowerCase().replaceAll("_", "."), value] as const,
  ),
);

export const effectiveStaffPermissionSet = new Set<StaffPermission>(
  Object.values(StaffPermission).filter((value) =>
    staffActions.has(value.toLowerCase().replaceAll("_", ".") as Action),
  ),
);

export const staffPermissions = new Map<string, StaffPermission>(
  [...allStaffPermissions.entries()].filter(([action]) =>
    staffActions.has(action as Action),
  ),
);

const adminActions = new Set<Action>([
 "operations.read", "operations.export",
  "notification.manage",
  "payment.authorize",
  "payment.reallocate",
  "payment.correction.request",
  "finance.correct",
  "credit.adjust",
  "credit.apply",
  "credit.convert",
  "refund.request",
  "refund.decide",
  "refund.execute",
  "refund.reconcile",
  "finance.reconcile",
  "receipt.configure",
  "finance.read",
  "installment.manage",
  "attendance.verify",
  "entitlement.read",
  "entitlement.adjust",
  "account.self",
  "client.manage",
  "user.manage",
  "staff.grant.manage",
  "studio.configure",
  "membership.manage",
  "membership.activate",
  "membership.activate_exception",
  "commission.read",
  "catalog.read",
  "catalog.manage",
  "audit.read",
  "purchase.accept_record",
  "purchase.funding.read",
  "payment.record",
  "payment.verify",
  "payment.allocate",
  "schedule.read",
  "schedule.manage",
  "booking.read",
  "booking.assist",
  "booking.approve",
  "booking.cancel.decide",
  "attendance.read",
  "attendance.return",
]);

export function hasAction(
  role: Role,
  grants: StaffPermission[],
  action: Action,
): boolean {
  if (action === "account.self") return Object.values(Role).includes(role);
  if (role === Role.ADMIN) return adminActions.has(action);
  if (role === Role.COACH)
    return (
      action === "commission.own.read" ||
      action === "coach.clients.read" ||
      action === "schedule.read_own" ||
      action === "attendance.read" ||
      action === "attendance.submit" ||
      action === "attendance.reaffirm"
    );
  if (role === Role.CLIENT)
    return (
      action === "booking.request" ||
      action === "catalog.read" ||
      action === "entitlement.read" ||
      action === "finance.read" ||
      action === "refund.request"
    );
  if (role === Role.STAFF && ["attendance.read", "attendance.return"].includes(action) && grants.includes(StaffPermission.ATTENDANCE_VERIFY)) return true;
  if (role !== Role.STAFF || !staffActions.has(action)) return false;
  const permission = staffPermissions.get(action);
  return permission !== undefined && grants.includes(permission);
}
