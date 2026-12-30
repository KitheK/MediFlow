import { useCallback, useEffect, useState } from 'react';
import type { createApiClient } from 'api-client';
import { DecisionCard } from './DecisionCard';
import { refusal, sortWaitingFirst, type Choice, type Decision } from './decisions';
import './decisions.css';

type Client = ReturnType<typeof createApiClient>;

async function readAll(client: Client): Promise<Decision[]> {
  const all: Decision[] = [];
  let after: string | undefined;
  do {
    const { data } = await client.GET('/my/treatments', { params: { query: { after } } });
    if (!data) throw new Error('load failed');
    const page = data as unknown as { items: Decision[]; next: string | null };
    all.push(...page.items);
    after = page.next ?? undefined;
  } while (after);
  return all;
}

export function DecisionsScreen({ client }: { client: Client }) {
  const [decisions, setDecisions] = useState<Decision[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setDecisions(await readAll(client));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [client]);

  useEffect(() => {
    load();
  }, [load]);

  const answer = async (decision: Decision, choice: Choice, note: string): Promise<string | null> => {
    try {
      const body = { version: decision.version, choice, ...(note ? { note } : {}) };
      const { data, error, response } = await client.POST('/my/treatments/{treatment_id}/answers', {
        params: { path: { treatment_id: decision.id } },
        body,
      });
      if (!data) {
        if (response?.status === 409) await load();
        return refusal(error);
      }
      const updated = data as unknown as Decision;
      setDecisions((current) => (current ?? []).map((item) => (item.id === updated.id ? updated : item)));
      return null;
    } catch {
      return "MediFlow couldn't be reached. Please try again.";
    }
  };

  return (
    <div className="mf-decisions">
      <h1>Care decisions</h1>
      <p className="mf-decisions-notice">
        Your answer here is not a signed consent form. Your care team will still talk with you before anything starts.
      </p>
      {failed && <p role="alert" className="mf-decision-error">We couldn't load your decisions. Please try again in a moment.</p>}
      {!failed && !decisions && <p role="status">Loading your decisions.</p>}
      {decisions && decisions.length === 0 && <p>Nothing has been suggested to you.</p>}
      {decisions && sortWaitingFirst(decisions).map((decision) => (
        <DecisionCard key={decision.id} decision={decision} onAnswer={answer} />
      ))}
    </div>
  );
}
