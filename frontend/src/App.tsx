import React, { useState } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';

import { AuthProvider } from './contexts/AuthContext';
import { Layout } from './components/Layout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { RoleOnly } from './components/RoleOnly';
import { Analytics } from './pages/Analytics';
import { SampleAppointments } from './pages/SampleAppointments';
import { SampleDoctors } from './pages/SampleDoctors';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { Patients } from './pages/Patients';
import { Resources } from './pages/Resources';
import { Settings } from './pages/Settings';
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

// Everything inside this needs a signed-in user and shares the menu.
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
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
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
            </Route>
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster position="top-right" />
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
