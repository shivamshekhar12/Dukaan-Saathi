import React, { useEffect, useRef, useState } from 'react';
import { Mic, Plus, Sparkles, Square, X } from 'lucide-react';
import { Button } from '../../components/Button.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import {
  SMART_BILL_TYPES,
  extractBillFieldsFromSpeech,
} from '../../services/billAssistant.js';
import { parseRupeesInputToPaise } from '../../services/commandService.js';
import {
  fromIstDateTimeLocalInput,
  toIstDateTimeLocalInput,
} from '../../services/dateTimeUtils.js';
import { getPreferredSpeechLocale } from '../../services/languageCatalog.js';
import { requiresAdditionalConfirmation } from '../../services/speechService.js';
import { formatBillDescription } from '../../services/transactionPresentation.js';
import {
  generateIdempotencyKey,
  transactionService,
} from '../../services/transactionService.js';
import {
  isLiveSpeechPreviewSupported,
  startLiveSpeechPreview,
} from '../../services/voiceService.js';
import { saveAttachment } from '../../services/businessStore.js';
import { stopVoiceReply } from '../../services/voiceResponder.js';
import { AmountReadback } from '../confirmation/AmountReadback.jsx';
import { ConfirmationActions } from '../confirmation/ConfirmationActions.jsx';
import { TransactionPreview } from '../confirmation/TransactionPreview.jsx';
import { AttachmentPicker } from '../ledger/AttachmentPicker.jsx';

