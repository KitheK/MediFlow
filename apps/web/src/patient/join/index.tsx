import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, TextField } from 'ui/forms';
import api from '../../app/http';

const REFUSED = "That code and date of birth don't match. Check the card, or ask the ward or reception for a new one.";
const TOO_MANY = 'Too many tries. Wait a few minutes, then try again.';
const NO_PASSKEY = "We couldn't make your passkey. Check that this device has a screen lock, then try again.";
const OFFLINE = "We couldn't reach MediFlow. Check your connection, then try again.";

interface Start {
  passkey_token: string;
}

function takeCodeFromAddress() {
  const code = decodeURIComponent(window.location.hash.slice(1)).replace(/^code=/, '').trim();
  if (window.location.hash) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  return code;
}

function isoDate(day: string, month: string, year: string) {
  if (!/^\d{1,2}$/.test(day) || !/^\d{1,2}$/.test(month) || !/^\d{4}$/.test(year)) return null;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  const real = date.getUTCDate() === Number(day) && date.getUTCMonth() === Number(month) - 1;
  return real ? date.toISOString().slice(0, 10) : null;
}

async function makePasskey(token: string) {
  const challenge = new TextEncoder().encode(token);
  const userId = crypto.getRandomValues(new Uint8Array(16));
  await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: 'MediFlow', id: window.location.hostname },
      user: { id: userId, name: 'MediFlow patient', displayName: 'MediFlow patient' },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      timeout: 120000,
    },
  });
}

export default function JoinPage() {
  const [code, setCode] = useState('');
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [token, setToken] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const fromAddress = takeCodeFromAddress();
    if (fromAddress) setCode(fromAddress);
  }, []);

  async function passkeyFor(startToken: string) {
    setBusy(true);
    try {
      await makePasskey(startToken);
      setDone(true);
      setProblem(null);
    } catch {
      setProblem(NO_PASSKEY);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const birthDate = isoDate(day.trim(), month.trim(), year.trim());
    if (!code.trim() || !birthDate) {
      setProblem(REFUSED);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const { data } = await api.post<Start>('/api/sign-in-code/redeem', { code: code.trim(), birth_date: birthDate });
      setToken(data.passkey_token);
      setDay('');
      setMonth('');
      setYear('');
      setCode('');
      await passkeyFor(data.passkey_token);
    } catch (error) {
      const status = (error as { response?: { status?: number } }).response?.status;
      setProblem(status === 429 ? TOO_MANY : status === undefined ? OFFLINE : REFUSED);
      setBusy(false);
    }
  }

  if (done) {
    return (
      <main className="mx-auto flex max-w-md flex-col gap-6 p-6">
        <h1 className="text-3xl font-bold">Your sign-in is ready</h1>
        <p>Next time, sign in with your fingerprint, face or screen lock. No password is needed.</p>
        <Link to="/login" className="mf-button" data-variant="primary">Sign in</Link>
      </main>
    );
  }

  return (
    <main className="mx-auto flex max-w-md flex-col gap-6 p-6">
      <div>
        <h1 className="text-3xl font-bold">Set up your sign-in</h1>
        <p className="mt-2">Use the code on the card the hospital gave you.</p>
      </div>
      {problem && <p role="alert" className="font-bold">{problem}</p>}
      {token ? (
        <Button variant="primary" disabled={busy} onClick={() => passkeyFor(token)}>Try again</Button>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-6" noValidate>
          <TextField
            label="Your code"
            hint="8 letters and numbers"
            autoComplete="one-time-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-2 font-bold">Your date of birth</legend>
            <div className="flex gap-3">
              <TextField label="Day" inputMode="numeric" autoComplete="bday-day" value={day} onChange={(event) => setDay(event.target.value)} />
              <TextField label="Month" inputMode="numeric" autoComplete="bday-month" value={month} onChange={(event) => setMonth(event.target.value)} />
              <TextField label="Year" inputMode="numeric" autoComplete="bday-year" value={year} onChange={(event) => setYear(event.target.value)} />
            </div>
          </fieldset>
          <Button type="submit" variant="primary" disabled={busy}>Continue</Button>
        </form>
      )}
      <p>Lost your code? Ask the ward or reception for a new one.</p>
    </main>
  );
}
