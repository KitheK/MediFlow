import { useCallback, useEffect, useRef, useState } from 'react';
import type { createApiClient } from 'api-client';
import { Button, TextField } from 'ui/forms';
import { canScan, Scanner } from './Scanner';
import { cleanCode, refusalFor, startsAtText, type CheckIn } from './checkin';
import './checkin.css';

type Client = ReturnType<typeof createApiClient>;

function takeCodeFromAddress() {
  const code = cleanCode(window.location.hash.slice(1));
  if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return code;
}

async function placeName(client: Client, hospitalId: string): Promise<string | null> {
  try {
    let after: string | undefined;
    do {
      const { data } = await client.GET('/my/hospitals', { params: { query: { after } } });
      if (!data) return null;
      const page = data as unknown as { items: { id: string; title: string }[]; next: string | null };
      const found = page.items.find((one) => one.id === hospitalId);
      if (found) return found.title;
      after = page.next ?? undefined;
    } while (after);
  } catch {
    return null;
  }
  return null;
}

export function CheckInScreen({ client }: { client: Client }) {
  const [typed, setTyped] = useState('');
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<{ visit: CheckIn; place: string | null } | null>(null);
  const sending = useRef(false);

  const submit = useCallback(
    async (raw: string) => {
      const code = cleanCode(raw);
      if (!code || sending.current) return;
      sending.current = true;
      setBusy(true);
      setScanning(false);
      setProblem(null);
      try {
        const { data, response } = await client.POST('/my/check-ins', { body: { code } });
        if (!data) {
          setProblem(refusalFor(response?.status));
          return;
        }
        const visit = data as unknown as CheckIn;
        setTyped('');
        setDone({ visit, place: null });
        const place = await placeName(client, visit.hospital_id);
        setDone({ visit, place });
      } catch {
        setProblem(refusalFor(undefined));
      } finally {
        sending.current = false;
        setBusy(false);
      }
    },
    [client],
  );

  useEffect(() => {
    const fromAddress = takeCodeFromAddress();
    if (fromAddress) submit(fromAddress);
  }, [submit]);

  const onCode = useCallback((code: string) => submit(code), [submit]);
  const onFail = useCallback(() => {
    setScanning(false);
    setProblem("The camera couldn't be used. Type the code instead, or allow the camera and try again.");
  }, []);

  if (done) {
    const { visit, place } = done;
    return (
      <div className="mf-checkin">
        <h1>You are checked in</h1>
        <section className="mf-checkin-card" aria-label="Your appointment">
          <p><strong>Your appointment</strong></p>
          <p>{startsAtText(visit.starts_at)}</p>
          <p><strong>Place</strong></p>
          <p>{place ?? 'This clinic'}</p>
        </section>
        <section className="mf-checkin-card" aria-label="How to prepare">
          <h2>How to prepare</h2>
          {visit.preparation.length > 0 ? (
            <ul>{visit.preparation.map((line, index) => <li key={index}>{line}</li>)}</ul>
          ) : (
            <p>Nothing needs to be prepared.</p>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="mf-checkin">
      <h1>Check in</h1>
      <p>Scan the code on the screen at the clinic. It changes every 30 seconds.</p>
      {canScan() && !scanning && <Button disabled={busy} onClick={() => setScanning(true)}>Scan the code</Button>}
      {scanning && <Scanner onCode={onCode} onFail={onFail} />}
      <form
        className="mf-checkin-form"
        onSubmit={(event) => {
          event.preventDefault();
          submit(typed);
        }}
      >
        <TextField label="Clinic code" value={typed} autoComplete="off" onChange={(event) => setTyped(event.target.value)} />
        <Button type="submit" disabled={busy || !typed.trim()}>Check in</Button>
      </form>
      {problem && <p role="alert" className="mf-checkin-error">{problem}</p>}
    </div>
  );
}
