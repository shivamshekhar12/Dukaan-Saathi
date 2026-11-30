import React from 'react';

export function Badge({ tone = 'neutral', className = '', children }) {
  const classes = [
    'ds-badge',
    tone !== 'neutral' ? `ds-badge--${tone}` : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return <span className={classes}>{children}</span>;
}
