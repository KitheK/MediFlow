import { useEffect, useState } from 'react';
import { qrPath } from '../../staff/invite/card';
import type { Clock } from './clock';
import { makeCode, stepOf } from './passcode';
import type { StoredPass } from './store';

export function CodeView({ pass, clock, onStep }: { pass: StoredPass; clock: Clock; onStep: (step: number) => void }) {
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    let shown = -1;
    const tick = async () => {
      const now = clock.now();
      const step = stepOf(now);
      if (step === shown) return;
      shown = step;
      const made = await makeCode(pass.label, pass.key, now);
      if (!live) return;
      setCode(made);
      onStep(step);
    };
    void tick();
    const timer = setInterval(() => void tick(), 1000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [pass, clock, onStep]);

  const qr = code ? qrPath(code) : null;
  return (
    <div className="mf-pass-code">
      {qr ? (
        <svg role="img" aria-label="Your Care Pass QR code" viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges">
          <path d={qr.d} fill="#000" data-testid="qr" />
        </svg>
      ) : (
        <p role="status">Making your code.</p>
      )}
      <p>Show this to the staff member. It changes every 30 seconds and works without a signal.</p>
    </div>
  );
}
