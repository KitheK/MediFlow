import { sexes, textFields, type Patient } from '../patients/fields';

export type Row = { key: string; label: string; first: string; second: string; differs: boolean };

export const NOT_RECORDED = 'Not recorded';

const fields = [
  { key: 'first_name', label: 'First name' },
  { key: 'last_name', label: 'Last name' },
  { key: 'birth_date', label: 'Date of birth' },
  { key: 'sex', label: 'Sex' },
  ...textFields,
] as const;

const show = (key: string, value: unknown) => {
  if (value === null || value === undefined || value === '') return NOT_RECORDED;
  if (key === 'sex') return sexes.find((s) => s.value === value)?.label ?? String(value);
  return String(value);
};

export const compareRecords = (first: Patient, second: Patient): Row[] =>
  fields.map(({ key, label }) => {
    const a = show(key, first[key]);
    const b = show(key, second[key]);
    return { key, label, first: a, second: b, differs: a !== b };
  });
