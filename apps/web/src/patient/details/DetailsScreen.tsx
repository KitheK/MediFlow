import { useCallback, useEffect, useState } from 'react';
import type { createApiClient } from 'api-client';
import { Button, TextField } from 'ui/forms';
import { ContactsSection } from './ContactsSection';
import { HistoryList } from '../record/HistoryList';
import { birthDay, changedOnly, refusal, toValue, type MyDetails } from './details';
import '../record/record.css';

type Client = ReturnType<typeof createApiClient>;

export function DetailsScreen({ client }: { client: Client }) {
  const [mine, setMine] = useState<MyDetails | null>(null);
  const [failed, setFailed] = useState(false);
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState(false);
  const [saving, setSaving] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);

  const show = (details: MyDetails) => {
    setMine(details);
    setPhone(details.phone ?? '');
    setEmail(details.email ?? '');
    setAddress(details.address ?? '');
  };

  const load = useCallback(async () => {
    try {
      const patient = await client.GET('/my/patient');
      if (!patient.data) throw new Error('load failed');
      show(patient.data as unknown as MyDetails);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!mine) return;
    const changes = changedOnly(mine, { phone: toValue(phone), email: toValue(email), address: toValue(address) });
    if (Object.keys(changes).length === 0) {
      setProblem(false);
      setMessage('Nothing to save.');
      return;
    }
    setSaving(true);
    let result;
    try {
      result = await client.PATCH('/my/patient', { body: { version: mine.version, ...changes } as never });
    } catch {
      setSaving(false);
      setProblem(true);
      setMessage("MediFlow couldn't be reached, so we can't tell if your change was saved. Check your connection and look at Recent changes below before trying again.");
      setHistoryKey((key) => key + 1);
      return;
    }
    const { data, error } = result;
    setSaving(false);
    if (data) {
      show(data as unknown as MyDetails);
      setProblem(false);
      setMessage('Saved.');
      setHistoryKey((key) => key + 1);
    } else {
      setProblem(true);
      setMessage(refusal(error));
    }
  };

  return (
    <div className="mf-details">
      <h1>My details</h1>
      {failed && <p role="alert" className="mf-details-error">We couldn't load your details. Please try again in a moment.</p>}
      {!failed && !mine && <p role="status">Loading your details.</p>}
      {mine && (
        <>
          <section aria-labelledby="details-fixed" className="mf-details-card">
            <h2 id="details-fixed">Who you are</h2>
            <dl>
              <div><dt>Name</dt><dd>{mine.first_name} {mine.last_name}</dd></div>
              {mine.sex && <div><dt>Sex</dt><dd>{mine.sex}</dd></div>}
              <div><dt>Date of birth</dt><dd>{birthDay(mine.birth_date)}</dd></div>
              <div><dt>Insurance provider</dt><dd>{mine.insurance_provider ?? 'None on file'}</dd></div>
              <div><dt>Insurance number</dt><dd>{mine.insurance_number ?? 'None on file'}</dd></div>
            </dl>
            <p className="mf-details-note">
              You can't change these here. To correct your name, date of birth or insurance, show your papers at the hospital's reception desk and the staff will change them for you.
            </p>
          </section>
          <form className="mf-details-card" onSubmit={save} aria-labelledby="details-contact">
            <h2 id="details-contact">How to reach you</h2>
            <TextField label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} inputMode="tel" />
            <TextField label="Email" value={email} onChange={(e) => setEmail(e.target.value)} type="email" />
            <TextField label="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
            <Button type="submit" variant="primary" disabled={saving}>
              Save my details
            </Button>
            {message && (
              <p role={problem ? 'alert' : 'status'} className={problem ? 'mf-details-error' : 'mf-details-note'}>
                {message}
              </p>
            )}
          </form>
          <ContactsSection client={client} onSaved={() => setHistoryKey((key) => key + 1)} />
          <HistoryList client={client} reloadKey={historyKey} heading="Recent changes and views" />
        </>
      )}
    </div>
  );
}
