import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Heading } from 'ui/data';
import { Button, TextField } from 'ui/forms';
import { CameraScanner } from './CameraScanner';
import { CareView } from './CareView';
import { confirmScan, scanCode, type Scan } from './scan';

type Step =
  | { name: 'ready' }
  | { name: 'confirm'; scan: Scan }
  | { name: 'view'; scan: Scan };

export default function ScanPage() {
  const [step, setStep] = useState<Step>({ name: 'ready' });
  const [code, setCode] = useState('');
  const [camera, setCamera] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const current = useRef('');

  const reset = useCallback(() => {
    current.current = '';
    setStep({ name: 'ready' });
    setCode('');
    setError('');
  }, []);

  const submit = useCallback(async (value: string) => {
    if (!value.trim() || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const scan = await scanCode(value);
      setCamera(false);
      current.current = scan.scan_id;
      setStep({ name: 'confirm', scan });
    } catch {
      setError('This could not be opened.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);

  const onCameraCode = useCallback((value: string) => void submit(value), [submit]);

  const expiresAt = step.name === 'confirm' ? step.scan.expires_at : '';
  useEffect(() => {
    if (!expiresAt) return;
    const wait = new Date(expiresAt).getTime() - Date.now();
    if (Number.isNaN(wait)) return;
    const timer = setTimeout(reset, Math.max(wait, 0));
    return () => clearTimeout(timer);
  }, [expiresAt, reset]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit(code);
  };

  const confirm = async (scan: Scan) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await confirmScan(scan.scan_id);
      if (current.current !== scan.scan_id) return;
      setStep({ name: 'view', scan });
    } catch {
      if (current.current !== scan.scan_id) return;
      setError('This could not be opened.');
      setCode('');
      setStep({ name: 'ready' });
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  if (step.name === 'view') {
    return <CareView name={step.scan.display_name} onClose={reset} />;
  }

  if (step.name === 'confirm') {
    const { scan } = step;
    return (
      <section aria-labelledby="confirm-title" className="card">
        <Heading level={2} id="confirm-title">Is this the person in front of you?</Heading>
        <dl>
          <dt>Name</dt>
          <dd>{scan.display_name}</dd>
          <dt>Date of birth</dt>
          <dd>{scan.date_of_birth}</dd>
        </dl>
        <p>Nothing else is shown until you confirm. The scan ends after two minutes.</p>
        {error && <p role="alert">{error}</p>}
        <Button variant="primary" disabled={busy} onClick={() => void confirm(scan)}>
          Yes, this is the patient
        </Button>
        <Button disabled={busy} onClick={reset}>No, cancel</Button>
      </section>
    );
  }

  return (
    <section aria-labelledby="scan-title" className="card">
      <Heading level={1} id="scan-title">Scan a Care Pass</Heading>
      <form onSubmit={onSubmit}>
        <TextField
          label="Care Pass code"
          hint="Point a hand scanner at the code, or type it, then press Enter."
          value={code}
          autoComplete="off"
          onChange={(event) => setCode(event.target.value)}
        />
        <Button type="submit" variant="primary" disabled={busy}>Check the code</Button>
      </form>
      <Button onClick={() => setCamera((on) => !on)}>{camera ? 'Stop the camera' : 'Use the camera'}</Button>
      {camera && <CameraScanner onCode={onCameraCode} />}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
