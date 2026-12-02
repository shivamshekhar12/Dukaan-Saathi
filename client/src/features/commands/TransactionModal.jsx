import React, { useEffect, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { commandService, formatPaiseToRupees } from '../../services/commandService.js';
import { requiresAdditionalConfirmation } from '../../services/speechService.js';
import {
  generateIdempotencyKey,
  transactionService,
} from '../../services/transactionService.js';
import { formatVoiceReply, speakVoiceReply } from '../../services/voiceResponder.js';
import { AmountReadback } from '../confirmation/AmountReadback.jsx';
import { ConfirmationActions } from '../confirmation/ConfirmationActions.jsx';
import { TransactionPreview } from '../confirmation/TransactionPreview.jsx';

const SECOND_CHANCE_ITEMS = [
  'Kirana ka samaan',
  'Grocery items',
  'Hardware items',
  'Stationery',
  'Other',
];

const SECOND_CHANCE_TYPES = [
  { label: 'Credit (Udhaar)', hint: 'udhaar diya' },
  { label: 'Repayment (Jama)', hint: 'wapas jama kiye' },
  { label: 'Cash Sale', hint: 'cash sale' },
  { label: 'Expense', hint: 'kharcha' },
  { label: 'Purchase', hint: 'samaan kharida' },
];

export function TransactionModal({
  result,
  rawText,
  customers,
  speechStatus,
  voiceReplyMeta,
  onVoiceReplyState,
  onFollowUpResult,
  onConfirmed,
  onClose,
  onError,
}) {
  const [followUp, setFollowUp] = useState('');
  const [clarifying, setClarifying] = useState(false);
  const [clarificationCount, setClarificationCount] = useState(0);
  const [clarifyError, setClarifyError] = useState('');

  const [draft, setDraft] = useState(null);
  const [autoFilledFields, setAutoFilledFields] = useState({});
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [largeAmountChecked, setLargeAmountChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmError, setConfirmError] = useState('');

  useEffect(() => {
    setIsEditing(false);
    setLargeAmountChecked(false);
    setConfirmError('');
    setClarifyError('');

    if (result?.status === 'needs_clarification') {
      setClarificationCount((prev) => prev + 1);
      setDraft(null);
      setIdempotencyKey('');
      setAutoFilledFields({});
    } else if (result?.status === 'ready_for_confirmation' && result.transaction) {
      const txn = result.transaction;
      const filledDesc = !txn.description;
      const filledDate = !txn.occurred_at;
      setAutoFilledFields({
        description: filledDesc,
        date: filledDate,
      });
      setDraft({
        ...txn,
        description: txn.description || 'General Items',
        occurred_at: txn.occurred_at || null,
      });
      setIdempotencyKey(generateIdempotencyKey());
    } else {
      setClarificationCount(0);
      setDraft(null);
      setIdempotencyKey('');
      setAutoFilledFields({});
    }
  }, [result]);

  useEffect(() => {
    if (!result || (result.intent === 'query' && result.status === 'ready')) return;
    if (voiceReplyMeta?.source !== 'voice') return;

    const locale = voiceReplyMeta.locale || 'hi-IN';
    if (result.status === 'needs_clarification') {
      const reply = formatVoiceReply(
        'clarification',
        { question: result.clarification?.question, spokenReply: result.spokenReply },
        locale
      );
      speakVoiceReply(reply, locale, {
        onStart: () => onVoiceReplyState?.(true),
        onEnd: () => onVoiceReplyState?.(false),
      });
    } else if (result.intent === 'transaction' && result.status === 'ready_for_confirmation' && result.transaction) {
      const txn = result.transaction;
      const matched = customers.find((c) => c.id === txn.customer_id);
      const reply = formatVoiceReply(
        'transaction_preview',
        {
          customerName: matched?.name || txn.new_customer_name || txn.customer_name || '',
          txType: txn.type,
          amountPaise: txn.amount_paise,
          spokenReply: result.spokenReply,
        },
        locale
      );
      speakVoiceReply(reply, locale, {
        onStart: () => onVoiceReplyState?.(true),
        onEnd: () => onVoiceReplyState?.(false),
      });
    }
  }, [result, voiceReplyMeta]);

  if (!result || (result.intent === 'query' && result.status === 'ready')) return null;

  async function submitFollowUpText(textValue) {
    const trimmed = textValue.trim();
    if (!trimmed || clarifying) return;
    setClarifying(true);
    setClarifyError('');
    try {
      const currentField = result?.clarification?.field;
      const shouldParseStandalone =
        currentField === 'intent' || (currentField === 'type' && /\d/.test(trimmed));
      const combined = shouldParseStandalone ? trimmed : `${rawText} (${trimmed})`;
      const next = await commandService.parseCommand(combined);
      setFollowUp('');
      onFollowUpResult(next, combined);
    } catch (err) {
      setClarifyError(err?.message || 'Could not process follow-up answer');
      onError(err);
    } finally {
      setClarifying(false);
    }
  }

  async function handleConfirm() {
    if (!draft || submitting) return;
    setSubmitting(true);
    setConfirmError('');

    try {
      let effectiveCustomerId = draft.customer_id || null;
      if (
        !effectiveCustomerId &&
        draft.new_customer_name &&
        (draft.type === 'credit' || draft.type === 'repayment')
      ) {
        const createdCust = await transactionService.createCustomer({
          name: draft.new_customer_name,
          phone: null,
        });
        effectiveCustomerId = createdCust.customer.id;
      }

      const saved = await transactionService.confirmTransaction({
        ...draft,
        customer_id: effectiveCustomerId,
        idempotency_key: idempotencyKey,
      });
      setClarificationCount(0);
      onConfirmed(saved);
    } catch (err) {
      setConfirmError(err?.message || 'Failed to save transaction');
    } finally {
      setSubmitting(false);
    }
  }

  const isClarification = result.status === 'needs_clarification';
  const isConfirmation = result.intent === 'transaction' && result.status === 'ready_for_confirmation' && draft;

  if (!isClarification && !isConfirmation) return null;

  const matchedCust = draft ? customers.find((c) => c.id === draft.customer_id) : null;
  const threshold = speechStatus?.largeAmountThresholdPaise ?? 1_000_000;
  const needsExtraConfirm = draft ? requiresAdditionalConfirmation(draft.amount_paise, threshold) : false;

  const candidates = result.clarification?.candidates || [];
  const field = result.clarification?.field;
  const showSecondChance = clarificationCount >= 2 || field === 'type';
  const questionText = result.clarification?.question || '';
  const clarificationTitle = /^mujhe samajh nahi aaya/i.test(questionText)
    ? 'Samajh nahi aaya — Phir se batayein'
    : 'Thoda aur batayein';

  return (
    <div className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-label="AI Transaction Assistant">
      <div className="ds-modal ds-stack">
        <div className="ds-row">
          <div className="ds-actions">
            <Sparkles size={20} color="var(--ds-primary)" aria-hidden="true" />
            <h2 className="ds-card-title">Dukaan Saathi Assistant</h2>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close assistant">
            <X size={18} aria-hidden="true" />
          </Button>
        </div>

        {rawText && (
          <div className="ds-muted">
            Heard: &ldquo;<strong>{rawText}</strong>&rdquo;
          </div>
        )}

        {isClarification && (
          <div className="ds-stack">
            <StateBanner
              kind="warning"
              title={clarificationTitle}
              message={result.clarification?.question}
            />

            {candidates.length > 0 && (
              <div className="ds-stack ds-stack--sm">
                <span className="ds-field-label">Matching Customers:</span>
                <div className="ds-chip-group" role="group" aria-label="Matching Customers">
                  {candidates.map((cand) => (
                    <button
                      key={cand.id}
                      type="button"
                      className="ds-chip"
                      onClick={() => submitFollowUpText(`customer: ${cand.name}`)}
                      disabled={clarifying}
                    >
                      {cand.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {showSecondChance && (
              <div className="ds-stack ds-stack--sm">
                <span className="ds-field-label">
                  Koi baat nahi! Aap inmein se chun sakte hain:
                </span>
                <div className="ds-chip-group">
                  {field === 'type' || field === 'intent'
                    ? SECOND_CHANCE_TYPES.map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          className="ds-chip"
                          onClick={() => submitFollowUpText(opt.hint)}
                          disabled={clarifying}
                        >
                          {opt.label}
                        </button>
                      ))
                    : SECOND_CHANCE_ITEMS.map((item) => (
                        <button
                          key={item}
                          type="button"
                          className="ds-chip"
                          onClick={() => submitFollowUpText(item)}
                          disabled={clarifying}
                        >
                          {item}
                        </button>
                      ))}
                </div>
              </div>
            )}

            <form
              className="ds-stack ds-stack--sm"
              onSubmit={(e) => {
                e.preventDefault();
                submitFollowUpText(followUp);
              }}
            >
              <FormField id="clarification-followup" label="Your answer (Hindi, Hinglish, or English)">
                <input
                  id="clarification-followup"
                  type="text"
                  className="ds-input"
                  value={followUp}
                  onChange={(e) => setFollowUp(e.target.value)}
                  placeholder="Type your answer..."
                  disabled={clarifying}
                  required
                />
              </FormField>

              {clarifyError && <StateBanner kind="error" message={clarifyError} />}

              <div className="ds-actions">
                <Button
                  type="submit"
                  variant="primary"
                  loading={clarifying}
                  disabled={!followUp.trim()}
                >
                  {clarifying ? 'Checking...' : 'Send Answer'}
                </Button>
                <Button variant="ghost" onClick={onClose}>
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        )}

        {isConfirmation && (
          <div className="ds-stack">
            {!isEditing && (
              <div className="ds-banner ds-banner--success" role="status">
                <div className="ds-banner-body">
                  <strong className="ds-banner-title">Samajh gaya!</strong>
                  <span>
                    {matchedCust?.name || draft.customer_name
                      ? `${matchedCust?.name || draft.customer_name} ke liye ${formatPaiseToRupees(draft.amount_paise)} (${draft.type}) ready hai.`
                      : `${formatPaiseToRupees(draft.amount_paise)} (${draft.type}) entry ready hai.`}
                  </span>
                </div>
                {draft.new_customer_name && !draft.customer_id && (
                  <Badge tone="warning">New customer will be added: {draft.new_customer_name}</Badge>
                )}
                {(autoFilledFields.description || autoFilledFields.date) && (
                  <Badge tone="info">Optional defaults applied</Badge>
                )}
              </div>
            )}

            <TransactionPreview
              draft={draft}
              customers={customers}
              isEditing={isEditing}
              autoFilledFields={autoFilledFields}
              onSaveEdit={(updatedDraft) => {
                setDraft(updatedDraft);
                setAutoFilledFields({});
                setIdempotencyKey(generateIdempotencyKey());
                setLargeAmountChecked(false);
                setIsEditing(false);
                setConfirmError('');
              }}
              onCancelEdit={() => setIsEditing(false)}
            />

            {!isEditing && (
              <AmountReadback
                draft={draft}
                customerName={matchedCust?.name || null}
                speechStatus={speechStatus}
                largeAmountChecked={largeAmountChecked}
                onToggleLargeAmount={setLargeAmountChecked}
              />
            )}

            {confirmError && <StateBanner kind="error" message={confirmError} />}

            {!isEditing && (
              <ConfirmationActions
                submitting={submitting}
                confirmDisabled={needsExtraConfirm && !largeAmountChecked}
                onEdit={() => setIsEditing(true)}
                onConfirm={handleConfirm}
                onCancel={onClose}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
