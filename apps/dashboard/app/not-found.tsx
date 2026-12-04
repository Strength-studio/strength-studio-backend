export default function NotFound() {
  return (
    <main className="entry">
      <section className="panel entry-card">
        <h1>Page not found</h1>
        <p className="muted">
          The page you requested does not exist or may have moved.
        </p>
        <a className="button primary" href="/">
          Return to Dashboard
        </a>
      </section>
    </main>
  );
}
