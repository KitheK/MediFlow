import { useEffect, useMemo, useState } from 'react';
import { createApiClient } from 'api-client';
import api, { sessionApi } from '../../app/http';
import { getAccessToken } from '../../app/session';
import { AppointmentsScreen } from './AppointmentsScreen';

export default function AppointmentsPage() {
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

  if (hospitalId === undefined) return <p role="status">Loading appointments.</p>;
  if (hospitalId === null) return <p role="alert">Your account is not linked to a hospital, so there are no appointments to show.</p>;
  return <AppointmentsScreen client={client} hospitalId={hospitalId} />;
}
