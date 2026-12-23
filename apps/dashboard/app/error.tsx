'use client';

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="entry">
      <section className="panel entry-card">
        <h1>Something went wrong</h1>
        <p className="muted" role="alert">
          An unexpected error occurred while loading this workspace. Please try
          again.
        </p>
        <div className="button-row">
          <button className="button primary" type="button" onClick={() => reset()}>
            Try again
          </button>
          <a className="button secondary" href="/">
            Return to Dashboard
          </a>
        </div>
      </section>
    </main>
  );
}
