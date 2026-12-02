'use client';

import { FormEvent, useRef, useState } from 'react';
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

  // ADV-09 / RE-E-L03: Clear cached idempotent intent whenever form inputs change while idle
  // so corrected values are never masked by a prior invalid submission, while refusing
  // mutations during an in-flight submission so retryable intent cannot be corrupted.
  function clearIntent() {
    if (busy) return;
    intent.current = null;
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const currentIntent =
        intent.current ??
        (intent.current = newWrite('payments', {
          clientId: clientId.trim(),
          intakeId: crypto.randomUUID(),
          amount: amount.trim(),
          currency: 'SAR',
          method,
          receivedAt: new Date().toISOString(),
          ...(reference.trim() ? { reference: reference.trim() } : {}),
          ...(evidence.trim() ? { evidence: evidence.trim() } : {}),
        }));
      const result = await write<{ paymentId: string; status: string }>(
        currentIntent,
        undefined,
        { 'X-Studio-Actor': actorId },
      );
      intent.current = null;
      setNotice(`Payment recorded (${result.paymentId}, status: ${result.status}). Admin verification is required.`);
      setAmount('');
      setReference('');
      setEvidence('');
    } catch (cause) {
      // Preserve intent.current only for transient/retryable failures (network, 5xx, 429);
      // clear it on deterministic 4xx rejections so the Staff user can correct and resubmit.
      const isDeterministic4xx =
        cause instanceof CatalogError &&
        cause.status >= 400 &&
        cause.status < 500 &&
        cause.status !== 429;
      if (isDeterministic4xx) {
        intent.current = null;
      }
      setError(
        isDeterministic4xx
          ? `Payment could not be recorded (${cause.code}).`
          : cause instanceof CatalogError
            ? `Payment could not be confirmed (${cause.code}). Retry safely with the same form values.`
            : 'Payment could not be confirmed. Retry safely with the same form values.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel" aria-label="Staff payment recording">
      <h2>Record Client Payment (Unverified)</h2>
      <p>Delegated Staff with <code>payment.record</code> may record manual SAR receipts only. Verification, authorization, allocation, and activation remain Admin-only.</p>
      {error ? <p role="alert" className="notice error">{error}</p> : null}
      {notice ? <p role="status" className="notice success">{notice}</p> : null}
      <form onSubmit={onSubmit} className="stack">
        <fieldset disabled={busy} className="stack">
          <label>Client ID (UUID)<input name="clientId" value={clientId} disabled={busy} onChange={(e) => { clearIntent(); setClientId(e.target.value); }} required /></label>
          <label>Amount (SAR)<input name="amount" value={amount} disabled={busy} onChange={(e) => { clearIntent(); setAmount(e.target.value); }} placeholder="100.00" required /></label>
          <label>Method
            <select name="method" value={method} disabled={busy} onChange={(e) => { clearIntent(); setMethod(e.target.value); }}>
              <option value="CASH">CASH</option>
              <option value="BANK_TRANSFER">BANK_TRANSFER</option>
              <option value="MADA">MADA</option>
              <option value="STC_PAY">STC_PAY</option>
            </select>
          </label>
          <label>Receipt Reference<input name="reference" value={reference} disabled={busy} onChange={(e) => { clearIntent(); setReference(e.target.value); }} maxLength={200} /></label>
          <label>Evidence Note<input name="evidence" value={evidence} disabled={busy} onChange={(e) => { clearIntent(); setEvidence(e.target.value); }} maxLength={2000} /></label>
          <button type="submit" className="button" disabled={busy}>{busy ? 'Recording…' : 'Record payment'}</button>
        </fieldset>
      </form>
    </section>
  );
}
