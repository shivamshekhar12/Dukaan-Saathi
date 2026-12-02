import React from 'react';
import { BookOpenText, LayoutDashboard, LogOut, Mic, Settings } from 'lucide-react';
import { Button } from '../components/Button.jsx';
import { DukaanSaathiLogo } from './AuthLayout.jsx';

const NAV_ITEMS = [
  { id: 'commands', label: 'Speak', Icon: Mic },
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'customers', label: 'Khata', Icon: BookOpenText },
  { id: 'settings', label: 'Setting', Icon: Settings },
];

export function AppShell({
  user,
  store,
  activeView,
  onSelectView,
  onLogout,
  children,
}) {
  function renderNavButtons(iconSize = 20) {
    return NAV_ITEMS.map(({ id, label, Icon }) => {
      const isActive = activeView === id;
      return (
        <button
          key={id}
          type="button"
          className={`ds-nav-btn ${isActive ? 'ds-nav-btn--active' : ''}`}
          onClick={() => onSelectView(id)}
          aria-current={isActive ? 'page' : undefined}
        >
          <Icon size={iconSize} strokeWidth={isActive ? 2.25 : 1.85} aria-hidden="true" />
          <span>{label}</span>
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
          <div className="ds-topbar-brand-row">
            <DukaanSaathiLogo size={34} />
            <div className="ds-topbar-brand">
              <h1 className="ds-topbar-title">Dukaan Saathi</h1>
              <span className="ds-topbar-store">
                {store?.name || 'Store'} &middot; {user?.name || user?.email}
              </span>
            </div>
          </div>

          <div className="ds-topbar-actions">
            <Button variant="secondary" size="sm" onClick={onLogout}>
              <LogOut size={16} aria-hidden="true" />
              <span>Sign out</span>
            </Button>
          </div>
        </div>
      </header>

      <nav className="ds-tablet-nav" aria-label="Primary Navigation">
        <div className="ds-tablet-nav-list">{renderNavButtons(18)}</div>
      </nav>

      <div className="ds-workspace">
        <aside className="ds-sidebar" aria-label="Primary Navigation">
          {renderNavButtons(20)}
        </aside>

        <main id="main-content" className="ds-main" tabIndex={-1}>
          {children}
        </main>
      </div>

      <nav className="ds-bottom-nav" aria-label="Mobile Navigation">
        {renderNavButtons(20)}
      </nav>
    </div>
  );
}
