import { cookies, headers } from "next/headers";
import { accessCookie, api, forwardedClientIp } from "../../lib/session";
import { AccountRequestWorkspace } from "./workspace";
export const metadata = { title: "Account deletion request | Strength Studio" };
export default async function Page() {
  const token = (await cookies()).get(accessCookie)?.value;
  const response = token
    ? await api("me", "GET", {
        token,
        forwardedFor: forwardedClientIp({ headers: await headers() }),
      }).catch(() => null)
    : null;
  const actor = response?.ok ? await response.json() : null;
  if (!actor || !["CLIENT", "COACH"].includes(actor.role))
    return (
      <main>
        <p>Sign in with your Client or Coach account.</p>
        <a href="/">Sign in</a>
      </main>
    );
  return <AccountRequestWorkspace key={actor.id} actor={actor} />;
}
