import { canOperate } from '../../lib/staff-access';
import { cookies, headers } from 'next/headers';
import { accessCookie, api, forwardedClientIp } from '../../lib/session';
import { MembershipWorkspace } from './workspace';
export const metadata = { title: 'Memberships | Strength Studio' };
export default async function Page() {
  const token = (await cookies()).get(accessCookie)?.value;
  const response = token
    ? await api('me', 'GET', { token, forwardedFor: forwardedClientIp({ headers: await headers() }) }).catch(() => null)
    : null;
  if (!response?.ok)
    return (
      <main className="entry">
        <p>Sign in to manage Memberships.</p>
        <a href="/">Sign in</a>
      </main>
    );
  const actor = await response.json();
  if (!canOperate(actor, 'membership.manage') && !canOperate(actor, 'membership.activate'))
    return (
      <main className="entry">
        <p>Your account does not have permission to manage Memberships.</p>
        <a href="/">Dashboard</a>
      </main>
    );
  return <MembershipWorkspace key={actor.id} actor={actor} />;
}
