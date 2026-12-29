import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { createApiClient } from 'api-client';
import { Icon } from 'ui/icons';
import {
  dayOf, nextAppointment, procedureName, statusNote, timeOf, waitingTreatments,
  type HomeAppointment, type HomeTreatment,
} from './home';
import './home.css';

type Client = ReturnType<typeof createApiClient>;
type Page<T> = { items: T[]; next: string | null };

const MAX_PAGES = 20;

async function everything<T>(read: (after?: string) => Promise<Page<T> | undefined>): Promise<T[]> {
  const all: T[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await read(after);
    if (!result) throw new Error('load failed');
    all.push(...result.items);
    if (!result.next) return all;
    after = result.next;
  }
  return all;
}

export function HomeScreen({ client, firstName }: { client: Client; firstName: string }) {
  const [treatments, setTreatments] = useState<HomeTreatment[] | null>(null);
  const [appointments, setAppointments] = useState<HomeAppointment[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    Promise.all([
      everything<HomeTreatment>(async (after) => (await client.GET('/my/treatments', { params: { query: { after } } })).data as never),
      everything<HomeAppointment>(async (after) => (await client.GET('/my/appointments', { params: { query: { after } } })).data as never),
    ])
      .then(([t, a]) => {
        if (!current) return;
        setTreatments(t);
        setAppointments(a);
      })
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [client]);

  const waiting = treatments ? waitingTreatments(treatments) : [];
  const next = appointments ? nextAppointment(appointments, new Date()) : undefined;

  return (
    <div className="mf-home">
      <h1>{firstName ? `Hello ${firstName}` : 'Hello'}</h1>
      {failed && <p role="alert" className="mf-home-error">We couldn't load your page. Please try again in a moment.</p>}
      {!failed && !treatments && <p role="status">Loading your page.</p>}
      {waiting.length > 0 && (
        <section aria-labelledby="home-waiting" className="mf-home-waiting">
          <div className="mf-home-heading">
            <Icon name="waiting" size={24} />
            <h2 id="home-waiting">Waiting for your answer</h2>
          </div>
          {waiting.map((treatment) => (
            <p key={treatment.id}>{treatment.summary}</p>
          ))}
          <Link to="/patient/decisions" className="mf-home-action mf-home-marigold">
            Read and answer
          </Link>
        </section>
      )}
      {treatments && appointments && (
        <section aria-labelledby="home-next" className="mf-home-next">
          <h2 id="home-next">Next appointment</h2>
          {next ? (
            <>
              <div>
                <div className="mf-home-when">{dayOf(next.starts_at)}</div>
                <div className="mf-home-when">{timeOf(next.starts_at)}</div>
              </div>
              <p>{procedureName(next.procedure_type)}</p>
              {statusNote(next.status) && <p className="mf-home-note">{statusNote(next.status)}</p>}
            </>
          ) : (
            <p>No appointment is booked.</p>
          )}
        </section>
      )}
      {treatments && appointments && (
        <Link to="/patient/appointments" className="mf-home-action mf-home-teal">
          <Icon name="requestVisit" />
          Request an appointment
        </Link>
      )}
    </div>
  );
}
