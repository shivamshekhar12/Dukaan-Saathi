import React, { useCallback, useEffect, useState } from 'react';
import { StateBanner } from './components/StateBanner.jsx';
import { LoginForm } from './features/auth/LoginForm.jsx';
import { CommandInput } from './features/commands/CommandInput.jsx';
import { CommandResult } from './features/commands/CommandResult.jsx';
import { DashboardView } from './features/dashboard/DashboardView.jsx';
import { SettingsView } from './features/settings/SettingsView.jsx';
import { AudioPlaybackControls } from './features/speech/AudioPlaybackControls.jsx';
import { VoiceControls } from './features/voice/VoiceControls.jsx';
import { AppShell } from './layouts/AppShell.jsx';
import { AuthLayout } from './layouts/AuthLayout.jsx';
import { CustomerProfilePage } from './pages/CustomerProfilePage.jsx';
import { CustomersPage } from './pages/CustomersPage.jsx';
import { authService } from './services/authService.js';
import { formatPaiseToRupees } from './services/commandService.js';
import { getSpeechStatus } from './services/speechService.js';
import { transactionService } from './services/transactionService.js';

export function App() {
  const [health, setHealth] = useState({ state: 'checking', message: 'Checking API...' });
  const [auth, setAuth] = useState({
    loading: true,
    authenticated: false,
    user: null,
    store: null,
    googleEnabled: false,
  });
  const [authError, setAuthError] = useState('');

  const [activeView, setActiveView] = useState('commands');
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);

  const [customers, setCustomers] = useState([]);
  const [speechStatus, setSpeechStatus] = useState(null);
  const [parseResult, setParseResult] = useState(null);
  const [rawText, setRawText] = useState('');
  const [commandError, setCommandError] = useState('');
  const [savedNotice, setSavedNotice] = useState(null);

  const loadWorkspaceData = useCallback(() => {
    transactionService
      .listCustomers({ limit: 100 })
      .then((res) => setCustomers(res.customers || []))
      .catch(() => {});
    getSpeechStatus()
      .then((status) => setSpeechStatus(status))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;

    fetch('/api/health')
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        if (data?.status === 'ok') {
          setHealth({ state: 'ok', message: 'API connected (status: ok)' });
        } else {
          setHealth({ state: 'error', message: 'Unexpected API health response' });
        }
      })
      .catch((err) => {
        if (!active) return;
        setHealth({
          state: 'error',
          message: `API unreachable (${err?.message || 'network error'})`,
        });
      });

    authService
      .getMe()
      .then((data) => {
        if (!active) return;
        const isAuthed = Boolean(data.authenticated);
        setAuth({
          loading: false,
          authenticated: isAuthed,
          user: data.user || null,
          store: data.store || null,
          googleEnabled: Boolean(data.oauth?.googleEnabled),
        });
        if (isAuthed) {
          loadWorkspaceData();
        }
      })
      .catch((err) => {
        if (!active) return;
        setAuth({
          loading: false,
          authenticated: false,
          user: null,
          store: null,
          googleEnabled: false,
        });
        setAuthError(err?.message || 'Failed to check session');
      });

    return () => {
      active = false;
    };
  }, [loadWorkspaceData]);

  async function handleLogout() {
    setAuthError('');
    try {
      await authService.logout();
      setAuth((prev) => ({
        ...prev,
        authenticated: false,
        user: null,
        store: null,
      }));
      setCustomers([]);
      setSpeechStatus(null);
      setParseResult(null);
      setSavedNotice(null);
      setSelectedCustomerId(null);
      setActiveView('commands');
    } catch (err) {
      setAuthError(err?.message || 'Logout failed');
    }
  }

  function handleParsed(result, text) {
    setCommandError('');
    setSavedNotice(null);
    setRawText(text);
    setParseResult(result);
  }

  function handleConfirmed(saved) {
    setCommandError('');
    setParseResult(null);
    setRawText('');
    setSavedNotice(saved);
    loadWorkspaceData();
  }

  function handleSelectView(viewId) {
    setActiveView(viewId);
    setSelectedCustomerId(null);
  }

  if (auth.loading) {
    return (
      <AuthLayout health={health}>
        <StateBanner kind="loading" message="Checking session..." />
      </AuthLayout>
    );
  }

  if (!auth.authenticated || !auth.user) {
    return (
      <AuthLayout health={health}>
        <div className="ds-stack">
          {authError && <StateBanner kind="error" message={authError} />}
          <LoginForm
            googleEnabled={auth.googleEnabled}
            onLoggedIn={(data) => {
              setAuth((prev) => ({
                ...prev,
                loading: false,
                authenticated: true,
                user: data.user,
                store: data.store,
                googleEnabled: Boolean(data.oauth?.googleEnabled ?? prev.googleEnabled),
              }));
              loadWorkspaceData();
            }}
          />
        </div>
      </AuthLayout>
    );
  }

  const savedSpeechText = savedNotice
    ? savedNotice.transaction?.customerName
      ? `Saved ${savedNotice.transaction.type} for ${savedNotice.transaction.customerName}. Updated balance is ${formatPaiseToRupees(savedNotice.customerBalance?.balancePaise ?? 0)}.`
      : `Saved ${savedNotice.transaction?.type} of ${formatPaiseToRupees(savedNotice.transaction?.amountPaise ?? 0)}.`
    : '';

  return (
    <AppShell
      health={health}
      user={auth.user}
      store={auth.store}
      activeView={activeView}
      onSelectView={handleSelectView}
      onLogout={handleLogout}
    >
      {authError && <StateBanner kind="error" message={authError} />}

      {activeView === 'settings' ? (
        <SettingsView
          user={auth.user}
          store={auth.store}
          health={health}
          speechStatus={speechStatus}
          onStatusUpdated={setSpeechStatus}
        />
      ) : activeView === 'dashboard' ? (
        <DashboardView customers={customers} speechStatus={speechStatus} />
      ) : activeView === 'customers' ? (
        selectedCustomerId ? (
          <CustomerProfilePage
            customerId={selectedCustomerId}
            speechStatus={speechStatus}
            onBack={() => setSelectedCustomerId(null)}
            onCustomerChanged={loadWorkspaceData}
          />
        ) : (
          <CustomersPage
            onSelectCustomer={(id) => setSelectedCustomerId(id)}
            onCustomersChanged={loadWorkspaceData}
          />
        )
      ) : (
        <section className="ds-stack" aria-label="Voice and Typed Commands">
          <VoiceControls
            language={speechStatus?.language || 'hi'}
            onParsed={handleParsed}
            onError={(err) => setCommandError(err?.message || 'Failed to parse transcript')}
          />

          <CommandInput
            onParsed={handleParsed}
            onError={(err) => setCommandError(err?.message || 'Failed to parse command')}
          />

          {commandError && <StateBanner kind="error" message={commandError} />}

          {savedNotice && (
            <StateBanner
              kind="success"
              title="Transaction saved."
              message={
                savedNotice.transaction?.customerName
                  ? `${savedNotice.transaction.customerName} updated balance: ${formatPaiseToRupees(savedNotice.customerBalance?.balancePaise ?? 0)}`
                  : `${savedNotice.transaction?.type} of ${formatPaiseToRupees(savedNotice.transaction?.amountPaise ?? 0)} recorded.`
              }
              action={
                <AudioPlaybackControls
                  text={savedSpeechText}
                  speechStatus={speechStatus}
                  label="Speak Confirmation"
                />
              }
            />
          )}

          <CommandResult
            result={parseResult}
            rawText={rawText}
            customers={customers}
            speechStatus={speechStatus}
            onFollowUpResult={handleParsed}
            onConfirmed={handleConfirmed}
            onClear={() => {
              setParseResult(null);
              setCommandError('');
            }}
            onError={(err) => setCommandError(err?.message || 'Command processing failed')}
          />
        </section>
      )}
    </AppShell>
  );
}
