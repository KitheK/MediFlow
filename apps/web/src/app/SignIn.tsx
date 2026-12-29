import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Button } from 'ui/forms';
import { useAuth } from './AuthContext';
import { homeFor, isSafeAddress } from './permissions';

export function SignIn() {
  const { user, login } = useAuth();
  const { state } = useLocation();
  const [failed, setFailed] = useState(false);

  if (user) {
    return <Navigate to={homeFor(user.role)} replace />;
  }

  const start = () => {
    setFailed(false);
    login(isSafeAddress(state?.returnTo) ? state.returnTo : undefined).catch(() => setFailed(true));
  };

  return (
    <main className="mx-auto flex max-w-xl flex-col items-start gap-4 p-6 text-lg">
      <h1 className="text-3xl font-bold">Sign in to MediFlow</h1>
      <p>Every patient in MediFlow is made up. This is a practice system, not a real health service.</p>
      <p>
        You sign in with a passkey. On a computer your browser may show a QR code. Scan it with your own phone only
        if you have just seen it on your own screen.
      </p>
      {failed && <p role="alert">Sign-in could not start. Try again in a moment.</p>}
      <Button variant="primary" onClick={start}>Sign in</Button>
    </main>
  );
}

export function Callback() {
  const { completeSignIn } = useAuth();
  const [returnTo, setReturnTo] = useState<string | null | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    completeSignIn().then(setReturnTo, () => setFailed(true));
  }, [completeSignIn]);

  if (failed) {
    return (
      <main className="mx-auto flex max-w-xl flex-col items-start gap-4 p-6 text-lg">
        <p role="alert">Sign-in did not finish.</p>
        <Link to="/login">Try again</Link>
      </main>
    );
  }
  if (returnTo === undefined) {
    return <main className="mx-auto flex max-w-xl flex-col items-start gap-4 p-6 text-lg"><p role="status">Signing you in…</p></main>;
  }
  return <Navigate to={returnTo ?? '/'} replace />;
}
