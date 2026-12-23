import { cookies, headers } from "next/headers";
import { accessCookie, api, forwardedClientIp } from "../../lib/session";
import { AccountRequestWorkspace } from "../account-request/workspace";
export const metadata = { title: "Admin account requests | Strength Studio" };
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
      <main>
        <p>Admin access required.</p>
        <a href="/">Dashboard</a>
      </main>
    );
  return <AccountRequestWorkspace key={actor.id} actor={actor} />;
}
