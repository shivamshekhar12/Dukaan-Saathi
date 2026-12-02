import React, { useState } from 'react';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { parseRupeesInputToPaise } from '../../services/commandService.js';
import { requiresAdditionalConfirmation } from '../../services/speechService.js';
import {
  generateIdempotencyKey,
  transactionService,
} from '../../services/transactionService.js';
import { AmountReadback } from '../confirmation/AmountReadback.jsx';
import { ConfirmationActions } from '../confirmation/ConfirmationActions.jsx';
import { TransactionPreview } from '../confirmation/TransactionPreview.jsx';

export function ManualRepaymentFlow({ customer, speechStatus, onRecorded }) {
  const [entryType, setEntryType] = useState('repayment');
  const [amountInput, setAmountInput] = useState('');
  const [description, setDescription] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [draft, setDraft] = useState(null);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [largeAmountChecked, setLargeAmountChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (customer.archivedAt) {
    return (
      <StateBanner
        kind="warning"
        message="Restore this customer to record new credit or repayments."
      />
    );
  }

  function handlePrepare(e) {
    e.preventDefault();
    setError('');
    const amountPaise = parseRupeesInputToPaise(amountInput);
    if (!amountPaise) {
      setError('Enter a valid positive rupee amount (max 2 decimal places).');
      return;
    }

    setDraft({
      type: entryType,
      customer_id: customer.id,
      amount_paise: amountPaise,
      description:
        description.trim() || (entryType === 'credit' ? 'General Items' : 'Payment received'),
      payment_method: entryType === 'repayment' ? paymentMethod : null,
      occurred_at: null,
    });
    setIdempotencyKey(generateIdempotencyKey());
    setLargeAmountChecked(false);
    setIsEditing(false);
  }

  async function handleConfirm() {
    if (!draft || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await transactionService.confirmTransaction({
        ...draft,
        idempotency_key: idempotencyKey,
      });
      setDraft(null);
      setIdempotencyKey('');
      setAmountInput('');
      setDescription('');
      await onRecorded(res);
    } catch (err) {
      setError(err?.message || 'Failed to record entry');
    } finally {
      setSubmitting(false);
    }
  }

  function handleCancel() {
    setDraft(null);
    setIdempotencyKey('');
    setIsEditing(false);
    setError('');
  }

  return (
    <Card aria-label="Quick Customer Entry" title="Quick Khata Entry" className="ds-no-print">
      <div className="ds-stack">
        {!draft ? (
          <form className="ds-stack ds-stack--sm" onSubmit={handlePrepare}>
            <div className="ds-actions" role="group" aria-label="Entry Type">
              <Button
                variant={entryType === 'repayment' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setEntryType('repayment')}
              >
                You Got (Repayment)
              </Button>
              <Button
                variant={entryType === 'credit' ? 'danger' : 'secondary'}
                size="sm"
                onClick={() => setEntryType('credit')}
              >
                You Gave (Udhaar)
              </Button>
            </div>

            <div className="ds-grid-2">
              <FormField id="repay-amount" label="Amount (₹) *">
                <input
                  id="repay-amount"
                  type="text"
                  className="ds-input"
                  inputMode="decimal"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="e.g. 200"
                  required
                />
              </FormField>

              <FormField id="repay-desc" label="Item / Note (Optional)">
                <input
                  id="repay-desc"
                  type="text"
                  className="ds-input"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={entryType === 'credit' ? 'e.g. Atta, Dal' : 'e.g. Cash / UPI'}
                />
              </FormField>
            </div>

            {entryType === 'repayment' && (
              <FormField id="repay-pm" label="Payment Method">
                <select
                  id="repay-pm"
                  className="ds-select"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                </select>
              </FormField>
            )}

            {error && <StateBanner kind="error" message={error} />}

            <div className="ds-actions">
              <Button type="submit" variant="primary">
                Review &amp; Confirm
              </Button>
            </div>
          </form>
        ) : (
          <>
            <TransactionPreview
              draft={draft}
              customers={[customer]}
              isEditing={isEditing}
              onSaveEdit={(updated) => {
                setDraft(updated);
                setIdempotencyKey(generateIdempotencyKey());
                setLargeAmountChecked(false);
                setIsEditing(false);
              }}
              onCancelEdit={() => setIsEditing(false)}
            />
            {!isEditing && (
              <AmountReadback
                draft={draft}
                customerName={customer.name}
                speechStatus={speechStatus}
                largeAmountChecked={largeAmountChecked}
                onToggleLargeAmount={setLargeAmountChecked}
              />
            )}
            {error && <StateBanner kind="error" message={error} />}
            {!isEditing && (
              <ConfirmationActions
                submitting={submitting}
                confirmDisabled={
                  requiresAdditionalConfirmation(
                    draft.amount_paise,
                    speechStatus?.largeAmountThresholdPaise ?? 1_000_000
                  ) && !largeAmountChecked
                }
                onEdit={() => setIsEditing(true)}
                onConfirm={handleConfirm}
                onCancel={handleCancel}
              />
            )}
          </>
        )}
      </div>
    </Card>
  );
}
