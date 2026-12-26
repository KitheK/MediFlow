import React, { useState } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';

import { AuthProvider } from './AuthContext';
import { Layout } from '../old/components/Layout';
import { ProtectedRoute } from './ProtectedRoute';
import { RoleOnly } from './RoleOnly';
import { Analytics } from '../old/pages/Analytics';
import { SampleAppointments } from '../old/pages/SampleAppointments';
import { SampleDoctors } from '../old/pages/SampleDoctors';
import { Dashboard } from '../old/pages/Dashboard';
import { Login } from '../old/pages/Login';
import { Patients } from '../old/pages/Patients';
import { Resources } from '../old/pages/Resources';
import { Settings } from '../old/pages/Settings';
import PatientFrame from '../patient/frame';
import { fullScreenPages, patientPages, routesFor, signedOutPages, staffPages } from './pages';
import { canOpenPatients } from './permissions';

const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });

const SignedInPages: React.FC = () => (
  <ProtectedRoute>
    <Layout>
      <Outlet />
    </Layout>
  </ProtectedRoute>
);

function App() {
  const [queryClient] = useState(createQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route element={<SignedInPages />}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/patients" element={<RoleOnly allowed={canOpenPatients}><Patients /></RoleOnly>} />
              <Route path="/appointments" element={<SampleAppointments />} />
              <Route path="/doctors" element={<SampleDoctors />} />
              <Route path="/analytics" element={<Analytics />} />
              <Route path="/resources" element={<Resources />} />
              <Route path="/settings" element={<Settings />} />
              {routesFor(staffPages)}
            </Route>
            <Route element={<ProtectedRoute><Outlet /></ProtectedRoute>}>
              {routesFor(fullScreenPages)}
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
