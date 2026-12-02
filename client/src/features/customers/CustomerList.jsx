import React from 'react';
import { ChevronRight, Phone } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';

function formatShortDate(iso) {
  if (!iso) return 'No transactions yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function CustomerList({
  customers,
  pagination,
  search,
  includeArchived,
  onlyOutstanding,
  loading,
  onSearchChange,
  onToggleArchived,
  onToggleOutstanding,
  onPageChange,
  onSelectCustomer,
}) {
  const visibleCustomers = onlyOutstanding
    ? customers.filter((c) => c.balancePaise > 0)
    : customers;

  return (
    <Card aria-label="Customer List" title="Customer Khata List">
      <div className="ds-stack">
        <div className="ds-toolbar">
          <div className="ds-toolbar-grow">
            <input
              type="search"
              className="ds-input"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search customer by name or phone..."
              aria-label="Search customers"
            />
          </div>
          <label className="ds-checkbox">
            <input
              type="checkbox"
              checked={onlyOutstanding}
              onChange={(e) => onToggleOutstanding(e.target.checked)}
            />
            <span>Udhaar due only</span>
          </label>
          <label className="ds-checkbox">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => onToggleArchived(e.target.checked)}
            />
            <span>Show archived</span>
          </label>
        </div>

        {loading ? (
          <StateBanner kind="loading" message="Loading customers..." />
        ) : visibleCustomers.length === 0 ? (
          <StateBanner
            kind="empty"
            message={
              search
                ? `No ${includeArchived ? '' : 'active '}customers matched "${search}".`
                : onlyOutstanding
                  ? 'No customers currently have an outstanding udhaar balance.'
                  : 'No customers yet. Add your first customer above to start tracking udhaar and repayments.'
            }
          />
        ) : (
          <>
            <ul className="ds-list">
              {visibleCustomers.map((cust) => {
                const owesMoney = cust.balancePaise > 0;
                const statusTone = cust.archivedAt
                  ? 'warning'
                  : owesMoney
                    ? 'error'
                    : 'success';
                const statusLabel = cust.archivedAt
                  ? 'Archived'
                  : owesMoney
                    ? 'Udhaar Due'
                    : 'Settled';

                return (
                  <li key={cust.id} className="ds-list-item">
                    <div>
                      <div className="ds-actions">
                        <strong>{cust.name}</strong>
                        <Badge tone={statusTone}>{statusLabel}</Badge>
                      </div>
                      <div className="ds-chat-meta">
                        {cust.phone && (
                          <span className="ds-actions" style={{ gap: '0.2rem' }}>
                            <Phone size={12} aria-hidden="true" />
                            {cust.phone}
                          </span>
                        )}
                        <span>Last activity: {formatShortDate(cust.lastTransactionAt)}</span>
                      </div>
                    </div>

                    <div className="ds-actions">
                      <span
                        className={`ds-amount ${owesMoney ? 'ds-amount--credit' : 'ds-amount--repayment'}`}
                      >
                        {formatPaiseToRupees(cust.balancePaise)}
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onSelectCustomer(cust.id)}
                      >
                        <span>Open Khata</span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>

            {pagination && pagination.totalPages > 1 && (
              <div className="ds-pagination" aria-label="Customer Pagination">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pagination.page <= 1}
                  onClick={() => onPageChange(pagination.page - 1)}
                >
                  Previous
                </Button>
                <span className="ds-muted">
                  Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => onPageChange(pagination.page + 1)}
                >
                  Next
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
