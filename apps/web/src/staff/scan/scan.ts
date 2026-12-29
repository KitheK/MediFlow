import { createApiClient } from 'api-client';
import api from '../../app/http';
import { getAccessToken } from '../../app/session';

export interface Scan {
  scan_id: string;
  appointment_id: string;
  display_name: string;
  date_of_birth: string;
  expires_at: string;
}

export interface Grant {
  permission_id: string;
  appointment_id: string;
  how: 'scan' | 'without_scan';
  expires_at: string;
  permission: string;
}

export const VIEW_MINUTES = 15;
export const VIEW_MILLISECONDS = VIEW_MINUTES * 60 * 1000;

export const shownSections = [
  { key: 'allergies', label: 'Allergies' },
  { key: 'medicines', label: 'Current medicines' },
  { key: 'safety_notes', label: 'Safety notes' },
];

export const notShownSections = [
  { key: 'conditions', label: 'Conditions' },
  { key: 'test_results', label: 'Test results' },
  { key: 'past_visits', label: 'Past visits' },
  { key: 'contact', label: 'Contact details' },
];

const client = () => {
  const made = createApiClient(api.defaults.baseURL || window.location.origin);
  made.use({
    onRequest: ({ request }) => {
      const token = getAccessToken();
      if (token) request.headers.set('Authorization', `Bearer ${token}`);
      return request;
    },
  });
  return made;
};

export const scanCode = async (code: string): Promise<Scan> => {
  const { data } = await client().POST('/scans', { body: { code: code.trim() } });
  if (!data) throw new Error('refused');
  return data as Scan;
};

export const confirmScan = async (scanId: string): Promise<Grant> => {
  const { data } = await client().POST('/scans/{scan_id}/confirm', { params: { path: { scan_id: scanId } } });
  if (!data) throw new Error('refused');
  return data as Grant;
};
