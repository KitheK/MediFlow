// Test helper: stands in for the network, so everything above it is the real app.
import { AxiosError, AxiosHeaders, InternalAxiosRequestConfig } from 'axios';
import api from './services/api';

export const USERNAME = 'kim';
export const PASSWORD = 'a-long-password';
export const REFUSED =
  'Incorrect username or password. After 5 wrong tries, an account is locked for 15 minutes.';
const TOKEN = 'token-for-kim';

const user = {
  id: '7d0f5f5e-0c0e-4b0e-9f6e-1f4f0b7a0001', username: USERNAME, email: 'kim@example.com',
  first_name: 'Kim', last_name: 'Osei', role: 'admin', department_id: null, is_active: true,
  last_login: null, created_at: '2026-01-01T00:00:00', updated_at: '2026-01-01T00:00:00',
};

const patient = {
  id: '7d0f5f5e-0c0e-4b0e-9f6e-1f4f0b7a0002', patient_id: 'PAT000001', first_name: 'Alice',
  last_name: 'Johnson', date_of_birth: '1990-01-01', gender: 'female', phone: null, email: null,
  address: null, emergency_contact: null, emergency_phone: null, insurance_provider: null,
  insurance_number: null, medical_record_number: null,
  created_at: '2026-01-01T00:00:00', updated_at: '2026-01-01T00:00:00',
};

const replies: { [path: string]: unknown } = {
  '/api/patients/': [patient],
  '/api/analytics/dashboard': {
    total_patients: 1, total_admissions: 1, current_occupancy_rate: 62.5,
    average_length_of_stay: 4, readmission_rate: 0, patient_satisfaction_score: 4.2,
    total_revenue: '0', total_costs: '0', profit_margin: 0,
  },
  '/api/analytics/trends/occupancy': [{ date: '2026-01-01', value: 62.5, metric_name: 'occupancy_rate' }],
  '/api/analytics/trends/readmissions': [{ date: '2026-01-01', value: 0, metric_name: 'readmissions' }],
  '/api/analytics/departments/performance': [{
    department_id: '7d0f5f5e-0c0e-4b0e-9f6e-1f4f0b7a0003', department_name: 'Cardiology',
    occupancy_rate: 62.5, average_length_of_stay: 4, readmission_rate: 0,
    patient_satisfaction: 4.2, cost_efficiency: 0, staff_utilization: 100,
  }],
  '/api/analytics/patient-outcomes': {
    total_patients: 0, recovery_rate: 0, mortality_rate: 0, complication_rate: 0,
    average_recovery_time: 0, treatment_success_rate: 0,
  },
  '/api/analytics/resource-utilization': {
    bed_occupancy_rate: 62.5, staff_utilization_rate: 100, equipment_utilization_rate: 0,
    maintenance_due_count: 0, equipment_out_of_order_count: 0,
  },
  '/api/analytics/cost-analysis': {
    period: { start_date: '2026-01-01', end_date: '2026-01-31' }, total_cost: 0,
    total_revenue: 0, total_profit: 0, profit_margin: 0, cost_analyses: [],
  },
  '/api/resources/departments': [], '/api/resources/beds': [],
  '/api/resources/staff': [], '/api/resources/equipment': [],
};

// The same rules as the real server's app/core/permissions.py.
function replyFor(path: string, role: string) {
  const seesFinances = ['manager', 'analyst', 'admin'].includes(role);
  if (path === '/api/auth/me') return { ...user, role };
  if (path === '/api/patients/' && !['nurse', 'doctor', 'admin'].includes(role)) return null;
  if (path === '/api/analytics/cost-analysis' && !seesFinances) return null;
  const reply = replies[path];
  if (!seesFinances && path === '/api/analytics/dashboard') {
    return { ...(reply as object), total_revenue: null, total_costs: null, profit_margin: null };
  }
  if (!seesFinances && path === '/api/analytics/departments/performance') {
    return (reply as object[]).map((department) => ({ ...department, cost_efficiency: null }));
  }
  return reply;
}

export function stopFakeServer() {
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
  };
}

export function startFakeServer({ role = 'admin', failing = [] as string[], hanging = [] as string[] } = {}) {
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const reply = (status: number, data: unknown) => {
      const response = { status, data, statusText: '', headers: new AxiosHeaders(), config };
      if (status < 400) return response;
      throw new AxiosError(`Request failed with status code ${status}`, undefined, config, null, response);
    };
    if (config.url === '/api/auth/login') {
      const form = config.data as FormData;
      return form.get('username') === USERNAME && form.get('password') === PASSWORD
        ? reply(200, { access_token: TOKEN, token_type: 'bearer', expires_in: 1800 })
        : reply(401, { detail: REFUSED });
    }
    if (hanging.includes(config.url!)) return new Promise(() => {});
    if (failing.includes(config.url!)) return reply(500, 'Internal Server Error');
    if (config.headers.Authorization !== `Bearer ${TOKEN}`) return reply(401, { detail: 'Not authenticated' });
    const data = replyFor(config.url!, role);
    if (data === null) return reply(403, { detail: "Your role can't do this" });
    return data === undefined ? reply(404, { detail: 'Not Found' }) : reply(200, data);
  };
}
