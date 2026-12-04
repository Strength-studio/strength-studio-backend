import { cookies, headers } from "next/headers";
import { accessCookie, api, forwardedClientIp } from "../../lib/session";
import { FinancialWorkspace } from "./workspace";
export const metadata = { title: "Financial integrity | Strength Studio" };
export default async function Page() {
  const token = (await cookies()).get(accessCookie)?.value;
  const response = token
    ? await api("me", "GET", { token, forwardedFor: forwardedClientIp({ headers: await headers() }) }).catch(() => null)
    : null;
  const actor = response?.ok ? await response.json() : null;
  const canAccess =
    actor &&
    (actor.role === "ADMIN" ||
      actor.role === "CLIENT" ||
      (actor.role === "STAFF" &&
        Array.isArray(actor.permissions) &&
        actor.permissions.includes("payment.correction.request")));
  if (!canAccess)
    return (
      <main>
        <p>Sign in with an authorized account to view financial workflows.</p>
        <a href="/">Dashboard</a>
      </main>
    );
  return <FinancialWorkspace key={actor.id} actor={actor} />;
}
