import { useEffect, useMemo, useState } from 'react';
import { createApiClient } from 'api-client';
import api, { sessionApi } from '../../app/http';
import { getAccessToken } from '../../app/session';
import { ClinicCodeScreen } from './ClinicCodeScreen';

export default function ClinicCodePage() {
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

  if (hospitalId === undefined) return <p role="status">Loading.</p>;
  if (hospitalId === null) return <p role="alert">Your account is not linked to a hospital, so there is no clinic code to show.</p>;
  return <ClinicCodeScreen client={client} hospitalId={hospitalId} />;
}
