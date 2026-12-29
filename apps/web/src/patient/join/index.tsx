import { useMemo } from 'react';
import { createApiClient } from 'api-client';
import api from '../../app/http';
import { JoinScreen } from './JoinScreen';

export default function JoinPage() {
  const client = useMemo(() => createApiClient(api.defaults.baseURL || window.location.origin), []);
  return <JoinScreen client={client} />;
}
