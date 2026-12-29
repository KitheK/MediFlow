import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from 'ui/forms';

export type Load<T> = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; data: T };

export function Guarded<T>({ load, what, retry, children }: { load: Load<T>; what: string; retry: () => void; children: (data: T) => ReactNode }) {
  if (load.state === 'loading') return <p role="status">Loading {what}…</p>;
  if (load.state === 'failed') {
    return (
      <div role="alert" className="figures-card">
        <p>The {what} could not be loaded. Nothing has been changed.</p>
        <Button onClick={retry}>Try again</Button>
      </div>
    );
  }
  return <>{children(load.data)}</>;
}

export function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="figure">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

export function useLoad<T>(fetcher: () => Promise<T | undefined>, key: string): [Load<T>, () => void] {
  const [load, setLoad] = useState<Load<T>>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(fetcher);
  latest.current = fetcher;
  useEffect(() => {
    let current = true;
    setLoad({ state: 'loading' });
    latest
      .current()
      .then((data) => current && setLoad(data === undefined ? { state: 'failed' } : { state: 'ready', data }))
      .catch(() => current && setLoad({ state: 'failed' }));
    return () => {
      current = false;
    };
  }, [key, attempt]);
  return [load, () => setAttempt((n) => n + 1)];
}
