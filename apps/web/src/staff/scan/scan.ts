import api from '../../app/http';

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

export const scanCode = async (code: string): Promise<Scan> =>
  (await api.post('/api/scans', { code: code.trim() })).data;

export const confirmScan = async (scanId: string): Promise<Grant> =>
  (await api.post(`/api/scans/${scanId}/confirm`)).data;
