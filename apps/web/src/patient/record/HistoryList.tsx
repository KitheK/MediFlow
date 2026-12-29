import { useCallback, useEffect, useRef, useState } from 'react';
import type { createApiClient } from 'api-client';
import { describeEntry, whenOf, type HistoryItem } from './history';

type Client = ReturnType<typeof createApiClient>;

export function HistoryList({ client, reloadKey = 0, heading }: { client: Client; reloadKey?: number; heading: string }) {
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const generation = useRef(0);

  const read = useCallback(async (after?: string) => {
    const { data } = await client.GET('/my/history', { params: { query: { after } } });
    if (!data) throw new Error('load failed');
    return data as unknown as { items: HistoryItem[]; next: string | null };
  }, [client]);

  useEffect(() => {
    let current = true;
    generation.current += 1;
    setLoadingOlder(false);
    read()
      .then((page) => {
        if (!current) return;
        setItems(page.items);
        setNext(page.next);
        setFailed(false);
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [read, reloadKey]);

  const older = async () => {
    if (loadingOlder) return;
    setLoadingOlder(true);
    const started = generation.current;
    try {
      const page = await read(next ?? undefined);
      if (started !== generation.current) return;
      setItems((now) => [...(now ?? []), ...page.items]);
      setNext(page.next);
      setFailed(false);
    } catch {
      if (started === generation.current) setFailed(true);
    } finally {
      if (started === generation.current) setLoadingOlder(false);
    }
  };

  return (
    <section aria-labelledby="history-heading" className="mf-record-section">
      <h2 id="history-heading">{heading}</h2>
      {failed && <p role="alert" className="mf-record-error">We couldn't load your history. Please try again in a moment.</p>}
      {!failed && !items && <p role="status">Loading your history.</p>}
      {items && items.length === 0 && <p>Nothing has happened to your record yet.</p>}
      {items && items.length > 0 && (
        <ol className="mf-record-list">
          {items.map((entry) => (
            <li key={entry.id}>
              <span className="mf-record-when">{whenOf(entry.at)}</span>
              <span>{describeEntry(entry)}</span>
            </li>
          ))}
        </ol>
      )}
      {next && (
        <button type="button" className="mf-record-more" onClick={older} disabled={loadingOlder}>
          Show older entries
        </button>
      )}
    </section>
  );
}
