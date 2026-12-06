'use client';
import { useEffect, useState } from 'react';
export function Registration() {
  const [available, setAvailable] = useState<boolean>(),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  useEffect(() => {
    void fetch('/api/onboarding/policy', { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        setAvailable((await r.json()).registrationEnabled);
      })
      .catch(() =>
        setMessage(
          'Registration availability could not be checked. Reload to retry.',
        ),
      );
  }, []);
  return (
    <main className="entry">
      <section className="panel entry-card">
        <h1>Create your Client account</h1>
        {available === undefined ? (
          <p>Checking registration availability…</p>
        ) : available ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget,
                data = new FormData(form);
              setBusy(true);
              setMessage('');
              try {
                const nonce = await fetch('/api/onboarding/csrf', {
                  cache: 'no-store',
                });
                if (!nonce.ok) throw new Error();
                const { csrfToken } = await nonce.json();
                const response = await fetch('/api/onboarding/register', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'X-Onboarding-CSRF': csrfToken,
                  },
                  body: JSON.stringify({
                    email: data.get('email'),
                    displayName: data.get('displayName'),
                  }),
                });
                if (!response.ok) throw new Error();
                form.reset();
                setMessage(
                  'If registration is available and this email is eligible, a verification email will arrive. Verify your email, then set your password.',
                );
              } catch {
                setMessage('Could not submit registration. Try again.');
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Display name
              <input
                name="displayName"
                required
                maxLength={120}
                disabled={busy}
              />
            </label>
            <label>
              Email
              <input
                name="email"
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                disabled={busy}
              />
            </label>
            <button className="button primary" disabled={busy}>
              {busy ? 'Submitting…' : 'Request registration'}
            </button>
          </form>
        ) : (
          <p>
            Self-registration is currently closed. Contact the studio for an
            invitation.
          </p>
        )}
        {message && <p role="status">{message}</p>}
        <a href="/">Sign in</a>
      </section>
    </main>
  );
}
