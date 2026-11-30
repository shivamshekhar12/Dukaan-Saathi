import React from 'react';

export function StateBanner({
  kind = 'empty',
  title = null,
  message,
  action = null,
  className = '',
}) {
  if (!message && !title) return null;

  const role = kind === 'error' ? 'alert' : 'status';
  const classes = ['ds-banner', `ds-banner--${kind}`, className]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} role={role}>
      <div className="ds-banner-body">
        {title && <strong className="ds-banner-title">{title}</strong>}
        {message && <span>{message}</span>}
      </div>
      {action && <div className="ds-actions">{action}</div>}
    </div>
  );
}
