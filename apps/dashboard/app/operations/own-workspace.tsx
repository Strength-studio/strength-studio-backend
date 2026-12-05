'use client';
import { useEffect, useState } from 'react';
import { Actor, useOperations } from './workspace';
export function OwnWorkspace({ actor }: { actor: Actor }) {
  const ops = useOperations(actor),
    [profile, setProfile] = useState<{ displayName: string; email: string }>(),
    [clients, setClients] = useState<
      { id: string; client: { displayName: string } }[]
    >([]),
    [next, setNext] = useState<string | null>(null),
    [loaded, setLoaded] = useState(false);
  async function load(after?: string) {
    try {
      if (actor.role === 'CLIENT')
        setProfile(await ops.read('me/client-profile'));
      else {
        const result = await ops.read(
          'coach-assignments?limit=200' + (after ? '&after=' + after : ''),
        );
        setClients((previous) =>
          after ? [...previous, ...result.items] : result.items,
        );
        setNext(result.nextCursor);
      }
      setLoaded(true);
    } catch (e) {
      ops.setMessage(
        e instanceof Error ? e.message : 'Could not load this workspace.',
      );
    }
  }
  useEffect(() => {
    if (ops.ready) void load();
  }, [ops.ready]);
  if (ops.denied)
    return (
      <main className="entry">
        <p role="alert">Access changed. Sign in again.</p>
        <a href="/">Sign in</a>
      </main>
    );
  if (!ops.ready)
    return (
      <main className="entry">
        <p role="status">Checking access… {ops.message}</p>
      </main>
    );
  return (
    <main className="content m1-operations">
      <a href="/">Dashboard</a>
      <h1>{actor.role === 'CLIENT' ? 'My profile' : 'My current Clients'}</h1>
      {ops.message && <p role="status">{ops.message}</p>}
      {!loaded && <p>Loading…</p>}
      {actor.role === 'CLIENT' ? (
        profile && (
          <section className="panel">
            <p>{profile.displayName}</p>
            <p>{profile.email}</p>
            <p>Contact the studio to correct your profile.</p><a href="/account-request">Request account deletion</a>
          </section>
        )
      ) : clients.length ? (
        <ul>
          {clients.map((row) => (
            <li key={row.id}>{row.client.displayName}</li>
          ))}
        </ul>
      ) : (
        loaded && <p>No current Client assignments.</p>
      )}
      {next && (
        <button onClick={() => void load(next)}>Load more Clients</button>
      )}
      <button onClick={() => void load()}>Refresh</button>
    </main>
  );
}
