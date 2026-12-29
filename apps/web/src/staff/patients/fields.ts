export const UNREACHABLE = 'We could not reach the server. Nothing was confirmed as saved. Check your connection and try again.';
export const reached = <T>(sent: Promise<T>) => sent.catch(() => undefined);

export const sexes = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'other', label: 'Other' },
  { value: 'unknown', label: 'Unknown' },
];

export const textFields = [
  { key: 'phone', label: 'Phone' },
  { key: 'email', label: 'Email' },
  { key: 'address', label: 'Address' },
  { key: 'insurance_provider', label: 'Insurance provider' },
  { key: 'insurance_number', label: 'Insurance number' },
  { key: 'medical_record_number', label: 'Medical record number' },
] as const;

export type Values = Record<
  'first_name' | 'last_name' | 'birth_date' | 'sex' | (typeof textFields)[number]['key'],
  string
>;

export type Patient = Values & { id: string; version: number; archived: boolean; created_at: string; changed_at: string };

export const emptyValues: Values = {
  first_name: '', last_name: '', birth_date: '', sex: '', phone: '', email: '', address: '',
  insurance_provider: '', insurance_number: '', medical_record_number: '',
};

export const valuesOf = (patient: Patient): Values =>
  Object.fromEntries(Object.keys(emptyValues).map((key) => [key, (patient as Record<string, unknown>)[key] ?? ''])) as Values;

const reasons: Record<string, string> = {
  required: 'This is needed.',
  invalid: 'This does not look right. Check it and try again.',
  invalid_format: 'This does not look right. Check it and try again.',
  too_long: 'This is too long. Shorten it and try again.',
};

export const fieldMessages = (fields: { field: string; code: string }[] = []) =>
  Object.fromEntries(fields.map(({ field, code }) => [field, reasons[code] ?? 'This is not accepted. Check it and try again.']));

const required = ['first_name', 'last_name', 'birth_date', 'sex'] as const;

export const missingFields = (values: Values) =>
  Object.fromEntries(required.filter((key) => !values[key].trim()).map((key) => [key, reasons.required]));

export const changedValues = (before: Values, after: Values) =>
  Object.fromEntries(
    (Object.keys(after) as (keyof Values)[])
      .filter((key) => before[key] !== after[key].trim())
      .map((key) => [key, after[key].trim() === '' && !(required as readonly string[]).includes(key) ? null : after[key].trim()]),
  );

export const newPatientBody = (values: Values) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value !== ''));

export const historyLabel = ({ action, fields }: { action: string; fields: string[] }) => {
  const text = `${action} ${fields.join(', ')}`.trim().replace(/_/g, ' ');
  return text[0].toUpperCase() + text.slice(1);
};

export const when = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;

export const failure = (error: unknown, fallback: string) => (error as { message?: string } | undefined)?.message ?? fallback;
