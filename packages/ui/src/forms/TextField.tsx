import type { InputHTMLAttributes } from 'react';
import { Field, type FieldProps } from './Field';

export type TextFieldProps = FieldProps &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'aria-label' | 'aria-labelledby'>;

export function TextField({ label, hint, error, className, ...rest }: TextFieldProps) {
  return (
    <Field label={label} hint={hint} error={error}>
      {({ inputId, describedBy, invalid }) => (
        <input
          type="text"
          {...rest}
          id={inputId}
          className={className ? `mf-input ${className}` : 'mf-input'}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          aria-required={rest.required || undefined}
        />
      )}
    </Field>
  );
}
