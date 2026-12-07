import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Plus, RotateCcw } from 'lucide-react';
import { Button } from './components/Button.jsx';
import { StateBanner } from './components/StateBanner.jsx';
import { LoginForm } from './features/auth/LoginForm.jsx';
import { AppLockGate } from './features/settings/AppLockGate.jsx';
import { AudioPlaybackControls } from './features/speech/AudioPlaybackControls.jsx';
import { VoiceControls } from './features/voice/VoiceControls.jsx';
import { AppShell } from './layouts/AppShell.jsx';
import { AuthLayout } from './layouts/AuthLayout.jsx';
import { authService } from './services/authService.js';
import { clearBusinessMemoryCache } from './services/businessStore.js';
import { commandService, formatPaiseToRupees } from './services/commandService.js';
import { setSessionGeminiKey } from './services/geminiKeyStorage.js';
import { getSpeechStatus } from './services/speechService.js';
import { subscribeSyncStatus } from './services/localFirstStore.js';
import {
  formatVoiceReply,
  speakVoiceReply,
  stopVoiceReply,
} from './services/voiceResponder.js';
import {
  generateIdempotencyKey,
  transactionService,
} from './services/transactionService.js';

const DashboardView = lazy(() =>
  import('./features/dashboard/DashboardView.jsx').then((m) => ({ default: m.DashboardView }))
);
const SettingsView = lazy(() =>
  import('./features/settings/SettingsView.jsx').then((m) => ({ default: m.SettingsView }))
);
const CustomersPage = lazy(() =>
  import('./pages/CustomersPage.jsx').then((m) => ({ default: m.CustomersPage }))
);
const CustomerProfilePage = lazy(() =>
  import('./pages/CustomerProfilePage.jsx').then((m) => ({ default: m.CustomerProfilePage }))
);
const ManualTransactionModal = lazy(() =>
  import('./features/commands/ManualTransactionModal.jsx').then((m) => ({
    default: m.ManualTransactionModal,
  }))
);
const CashbookView = lazy(() =>
  import('./features/cashbook/CashbookView.jsx').then((m) => ({ default: m.CashbookView }))
);
const CollectionsView = lazy(() =>
  import('./features/collections/CollectionsView.jsx').then((m) => ({ default: m.CollectionsView }))
);
const SalesPurchasesView = lazy(() =>
  import('./features/billing/SalesPurchasesView.jsx').then((m) => ({ default: m.SalesPurchasesView }))
);
const BillGeneratorView = lazy(() =>
  import('./features/billing/BillGeneratorView.jsx').then((m) => ({ default: m.BillGeneratorView }))
);
const InventoryView = lazy(() =>
  import('./features/inventory/InventoryView.jsx').then((m) => ({ default: m.InventoryView }))
);
const SuppliersView = lazy(() =>
  import('./features/suppliers/SuppliersView.jsx').then((m) => ({ default: m.SuppliersView }))
);
const ReportsView = lazy(() =>
  import('./features/reports/ReportsView.jsx').then((m) => ({ default: m.ReportsView }))
);
const StaffView = lazy(() =>
  import('./features/staff/StaffView.jsx').then((m) => ({ default: m.StaffView }))
);
const BusinessToolsView = lazy(() =>
  import('./features/tools/BusinessToolsView.jsx').then((m) => ({ default: m.BusinessToolsView }))
);
const BusinessSwitcherModal = lazy(() =>
  import('./features/settings/BusinessSwitcherModal.jsx').then((m) => ({
    default: m.BusinessSwitcherModal,
  }))
);
const CommandResult = lazy(() =>
  import('./features/commands/CommandResult.jsx').then((m) => ({
    default: m.CommandResult,
  }))
);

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
  const [lastCommandMeta, setLastCommandMeta] = useState({ source: 'typed', locale: 'hi-IN' });
  const [isVoiceReplying, setIsVoiceReplying] = useState(false);
  const [commandError, setCommandError] = useState('');
  const [savedNotice, setSavedNotice] = useState(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [smartBillCustomerId, setSmartBillCustomerId] = useState('');
  const [smartBillOptionId, setSmartBillOptionId] = useState('');
  const [businessSwitcherOpen, setBusinessSwitcherOpen] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [externalMicSignal, setExternalMicSignal] = useState(0);
  const [syncState, setSyncState] = useState(null);
  const micTimerRef = useRef(null);

  useEffect(() => {
    const unsub = subscribeSyncStatus((snap) => setSyncState(snap));
    return () => {
      unsub();
      if (micTimerRef.current) clearTimeout(micTimerRef.current);
    };
  }, []);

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

    if (authService.isFirebaseMode) {
      setHealth({ state: 'ok', message: 'Firebase connected' });
    } else {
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
    }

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
      clearBusinessMemoryCache();
      setSessionGeminiKey('');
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

  function handleParsed(result, text, meta) {
    setCommandError('');
    setSavedNotice(null);
    setRawText(text);
    setLastCommandMeta(
      meta?.source === 'voice'
        ? { source: 'voice', locale: meta.locale || 'hi-IN' }
        : { source: 'typed', locale: 'hi-IN' }
    );
    setParseResult(result);
  }

  function handleConfirmed(saved, opts = {}) {
    setCommandError('');
    setParseResult(null);
    setRawText('');
    if (!opts.keepOpen) {
      setManualOpen(false);
      setSmartBillOptionId('');
    }
    setSavedNotice({ ...saved, undone: false });
    if (lastCommandMeta.source === 'voice') {
      const replyText = formatVoiceReply(
        'transaction_saved',
        {
          customerName: saved.transaction?.customerName,
          txType: saved.transaction?.type,
          amountPaise: saved.transaction?.amountPaise,
          updatedBalancePaise: saved.customerBalance?.balancePaise ?? 0,
        },
        lastCommandMeta.locale
      );
      speakVoiceReply(replyText, lastCommandMeta.locale, {
        onStart: () => setIsVoiceReplying(true),
        onEnd: () => setIsVoiceReplying(false),
      });
    }
    loadWorkspaceData();
  }

  async function handleUndoSaved() {
    const txnId = savedNotice?.transaction?.id;
    if (!txnId || undoing || savedNotice?.undone) return;
    setUndoing(true);
    setCommandError('');
    try {
      await transactionService.reverseTransaction(txnId, {
        description: 'Undo immediately after confirmation',
        idempotency_key: generateIdempotencyKey(),
      });
      setSavedNotice((prev) => (prev ? { ...prev, undone: true } : null));
      if (lastCommandMeta.source === 'voice') {
        const undoReply = formatVoiceReply('transaction_undone', {}, lastCommandMeta.locale);
        speakVoiceReply(undoReply, lastCommandMeta.locale, {
          onStart: () => setIsVoiceReplying(true),
          onEnd: () => setIsVoiceReplying(false),
        });
      }
      loadWorkspaceData();
    } catch (err) {
      setCommandError(err?.message || 'Failed to undo transaction');
    } finally {
      setUndoing(false);
    }
  }

  function handleSelectView(viewId) {
    stopVoiceReply();
    setIsVoiceReplying(false);
    setActiveView(viewId);
    setSelectedCustomerId(null);
  }

  function handleMicAction() {
    if (micTimerRef.current) {
      clearTimeout(micTimerRef.current);
      micTimerRef.current = null;
    }
    if (activeView !== 'commands') {
      stopVoiceReply();
      setIsVoiceReplying(false);
      setActiveView('commands');
      setSelectedCustomerId(null);
      micTimerRef.current = setTimeout(() => {
        micTimerRef.current = null;
        setExternalMicSignal((n) => n + 1);
      }, 60);
    } else {
      setExternalMicSignal((n) => n + 1);
    }
  }

  async function handleSyncNow() {
    try {
      await transactionService.refreshStoreData();
      loadWorkspaceData();
    } catch {
      // Ignore sync retry failure when still offline
    }
  }

  if (auth.loading) {
    return (
      <AuthLayout>
        <StateBanner kind="loading" message="Checking session..." />
      </AuthLayout>
    );
  }

  if (!auth.authenticated || !auth.user) {
    return (
      <AuthLayout>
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

  const assistantState = commandError
    ? 'error'
    : parseResult?.status === 'needs_clarification'
      ? 'clarification'
      : parseResult?.status === 'ready_for_confirmation'
        ? 'confirmation'
        : savedNotice && !savedNotice.undone
          ? 'success'
          : 'idle';

  const savedSpeechText = savedNotice
    ? savedNotice.transaction?.customerName
      ? `Saved ${savedNotice.transaction.type} for ${savedNotice.transaction.customerName}. Updated balance is ${formatPaiseToRupees(savedNotice.customerBalance?.balancePaise ?? 0)}.`
      : `Saved ${savedNotice.transaction?.type} of ${formatPaiseToRupees(savedNotice.transaction?.amountPaise ?? 0)}.`
    : '';

  return (
    <AppLockGate user={auth.user} store={auth.store}>
      <AppShell
        user={auth.user}
        store={auth.store}
        activeView={activeView}
        isListening={isVoiceListening}
        syncState={syncState}
        onSelectView={handleSelectView}
        onMicAction={handleMicAction}
        onSyncNow={handleSyncNow}
        onOpenBusinessSwitcher={() => setBusinessSwitcherOpen(true)}
        onLogout={handleLogout}
      >
        {authError && <StateBanner kind="error" message={authError} />}

        <Suspense fallback={<StateBanner kind="loading" message="Loading module..." />}>
          {activeView === 'settings' ? (
            <SettingsView
              user={auth.user}
              store={auth.store}
              health={health}
              speechStatus={speechStatus}
              onStatusUpdated={setSpeechStatus}
              onProfileUpdated={(res) => {
                setAuth((prev) => ({
                  ...prev,
                  user: res?.user || prev.user,
                  store: res?.store || prev.store,
                }));
              }}
              onOpenBusinessSwitcher={() => setBusinessSwitcherOpen(true)}
              onOpenTools={() => handleSelectView('tools')}
              onDataChanged={loadWorkspaceData}
              onLogout={handleLogout}
            />
          ) : activeView === 'dashboard' ? (
            <DashboardView
              user={auth.user}
              store={auth.store}
              customers={customers}
              speechStatus={speechStatus}
              onDataChanged={loadWorkspaceData}
              onNavigate={handleSelectView}
            />
          ) : activeView === 'bill_generator' ? (
            <BillGeneratorView
              user={auth.user}
              store={auth.store}
              customers={customers}
              preselectedCustomerId={smartBillCustomerId}
              onBack={() => handleSelectView('dashboard')}
              onDataChanged={loadWorkspaceData}
            />
          ) : activeView === 'cashbook' ? (
            <CashbookView
              user={auth.user}
              store={auth.store}
              onBack={() => handleSelectView('dashboard')}
            />
          ) : activeView === 'billing' ? (
            <SalesPurchasesView
              user={auth.user}
              store={auth.store}
              customers={customers}
              onBack={() => handleSelectView('dashboard')}
              onOpenBillGenerator={() => handleSelectView('bill_generator')}
              onOpenSmartBill={(optId) => {
                setSmartBillCustomerId('');
                setSmartBillOptionId(optId || 'cash_sale');
                setManualOpen(true);
              }}
            />
          ) : activeView === 'collections' ? (
            <CollectionsView
              onBack={() => handleSelectView('dashboard')}
              onSelectCustomer={(cid) => {
                setSelectedCustomerId(cid);
                setActiveView('customers');
              }}
            />
          ) : activeView === 'inventory' ? (
            <InventoryView
              user={auth.user}
              store={auth.store}
              onBack={() => handleSelectView('dashboard')}
            />
          ) : activeView === 'suppliers' ? (
            <SuppliersView
              user={auth.user}
              store={auth.store}
              onBack={() => handleSelectView('dashboard')}
            />
          ) : activeView === 'reports' ? (
            <ReportsView
              user={auth.user}
              store={auth.store}
              onBack={() => handleSelectView('dashboard')}
            />
          ) : activeView === 'staff' ? (
            <StaffView
              user={auth.user}
              store={auth.store}
              onBack={() => handleSelectView('dashboard')}
            />
          ) : activeView === 'tools' ? (
            <BusinessToolsView onBack={() => handleSelectView('dashboard')} />
          ) : activeView === 'customers' ? (
            selectedCustomerId ? (
              <CustomerProfilePage
                customerId={selectedCustomerId}
                customers={customers}
                user={auth.user}
                store={auth.store}
                speechStatus={speechStatus}
                onBack={() => setSelectedCustomerId(null)}
                onCustomerChanged={loadWorkspaceData}
                onOpenSmartBill={(cid) => {
                  setSmartBillCustomerId(cid || '');
                  setSmartBillOptionId('');
                  setManualOpen(true);
                }}
              />
            ) : (
              <CustomersPage
                onSelectCustomer={(id) => setSelectedCustomerId(id)}
                onCustomersChanged={loadWorkspaceData}
                onOpenBillGenerator={() => handleSelectView('bill_generator')}
                onOpenSmartBill={(cid) => {
                  setSmartBillCustomerId(cid || '');
                  setSmartBillOptionId('');
                  setManualOpen(true);
                }}
              />
            )
          ) : (
            <section className="ds-home-stage" aria-label="Voice and Typed Commands">
              <div className="ds-row">
                <div>
                  <h2 className="ds-card-title">Speak or Ask Your Assistant</h2>
                  <p className="ds-muted" style={{ margin: 0 }}>
                    Add customers, record udhaar/sales, manage stock, check balances, or control the app by voice.
                  </p>
                </div>
                <Button
                  variant="primary"
                  onClick={() => {
                    setSmartBillCustomerId('');
                    setSmartBillOptionId('');
                    setManualOpen(true);
                  }}
                >
                  <Plus size={18} aria-hidden="true" />
                  <span>Add Transaction</span>
                </Button>
              </div>

              <VoiceControls
                language={speechStatus?.language || 'hi'}
                currentView={activeView}
                assistantState={assistantState}
                externalMicSignal={externalMicSignal}
                onListeningStateChange={setIsVoiceListening}
                onParsed={handleParsed}
                onError={(err) => setCommandError(err?.message || 'Failed to parse transcript')}
              />

              {isVoiceReplying && (
                <StateBanner
                  kind="info"
                  message="Assistant is speaking the reply..."
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        stopVoiceReply();
                        setIsVoiceReplying(false);
                      }}
                    >
                      Stop Speaking
                    </Button>
                  }
                />
              )}

              {commandError && <StateBanner kind="error" message={commandError} />}

              {savedNotice && (
                <StateBanner
                  kind={savedNotice.undone ? 'warning' : 'success'}
                  title={
                    savedNotice.undone
                      ? 'Transaction reversed (Undo completed).'
                      : 'Ho gaya! Transaction successfully save ho gaya.'
                  }
                  message={
                    savedNotice.undone
                      ? 'A linked reversal counter-entry has been added to the ledger.'
                      : savedNotice.transaction?.customerName
                        ? `${savedNotice.transaction.customerName} updated balance: ${formatPaiseToRupees(savedNotice.customerBalance?.balancePaise ?? 0)}`
                        : `${savedNotice.transaction?.type} of ${formatPaiseToRupees(savedNotice.transaction?.amountPaise ?? 0)} recorded.`
                  }
                  action={
                    !savedNotice.undone ? (
                      <div className="ds-actions">
                        <AudioPlaybackControls
                          text={savedSpeechText}
                          speechStatus={speechStatus}
                          label="Speak Confirmation"
                        />
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={undoing}
                          onClick={handleUndoSaved}
                        >
                          <RotateCcw size={14} aria-hidden="true" />
                          <span>Undo</span>
                        </Button>
                      </div>
                    ) : null
                  }
                />
              )}

              {parseResult && (
                <CommandResult
                  result={parseResult}
                  rawText={rawText}
                  customers={customers}
                  user={auth.user}
                  store={auth.store}
                  speechStatus={speechStatus}
                  voiceReplyMeta={lastCommandMeta}
                  onVoiceReplyState={setIsVoiceReplying}
                  onFollowUpResult={(res, text) => handleParsed(res, text, lastCommandMeta)}
                  onConfirmed={handleConfirmed}
                  onClear={() => {
                    stopVoiceReply();
                    setIsVoiceReplying(false);
                    setParseResult(null);
                    setCommandError('');
                  }}
                  onError={(err) => setCommandError(err?.message || 'Command processing failed')}
                  onNavigate={(view) => handleSelectView(view)}
                  onOpenCustomer={(custId) => {
                    setSelectedCustomerId(custId);
                    setActiveView('customers');
                  }}
                  onOpenManualModal={() => {
                    setSmartBillCustomerId('');
                    setSmartBillOptionId('');
                    setManualOpen(true);
                  }}
                  onWorkspaceChanged={loadWorkspaceData}
                  onSpeechSettingsChanged={setSpeechStatus}
                  onRunCommand={async (cmdText) => {
                    try {
                      const res = await commandService.parseCommand(cmdText, { currentView: activeView });
                      handleParsed(res, cmdText);
                    } catch (err) {
                      setCommandError(err?.message || 'Command failed');
                    }
                  }}
                />
              )}
            </section>
          )}

          {manualOpen && (
            <ManualTransactionModal
              open={manualOpen}
              customers={customers}
              user={auth.user}
              store={auth.store}
              speechStatus={speechStatus}
              initialCustomerId={smartBillCustomerId}
              initialOptionId={smartBillOptionId}
              onConfirmed={handleConfirmed}
              onClose={() => {
                setManualOpen(false);
                setSmartBillCustomerId('');
                setSmartBillOptionId('');
              }}
            />
          )}

          {businessSwitcherOpen && (
            <BusinessSwitcherModal
              open={businessSwitcherOpen}
              activeStore={auth.store}
              onStoreChanged={async (nextStore) => {
                stopVoiceReply();
                setIsVoiceReplying(false);
                setParseResult(null);
                setRawText('');
                setSavedNotice(null);
                setCommandError('');
                setManualOpen(false);
                setSmartBillCustomerId('');
                setSmartBillOptionId('');
                setCustomers([]);
                setSelectedCustomerId(null);
                setAuth((prev) => ({ ...prev, store: nextStore }));
                await loadWorkspaceData();
              }}
              onClose={() => setBusinessSwitcherOpen(false)}
            />
          )}
        </Suspense>
      </AppShell>
    </AppLockGate>
  );
}
