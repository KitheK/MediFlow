import { useMemo } from 'react';
import { createApiClient } from 'api-client';
import api from '../../app/http';
import { getAccessToken } from '../../app/session';
import { MatchesScreen } from './MatchesScreen';

export default function MatchesPage() {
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
  return <MatchesScreen client={client} />;
}
