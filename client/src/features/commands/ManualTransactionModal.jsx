import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '../../components/Button.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { parseRupeesInputToPaise } from '../../services/commandService.js';
import {
  buildOccurredAtFromDateInput,
  getTodayIstDate,
} from '../../services/dashboardService.js';
import { requiresAdditionalConfirmation } from '../../services/speechService.js';
import {
  generateIdempotencyKey,
  transactionService,
} from '../../services/transactionService.js';
import { AmountReadback } from '../confirmation/AmountReadback.jsx';
import { ConfirmationActions } from '../confirmation/ConfirmationActions.jsx';
import { TransactionPreview } from '../confirmation/TransactionPreview.jsx';

const MANUAL_OPTIONS = [
  { id: 'cash_sale', label: 'Cash Sale', type: 'sale', paymentMethod: 'cash', needsCustomer: false },
  { id: 'upi_sale', label: 'UPI Sale', type: 'sale', paymentMethod: 'upi', needsCustomer: false },
  { id: 'credit_sale', label: 'Credit Sale (Udhaar)', type: 'credit', paymentMethod: null, needsCustomer: true },
  { id: 'repayment', label: 'Customer Repayment', type: 'repayment', paymentMethod: 'cash', needsCustomer: true },
  { id: 'expense', label: 'Business Expense', type: 'expense', paymentMethod: 'cash', needsCustomer: false },
  { id: 'purchase', label: 'Purchase', type: 'purchase', paymentMethod: 'cash', needsCustomer: false },
];

export function ManualTransactionModal({
  open,
  customers,
  speechStatus,
  onConfirmed,
  onClose,
}) {
  const [optionId, setOptionId] = useState('cash_sale');
  const [customerId, setCustomerId] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [description, setDescription] = useState('');
  const [dateInput, setDateInput] = useState(() => getTodayIstDate());
  const [paymentMethod, setPaymentMethod] = useState('cash');

  const [draft, setDraft] = useState(null);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [largeAmountChecked, setLargeAmountChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const selectedOption = MANUAL_OPTIONS.find((o) => o.id === optionId) || MANUAL_OPTIONS[0];
  const matchedCustomer = customers.find((c) => c.id === (draft?.customer_id || customerId)) || null;

  function resetAndClose() {
    setDraft(null);
    setIdempotencyKey('');
    setIsEditing(false);
    setLargeAmountChecked(false);
    setError('');
    onClose();
  }

  function handleOptionChange(nextId) {
    setOptionId(nextId);
    const nextOpt = MANUAL_OPTIONS.find((o) => o.id === nextId);
    if (nextOpt?.paymentMethod) {
      setPaymentMethod(nextOpt.paymentMethod);
    }
    setError('');
  }

  function handlePreparePreview(e) {
    e.preventDefault();
    setError('');

    const amountPaise = parseRupeesInputToPaise(amountInput);
    if (!amountPaise) {
      setError('Enter a valid positive rupee amount (max 2 decimal places).');
      return;
    }
    if (selectedOption.needsCustomer && !customerId) {
      setError('Please select a customer.');
      return;
    }

    const effectivePaymentMethod =
      optionId === 'upi_sale'
        ? 'upi'
        : optionId === 'cash_sale'
          ? 'cash'
          : selectedOption.paymentMethod
            ? paymentMethod
            : null;

    setDraft({
      type: selectedOption.type,
      customer_id: selectedOption.needsCustomer ? customerId : null,
      amount_paise: amountPaise,
      description: description.trim() || 'General Items',
      payment_method: effectivePaymentMethod,
      occurred_at: buildOccurredAtFromDateInput(dateInput),
    });
    setIdempotencyKey(generateIdempotencyKey());
    setIsEditing(false);
    setLargeAmountChecked(false);
  }

  async function handleConfirm() {
    if (!draft || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const saved = await transactionService.confirmTransaction({
        ...draft,
        idempotency_key: idempotencyKey,
      });
      setAmountInput('');
      setDescription('');
      setCustomerId('');
      setDraft(null);
      setIdempotencyKey('');
      onConfirmed(saved);
    } catch (err) {
      setError(err?.message || 'Failed to save transaction');
    } finally {
      setSubmitting(false);
    }
  }

  const threshold = speechStatus?.largeAmountThresholdPaise ?? 1_000_000;
  const needsExtra = draft ? requiresAdditionalConfirmation(draft.amount_paise, threshold) : false;

  return (
    <div className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-label="Add Manual Transaction">
      <div className="ds-modal ds-stack">
        <div className="ds-row">
          <div className="ds-actions">
            <Plus size={20} color="var(--ds-primary)" aria-hidden="true" />
            <h2 className="ds-card-title">Add Transaction</h2>
          </div>
          <Button variant="ghost" size="sm" onClick={resetAndClose} aria-label="Close modal">
            <X size={18} aria-hidden="true" />
          </Button>
        </div>

        {!draft ? (
          <form className="ds-stack" onSubmit={handlePreparePreview}>
            <FormField id="manual-txn-kind" label="Transaction Type">
              <select
                id="manual-txn-kind"
                className="ds-select"
                value={optionId}
                onChange={(e) => handleOptionChange(e.target.value)}
              >
                {MANUAL_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </FormField>

            {selectedOption.needsCustomer && (
              <FormField id="manual-txn-customer" label="Customer *">
                {customers.length === 0 ? (
                  <StateBanner
                    kind="warning"
                    message="No active customers yet. Add a customer in Khata first."
                  />
                ) : (
                  <select
                    id="manual-txn-customer"
                    className="ds-select"
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    required
                  >
                    <option value="">-- Select customer --</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </FormField>
            )}

            <div className="ds-grid-2">
              <FormField id="manual-txn-amount" label="Amount (₹) *">
                <input
                  id="manual-txn-amount"
                  type="text"
                  className="ds-input"
                  inputMode="decimal"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  placeholder="e.g. 500"
                  required
                />
              </FormField>

              <FormField id="manual-txn-date" label="Date">
                <input
                  id="manual-txn-date"
                  type="date"
                  className="ds-input"
                  value={dateInput}
                  onChange={(e) => setDateInput(e.target.value)}
                />
              </FormField>
            </div>

            {selectedOption.id !== 'cash_sale' &&
              selectedOption.id !== 'upi_sale' &&
              selectedOption.paymentMethod && (
                <FormField id="manual-txn-pm" label="Payment Method">
                  <select
                    id="manual-txn-pm"
                    className="ds-select"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                  </select>
                </FormField>
              )}

            <FormField id="manual-txn-desc" label="Item / Description (Optional)">
              <input
                id="manual-txn-desc"
                type="text"
                className="ds-input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Defaults to General Items if left blank"
              />
            </FormField>

            {error && <StateBanner kind="error" message={error} />}

            <div className="ds-actions">
              <Button type="submit" variant="primary" size="lg">
                Preview &amp; Confirm
              </Button>
              <Button variant="ghost" onClick={resetAndClose}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <div className="ds-stack">
            <TransactionPreview
              draft={draft}
              customers={customers}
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
                customerName={matchedCustomer?.name || null}
                speechStatus={speechStatus}
                largeAmountChecked={largeAmountChecked}
                onToggleLargeAmount={setLargeAmountChecked}
              />
            )}

            {error && <StateBanner kind="error" message={error} />}

            {!isEditing && (
              <ConfirmationActions
                submitting={submitting}
                confirmDisabled={needsExtra && !largeAmountChecked}
                onEdit={() => setIsEditing(true)}
                onConfirm={handleConfirm}
                onCancel={resetAndClose}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
