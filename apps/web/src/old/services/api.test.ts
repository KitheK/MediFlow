import { afterEach, expect, test, vi } from 'vitest';
import api from '../../app/http';
import { patientsApi } from './api';

const adapter = api.defaults.adapter;
afterEach(() => {
  api.defaults.adapter = adapter;
});

function record() {
  const send = vi.fn(async (config) => ({ data: [], status: 200, statusText: 'OK', headers: {}, config }));
  api.defaults.adapter = send;
  return send;
}

test('a name typed into the patient search travels in the body, never in the address', async () => {
  const send = record();
  await patientsApi.getPatients({ search: 'Alice Johnson', limit: 20 });
  const { method, url, params, data } = send.mock.calls[0][0];
  expect([method, url]).toEqual(['post', '/api/patients/search']);
  expect(JSON.stringify([url, params])).not.toContain('Alice');
  expect(params).toEqual({ limit: 20 });
  expect(JSON.parse(data)).toEqual({ name: 'Alice Johnson' });
});

test('the list without a search is read as before', async () => {
  const send = record();
  await patientsApi.getPatients({ search: undefined });
  const { method, url } = send.mock.calls[0][0];
  expect([method, url]).toEqual(['get', '/api/patients/']);
});
