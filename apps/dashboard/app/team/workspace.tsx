'use client';
import { FormEvent, useEffect, useState } from 'react';
import { dateTime } from '../../lib/catalog';
import { OnboardingAdmin } from '../clients/onboarding-admin';
import {
  Actor,
  OperationsNavigation,
  useOperations,
} from '../operations/workspace';
type Member = {
  id: string;
  email: string;
  role: 'STAFF' | 'COACH';
  accountState: string;
  displayName: string | null;
  permissions: string[];
};
type Assignment = {
  id: string;
  clientId: string;
  coachId: string;
  client: { displayName: string };
  coach: { displayName: string };
  reason: string;
  assignedAt: string;
  endedAt: string | null;
  endReason: string | null;
};
const permissions = [
  'client.manage',
  'catalog.read',
  'catalog.manage',
  'audit.read',
  'payment.record',
  'attendance.verify',
  'payment.correction.request',
  'finance.read', 'installment.manage', 'payment.verify', 'payment.allocate', 'payment.authorize',
  'membership.activate', 'membership.manage', 'schedule.read', 'schedule.manage',
  'booking.read', 'booking.assist', 'booking.approve', 'booking.cancel.decide', 'attendance.read',
  'refund.request', 'refund.decide', 'refund.execute', 'refund.reconcile',
];
export function TeamWorkspace({ actor }: { actor: Actor }) {
  const ops = useOperations(actor),
    [members, setMembers] = useState<Member[]>([]),
    [clients, setClients] = useState<
      { id: string; displayName: string; email: string; accountState: string }[]
    >([]),
    [assignments, setAssignments] = useState<Assignment[]>([]);
  const [policy, setPolicy] = useState<{
      policyId: string | null;
      registrationEnabled: boolean;
    }>(),
    [selected, setSelected] = useState<Member>(),
    [provision, setProvision] = useState<'STAFF' | 'COACH'>('STAFF');
  const [query, setQuery] = useState(''),
    [loaded, setLoaded] = useState(false),
    [teamQuery, setTeamQuery] = useState('');
  const [teamNext, setTeamNext] = useState<string | null>(null),
    [linksNext, setLinksNext] = useState<string | null>(null),
    [clientsNext, setClientsNext] = useState<string | null>(null);
  const [accountHistory, setAccountHistory] = useState<
      { id: string; action: string; createdAt: string; reason: string | null }[]
    >([]),
    [historyNext, setHistoryNext] = useState<string | null>(null);
  async function load() {
    try {
      const [team, links, settings] = await Promise.all([
        ops.read(
          'team?limit=200' +
            (teamQuery ? '&q=' + encodeURIComponent(teamQuery) : ''),
        ),
        ops.read('coach-assignments?limit=200'),
        ops.read('studio-settings/onboarding'),
      ]);
      setMembers(team.items);
      setTeamNext(team.nextCursor);
      setAssignments(links.items);
      setLinksNext(links.nextCursor);
      setPolicy(settings);
      if (selected) setSelected(await ops.read('team/' + selected.id));
      setLoaded(true);
      if (selected) await history(selected.id);
    } catch (e) {
      ops.setMessage(
        e instanceof Error ? e.message : 'Could not load operations.',
      );
    }
  }
  async function history(id: string, after?: string) {
    try {
      const result = await ops.read(
        'team/' + id + '/history' + (after ? '?after=' + after : ''),
      );
      setAccountHistory((previous) =>
        after ? [...previous, ...result.items] : result.items,
      );
      setHistoryNext(result.nextCursor);
    } catch {
      ops.setMessage('Could not load account history.');
    }
  }
  useEffect(() => {
    if (ops.ready) void load();
  }, [ops.ready]);
  useEffect(() => {
    setAccountHistory([]);
    if (selected) void history(selected.id);
  }, [selected?.id]);
  async function moreTeam() {
    try {
      const result = await ops.read(
        'team?limit=200&after=' +
          teamNext +
          (teamQuery ? '&q=' + encodeURIComponent(teamQuery) : ''),
      );
      setMembers((rows) => [...rows, ...result.items]);
      setTeamNext(result.nextCursor);
    } catch {
      ops.setMessage('Could not load more team accounts.');
    }
  }
  async function moreLinks() {
    try {
      const result = await ops.read(
        'coach-assignments?limit=200&after=' + linksNext,
      );
      setAssignments((rows) => [...rows, ...result.items]);
      setLinksNext(result.nextCursor);
    } catch {
      ops.setMessage('Could not load more assignments.');
    }
  }
  async function findClients(after?: string) {
    try {
      const result = await ops.read(
        'clients?q=' +
          encodeURIComponent(query) +
          '&limit=100' +
          (after ? '&after=' + encodeURIComponent(after) : ''),
      );
      setClients((rows) => (after ? [...rows, ...result.items] : result.items));
      setClientsNext(result.nextCursor);
    } catch {
      ops.setMessage('Could not find Clients.');
    }
  }

  async function save(
    path: string,
    body: object,
    method: 'POST' | 'PUT' | 'PATCH' = 'POST',
  ) {
    if (await ops.send(path, body, method)) await load();
  }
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
  const blocked = ops.busy || ops.pending;
  return (
    <main className="content m1-operations">
      <OperationsNavigation />
      <h1>Team and account operations</h1>
      {ops.message && <p role="status">{ops.message}</p>}
      {ops.pending && (
        <button
          disabled={ops.busy}
          onClick={() =>
            void ops.send().then((result) => {
              if (result) void load();
            })
          }
        >
          Retry original request
        </button>
      )}
      <button disabled={ops.busy} onClick={() => void load()}>
        Refresh operations
      </button>
      {!loaded && <p role="status">Loading operations…</p>}
      <section className="panel">
        <h2>Self-registration</h2>
        <p>
          {policy?.registrationEnabled ? 'Open' : 'Closed'}. Closing blocks new
          starts and resends. Valid issued proofs may finish.
        </p>
        {policy && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              void save(
                'studio-settings/onboarding',
                {
                  expectedPolicyId: policy.policyId,
                  registrationEnabled: !policy.registrationEnabled,
                  reason: data.get('reason'),
                },
                'PUT',
              );
            }}
          >
            <label>
              Policy reason
              <input
                name="reason"
                required
                maxLength={500}
                disabled={blocked}
              />
            </label>
            <button disabled={blocked}>
              {policy.registrationEnabled
                ? 'Close registration'
                : 'Open registration'}
            </button>
          </form>
        )}
      </section>
      <section className="panel">
        <h2>Provision an account</h2>
        <label>
          Account role
          <select
            value={provision}
            onChange={(e) => setProvision(e.target.value as 'STAFF' | 'COACH')}
          >
            <option value="STAFF">Staff</option>
            <option value="COACH">Coach</option>
          </select>
        </label>
        <OnboardingAdmin
          key={provision}
          actorId={actor.id}
          provisionRole={provision}
        />
      </section>
      <section className="panel">
        <h2>Staff and Coaches</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void load();
          }}
        >
          <label>
            Find team account
            <input
              value={teamQuery}
              onChange={(e) => {
                setTeamQuery(e.target.value);
                setTeamNext(null);
              }}
              maxLength={120}
            />
          </label>
          <button disabled={blocked}>Search Team</button>
        </form>
        {!members.length && loaded && <p>No team accounts.</p>}
        <ul>
          {members.map((member) => (
            <li key={member.id}>
              <button
                className="text-button"
                disabled={blocked}
                onClick={() => setSelected(member)}
              >
                {member.displayName ?? member.email}
              </button>{' '}
              — {member.role}, {member.accountState}
            </li>
          ))}
        </ul>
        {teamNext && (
          <button disabled={blocked} onClick={() => void moreTeam()}>
            Load more team accounts
          </button>
        )}
        {selected && (
          <section key={selected.id}>
            <h3>{selected.email}</h3>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                void save(
                  'team/' + selected.id,
                  {
                    expectedName: selected.displayName,
                    displayName: data.get('displayName'),
                    reason: data.get('reason'),
                  },
                  'PATCH',
                );
              }}
            >
              <label>
                Display name
                <input
                  name="displayName"
                  defaultValue={selected.displayName ?? ''}
                  required
                  maxLength={120}
                  disabled={blocked}
                />
              </label>
              <label>
                Profile reason
                <input
                  name="reason"
                  required
                  maxLength={500}
                  disabled={blocked}
                />
              </label>
              <button disabled={blocked}>Save profile</button>
            </form>
            {selected.role === 'STAFF' && (
              <fieldset disabled={blocked}>
                <legend>Explicit effective permissions</legend>
                {permissions.map((permission) => (
                  <label key={permission}>
                    <input
                      type="checkbox"
                      checked={selected.permissions.includes(permission)}
                      onChange={(e) =>
                        void save(
                          'staff-grants/' + selected.id + '/' + permission,
                          { enabled: e.target.checked },
                          'PUT',
                        )
                      }
                    />
                    {permission}
                  </label>
                ))}
              </fieldset>
            )}
            {selected.accountState !== 'DISABLED' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void save('team/' + selected.id + '/disable', {});
                }}
              >
                <p>
                  Disabling revokes active sessions and blocks sign-in and new
                  assignments.
                </p>
                <label>
                  <input type="checkbox" required disabled={blocked} />I
                  reviewed this account and want to disable it.
                </label>
                <button disabled={blocked}>Disable account</button>
              </form>
            )}
            <h3>Account history</h3>
            {accountHistory.length ? (
              <ol>
                {accountHistory.map((event) => (
                  <li key={event.id}>
                    {event.action} —{' '}
                    {dateTime(event.createdAt)}
                    {event.reason && ': ' + event.reason}
                  </li>
                ))}
              </ol>
            ) : (
              <p>No recorded account changes.</p>
            )}
            {historyNext && (
              <button
                disabled={blocked}
                onClick={() => void history(selected.id, historyNext)}
              >
                Load more account history
              </button>
            )}
            <OnboardingAdmin
              key={selected.id}
              actorId={actor.id}
              clientId={selected.id}
              provisionRole={selected.role}
            />
          </section>
        )}
      </section>
      <section className="panel">
        <h2>Manual Coach assignment</h2>
        <p>
          A Client may have multiple current Coaches. Scheduled sessions have
          independent assignments.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void findClients();
          }}
        >
          <label>
            Find Client
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setClients([]);
                setClientsNext(null);
              }}
              maxLength={120}
            />
          </label>
          <button>Search Clients</button>
        </form>
        {clientsNext && (
          <button
            disabled={blocked}
            onClick={() => void findClients(clientsNext)}
          >
            Load more Clients
          </button>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            void save('coach-assignments', {
              clientId: data.get('clientId'),
              coachId: data.get('coachId'),
              reason: data.get('reason'),
            });
          }}
        >
          <label>
            Client
            <select name="clientId" required disabled={blocked}>
              <option value="">Select a Client</option>
              {clients
                .filter((c) => c.accountState === 'ACTIVE')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName} ({c.email})
                  </option>
                ))}
            </select>
          </label>
          <label>
            Coach
            <select name="coachId" required disabled={blocked}>
              <option value="">Select a Coach</option>
              {members
                .filter(
                  (c) => c.role === 'COACH' && c.accountState === 'ACTIVE',
                )
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName ?? c.email}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Assignment reason
            <input name="reason" required maxLength={500} disabled={blocked} />
          </label>
          <button disabled={blocked}>Assign Coach</button>
        </form>
        <h3>Assignment history</h3>
        {!assignments.length && loaded && <p>No assignments.</p>}
        {assignments.map((a) => (
          <article key={a.id}>
            <p>
              {a.client.displayName} → {a.coach.displayName}. {a.reason}.
              Assigned {dateTime(a.assignedAt)}.
            </p>
            {a.endedAt ? (
              <p>
                Ended {dateTime(a.endedAt)}: {a.endReason}
              </p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  void save('coach-assignments/' + a.id + '/end', {
                    reason: data.get('reason'),
                  });
                }}
              >
                <label>
                  End reason
                  <input
                    name="reason"
                    required
                    maxLength={500}
                    disabled={blocked}
                  />
                </label>
                <button disabled={blocked}>End this assignment</button>
              </form>
            )}
          </article>
        ))}
        {linksNext && (
          <button disabled={blocked} onClick={() => void moreLinks()}>
            Load more assignment history
          </button>
        )}
      </section>
    </main>
  );
}
