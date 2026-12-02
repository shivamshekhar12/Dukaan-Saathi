import React from 'react';
import {
  BarChart2,
  BookOpenText,
  Boxes,
  Building2,
  Calculator,
  CalendarClock,
  CloudCheck,
  CloudOff,
  LayoutDashboard,
  Mic,
  RefreshCw,
  Settings,
  ShoppingBag,
  Square,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { DukaanSaathiLogo } from './AuthLayout.jsx';

const NAV_ITEMS = [
  { id: 'commands', label: 'Speak', Icon: Mic },
  { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
  { id: 'customers', label: 'Khata', Icon: BookOpenText },
  { id: 'settings', label: 'Setting', Icon: Settings },
];

const BUSINESS_TOOL_NAV = [
  { id: 'cashbook', label: 'Cashbook', Icon: Wallet },
  { id: 'billing', label: 'Sales & Bills', Icon: ShoppingBag },
  { id: 'collections', label: 'Collections', Icon: CalendarClock },
  { id: 'inventory', label: 'Inventory', Icon: Boxes },
  { id: 'suppliers', label: 'Suppliers', Icon: Truck },
  { id: 'reports', label: 'Reports', Icon: BarChart2 },
  { id: 'staff', label: 'Staff', Icon: Users },
  { id: 'tools', label: 'Tools & Help', Icon: Calculator },
];

export function AppShell({
  user,
  store,
  activeView,
  isListening = false,
  syncState = null,
  onSelectView,
  onMicAction,
  onSyncNow,
  onOpenBusinessSwitcher,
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

  const leftMobileItems = NAV_ITEMS.slice(0, 2);
  const rightMobileItems = NAV_ITEMS.slice(2, 4);

  const isOffline = syncState && !syncState.isOnline;
  const pendingCount = syncState?.pendingCount || 0;
  const syncLabel = isOffline
    ? pendingCount > 0
      ? `Offline (${pendingCount})`
      : 'Offline'
    : syncState?.syncing
      ? 'Syncing...'
      : pendingCount > 0
        ? `Pending (${pendingCount})`
        : 'Synced';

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
            {onOpenBusinessSwitcher && (
              <button
                type="button"
                className="ds-sync-pill ds-sync-pill--ok"
                onClick={onOpenBusinessSwitcher}
                title="Switch or add business"
                aria-label="Switch or create business"
              >
                <Building2 size={14} aria-hidden="true" />
                <span className="ds-hide-xs">{store?.name || 'Business'}</span>
              </button>
            )}
            {onSyncNow && (
              <button
                type="button"
                className={`ds-sync-pill ${isOffline ? 'ds-sync-pill--offline' : pendingCount > 0 ? 'ds-sync-pill--pending' : 'ds-sync-pill--ok'}`}
                onClick={onSyncNow}
                title="Click to sync & refresh cached store data"
                aria-label={`Sync status: ${syncLabel}. Click to refresh.`}
              >
                {isOffline ? (
                  <CloudOff size={14} aria-hidden="true" />
                ) : pendingCount > 0 || syncState?.syncing ? (
                  <RefreshCw size={14} aria-hidden="true" />
                ) : (
                  <CloudCheck size={14} aria-hidden="true" />
                )}
                <span>{syncLabel}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <nav className="ds-tablet-nav" aria-label="Primary Navigation">
        <div className="ds-tablet-nav-list">{renderNavButtons(18)}</div>
      </nav>

      <div className="ds-workspace">
        <aside className="ds-sidebar" aria-label="Primary Navigation">
          <div className="ds-sidebar-links">
            {renderNavButtons(20)}
            <div className="ds-sidebar-section-label">Business Modules</div>
            {BUSINESS_TOOL_NAV.map(({ id, label, Icon }) => {
              const isActive = activeView === id;
              return (
                <button
                  key={id}
                  type="button"
                  className={`ds-nav-btn ${isActive ? 'ds-nav-btn--active' : ''}`}
                  onClick={() => onSelectView(id)}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <Icon size={18} strokeWidth={isActive ? 2.25 : 1.85} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          {onMicAction && (
            <button
              type="button"
              className={`ds-sidebar-mic-btn ${isListening ? 'ds-sidebar-mic-btn--active' : ''}`}
              onClick={onMicAction}
              aria-pressed={isListening}
            >
              {isListening ? <Square size={18} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
              <span>{isListening ? 'Stop Listening' : 'Voice Assistant'}</span>
            </button>
          )}
        </aside>

        <main id="main-content" className="ds-main" tabIndex={-1}>
          {children}
        </main>
      </div>

      <nav className="ds-bottom-nav ds-bottom-nav--five" aria-label="Mobile Navigation">
        {leftMobileItems.map(({ id, label, Icon }) => {
          const isActive = activeView === id;
          return (
            <button
              key={id}
              type="button"
              className={`ds-nav-btn ${isActive ? 'ds-nav-btn--active' : ''}`}
              onClick={() => onSelectView(id)}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon size={19} strokeWidth={isActive ? 2.25 : 1.85} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}

        <div className="ds-nav-mic-slot">
          <button
            type="button"
            className={`ds-nav-mic-fab ${isListening ? 'ds-nav-mic-fab--active' : ''}`}
            onClick={onMicAction}
            aria-label={isListening ? 'Stop voice listening' : 'Tap to speak'}
            aria-pressed={isListening}
          >
            {isListening ? <Square size={22} aria-hidden="true" /> : <Mic size={24} aria-hidden="true" />}
          </button>
        </div>

        {rightMobileItems.map(({ id, label, Icon }) => {
          const isActive = activeView === id;
          return (
            <button
              key={id}
              type="button"
              className={`ds-nav-btn ${isActive ? 'ds-nav-btn--active' : ''}`}
              onClick={() => onSelectView(id)}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon size={19} strokeWidth={isActive ? 2.25 : 1.85} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
