import { canOperate } from '../../lib/staff-access';
import { cookies, headers } from 'next/headers';
import { accessCookie, api, forwardedClientIp } from '../../lib/session';
import { FinanceWorkspace } from './workspace';
export const metadata = {
  title: 'Receivables and installments | Strength Studio',
};
export default async function Page() {
  const token = (await cookies()).get(accessCookie)?.value;
  const response = token
    ? await api('me', 'GET', { token, forwardedFor: forwardedClientIp({ headers: await headers() }) }).catch(() => null)
    : null;
  const actor = response?.ok ? await response.json() : null;
  if (!actor || !(actor.role === 'CLIENT' || canOperate(actor, 'finance.read')))
    return (
      <main className="entry">
        <p>Sign in with an authorized account to view financial history.</p>
        <a href="/">Dashboard</a>
      </main>
    );
  return <FinanceWorkspace key={actor.id} actor={actor} />;
}
