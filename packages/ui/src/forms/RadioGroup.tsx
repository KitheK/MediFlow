import { useId } from 'react';
import type { Option } from './SelectField';
import './forms.css';

export type RadioGroupProps = {
  legend: string;
  name: string;
  options: readonly Option[];
  value?: string;
  onChange?: (value: string) => void;
  error?: string;
  disabled?: boolean;
};

export function RadioGroup({ legend, name, options, value, onChange, error, disabled }: RadioGroupProps) {
  const baseId = useId();
  const errorId = `${baseId}-error`;
  return (
    <fieldset className="mf-field" aria-describedby={error ? errorId : undefined} aria-invalid={error ? true : undefined}>
      <legend className="mf-label">{legend}</legend>
      {options.map((option) => {
        const id = `${baseId}-${option.value}`;
        return (
          <div className="mf-choice" key={option.value}>
            <input
              id={id}
              type="radio"
              name={name}
              value={option.value}
              checked={value === undefined ? undefined : value === option.value}
              disabled={disabled}
              onChange={() => onChange?.(option.value)}
            />
            <label htmlFor={id}>{option.label}</label>
          </div>
        );
      })}
      {error ? (
        <span id={errorId} className="mf-error" role="alert">
          {error}
        </span>
      ) : null}
    </fieldset>
  );
}
