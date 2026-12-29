import { useState, type FormEvent } from 'react';
import { Button, Checkbox, TextField } from 'ui/forms';
import { Heading } from 'ui/data';

export type Person = { first_name: string; last_name: string; username: string; email: string; role: string };
type Props = { person: Person; changePassword: (current: string, next: string) => Promise<void> };

export const minimumPasswordLength = 8;

export function passwordProblem(current: string, next: string, again: string) {
  if (!current) return 'Enter your current password.';
  if (next.length < minimumPasswordLength) return `The new password must be at least ${minimumPasswordLength} characters.`;
  if (next !== again) return 'The two new passwords do not match.';
  return null;
}

const empty = { current: '', next: '', again: '' };

export function SettingsScreen({ person, changePassword }: Props) {
  const [form, setForm] = useState(empty);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [sending, setSending] = useState(false);
  const type = visible ? 'text' : 'password';
  const set = (key: keyof typeof empty) => (event: { target: { value: string } }) => {
    setForm({ ...form, [key]: event.target.value });
    setDone(false);
  };
  const name = [person.first_name, person.last_name].filter(Boolean).join(' ');
  const details: [string, string][] = [
    ['Name', name],
    ['Username', person.username],
    ['Email', person.email],
    ['Role', person.role],
  ];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setDone(false);
    const problem = passwordProblem(form.current, form.next, form.again);
    if (problem) {
      setError(problem);
      return;
    }
    setError('');
    setSending(true);
    try {
      await changePassword(form.current, form.next);
      setForm(empty);
      setDone(true);
    } catch (failure) {
      setError((failure as Error).message || 'The password could not be changed.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 24, maxWidth: 560 }}>
      <Heading level={1}>Settings</Heading>
      <section aria-labelledby="account-heading" style={{ display: 'grid', gap: 8 }}>
        <Heading level={2} id="account-heading">Your account</Heading>
        <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 16px', margin: 0 }}>
          {details.filter(([, value]) => value).map(([label, value]) => (
            <div key={label} style={{ display: 'contents' }}>
              <dt>{label}</dt>
              <dd style={{ margin: 0 }}>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section aria-labelledby="password-heading">
        <Heading level={2} id="password-heading">Change password</Heading>
        <form onSubmit={submit} style={{ display: 'grid', gap: 12, marginTop: 12 }}>
          <TextField label="Current password" type={type} autoComplete="current-password" value={form.current} onChange={set('current')} />
          <TextField label="New password" type={type} autoComplete="new-password" hint={`At least ${minimumPasswordLength} characters.`} value={form.next} onChange={set('next')} />
          <TextField label="Confirm new password" type={type} autoComplete="new-password" value={form.again} onChange={set('again')} />
          <Checkbox label="Show passwords" checked={visible} onChange={(event) => setVisible(event.target.checked)} />
          {error && <p role="alert">{error}</p>}
          {done && <p role="status">Password changed.</p>}
          <div>
            <Button type="submit" variant="primary" disabled={sending}>Change password</Button>
          </div>
        </form>
      </section>
    </div>
  );
}
