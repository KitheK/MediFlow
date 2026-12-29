import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { createApiClient } from 'api-client';
import { getAccessToken } from '../../app/session';
import { CodeView } from './CodeView';
import { Receipts } from './Receipts';
import type { Clock } from './clock';
import { fromBase64Url, importSecret } from './passcode';
import { forgetPass, loadPass, savePass, type StoredPass } from './store';
import { whenOf } from '../record/history';
import './pass.css';

type Client = ReturnType<typeof createApiClient>;
interface PassItem { pass_id: string; appointment_id: string; status: string; opened_at: string }

async function listPasses(client: Client) {
  const items: PassItem[] = [];
  let after: string | undefined;
  do {
    const { data } = await client.GET('/my/passes', { params: { query: { after } } });
    if (!data) throw new Error('load failed');
    const page = data as unknown as { items: PassItem[]; next: string | null };
    items.push(...page.items);
    after = page.next ?? undefined;
  } while (after);
  return items.filter((item) => item.status === 'active');
}

export function PassScreen({ client, clock, owner }: { client: Client; clock: Clock; owner: string }) {
  const [params] = useSearchParams();
  const wanted = params.get('appointment');
  const [stored, setStored] = useState<StoredPass | null>(null);
  const [passes, setPasses] = useState<PassItem[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [step, setStep] = useState(0);
  const onStep = useCallback((value: number) => setStep(value), []);

  const opening = useRef(new Map<string, Promise<void>>());

  const openOnce = useCallback(
    async (appointmentId: string) => {
      setError('');
      try {
        const { data } = await client.POST('/my/passes', { body: { appointment_id: appointmentId } });
        if (!data) throw new Error('refused');
        const o = data as unknown as { pass_id: string; code_label: string; secret: string };
        const made = { owner, passId: o.pass_id, appointmentId, label: o.code_label, key: await importSecret(fromBase64Url(o.secret)) };
        await savePass(made);
        setStored(made);
      } catch {
        setError("We couldn't open your pass. Please try again in a moment.");
      }
    },
    [client, owner],
  );

  const open = useCallback(
    (appointmentId: string) => {
      const task = opening.current.get(appointmentId) ?? openOnce(appointmentId).finally(() => opening.current.delete(appointmentId));
      opening.current.set(appointmentId, task);
      return task;
    },
    [openOnce],
  );

  useEffect(() => {
    const learn = { onResponse: ({ response }: { response: Response }) => void clock.learn(response.headers.get('date')) };
    client.use(learn as never);
    return () => client.eject(learn as never);
  }, [client, clock]);

  useEffect(() => {
    let live = true;
    (async () => {
      await clock.restore();
      let current = await loadPass();
      if (current && current.owner !== owner) {
        await forgetPass();
        current = null;
      }
      if (!live) return;
      setStored(current);
      let active: PassItem[] | null = null;
      try {
        active = await listPasses(client);
      } catch {
        if (!current) setError("We couldn't load your passes. Please try again in a moment.");
      }
      if (!live) return;
      if (active) {
        const known = current ? active.find((item) => item.pass_id === current!.passId) : undefined;
        if (current && !known) {
          await forgetPass();
          current = null;
          setStored(null);
        }
        setPasses(active);
        if (wanted && current?.appointmentId !== wanted) await open(wanted);
      }
      if (live) setReady(true);
    })();
    return () => void (live = false);
  }, [client, clock, owner, wanted, open]);

  useEffect(() => () => void (getAccessToken() || forgetPass()), []);

  return (
    <div className="mf-record">
      <h1>Care Pass</h1>
      {error && <p role="alert">{error}</p>}
      {stored && <CodeView pass={stored} clock={clock} onStep={onStep} />}
      {!stored && !ready && <p role="status">Loading your pass.</p>}
      {!stored && ready && passes.length === 0 && !error && <p>You have no pass to show yet. Open an appointment and choose Show pass.</p>}
      {!stored && passes.length > 0 && (
        <ul className="mf-record-list">
          {passes.map((item) => (
            <li key={item.pass_id}>
              <button type="button" onClick={() => void open(item.appointment_id)}>
                Show pass opened {whenOf(item.opened_at)}
              </button>
            </li>
          ))}
        </ul>
      )}
      <Receipts client={client} refreshKey={step} />
    </div>
  );
}
