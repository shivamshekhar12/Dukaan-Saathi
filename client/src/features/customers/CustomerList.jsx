import React from 'react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';

export function CustomerList({
  customers,
  pagination,
  search,
  includeArchived,
  loading,
  onSearchChange,
  onToggleArchived,
  onPageChange,
  onSelectCustomer,
}) {
  return (
    <Card aria-label="Customer List" title="Customers">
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
              checked={includeArchived}
              onChange={(e) => onToggleArchived(e.target.checked)}
            />
            <span>Show archived</span>
          </label>
        </div>

        {loading ? (
          <StateBanner kind="loading" message="Loading customers..." />
        ) : customers.length === 0 ? (
          <StateBanner
            kind="empty"
            message={
              search
                ? `No ${includeArchived ? '' : 'active '}customers matched "${search}".`
                : 'No customers yet. Add your first customer above to start tracking credit and repayments.'
            }
          />
        ) : (
          <>
            <ul className="ds-list">
              {customers.map((cust) => (
                <li key={cust.id} className="ds-list-item">
                  <div>
                    <div className="ds-actions">
                      <strong>{cust.name}</strong>
                      {cust.archivedAt && <Badge tone="warning">Archived</Badge>}
                    </div>
                    {cust.phone && <div className="ds-muted">{cust.phone}</div>}
                  </div>
                  <div className="ds-actions">
                    <span className="ds-amount">{formatPaiseToRupees(cust.balancePaise)}</span>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onSelectCustomer(cust.id)}
                    >
                      Open Profile
                    </Button>
                  </div>
                </li>
              ))}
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
