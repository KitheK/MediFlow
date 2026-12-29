import { useEffect, useState } from 'react';
import type { createApiClient } from 'api-client';
import { Button, Checkbox, TextField } from 'ui/forms';
import { changedOnly, refusal, toValue, type MyContact } from './details';

type Client = ReturnType<typeof createApiClient>;

function ContactRow({ client, start, onSaved }: { client: Client; start: MyContact; onSaved: () => void }) {
  const [contact, setContact] = useState(start);
  const [phone, setPhone] = useState(start.phone ?? '');
  const [email, setEmail] = useState(start.email ?? '');
  const [emergency, setEmergency] = useState(start.emergency);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState(false);
  const [saving, setSaving] = useState(false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const changes = changedOnly(contact, { phone: toValue(phone), email: toValue(email), emergency });
    if (Object.keys(changes).length === 0) {
      setProblem(false);
      setMessage('Nothing to save.');
      return;
    }
    setSaving(true);
    try {
      const { data, error } = await client.PATCH('/my/contacts/{contact_id}', {
        params: { path: { contact_id: contact.id } },
        body: { version: contact.version, ...changes } as never,
      });
      if (data) {
        const saved = data as unknown as MyContact;
        setContact(saved);
        setProblem(false);
        setMessage(`Saved ${saved.name}.`);
      } else {
        setProblem(true);
        setMessage(refusal(error));
      }
    } catch {
      setProblem(true);
      setMessage("MediFlow couldn't be reached, so we can't tell if your change was saved. Check Recent changes below before trying again.");
    }
    setSaving(false);
    onSaved();
  };

  return (
    <form className="mf-details-card" onSubmit={save} aria-label={contact.name}>
      <h3>{contact.name} ({contact.relationship})</h3>
      <TextField label={`Phone for ${contact.name}`} value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} inputMode="tel" />
      <TextField label={`Email for ${contact.name}`} value={email} onChange={(e) => setEmail(e.target.value)} type="email" />
      <Checkbox label="Emergency contact" checked={emergency} onChange={(e) => setEmergency(e.target.checked)} />
      <Button type="submit" variant="primary" disabled={saving}>
        Save {contact.name}
      </Button>
      {message && (
        <p role={problem ? 'alert' : 'status'} className={problem ? 'mf-details-error' : 'mf-details-note'}>
          {message}
        </p>
      )}
    </form>
  );
}

export function ContactsSection({ client, onSaved }: { client: Client; onSaved: () => void }) {
  const [contacts, setContacts] = useState<MyContact[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    (async () => {
      const all: MyContact[] = [];
      let after: string | undefined;
      do {
        const { data } = await client.GET('/my/contacts', { params: { query: { after } } });
        if (!data) throw new Error('load failed');
        const page = data as unknown as { items: MyContact[]; next: string | null };
        all.push(...page.items);
        after = page.next ?? undefined;
      } while (after);
      if (current) setContacts(all);
    })().catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [client]);

  return (
    <section aria-labelledby="details-contacts">
      <h2 id="details-contacts">Your contacts</h2>
      {failed && <p role="alert" className="mf-details-error">We couldn't load your contacts. Please try again in a moment.</p>}
      {!failed && !contacts && <p role="status">Loading your contacts.</p>}
      {contacts && contacts.length === 0 && <p>No contacts are on file.</p>}
      {contacts?.map((entry) => <ContactRow key={entry.id} client={client} start={entry} onSaved={onSaved} />)}
    </section>
  );
}
