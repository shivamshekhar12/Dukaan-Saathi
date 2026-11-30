import React from 'react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';

export function RecentTransactionsList({
  transactions,
  pagination,
  loading,
  error,
  onPageChange,
}) {
  return (
    <Card aria-label="Recent Transactions" title="Recent Store Transactions">
      <div className="ds-stack ds-stack--sm">
        {error && <StateBanner kind="error" message={error} />}

        {loading ? (
          <StateBanner kind="loading" message="Loading recent transactions..." />
        ) : transactions.length === 0 ? (
          <StateBanner
            kind="empty"
            message="No transactions recorded yet for this store."
          />
        ) : (
          <>
            <ul className="ds-list">
              {transactions.map((txn) => (
                <li key={txn.id} className="ds-list-item">
                  <div>
                    <div className="ds-actions">
                      <strong>{txn.type}</strong>
                      {txn.customerName && <span>— {txn.customerName}</span>}
                      {txn.isReversal && <Badge tone="warning">Reversal</Badge>}
                      {txn.isReversed && <Badge tone="error">Reversed</Badge>}
                    </div>
                    <div className="ds-muted">
                      {txn.occurredAt}
                      {txn.description ? ` — ${txn.description}` : ''}
                    </div>
                  </div>
                  <span className="ds-amount">
                    {txn.isReversal ? '-' : ''}
                    {formatPaiseToRupees(txn.amountPaise)}
                  </span>
                </li>
              ))}
            </ul>

            {pagination && pagination.totalPages > 1 && (
              <div className="ds-pagination" aria-label="Recent Transactions Pagination">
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
