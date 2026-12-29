import axios from 'axios';
import { getAccessToken } from './session';

const API_BASE_URL = import.meta.env.REACT_APP_API_URL ?? '';
const API_TIMEOUT = 5000;
const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: API_TIMEOUT,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use(
  (config) => {
    const token = getAccessToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

let onSessionExpired = () => {};
export const setSessionExpiredHandler = (handler: () => void) => {
  onSessionExpired = handler;
};

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      onSessionExpired();
    }
    return Promise.reject(error);
  }
);

export const sessionApi = {
  current: async (): Promise<{ person_id: string; role: string }> => {
    try {
      return (await api.get('/api/session')).data;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        return (await api.get('/api/my/session')).data;
      }
      throw error;
    }
  },
};

export const authApi = {
  changePassword: async (currentPassword: string, newPassword: string) => {
    const response = await api.put('/api/auth/change-password', {
      current_password: currentPassword,
      new_password: newPassword,
    });
    return response.data;
  },
};

export default api;
