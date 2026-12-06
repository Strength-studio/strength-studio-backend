import { cookies, headers } from 'next/headers';
import { accessCookie, api, forwardedClientIp } from '../../lib/session';
import { OwnWorkspace } from '../operations/own-workspace';
export const metadata = { title: 'My workspace | Strength Studio' };
export default async function Page() {
  const token = (await cookies()).get(accessCookie)?.value;
  const response = token
    ? await api('me', 'GET', { token, forwardedFor: forwardedClientIp({ headers: await headers() }) }).catch(() => null)
    : null;
  if (!response?.ok)
    return (
      <main className="entry">
        <p>Sign in to view your workspace.</p>
        <a href="/">Sign in</a>
      </main>
    );
  const actor = await response.json();
  if (actor.role !== 'CLIENT')
    return (
      <main className="entry">
        <p>This workspace is unavailable to your account.</p>
        <a href="/">Dashboard</a>
      </main>
    );
  return <OwnWorkspace key={actor.id} actor={actor} />;
}
