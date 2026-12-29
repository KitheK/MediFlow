import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { createApiClient } from 'api-client';
import { Button } from 'ui/forms';
import { Heading, StatusLabel } from 'ui/data';
import { ConfirmDialog, Toaster, notify } from 'ui/overlays';
import { allPages } from '../admissions/paging';
import { PatientForm, type Outcome } from './PatientForm';
import { UNREACHABLE, changedValues, failure, fieldMessages, historyLabel, textFields, valuesOf, when, type Patient, type Values } from './fields';

type Client = ReturnType<typeof createApiClient>;
type Stay = { id: string; patient_id: string; admitted_at: string; discharged_at: string | null; discharge_disposition: string | null };
type Entry = { id: string; name: string; status: string; severity: string | null; dose: string | null; notes: string | null };
type Change = { id: string; action: string; fields: string[]; happened_at: string };
type Kind = 'allergy' | 'medicine';

function useList<T>(load: () => Promise<T[] | undefined>, key: unknown) {
  const [state, setState] = useState<{ rows: T[] } | 'failed' | null>(null);
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    let current = true;
    latest.current().then((rows) => current && setState(rows ? { rows } : 'failed'), () => current && setState('failed'));
    return () => {
      current = false;
    };
  }, [key]);
  return state;
}

const entryText = (entry: Entry, kind: Kind) => {
  const detail = [entry.severity, entry.dose, entry.notes].filter(Boolean).join(', ');
  const state = { entered_in_error: 'entered in error', resolved: kind === 'medicine' ? 'stopped' : 'resolved' }[entry.status] ?? '';
  return [entry.name, detail && `(${detail})`, state && `- ${state}`].filter(Boolean).join(' ');
};

export function PatientPage({ client, hospitalId }: { client: Client; hospitalId: string | null }) {
  return <OnePatient key={useParams().id} id={useParams().id ?? ''} client={client} hospitalId={hospitalId} />;
}

function OnePatient({ id, client, hospitalId }: { id: string; client: Client; hospitalId: string | null }) {
  const path = { patient_id: id };
  const [patient, setPatient] = useState<Patient | null | 'failed'>(null);
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState('');
  const [reloads, setReloads] = useState(0);

  const reload = useCallback(async () => {
    const data = await client
      .GET('/patients/{patient_id}', { params: { path: { patient_id: id } } })
      .then((answer) => answer.data as Patient | undefined, () => undefined);
    setPatient(data ?? 'failed');
    setReloads((n) => n + 1);
  }, [client, id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const clinical = (kind: Kind) => () =>
    allPages<Entry>(async (after) => (await client.GET('/patients/{patient_id}/clinical/{kind}', { params: { path: { ...path, kind }, query: { after } } })).data as never);
  const stays = useList<Stay>(
    async () =>
      hospitalId
        ? (await allPages<Stay>(async (after) => (await client.GET('/hospitals/{hospital_id}/admissions', { params: { path: { hospital_id: hospitalId }, query: { after } } })).data as never))?.filter((s) => s.patient_id === id)
        : [],
    reloads,
  );
  const allergies = useList(clinical('allergy'), id);
  const medicines = useList(clinical('medicine'), id);
  const history = useList<Change>(
    async () => (await client.GET('/patients/{patient_id}/history', { params: { path, query: { limit: 10 } } })).data?.items as Change[] | undefined,
    reloads,
  );
  const save = async (values: Values): Promise<Outcome> => {
    if (patient === null || patient === 'failed') return undefined;
    const body = changedValues(valuesOf(patient), values);
    const answer = await client
      .PATCH('/patients/{patient_id}', { params: { path }, body: { version: patient.version, ...body } as never })
      .catch(() => undefined);
    if (!answer) return { errors: { first_name: UNREACHABLE } };
    const { response, error } = answer;
    const errors = fieldMessages((error as { fields?: { field: string; code: string }[] } | undefined)?.fields);
    if (Object.keys(errors).length) return { errors };
    if (response.ok) notify.success('Details saved.');
    else setProblem(failure(error, 'The details could not be saved.'));
    setEditing(false);
    await reload();
    return undefined;
  };
  const archive = async () => {
    if (patient === null || patient === 'failed') return;
    setAsking(false);
    const answer = await client
      .POST('/patients/{patient_id}/archive', { params: { path }, body: { version: patient.version } })
      .catch(() => undefined);
    if (!answer) {
      setProblem(UNREACHABLE);
      return;
    }
    const { response, error } = answer;
    if (response.ok) notify.success('Patient archived.');
    else setProblem(failure(error, 'The patient could not be archived.'));
    await reload();
  };
  if (patient === null) return <p role="status">Loading the patient.</p>;
  if (patient === 'failed') return <p role="alert">This patient could not be opened.</p>;
  const name = `${patient.first_name} ${patient.last_name}`;
  const section = <T,>(title: string, state: { rows: T[] } | 'failed' | null, show: (row: T) => React.ReactNode, empty: string) => (
    <section aria-label={title}>
      <Heading level={2}>{title}</Heading>
      {state === null ? <p role="status">Loading.</p> : state === 'failed' ? <p role="alert">{title} could not be loaded.</p> : state.rows.length === 0 ? <p>{empty}</p> : <ul>{state.rows.map(show)}</ul>}
    </section>
  );
  const stayLine = (s: Stay) => (
    <li key={s.id}>{`Admitted ${when(s.admitted_at)}, ${s.discharged_at ? `discharged ${when(s.discharged_at)} (${s.discharge_disposition})` : 'still in hospital'}`}</li>
  );
  const changeLine = (c: Change) => <li key={c.id}>{`${historyLabel(c)}, ${when(c.happened_at)}`}</li>;
  const listOf = (kind: Kind) => (row: Entry) => <li key={row.id}>{entryText(row, kind)}</li>;
  return (
    <div>
      <Toaster />
      <p><Link to="..">Back to patients</Link></p>
      <Heading level={1}>{name}</Heading>
      {patient.archived && <StatusLabel kind="attention">Archived</StatusLabel>}
      {problem && <p role="alert">{problem}</p>}

      <section aria-label="Details">
        <Heading level={2}>Details</Heading>
        {editing ? (
          <PatientForm label="Edit details" submitLabel="Save changes" initial={valuesOf(patient)} onSubmit={save} onCancel={() => setEditing(false)} />
        ) : (
          <dl>
            <dt>Date of birth</dt><dd>{patient.birth_date}</dd>
            <dt>Sex</dt><dd>{patient.sex}</dd>
            {textFields.map(({ key, label }) => (
              <div key={key}><dt>{label}</dt><dd>{patient[key] ?? 'None'}</dd></div>
            ))}
          </dl>
        )}
        {!patient.archived && !editing && (
          <>
            <Button onClick={() => setEditing(true)}>Edit details</Button>
            <Button variant="danger" onClick={() => setAsking(true)}>Archive patient</Button>
          </>
        )}
      </section>

      {section('Stays', stays, stayLine, 'No stays are recorded in this hospital.')}
      {section('Allergies', allergies, listOf('allergy'), 'No allergies are recorded. Nobody may have asked yet.')}
      {section('Medicines', medicines, listOf('medicine'), 'No medicines are recorded.')}
      {section('Recent changes', history, changeLine, 'No changes are recorded yet.')}

      <ConfirmDialog
        open={asking}
        danger
        title={`Archive ${name}?`}
        description="The record is kept, and nothing is deleted. The patient is hidden from search unless archived patients are included, and the details can no longer be changed."
        confirmLabel="Archive"
        cancelLabel="Keep patient"
        onConfirm={() => void archive()}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}
