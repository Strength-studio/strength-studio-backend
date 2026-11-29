'use client';
import { useEffect, useRef, useState } from 'react';
export function RecoveryForm({ resetting = false }: { resetting?: boolean }) {
  const proof = useRef(''),
    active = useRef(true),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState(false),
    [message, setMessage] = useState('');
  useEffect(() => {
    active.current = true;
    const value = new URLSearchParams(location.hash.slice(1)).get('token');
    if (value) proof.current = value;
    history.replaceState(null, '', location.pathname);
    setReady(true);
    const conceal = () => {
      proof.current = '';
      document.querySelector('.recovery-public')?.setAttribute('hidden', '');
      document
        .querySelectorAll<HTMLInputElement>('input[type=password]')
        .forEach((i) => (i.value = ''));
    };
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    window.addEventListener('pagehide', conceal);
    window.addEventListener('pageshow', restore);
    return () => {
      active.current = false;
      window.removeEventListener('pagehide', conceal);
      window.removeEventListener('pageshow', restore);
    };
  }, []);
  return (
    <main className="entry">
      <section className="panel entry-card recovery-public">
        <h1>{resetting ? 'Set a new password' : 'Recover your account'}</h1>
        <p>
          {resetting
            ? 'Use a password of 12–256 characters. Completing recovery signs out all existing sessions.'
            : 'Enter your email to request a single-use recovery link.'}
        </p>
        {resetting && !proof.current && ready && !done ? (
          <p>
            Open an unused recovery link from your email, or request a new link.
          </p>
        ) : (
          !done && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                const form = e.currentTarget,
                  data = new FormData(form),
                  body = resetting
                    ? { token: proof.current, password: data.get('password') }
                    : { email: data.get('email') };
                form.reset();
                setBusy(true);
                setMessage('');
                try {
                  const challenge = await fetch('/api/onboarding/csrf', {
                    cache: 'no-store',
                  });
                  if (!challenge.ok) throw new Error();
                  const { csrfToken } = await challenge.json();
                  const response = await fetch(
                    '/api/onboarding/' +
                      (resetting ? 'reset' : 'request-reset'),
                    {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        'X-Onboarding-CSRF': csrfToken,
                      },
                      body: JSON.stringify(body),
                    },
                  );
                  const result = await response.json();
                  if (!active.current) return;
                  if (!response.ok) {
                    setMessage(
                      result.code === 'CHALLENGE_INVALID_OR_EXPIRED'
                        ? 'This recovery link is invalid, used or expired. Request a new link.'
                        : 'Could not confirm the result. Try again, or sign in if recovery may have completed.',
                    );
                    return;
                  }
                  if (resetting) {
                    proof.current = '';
                    setDone(true);
                    setMessage(
                      'Password updated. Sign in with your new password.',
                    );
                  } else
                    setMessage(
                      'If this account is eligible, a recovery email will arrive. Check your email.',
                    );
                } catch {
                  if (active.current)
                    setMessage('Could not confirm the result. Try again.');
                } finally {
                  if (active.current) setBusy(false);
                }
              }}
            >
              <label>
                {resetting ? 'New password' : 'Email'}
                <input
                  name={resetting ? 'password' : 'email'}
                  type={resetting ? 'password' : 'email'}
                  autoComplete={resetting ? 'new-password' : 'email'}
                  minLength={resetting ? 12 : undefined}
                  maxLength={resetting ? 256 : 254}
                  required
                  disabled={!ready || busy}
                />
              </label>
              <button className="button primary" disabled={!ready || busy}>
                {busy
                  ? 'Working…'
                  : resetting
                    ? 'Update password'
                    : 'Request recovery email'}
              </button>
            </form>
          )
        )}
        {message && <p role="status">{message}</p>}
        <a href="/">Sign in</a>
        {resetting && <a href="/recover">Request a new recovery link</a>}
      </section>
    </main>
  );
}
