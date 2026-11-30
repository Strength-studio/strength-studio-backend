import { cookies } from 'next/headers';
import { accessCookie, api } from '../../lib/session';
import { InboxWorkspace } from './workspace';
export const metadata = { title: 'Notifications | Strength Studio' };
export default async function Page() {
  const token = (await cookies()).get(accessCookie)?.value;
  const response = token
    ? await api('me', 'GET', { token }).catch(() => null)
    : null;
  const actor = response?.ok ? await response.json() : null;
  return actor ? (
    <InboxWorkspace key={actor.id} actor={actor} />
  ) : (
    <main>
      <p>Sign in to read your notifications.</p>
      <a href="/">Dashboard</a>
    </main>
  );
}
