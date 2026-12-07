import React, { useEffect, useState } from 'react';
import {
  Archive,
  ArrowRight,
  CheckCircle2,
  Download,
  HelpCircle,
  RotateCcw,
  Settings as SettingsIcon,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import {
  loadBusinessData,
  recordStockMovement,
  saveProduct,
} from '../../services/businessStore.js';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { updateSpeechSettings } from '../../services/speechService.js';
import {
  generateIdempotencyKey,
  transactionService,
} from '../../services/transactionService.js';
import { formatVoiceReply, speakVoiceReply } from '../../services/voiceResponder.js';
import { AudioPlaybackControls } from '../speech/AudioPlaybackControls.jsx';

const HELP_EXAMPLES = [
  { group: 'Customers & Khata', cmd: 'Add customer Ramesh 9876543210' },
  { group: 'Customers & Khata', cmd: 'Ramesh ka phone 9876543210 update karo' },
  { group: 'Customers & Khata', cmd: 'Ramesh ka khata kholo' },
  { group: 'Transactions', cmd: 'Ramesh ne 500 rupaye ka samaan udhaar liya' },
  { group: 'Transactions', cmd: 'Ramesh ne 300 wapas jama kiye' },
  { group: 'Transactions', cmd: 'Cash bikri 1200' },
  { group: 'Transactions', cmd: 'UPI sale 450' },
  { group: 'Insights & Reports', cmd: 'Kis kis ka udhaar baaki hai?' },
  { group: 'Insights & Reports', cmd: 'Aaj ka hisaab batao' },
  { group: 'Insights & Reports', cmd: 'Recent transactions dikhao' },
  { group: 'Smart Controls', cmd: 'Last transaction undo karo' },
  { group: 'Smart Controls', cmd: 'Export CSV report' },
  { group: 'Smart Controls', cmd: 'Generate Bill kholo' },
  { group: 'Smart Controls', cmd: 'Udhaar kya hota hai?' },
  { group: 'Smart Controls', cmd: 'Dashboard kholo' },
  { group: 'Smart Controls', cmd: 'Voice on karo' },
];

export function AgentActionCard({
  result,
  user = null,
  store = null,
  speechStatus,
  voiceReplyMeta,
  onVoiceReplyState,
  onClose,
  onNavigate,
  onOpenCustomer,
  onOpenManualModal,
  onWorkspaceChanged,
  onSpeechSettingsChanged,
  onRunCommand,
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [doneBanner, setDoneBanner] = useState('');
  const [createdCustomer, setCreatedCustomer] = useState(null);
  const [error, setError] = useState('');

  function maybeSpeak(replyType, data = {}, includeSpokenOverride = false) {
    if (voiceReplyMeta?.source !== 'voice') return;
    const locale = voiceReplyMeta.locale || 'hi-IN';
    const text = formatVoiceReply(
      replyType,
      {
        ...data,
        ...(includeSpokenOverride && result?.spokenReply ? { spokenReply: result.spokenReply } : {}),
      },
      locale
    );
    speakVoiceReply(text, locale, {
      onStart: () => onVoiceReplyState?.(true),
      onEnd: () => onVoiceReplyState?.(false),
    });
  }

  useEffect(() => {
    setError('');
    setDoneBanner('');
    setCreatedCustomer(null);
    setSubmitting(false);

    if (result?.action?.type === 'add_customer') {
      setName(result.action.name || '');
      setPhone(result.action.phone || '');
    } else if (result?.action?.type === 'update_customer') {
      setName(result.action.customer?.name || '');
      setPhone(result.action.phone || result.action.customer?.phone || '');
    }

    if (voiceReplyMeta?.source !== 'voice' || !result) return;

    if (result.intent === 'insight') {
      const ins = result.insight || {};
      if (ins.type === 'outstanding_list') {
        const custs = ins.customers || [];
        maybeSpeak(
          'outstanding_list',
          {
            count: custs.length,
            totalPaise: ins.totalPaise,
            topName: custs[0]?.name || '',
            topBalancePaise: custs[0]?.balancePaise || 0,
          },
          true
        );
      } else if (ins.type === 'recent_transactions') {
        maybeSpeak('recent_transactions', { count: (ins.transactions || []).length }, true);
      } else if (ins.type === 'assistant_answer') {
        maybeSpeak('action_done', { message: ins.answer }, true);
      } else if (ins.type === 'help') {
        maybeSpeak('help', {}, true);
      }
    } else if (result.intent === 'agent_action' && result.status === 'needs_confirmation') {
      const a = result.action || {};
      maybeSpeak(
        'action_confirm',
        {
          actionType: a.type,
          name: a.name || a.customer?.name || '',
          hasTx: Boolean(a.transaction),
          txType: a.transaction?.type || '',
          amountPaise: a.transaction?.amountPaise || 0,
        },
        true
      );
    }
  }, [result, voiceReplyMeta]);

  useEffect(() => {
    if (result?.intent !== 'agent_action' || result?.status !== 'ready') return;
    const action = result.action;
    let active = true;

    async function runInstant() {
      try {
        if (action.type === 'navigate') {
          if (action.target === 'manual_modal') {
            onClose?.();
            onOpenManualModal?.();
          } else {
            onClose?.();
            onNavigate?.(action.target);
          }
          maybeSpeak('navigate', { label: action.label || action.target }, true);
          return;
        }
        if (action.type === 'open_customer' && action.customer?.id) {
          onClose?.();
          onOpenCustomer?.(action.customer.id);
          maybeSpeak('navigate', { label: `${action.customer.name} Khata` }, true);
          return;
        }
        if (action.type === 'export_csv') {
          await transactionService.exportTransactionsCsv();
          if (active) {
            setDoneBanner('Transactions CSV downloaded.');
            maybeSpeak('export_csv', {}, true);
          }
          return;
        }
        if (action.type === 'update_settings') {
          const updated = await updateSpeechSettings({
            language: action.language,
            voiceEnabled: action.voiceEnabled,
          });
          if (active) {
            onSpeechSettingsChanged?.({
              ...(speechStatus || {}),
              language: updated?.settings?.language ?? action.language ?? speechStatus?.language,
              voiceEnabled:
                updated?.settings?.voiceEnabled ?? action.voiceEnabled ?? speechStatus?.voiceEnabled,
            });
            const parts = [];
            if (action.language) parts.push(`Language set to ${action.language}`);
            if (action.voiceEnabled !== undefined) {
              parts.push(`Voice readback ${action.voiceEnabled ? 'enabled' : 'muted'}`);
            }
            setDoneBanner(parts.join(' · ') || 'Settings updated.');
            maybeSpeak('settings_updated', {}, true);
          }
        }
      } catch (err) {
        if (active) setError(err?.message || 'Could not complete action');
      }
    }

    runInstant();
    return () => {
      active = false;
    };
  }, [result]);

  if (!result) return null;

  // ---------------- INSIGHTS ----------------
  if (result.intent === 'insight') {
    const { insight } = result;

    if (insight?.type === 'outstanding_list') {
      const custs = insight.customers || [];
      const readback =
        custs.length > 0
          ? `Total udhaar baaki hai ${formatPaiseToRupees(insight.totalPaise)} across ${custs.length} customers. Sabse zyada ${custs[0].name} ka ${formatPaiseToRupees(custs[0].balancePaise)} baaki hai.`
          : 'Abhi kisi customer par koi udhaar baaki nahi hai.';

      return (
        <Card
          title="Outstanding Udhaar (Baki Khata)"
          subtitle={`${custs.length} customers owe a total of ${formatPaiseToRupees(insight.totalPaise)}`}
          action={
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          }
        >
          <div className="ds-stack">
            <AudioPlaybackControls
              text={readback}
              speechStatus={speechStatus}
              label="Speak Udhaar Report"
            />
            {custs.length === 0 ? (
              <StateBanner kind="success" message="Sabhi grahakon ka hisaab clear hai (₹0 baaki)." />
            ) : (
              <div className="ds-list">
                {custs.map((c) => (
                  <div key={c.id} className="ds-list-item">
                    <div>
                      <strong>{c.name}</strong>
                      {c.phone && <div className="ds-muted">{c.phone}</div>}
                    </div>
                    <div className="ds-actions">
                      <Badge tone="warning">{formatPaiseToRupees(c.balancePaise)}</Badge>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          onOpenCustomer?.(c.id);
                          onClose?.();
                        }}
                      >
                        <span>Open Khata</span>
                        <ArrowRight size={14} aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      );
    }

    if (insight?.type === 'recent_transactions') {
      const txs = insight.transactions || [];
      return (
        <Card
          title="Recent Transactions"
          subtitle={`Latest ${txs.length} ledger entries`}
          action={
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          }
        >
          {txs.length === 0 ? (
            <StateBanner kind="info" message="No transactions recorded yet." />
          ) : (
            <div className="ds-list">
              {txs.map((tx) => (
                <div key={tx.id} className="ds-list-item">
                  <div>
                    <strong>
                      {tx.customerName ? `${tx.customerName} — ` : ''}
                      {tx.type}
                    </strong>
                    {tx.description && <div className="ds-muted">{tx.description}</div>}
                  </div>
                  <div className="ds-actions">
                    <strong>{formatPaiseToRupees(tx.amountPaise)}</strong>
                    {tx.isReversed && <Badge tone="warning">Reversed</Badge>}
                    {tx.isReversal && <Badge tone="info">Reversal</Badge>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      );
    }

    if (insight?.type === 'assistant_answer') {
      return (
        <Card
          title={insight.title || 'Dukaan Saathi AI Help'}
          action={
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          }
        >
          <div className="ds-stack ds-stack--sm">
            <AudioPlaybackControls
              text={insight.answer}
              speechStatus={speechStatus}
              label="Sunne ke liye dabayein (Speak)"
            />
            <p style={{ margin: 0, lineHeight: 1.5 }}>{insight.answer}</p>
            {insight.actionTarget && onNavigate && (
              <div className="ds-actions">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    onNavigate(insight.actionTarget);
                    onClose?.();
                  }}
                >
                  <ArrowRight size={14} aria-hidden="true" />
                  <span>{insight.actionLabel || 'Open Section'}</span>
                </Button>
              </div>
            )}
          </div>
        </Card>
      );
    }

    if (insight?.type === 'help') {
      return (
        <Card
          title={insight.title || 'Smart Assistant Commands'}
          subtitle="Speak or tap any command below to run it directly"
          action={
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          }
        >
          <div className="ds-stack">
            <div className="ds-chip-group">
              {HELP_EXAMPLES.map((ex) => (
                <button
                  key={ex.cmd}
                  type="button"
                  className="ds-chip"
                  onClick={() => onRunCommand?.(ex.cmd)}
                >
                  <HelpCircle size={13} aria-hidden="true" />
                  <span>{ex.cmd}</span>
                </button>
              ))}
            </div>
          </div>
        </Card>
      );
    }
  }

  // ---------------- AGENT ACTIONS ----------------
  const action = result.action || {};

  async function handleAddCustomer(e) {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await transactionService.createCustomer({
        name: name.trim(),
        phone: phone.trim() || null,
      });
      setCreatedCustomer(res.customer);
      setDoneBanner(`Customer "${res.customer.name}" added to Khata!`);
      maybeSpeak('action_done', { message: `Customer ${res.customer.name} added to Khata.` });
      onWorkspaceChanged?.();
    } catch (err) {
      setError(err?.message || 'Failed to add customer');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateCustomer(e) {
    e.preventDefault();
    if (!action.customer?.id || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await transactionService.updateCustomer(action.customer.id, {
        name: name.trim() || action.customer.name,
        phone: phone.trim() || null,
      });
      setCreatedCustomer(res.customer);
      setDoneBanner(`Updated ${res.customer.name}${res.customer.phone ? ` (${res.customer.phone})` : ''}.`);
      maybeSpeak('action_done', { message: `Updated ${res.customer.name}.` });
      onWorkspaceChanged?.();
    } catch (err) {
      setError(err?.message || 'Failed to update customer');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleArchiveRestore() {
    if (!action.customer?.id || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const isRestore = action.type === 'restore_customer';
      const res = isRestore
        ? await transactionService.restoreCustomer(action.customer.id)
        : await transactionService.archiveCustomer(action.customer.id);
      const msg = `${res.customer.name} ${isRestore ? 'restored to active Khata' : 'archived safely'}.`;
      setDoneBanner(msg);
      maybeSpeak('action_done', { message: msg });
      onWorkspaceChanged?.();
    } catch (err) {
      setError(err?.message || 'Action failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUndoLast() {
    if (!action.transaction?.id || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await transactionService.reverseTransaction(action.transaction.id, {
        description: 'Reversed via voice/text assistant',
        idempotency_key: generateIdempotencyKey(),
      });
      setDoneBanner('Last transaction has been reversed cleanly.');
      maybeSpeak('transaction_undone', {});
      onWorkspaceChanged?.();
    } catch (err) {
      setError(err?.message || 'Failed to undo last transaction');
    } finally {
      setSubmitting(false);
    }
  }

  if (doneBanner) {
    return (
      <StateBanner
        kind="success"
        title="Ho gaya!"
        message={doneBanner}
        action={
          <div className="ds-actions">
            {createdCustomer?.id && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  onOpenCustomer?.(createdCustomer.id);
                  onClose?.();
                }}
              >
                <Users size={14} aria-hidden="true" />
                <span>Open Khata</span>
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={onClose}>
              Done
            </Button>
          </div>
        }
      />
    );
  }

  if (error && result.status === 'ready') {
    return (
      <StateBanner
        kind="error"
        message={error}
        action={
          <Button variant="ghost" size="sm" onClick={onClose}>
            Dismiss
          </Button>
        }
      />
    );
  }

  if (action.type === 'add_customer') {
    return (
      <Card
        title="Add New Customer to Khata"
        subtitle={result.summary || 'Review customer details before saving'}
        action={
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
        }
      >
        <form className="ds-stack ds-stack--sm" onSubmit={handleAddCustomer}>
          <FormField id="agent-cust-name" label="Customer Name">
            <input
              id="agent-cust-name"
              type="text"
              className="ds-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Suresh Verma"
              required
            />
          </FormField>
          <FormField id="agent-cust-phone" label="Phone Number (Optional)">
            <input
              id="agent-cust-phone"
              type="tel"
              className="ds-input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="10-digit mobile number"
            />
          </FormField>
          {error && <StateBanner kind="error" message={error} />}
          <div className="ds-actions">
            <Button type="submit" variant="primary" loading={submitting} disabled={!name.trim()}>
              <UserPlus size={16} aria-hidden="true" />
              <span>{submitting ? 'Saving...' : 'Confirm & Add Customer'}</span>
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      </Card>
    );
  }

  if (action.type === 'update_customer') {
    if (!action.customer) {
      return (
        <Card
          title="Which Customer?"
          subtitle="Select a customer to update"
          action={
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          }
        >
          {action.candidates?.length > 0 ? (
            <div className="ds-chip-group">
              {action.candidates.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="ds-chip"
                  onClick={() => onRunCommand?.(`${c.name} ka phone ${phone} update karo`)}
                >
                  {c.name}
                </button>
              ))}
            </div>
          ) : (
            <StateBanner kind="warning" message="Could not find that customer in Khata." />
          )}
        </Card>
      );
    }

    return (
      <Card
        title={`Update ${action.customer.name}`}
        subtitle="Confirm updated customer details"
        action={
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
        }
      >
        <form className="ds-stack ds-stack--sm" onSubmit={handleUpdateCustomer}>
          <FormField id="agent-edit-name" label="Customer Name">
            <input
              id="agent-edit-name"
              type="text"
              className="ds-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </FormField>
          <FormField id="agent-edit-phone" label="Phone Number">
            <input
              id="agent-edit-phone"
              type="tel"
              className="ds-input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </FormField>
          {error && <StateBanner kind="error" message={error} />}
          <div className="ds-actions">
            <Button type="submit" variant="primary" loading={submitting}>
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>Save Changes</span>
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      </Card>
    );
  }

  if (action.type === 'archive_customer' || action.type === 'restore_customer') {
    const isRestore = action.type === 'restore_customer';
    return (
      <Card
        title={isRestore ? `Restore ${action.customer?.name}?` : `Archive ${action.customer?.name}?`}
        subtitle={
          isRestore
            ? 'Customer will become active in Khata again.'
            : 'Ledger history stays preserved; customer moves to Archived.'
        }
      >
        <div className="ds-stack ds-stack--sm">
          {error && <StateBanner kind="error" message={error} />}
          <div className="ds-actions">
            <Button variant="primary" loading={submitting} onClick={handleArchiveRestore}>
              <Archive size={16} aria-hidden="true" />
              <span>{isRestore ? 'Confirm Restore' : 'Confirm Archive'}</span>
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </div>
      </Card>
    );
  }

  if (action.type === 'undo_last_transaction') {
    const tx = action.transaction;
    return (
      <Card
        title="Undo Last Transaction"
        subtitle="Creates a linked reversal entry without deleting ledger history"
      >
        <div className="ds-stack ds-stack--sm">
          {!tx ? (
            <StateBanner
              kind="info"
              message="No reversible recent transaction found."
              action={
                <Button variant="ghost" size="sm" onClick={onClose}>
                  Close
                </Button>
              }
            />
          ) : (
            <>
              <dl className="ds-dl">
                <dt>Type</dt>
                <dd>{tx.type}</dd>
                {tx.customerName && (
                  <>
                    <dt>Customer</dt>
                    <dd>{tx.customerName}</dd>
                  </>
                )}
                <dt>Amount</dt>
                <dd className="ds-amount">{formatPaiseToRupees(tx.amountPaise)}</dd>
                {tx.description && (
                  <>
                    <dt>Description</dt>
                    <dd>{tx.description}</dd>
                  </>
                )}
              </dl>
              {error && <StateBanner kind="error" message={error} />}
              <div className="ds-actions">
                <Button variant="primary" loading={submitting} onClick={handleUndoLast}>
                  <RotateCcw size={16} aria-hidden="true" />
                  <span>Confirm Undo</span>
                </Button>
                <Button variant="ghost" onClick={onClose}>
                  Cancel
                </Button>
              </div>
            </>
          )}
        </div>
      </Card>
    );
  }

  if (action.type === 'add_stock') {
    async function handleConfirmAddStock() {
      if (submitting) return;
      setSubmitting(true);
      setError('');
      try {
        const biz = await loadBusinessData(user?.id, store?.id);
        const targetNorm = String(action.productName || '').trim().toLowerCase();
        let prod = (biz.products || []).find(
          (p) => !p.archivedAt && String(p.name || '').trim().toLowerCase() === targetNorm
        );
        if (!prod) {
          prod = await saveProduct(user?.id, store?.id, {
            name: action.productName,
            unit: action.unit || 'pcs',
            currentStock: 0,
            lowStockThreshold: 5,
          });
        }
        await recordStockMovement(user?.id, store?.id, {
          productId: prod.id,
          direction: 'in',
          qty: action.qty,
          notes: 'Added via voice assistant',
        });
        setDoneBanner(`Added ${action.qty} ${action.unit || prod.unit} of "${prod.name}" to inventory.`);
      } catch (err) {
        setError(err?.message || 'Could not update inventory stock');
      } finally {
        setSubmitting(false);
      }
    }

    return (
      <Card title="Add Inventory Stock" subtitle={result.summary}>
        <div className="ds-stack ds-stack--sm">
          <dl className="ds-dl">
            <dt>Product</dt>
            <dd>{action.productName}</dd>
            <dt>Quantity</dt>
            <dd>
              {action.qty} {action.unit || 'pcs'}
            </dd>
          </dl>
          {error && <StateBanner kind="error" message={error} />}
          <div className="ds-actions">
            <Button variant="primary" loading={submitting} onClick={handleConfirmAddStock}>
              Confirm Stock In
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <Card title="Assistant">
      <div className="ds-actions">
        <Sparkles size={18} aria-hidden="true" />
        <span>Processing...</span>
        <Button variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </div>
    </Card>
  );
}
