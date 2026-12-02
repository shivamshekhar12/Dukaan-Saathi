import React, { useState } from 'react';
import { FileText, Pencil, RotateCcw } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { formatIstDateTime } from '../../services/dateTimeUtils.js';
import { getTransactionPresentation } from '../../services/transactionPresentation.js';
import {
  generateIdempotencyKey,
  transactionService,
} from '../../services/transactionService.js';
import { InvoicePreviewModal } from '../billing/InvoicePreviewModal.jsx';
import { EditTransactionModal } from '../ledger/EditTransactionModal.jsx';
import { TransactionTypeIcon } from '../ledger/TransactionIcon.jsx';

export function RecentTransactionsList({
  transactions,
  customers = [],
  user = null,
  store = null,
  pagination,
  loading,
  error,
  onPageChange,
  onTransactionChanged,
}) {
  const [editingTxn, setEditingTxn] = useState(null);
  const [invoiceTxn, setInvoiceTxn] = useState(null);
  const [actionNotice, setActionNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [reversingId, setReversingId] = useState(null);

  async function handleQuickReverse(txn) {
    if (reversingId) return;
    setReversingId(txn.id);
    setActionError('');
    setActionNotice('');
    try {
      await transactionService.reverseTransaction(txn.id, {
        description: `Reversed from dashboard (${txn.id})`,
        occurred_at: txn.occurredAt,
        idempotency_key: generateIdempotencyKey(),
      });
      setActionNotice('Transaction reversed and totals recalculated.');
      await onTransactionChanged?.();
    } catch (err) {
      setActionError(err?.message || 'Failed to reverse transaction');
    } finally {
      setReversingId(null);
    }
  }

  return (
    <Card aria-label="Recent Transactions" title="Recent Store Transactions">
      <div className="ds-stack ds-stack--sm">
        {error && <StateBanner kind="error" message={error} />}
        {actionError && <StateBanner kind="error" message={actionError} />}
        {actionNotice && <StateBanner kind="success" message={actionNotice} />}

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
              {transactions.map((txn) => {
                const pres = getTransactionPresentation(txn);
                const canModify = !txn.isReversal && !txn.isReversed;

                return (
                  <li key={txn.id} className={`ds-list-item ${pres.colorClass}`}>
                    <div>
                      <div className="ds-actions">
                        <Badge tone={pres.badgeTone}>
                          <span className="ds-actions" style={{ gap: '0.25rem' }}>
                            <TransactionTypeIcon iconKey={pres.iconKey} size={13} />
                            {pres.label}
                          </span>
                        </Badge>
                        {txn.customerName && <strong>{txn.customerName}</strong>}
                        {pres.meta.edited && <Badge tone="neutral">Edited</Badge>}
                        {pres.meta.purchaseStatus === 'purchased' && (
                          <Badge tone="purple">Purchased</Badge>
                        )}
                      </div>
                      <div className="ds-muted" style={{ marginTop: '0.2rem' }}>
                        <span>{formatIstDateTime(txn.occurredAt)} IST</span>
                        {pres.cleanDescription ? ` — ${pres.cleanDescription}` : ''}
                      </div>
                    </div>

                    <div className="ds-actions">
                      <span className={`ds-amount ds-tx-amount--${pres.tone}`}>
                        {pres.signPrefix}
                        {formatPaiseToRupees(txn.amountPaise)}
                      </span>
                      {canModify && (
                        <>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`View bill for ${pres.label}`}
                            onClick={() => setInvoiceTxn(txn)}
                          >
                            <FileText size={14} aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Edit ${pres.label} transaction`}
                            onClick={() => {
                              setActionNotice('');
                              setActionError('');
                              setEditingTxn(txn);
                            }}
                          >
                            <Pencil size={14} aria-hidden="true" />
                            <span>Edit</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Reverse ${pres.label} transaction`}
                            loading={reversingId === txn.id}
                            onClick={() => handleQuickReverse(txn)}
                          >
                            <RotateCcw size={14} aria-hidden="true" />
                          </Button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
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

      {editingTxn && (
        <EditTransactionModal
          transaction={editingTxn}
          customers={customers}
          user={user}
          store={store}
          onClose={() => setEditingTxn(null)}
          onSaved={async () => {
            setEditingTxn(null);
            setActionNotice('Changes saved via audit trail and balances updated.');
            await onTransactionChanged?.();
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
    </Card>
  );
}
