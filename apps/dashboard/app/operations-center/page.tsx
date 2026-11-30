import { cookies } from "next/headers";
import { accessCookie, api } from "../../lib/session";
import { OperationsWorkspace } from "./workspace";
export const metadata = { title: "Operations center | Strength Studio" };
export default async function Page() {
  const token = (await cookies()).get(accessCookie)?.value,
    response = token
      ? await api("me", "GET", { token }).catch(() => null)
      : null,
    actor = response?.ok ? await response.json() : null;
  return actor?.role === "ADMIN" ? (
    <OperationsWorkspace key={actor.id} actor={actor} />
  ) : (
    <main>
      <p>Sign in as Admin to read studio operations.</p>
      <a href="/">Dashboard</a>
    </main>
  );
}
