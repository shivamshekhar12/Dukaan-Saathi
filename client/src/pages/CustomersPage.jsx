import React, { useCallback, useEffect, useState } from 'react';
import { Card } from '../components/Card.jsx';
import { StateBanner } from '../components/StateBanner.jsx';
import { CustomerForm } from '../features/customers/CustomerForm.jsx';
import { CustomerList } from '../features/customers/CustomerList.jsx';
import { ExportTransactionsButton } from '../features/export/ExportTransactionsButton.jsx';
import { transactionService } from '../services/transactionService.js';

export function CustomersPage({ onSelectCustomer, onCustomersChanged }) {
  const [customers, setCustomers] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [search, setSearch] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await transactionService.listCustomers({
        search,
        includeArchived,
        page,
        limit: 10,
      });
      setCustomers(res.customers || []);
      setPagination(res.pagination || null);
    } catch (err) {
      setError(err?.message || 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  }, [search, includeArchived, page]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  async function handleCreateCustomer(payload) {
    await transactionService.createCustomer(payload);
    setPage(1);
    await loadCustomers();
    if (onCustomersChanged) onCustomersChanged();
  }

  return (
    <section className="ds-stack" aria-label="Customers Workspace">
      <div className="ds-row">
        <div>
          <h2 className="ds-card-title">Customers &amp; Khata</h2>
          <p className="ds-muted" style={{ margin: 0 }}>
            Manage store customers, view credit balances, and export ledger records.
          </p>
        </div>
        <ExportTransactionsButton />
      </div>

      <Card title="Add Customer">
        <CustomerForm submitLabel="Add Customer" onSubmit={handleCreateCustomer} />
      </Card>

      {error && <StateBanner kind="error" message={error} />}

      <CustomerList
        customers={customers}
        pagination={pagination}
        search={search}
        includeArchived={includeArchived}
        loading={loading}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        onToggleArchived={(val) => {
          setIncludeArchived(val);
          setPage(1);
        }}
        onPageChange={setPage}
        onSelectCustomer={onSelectCustomer}
      />
    </section>
  );
}
