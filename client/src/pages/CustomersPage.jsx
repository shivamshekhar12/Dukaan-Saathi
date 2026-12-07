import React, { useCallback, useEffect, useState } from 'react';
import { FileText, Plus } from 'lucide-react';
import { Button } from '../components/Button.jsx';
import { Card } from '../components/Card.jsx';
import { StateBanner } from '../components/StateBanner.jsx';
import { ContactImportButton } from '../features/customers/ContactImportButton.jsx';
import { CustomerForm } from '../features/customers/CustomerForm.jsx';
import { CustomerList } from '../features/customers/CustomerList.jsx';
import { ExportTransactionsButton } from '../features/export/ExportTransactionsButton.jsx';
import { transactionService } from '../services/transactionService.js';

export function CustomersPage({ onSelectCustomer, onCustomersChanged, onOpenSmartBill, onOpenBillGenerator }) {
  const [customers, setCustomers] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [search, setSearch] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [onlyOutstanding, setOnlyOutstanding] = useState(false);
  const [contactPrefill, setContactPrefill] = useState(null);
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
        limit: 15,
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
    setContactPrefill(null);
    setPage(1);
    await loadCustomers();
    if (onCustomersChanged) onCustomersChanged();
  }

  return (
    <section className="ds-stack" aria-label="Khata Workspace">
      <div className="ds-row">
        <div>
          <h2 className="ds-card-title">Khata — Digital Bahi-Khata</h2>
          <p className="ds-muted" style={{ margin: 0 }}>
            Track customer udhaar, repayments, phone contacts, and ledger statements.
          </p>
        </div>
        <div className="ds-actions">
          {onOpenBillGenerator && (
            <Button variant="secondary" size="sm" onClick={onOpenBillGenerator}>
              <FileText size={16} aria-hidden="true" />
              <span>Generate Bill</span>
            </Button>
          )}
          {onOpenSmartBill && (
            <Button variant="primary" size="sm" onClick={() => onOpenSmartBill('')}>
              <Plus size={16} aria-hidden="true" />
              <span>Add Bill</span>
            </Button>
          )}
          <ExportTransactionsButton />
        </div>
      </div>

      <Card
        title="Add Customer"
        actions={
          <ContactImportButton
            existingCustomers={customers}
            onContactSelected={(contact) => setContactPrefill(contact)}
          />
        }
      >
        <CustomerForm
          prefill={contactPrefill}
          submitLabel="Add Customer"
          onSubmit={handleCreateCustomer}
        />
      </Card>

      {error && <StateBanner kind="error" message={error} />}

      <CustomerList
        customers={customers}
        pagination={pagination}
        search={search}
        includeArchived={includeArchived}
        onlyOutstanding={onlyOutstanding}
        loading={loading}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        onToggleArchived={(val) => {
          setIncludeArchived(val);
          setPage(1);
        }}
        onToggleOutstanding={setOnlyOutstanding}
        onPageChange={setPage}
        onSelectCustomer={onSelectCustomer}
      />
    </section>
  );
}