export function ManualTransactionModal({
  open,
  customers = [],
  user = null,
  store = null,
  speechStatus,
  initialCustomerId = '',
  initialOptionId = '',
  initialItemName = '',
  onConfirmed,
  onClose,
}) {
  const [optionId, setOptionId] = useState(initialOptionId || (initialCustomerId ? 'credit_sale' : 'cash_sale'));
  const [customerId, setCustomerId] = useState(initialCustomerId || '');
  const [customerNameInput, setCustomerNameInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [itemInput, setItemInput] = useState(initialItemName || '');
  const [quantityInput, setQuantityInput] = useState('');
  const [unitInput, setUnitInput] = useState('pcs');
  const [rateInput, setRateInput] = useState('');
  const [dueDateInput, setDueDateInput] = useState('');
  const [attachmentDataUrl, setAttachmentDataUrl] = useState(null);
  const [purchaseStatus, setPurchaseStatus] = useState('na');
  const [notesInput, setNotesInput] = useState('');
  const [dateTimeLocal, setDateTimeLocal] = useState(() => toIstDateTimeLocalInput());
  const [paymentMethod, setPaymentMethod] = useState('cash');

  // AI Voice Fill state
  const [voiceInput, setVoiceInput] = useState('');
  const [listening, setListening] = useState(false);
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiNotice, setAiNotice] = useState('');
  const [voiceErr, setVoiceErr] = useState('');
  const speechCtrlRef = useRef(null);

  const [draft, setDraft] = useState(null);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [largeAmountChecked, setLargeAmountChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setDateTimeLocal(toIstDateTimeLocalInput());
    if (initialOptionId) {
      setOptionId(initialOptionId);
      const nextOpt = SMART_BILL_TYPES.find((o) => o.id === initialOptionId);
      if (nextOpt?.paymentMethod) setPaymentMethod(nextOpt.paymentMethod);
    }
    if (initialItemName) {
      setItemInput(initialItemName);
    }
    if (initialCustomerId) {
      const cust = customers.find((c) => c.id === initialCustomerId);
      if (!initialOptionId) setOptionId('credit_sale');
      setCustomerId(initialCustomerId);
      setCustomerNameInput(cust?.name || '');
      setPhoneInput(cust?.phone || '');
    }
  }, [open, initialCustomerId, initialOptionId, initialItemName, customers]);

  useEffect(() => {
    return () => {
      if (speechCtrlRef.current) {
        speechCtrlRef.current.abort();
        speechCtrlRef.current = null;
      }
    };
  }, []);

  if (!open) return null;

  const selectedOption =
    SMART_BILL_TYPES.find((o) => o.id === optionId) || SMART_BILL_TYPES[0];
  const matchedCustomer =
    customers.find((c) => c.id === (draft?.customer_id || customerId)) || null;

  function resetFormState() {
    setOptionId(initialOptionId || (initialCustomerId ? 'credit_sale' : 'cash_sale'));
    setCustomerId(initialCustomerId || '');
    setCustomerNameInput('');
    setPhoneInput('');
    setAmountInput('');
    setItemInput(initialItemName || '');
    setQuantityInput('');
    setUnitInput('pcs');
    setRateInput('');
    setDueDateInput('');
    setAttachmentDataUrl(null);
    setPurchaseStatus('na');
    setNotesInput('');
    setDateTimeLocal(toIstDateTimeLocalInput());
    setPaymentMethod('cash');
    setVoiceInput('');
    setAiQuestion('');
    setAiNotice('');
    setVoiceErr('');
    setDraft(null);
    setIdempotencyKey('');
    setIsEditing(false);
    setLargeAmountChecked(false);
    setError('');
  }

  function maybeAutoCalcAmount(nextQtyStr, nextRateStr) {
    const qtyNum = parseFloat(String(nextQtyStr || '').replace(/[^\d.]/g, ''));
    const rateNum = parseFloat(String(nextRateStr || '').trim());
    if (Number.isFinite(qtyNum) && qtyNum > 0 && Number.isFinite(rateNum) && rateNum > 0) {
      const calc = Math.round(qtyNum * rateNum * 100) / 100;
      setAmountInput(String(calc));
    }
  }

  function resetAndClose() {
    if (speechCtrlRef.current) {
      speechCtrlRef.current.abort();
      speechCtrlRef.current = null;
    }
    setListening(false);
    resetFormState();
    onClose();
  }

  function applyVoiceInstruction(rawText) {
    const clean = String(rawText || '').trim();
    if (!clean) return;
    const res = extractBillFieldsFromSpeech(clean, customers, {
      optionId: optionId || '',
      customerId,
      customerName: customerNameInput,
      phone: phoneInput,
      amountInput,
      item: itemInput,
      quantity: quantityInput,
      purchaseStatus,
      notes: notesInput,
    });

    const f = res.fields;
    if (f.optionId) {
      setOptionId(f.optionId);
      const nextOpt = SMART_BILL_TYPES.find((o) => o.id === f.optionId);
      if (nextOpt?.paymentMethod) setPaymentMethod(nextOpt.paymentMethod);
    }
    if (f.customerId !== undefined) setCustomerId(f.customerId);
    if (f.customerName !== undefined) setCustomerNameInput(f.customerName);
    if (f.phone !== undefined) setPhoneInput(f.phone);
    if (f.amountInput !== undefined) setAmountInput(f.amountInput);
    if (f.item !== undefined) setItemInput(f.item);
    if (f.quantity !== undefined) setQuantityInput(f.quantity);
    if (f.purchaseStatus !== undefined) setPurchaseStatus(f.purchaseStatus);
    if (f.notes !== undefined) setNotesInput(f.notes);

    setAiQuestion(res.missingQuestion || '');
    setAiNotice(
      res.missingQuestion
        ? 'Details populated — please answer the missing question or fill manually.'
        : 'All required bill details recognized! Review the fields below and click Preview & Confirm.'
    );
    setError('');
  }

  function handleToggleBillMic() {
    if (listening && speechCtrlRef.current) {
      speechCtrlRef.current.stop().then((finalTxt) => {
        speechCtrlRef.current = null;
        setListening(false);
        const textToUse = (finalTxt || voiceInput).trim();
        if (textToUse) {
          setVoiceInput(textToUse);
          applyVoiceInstruction(textToUse);
        }
      });
      return;
    }

    if (!isLiveSpeechPreviewSupported()) {
      setVoiceErr('Live browser voice input is not supported here. Type your sentence in the box below.');
      return;
    }

    stopVoiceReply();
    setVoiceErr('');
    const locale = getPreferredSpeechLocale(speechStatus?.language || 'hi');
    let latest = '';
    const ctrl = startLiveSpeechPreview({
      lang: locale,
      onUpdate: ({ combined }) => {
        latest = combined;
        setVoiceInput(combined);
      },
      onError: (err) => {
        speechCtrlRef.current = null;
        setListening(false);
        setVoiceErr(err?.message || 'Voice capture failed.');
      },
      onEnd: (finalCombined) => {
        speechCtrlRef.current = null;
        setListening(false);
        const finalText = (finalCombined || latest).trim();
        if (finalText) {
          setVoiceInput(finalText);
          applyVoiceInstruction(finalText);
        }
      },
    });
    if (ctrl) {
      speechCtrlRef.current = ctrl;
      setListening(true);
    }
  }

  function handleOptionChange(nextId) {
    setOptionId(nextId);
    const nextOpt = SMART_BILL_TYPES.find((o) => o.id === nextId);
    if (nextOpt?.paymentMethod) {
      setPaymentMethod(nextOpt.paymentMethod);
    }
    if (!nextOpt?.supportsPurchaseStatus) {
      setPurchaseStatus('na');
    }
    setAiQuestion('');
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

    const trimmedCustomerName = customerNameInput.trim();
    if (selectedOption.needsCustomer && !customerId && !trimmedCustomerName) {
      setError('Customer name is required for udhaar or customer-linked transactions.');
      return;
    }

    const effectivePaymentMethod =
      optionId === 'upi_sale' || optionId === 'transfer_in' || optionId === 'transfer_out'
        ? 'upi'
        : optionId === 'cash_sale'
          ? 'cash'
          : selectedOption.paymentMethod
            ? paymentMethod
            : null;

    const qtyDisplay = quantityInput.trim()
      ? unitInput && !/[a-zA-Z]/.test(quantityInput.trim())
        ? `${quantityInput.trim()} ${unitInput}`
        : quantityInput.trim()
      : '';

    const fullDescription = formatBillDescription({
      item: itemInput,
      quantity: qtyDisplay,
      purchaseStatus: selectedOption.supportsPurchaseStatus ? purchaseStatus : 'na',
      notes: dueDateInput ? `${notesInput ? `${notesInput} · ` : ''}Due: ${dueDateInput}` : notesInput,
      paymentMethod: selectedOption.transferDirection ? null : effectivePaymentMethod,
      transferDirection: selectedOption.transferDirection || null,
    });

    const newCustomerName =
      selectedOption.needsCustomer && !customerId && trimmedCustomerName
        ? trimmedCustomerName
        : null;

    setDraft({
      type: selectedOption.type,
      customer_id: selectedOption.needsCustomer ? customerId || null : null,
      customer_name:
        matchedCustomer?.name || newCustomerName || (trimmedCustomerName || null),
      new_customer_name: newCustomerName,
      new_customer_phone: phoneInput.trim() || null,
      amount_paise: amountPaise,
      description: fullDescription,
      payment_method: effectivePaymentMethod,
      due_date: dueDateInput || null,
      attachmentDataUrl,
      occurred_at: fromIstDateTimeLocalInput(dateTimeLocal),
    });
    setIdempotencyKey(generateIdempotencyKey());
    setIsEditing(false);
    setLargeAmountChecked(false);
  }

  async function handleConfirm(keepOpen = false) {
    if (!draft || submitting) return;
    setSubmitting(true);
    setError('');
    try {
      let effectiveCustomerId = draft.customer_id || null;
      if (
        !effectiveCustomerId &&
        draft.new_customer_name &&
        (draft.type === 'credit' || draft.type === 'repayment')
      ) {
        const createdCust = await transactionService.createCustomer({
          name: draft.new_customer_name,
          phone: draft.new_customer_phone || null,
          dueDate: draft.due_date || null,
        });
        effectiveCustomerId = createdCust.customer.id;
      } else if (effectiveCustomerId && draft.due_date && draft.type === 'credit') {
        await transactionService.updateCustomer(effectiveCustomerId, { dueDate: draft.due_date }).catch(() => {});
      }

      const saved = await transactionService.confirmTransaction({
        ...draft,
        customer_id: effectiveCustomerId,
        idempotency_key: idempotencyKey,
      });
      if (draft.attachmentDataUrl && saved?.transaction?.id) {
        await saveAttachment(user?.id, store?.id, saved.transaction.id, draft.attachmentDataUrl).catch(() => {});
      }
      resetFormState();
      onConfirmed(saved, { keepOpen });
    } catch (err) {
      setError(err?.message || 'Failed to save transaction');
    } finally {
      setSubmitting(false);
    }
  }

  const threshold = speechStatus?.largeAmountThresholdPaise ?? 1_000_000;
  const needsExtra = draft ? requiresAdditionalConfirmation(draft.amount_paise, threshold) : false;

  return (
    <div
      className="ds-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Smart Bill and Transaction Entry"
    >
      <div className="ds-modal ds-stack">
        <div className="ds-row">
          <div className="ds-actions">
            <Plus size={20} color="var(--ds-primary)" aria-hidden="true" />
            <div>
              <h2 className="ds-card-title">Smart Bill / Add Transaction</h2>
              <p className="ds-muted" style={{ margin: 0, fontSize: 'var(--ds-text-xs)' }}>
                Record Cash Sale, UPI Sale, Udhaar, Repayment, Purchase, Expense, or Money Transfer.
              </p>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={resetAndClose} aria-label="Close modal">
            <X size={18} aria-hidden="true" />
          </Button>
        </div>

        {!draft ? (
          <div className="ds-stack">
            <div className="ds-ai-bill-box">
              <div className="ds-row">
                <span className="ds-actions ds-field-label">
                  <Sparkles size={15} color="var(--ds-primary)" aria-hidden="true" />
                  <span>AI Voice Fill (Hindi, Hinglish, or English)</span>
                </span>
                <Button
                  type="button"
                  variant={listening ? 'danger' : 'secondary'}
                  size="sm"
                  onClick={handleToggleBillMic}
                >
                  {listening ? <Square size={14} aria-hidden="true" /> : <Mic size={14} aria-hidden="true" />}
                  <span>{listening ? 'Stop Mic' : 'Speak to Fill'}</span>
                </Button>
              </div>
              <div className="ds-actions" style={{ marginTop: '0.5rem' }}>
                <input
                  type="text"
                  className="ds-input"
                  value={voiceInput}
                  onChange={(e) => setVoiceInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      applyVoiceInstruction(voiceInput);
                    }
                  }}
                  placeholder='e.g. "Ramesh ne 500 rupaye ka samaan udhaar liya"'
                  aria-label="Speak or type natural bill description"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => applyVoiceInstruction(voiceInput)}
                  disabled={!voiceInput.trim()}
                >
                  Auto-Fill
                </Button>
              </div>
              {voiceErr && <StateBanner kind="error" message={voiceErr} />}
              {aiQuestion ? (
                <div style={{ marginTop: '0.5rem' }}>
                  <StateBanner kind="warning" title="One quick detail needed" message={aiQuestion} />
                </div>
              ) : (
                aiNotice && (
                  <div style={{ marginTop: '0.5rem' }}>
                    <StateBanner kind="success" message={aiNotice} />
                  </div>
                )
              )}
            </div>

            <form className="ds-stack ds-stack--sm" onSubmit={handlePreparePreview}>
              <FormField id="manual-txn-kind" label="Transaction Type *">
                <select
                  id="manual-txn-kind"
                  className="ds-select"
                  value={optionId}
                  onChange={(e) => handleOptionChange(e.target.value)}
                >
                  {SMART_BILL_TYPES.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </FormField>

              {selectedOption.needsCustomer && (
                <div className="ds-grid-2">
                  <FormField id="manual-txn-customer" label="Customer *">
                    <select
                      id="manual-txn-customer"
                      className="ds-select"
                      value={customerId}
                      onChange={(e) => {
                        const cid = e.target.value;
                        setCustomerId(cid);
                        const found = customers.find((c) => c.id === cid);
                        if (found) {
                          setCustomerNameInput(found.name);
                          setPhoneInput(found.phone || '');
                        }
                      }}
                    >
                      <option value="">-- New or type below --</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </FormField>

                  <FormField
                    id="manual-txn-customer-name"
                    label={customerId ? 'Selected Customer Name' : 'New Customer Name *'}
                  >
                    <input
                      id="manual-txn-customer-name"
                      type="text"
                      className="ds-input"
                      value={customerNameInput}
                      onChange={(e) => {
                        setCustomerNameInput(e.target.value);
                        if (customerId) setCustomerId('');
                      }}
                      placeholder="e.g. Ramesh Verma"
                    />
                  </FormField>
                </div>
              )}

              {selectedOption.needsCustomer && !customerId && (
                <FormField id="manual-txn-phone" label="Contact Number (Optional)">
                  <input
                    id="manual-txn-phone"
                    type="tel"
                    className="ds-input"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="10-digit mobile number"
                  />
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

                <FormField id="manual-txn-datetime" label="Date & Time (IST) *">
                  <input
                    id="manual-txn-datetime"
                    type="datetime-local"
                    className="ds-input"
                    value={dateTimeLocal}
                    onChange={(e) => setDateTimeLocal(e.target.value)}
                    required
                  />
                </FormField>
              </div>

              {selectedOption.id !== 'cash_sale' &&
                selectedOption.id !== 'upi_sale' &&
                selectedOption.id !== 'transfer_in' &&
                selectedOption.id !== 'transfer_out' &&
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

              <div className="ds-grid-2">
                <FormField id="manual-txn-item" label="Product / Item Details (Optional)">
                  <input
                    id="manual-txn-item"
                    type="text"
                    className="ds-input"
                    value={itemInput}
                    onChange={(e) => setItemInput(e.target.value)}
                    placeholder="e.g. Aata, Sugar, Kirana"
                  />
                </FormField>

                <FormField id="manual-txn-qty" label="Quantity (Optional)">
                  <div className="ds-customer-select-row">
                    <input
                      id="manual-txn-qty"
                      type="text"
                      className="ds-input"
                      style={{ flex: '1 1 110px' }}
                      value={quantityInput}
                      onChange={(e) => {
                        setQuantityInput(e.target.value);
                        maybeAutoCalcAmount(e.target.value, rateInput);
                      }}
                      placeholder="e.g. 5"
                    />
                    <select
                      className="ds-select"
                      style={{ flex: '0 0 100px', width: '100px' }}
                      aria-label="Unit"
                      value={unitInput}
                      onChange={(e) => setUnitInput(e.target.value)}
                    >
                      <option value="pcs">pcs</option>
                      <option value="kg">kg</option>
                      <option value="g">g</option>
                      <option value="ltr">ltr</option>
                      <option value="pkt">pkt</option>
                      <option value="box">box</option>
                    </select>
                  </div>
                </FormField>
              </div>

              <div className="ds-grid-2">
                <FormField id="manual-txn-rate" label="Rate per Unit ₹ (Optional, auto-calculates total)">
                  <input
                    id="manual-txn-rate"
                    type="text"
                    inputMode="decimal"
                    className="ds-input"
                    value={rateInput}
                    onChange={(e) => {
                      setRateInput(e.target.value);
                      maybeAutoCalcAmount(quantityInput, e.target.value);
                    }}
                    placeholder="e.g. 40"
                  />
                </FormField>

                {(optionId === 'credit_sale' || optionId === 'purchase') && (
                  <FormField id="manual-txn-due-date" label="Repayment / Payment Due Date (Optional)">
                    <input
                      id="manual-txn-due-date"
                      type="date"
                      className="ds-input"
                      value={dueDateInput}
                      onChange={(e) => setDueDateInput(e.target.value)}
                    />
                  </FormField>
                )}
              </div>

              {selectedOption.supportsPurchaseStatus && (
                <FormField id="manual-txn-purchase-status" label="Purchase Status">
                  <select
                    id="manual-txn-purchase-status"
                    className="ds-select"
                    value={purchaseStatus}
                    onChange={(e) => setPurchaseStatus(e.target.value)}
                  >
                    <option value="na">Not applicable</option>
                    <option value="purchased">Purchased</option>
                    <option value="not_purchased">Not purchased</option>
                  </select>
                </FormField>
              )}

              <FormField id="manual-txn-desc" label="Description / Notes (Optional)">
                <input
                  id="manual-txn-desc"
                  type="text"
                  className="ds-input"
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="Optional notes or due days (e.g. 2 days)"
                />
              </FormField>

              <AttachmentPicker
                value={attachmentDataUrl}
                onChange={setAttachmentDataUrl}
                disabled={submitting}
              />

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
          </div>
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
                customerName={matchedCustomer?.name || draft.new_customer_name || null}
                speechStatus={speechStatus}
                largeAmountChecked={largeAmountChecked}
                onToggleLargeAmount={setLargeAmountChecked}
              />
            )}

            {error && <StateBanner kind="error" message={error} />}

            {!isEditing && (
              <div className="ds-stack ds-stack--sm">
                <ConfirmationActions
                  submitting={submitting}
                  confirmDisabled={needsExtra && !largeAmountChecked}
                  onEdit={() => setIsEditing(true)}
                  onConfirm={() => handleConfirm(false)}
                  onCancel={resetAndClose}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={submitting || (needsExtra && !largeAmountChecked)}
                  onClick={() => handleConfirm(true)}
                >
                  Save &amp; Add Another
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
