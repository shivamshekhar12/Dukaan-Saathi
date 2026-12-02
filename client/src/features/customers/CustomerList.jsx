import React from 'react';
import { ChevronRight, Phone } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { formatIstShortDate, getTodayIstDate } from '../../services/dateTimeUtils.js';
import { sanitizePhoneForTel } from '../../utils/phoneUtils.js';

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
                  ? 'neutral'
                  : owesMoney
                    ? 'warning'
                    : 'success';
                const statusLabel = cust.archivedAt
                  ? 'Archived'
                  : owesMoney
                    ? 'Udhaar Due'
                    : 'Settled';

                return (
                  <li
                    key={cust.id}
                    className="ds-list-item ds-customer-card"
                    role="button"
                    tabIndex={0}
                    aria-label={`Open Khata for ${cust.name}, balance ${formatPaiseToRupees(cust.balancePaise)}`}
                    onClick={() => onSelectCustomer(cust.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectCustomer(cust.id);
                      }
                    }}
                  >
                    <div>
                      <div className="ds-actions">
                        <strong>{cust.name}</strong>
                        <Badge tone={statusTone}>{statusLabel}</Badge>
                        {owesMoney && cust.dueDate && cust.dueDate < getTodayIstDate() && (
                          <Badge tone="error">Overdue</Badge>
                        )}
                      </div>
                      <div className="ds-chat-meta">
                        {cust.phone && (
                          <span className="ds-actions" style={{ gap: '0.2rem' }}>
                            <Phone size={12} aria-hidden="true" />
                            {cust.phone}
                          </span>
                        )}
                        <span>
                          Last activity:{' '}
                          {cust.lastTransactionAt
                            ? formatIstShortDate(cust.lastTransactionAt)
                            : 'No transactions yet'}
                        </span>
                      </div>
                    </div>

                    <div className="ds-actions">
                      {sanitizePhoneForTel(cust.phone) && (
                        <a
                          href={`tel:${sanitizePhoneForTel(cust.phone)}`}
                          className="ds-btn ds-btn--ghost ds-btn--sm"
                          aria-label={`Call ${cust.name}`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Phone size={15} aria-hidden="true" />
                        </a>
                      )}
                      <span
                        className={`ds-amount ${owesMoney ? 'ds-tx-amount--orange' : 'ds-tx-amount--green'}`}
                      >
                        {formatPaiseToRupees(cust.balancePaise)}
                      </span>
                      <ChevronRight size={18} color="var(--ds-text-muted)" aria-hidden="true" />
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
