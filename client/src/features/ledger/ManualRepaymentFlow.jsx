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
  const [amountInput, setAmountInput] = useState('');
  const [description, setDescription] = useState('');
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
        message="Restore this customer to record new repayments."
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
      type: 'repayment',
      customer_id: customer.id,
      amount_paise: amountPaise,
      description: description.trim() || 'Manual repayment',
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
      setError(err?.message || 'Failed to record repayment');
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
    <Card aria-label="Manual Repayment" title="Record Manual Repayment">
      <div className="ds-stack">
        {!draft ? (
          <form className="ds-stack ds-stack--sm" onSubmit={handlePrepare}>
            <div className="ds-grid-2">
              <FormField id="repay-amount" label="Repayment Amount (₹) *">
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

              <FormField id="repay-desc" label="Description (Optional)">
                <input
                  id="repay-desc"
                  type="text"
                  className="ds-input"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Cash repayment"
                />
              </FormField>
            </div>

            {error && <StateBanner kind="error" message={error} />}

            <div className="ds-actions">
              <Button type="submit" variant="primary">
                Review Repayment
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
