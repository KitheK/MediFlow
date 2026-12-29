import { useState } from 'react';
import type { createApiClient } from 'api-client';
import { Button } from 'ui/forms';
import { Heading } from 'ui/data';
import { joinAddress, qrPath } from './card';
import './invite.css';

type Client = ReturnType<typeof createApiClient>;
type Props = { client: Client; patientId: string; origin?: string; print?: () => void };
type Issued = { code: string; expires_at: string };

export function InviteScreen({ client, patientId, origin = window.location.origin, print = () => window.print() }: Props) {
  const [issued, setIssued] = useState<Issued | null>(null);
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function create() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await client.POST('/patients/{patient_id}/sign-in-code', { params: { path: { patient_id: patientId } } });
      if (!data) {
        setError('The card could not be made. Try again.');
        return;
      }
      setIssued(data as Issued);
    } catch {
      setError('The card could not be made. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (issued) {
    const qr = qrPath(joinAddress(origin, issued.code));
    return (
      <section aria-label="Sign-in card">
        <Heading level={1}>Patient sign-in card</Heading>
        <p>This code is shown once. Print the card now: it cannot be opened again, and making a new card cancels this one.</p>
        <div className="invite-card">
          <svg role="img" aria-label="QR code for the sign-in card" viewBox={`0 0 ${qr.size} ${qr.size}`} width="240" height="240" shapeRendering="crispEdges">
            <path d={qr.d} fill="#000" data-testid="qr" />
          </svg>
          <p><strong>{issued.code}</strong></p>
          <p>Valid until {new Date(issued.expires_at).toUTCString()}</p>
        </div>
        <div className="invite-actions">
          <Button onClick={print}>Print card</Button>{' '}
          <Button onClick={() => { setIssued(null); setClosed(true); }}>Close card</Button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Sign-in card">
      <Heading level={1}>Patient sign-in card</Heading>
      {closed && <p role="status">The card is closed. Its code cannot be shown again; make a new card if the patient needs one.</p>}
      {error && <p role="alert">{error}</p>}
      <Button onClick={create} disabled={busy}>{closed ? 'Make a new card' : 'Make card'}</Button>
    </section>
  );
}
