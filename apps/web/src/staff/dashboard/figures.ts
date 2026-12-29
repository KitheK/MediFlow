export const percent = (rate: number) => `${Math.round(rate * 1000) / 10}%`;

export const days = (value: number) => `${value} ${value === 1 ? 'day' : 'days'}`;

export const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short' }) + ' UTC';

export const shortDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' });
