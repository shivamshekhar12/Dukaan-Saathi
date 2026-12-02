import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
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

function getDateKey(iso) {
  if (!iso) return 'Unknown Date';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function formatDateSeparator(dateKey) {
  const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const yesterday = new Date(Date.now() - 86400000).toLocaleDateString('en-CA', {
    timeZone: 'Asia/Kolkata',
  });
  if (dateKey === todayKey) return 'Today';
  if (dateKey === yesterday) return 'Yesterday';

  const d = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateKey;
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

function cleanDisplayDescription(desc) {
  if (!desc) return 'General Items';
  return desc.replace(/^\[(UPI|Cash)\]\s*/i, '').trim() || 'General Items';
}

export function KhataConversation({
  transactions,
  pagination,
  loading,
  onPageChange,
  onReversed,
}) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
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

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = transactions.filter((txn) => {
      if (typeFilter !== 'all' && txn.type !== typeFilter) return false;
      if (q) {
        const hay = `${txn.description || ''} ${txn.type} ${txn.occurredAt}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Show chronological order within the page so conversation reads naturally top-to-bottom
    const ordered = [...filtered].reverse();
    const groups = [];
    for (const txn of ordered) {
      const key = getDateKey(txn.occurredAt);
      let lastGroup = groups[groups.length - 1];
      if (!lastGroup || lastGroup.dateKey !== key) {
        lastGroup = { dateKey: key, label: formatDateSeparator(key), items: [] };
        groups.push(lastGroup);
      }
      lastGroup.items.push(txn);
    }
    return groups;
  }, [transactions, search, typeFilter]);

  return (
    <Card
      aria-label="Customer Khata History"
      title="Khata Transaction History"
      subtitle="Left (Green): Repayment received from customer · Right (Red): Udhaar given to customer"
    >
      <div className="ds-stack">
        <div className="ds-toolbar ds-no-print">
          <div className="ds-toolbar-grow">
            <input
              type="search"
              className="ds-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search items or notes..."
              aria-label="Search customer transactions"
            />
          </div>
          <select
            className="ds-select"
            style={{ width: 'auto', minWidth: '150px' }}
            aria-label="Filter transaction type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
          >
            <option value="all">All entries</option>
            <option value="credit">Udhaar (Credit)</option>
            <option value="repayment">Repayments</option>
          </select>
        </div>

        {loading ? (
          <StateBanner kind="loading" message="Loading khata history..." />
        ) : grouped.length === 0 ? (
          <StateBanner
            kind="empty"
            message={
              transactions.length === 0
                ? 'No transactions recorded for this customer yet.'
                : 'No entries match your search or filter.'
            }
          />
        ) : (
          <div className="ds-stack ds-stack--sm">
            {grouped.map((group) => (
              <div key={group.dateKey}>
                <div className="ds-date-separator">
                  <span>{group.label}</span>
                </div>

                <div className="ds-chat-list">
                  {group.items.map((txn) => {
                    const isRepayment = txn.type === 'repayment';
                    const sideClass = isRepayment ? 'ds-chat-row--left' : 'ds-chat-row--right';
                    const bubbleClass = isRepayment
                      ? 'ds-chat-bubble--repayment'
                      : 'ds-chat-bubble--credit';
                    const amountClass = isRepayment
                      ? 'ds-amount--repayment'
                      : 'ds-amount--credit';
                    const canReverse = !txn.isReversal && !txn.isReversed;

                    return (
                      <div key={txn.id} className={`ds-chat-row ${sideClass}`}>
                        <div className={`ds-chat-bubble ${bubbleClass}`}>
                          <div className="ds-row">
                            <span
                              className={`ds-amount ${amountClass}`}
                              style={{ fontSize: 'var(--ds-text-lg)' }}
                            >
                              {txn.isReversal ? '-' : ''}
                              {formatPaiseToRupees(txn.amountPaise)}
                            </span>
                            <div className="ds-actions">
                              <Badge tone={isRepayment ? 'success' : 'error'}>
                                {isRepayment ? 'Received' : 'Udhaar Given'}
                              </Badge>
                              {txn.paymentMethod && (
                                <Badge tone="info">{txn.paymentMethod.toUpperCase()}</Badge>
                              )}
                              {txn.isReversal && <Badge tone="warning">Reversal</Badge>}
                              {txn.isReversed && <Badge tone="neutral">Reversed</Badge>}
                            </div>
                          </div>

                          <div>{cleanDisplayDescription(txn.description)}</div>

                          <div className="ds-row">
                            <span className="ds-chat-meta">
                              {group.dateKey} &middot; {formatTime(txn.occurredAt)}
                            </span>

                            {canReverse && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="ds-no-print"
                                onClick={() => startReview(txn)}
                              >
                                <RotateCcw size={14} aria-hidden="true" />
                                <span>Reverse</span>
                              </Button>
                            )}
                          </div>

                          {reviewingTxn?.id === txn.id && (
                            <Card as="div" tone="warning" className="ds-no-print">
                              <div className="ds-stack ds-stack--sm">
                                <p style={{ margin: 0 }}>
                                  <strong>Confirm Reversal:</strong> Create a linked counter-entry for{' '}
                                  <span className="ds-amount">
                                    {formatPaiseToRupees(txn.amountPaise)}
                                  </span>?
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
                                    size="sm"
                                    loading={submitting}
                                    onClick={handleConfirmReverse}
                                  >
                                    {submitting ? 'Reversing...' : 'Confirm Reversal'}
                                  </Button>
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => setReviewingTxn(null)}
                                    disabled={submitting}
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </div>
                            </Card>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {pagination && pagination.totalPages > 1 && (
          <div className="ds-pagination ds-no-print" aria-label="Transaction Pagination">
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
      </div>
    </Card>
  );
}
