import { useCallback, useEffect, useState } from 'react';
import type { createApiClient } from 'api-client';
import { Button, SelectField, TextField } from 'ui/forms';
import { DataTable, Heading, StatusLabel } from 'ui/data';
import { ConfirmDialog, Toaster, notify } from 'ui/overlays';
import { allPages } from './paging';
import { dispositions, lengthOfStay, type Disposition } from './stay';

type Client = ReturnType<typeof createApiClient>;
type Props = { client: Client; hospitalId: string; now?: () => Date };

type Bed = { id: string; version: number; bed_number: string; status: 'available' | 'occupied' | 'maintenance' };
type Stay = { id: string; version: number; patient_id: string; bed_id: string; admitted_at: string };
type Person = { first_name: string; last_name: string; medical_record_number: string };
type Found = { id: string; first_name: string; last_name: string; medical_record_number: string };

const bedKind = { available: 'done', occupied: 'waiting', maintenance: 'attention' } as const;
const bedWord = { available: 'Free', occupied: 'Taken', maintenance: 'Maintenance' } as const;

export function AdmissionsScreen({ client, hospitalId, now = () => new Date() }: Props) {
  const path = { hospital_id: hospitalId };
  const [beds, setBeds] = useState<Bed[]>([]);
  const [stays, setStays] = useState<Stay[]>([]);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [patientId, setPatientId] = useState('');
  const [bedId, setBedId] = useState('');
  const [formError, setFormError] = useState('');
  const [disposition, setDisposition] = useState<Disposition>('home');
  const [people, setPeople] = useState<Record<string, Person>>({});
  const [leaving, setLeaving] = useState<Stay | null>(null);

  const load = useCallback(async () => {
    const [bedItems, stayItems] = await Promise.all([
      allPages<Bed>(async (after) => (await client.GET('/hospitals/{hospital_id}/beds', { params: { path: { hospital_id: hospitalId }, query: { after } } })).data as never),
      allPages<Stay>(async (after) => (await client.GET('/hospitals/{hospital_id}/admissions', { params: { path: { hospital_id: hospitalId }, query: { open: true, after } } })).data as never),
    ]);
    if (!bedItems || !stayItems) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setBeds(bedItems);
    setStays(stayItems);
    const entries = await Promise.all(
      [...new Set(stayItems.map((stay) => stay.patient_id))].map(async (id) => {
        const { data } = await client.GET('/patients/{patient_id}', { params: { path: { patient_id: id } } });
        return [id, data as Person | undefined] as const;
      }),
    );
    setPeople(Object.fromEntries(entries.filter((entry): entry is readonly [string, Person] => entry[1] !== undefined)));
  }, [client, hospitalId]);

  useEffect(() => {
    void load();
  }, [load]);

  const freeBeds = beds.filter((bed) => bed.status === 'available');
  const bedName = (id: string) => beds.find((bed) => bed.id === id)?.bed_number ?? 'Unknown bed';

  const personName = (id: string) => {
    const person = people[id];
    return person ? `${person.last_name}, ${person.first_name} (${person.medical_record_number})` : 'Unknown patient';
  };

  const findPatients = async () => {
    const items = await allPages<Found>(async (after) =>
      (await client.POST('/patients/search', { params: { query: { after } }, body: { last_name: search.trim(), include_archived: false } })).data as never,
    );
    setFound(items ?? []);
    setPatientId('');
  };

  const admit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!patientId || !freeBeds.some((bed) => bed.id === bedId)) {
      setFormError('Choose a patient and a free bed.');
      return;
    }
    const { response, error } = await client.POST('/hospitals/{hospital_id}/admissions', {
      params: { path },
      body: { patient_id: patientId, bed_id: bedId },
    });
    if (response.ok) {
      setFormError('');
      setPatientId('');
      setBedId('');
      setFound(null);
      notify.success('Patient admitted.');
    } else {
      const message = (error as { message?: string } | undefined)?.message;
      setFormError(message ?? 'The patient could not be admitted.');
    }
    await load();
  };

  const discharge = async () => {
    if (!leaving) return;
    const stay = leaving;
    setLeaving(null);
    const { response, error } = await client.POST('/hospitals/{hospital_id}/admissions/{admission_id}/discharge', {
      params: { path: { hospital_id: hospitalId, admission_id: stay.id } },
      body: { version: stay.version, discharged_at: now().toISOString(), discharge_disposition: disposition },
    });
    if (response.ok) {
      notify.success('Patient discharged.');
      setDisposition('home');
    }
    else notify.error((error as { message?: string } | undefined)?.message ?? 'The patient could not be discharged.');
    await load();
  };

  if (failed) return <p role="alert">Admissions could not be loaded. Try again in a moment.</p>;

  return (
    <div>
      <Toaster />
      <Heading level={1}>Admissions</Heading>

      <section aria-labelledby="admit-heading">
        <Heading level={2} id="admit-heading">Admit a patient</Heading>
        <form onSubmit={admit} noValidate>
          <TextField label="Patient's last name" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Button onClick={findPatients} disabled={!search.trim()}>Find patient</Button>
          {found && (
            <SelectField
              label="Patient"
              placeholder="Choose a patient"
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
              options={found.map((p) => ({ value: p.id, label: `${p.last_name}, ${p.first_name} (${p.medical_record_number})` }))}
              hint={found.length === 0 ? 'Nobody found.' : undefined}
            />
          )}
          <SelectField
            label="Bed"
            placeholder="Choose a free bed"
            value={bedId}
            onChange={(e) => setBedId(e.target.value)}
            options={freeBeds.map((bed) => ({ value: bed.id, label: bed.bed_number }))}
            error={formError || undefined}
          />
          <Button variant="primary" type="submit">Admit</Button>
        </form>
      </section>

      <section aria-labelledby="beds-heading">
        <Heading level={2} id="beds-heading">Beds</Heading>
        <DataTable
          caption="Beds"
          rowHeader="bed"
          rowKey={(bed) => bed.id}
          rows={beds}
          emptyTitle="No beds"
          columns={[
            { key: 'bed', header: 'Bed', render: (bed) => bed.bed_number, sortValue: (bed) => bed.bed_number },
            { key: 'status', header: 'Status', render: (bed) => <StatusLabel kind={bedKind[bed.status]}>{bedWord[bed.status]}</StatusLabel> },
          ]}
        />
      </section>

      <section aria-labelledby="stays-heading">
        <Heading level={2} id="stays-heading">Current stays</Heading>
        <SelectField
          label="Reason for leaving"
          value={disposition}
          onChange={(e) => setDisposition(e.target.value as Disposition)}
          options={dispositions}
        />
        <DataTable
          caption="Current stays"
          rowHeader="patient"
          rowKey={(stay) => stay.id}
          rows={stays}
          emptyTitle="Nobody is admitted"
          columns={[
            { key: 'patient', header: 'Patient', render: (stay) => personName(stay.patient_id), sortValue: (stay) => personName(stay.patient_id) },
            { key: 'bed', header: 'Bed', render: (stay) => bedName(stay.bed_id), sortValue: (stay) => bedName(stay.bed_id) },
            { key: 'since', header: 'Stay so far', render: (stay) => lengthOfStay(stay.admitted_at, now()), sortValue: (stay) => stay.admitted_at },
            {
              key: 'action',
              header: 'Action',
              render: (stay) => (
                <Button onClick={() => setLeaving(stay)}>{`Discharge from bed ${bedName(stay.bed_id)}`}</Button>
              ),
            },
          ]}
        />
      </section>

      <ConfirmDialog
        open={leaving !== null}
        title="Discharge this patient?"
        description={
          leaving
            ? `${personName(leaving.patient_id)} in bed ${bedName(leaving.bed_id)} will be freed. Length of stay: ${lengthOfStay(leaving.admitted_at, now())}. Reason: ${dispositions.find((d) => d.value === disposition)?.label}.`
            : ''
        }
        confirmLabel="Discharge"
        cancelLabel="Keep admitted"
        danger
        onConfirm={discharge}
        onCancel={() => setLeaving(null)}
      />
    </div>
  );
}
