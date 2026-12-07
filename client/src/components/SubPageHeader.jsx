import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from './Button.jsx';

export function SubPageHeader({ title, subtitle = '', onBack, actions = null }) {
  return (
    <div className="ds-subpage-header">
      <div className="ds-subpage-header-left">
        {typeof onBack === 'function' ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ds-back-btn"
            onClick={onBack}
            aria-label="Back to Dashboard"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Back</span>
          </Button>
        ) : null}
        <div className="ds-subpage-titles">
          {title ? <h2 className="ds-subpage-title">{title}</h2> : null}
          {subtitle ? <p className="ds-subpage-subtitle">{subtitle}</p> : null}
        </div>
      </div>
      {actions ? <div className="ds-subpage-actions">{actions}</div> : null}
    </div>
  );
}
