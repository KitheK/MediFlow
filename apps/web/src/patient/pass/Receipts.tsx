import { useCallback, useEffect, useRef, useState } from 'react';
import type { createApiClient } from 'api-client';
import { whenOf } from '../record/history';

type Client = ReturnType<typeof createApiClient>;

interface Receipt {
  id: string;
  how: 'scan' | 'without_scan';
  reason?: string;
  display_name: string;
  opened_at: string;
  sections: string[];
  hidden_count: number;
}

const readable = (name: string) => name.replace(/_/g, ' ');

const sectionsOf = (receipt: Receipt) => {
  const shown = receipt.sections.length ? `Shown: ${receipt.sections.map(readable).join(', ')}.` : 'Nothing was shown.';
  return receipt.hidden_count ? `${shown} ${receipt.hidden_count} ${receipt.hidden_count === 1 ? 'section was' : 'sections were'} left out.` : shown;
};

export const describeReceipt = (receipt: Receipt) =>
  receipt.how === 'without_scan'
    ? `${receipt.display_name} opened your record without your pass, because of: ${readable(receipt.reason ?? 'no reason given')}.`
    : `${receipt.display_name} opened your record with your pass.`;

export function Receipts({ client, refreshKey }: { client: Client; refreshKey: number }) {
  const [items, setItems] = useState<Receipt[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const readOlder = useRef(false);

  const read = useCallback(
    async (after?: string) => {
      const { data } = await client.GET('/my/receipts', { params: { query: { after } } });
      if (!data) throw new Error('load failed');
      return data as unknown as { items: Receipt[]; next: string | null };
    },
    [client],
  );

  useEffect(() => {
    let current = true;
    read()
      .then((page) => {
        if (!current) return;
        setItems((now) => {
          const fresh = new Set(page.items.map((item) => item.id));
          return [...page.items, ...(now ?? []).filter((item) => !fresh.has(item.id))];
        });
        if (!readOlder.current) setNext(page.next);
        setFailed(false);
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [read, refreshKey]);

  const older = async () => {
    if (loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await read(next ?? undefined);
      readOlder.current = true;
      setItems((now) => {
        const have = new Set((now ?? []).map((item) => item.id));
        return [...(now ?? []), ...page.items.filter((item) => !have.has(item.id))];
      });
      setNext(page.next);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoadingOlder(false);
    }
  };

  return (
    <section aria-labelledby="receipts-heading" className="mf-record-section">
      <h2 id="receipts-heading">Who opened your record</h2>
      {failed && !items && <p role="alert">We couldn't load your receipts. Please try again in a moment.</p>}
      {failed && items && <p role="status">Your receipts could not be refreshed, so this list may be out of date.</p>}
      {!failed && !items && <p role="status">Loading your receipts.</p>}
      {items && items.length === 0 && <p>Nobody has opened your record yet.</p>}
      {items && items.length > 0 && (
        <ol className="mf-record-list">
          {items.map((receipt) => (
            <li key={receipt.id}>
              <span className="mf-record-when">{whenOf(receipt.opened_at)}</span>
              <span>{describeReceipt(receipt)}</span>
              <span>{sectionsOf(receipt)}</span>
            </li>
          ))}
        </ol>
      )}
      {next && (
        <button type="button" className="mf-record-more" onClick={older} disabled={loadingOlder}>
          Show older receipts
        </button>
      )}
    </section>
  );
}
