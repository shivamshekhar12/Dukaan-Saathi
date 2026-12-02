import React, { useState } from 'react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import {
  amountPaiseToWords,
  formatPaiseToRupees,
  parseRupeesInputToPaise,
} from '../../services/commandService.js';
import {
  buildOccurredAtFromDateInput,
  formatIsoToIstDate,
  formatIstDateTime,
  getTodayIstDate,
} from '../../services/dateTimeUtils.js';
import { getTransactionPresentation } from '../../services/transactionPresentation.js';

const TYPE_LABELS = {
  credit: 'Credit Sale (Udhaar)',
  repayment: 'Repayment Received',
  sale: 'Sale',
  expense: 'Business Expense',
  purchase: 'Stock Purchase',
};

const TYPE_TONES = {
  credit: 'error',
  repayment: 'success',
  sale: 'info',
  expense: 'warning',
  purchase: 'neutral',
};

export function TransactionPreview({
  draft,
  customers,
  isEditing,
  onSaveEdit,
  onCancelEdit,
  autoFilledFields = {},
}) {
  const [type, setType] = useState(draft.type);
  const [customerId, setCustomerId] = useState(draft.customer_id || '');
  const [amountInput, setAmountInput] = useState(
    String((draft.amount_paise || 0) / 100)
  );
  const [description, setDescription] = useState(draft.description || '');
  const [paymentMethod, setPaymentMethod] = useState(draft.payment_method || 'cash');
  const [dateInput, setDateInput] = useState(
    draft.occurred_at ? formatIsoToIstDate(draft.occurred_at) : getTodayIstDate()
  );
  const [editError, setEditError] = useState('');

  const matchedCustomer = customers.find((c) => c.id === draft.customer_id) || null;
  const needsCustomer = type === 'credit' || type === 'repayment';
  const supportsPaymentMethod = type === 'sale' || type === 'repayment' || type === 'expense' || type === 'purchase';

  function handleSaveLocalEdit(e) {
    e.preventDefault();
    setEditError('');
    const parsedPaise = parseRupeesInputToPaise(amountInput);
    if (!parsedPaise) {
      setEditError('Enter a valid positive rupee amount (max 2 decimal places).');
      return;
    }
    if (needsCustomer && !customerId && !draft.new_customer_name) {
      setEditError('Please select a customer for credit or repayment.');
      return;
    }

    onSaveEdit({
      ...draft,
      type,
      customer_id: needsCustomer ? customerId || null : null,
      new_customer_name: needsCustomer && !customerId ? draft.new_customer_name || null : null,
      amount_paise: parsedPaise,
      description: description.trim() || null,
      payment_method: supportsPaymentMethod ? paymentMethod : null,
      occurred_at: buildOccurredAtFromDateInput(dateInput),
    });
  }

  if (isEditing) {
    return (
      <form className="ds-stack" onSubmit={handleSaveLocalEdit} aria-label="Edit Transaction Preview">
        <h3 className="ds-card-title">Edit Transaction Details</h3>

        <FormField id="edit-txn-type" label="Transaction Type">
          <select
            id="edit-txn-type"
            className="ds-select"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            {Object.entries(TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </FormField>

        {needsCustomer && (
          <FormField id="edit-txn-customer" label="Customer">
            <select
              id="edit-txn-customer"
              className="ds-select"
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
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
          <FormField id="edit-txn-amount" label="Amount (₹)">
            <input
              id="edit-txn-amount"
              type="text"
              className="ds-input"
              inputMode="decimal"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              required
            />
          </FormField>

          <FormField id="edit-txn-date" label="Date">
            <input
              id="edit-txn-date"
              type="date"
              className="ds-input"
              value={dateInput}
              onChange={(e) => setDateInput(e.target.value)}
            />
          </FormField>
        </div>

        {supportsPaymentMethod && (
          <FormField id="edit-txn-pm" label="Payment Method">
            <select
              id="edit-txn-pm"
              className="ds-select"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
            >
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
            </select>
          </FormField>
        )}

        <FormField id="edit-txn-desc" label="Item / Description">
          <input
            id="edit-txn-desc"
            type="text"
            className="ds-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Kirana ka samaan"
          />
        </FormField>

        {editError && <StateBanner kind="error" message={editError} />}

        <div className="ds-actions">
          <Button type="submit" variant="primary">
            Apply Edits
          </Button>
          <Button variant="secondary" onClick={onCancelEdit}>
            Back
          </Button>
        </div>
      </form>
    );
  }

  const requiresCustomer = draft.type === 'credit' || draft.type === 'repayment';
  const customerLabel = requiresCustomer
    ? matchedCustomer?.name ||
      draft.new_customer_name ||
      draft.customer_name ||
      draft.customer_id ||
      'Unknown customer'
    : 'Store-level (No customer)';
  const displayDate = draft.occurred_at ? formatIstDateTime(draft.occurred_at) : getTodayIstDate();
  const pres = getTransactionPresentation(draft);

  return (
    <div className="ds-stack ds-stack--sm" aria-label="Transaction Preview">
      <div className="ds-row">
        <h3 className="ds-card-title">Confirm Transaction Preview</h3>
        <Badge tone={pres.badgeTone || TYPE_TONES[draft.type] || 'neutral'}>
          {pres.label || TYPE_LABELS[draft.type] || draft.type}
        </Badge>
      </div>

      <dl className="ds-dl">
        <dt>Customer</dt>
        <dd>{customerLabel}</dd>

        <dt>Transaction Type</dt>
        <dd>{TYPE_LABELS[draft.type] || draft.type}</dd>

        <dt>Amount (Rupees)</dt>
        <dd className="ds-amount">{formatPaiseToRupees(draft.amount_paise)}</dd>

        <dt>Amount (Words)</dt>
        <dd>{amountPaiseToWords(draft.amount_paise)}</dd>

        <dt>Item / Description</dt>
        <dd className="ds-actions">
          <span>{draft.description || 'General Items'}</span>
          {autoFilledFields.description && <Badge tone="info">Auto-filled (editable)</Badge>}
        </dd>

        <dt>Date</dt>
        <dd className="ds-actions">
          <span>{displayDate}</span>
          {autoFilledFields.date && <Badge tone="info">Today (editable)</Badge>}
        </dd>

        {draft.payment_method && (
          <>
            <dt>Payment Method</dt>
            <dd>{draft.payment_method.toUpperCase()}</dd>
          </>
        )}
      </dl>
    </div>
  );
}
