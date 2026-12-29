import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { createApiClient } from 'api-client';
import api from '../../app/http';
import { getAccessToken } from '../../app/session';
import { InviteScreen } from './InviteScreen';

export default function InvitePage() {
  const [params] = useSearchParams();
  const patientId = params.get('patient');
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

  if (!patientId) return <p role="alert">Open this page from a patient, so the card is made for that patient.</p>;
  return <InviteScreen key={patientId} client={client} patientId={patientId} />;
}
