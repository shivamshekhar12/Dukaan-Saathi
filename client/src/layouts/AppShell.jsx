import React from 'react';
import { Badge } from '../components/Badge.jsx';
import { Button } from '../components/Button.jsx';

const NAV_ITEMS = [
  { id: 'commands', label: 'Speak' },
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'customers', label: 'Khata' },
  { id: 'settings', label: 'Setting' },
];

export function AppShell({
  health,
  user,
  store,
  activeView,
  onSelectView,
  onLogout,
  children,
}) {
  const healthTone =
    health?.state === 'ok' ? 'success' : health?.state === 'error' ? 'error' : 'neutral';
  const healthLabel =
    health?.state === 'ok' ? 'Online' : health?.state === 'error' ? 'Offline' : 'Checking';

  function renderNavButtons() {
    return NAV_ITEMS.map((item) => {
      const isActive = activeView === item.id;
      return (
        <button
          key={item.id}
          type="button"
          className={`ds-nav-btn ${isActive ? 'ds-nav-btn--active' : ''}`}
          onClick={() => onSelectView(item.id)}
          aria-current={isActive ? 'page' : undefined}
        >
          <span>{item.label}</span>
        </button>
      );
    });
  }

  return (
    <div className="ds-shell">
      <a href="#main-content" className="ds-skip-link">
        Skip to main content
      </a>

      <header className="ds-topbar">
        <div className="ds-topbar-inner">
          <div className="ds-topbar-brand">
            <h1 className="ds-topbar-title">Dukaan Saathi</h1>
            <span className="ds-topbar-store">
              {store?.name || 'Store'} &middot; {user?.name || user?.email}
            </span>
          </div>

          <div className="ds-topbar-actions">
            <Badge tone={healthTone}>{healthLabel}</Badge>
            <Button variant="secondary" size="sm" onClick={onLogout}>
              Sign out
            </Button>
          </div>
        </div>
      </header>

      <nav className="ds-tablet-nav" aria-label="Primary Navigation">
        <div className="ds-tablet-nav-list">{renderNavButtons()}</div>
      </nav>

      <div className="ds-workspace">
        <aside className="ds-sidebar" aria-label="Primary Navigation">
          {renderNavButtons()}
        </aside>

        <main id="main-content" className="ds-main" tabIndex={-1}>
          {children}
        </main>
      </div>

      <nav className="ds-bottom-nav" aria-label="Mobile Navigation">
        {renderNavButtons()}
      </nav>
    </div>
  );
}
