import { useEffect, useRef, useState } from 'react';
import type { createApiClient } from 'api-client';
import { qrPath } from '../invite/card';
import './clinic-code.css';

type Client = ReturnType<typeof createApiClient>;
type Props = { client: Client; hospitalId: string; now?: () => number };
type Current = { code: string; expires_at: string };

const clock = () => Date.now();

export const retryMs = 5000;
export const shortestMs = 1000;

export function delayUntil(expiresAt: string, now: number) {
  const wait = Date.parse(expiresAt) - now;
  return Number.isFinite(wait) ? Math.max(shortestMs, wait) : retryMs;
}

export function ClinicCodeScreen({ client, hospitalId, now = clock }: Props) {
  const [current, setCurrent] = useState<Current | null>(null);
  const [failed, setFailed] = useState(false);
  const clockRef = useRef(now);
  clockRef.current = now;

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      let wait = retryMs;
      try {
        const { data } = await client.GET('/hospitals/{hospital_id}/clinic-code', { params: { path: { hospital_id: hospitalId } } });
        if (!live) return;
        if (data) {
          const next = data as Current;
          setCurrent(next);
          setFailed(false);
          wait = delayUntil(next.expires_at, clockRef.current());
        } else {
          setCurrent(null);
          setFailed(true);
        }
      } catch {
        if (!live) return;
        setCurrent(null);
        setFailed(true);
      }
      timer = setTimeout(load, wait);
    }
    load();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [client, hospitalId]);

  const qr = current ? qrPath(current.code) : null;

  return (
    <main className="clinic-code" aria-label="Clinic check-in code">
      <h1>Scan to check in</h1>
      {qr && current && (
        <svg role="img" aria-label="QR code for check-in" viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" className="clinic-code-qr">
          <path d={qr.d} fill="#000" data-testid="qr" />
        </svg>
      )}
      {!current && !failed && <p role="status">Getting the code.</p>}
      {failed && <p role="alert">The code could not be loaded. Trying again.</p>}
      <p>Open MediFlow on your phone, sign in and scan this code. The code changes every 30 seconds.</p>
    </main>
  );
}
