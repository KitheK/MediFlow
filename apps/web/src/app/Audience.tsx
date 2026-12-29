import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { homeFor } from './permissions';

export function Audience({ kind, children }: { kind: 'staff' | 'patient'; children: ReactNode }) {
  const { user } = useAuth();
  const role = user?.role ?? '';

  if ((role === 'patient') !== (kind === 'patient')) {
    return <Navigate to={homeFor(role)} replace />;
  }

  return <>{children}</>;
}
