import React, { useEffect, useState } from 'react';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { commandService } from '../../services/commandService.js';
import { requiresAdditionalConfirmation } from '../../services/speechService.js';
import {
  generateIdempotencyKey,
  transactionService,
} from '../../services/transactionService.js';
import { AmountReadback } from '../confirmation/AmountReadback.jsx';
import { ConfirmationActions } from '../confirmation/ConfirmationActions.jsx';
import { TransactionPreview } from '../confirmation/TransactionPreview.jsx';
import { QueryResultCard } from '../queries/QueryResultCard.jsx';

export function CommandResult({
  result,
  rawText,
  customers,
  speechStatus,
  onFollowUpResult,
  onConfirmed,
  onClear,
  onError,
}) {
  const [followUp, setFollowUp] = useState('');
  const [clarifying, setClarifying] = useState(false);

  const [draft, setDraft] = useState(null);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [largeAmountChecked, setLargeAmountChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmError, setConfirmError] = useState('');

  useEffect(() => {
    setIsEditing(false);
    setLargeAmountChecked(false);
    setConfirmError('');

    if (result?.status === 'ready_for_confirmation' && result.transaction) {
      setDraft(result.transaction);
      setIdempotencyKey(generateIdempotencyKey());
    } else {
      setDraft(null);
      setIdempotencyKey('');
    }
  }, [result]);

  if (!result) return null;

  async function handleClarificationSubmit(e) {
    e.preventDefault();
    const trimmed = followUp.trim();
    if (!trimmed || clarifying) return;
    setClarifying(true);
    try {
      const combined = `${rawText} (${trimmed})`;
      const next = await commandService.parseCommand(combined);
      setFollowUp('');
      onFollowUpResult(next, combined);
    } catch (err) {
      onError(err);
    } finally {
      setClarifying(false);
    }
  }

  async function handleSelectCandidate(candidateName) {
    if (clarifying) return;
    setClarifying(true);
    try {
      const combined = `${rawText} (customer: ${candidateName})`;
      const next = await commandService.parseCommand(combined);
      onFollowUpResult(next, combined);
    } catch (err) {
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
      const saved = await transactionService.confirmTransaction({
        ...draft,
        idempotency_key: idempotencyKey,
      });
      onConfirmed(saved);
    } catch (err) {
      setConfirmError(err?.message || 'Failed to save transaction');
    } finally {
      setSubmitting(false);
    }
  }

  if (result.status === 'needs_clarification') {
    const candidates = result.clarification?.candidates || [];
    return (
      <Card
        aria-label="Clarification Needed"
        tone="warning"
        title="Clarification Needed"
      >
        <div className="ds-stack">
          <StateBanner kind="warning" message={result.clarification?.question} />

          {candidates.length > 0 && (
            <div className="ds-actions" role="group" aria-label="Matching Customers">
              {candidates.map((cand) => (
                <Button
                  key={cand.id}
                  variant="secondary"
                  onClick={() => handleSelectCandidate(cand.name)}
                  disabled={clarifying}
                >
                  {cand.name}
                </Button>
              ))}
            </div>
          )}

          <form className="ds-stack ds-stack--sm" onSubmit={handleClarificationSubmit}>
            <FormField id="clarification-followup" label="Clarification Details">
              <input
                id="clarification-followup"
                type="text"
                className="ds-input"
                value={followUp}
                onChange={(e) => setFollowUp(e.target.value)}
                placeholder="Enter your clarification..."
                disabled={clarifying}
                required
              />
            </FormField>

            <div className="ds-actions">
              <Button
                type="submit"
                variant="primary"
                loading={clarifying}
                disabled={!followUp.trim()}
              >
                {clarifying ? 'Checking...' : 'Submit Follow-up'}
              </Button>
              <Button variant="ghost" onClick={onClear}>
                Cancel
              </Button>
            </div>
          </form>
        </div>
      </Card>
    );
  }

  if (result.intent === 'query' && result.status === 'ready') {
    return (
      <QueryResultCard
        query={result.query}
        speechStatus={speechStatus}
        onClose={onClear}
      />
    );
  }

  if (result.intent === 'transaction' && result.status === 'ready_for_confirmation' && draft) {
    const matchedCust = customers.find((c) => c.id === draft.customer_id);
    const threshold = speechStatus?.largeAmountThresholdPaise ?? 1_000_000;
    const needsExtraConfirm = requiresAdditionalConfirmation(draft.amount_paise, threshold);

    return (
      <Card aria-label="Transaction Confirmation" tone="primary">
        <div className="ds-stack">
          <TransactionPreview
            draft={draft}
            customers={customers}
            isEditing={isEditing}
            onSaveEdit={(updatedDraft) => {
              setDraft(updatedDraft);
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
              onCancel={onClear}
            />
          )}
        </div>
      </Card>
    );
  }

  return null;
}
