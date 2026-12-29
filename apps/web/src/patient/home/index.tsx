import { useMemo } from 'react';
import { createApiClient } from 'api-client';
import api from '../../app/http';
import { useAuth } from '../../app/AuthContext';
import { getAccessToken } from '../../app/session';
import { HomeScreen } from './HomeScreen';

export default function HomePage() {
  const { user } = useAuth();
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
  return <HomeScreen client={client} firstName={user?.first_name ?? ''} />;
}
