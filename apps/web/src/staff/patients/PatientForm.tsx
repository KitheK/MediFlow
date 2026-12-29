import { useState } from 'react';
import { Button, SelectField, TextField } from 'ui/forms';
import { emptyValues, missingFields, sexes, textFields, type Values } from './fields';

export type Outcome = { errors?: Record<string, string>; duplicate?: boolean } | undefined;

type Props = {
  label: string;
  submitLabel: string;
  initial?: Values;
  onSubmit: (values: Values, confirmDuplicate: boolean) => Promise<Outcome>;
  onCancel: () => void;
};

export function PatientForm({ label, submitLabel, initial = emptyValues, onSubmit, onCancel }: Props) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [duplicate, setDuplicate] = useState(false);
  const set = (key: keyof Values, value: string) => setValues((old) => ({ ...old, [key]: value }));

  const send = async (confirm: boolean) => {
    const missing = missingFields(values);
    setErrors(missing);
    if (Object.keys(missing).length > 0) return;
    const outcome = await onSubmit(values, confirm);
    setErrors(outcome?.errors ?? {});
    setDuplicate(outcome?.duplicate ?? false);
  };

  const text = (key: keyof Values, name: string, type = 'text') => (
    <TextField label={name} type={type} value={values[key]} error={errors[key]} onChange={(e) => set(key, e.target.value)} />
  );

  return (
    <form
      aria-label={label}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void send(false);
      }}
    >
      {text('first_name', 'First name')}
      {text('last_name', 'Last name')}
      {text('birth_date', 'Date of birth', 'date')}
      <SelectField label="Sex" placeholder="Choose" options={sexes} value={values.sex} error={errors.sex} onChange={(e) => set('sex', e.target.value)} />
      {textFields.map(({ key, label: name }) => text(key, name, key === 'email' ? 'email' : 'text'))}
      <Button variant="primary" type="submit">{submitLabel}</Button>
      {duplicate && <Button onClick={() => void send(true)}>Register anyway</Button>}
      <Button onClick={onCancel}>Cancel</Button>
    </form>
  );
}
