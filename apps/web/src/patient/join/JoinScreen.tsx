import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { createApiClient } from 'api-client';
import { Button, TextField } from 'ui/forms';
import { makePasskey, type MadePasskey, type PasskeyStart } from './passkey';

const REFUSED = "That code and date of birth don't match. Check the card, or ask the ward or reception for a new one.";
const TOO_MANY = 'Too many tries. Wait a few minutes, then try again.';
const NO_PASSKEY = "We couldn't make your passkey. Check that this device has a screen lock, then try again.";
const NOT_SAVED = "We couldn't save your passkey. Try again. If it keeps failing, ask the ward or reception for a new card.";
const OFFLINE = "We couldn't reach MediFlow. Check your connection, then try again.";

type Client = ReturnType<typeof createApiClient>;

async function answered(send: () => Promise<{ response: Response }>) {
  try {
    return (await send()).response.status;
  } catch {
    return undefined;
  }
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

export function JoinScreen({ client }: { client: Client }) {
  const [code, setCode] = useState('');
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [start, setStart] = useState<PasskeyStart | null>(null);
  const [made, setMade] = useState<MadePasskey | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const fromAddress = takeCodeFromAddress();
    if (fromAddress) setCode(fromAddress);
  }, []);

  async function finish(from: PasskeyStart, already: MadePasskey | null) {
    setBusy(true);
    setProblem(null);
    let passkey = already;
    try {
      passkey ??= await makePasskey(from);
    } catch {
      setProblem(NO_PASSKEY);
      setBusy(false);
      return;
    }
    const body = passkey;
    const status = await answered(() => client.POST('/passkeys', { body }));
    setBusy(false);
    if (status !== undefined && status < 300) {
      setDone(true);
      return;
    }
    setMade(status === undefined || status === 429 ? passkey : null);
    setProblem(status === 429 ? TOO_MANY : status === undefined ? OFFLINE : NOT_SAVED);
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
    let begun: PasskeyStart | undefined;
    const status = await answered(async () => {
      const answer = await client.POST('/sign-in-code/redeem', { body: { code: code.trim(), birth_date: birthDate } });
      begun = answer.data;
      return answer;
    });
    if (!begun) {
      setProblem(status === 429 ? TOO_MANY : status === undefined ? OFFLINE : REFUSED);
      setBusy(false);
      return;
    }
    setStart(begun);
    setDay('');
    setMonth('');
    setYear('');
    setCode('');
    await finish(begun, null);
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
      {start ? (
        <Button variant="primary" disabled={busy} onClick={() => finish(start, made)}>Try again</Button>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-6" noValidate>
          <TextField
            label="Your code"
            hint="Printed under the QR code on your card"
            autoComplete="one-time-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className="mb-2 font-bold">Your date of birth</legend>
            <div className="grid grid-cols-3 gap-3 [&_*]:min-w-0 [&_input]:w-full">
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
