import React, { useCallback, useEffect, useState } from 'react';
import { Badge } from '../components/Badge.jsx';
import { Button } from '../components/Button.jsx';
import { Card } from '../components/Card.jsx';
import { StateBanner } from '../components/StateBanner.jsx';
import { CustomerForm } from '../features/customers/CustomerForm.jsx';
import { ManualRepaymentFlow } from '../features/ledger/ManualRepaymentFlow.jsx';
import { TransactionHistory } from '../features/ledger/TransactionHistory.jsx';
import { formatPaiseToRupees } from '../services/commandService.js';
import { transactionService } from '../services/transactionService.js';

export function CustomerProfilePage({
  customerId,
  speechStatus,
  onBack,
  onCustomerChanged,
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
        limit: 10,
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

  return (
    <section className="ds-stack" aria-label="Customer Profile">
      <div className="ds-actions">
        <Button variant="secondary" onClick={onBack}>
          Back to Customers
        </Button>
      </div>

      {error && <StateBanner kind="error" message={error} />}

      {loading ? (
        <StateBanner kind="loading" message="Loading customer profile..." />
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
                      Phone: {customer.phone || '—'}
                    </p>
                  </div>
                  <div className="ds-kpi">
                    <div className="ds-kpi-label">Outstanding Balance</div>
                    <div className="ds-kpi-value">
                      {formatPaiseToRupees(balance?.balancePaise ?? customer.balancePaise)}
                    </div>
                  </div>
                </div>

                <div className="ds-actions">
                  <Button variant="secondary" onClick={() => setEditing(true)}>
                    Edit Customer
                  </Button>
                  <Button
                    variant="secondary"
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
              </div>
            )}
          </Card>

          <ManualRepaymentFlow
            customer={customer}
            speechStatus={speechStatus}
            onRecorded={refreshAll}
          />

          <TransactionHistory
            transactions={transactions}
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
