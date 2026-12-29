import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { createApiClient } from 'api-client';
import { Button, Checkbox, TextField } from 'ui/forms';
import { DataTable, Heading } from 'ui/data';
import { Toaster, notify } from 'ui/overlays';
import { allPages } from '../admissions/paging';
import { PatientForm, type Outcome } from './PatientForm';
import { UNREACHABLE, failure, fieldMessages, newPatientBody, type Values } from './fields';

type Client = ReturnType<typeof createApiClient>;
type Summary = { id: string; first_name: string; last_name: string; birth_date: string; medical_record_number: string | null; archived: boolean };

export function PatientList({ client }: { client: Client }) {
  const [terms, setTerms] = useState({ first_name: '', last_name: '', birth_date: '', medical_record_number: '' });
  const [archived, setArchived] = useState(false);
  const [message, setMessage] = useState('');
  const [results, setResults] = useState<Summary[] | null>(null);
  const [adding, setAdding] = useState(false);
  const set = (key: keyof typeof terms, value: string) => setTerms((old) => ({ ...old, [key]: value }));

  const search = async (event: React.FormEvent) => {
    event.preventDefault();
    const filled = Object.fromEntries(Object.entries(terms).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
    if (Object.keys(filled).length === 0) {
      setMessage('Type at least one thing to search for.');
      return;
    }
    setMessage('');
    setResults(null);
    let found: Summary[] | undefined;
    try {
      found = await allPages<Summary>(async (after) =>
        (await client.POST('/patients/search', { params: { query: { after } }, body: { ...filled, include_archived: archived } })).data as never);
    } catch {
      found = undefined;
    }
    if (found) setResults(found);
    else setMessage('The search did not work. Try again in a moment.');
  };

  const register = async (values: Values, confirmDuplicate: boolean): Promise<Outcome> => {
    const answer = await client
      .POST('/patients', { body: { ...newPatientBody(values), ...(confirmDuplicate ? { confirm_duplicate: true } : {}) } as never })
      .catch(() => undefined);
    if (!answer) return { errors: { first_name: UNREACHABLE } };
    const { response, data, error } = answer;
    if (response.ok && data) {
      notify.success('Patient registered.');
      setAdding(false);
      setResults([data as Summary]);
      return undefined;
    }
    const body = error as { code?: string; message?: string; fields?: { field: string; code: string }[] } | undefined;
    if (body?.code === 'possible_duplicate') return { errors: { first_name: failure(body, '') }, duplicate: true };
    const errors = fieldMessages(body?.fields);
    return { errors: Object.keys(errors).length ? errors : { first_name: failure(body, 'The patient could not be registered.') } };
  };

  return (
    <div>
      <Toaster />
      <Heading level={1}>Patients</Heading>
      <form onSubmit={search} noValidate aria-label="Search patients">
        <TextField label="First name" value={terms.first_name} onChange={(e) => set('first_name', e.target.value)} />
        <TextField label="Last name" value={terms.last_name} onChange={(e) => set('last_name', e.target.value)} error={message || undefined} />
        <TextField label="Date of birth" type="date" value={terms.birth_date} onChange={(e) => set('birth_date', e.target.value)} />
        <TextField label="Medical record number" value={terms.medical_record_number} onChange={(e) => set('medical_record_number', e.target.value)} />
        <Checkbox label="Include archived patients" checked={archived} onChange={(e) => setArchived(e.target.checked)} />
        <Button variant="primary" type="submit">Search</Button>
        {!adding && <Button onClick={() => setAdding(true)}>Add patient</Button>}
      </form>
      {adding && <PatientForm label="Add patient" submitLabel="Register" onSubmit={register} onCancel={() => setAdding(false)} />}
      {results === null ? (
        <p>Search to find a patient.</p>
      ) : (
        <DataTable
          caption="Patients"
          rowHeader="name"
          rowKey={(p) => p.id}
          rows={results}
          emptyTitle="No patients found"
          columns={[
            { key: 'name', header: 'Name', render: (p) => <Link to={p.id}>{`${p.first_name} ${p.last_name}`}</Link>, sortValue: (p) => `${p.last_name} ${p.first_name}` },
            { key: 'birth', header: 'Date of birth', render: (p) => p.birth_date, sortValue: (p) => p.birth_date },
            { key: 'mrn', header: 'Record number', render: (p) => p.medical_record_number ?? 'None', sortValue: (p) => p.medical_record_number ?? '' },
          ]}
        />
      )}
    </div>
  );
}
