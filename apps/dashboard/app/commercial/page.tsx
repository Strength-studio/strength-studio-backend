import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { accessCookie, api, forwardedClientIp, refreshCookie } from '../../lib/session';
import { ClientHistoryBoundary } from '../clients/history-boundary';
import { CommercialWorkspace } from './workspace';
import { StaffPaymentRecorder } from './staff-payment-recorder';

export const metadata = { title: 'Purchase operations | Strength Studio', referrer: 'no-referrer' };

export default async function CommercialPage() {
  const session = await cookies();
  const token = session.get(accessCookie)?.value;
  if (!token && session.has(refreshCookie)) redirect('/?session=expired');
  const response = token ? await api('me', 'GET', { token, forwardedFor: forwardedClientIp({ headers: await headers() }) }).catch(() => null) : null;
  if (response?.status === 401) redirect('/?session=expired');
  const account = response?.ok ? await response.json().catch(() => null) : null;
  const staffCanRecordPayment =
    account?.role === 'STAFF' &&
    Array.isArray(account.permissions) &&
    account.permissions.includes('PAYMENT_RECORD');
  const error = !token ? 'Sign in to continue.' : !account ? 'Purchase operations are temporarily unavailable.'
    : account.role !== 'ADMIN' && !staffCanRecordPayment ? 'Your account does not have access to Purchase operations.' : null;
  if (error) return <main className="entry"><section className="panel entry-card"><h1>Purchase operations</h1>
    <p role="alert" className="notice error">{error}</p><a href="/">Back to dashboard</a></section></main>;
  return <ClientHistoryBoundary>
    <aside className="sidebar"><div className="brand"><strong>Strength Studio</strong></div><nav aria-label="Studio navigation">
      <a href="/">Catalog</a><a href="/clients">Clients</a><a href="/commercial" className="active" aria-current="page">{account.role === 'ADMIN' ? 'Purchase operations' : 'Record payment'}</a>
      {account.role === 'ADMIN' ? <><a href="/purchase-funding">Purchase funding</a><a href="/bookings">Bookings</a><a href="/attendance">Attendance</a></> : null}
    </nav></aside><main className="workspace-main"><div className="workspace-content">
      <header className="section-heading"><div><h1>{account.role === 'ADMIN' ? 'Purchase operations' : 'Record payment'}</h1><p>{account.role === 'ADMIN' ? 'Existing-Client purchase or SAR 0 issuance, funding review and explicit activation.' : 'Delegated Staff receipt recording only.'}</p></div></header>
      {account.role === 'ADMIN' ? <CommercialWorkspace key={account.id} actorId={account.id} /> : <StaffPaymentRecorder key={account.id} actorId={account.id} />}
    </div></main>
  </ClientHistoryBoundary>;
}
