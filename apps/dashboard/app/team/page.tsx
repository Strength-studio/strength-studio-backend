import { cookies } from 'next/headers';
import { accessCookie, api } from '../../lib/session';
import { TeamWorkspace } from './workspace';
export const metadata = {
  title: 'Team | Strength Studio',
  referrer: 'no-referrer',
};
export default async function Team() {
  const token = (await cookies()).get(accessCookie)?.value;
  const response = token
    ? await api('me', 'GET', { token }).catch(() => null)
    : null;
  if (!response?.ok)
    return (
      <main className="entry">
        <p>Sign in to open Team operations.</p>
        <a href="/">Sign in</a>
      </main>
    );
  const actor = await response.json();
  if (actor.role !== 'ADMIN')
    return (
      <main className="entry">
        <p>Admin access required.</p>
        <a href="/">Dashboard</a>
      </main>
    );
  return <TeamWorkspace key={actor.id} actor={actor} />;
}
