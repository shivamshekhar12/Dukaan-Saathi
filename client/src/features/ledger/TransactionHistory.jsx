import React, { useState } from 'react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import {
  generateIdempotencyKey,
  transactionService,
} from '../../services/transactionService.js';

export function TransactionHistory({
  transactions,
  pagination,
  loading,
  onPageChange,
  onReversed,
}) {
  const [reviewingTxn, setReviewingTxn] = useState(null);
  const [reason, setReason] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  function startReview(txn) {
    setReviewingTxn(txn);
    setReason('');
    setIdempotencyKey(generateIdempotencyKey());
    setError('');
  }

  async function handleConfirmReverse() {
    if (!reviewingTxn || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      await transactionService.reverseTransaction(reviewingTxn.id, {
        description: reason.trim() || null,
        idempotency_key: idempotencyKey,
      });
      setReviewingTxn(null);
      setReason('');
      setIdempotencyKey('');
      await onReversed();
    } catch (err) {
      setError(err?.message || 'Failed to reverse transaction');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card aria-label="Transaction History" title="Transaction History">
      <div className="ds-stack ds-stack--sm">
        {loading ? (
          <StateBanner kind="loading" message="Loading transactions..." />
        ) : transactions.length === 0 ? (
          <StateBanner
            kind="empty"
            message="No transactions recorded for this customer yet."
          />
        ) : (
          <>
            <ul className="ds-list">
              {transactions.map((txn) => {
                const canReverse = !txn.isReversal && !txn.isReversed;
                return (
                  <li key={txn.id} className="ds-list-item ds-list-item--col">
                    <div className="ds-row">
                      <div>
                        <div className="ds-actions">
                          <strong>{txn.type}</strong>
                          {txn.isReversal && <Badge tone="warning">Reversal</Badge>}
                          {txn.isReversed && <Badge tone="error">Reversed</Badge>}
                        </div>
                        <div className="ds-muted">
                          {txn.occurredAt}
                          {txn.description ? ` — ${txn.description}` : ''}
                        </div>
                      </div>
                      <div className="ds-actions">
                        <span className="ds-amount">
                          {txn.isReversal ? '-' : ''}
                          {formatPaiseToRupees(txn.amountPaise)}
                        </span>
                        {canReverse && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => startReview(txn)}
                          >
                            Reverse
                          </Button>
                        )}
                      </div>
                    </div>

                    {reviewingTxn?.id === txn.id && (
                      <Card as="div" tone="warning">
                        <div className="ds-stack ds-stack--sm">
                          <p style={{ margin: 0 }}>
                            <strong>Confirm Reversal:</strong> Create a linked reversal counter-entry for{' '}
                            <strong>{txn.type}</strong> of{' '}
                            <span className="ds-amount">{formatPaiseToRupees(txn.amountPaise)}</span>?
                          </p>
                          <FormField id={`reverse-reason-${txn.id}`} label="Reason (Optional)">
                            <input
                              id={`reverse-reason-${txn.id}`}
                              type="text"
                              className="ds-input"
                              value={reason}
                              onChange={(e) => setReason(e.target.value)}
                              placeholder="Reason for reversal (optional)"
                              disabled={submitting}
                            />
                          </FormField>
                          {error && <StateBanner kind="error" message={error} />}
                          <div className="ds-actions">
                            <Button
                              variant="danger"
                              loading={submitting}
                              onClick={handleConfirmReverse}
                            >
                              {submitting ? 'Reversing...' : 'Confirm Reversal'}
                            </Button>
                            <Button
                              variant="secondary"
                              onClick={() => setReviewingTxn(null)}
                              disabled={submitting}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      </Card>
                    )}
                  </li>
                );
              })}
            </ul>

            {pagination && pagination.totalPages > 1 && (
              <div className="ds-pagination" aria-label="Transaction Pagination">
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
