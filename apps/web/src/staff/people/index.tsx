import { useEffect, useMemo, useState } from 'react';
import { createApiClient } from 'api-client';
import api, { sessionApi } from '../../app/http';
import { useAuth } from '../../app/AuthContext';
import { getAccessToken } from '../../app/session';
import { PeopleScreen } from './PeopleScreen';

export default function PeoplePage() {
  const { user } = useAuth();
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

  if (hospitalId === undefined) return <p role="status">Loading staff and departments.</p>;
  if (hospitalId === null) return <p role="alert">Your account is not linked to a hospital, so there are no staff to show.</p>;
  return <PeopleScreen client={client} hospitalId={hospitalId} role={user?.role ?? ''} />;
}
