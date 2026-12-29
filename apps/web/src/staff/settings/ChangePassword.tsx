import { useState, type FormEvent } from 'react';
import { Button, TextField } from 'ui/forms';
import { Heading } from 'ui/data';
import { authApi } from '../../app/http';

const empty = { current: '', next: '', confirm: '' };

function problemWith({ current, next, confirm }: typeof empty) {
  if (!current) return 'Enter your current password.';
  if (next.length < 8) return 'The new password must be at least 8 characters long.';
  if (next !== confirm) return 'The new passwords do not match.';
  return null;
}

function refusalText(error: unknown) {
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
  return typeof detail === 'string' && detail ? detail : 'The password could not be changed.';
}

export function ChangePassword() {
  const [values, setValues] = useState(empty);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [sending, setSending] = useState(false);

  const set = (key: keyof typeof empty) => (event: { target: { value: string } }) =>
    setValues({ ...values, [key]: event.target.value });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setDone(false);
    const found = problemWith(values);
    setProblem(found);
    if (found) return;
    setSending(true);
    try {
      await authApi.changePassword(values.current, values.next);
      setValues(empty);
      setDone(true);
    } catch (error) {
      setProblem(refusalText(error));
    } finally {
      setSending(false);
    }
  }

  return (
    <section aria-labelledby="password-heading" style={{ display: 'grid', gap: 8 }}>
      <Heading level={2} id="password-heading">Change password</Heading>
      <form onSubmit={submit} style={{ display: 'grid', gap: 12 }}>
        <TextField label="Current password" type="password" autoComplete="current-password" value={values.current} onChange={set('current')} />
        <TextField label="New password" type="password" autoComplete="new-password" hint="At least 8 characters." value={values.next} onChange={set('next')} />
        <TextField label="Confirm new password" type="password" autoComplete="new-password" value={values.confirm} onChange={set('confirm')} />
        {problem && <p role="alert">{problem}</p>}
        {done && <p role="status">Password changed.</p>}
        <div>
          <Button type="submit" variant="primary" disabled={sending}>Change password</Button>
        </div>
      </form>
    </section>
  );
}
