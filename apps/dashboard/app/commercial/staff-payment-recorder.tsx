'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { CatalogError, newWrite, write } from '../../lib/catalog';

export function StaffPaymentRecorder({ actorId }: { actorId: string }) {
  const [clientId, setClientId] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('CASH');
  const [reference, setReference] = useState('');
  const [evidence, setEvidence] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const intent = useRef<ReturnType<typeof newWrite> | null>(null);

  const inFlight = useRef(false);
  const active = useRef(true);
  const previouslyUnknown = useRef(false);
  const [pending, setPending] = useState(false);
  const [ready, setReady] = useState(false);
  const [recoveryBlocked, setRecoveryBlocked] = useState(false);
  const recoveryKey = `studio-staff-payment-pending:${actorId}`;

  useEffect(() => {
    active.current = true;
    try {
      const saved = sessionStorage.getItem(recoveryKey);
      if (saved) {
        const value = JSON.parse(saved);
        if (value.actorId !== actorId || value.intent?.path !== 'payments' || value.intent?.method !== 'POST'
          || typeof value.intent?.body !== 'string' || !/^[a-zA-Z0-9._-]{1,128}$/.test(value.intent?.key ?? '')) throw new Error('INVALID_RECOVERY');
        const body = JSON.parse(value.intent.body);
        if (typeof body.clientId !== 'string' || typeof body.amount !== 'string' || typeof body.method !== 'string') throw new Error('INVALID_RECOVERY');
        intent.current = value.intent;
        previouslyUnknown.current = true;
        setClientId(body.clientId); setAmount(body.amount); setMethod(body.method);
        setReference(body.reference ?? ''); setEvidence(body.evidence ?? '');
        setPending(true);
        setError('Payment could not be confirmed. Retry safely with the same form values. This tab recovered the original request.');
      }
    } catch {
      setRecoveryBlocked(true);
      setError('The unfinished receipt could not be recovered. Ask an Admin to reconcile it before recording a replacement.');
    }
    setReady(true);
    return () => { active.current = false; };
  }, [actorId]);

  // Once dispatched, an unknown receipt keeps its original key and payload.
  // A rejection of a later retry cannot prove that an earlier attempt failed.
  function clearIntent() {
    if (inFlight.current || pending || recoveryBlocked) return false;
    intent.current = null;
    return true;
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current || !ready || recoveryBlocked) return;
    inFlight.current = true;
    setBusy(true); setError(''); setNotice('');
    const wasUnknown = previouslyUnknown.current;
    try {
      const currentIntent = intent.current ?? (intent.current = newWrite('payments', {
        clientId: clientId.trim(), intakeId: crypto.randomUUID(), amount: amount.trim(), currency: 'SAR', method,
        receivedAt: new Date().toISOString(),
        ...(reference.trim() ? { reference: reference.trim() } : {}),
        ...(evidence.trim() ? { evidence: evidence.trim() } : {}),
      }));
      try { sessionStorage.setItem(recoveryKey, JSON.stringify({ actorId, intent: currentIntent })); }
      catch {
        if (!wasUnknown) { intent.current = null; setPending(false); }
        setError(wasUnknown ? 'The original receipt is still unconfirmed. Restore tab storage and retry the same request.'
          : 'The request could not be saved for safe retry. No payment was submitted. Restore tab storage and try again.');
        return;
      }
      setPending(true);
      const result = await write<{ paymentId: string; status: string }>(currentIntent, undefined, { 'X-Studio-Actor': actorId });
      // A hidden/unmounted form cannot acknowledge a receipt to its operator.
      // Retain the journal so the visible form can replay and show its identifier.
      if (!active.current) return;
      try { sessionStorage.removeItem(recoveryKey); } catch { /* Replaying this confirmed command remains safe. */ }
      intent.current = null; previouslyUnknown.current = false; setPending(false);
      setNotice(`Payment recorded (${result.paymentId}, status: ${result.status}). Admin verification is required.`);
      setAmount(''); setReference(''); setEvidence('');
    } catch (cause) {
      if (!active.current) return;
      const deterministic = cause instanceof CatalogError && [400, 403, 404, 409, 413].includes(cause.status)
        && !['ACTOR_CHANGED', 'FORBIDDEN', 'IDEMPOTENCY_KEY_EXPIRED', 'IDEMPOTENCY_KEY_REUSED'].includes(cause.code);
      if (deterministic && !wasUnknown) {
        try { sessionStorage.removeItem(recoveryKey); } catch { /* Saved rejected command can still be replayed safely. */ }
        intent.current = null; setPending(false);
        setError(`Payment could not be recorded (${(cause as CatalogError).code}).`);
      } else {
        previouslyUnknown.current = true; setPending(true);
        setError(`Payment could not be confirmed${cause instanceof CatalogError ? ` (${cause.code})` : ''}. Retry safely with the same form values. Ask an Admin to reconcile this receipt if the original request cannot be replayed.`);
      }
    } finally {
      inFlight.current = false;
      if (active.current) setBusy(false);
    }
  }

  const inputsLocked = busy || pending || !ready || recoveryBlocked;

  return (
    <section className="panel" aria-label="Staff payment recording">
      <h2>Record Client Payment (Unverified)</h2>
      <p>Delegated Staff with <code>payment.record</code> may record manual SAR receipts only. Verification, authorization, allocation, and activation remain Admin-only.</p>
      {error ? <p role="alert" className="notice error">{error}</p> : null}
      {notice ? <p role="status" className="notice success">{notice}</p> : null}
      <form onSubmit={onSubmit} className="stack">
        <fieldset disabled={busy || !ready || recoveryBlocked} className="stack">
          <label>Client ID (UUID)<input name="clientId" value={clientId} disabled={inputsLocked} onChange={(e) => { if (clearIntent()) setClientId(e.target.value); }} required /></label>
          <label>Amount (SAR)<input name="amount" value={amount} disabled={inputsLocked} onChange={(e) => { if (clearIntent()) setAmount(e.target.value); }} placeholder="100.00" required /></label>
          <label>Method
            <select name="method" value={method} disabled={inputsLocked} onChange={(e) => { if (clearIntent()) setMethod(e.target.value); }}>
              <option value="CASH">CASH</option>
              <option value="BANK_TRANSFER">BANK_TRANSFER</option>
              <option value="MADA">MADA</option>
              <option value="STC_PAY">STC_PAY</option>
            </select>
          </label>
          <label>Receipt Reference<input name="reference" value={reference} disabled={inputsLocked} onChange={(e) => { if (clearIntent()) setReference(e.target.value); }} maxLength={200} /></label>
          <label>Evidence Note<input name="evidence" value={evidence} disabled={inputsLocked} onChange={(e) => { if (clearIntent()) setEvidence(e.target.value); }} maxLength={2000} /></label>
          <button type="submit" className="button" disabled={busy || !ready || recoveryBlocked}>{busy ? 'Recording…' : pending ? 'Retry same payment' : 'Record payment'}</button>
        </fieldset>
      </form>
    </section>
  );
}
