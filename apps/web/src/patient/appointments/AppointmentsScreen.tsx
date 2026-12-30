import { useCallback, useEffect, useState } from 'react';
import type { createApiClient } from 'api-client';
import { Button, SelectField, TextField } from 'ui/forms';
import { ConfirmDialog } from 'ui/overlays';
import { Icon } from 'ui/icons';
import {
  canCancel, canMove, dayAndTime, isBooked, isRequest, procedureLabel, procedureOptions, toUtc, usualHospital,
  type Hospital, type Visit,
} from './visits';
import './appointments.css';

type Client = ReturnType<typeof createApiClient>;
type Page<T> = { items: T[]; next: string | null };

const failure = (error: unknown, fallback: string) => (error as { message?: string } | undefined)?.message ?? fallback;

async function everyOne<T>(client: Client, address: '/my/appointments' | '/my/hospitals'): Promise<T[]> {
  const all: T[] = [];
  let after: string | undefined;
  do {
    const result = (await client.GET(address, { params: { query: { after } } })).data as Page<T> | undefined;
    if (!result) throw new Error('load failed');
    all.push(...result.items);
    after = result.next ?? undefined;
  } while (after);
  return all;
}

export function AppointmentsScreen({ client }: { client: Client }) {
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [hospitals, setHospitals] = useState<Hospital[] | null>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [procedure, setProcedure] = useState('');
  const [wanted, setWanted] = useState('');
  const [moving, setMoving] = useState<{ id: string; when: string } | null>(null);
  const [cancelling, setCancelling] = useState<Visit | null>(null);

  const load = useCallback(async () => {
    try {
      setVisits(await everyOne<Visit>(client, '/my/appointments'));
      setFailed(false);
    } catch {
      setVisits(null);
      setFailed(true);
    }
  }, [client]);

  useEffect(() => {
    void load();
    everyOne<Hospital>(client, '/my/hospitals').then(setHospitals, () => setHospitals(null));
  }, [client, load]);

  const act = async (send: () => Promise<{ data?: unknown; error?: unknown; response: Response }>, fallback: string) => {
    if (busy) return false;
    setBusy(true);
    setError('');
    try {
      const result = await send();
      if (result.error || !result.data) {
        if (result.response.status === 409) await load();
        setError(failure(result.error, fallback));
        return false;
      }
      await load();
      return true;
    } catch {
      setError(fallback);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const hospital = picked ?? usualHospital(visits ?? [], hospitals ?? []);
  const kindAndPlace = (visit: Visit) => {
    const place = hospitals?.find((one) => one.id === visit.hospital_id)?.title;
    return procedureLabel(visit.procedure_type) + (place ? ` at ${place}` : '');
  };

  const request = async () => {
    const startsAt = toUtc(wanted);
    if (!procedure || !startsAt || !hospital) {
      setError('Choose the hospital, the kind of visit and a time.');
      return;
    }
    const sent = await act(
      () => client.POST('/my/appointments', { body: { hospital_id: hospital, procedure_type: procedure, starts_at: startsAt } as never }),
      'We could not send your request. Please try again.',
    );
    if (sent) {
      setProcedure('');
      setWanted('');
    }
  };

  const move = async (visit: Visit) => {
    const proposed = moving ? toUtc(moving.when) : null;
    if (!proposed) {
      setError('Choose the new time.');
      return;
    }
    const sent = await act(
      () => client.POST('/my/appointments/{appointment_id}/move', { params: { path: { appointment_id: visit.id } }, body: { version: visit.version, proposed_starts_at: proposed } as never }),
      'We could not send your request to move. Please try again.',
    );
    if (sent) setMoving(null);
  };

  const cancel = async () => {
    const visit = cancelling;
    if (!visit) return;
    await act(
      () => client.POST('/my/appointments/{appointment_id}/cancel', { params: { path: { appointment_id: visit.id } }, body: { version: visit.version } as never }),
      'We could not cancel. Please try again.',
    );
    setCancelling(null);
  };

  const requests = visits?.filter(isRequest) ?? [];
  const booked = visits?.filter(isBooked) ?? [];
  const past = visits?.filter((visit) => !isRequest(visit) && !isBooked(visit)) ?? [];

  const actions = (visit: Visit) => (
    <div className="mf-visits-actions">
      {canMove(visit) && (
        <Button disabled={busy} onClick={() => setMoving({ id: visit.id, when: '' })}>
          Ask to move
        </Button>
      )}
      {canCancel(visit) && (
        <Button disabled={busy} onClick={() => setCancelling(visit)}>
          <Icon name="cancelVisit" /> Cancel
        </Button>
      )}
    </div>
  );

  const moveForm = (visit: Visit) =>
    moving?.id === visit.id && (
      <div className="mf-visits-move">
        <TextField label="New time" type="datetime-local" value={moving.when} onChange={(event) => setMoving({ id: visit.id, when: event.target.value })} />
        <Button variant="primary" disabled={busy} onClick={() => void move(visit)}>
          Send request to move
        </Button>
        <Button onClick={() => setMoving(null)}>Keep this time</Button>
      </div>
    );

  return (
    <div className="mf-visits">
      <h1>Visits</h1>
      {failed && <p role="alert" className="mf-visits-error">We couldn't load your visits. Please try again in a moment.</p>}
      {!failed && !visits && <p role="status">Loading your visits.</p>}
      {error && <p role="alert" className="mf-visits-error">{error}</p>}

      {visits && (
        <section aria-labelledby="visits-new" className="mf-visits-form">
          <h2 id="visits-new">Request an appointment</h2>
          {hospitals ? (
            <>
              <SelectField label="Hospital" options={hospitals.map((one) => ({ value: one.id, label: one.title }))} placeholder="Choose" value={hospital} onChange={(event) => setPicked(event.target.value)} />
              <SelectField label="Kind of visit" options={procedureOptions} placeholder="Choose" value={procedure} onChange={(event) => setProcedure(event.target.value)} />
              <TextField label="Time you would like" type="datetime-local" value={wanted} onChange={(event) => setWanted(event.target.value)} />
              <Button variant="primary" disabled={busy} onClick={() => void request()}>
                Send request
              </Button>
            </>
          ) : (
            <p role="alert">We couldn't load the hospitals, so you can't send a new request right now. Please try again in a moment.</p>
          )}
        </section>
      )}

      {visits && requests.length > 0 && (
        <section aria-labelledby="visits-requests">
          <h2 id="visits-requests">Requests waiting for the hospital</h2>
          {requests.map((visit) => (
            <article key={visit.id} className="mf-visit mf-visit-request">
              <p className="mf-visit-tag"><Icon name="waiting" size={20} /> Request, not confirmed</p>
              <p className="mf-visit-when">{dayAndTime(visit.starts_at)}</p>
              <p>{kindAndPlace(visit)}</p>
              <p className="mf-visit-note">This is a request. It is not booked until the hospital confirms it.</p>
              {actions(visit)}
            </article>
          ))}
        </section>
      )}

      {visits && (
        <section aria-labelledby="visits-booked">
          <h2 id="visits-booked">Confirmed times</h2>
          {booked.length === 0 && <p>You have no confirmed appointment.</p>}
          {booked.map((visit) => (
            <article key={visit.id} className="mf-visit mf-visit-booked">
              <p className="mf-visit-tag"><Icon name="done" size={20} /> Confirmed</p>
              <p className="mf-visit-when">{dayAndTime(visit.starts_at)}</p>
              <p>{kindAndPlace(visit)}</p>
              {visit.how_to_prepare && <p>How to prepare: {visit.how_to_prepare}</p>}
              {visit.status === 'moved' && visit.proposed_starts_at && (
                <p className="mf-visit-note">
                  <Icon name="waiting" size={20} /> You asked to move this visit to {dayAndTime(visit.proposed_starts_at)}. Come at the time above unless the hospital confirms the new one.
                </p>
              )}
              {moveForm(visit)}
              {actions(visit)}
            </article>
          ))}
        </section>
      )}

      {visits && past.length > 0 && (
        <section aria-labelledby="visits-past">
          <h2 id="visits-past">Earlier and cancelled</h2>
          {past.map((visit) => (
            <article key={visit.id} className="mf-visit mf-visit-past">
              <p className="mf-visit-tag">{visit.status === 'cancelled' ? 'Cancelled' : 'Done'}</p>
              <p>{dayAndTime(visit.starts_at)}, {kindAndPlace(visit)}</p>
              {visit.decline_reason && <p>The hospital said: {visit.decline_reason}</p>}
            </article>
          ))}
        </section>
      )}

      <ConfirmDialog
        open={cancelling !== null}
        title="Cancel this appointment?"
        description={cancelling ? `${kindAndPlace(cancelling)}, ${dayAndTime(cancelling.starts_at)}. You would need to ask again to get a new time.` : ''}
        confirmLabel="Yes, cancel it"
        cancelLabel="No, keep it"
        danger
        onConfirm={() => void cancel()}
        onCancel={() => setCancelling(null)}
      />
    </div>
  );
}
