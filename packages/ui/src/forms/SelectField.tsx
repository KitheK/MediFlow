import type { SelectHTMLAttributes } from 'react';
import { Field, type FieldProps } from './Field';

export type Option = { value: string; label: string };

export type SelectFieldProps = FieldProps &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'aria-label' | 'aria-labelledby' | 'children'> & {
    options: readonly Option[];
    placeholder?: string;
  };

export function SelectField({ label, hint, error, options, placeholder, className, ...rest }: SelectFieldProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {({ inputId, describedBy, invalid }) => (
        <select
          {...rest}
          id={inputId}
          className={className ? `mf-input ${className}` : 'mf-input'}
          aria-describedby={describedBy}
          aria-invalid={invalid}
        >
          {placeholder ? <option value="">{placeholder}</option> : null}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
