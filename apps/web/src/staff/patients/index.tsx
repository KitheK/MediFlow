import { useEffect, useMemo, useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import { createApiClient } from 'api-client';
import api, { sessionApi } from '../../app/http';
import { getAccessToken } from '../../app/session';
import { PatientList } from './PatientList';
import { PatientPage } from './PatientPage';

export default function PatientsPage() {
  const [hospitalId, setHospitalId] = useState<string | null | undefined>(undefined);
  const client = useMemo(() => {
    const made = createApiClient(api.defaults.baseURL || window.location.origin);
    made.use({
      onRequest: ({ request }) => {
        const token = getAccessToken();
        if (token) request.headers.set('Authorization', `Bearer ${token}`);
        return request;
      },
    });
    return made;
  }, []);

  useEffect(() => {
    sessionApi
      .current()
      .then((session) => setHospitalId((session as { hospital_id?: string | null }).hospital_id ?? null))
      .catch(() => setHospitalId(null));
  }, []);

  if (hospitalId === undefined) return <p role="status">Loading patients.</p>;
  return (
    <Routes>
      <Route index element={<PatientList client={client} />} />
      <Route path=":id" element={<PatientPage client={client} hospitalId={hospitalId} />} />
    </Routes>
  );
}
