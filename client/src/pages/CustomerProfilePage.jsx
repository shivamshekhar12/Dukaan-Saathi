import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, MessageSquareShare, Phone, Plus, Printer } from 'lucide-react';
import { Badge } from '../components/Badge.jsx';
import { Button } from '../components/Button.jsx';
import { Card } from '../components/Card.jsx';
import { StateBanner } from '../components/StateBanner.jsx';
import { CustomerForm } from '../features/customers/CustomerForm.jsx';
import { KhataConversation } from '../features/ledger/KhataConversation.jsx';
import { ManualRepaymentFlow } from '../features/ledger/ManualRepaymentFlow.jsx';
import { formatPaiseToRupees } from '../services/commandService.js';
import { transactionService } from '../services/transactionService.js';

function sanitizePhoneForTel(phone) {
  const cleaned = String(phone || '').replace(/[^\d+]/g, '');
  const digitsOnly = cleaned.replace(/\D/g, '');
  return digitsOnly.length >= 7 ? cleaned : null;
}

export function CustomerProfilePage({
  customerId,
  customers = [],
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
      await refreshAll();
    } catch (err) {
      setError(err?.message || 'Action failed');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleShareReminder() {
    if (!customer) return;
    setShareNotice('');
    const outstandingPaise = balance?.balancePaise ?? customer.balancePaise ?? 0;
    const message =
      outstandingPaise > 0
        ? `Namaste ${customer.name}, your pending Dukaan Saathi khata balance is ${formatPaiseToRupees(outstandingPaise)}. Thank you!`
        : `Namaste ${customer.name}, your Dukaan Saathi khata balance is ${formatPaiseToRupees(outstandingPaise)}.`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: `${customer.name} Khata Summary`, text: message });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }

    const digits = (customer.phone || '').replace(/[^\d]/g, '');
    if (digits) {
      const waPhone = digits.length === 10 ? `91${digits}` : digits;
      window.open(
        `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`,
        '_blank',
        'noopener,noreferrer'
      );
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(message).catch(() => {});
      setShareNotice('Payment reminder copied to clipboard.');
    }
  }

  const outstandingPaise = balance?.balancePaise ?? customer?.balancePaise ?? 0;
  const owesMoney = outstandingPaise > 0;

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
                    </div>
                    <p className="ds-muted" style={{ margin: '0.25rem 0 0' }}>
                      Phone: {customer.phone || 'Not provided'}
                    </p>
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
                      <div className="ds-kpi-label">Total Udhaar Given</div>
                      <div className="ds-kpi-value ds-amount--credit">
                        {formatPaiseToRupees(balance.totalCreditPaise || 0)}
                      </div>
                    </div>
                    <div className="ds-kpi">
                      <div className="ds-kpi-label">Total Repayments Received</div>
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
                  <Button variant="secondary" size="sm" onClick={handleShareReminder}>
                    <MessageSquareShare size={15} aria-hidden="true" />
                    <span>{owesMoney ? 'Send Reminder' : 'Share Statement'}</span>
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => window.print()}>
                    <Printer size={15} aria-hidden="true" />
                    <span>Print Statement</span>
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                    Edit Details
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    loading={actionBusy}
                    onClick={handleArchiveToggle}
                  >
                    {actionBusy
                      ? 'Updating...'
                      : customer.archivedAt
                        ? 'Restore Customer'
                        : 'Archive Customer'}
                  </Button>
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
            pagination={pagination}
            loading={txnLoading}
            onPageChange={setPage}
            onReversed={refreshAll}
          />
        </>
      )}
    </section>
  );
}
