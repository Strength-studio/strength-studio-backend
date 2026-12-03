import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { accessCookie, api, forwardedClientIp, refreshCookie } from '../../lib/session';
import { Icon } from '../catalog/ui';
import { ClientHistoryBoundary } from '../clients/history-boundary';
import { purchaseUuid } from '../../lib/purchase-funding';
import { FundingViewer } from './viewer';

export const metadata = { title: 'Purchase funding | Strength Studio', referrer: 'no-referrer' };

async function fundingAccess() {
  const session = await cookies();
  const token = session.get(accessCookie)?.value;
  if (!token && session.has(refreshCookie)) redirect('/?session=expired');
  if (!token) return 'Sign in to continue.';
  let response: Response;
  try {
    response = await api('me', 'GET', { token, forwardedFor: forwardedClientIp({ headers: await headers() }) });
  } catch {
    return 'Purchase funding is temporarily unavailable.';
  }
  if (response.status === 401) redirect('/?session=expired');
  if (response.ok) {
    const account = await response.json().catch(() => null);
    if (account) return account.role === 'ADMIN' ? account as { id: string } : 'Your account does not have access to Purchase funding.';
  }
  return 'Purchase funding is temporarily unavailable.';
}

export default async function PurchaseFundingPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const query=await searchParams;
  const initialPurchaseId=typeof query.purchaseId==='string'&&purchaseUuid.test(query.purchaseId)?query.purchaseId.toLowerCase():'';
  const access = await fundingAccess();
  if (typeof access === 'string') return <main className="entry"><section className="panel entry-card">
    <h1>Purchase funding</h1>
    <p className="notice error" role="alert">{access}</p>
    <div className="button-row">
      <a className="button quiet" href="/">Back to dashboard</a>
      {access === 'Purchase funding is temporarily unavailable.' &&
        <a className="button secondary" href="/purchase-funding">Try again</a>}
    </div>
  </section></main>;

  return <ClientHistoryBoundary>
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark"><Icon name="layers" size={23} /></span>
        <div><strong>Strength Studio</strong><span>Studio operations</span></div>
      </div>
      <nav aria-label="Studio navigation">
        <p className="eyebrow">Workspace</p>
        <a href="/"><Icon name="boxes" /> Catalog</a>
        <a href="/purchase-funding" className="active" aria-current="page"><Icon name="file" /> Purchase funding</a>
      </nav>
      <div className="sidebar-foot"><span className="status-dot" /> Studio dashboard</div>
    </aside>
    <main className="workspace-main">
      <div className="topbar"><span className="breadcrumb">Studio <span>/</span> Purchase funding</span></div>
      <div className="workspace-content funding-workspace">
        <header className="section-heading"><div><h1>Purchase funding</h1>
          <p className="muted">Enter a Purchase ID to view its price, allocations, and remaining amount.</p></div>
        </header>
        <FundingViewer actorId={access.id} initialPurchaseId={initialPurchaseId}/>
      </div>
    </main>
  </ClientHistoryBoundary>;
}
