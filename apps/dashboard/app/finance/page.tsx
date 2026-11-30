import { cookies } from 'next/headers';
import { accessCookie, api } from '../../lib/session';
import { FinanceWorkspace } from './workspace';
export const metadata = {
  title: 'Receivables and installments | Strength Studio',
};
export default async function Page() {
  const token = (await cookies()).get(accessCookie)?.value;
  const response = token
    ? await api('me', 'GET', { token }).catch(() => null)
    : null;
  const actor = response?.ok ? await response.json() : null;
  if (!actor || !['ADMIN', 'CLIENT'].includes(actor.role))
    return (
      <main className="entry">
        <p>Sign in with an authorized account to view financial history.</p>
        <a href="/">Dashboard</a>
      </main>
    );
  return <FinanceWorkspace key={actor.id} actor={actor} />;
}
