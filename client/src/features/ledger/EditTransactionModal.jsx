import React, { useEffect, useState } from 'react';
import { Pencil, X } from 'lucide-react';
import { Button } from '../../components/Button.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import {
  loadBusinessData,
  removeAttachment,
  saveAttachment,
} from '../../services/businessStore.js';
import { parseRupeesInputToPaise } from '../../services/commandService.js';
import { AttachmentPicker } from './AttachmentPicker.jsx';
import {
  fromIstDateTimeLocalInput,
  toIstDateTimeLocalInput,
} from '../../services/dateTimeUtils.js';
import {
  extractBillMetadata,
  formatBillDescription,
} from '../../services/transactionPresentation.js';
import {
  generateIdempotencyKey,
  transactionService,
} from '../../services/transactionService.js';

const EDIT_KIND_OPTIONS = [
  { id: 'credit', label: 'Udhaar Given', type: 'credit', needsCustomer: true },
  { id: 'repayment', label: 'Udhaar Received (Repayment)', type: 'repayment', needsCustomer: true },
  { id: 'sale_cash', label: 'Cash Sale', type: 'sale', paymentMethod: 'cash', needsCustomer: false },
  { id: 'sale_upi', label: 'UPI Sale', type: 'sale', paymentMethod: 'upi', needsCustomer: false },
  { id: 'purchase', label: 'Purchase', type: 'purchase', needsCustomer: false },
  { id: 'expense', label: 'Expense', type: 'expense', needsCustomer: false },
  { id: 'transfer_in', label: 'Money Transfer (Incoming)', type: 'repayment', transferDirection: 'in', needsCustomer: true },
  { id: 'transfer_out', label: 'Money Transfer (Outgoing)', type: 'expense', transferDirection: 'out', needsCustomer: false },
];

function inferKindFromTransaction(txn) {
  const meta = extractBillMetadata(txn?.description);
  if (meta.transferDirection === 'in') return 'transfer_in';
  if (meta.transferDirection === 'out') return 'transfer_out';
  if (txn?.type === 'sale') {
    return (txn.paymentMethod || '').toLowerCase() === 'upi' ? 'sale_upi' : 'sale_cash';
  }
  return txn?.type || 'sale_cash';
}

