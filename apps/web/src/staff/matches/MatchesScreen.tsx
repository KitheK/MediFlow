import { useCallback, useEffect, useState } from 'react';
import type { createApiClient } from 'api-client';
import { Button } from 'ui/forms';
import { Heading, StatusLabel } from 'ui/data';
import { ConfirmDialog, Toaster, notify } from 'ui/overlays';
import { allPages } from '../admissions/paging';
import type { Patient } from '../patients/fields';
import { compareRecords } from './compare';
import './matches.css';

type Client = ReturnType<typeof createApiClient>;
type Status = 'proposed' | 'joined' | 'rejected' | 'undone';
type Proposal = { id: string; version: number; status: Status; first_patient_id: string; second_patient_id: string; score: number };
type Pair = { first: Patient; second: Patient };

const decisions = {
  join: { status: 'joined', done: 'Records joined.' },
  reject: { status: 'rejected', done: 'Kept apart.' },
  undo: { status: 'undone', done: 'Join undone.' },
} as const;
type Decision = keyof typeof decisions;

const statusWord = { proposed: 'Waiting for a decision', joined: 'Joined', rejected: 'Kept apart', undone: 'Join undone' } as const;
const statusKind = { proposed: 'waiting', joined: 'done', rejected: 'done', undone: 'attention' } as const;

export function MatchesScreen({ client }: { client: Client }) {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [pair, setPair] = useState<Pair | 'failed' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const [waiting, joined] = await Promise.all(
        (['proposed', 'joined'] as const).map((status) =>
          allPages<Proposal>(async (after) => (await client.GET('/matches', { params: { query: { status, after } } })).data as never),
        ),
      );
      if (!waiting || !joined) throw new Error('empty');
      setProposals([...waiting, ...joined]);
      setFailed(false);
    } catch {
      setFailed(true);
    }
    setLoaded(true);
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = proposals.find((p) => p.id === openId) ?? null;
  const firstId = open?.first_patient_id;
  const secondId = open?.second_patient_id;

  useEffect(() => {
    if (!firstId || !secondId) return;
    let current = true;
    setPair(null);
    const read = async (id: string) => {
      const { data } = await client.GET('/patients/{patient_id}', { params: { path: { patient_id: id } } });
      if (!data) throw new Error('missing');
      return data as unknown as Patient;
    };
    Promise.all([read(firstId), read(secondId)]).then(
      ([first, second]) => current && setPair({ first, second }),
      () => current && setPair('failed'),
    );
    return () => {
      current = false;
    };
  }, [client, firstId, secondId]);

  const decide = async (decision: Decision) => {
    if (!open || sending) return;
    setConfirming(false);
    setSending(true);
    try {
      const { data, error } = await client.POST('/matches/{match_id}/decision', {
        params: { path: { match_id: open.id } },
        body: { decision, version: open.version },
      });
      if (data) {
        const next = data as unknown as Proposal;
        setProposals((all) => all.filter((p) => p.id !== next.id).concat(next.status === 'proposed' || next.status === 'joined' ? [next] : []));
        if (next.status !== 'joined') setOpenId(null);
        notify.success(decisions[decision].done);
      } else {
        notify.error((error as { message?: string } | undefined)?.message ?? 'The decision could not be saved.');
        await load();
      }
    } catch {
      notify.error('We could not reach the server. Nothing was saved. Check your connection and try again.');
    }
    setSending(false);
  };

  if (!loaded) return <p role="status">Loading unsure matches.</p>;
  if (failed) return <p role="alert">The unsure matches could not be loaded.</p>;

  const rows = pair && pair !== 'failed' ? compareRecords(pair.first, pair.second) : [];
  const differing = rows.filter((r) => r.differs).length;

  return (
    <section aria-labelledby="matches-title">
      <Toaster />
      <Heading level={1} id="matches-title">Unsure patient matches</Heading>
      {proposals.length === 0 && <p>No unsure matches are waiting.</p>}
      <ul>
        {proposals.map((p) => (
          <li key={p.id}>
            Possible match, score {Math.round(p.score * 100)}%{' '}
            <StatusLabel kind={statusKind[p.status]}>{statusWord[p.status]}</StatusLabel>{' '}
            <Button onClick={() => setOpenId(p.id)} aria-label={`Compare records, score ${Math.round(p.score * 100)}%`}>Compare</Button>
          </li>
        ))}
      </ul>
      {open && (
        <div>
          <Heading level={2}>Compare the two records</Heading>
          {pair === null && <p role="status">Loading the two records.</p>}
          {pair === 'failed' && <p role="alert">The two records could not be loaded, so nothing can be decided.</p>}
          {pair && pair !== 'failed' && (
            <>
              <p>{differing} of {rows.length} fields differ.</p>
              <table className="mf-compare">
                <caption>The two records side by side</caption>
                <thead>
                  <tr><th scope="col">Field</th><th scope="col">First record</th><th scope="col">Second record</th><th scope="col">Difference</th></tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key} className={r.differs ? 'mf-differs' : undefined}>
                      <th scope="row">{r.label}</th>
                      <td>{r.first}</td>
                      <td>{r.second}</td>
                      <td>{r.differs ? 'Differs' : 'Same'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mf-match-actions">
                {open.status === 'proposed' && (
                  <>
                    <Button variant="primary" disabled={sending} onClick={() => setConfirming(true)}>Join records</Button>
                    <Button disabled={sending} onClick={() => void decide('reject')}>Keep apart</Button>
                    <Button onClick={() => setOpenId(null)}>Decide later</Button>
                  </>
                )}
                {open.status === 'joined' && (
                  <>
                    <Button variant="danger" disabled={sending} onClick={() => void decide('undo')}>Undo join</Button>
                    <Button onClick={() => setOpenId(null)}>Close</Button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        title="Join these two records?"
        description={`${differing} of ${rows.length} fields differ. Joining treats both records as one person. You can undo it from this page.`}
        confirmLabel="Join records"
        cancelLabel="Cancel"
        onConfirm={() => void decide('join')}
        onCancel={() => setConfirming(false)}
      />
    </section>
  );
}
