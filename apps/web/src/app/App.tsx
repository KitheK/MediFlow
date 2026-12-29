import React, { useState } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';

import { Audience } from './Audience';
import { AuthProvider } from './AuthContext';
import { StaffFrame } from './StaffFrame';
import { ProtectedRoute } from './ProtectedRoute';
import PatientFrame from '../patient/frame';
import { fullScreenPages, patientPages, routesFor, signedOutPages, staffPages } from './pages';
import { createManager, type SignInManager } from './oidc';
import { homeFor } from './permissions';
import { oldAddresses } from './menu';
import { useAuth } from './AuthContext';
import { Callback, SignIn } from './SignIn';

const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });

const Only = ({ kind, framed = false }: { kind: 'staff' | 'patient'; framed?: boolean }) => (
  <ProtectedRoute>
    <Audience kind={kind}>{framed ? <StaffFrame><Outlet /></StaffFrame> : <Outlet />}</Audience>
  </ProtectedRoute>
);

function Home() {
  const { user } = useAuth();
  return <Navigate to={homeFor(user?.role ?? '')} replace />;
}

function App({ manager }: { manager?: SignInManager }) {
  const [signIn] = useState(() => manager ?? createManager());
  const [queryClient] = useState(createQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider manager={signIn}>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<SignIn />} />
            <Route path="/auth/callback" element={<Callback />} />
            <Route element={<Only kind="staff" framed />}>
              {routesFor(staffPages)}
            </Route>
            <Route element={<Only kind="staff" />}>{routesFor(fullScreenPages)}</Route>
            <Route element={<Only kind="patient" />}>
              <Route element={<PatientFrame />}>{routesFor(patientPages)}</Route>
            </Route>
            {routesFor(signedOutPages)}
            {Object.entries(oldAddresses).map(([from, to]) => (
              <Route key={from} path={`${from}/*`} element={<Navigate to={to} replace />} />
            ))}
            <Route path="*" element={<ProtectedRoute><Home /></ProtectedRoute>} />
          </Routes>
        </BrowserRouter>
        <Toaster position="top-right" />
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
