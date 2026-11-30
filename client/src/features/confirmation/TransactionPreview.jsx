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

const TYPE_LABELS = {
  credit: 'Credit (Udhaar)',
  repayment: 'Repayment (Wapas / Jama)',
  sale: 'Sale',
  expense: 'Expense',
  purchase: 'Purchase',
};

const TYPE_TONES = {
  credit: 'warning',
  repayment: 'success',
  sale: 'info',
  expense: 'error',
  purchase: 'neutral',
};

export function TransactionPreview({
  draft,
  customers,
  isEditing,
  onSaveEdit,
  onCancelEdit,
}) {
  const [type, setType] = useState(draft.type);
  const [customerId, setCustomerId] = useState(draft.customer_id || '');
  const [amountInput, setAmountInput] = useState(
    String((draft.amount_paise || 0) / 100)
  );
  const [description, setDescription] = useState(draft.description || '');
  const [editError, setEditError] = useState('');

  const matchedCustomer = customers.find((c) => c.id === draft.customer_id) || null;
  const needsCustomer = type === 'credit' || type === 'repayment';

  function handleSaveLocalEdit(e) {
    e.preventDefault();
    setEditError('');
    const parsedPaise = parseRupeesInputToPaise(amountInput);
    if (!parsedPaise) {
      setEditError('Enter a valid positive rupee amount (max 2 decimal places).');
      return;
    }
    if (needsCustomer && !customerId) {
      setEditError('Please select a customer for credit or repayment.');
      return;
    }

    onSaveEdit({
      ...draft,
      type,
      customer_id: needsCustomer ? customerId : null,
      amount_paise: parsedPaise,
      description: description.trim() || null,
    });
  }

  if (isEditing) {
    return (
      <form className="ds-stack" onSubmit={handleSaveLocalEdit} aria-label="Edit Transaction Preview">
        <h3 className="ds-card-title">Edit Draft (Not saved yet)</h3>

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

        <FormField id="edit-txn-desc" label="Description">
          <input
            id="edit-txn-desc"
            type="text"
            className="ds-input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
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
    ? matchedCustomer?.name || draft.customer_id || 'Unknown customer'
    : 'Store-level (No customer)';

  return (
    <div className="ds-stack ds-stack--sm" aria-label="Transaction Preview">
      <div className="ds-row">
        <h3 className="ds-card-title">Confirm Transaction Preview</h3>
        <Badge tone={TYPE_TONES[draft.type] || 'neutral'}>
          {TYPE_LABELS[draft.type] || draft.type}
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

        <dt>Description</dt>
        <dd>{draft.description || '—'}</dd>

        {draft.occurred_at && (
          <>
            <dt>Date</dt>
            <dd>{draft.occurred_at}</dd>
          </>
        )}
      </dl>
    </div>
  );
}
