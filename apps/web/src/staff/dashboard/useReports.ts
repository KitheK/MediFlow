import { useEffect, useMemo, useState } from 'react';
import { createApiClient } from 'api-client';
import api, { sessionApi } from '../../app/http';
import { getAccessToken } from '../../app/session';

export type Client = ReturnType<typeof createApiClient>;

export function useReportClient(): Client {
  return useMemo(() => {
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
}

export function useHospitalId(): string | null | undefined {
  const [hospitalId, setHospitalId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    sessionApi
      .current()
      .then((session) => setHospitalId((session as { hospital_id?: string | null }).hospital_id ?? null))
      .catch(() => setHospitalId(null));
  }, []);
  return hospitalId;
}