export function EditTransactionModal({
  transaction,
  customers = [],
  user = null,
  store = null,
  onSaved,
  onClose,
}) {
  const meta = extractBillMetadata(transaction?.description);
  const [kindId, setKindId] = useState(() => inferKindFromTransaction(transaction));
  const [customerId, setCustomerId] = useState(transaction?.customerId || '');
  const [amountInput, setAmountInput] = useState(
    String((Number(transaction?.amountPaise || 0)) / 100)
  );
  const [description, setDescription] = useState(meta.cleanText || '');
  const [paymentMethod, setPaymentMethod] = useState(transaction?.paymentMethod || 'cash');
  const [dateTimeLocal, setDateTimeLocal] = useState(() =>
    toIstDateTimeLocalInput(transaction?.occurredAt)
  );
  const [attachmentDataUrl, setAttachmentDataUrl] = useState(null);
  const [idempotencyKey] = useState(() => generateIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!transaction?.id) return;
    loadBusinessData(user?.id, store?.id)
      .then((b) => {
        if (b?.attachments?.[transaction.id]) {
          setAttachmentDataUrl(b.attachments[transaction.id]);
        }
      })
      .catch(() => {});
  }, [transaction?.id, user?.id, store?.id]);

  if (!transaction) return null;

  const selectedKind =
    EDIT_KIND_OPTIONS.find((k) => k.id === kindId) || EDIT_KIND_OPTIONS[0];
  const requiresCustomer = selectedKind.needsCustomer;
  const showPaymentMethod =
    selectedKind.id !== 'sale_cash' &&
    selectedKind.id !== 'sale_upi' &&
    selectedKind.type !== 'credit';

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    setError('');

    const amountPaise = parseRupeesInputToPaise(amountInput);
    if (!amountPaise) {
      setError('Enter a valid positive rupee amount (max 2 decimal places).');
      return;
    }
    if (requiresCustomer && !customerId) {
      setError('Please select a customer for this transaction.');
      return;
    }

    const effectiveMethod =
      selectedKind.paymentMethod || (showPaymentMethod ? paymentMethod : null);
    const nextOccurredAt = fromIstDateTimeLocalInput(dateTimeLocal);
    const formattedDesc = formatBillDescription({
      item: description.trim() || 'Corrected Entry',
      purchaseStatus: meta.purchaseStatus,
      quantity: meta.quantity,
      paymentMethod: selectedKind.transferDirection ? null : effectiveMethod,
      transferDirection: selectedKind.transferDirection || null,
      isEdited: true,
    });

    setSubmitting(true);
    try {
      const res = await transactionService.editTransaction(transaction.id, {
        type: selectedKind.type,
        customer_id: requiresCustomer ? customerId : null,
        amount_paise: amountPaise,
        description: formattedDesc,
        payment_method: effectiveMethod,
        occurred_at: nextOccurredAt,
        original_occurred_at: transaction.occurredAt,
        idempotency_key: idempotencyKey,
      });
      const newTxnId = res?.transaction?.id || transaction.id;
      if (attachmentDataUrl) {
        await saveAttachment(user?.id, store?.id, newTxnId, attachmentDataUrl).catch(() => {});
      } else {
        await removeAttachment(user?.id, store?.id, transaction.id).catch(() => {});
      }
      await onSaved?.(res);
    } catch (err) {
      setError(err?.message || 'Failed to save transaction changes.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="ds-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Edit Transaction Message"
    >
      <div className="ds-modal ds-stack">
        <div className="ds-row">
          <div className="ds-actions">
            <Pencil size={18} color="var(--ds-primary)" aria-hidden="true" />
            <h2 className="ds-card-title">Edit Transaction</h2>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={submitting} aria-label="Close edit dialog">
            <X size={18} aria-hidden="true" />
          </Button>
        </div>

        <StateBanner
          kind="info"
          message="For financial safety, saving creates a linked reversal of the old entry plus your corrected entry."
        />

        <form className="ds-stack" onSubmit={handleSubmit}>
          <FormField id="edit-msg-kind" label="Transaction Type *">
            <select
              id="edit-msg-kind"
              className="ds-select"
              value={kindId}
              onChange={(e) => setKindId(e.target.value)}
              disabled={submitting}
            >
              {EDIT_KIND_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </FormField>

          {requiresCustomer && (
            <FormField id="edit-msg-customer" label="Customer *">
              <select
                id="edit-msg-customer"
                className="ds-select"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                disabled={submitting}
                required
              >
                <option value="">-- Select customer --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </FormField>
          )}

          <div className="ds-grid-2">
            <FormField id="edit-msg-amount" label="Amount (₹) *">
              <input
                id="edit-msg-amount"
                type="text"
                inputMode="decimal"
                className="ds-input"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                disabled={submitting}
                required
              />
            </FormField>

            <FormField id="edit-msg-datetime" label="Date & Time (IST) *">
              <input
                id="edit-msg-datetime"
                type="datetime-local"
                className="ds-input"
                value={dateTimeLocal}
                onChange={(e) => setDateTimeLocal(e.target.value)}
                disabled={submitting}
                required
              />
            </FormField>
          </div>

          {showPaymentMethod && (
            <FormField id="edit-msg-pm" label="Payment Mode">
              <select
                id="edit-msg-pm"
                className="ds-select"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                disabled={submitting}
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
              </select>
            </FormField>
          )}

          <FormField id="edit-msg-desc" label="Description / Item Notes">
            <input
              id="edit-msg-desc"
              type="text"
              className="ds-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Rice 10kg, Kirana items"
              disabled={submitting}
            />
          </FormField>

          <AttachmentPicker
            value={attachmentDataUrl}
            onChange={setAttachmentDataUrl}
            disabled={submitting}
          />

          {error && <StateBanner kind="error" message={error} />}

          <div className="ds-actions">
            <Button type="submit" variant="primary" loading={submitting} disabled={submitting}>
              {submitting ? 'Saving Changes...' : 'Save Changes'}
            </Button>
            <Button variant="ghost" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
