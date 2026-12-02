import React, { useEffect, useMemo, useState } from 'react';
import { FileText, Paperclip, Pencil, RotateCcw } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { loadBusinessData } from '../../services/businessStore.js';
import { formatPaiseToRupees } from '../../services/commandService.js';
import {
  formatIsoToIstDate,
  formatIstTime,
  getTodayIstDate,
} from '../../services/dateTimeUtils.js';
import { getTransactionPresentation } from '../../services/transactionPresentation.js';
import {
  generateIdempotencyKey,
  transactionService,
} from '../../services/transactionService.js';
import { InvoicePreviewModal } from '../billing/InvoicePreviewModal.jsx';
import { AttachmentZoomModal } from './AttachmentPicker.jsx';
import { EditTransactionModal } from './EditTransactionModal.jsx';
import { TransactionTypeIcon } from './TransactionIcon.jsx';

function formatDateSeparator(dateKey) {
  const todayKey = getTodayIstDate();
  const yesterday = formatIsoToIstDate(new Date(Date.now() - 86400000));
  if (dateKey === todayKey) return 'Today';
  if (dateKey === yesterday) return 'Yesterday';

  const d = new Date(`${dateKey}T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return dateKey;
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

export function KhataConversation({
  transactions,
  customers = [],
  user = null,
  store = null,
  pagination,
  loading,
  onPageChange,
  onReversed,
}) {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [reviewingTxn, setReviewingTxn] = useState(null);
  const [editingTxn, setEditingTxn] = useState(null);
  const [invoiceTxn, setInvoiceTxn] = useState(null);
  const [zoomImageUrl, setZoomImageUrl] = useState(null);
  const [attachments, setAttachments] = useState({});
  const [editNotice, setEditNotice] = useState('');
  const [reason, setReason] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    loadBusinessData(user?.id, store?.id)
      .then((b) => setAttachments(b?.attachments || {}))
      .catch(() => {});
  }, [user?.id, store?.id, transactions]);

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
      setEditNotice('Transaction reversed cleanly with linked audit entry.');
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
      const key = formatIsoToIstDate(txn.occurredAt) || 'Unknown Date';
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
      subtitle="Green: Repayment / Transfer In · Orange: Udhaar Given · Blue: Sales · Purple: Purchase · Grey: Reversed"
    >
      <div className="ds-stack">
        {editNotice && <StateBanner kind="success" message={editNotice} />}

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
                    const isLeft = txn.type === 'repayment';
                    const sideClass = isLeft ? 'ds-chat-row--left' : 'ds-chat-row--right';
                    const pres = getTransactionPresentation(txn);
                    const canModify = !txn.isReversal && !txn.isReversed;

                    return (
                      <div key={txn.id} className={`ds-chat-row ${sideClass}`}>
                        <div className={`ds-chat-bubble ${pres.colorClass}`}>
                          <div className="ds-row">
                            <span
                              className={`ds-amount ds-tx-amount--${pres.tone}`}
                              style={{ fontSize: 'var(--ds-text-lg)' }}
                            >
                              {pres.signPrefix}
                              {formatPaiseToRupees(txn.amountPaise)}
                            </span>
                            <div className="ds-actions">
                              <Badge tone={pres.badgeTone}>
                                <span className="ds-actions" style={{ gap: '0.25rem' }}>
                                  <TransactionTypeIcon iconKey={pres.iconKey} size={13} />
                                  {pres.label}
                                </span>
                              </Badge>
                              {txn.paymentMethod && (
                                <Badge tone="info">{txn.paymentMethod.toUpperCase()}</Badge>
                              )}
                              {pres.meta.edited && <Badge tone="neutral">Edited</Badge>}
                              {pres.meta.purchaseStatus === 'purchased' && (
                                <Badge tone="purple">Purchased</Badge>
                              )}
                              {pres.meta.quantity && (
                                <Badge tone="neutral">Qty: {pres.meta.quantity}</Badge>
                              )}
                            </div>
                          </div>

                          <div>{pres.cleanDescription}</div>

                          <div className="ds-row">
                            <span className="ds-chat-meta">
                              {group.dateKey} &middot; {formatIstTime(txn.occurredAt)} IST
                            </span>

                            {canModify && (
                              <div className="ds-actions ds-no-print">
                                {attachments[txn.id] && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label="View attached bill photo"
                                    onClick={() => setZoomImageUrl(attachments[txn.id])}
                                  >
                                    <Paperclip size={14} aria-hidden="true" />
                                    <span>Receipt</span>
                                  </Button>
                                )}
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label="View printable bill"
                                  onClick={() => setInvoiceTxn(txn)}
                                >
                                  <FileText size={14} aria-hidden="true" />
                                  <span>Bill</span>
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label={`Edit transaction ${pres.cleanDescription}`}
                                  onClick={() => {
                                    setEditNotice('');
                                    setEditingTxn(txn);
                                  }}
                                >
                                  <Pencil size={14} aria-hidden="true" />
                                  <span>Edit</span>
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => startReview(txn)}
                                >
                                  <RotateCcw size={14} aria-hidden="true" />
                                  <span>Reverse</span>
                                </Button>
                              </div>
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

      {editingTxn && (
        <EditTransactionModal
          transaction={editingTxn}
          customers={customers}
          user={user}
          store={store}
          onClose={() => setEditingTxn(null)}
          onSaved={async () => {
            setEditingTxn(null);
            setEditNotice('Transaction updated via audit trail and balances recalculated.');
            await onReversed?.();
          }}
        />
      )}

      <InvoicePreviewModal
        open={Boolean(invoiceTxn)}
        transaction={invoiceTxn}
        store={store}
        customerPhone={customers.find((c) => c.id === invoiceTxn?.customerId)?.phone || null}
        onClose={() => setInvoiceTxn(null)}
      />

      <AttachmentZoomModal
        imageUrl={zoomImageUrl}
        onClose={() => setZoomImageUrl(null)}
      />
    </Card>
  );
}
