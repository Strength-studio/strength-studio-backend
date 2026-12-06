import { PurchaseType } from '@prisma/client';
import { Transaction } from '../platform/database';

/**
 * RE-E-L09: Acquires a per-client FOR NO KEY UPDATE lock on app_user BEFORE locking
 * membership, matching PurchaseAcceptanceService's lock order (app_user -> membership)
 * so concurrent renewal + extend/adjust/reverse operations serialize without deadlocks.
 */
export async function lockClientForMembership(
  tx: Transaction,
  membershipId: string,
): Promise<string | null> {
  const rows = await tx.$queryRaw<{ client_id: string }[]>`
    SELECT p.client_id
    FROM public.membership m
    JOIN public.purchase p ON p.id = m.purchase_id
    WHERE m.id = ${membershipId}::uuid
  `;
  const clientId = rows[0]?.client_id ?? null;
  if (clientId) {
    await tx.$queryRaw`
      SELECT id FROM public.app_user WHERE id = ${clientId}::uuid FOR NO KEY UPDATE
    `;
  }
  return clientId;
}

/**
 * RE-E-L09: Returns true if another active or pending purchase exists for the same
 * (clientId, packageVersionId, type), using the exact active-duplicate invariant from
 * Migration #32's guard_purchase_active_duplicate().
 */
export async function hasCompetingRenewal(
  tx: Transaction,
  params: {
    purchaseId: string;
    clientId: string;
    packageVersionId: string;
    type: PurchaseType;
  },
): Promise<boolean> {
  const rows = await tx.$queryRaw<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1
      FROM public.purchase p
      LEFT JOIN public.membership m ON m.purchase_id = p.id
      WHERE p.id <> ${params.purchaseId}::uuid
        AND p.client_id = ${params.clientId}::uuid
        AND p.package_version_id = ${params.packageVersionId}::uuid
        AND p.type = ${params.type}::purchase_type
        AND (
          m.id IS NULL
          OR m.status = 'PENDING_ACTIVATION'
          OR (
            m.status = 'ACTIVE'
            AND m.terminated_at IS NULL
            AND COALESCE(m.effective_valid_through, m.valid_through) >= (clock_timestamp() AT TIME ZONE 'Asia/Riyadh')::date
            AND (
              m.initial_session_allowance IS NULL
              OR COALESCE(
                (SELECT SUM(e.units) FROM public.entitlement_entry e WHERE e.membership_id = m.id),
                0
              ) > 0
              OR EXISTS (
                SELECT 1
                FROM public.booking b
                JOIN public.scheduled_session s ON s.id = b.scheduled_session_id
                LEFT JOIN public.attendance_verification v ON v.id = b.current_verification_id
                WHERE b.membership_id = m.id
                  AND b.status = 'CONFIRMED'
                  AND s.cancelled_at IS NULL
                  AND v.id IS NULL
              )
            )
          )
        )
    ) AS exists
  `;
  return rows[0]?.exists === true;
}
