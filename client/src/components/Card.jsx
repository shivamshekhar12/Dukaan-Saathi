import React from 'react';

export function Card({
  as: Tag = 'section',
  title = null,
  subtitle = null,
  actions = null,
  tone = 'default',
  className = '',
  children,
  ...rest
}) {
  const classes = [
    'ds-card',
    tone !== 'default' ? `ds-card--${tone}` : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Tag className={classes} {...rest}>
      {(title || subtitle || actions) && (
        <div className="ds-card-header">
          <div>
            {title && <h2 className="ds-card-title">{title}</h2>}
            {subtitle && <p className="ds-card-subtitle">{subtitle}</p>}
          </div>
          {actions && <div className="ds-actions">{actions}</div>}
        </div>
      )}
      {children}
    </Tag>
  );
}
