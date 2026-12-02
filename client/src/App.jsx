import React, { useCallback, useEffect, useState } from 'react';
import { Plus, RotateCcw } from 'lucide-react';
import { Button } from './components/Button.jsx';
import { StateBanner } from './components/StateBanner.jsx';
import { LoginForm } from './features/auth/LoginForm.jsx';
import { CommandResult } from './features/commands/CommandResult.jsx';
import { ManualTransactionModal } from './features/commands/ManualTransactionModal.jsx';
import { DashboardView } from './features/dashboard/DashboardView.jsx';
import { SettingsView } from './features/settings/SettingsView.jsx';
import { AudioPlaybackControls } from './features/speech/AudioPlaybackControls.jsx';
import { VoiceControls } from './features/voice/VoiceControls.jsx';
import { AppShell } from './layouts/AppShell.jsx';
import { AuthLayout } from './layouts/AuthLayout.jsx';
import { CustomerProfilePage } from './pages/CustomerProfilePage.jsx';
import { CustomersPage } from './pages/CustomersPage.jsx';
import { authService } from './services/authService.js';
import { commandService, formatPaiseToRupees } from './services/commandService.js';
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
  const [undoing, setUndoing] = useState(false);
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [externalMicSignal, setExternalMicSignal] = useState(0);
  const [syncState, setSyncState] = useState(null);

  useEffect(() => {
    const unsub = subscribeSyncStatus((snap) => setSyncState(snap));
    return unsub;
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

  function handleConfirmed(saved) {
    setCommandError('');
    setParseResult(null);
    setRawText('');
    setManualOpen(false);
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
    if (activeView !== 'commands') {
      stopVoiceReply();
      setIsVoiceReplying(false);
      setActiveView('commands');
      setSelectedCustomerId(null);
      setTimeout(() => setExternalMicSignal((n) => n + 1), 60);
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
    <AppShell
      user={auth.user}
      store={auth.store}
      activeView={activeView}
      isListening={isVoiceListening}
      syncState={syncState}
      onSelectView={handleSelectView}
      onMicAction={handleMicAction}
      onSyncNow={handleSyncNow}
    >
      {authError && <StateBanner kind="error" message={authError} />}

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
          onLogout={handleLogout}
        />
      ) : activeView === 'dashboard' ? (
        <DashboardView
          customers={customers}
          speechStatus={speechStatus}
          onDataChanged={loadWorkspaceData}
        />
      ) : activeView === 'customers' ? (
        selectedCustomerId ? (
          <CustomerProfilePage
            customerId={selectedCustomerId}
            customers={customers}
            speechStatus={speechStatus}
            onBack={() => setSelectedCustomerId(null)}
            onCustomerChanged={loadWorkspaceData}
            onOpenSmartBill={(cid) => {
              setSmartBillCustomerId(cid || '');
              setManualOpen(true);
            }}
          />
        ) : (
          <CustomersPage
            onSelectCustomer={(id) => setSelectedCustomerId(id)}
            onCustomersChanged={loadWorkspaceData}
            onOpenSmartBill={(cid) => {
              setSmartBillCustomerId(cid || '');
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
                Add customers, record udhaar/sales, check balances, undo entries, or control the app by voice.
              </p>
            </div>
            <Button
              variant="primary"
              onClick={() => {
                setSmartBillCustomerId('');
                setManualOpen(true);
              }}
            >
              <Plus size={18} aria-hidden="true" />
              <span>Add Transaction</span>
            </Button>
          </div>

          <VoiceControls
            language={speechStatus?.language || 'hi'}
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

          <CommandResult
            result={parseResult}
            rawText={rawText}
            customers={customers}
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
              setManualOpen(true);
            }}
            onWorkspaceChanged={loadWorkspaceData}
            onSpeechSettingsChanged={setSpeechStatus}
            onRunCommand={async (cmdText) => {
              try {
                const res = await commandService.parseCommand(cmdText);
                handleParsed(res, cmdText);
              } catch (err) {
                setCommandError(err?.message || 'Command failed');
              }
            }}
          />
        </section>
      )}

      <ManualTransactionModal
        open={manualOpen}
        customers={customers}
        speechStatus={speechStatus}
        initialCustomerId={smartBillCustomerId}
        onConfirmed={(saved) => {
          handleConfirmed(saved);
        }}
        onClose={() => {
          setManualOpen(false);
          setSmartBillCustomerId('');
        }}
      />
    </AppShell>
  );
}
