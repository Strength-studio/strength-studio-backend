'use client';

import './globals.css';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body>
        <main className="entry">
          <section className="panel entry-card">
            <h1>Application error</h1>
            <p className="muted" role="alert">
              A critical error occurred. Reload the page or return to the
              dashboard.
            </p>
            <div className="button-row">
              <button
                className="button primary"
                type="button"
                onClick={() => reset()}
              >
                Reload
              </button>
              <a className="button secondary" href="/">
                Dashboard
              </a>
            </div>
          </section>
        </main>
      </body>
    </html>
  );
}
