import React, { useState } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';

import { Audience } from './Audience';
import { AuthProvider } from './AuthContext';
import { Layout } from '../old/components/Layout';
import { ProtectedRoute } from './ProtectedRoute';
import { RoleOnly } from './RoleOnly';
import { Analytics } from '../old/pages/Analytics';
import { SampleAppointments } from '../old/pages/SampleAppointments';
import { SampleDoctors } from '../old/pages/SampleDoctors';
import { Dashboard } from '../old/pages/Dashboard';
import { Patients } from '../old/pages/Patients';
import { Resources } from '../old/pages/Resources';
import { Settings } from '../old/pages/Settings';
import PatientFrame from '../patient/frame';
import { fullScreenPages, patientPages, routesFor, signedOutPages, staffPages } from './pages';
import { createManager, type SignInManager } from './oidc';
import { canOpenPatients } from './permissions';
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
    <Audience kind={kind}>{framed ? <Layout><Outlet /></Layout> : <Outlet />}</Audience>
  </ProtectedRoute>
);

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
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/patients" element={<RoleOnly allowed={canOpenPatients}><Patients /></RoleOnly>} />
              <Route path="/appointments" element={<SampleAppointments />} />
              <Route path="/doctors" element={<SampleDoctors />} />
              <Route path="/analytics" element={<Analytics />} />
              <Route path="/resources" element={<Resources />} />
              <Route path="/settings" element={<Settings />} />
              {routesFor(staffPages)}
            </Route>
            <Route element={<Only kind="staff" />}>{routesFor(fullScreenPages)}</Route>
            <Route element={<Only kind="patient" />}>
              <Route element={<PatientFrame />}>{routesFor(patientPages)}</Route>
            </Route>
            {routesFor(signedOutPages)}
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster position="top-right" />
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
