import { useCallback, useEffect, useRef, useState } from 'react';
import type { createApiClient } from 'api-client';
import { Button, TextField } from 'ui/forms';
import { DataTable, Heading, StatusLabel } from 'ui/data';
import { ConfirmDialog, Toaster, notify } from 'ui/overlays';
import { allPages } from '../admissions/paging';
import { nextStep, procedureWords, statusKinds, statusWords, stepLabel, when, type Appointment } from './steps';

type Client = ReturnType<typeof createApiClient>;
type Props = { client: Client; hospitalId: string };
type Answering = { appointment: Appointment; mode: 'confirm' | 'decline' };
type Person = { first_name: string; last_name: string };

const failure = (error: unknown, fallback: string) => (error as { message?: string } | undefined)?.message ?? fallback;

export function AppointmentsScreen({ client, hospitalId }: Props) {
  const [waiting, setWaiting] = useState<Appointment[]>([]);
  const [others, setOthers] = useState<Appointment[]>([]);
  const [people, setPeople] = useState<Record<string, Person>>({});
  const [failed, setFailed] = useState(false);
  const [answering, setAnswering] = useState<Answering | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [askingToDecline, setAskingToDecline] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  const load = useCallback(async () => {
    let lists: [Appointment[] | undefined, Appointment[] | undefined];
    try {
      lists = await Promise.all([
        allPages<Appointment>(async (after) => (await client.GET('/hospitals/{hospital_id}/waiting-list', { params: { path: { hospital_id: hospitalId }, query: { after } } })).data as never),
        allPages<Appointment>(async (after) => (await client.GET('/appointments', { params: { query: { hospital_id: hospitalId, after } } })).data as never),
      ]);
    } catch {
      lists = [undefined, undefined];
    }
    if (!lists[0] || !lists[1]) {
      setFailed(true);
      return undefined;
    }
    setFailed(false);
    setWaiting(lists[0]);
    setOthers(lists[1].filter((a) => a.status !== 'requested'));
    const ids = [...new Set([...lists[0], ...lists[1]].map((a) => a.patient_id))];
    const entries = await Promise.all(
      ids.map(async (id) => {
        try {
          const { data } = await client.GET('/patients/{patient_id}', { params: { path: { patient_id: id } } });
          return [id, data as Person | undefined] as const;
        } catch {
          return [id, undefined] as const;
        }
      }),
    );
    setPeople(Object.fromEntries(entries.filter((entry): entry is readonly [string, Person] => entry[1] !== undefined)));
    return lists[0];
  }, [client, hospitalId]);

  useEffect(() => {
    void load();
  }, [load]);

  const personName = (id: string) => (people[id] ? `${people[id].first_name} ${people[id].last_name}` : 'Unknown patient');

  const open = (appointment: Appointment, mode: Answering['mode']) => {
    setAnswering({ appointment, mode });
    setText('');
    setError('');
  };

  const close = () => {
    setAnswering(null);
    setAskingToDecline(false);
    setText('');
    setError('');
  };

  const refreshAnswering = (fresh: Appointment[] | undefined) => {
    if (!fresh) return;
    setAnswering((current) => {
      const latest = current && fresh.find((a) => a.id === current.appointment.id);
      return current && latest ? { ...current, appointment: latest } : current;
    });
  };

  const guarded = async (work: () => Promise<void>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      await work();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const confirm = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!answering) return;
    if (!text.trim()) {
      setError('Say how the patient should prepare.');
      return;
    }
    const { appointment } = answering;
    await guarded(async () => {
    const { response, error: refusal } = await client.POST('/appointments/{appointment_id}/confirm', {
      params: { path: { appointment_id: appointment.id } },
      body: { version: appointment.version, how_to_prepare: text.trim() },
    });
    if (response.ok) {
      notify.success('Appointment confirmed.');
      close();
    } else setError(failure(refusal, 'The appointment could not be confirmed.'));
    refreshAnswering(await load());
    });
  };

  const askToDecline = (event: React.FormEvent) => {
    event.preventDefault();
    if (!text.trim()) {
      setError('Give a reason, because the patient will see it.');
      return;
    }
    setError('');
    setAskingToDecline(true);
  };

  const decline = async () => {
    if (!answering) return;
    const { appointment } = answering;
    setAskingToDecline(false);
    await guarded(async () => {
    const { response, error: refusal } = await client.POST('/appointments/{appointment_id}/decline', {
      params: { path: { appointment_id: appointment.id } },
      body: { version: appointment.version, reason: text.trim() },
    });
    if (response.ok) {
      notify.success('Request turned down.');
      close();
    } else setError(failure(refusal, 'The request could not be turned down.'));
    refreshAnswering(await load());
    });
  };

  const advance = async (appointment: Appointment) => {
    const step = nextStep(appointment.status);
    if (!step) return;
    await guarded(async () => {
    const path = { appointment_id: appointment.id };
    const body = { version: appointment.version };
    const { response, error: refusal } =
      step === 'arrived'
        ? await client.POST('/appointments/{appointment_id}/arrived', { params: { path }, body })
        : step === 'complete'
          ? await client.POST('/appointments/{appointment_id}/complete', { params: { path }, body })
          : await client.POST('/appointments/{appointment_id}/confirm-move', { params: { path }, body });
    if (response.ok) notify.success('Appointment updated.');
    else notify.error(failure(refusal, 'The appointment could not be changed.'));
    await load();
    });
  };

  if (failed) return <p role="alert">Appointments could not be loaded. Try again in a moment.</p>;

  const target = answering?.appointment;
  const label = target ? `${personName(target.patient_id)}, ${procedureWords[target.procedure_type] ?? target.procedure_type}, ${when(target.starts_at)}` : '';

  return (
    <div>
      <Toaster />
      <Heading level={1}>Appointments</Heading>

      <section aria-labelledby="waiting-heading">
        <Heading level={2} id="waiting-heading">Waiting list</Heading>
        <p>{`${waiting.length} ${waiting.length === 1 ? 'request is' : 'requests are'} waiting, the longest wait first.`}</p>
        <DataTable
          caption="Waiting list"
          rowHeader="patient"
          rowKey={(a) => a.id}
          rows={waiting}
          emptyTitle="No requests are waiting"
          columns={[
            { key: 'patient', header: 'Patient', render: (a) => personName(a.patient_id), sortValue: (a) => personName(a.patient_id) },
            { key: 'procedure', header: 'Procedure', render: (a) => procedureWords[a.procedure_type] ?? a.procedure_type, sortValue: (a) => a.procedure_type },
            { key: 'time', header: 'Asked for', render: (a) => when(a.starts_at), sortValue: (a) => a.starts_at },
            {
              key: 'action',
              header: 'Answer',
              render: (a: Appointment) => (
                <>
                  <Button disabled={busy} onClick={() => open(a, 'confirm')}>{`Confirm ${personName(a.patient_id)}`}</Button>
                  <Button disabled={busy} onClick={() => open(a, 'decline')}>{`Turn down ${personName(a.patient_id)}`}</Button>
                </>
              ),
            },
          ]}
        />
        {answering?.mode === 'confirm' && (
          <form onSubmit={confirm} noValidate aria-label="Confirm request">
            <p>{label}</p>
            <TextField label="How to prepare" value={text} onChange={(e) => setText(e.target.value)} error={error || undefined} />
            <Button variant="primary" type="submit" disabled={busy}>Send confirmation</Button>
            <Button onClick={close}>Cancel</Button>
          </form>
        )}
        {answering?.mode === 'decline' && (
          <form onSubmit={askToDecline} noValidate aria-label="Turn down request">
            <p>{label}</p>
            <TextField label="Reason" value={text} onChange={(e) => setText(e.target.value)} error={error || undefined} />
            <Button variant="primary" type="submit" disabled={busy}>Turn down request</Button>
            <Button onClick={close}>Keep request</Button>
          </form>
        )}
      </section>

      <section aria-labelledby="others-heading">
        <Heading level={2} id="others-heading">Other appointments</Heading>
        <DataTable
          caption="Other appointments"
          rowHeader="patient"
          rowKey={(a) => a.id}
          rows={others}
          emptyTitle="No other appointments"
          columns={[
            { key: 'patient', header: 'Patient', render: (a) => personName(a.patient_id), sortValue: (a) => personName(a.patient_id) },
            { key: 'procedure', header: 'Procedure', render: (a) => procedureWords[a.procedure_type] ?? a.procedure_type, sortValue: (a) => a.procedure_type },
            {
              key: 'time',
              header: 'Time',
              render: (a) => (a.status === 'moved' && a.proposed_starts_at ? `${when(a.starts_at)}, move to ${when(a.proposed_starts_at)}` : when(a.starts_at)),
              sortValue: (a) => a.starts_at,
            },
            { key: 'status', header: 'Status', render: (a) => <StatusLabel kind={statusKinds[a.status]}>{statusWords[a.status]}</StatusLabel>, sortValue: (a) => a.status },
            {
              key: 'action',
              header: 'Action',
              render: (a: Appointment) => {
                const step = nextStep(a.status);
                return step ? <Button disabled={busy} onClick={() => advance(a)}>{`${stepLabel[step]}: ${personName(a.patient_id)}`}</Button> : '';
              },
            },
          ]}
        />
      </section>

      <ConfirmDialog
        open={askingToDecline}
        title="Turn down this request?"
        description={target ? `${label}. The patient will see this reason: ${text.trim()}` : ''}
        confirmLabel="Turn down"
        cancelLabel="Keep request"
        danger
        onConfirm={decline}
        onCancel={() => setAskingToDecline(false)}
      />
    </div>
  );
}
