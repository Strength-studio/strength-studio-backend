'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { CatalogError, CatalogWrite, dateTime, get, money, newWrite, Version, write } from '../../lib/catalog';
import { MembershipState, PurchaseFunding } from '../../lib/purchase-funding';
import { MembershipActivation } from '../purchase-funding/activation';

type Client = { id: string; displayName: string; email: string; accountState: string };
type Page<T> = { items: T[]; nextCursor: string | null };
type AuditEvent = { id: string; createdAt: string; actorId: string | null; action: string; targetType: string; targetId: string; requestId: string | null; reason: string | null };
const cents = (value: string) => { const [whole, fraction = ''] = value.split('.'); return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0')); };
type Recovery = { actorId: string; client: Client; version: Version; acceptance: CatalogWrite | null; receipt: Receipt; purchaseId: string; uncertainKeys: string[] };
const rejected = (cause: unknown) => cause instanceof CatalogError && [400, 403, 404, 409, 413].includes(cause.status)
  && !['ACTOR_CHANGED', 'FORBIDDEN', 'IDEMPOTENCY_KEY_EXPIRED', 'IDEMPOTENCY_KEY_REUSED'].includes(cause.code);
type Receipt = { intent?: CatalogWrite; id?: string; verify?: CatalogWrite; verified?: boolean; authorize?: CatalogWrite; authorized?: boolean; allocate?: CatalogWrite; allocated?: boolean };

export function CommercialWorkspace({ actorId }: { actorId: string }) {
  const [accessFailure, setAccessFailure] = useState<401 | 403 | null>(null);
  if (accessFailure) return <p className="notice error" role="alert">{accessFailure === 401
    ? 'Your session expired. Sign in again to continue.' : 'Your account does not have access to Purchase operations.'}</p>;
  return <CommercialWorkflow actorId={actorId} onAccessFailure={setAccessFailure} />;
}

function CommercialWorkflow({ actorId, onAccessFailure }: { actorId: string; onAccessFailure: (status: 401 | 403) => void }) {
  const [clients, setClients] = useState<Client[]>([]), [versions, setVersions] = useState<Version[]>([]);
  const [clientCursor, setClientCursor] = useState<string | null>(null), [packageCursor, setPackageCursor] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [clientId, setClientId] = useState(''), [versionId, setVersionId] = useState('');
  const [purchaseType, setPurchaseType] = useState<'POSITIVE_PRICE' | 'COMPLIMENTARY'>('POSITIVE_PRICE');
  const complimentary = purchaseType === 'COMPLIMENTARY';
  const [agreementMethod, setAgreementMethod] = useState('SIGNED_AGREEMENT');
  const [agreementEvidence, setAgreementEvidence] = useState(''), [purpose, setPurpose] = useState('');
  const [amount, setAmount] = useState(''), [method, setMethod] = useState('BANK_TRANSFER');
  const [authorizationReason,setAuthorizationReason]=useState('');
  const [namespaceId,setNamespaceId]=useState(''),[identifier,setIdentifier]=useState('');
  const [reference, setReference] = useState(''), [evidence, setEvidence] = useState('');
  const [purchaseId, setPurchaseId] = useState(''), [paymentId, setPaymentId] = useState('');
  const [funding, setFunding] = useState<PurchaseFunding | null>(null), [membership, setMembership] = useState<MembershipState | null>(null);
  const [audit, setAudit] = useState<AuditEvent[]>([]), [auditCursor, setAuditCursor] = useState<string | null>(null);
  const [activationRevision, setActivationRevision] = useState(0);
  const [busy, setBusy] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [acceptanceStarted, setAcceptanceStarted] = useState(false), [paymentStarted, setPaymentStarted] = useState(false);
  const acceptance = useRef<CatalogWrite | null>(null), receipt = useRef<Receipt>({}), inFlight = useRef(false);
  const active = useRef(true);
  const transport = useRef(new AbortController());
  const eligibleVersions = versions.filter(item => /^0(?:\.0+)?$/.test(item.price) === complimentary);
  const client = clients.find(item => item.id === clientId), version = eligibleVersions.find(item => item.id === versionId);

  const uncertain = useRef(new Set<string>());
  const recoveryKey = `studio-commercial-pending:${actorId}`;
  const [recovered, setRecovered] = useState(false);
  // Persist each immutable command before sending it. Navigation must never turn
  // a lost acknowledgement into a fresh financial request with a new key.
  function remember(knownPurchaseId = purchaseId) {
    if (!client || !version) throw new Error('WORKFLOW_CHOICES_MISSING');
    const value: Recovery = { actorId, client, version, acceptance: acceptance.current, receipt: receipt.current, purchaseId: knownPurchaseId, uncertainKeys: [...uncertain.current] };
    try { sessionStorage.setItem(recoveryKey, JSON.stringify(value)); }
    catch { throw new CatalogError(400, 'RECOVERY_STORAGE_UNAVAILABLE'); }
  }
  async function execute<T>(intent: CatalogWrite, signal: AbortSignal) {
    const wasUnknown = uncertain.current.has(intent.key);
    // Save uncertainty before dispatch, including crashes between server commit and local acknowledgement.
    uncertain.current.add(intent.key);
    try { remember(); }
    catch (cause) {
      if (!wasUnknown) uncertain.current.delete(intent.key);
      if (wasUnknown) throw new CatalogError(503, 'PRIOR_OUTCOME_UNKNOWN_STORAGE_UNAVAILABLE');
      throw cause;
    }
    try { return await write<T>(intent, signal, { 'X-Studio-Actor': actorId }); }
    catch (cause) {
      if (rejected(cause) && !wasUnknown) { uncertain.current.delete(intent.key); remember(); }
      if (rejected(cause) && wasUnknown) throw new CatalogError(503, `PRIOR_OUTCOME_UNKNOWN_${(cause as CatalogError).code}`);
      throw cause;
    }
  }
  function acknowledge(intent: CatalogWrite, knownPurchaseId = purchaseId) {
    uncertain.current.delete(intent.key);
    try { remember(knownPurchaseId); }
    catch { throw new Error('RECOVERY_ACKNOWLEDGEMENT_UNCONFIRMED'); }
  }
  function failed(cause: unknown) {
    if (!active.current) return;
    if (cause instanceof CatalogError && (cause.status === 401 || (cause.status === 403 && ['FORBIDDEN', 'ACTOR_CHANGED'].includes(cause.code)))) {
      active.current = false;
      transport.current.abort();
      acceptance.current = null; receipt.current = {};
      // Keep the original actor-scoped checkpoint for safe recovery after sign-in.
      // Unmount the workflow to discard all Client, agreement, receipt, funding and audit state.
      onAccessFailure(cause.status as 401 | 403);
      if (cause.status === 401) window.location.replace('/?session=expired');
      return;
    }
    setError(rejected(cause) ? `Request rejected (${(cause as CatalogError).code}). No change was accepted by this request. Correct the inputs and retry.`
      : `The outcome is unknown${cause instanceof CatalogError ? ` (${cause.code})` : ''}. Retry safely with the original request. Do not record a replacement transaction.`);
  }
  async function current<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (!active.current) throw new Error('WORKSPACE_INVALIDATED');
    const controller = transport.current;
    try {
      const result = await run(controller.signal);
      if (!active.current || controller !== transport.current) throw new Error('WORKSPACE_INVALIDATED');
      return result;
    } catch (cause) { if (controller === transport.current) failed(cause); throw cause; }
  }
  async function chooseClients(after: string | null = null) {
    const query = new URLSearchParams({ limit: '20', accountState: 'ACTIVE', ...(search.trim() ? { q: search.trim() } : {}), ...(after ? { after } : {}) });
    const page = await current(signal => get<Page<Client>>(`clients?${query}`, signal));
    setClients(previous => after ? [...previous, ...page.items] : page.items); setClientCursor(page.nextCursor);
  }
  async function choosePackages(after: string | null = null) {
    const page = await current(signal => get<Page<Version>>('packages?' + new URLSearchParams({ limit: '20', ...(after ? { after } : {}) }), signal));
    const eligible = page.items.filter(item => item.currency === 'SAR');
    setVersions(previous => after ? [...previous, ...eligible] : eligible); setPackageCursor(page.nextCursor);
  }
  async function readAudit(after: string | null = null) {
    const page = await current(signal => get<Page<AuditEvent>>(`purchases/${purchaseId}/audit?` + new URLSearchParams({ limit: '20', ...(after ? { after } : {}) }), signal));
    setAudit(previous => after ? [...previous, ...page.items] : page.items); setAuditCursor(page.nextCursor);
  }
  async function refresh(resetActivation = false, id = purchaseId) {
    const [f, m] = await Promise.all([current(signal => get<PurchaseFunding>(`purchases/${id}/funding`, signal)),
      current(signal => get<MembershipState>(`purchases/${id}/membership`, signal))]);
    if (!active.current) throw new Error('WORKSPACE_INVALIDATED');
    setFunding(f); setMembership(m);
    if (resetActivation) setActivationRevision(value => value + 1);
  }
  async function reading(run: () => Promise<void>) {
    if (!active.current || inFlight.current) return;
    const controller = transport.current;
    inFlight.current = true; setBusy(true); setError('');
    try { await run(); } catch (cause) { if (controller === transport.current) failed(cause); } finally {
      if (controller === transport.current) { inFlight.current = false; if (active.current) setBusy(false); }
    }
  }
  useEffect(() => {
    active.current = true;
    if (transport.current.signal.aborted) transport.current = new AbortController();
    void reading(async () => {
      const saved = sessionStorage.getItem(recoveryKey);
      if (saved) {
        const value = JSON.parse(saved) as Recovery;
        if (value.actorId !== actorId || !value.client?.id || !value.version?.id) throw new Error('RECOVERY_INVALID');
        acceptance.current = value.acceptance; receipt.current = value.receipt; uncertain.current = new Set(value.uncertainKeys ?? []);
        setClients([value.client]); setVersions([value.version]); setClientId(value.client.id); setVersionId(value.version.id);
        setPurchaseType(value.acceptance?.path === 'purchases/complimentary' ? 'COMPLIMENTARY' : 'POSITIVE_PRICE');
        const terms = value.acceptance ? JSON.parse(value.acceptance.body) : {};
        setAgreementMethod(terms.agreementMethod ?? 'SIGNED_AGREEMENT'); setAgreementEvidence(terms.agreementEvidence ?? ''); setPurpose(terms.purpose ?? '');
        const payment = value.receipt.intent ? JSON.parse(value.receipt.intent.body) : {};
        setAmount(payment.amount ?? value.version.price); setMethod(payment.method ?? 'BANK_TRANSFER');
        setReference(payment.reference ?? ''); setEvidence(payment.evidence ?? '');
        setNamespaceId(payment.receiptNamespaceId ?? ''); setIdentifier(payment.receiptIdentifier ?? '');
        setAuthorizationReason(value.receipt.authorize ? JSON.parse(value.receipt.authorize.body).evidenceExceptionReason : '');
        setAcceptanceStarted(!!value.acceptance); setPaymentStarted(!!value.receipt.intent);
        setPurchaseId(value.purchaseId); setPaymentId(value.receipt.id ?? ''); setRecovered(true);
        setNotice('Resumed this tab’s unfinished workflow. Retry unresolved steps with their original request.');
      } else { await chooseClients(); await choosePackages(); }
    });
    return () => { active.current = false; transport.current.abort(); inFlight.current = false; acceptance.current = null; receipt.current = {}; };
  }, []);

  async function accept(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !client || !version) return;
    await reading(async () => {
      acceptance.current ??= newWrite(complimentary ? 'purchases/complimentary' : 'purchases/positive-price', { clientId, packageId: version.packageId, packageVersionId: version.id,
        agreementMethod, agreementEvidence: agreementEvidence.trim(), purpose: purpose.trim() });
      setAcceptanceStarted(true);
      let result: { purchaseId?: string };
      const intent = acceptance.current;
      try { result = await current(signal => execute<{ purchaseId: string }>(intent, signal)); } catch (cause) {
        if (rejected(cause)) {
          acceptance.current = null; setAcceptanceStarted(false); sessionStorage.removeItem(recoveryKey);
        }
        throw cause;
      }
      if (!result.purchaseId) throw new Error('Missing purchase identifier');
      acknowledge(intent, result.purchaseId); setPurchaseId(result.purchaseId); setAmount(version.price);
      setNotice(complimentary ? 'Complimentary purchase issued. No payment is required. Membership has not been activated.'
        : 'Purchase accepted. Membership has not been activated.');
      if (complimentary) await refresh(false, result.purchaseId);
    });
  }
  async function fund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !purchaseId || !client || complimentary) return;
    if (!/^(?:0|[1-9][0-9]{0,14})(?:\.[0-9]{1,2})?$/.test(amount) || /^0(?:\.0+)?$/.test(amount)) { setError('Enter a positive SAR amount with at most two decimal places.'); return; }
    if (!paymentStarted && version && cents(amount) > cents(version.price)) { setError('The payment for this workflow cannot exceed the frozen purchase price. Review the amount.'); return; }
    await reading(async () => {
      const checkpoint = receipt.current;
      checkpoint.intent ??= newWrite('payments', { clientId, intakeId: crypto.randomUUID(), amount, currency: 'SAR', method,
        receivedAt: new Date().toISOString(), ...(namespaceId||identifier?{receiptNamespaceId:namespaceId,receiptIdentifier:identifier}:{}), ...(reference.trim() ? { reference: reference.trim() } : {}), ...(evidence.trim() ? { evidence: evidence.trim() } : {}) });
      setPaymentStarted(true);
      if (!checkpoint.id) {
        let result: { paymentId?: string };
        const intent = checkpoint.intent;
        try { result = await current(signal => execute<{ paymentId: string }>(intent, signal)); } catch (cause) {
          if (rejected(cause)) { checkpoint.intent = undefined; setPaymentStarted(false); remember(); }
          throw cause;
        }
        if (!result.paymentId) throw new Error('Missing receipt identifier');
        checkpoint.id = result.paymentId; acknowledge(intent); setPaymentId(result.paymentId);
      }
      if (!checkpoint.verified) {
        checkpoint.verify ??= newWrite(`payments/${checkpoint.id}/verify`, {});
        remember(); const intent = checkpoint.verify;
        await current(signal => execute(intent, signal)); checkpoint.verified = true; acknowledge(intent);
      }
      await refresh();
      setNotice('Receipt recorded and verified. Review its evidence and duplicate identity before separate spending authorization.');
    });
  }

  async function authorizeAndAllocate(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(!receipt.current.verified||!authorizationReason.trim()||!window.confirm('Authorize this verified receipt for spending, then allocate the displayed amount to this purchase?'))return;
    await reading(async()=>{
      const checkpoint=receipt.current;
      if(!checkpoint.authorized){
        checkpoint.authorize??=newWrite(`payments/${checkpoint.id}/authorize`,{evidenceExceptionReason:authorizationReason.trim()}); remember(); const intent=checkpoint.authorize;
        try { await current(signal=>execute(intent,signal)); }
        catch(cause) { if(rejected(cause)){checkpoint.authorize=undefined;remember();} throw cause; }
        checkpoint.authorized=true;acknowledge(intent);
      }
      if(!checkpoint.allocated){checkpoint.allocate??=newWrite(`payments/${checkpoint.id}/allocations`,{purchaseId,amount:JSON.parse(checkpoint.intent!.body).amount});remember();const intent=checkpoint.allocate;await current(signal=>execute(intent,signal));checkpoint.allocated=true;acknowledge(intent);}
      await refresh();setNotice('Payment explicitly authorized and allocated. Membership activation is a separate Admin action.');
    });
  }

  return <section className="panel commercial-workspace" aria-busy={busy}>
    <header className="panel-heading"><h2>{complimentary ? 'Complimentary purchase' : 'Positive-price purchase'}</h2><span className="badge published">Admin workflow</span></header>
    {recovered && <p className="notice">Unfinished workflow recovered for this account.</p>}
    {error && <p className="notice error" role="alert">{error}</p>}{notice && <p className="notice" role="status">{notice}</p>}
    {!purchaseId ? <>
      <form className="filters" onSubmit={event => { event.preventDefault(); setClientId(''); void reading(() => chooseClients()); }}>
        <label>Find active Client<input name="clientSearch" value={search} maxLength={120} onChange={event => { setSearch(event.target.value); setClientCursor(null); }} disabled={busy || acceptanceStarted} /></label>
        <button className="button secondary" disabled={busy || acceptanceStarted}>Search Clients</button>
      </form>
      {!acceptanceStarted && <button type="button" disabled={busy} onClick={() => void reading(async () => { await chooseClients(); await choosePackages(); })}>Reload choices</button>}
      <form className="commercial-form" onSubmit={accept}>
        <label>Purchase type<select name="purchaseType" value={purchaseType} onChange={event => {
          setPurchaseType(event.target.value as 'POSITIVE_PRICE' | 'COMPLIMENTARY'); setVersionId('');
        }} disabled={busy || acceptanceStarted}>
          <option value="POSITIVE_PRICE">Positive-price purchase</option><option value="COMPLIMENTARY">Complimentary (SAR 0)</option>
        </select></label>
        <label>Existing active Client<select name="clientId" required value={clientId} onChange={event => setClientId(event.target.value)} disabled={busy || acceptanceStarted}>
          <option value="">Select Client</option>{clients.map(item => <option key={item.id} value={item.id}>{item.displayName} — {item.email}</option>)}</select></label>
        {clientCursor && <button type="button" disabled={busy || acceptanceStarted} onClick={() => void reading(() => chooseClients(clientCursor))}>Load more Clients</button>}
        <label>{complimentary ? 'Published SAR 0 package' : 'Published positive-price package'}<select name="packageVersionId" required value={versionId} onChange={event => setVersionId(event.target.value)} disabled={busy || acceptanceStarted}>
          <option value="">Select package</option>{eligibleVersions.map(item => <option key={item.id} value={item.id}>{item.name} · v{item.version} · {money(item.price)}</option>)}</select></label>
        {packageCursor && <button type="button" disabled={busy || acceptanceStarted} onClick={() => void reading(() => choosePackages(packageCursor))}>Load more packages</button>}
        {!eligibleVersions.length && <p>No eligible packages on this page. Load more if available.</p>}
        {version && <p>Price: {money(version.price)} · Validity: {version.validityDays} days. Terms freeze on acceptance.</p>}
        <label>Agreement method<select name="agreementMethod" value={agreementMethod} onChange={event => setAgreementMethod(event.target.value)} disabled={busy || acceptanceStarted}>
          <option value="SIGNED_AGREEMENT">Signed agreement</option><option value="VERBAL_AGREEMENT">Verbal agreement</option></select></label>
        <label>Agreement evidence<textarea name="agreementEvidence" required maxLength={2000} value={agreementEvidence} onChange={event => setAgreementEvidence(event.target.value)} disabled={busy || acceptanceStarted} /></label>
        <label>{complimentary ? 'Complimentary purpose' : 'Purpose'}<input name="purpose" required maxLength={240} value={purpose} onChange={event => setPurpose(event.target.value)} disabled={busy || acceptanceStarted} /></label>
        <button className="button primary" disabled={busy || !clientId || !versionId || !agreementEvidence.trim() || !purpose.trim()}>{acceptanceStarted ? 'Retry same acceptance' : complimentary ? 'Issue complimentary purchase' : 'Record purchase acceptance'}</button>
      </form>
    </> : <>
      <p>Purchase ID: <code data-purchase-id="">{purchaseId}</code> · Client: {client?.displayName}</p>
      {paymentId && <p>Payment ID: <code data-payment-id="">{paymentId}</code> · {receipt.current.allocated ? 'Allocated' : receipt.current.verified ? 'Verified; spending authorization pending' : 'Recorded; verification pending'}</p>}
      {paymentId && <a href="/purchase-funding" target="_blank" rel="noopener noreferrer">Review the purchase in Purchase funding using its ID</a>}
      <p className="muted">Unfinished request details are kept in this tab for safe recovery after navigation. Copy the purchase and receipt identifiers before closing the tab.</p>
      {(complimentary || receipt.current.allocated) && !busy && !error && <button type="button" onClick={() => { sessionStorage.removeItem(recoveryKey); window.location.assign('/commercial'); }}>Finish and start another purchase</button>}
      {recovered && complimentary && !funding && <p>Refresh funding and membership to resume activation.</p>}
      {!funding && complimentary && <div>
        <p>Review the zero-price funding and pending Membership before explicitly activating. No payment receipt is needed.</p>
        <button type="button" className="button secondary" disabled={busy} onClick={() => void reading(() => refresh())}>Refresh funding and membership</button>
      </div>}
      {!funding && !complimentary && <form className="commercial-form" onSubmit={fund}>
        <label>Payment amount (SAR)<input name="amount" required inputMode="decimal" pattern="(0|[1-9][0-9]{0,14})(\.[0-9]{1,2})?" value={amount} onChange={event => setAmount(event.target.value)} disabled={busy || paymentStarted} /></label>
        <label>Payment method<select name="paymentMethod" value={method} onChange={event => setMethod(event.target.value)} disabled={busy || paymentStarted}>
          <option value="CASH">Cash</option><option value="BANK_TRANSFER">Bank transfer</option><option value="MADA">Mada</option><option value="STC_PAY">STC Pay</option></select></label>
        <label>Payment reference (optional)<input name="reference" maxLength={200} value={reference} onChange={event => setReference(event.target.value)} disabled={busy || paymentStarted} /></label>
        <label>Payment evidence (optional)<textarea name="evidence" maxLength={2000} value={evidence} onChange={event => setEvidence(event.target.value)} disabled={busy || paymentStarted} /></label>
        <label>Controlled receipt namespace ID (optional)<input name="receiptNamespaceId" value={namespaceId} disabled={busy||paymentStarted} onChange={e=>setNamespaceId(e.target.value)}/></label><label>Exact physical receipt identifier (with namespace)<input name="receiptIdentifier" value={identifier} maxLength={200} disabled={busy||paymentStarted} onChange={e=>setIdentifier(e.target.value)}/></label>
        <button className="button primary" disabled={busy || !/^(?:0|[1-9][0-9]{0,14})(?:\.[0-9]{1,2})?$/.test(amount) || /^0(?:\.0+)?$/.test(amount)}>
          {paymentStarted ? 'Retry receipt verification' : 'Record and verify payment'}</button>
      </form>}
      {receipt.current.verified&&(!receipt.current.allocated||!!error||!funding)&&<form onSubmit={authorizeAndAllocate}>
        <label>Evidence and duplicate-source review<input name="authorizationReason" required maxLength={1000} value={authorizationReason} disabled={busy||!!receipt.current.authorize} onChange={e=>setAuthorizationReason(e.target.value)}/></label>
        <p>Receipt {paymentId} · {amount} SAR · purchase {purchaseId}. This provisional intake requires a reasoned evidence review.</p>
        <button disabled={busy||!authorizationReason.trim()}>Authorize and allocate verified payment</button>
      </form>}
      {funding && (complimentary||receipt.current.allocated)&&<><dl className="terms"><div><dt>Purchase price</dt><dd>{money(funding.purchasePrice)}</dd></div>{funding.effectiveObligationAmount&&<div><dt>Corrected obligation</dt><dd>{money(funding.effectiveObligationAmount)}</dd></div>}<div><dt>Allocated</dt><dd>{money(funding.allocatedAmount)}</dd></div>
        <div><dt>Remaining</dt><dd>{money(funding.remainingAmount)}</dd></div><div><dt>Funding status</dt><dd>{funding.fundingStatus}</dd></div></dl>
        <MembershipActivation actorId={actorId} key={activationRevision} funding={funding} membership={membership} signal={transport.current.signal}
          onBusy={value => { if (active.current) setBusy(value); }} onAccessFailure={failed}
          onReload={() => void reading(() => refresh(true))} /></>}
      <section className="commercial-audit" aria-labelledby="purchase-audit-heading"><h3 id="purchase-audit-heading">Purchase audit history</h3>
        <button type="button" className="button quiet" disabled={busy} onClick={() => void reading(() => readAudit())}>Refresh history</button>
        {!!audit.length && <ol>{audit.map(item => <li key={item.id}><strong>{item.action.replaceAll('_', ' ')}</strong>
          <span>{item.targetType} · {dateTime(item.createdAt)}</span><small>Actor: {item.actorId ?? 'System'}{item.reason ? ` · ${item.reason}` : ''}</small></li>)}</ol>}
        {auditCursor && <button type="button" disabled={busy} onClick={() => void reading(() => readAudit(auditCursor))}>Load more history</button>}
      </section>
    </>}
  </section>;
}
