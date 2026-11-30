import React from 'react';

export function FormField({
  id,
  label,
  hint = null,
  error = null,
  children,
}) {
  return (
    <div className="ds-field">
      <label className="ds-field-label" htmlFor={id}>
        {label}
      </label>
      {children}
      {hint && !error && (
        <span className="ds-field-hint" id={id ? `${id}-hint` : undefined}>
          {hint}
        </span>
      )}
      {error && (
        <span className="ds-field-error" role="alert" id={id ? `${id}-error` : undefined}>
          {error}
        </span>
      )}
    </div>
  );
}
