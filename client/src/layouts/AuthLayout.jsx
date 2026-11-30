import React from 'react';
import { Badge } from '../components/Badge.jsx';

export function AuthLayout({ health, children }) {
  const healthTone =
    health?.state === 'ok' ? 'success' : health?.state === 'error' ? 'error' : 'neutral';
  const healthLabel =
    health?.state === 'ok' ? 'API Ready' : health?.state === 'error' ? 'API Offline' : 'Checking API';

  return (
    <div className="ds-auth-shell">
      <main id="main-content" className="ds-auth-card" aria-label="Dukaan Saathi Sign In">
        <header className="ds-brand-header">
          <div>
            <h1 className="ds-brand-title">Dukaan Saathi</h1>
            <p className="ds-brand-subtitle">Digital Bahi-Khata</p>
          </div>
          <Badge tone={healthTone}>{healthLabel}</Badge>
        </header>
        {children}
      </main>
    </div>
  );
}
