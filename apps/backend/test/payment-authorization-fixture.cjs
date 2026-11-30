const { randomUUID } = require("node:crypto");
// Explicit owner-only seed of a separately evidenced Admin authorization. Legacy
// migration fixtures remain at their historical boundary when this table is absent.
module.exports = async function authorizeFixture(db, paymentId, actorId) {
  const [schema] =
    await db.$queryRaw`SELECT current_database() AS name,to_regclass('public.payment_authorization')::text AS present`;
  if (!schema.name.startsWith("studio_"))
    throw Error("Disposable test database required");
  if (!schema.present) return;
  const write = async (tx) => {
    const id = randomUUID(),
      reason =
        "Synthetic fixture: explicit evidence and duplicate-source review";
    const event = await tx.auditLog.create({
      data: {
        actorId,
        action: "PAYMENT_AUTHORIZED",
        targetType: "PAYMENT_AUTHORIZATION",
        targetId: id,
        requestId: randomUUID(),
        reason,
        redactedDetails: { paymentId, policyRef: "M23-FINANCE-v1" },
      },
    });
    await tx.paymentAuthorization.create({
      data: {
        id,
        paymentId,
        actorId,
        auditId: event.id,
        evidenceExceptionReason: reason,
      },
    });
  };
  return db.$transaction ? db.$transaction(write) : write(db);
};
