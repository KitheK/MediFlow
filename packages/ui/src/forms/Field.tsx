import { useId, type ReactNode } from 'react';
import './forms.css';

export type FieldProps = {
  label: string;
  hint?: string;
  error?: string;
};

export type FieldIds = { inputId: string; describedBy: string | undefined; invalid: true | undefined };

export function Field({
  label,
  hint,
  error,
  children,
}: FieldProps & { children: (ids: FieldIds) => ReactNode }) {
  const inputId = useId();
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const ids = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ');
  return (
    <div className="mf-field">
      <label className="mf-label" htmlFor={inputId}>
        {label}
      </label>
      {hint ? (
        <span id={hintId} className="mf-hint">
          {hint}
        </span>
      ) : null}
      {children({ inputId, describedBy: ids || undefined, invalid: error ? true : undefined })}
      {error ? (
        <span id={errorId} className="mf-error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
