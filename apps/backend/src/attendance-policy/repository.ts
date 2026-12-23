import { Transaction } from "../platform/database";
import { checkedPolicy, defaultPolicy } from "./rules";
export async function loadAttendancePolicy(tx: Transaction) {
  const row = await tx.attendancePolicyVersion.findFirst({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return {
    id: row?.id ?? null,
    policy: checkedPolicy(row?.policy ?? defaultPolicy),
  };
}
