import { useId, type InputHTMLAttributes } from 'react';
import './forms.css';

export type CheckboxProps = { label: string } & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'id' | 'type' | 'aria-label' | 'aria-labelledby'
>;

export function Checkbox({ label, ...rest }: CheckboxProps) {
  const id = useId();
  return (
    <div className="mf-choice">
      <input {...rest} id={id} type="checkbox" />
      <label htmlFor={id}>{label}</label>
    </div>
  );
}
