import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, CalendarClock, MessageSquareShare, Phone, Plus, Printer, Trash2, X } from 'lucide-react';
import { Badge } from '../components/Badge.jsx';
import { Button } from '../components/Button.jsx';
import { Card } from '../components/Card.jsx';
import { FormField } from '../components/FormField.jsx';
import { StateBanner } from '../components/StateBanner.jsx';
import { CustomerForm } from '../features/customers/CustomerForm.jsx';
import { KhataConversation } from '../features/ledger/KhataConversation.jsx';
import { ManualRepaymentFlow } from '../features/ledger/ManualRepaymentFlow.jsx';
import { formatPaiseToRupees } from '../services/commandService.js';
import { formatIstShortDate, getTodayIstDate } from '../services/dateTimeUtils.js';
import { transactionService } from '../services/transactionService.js';
import {
  buildDefaultReminderText,
  buildSmsUrl,
  buildWhatsAppUrl,
  sanitizePhoneForTel,
} from '../utils/phoneUtils.js';

export function CustomerProfilePage({
  customerId,
  customers = [],
  user = null,
  store = null,
  speechStatus,
  onBack,
  onCustomerChanged,
  onOpenSmartBill,
}) {
  const [customer, setCustomer] = useState(null);
  const [balance, setBalance] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [txnLoading, setTxnLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmArchiveOpen, setConfirmArchiveOpen] = useState(false);
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [reminderText, setReminderText] = useState('');
  const [dueDateInput, setDueDateInput] = useState('');
  const [shareNotice, setShareNotice] = useState('');
  const [error, setError] = useState('');

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [custRes, balRes] = await Promise.all([
        transactionService.getCustomer(customerId),
        transactionService.getCustomerBalance(customerId),
      ]);
      setCustomer(custRes.customer);
      setBalance(balRes);
    } catch (err) {
      setError(err?.message || 'Failed to load customer profile');
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  const loadTransactions = useCallback(async () => {
    setTxnLoading(true);
    try {
      const res = await transactionService.getCustomerTransactions(customerId, {
        page,
        limit: 20,
      });
      setTransactions(res.transactions || []);
      setPagination(res.pagination || null);
    } catch (err) {
      setError(err?.message || 'Failed to load customer transactions');
    } finally {
      setTxnLoading(false);
    }
  }, [customerId, page]);

  useEffect(() => {
    setPage(1);
    setEditing(false);
    setShareNotice('');
  }, [customerId]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  async function refreshAll() {
    await Promise.all([loadProfile(), loadTransactions()]);
    if (onCustomerChanged) onCustomerChanged();
  }

  async function handleUpdate(payload) {
    await transactionService.updateCustomer(customerId, payload);
    setEditing(false);
    await refreshAll();
  }

  async function handleArchiveToggle() {
    if (!customer || actionBusy) return;
    setActionBusy(true);
    setError('');
    try {
      if (customer.archivedAt) {
        await transactionService.restoreCustomer(customer.id);
      } else {
        await transactionService.archiveCustomer(customer.id);
      }
      setConfirmArchiveOpen(false);
      await refreshAll();
    } catch (err) {
      setError(err?.message || 'Action failed');
    } finally {
      setActionBusy(false);
    }
  }

  function openReminderModal() {
    if (!customer) return;
    const balPaise = balance?.balancePaise ?? customer.balancePaise ?? 0;
    setReminderText(
      buildDefaultReminderText({
        customerName: customer.name,
        outstandingPaise: balPaise,
        formatRupees: formatPaiseToRupees,
      })
    );
    setDueDateInput(customer.dueDate || '');
    setShareNotice('');
    setReminderModalOpen(true);
  }

  async function handleSaveDueDate(e) {
    e?.preventDefault?.();
    if (!customer || actionBusy) return;
    setActionBusy(true);
    try {
      await transactionService.updateCustomer(customer.id, {
        dueDate: dueDateInput || null,
      });
      await refreshAll();
      setShareNotice(dueDateInput ? `Due date set to ${formatIstShortDate(dueDateInput)}.` : 'Due date cleared.');
    } catch (err) {
      setError(err?.message || 'Could not update due date');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCopyReminder() {
    if (!reminderText) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(reminderText);
        setShareNotice('Reminder message copied to clipboard.');
      }
    } catch {
      setShareNotice('Clipboard copy unavailable.');
    }
  }

  const outstandingPaise = balance?.balancePaise ?? customer?.balancePaise ?? 0;
  const owesMoney = outstandingPaise > 0;
  const isOverdue = owesMoney && customer?.dueDate && customer.dueDate < getTodayIstDate();

  return (
    <section className="ds-stack" aria-label="Customer Khata Profile">
      <div className="ds-row ds-no-print">
        <Button variant="secondary" onClick={onBack}>
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Back to Khata</span>
        </Button>
        {onOpenSmartBill && customer && (
          <Button variant="primary" size="sm" onClick={() => onOpenSmartBill(customer.id)}>
            <Plus size={16} aria-hidden="true" />
            <span>Add Bill / Entry</span>
          </Button>
        )}
      </div>

      {error && <StateBanner kind="error" message={error} />}

      {loading ? (
        <StateBanner kind="loading" message="Loading customer khata..." />
      ) : !customer ? null : (
        <>
          <Card>
            {editing ? (
              <CustomerForm
                initialCustomer={customer}
                submitLabel="Save Changes"
                onSubmit={handleUpdate}
                onCancel={() => setEditing(false)}
              />
            ) : (
              <div className="ds-stack">
                <div className="ds-row">
                  <div>
                    <div className="ds-actions">
                      <h2 className="ds-card-title">{customer.name}</h2>
                      {customer.archivedAt && <Badge tone="warning">Archived</Badge>}
                      {isOverdue && <Badge tone="error">Overdue ({formatIstShortDate(customer.dueDate)})</Badge>}
                      {!isOverdue && customer.dueDate && owesMoney && (
                        <Badge tone="info">Due: {formatIstShortDate(customer.dueDate)}</Badge>
                      )}
                    </div>
                    <p className="ds-muted" style={{ margin: '0.25rem 0 0' }}>
                      Phone: {customer.phone || 'Not provided'}
                      {customer.address ? ` · ${customer.address}` : ''}
                    </p>
                    {customer.notes && (
                      <p className="ds-muted" style={{ margin: '0.15rem 0 0' }}>
                        Note: {customer.notes}
                      </p>
                    )}
                  </div>

                  <div className="ds-kpi">
                    <div className="ds-kpi-label">Outstanding Balance</div>
                    <div
                      className={`ds-kpi-value ${owesMoney ? 'ds-amount--credit' : 'ds-amount--repayment'}`}
                    >
                      {formatPaiseToRupees(outstandingPaise)}
                    </div>
                  </div>
                </div>

                {balance && (
                  <div className="ds-grid-2">
                    <div className="ds-kpi">
                      <div className="ds-kpi-label">You Gave (Total Udhaar)</div>
                      <div className="ds-kpi-value ds-amount--credit">
                        {formatPaiseToRupees(balance.totalCreditPaise || 0)}
                      </div>
                    </div>
                    <div className="ds-kpi">
                      <div className="ds-kpi-label">You Got (Repayments)</div>
                      <div className="ds-kpi-value ds-amount--repayment">
                        {formatPaiseToRupees(balance.totalRepaymentPaise || 0)}
                      </div>
                    </div>
                  </div>
                )}

                <div className="ds-actions ds-no-print">
                  {sanitizePhoneForTel(customer.phone) && (
                    <a
                      href={`tel:${sanitizePhoneForTel(customer.phone)}`}
                      className="ds-btn ds-btn--secondary ds-btn--sm"
                    >
                      <Phone size={15} aria-hidden="true" />
                      <span>Call</span>
                    </a>
                  )}
                  <Button variant="secondary" size="sm" onClick={openReminderModal}>
                    <MessageSquareShare size={15} aria-hidden="true" />
                    <span>{owesMoney ? 'Reminder / Due Date' : 'Share Statement'}</span>
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => window.print()}>
                    <Printer size={15} aria-hidden="true" />
                    <span>Print Statement</span>
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                    Edit Details
                  </Button>
                  {customer.archivedAt ? (
                    <Button variant="secondary" size="sm" loading={actionBusy} onClick={handleArchiveToggle}>
                      Restore Customer
                    </Button>
                  ) : (
                    <Button variant="ghost" size="sm" onClick={() => setConfirmArchiveOpen(true)}>
                      <Trash2 size={14} aria-hidden="true" />
                      <span>Delete / Archive</span>
                    </Button>
                  )}
                </div>

                {shareNotice && <StateBanner kind="success" message={shareNotice} />}
              </div>
            )}
          </Card>

          <ManualRepaymentFlow
            customer={customer}
            speechStatus={speechStatus}
            onRecorded={refreshAll}
          />

          <KhataConversation
            transactions={transactions}
            customers={customers || (customer ? [customer] : [])}
            user={user}
            store={store}
            pagination={pagination}
            loading={txnLoading}
            onPageChange={setPage}
            onReversed={refreshAll}
          />
        </>
      )}

      {reminderModalOpen && customer && (
        <div
          className="ds-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Payment Reminder and Due Date"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReminderModalOpen(false);
          }}
        >
          <div className="ds-modal ds-stack">
            <div className="ds-modal-header">
              <h3 className="ds-modal-title">
                <CalendarClock size={18} style={{ verticalAlign: 'middle', marginRight: '0.35rem' }} />
                Payment Reminder &amp; Due Date
              </h3>
              <button
                type="button"
                className="ds-icon-close"
                onClick={() => setReminderModalOpen(false)}
                aria-label="Close reminder dialog"
              >
                <X size={18} />
              </button>
            </div>

            <form className="ds-row" onSubmit={handleSaveDueDate}>
              <FormField id="cust-due-date" label="Repayment Due Date">
                <input
                  id="cust-due-date"
                  type="date"
                  className="ds-input"
                  value={dueDateInput}
                  onChange={(e) => setDueDateInput(e.target.value)}
                />
              </FormField>
              <Button type="submit" variant="secondary" size="sm" loading={actionBusy}>
                Save Due Date
              </Button>
            </form>

            <FormField id="cust-reminder-msg" label="Editable Reminder Message">
              <textarea
                id="cust-reminder-msg"
                className="ds-textarea"
                value={reminderText}
                onChange={(e) => setReminderText(e.target.value)}
              />
            </FormField>

            {shareNotice && <StateBanner kind="success" message={shareNotice} />}

            <div className="ds-actions">
              <a
                href={buildWhatsAppUrl(customer.phone, reminderText)}
                target="_blank"
                rel="noopener noreferrer"
                className="ds-btn ds-btn--primary ds-btn--sm"
              >
                WhatsApp Reminder
              </a>
              <a href={buildSmsUrl(customer.phone, reminderText)} className="ds-btn ds-btn--secondary ds-btn--sm">
                SMS App
              </a>
              <Button variant="secondary" size="sm" onClick={handleCopyReminder}>
                Copy Text
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setReminderModalOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {confirmArchiveOpen && customer && (
        <div
          className="ds-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Archive Customer"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmArchiveOpen(false);
          }}
        >
          <div className="ds-modal ds-stack">
            <h3 className="ds-modal-title">Archive Customer "{customer.name}"?</h3>
            <p className="ds-muted" style={{ margin: 0 }}>
              For financial safety and immutable ledger audit history, past transactions are preserved.
              The customer moves to the Recycle Bin / Archived list and can be restored anytime from Settings or Khata.
            </p>
            <div className="ds-actions">
              <Button variant="danger" loading={actionBusy} onClick={handleArchiveToggle}>
                Confirm Archive
              </Button>
              <Button variant="secondary" disabled={actionBusy} onClick={() => setConfirmArchiveOpen(false)}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
