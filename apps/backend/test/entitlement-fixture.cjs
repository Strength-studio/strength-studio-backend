// Historical fixture evidence follows the same immutable activation -> grant source
// contract as live activation. Also usable at migration boundaries before the ledger.
module.exports = async function grantFixture(db, membership, actorId) {
  if (
    membership.status !== 'ACTIVE' ||
    membership.initialSessionAllowance === null
  )
    return;
  const event = await db.auditLog.create({
    data: {
      actorId,
      action: 'MEMBERSHIP_ACTIVATED',
      targetType: 'MEMBERSHIP',
      targetId: membership.id,
      requestId: require('node:crypto').randomUUID(),
      redactedDetails: {
        membershipId: membership.id,
        purchaseId: membership.purchaseId,
        activatedAt: membership.activatedAt.toISOString(),
        initialSessionAllowance: membership.initialSessionAllowance,
      },
    },
  });
  const [{ table }] =
    await db.$queryRaw`SELECT to_regclass('public.entitlement_entry')::text AS "table"`;
  if (table) {
    const purchase = await db.purchase.findUniqueOrThrow({
      where: { id: membership.purchaseId },
      select: { clientId: true },
    });
    await db.entitlementEntry.create({
      data: {
        membershipId: membership.id,
        clientId: purchase.clientId,
        kind: 'INITIAL_GRANT',
        units: membership.initialSessionAllowance,
        sourceKey: 'activation:' + membership.id,
        activationAuditId: event.id,
        actorId,
        auditId: event.id,
        policyRef: 'M23-S5-ATTENDED-v1',
      },
    });
  }
};
