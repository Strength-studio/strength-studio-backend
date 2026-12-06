import { cookies, headers } from "next/headers";
import { accessCookie, api, forwardedClientIp } from "../../lib/session";
import { CommissionWorkspace } from "./workspace";
export const metadata = { title: "Manual Coach commissions | Strength Studio" };
export default async function Page() {
  const token = (await cookies()).get(accessCookie)?.value;
  const response = token
    ? await api("me", "GET", {
        token,
        forwardedFor: forwardedClientIp({ headers: await headers() }),
      }).catch(() => null)
    : null;
  const actor = response?.ok ? await response.json() : null;
  if (actor?.role !== "ADMIN")
    return (
      <main className="entry">
        <p>Admin access required for commission management.</p>
        <a href="/">Dashboard</a>
      </main>
    );
  return <CommissionWorkspace key={actor.id} actor={actor} />;
}
