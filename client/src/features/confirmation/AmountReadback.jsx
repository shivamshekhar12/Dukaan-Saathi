import React from 'react';
import { Card } from '../../components/Card.jsx';
import { amountPaiseToWords, formatPaiseToRupees } from '../../services/commandService.js';
import {
  buildTransactionReadbackText,
  requiresAdditionalConfirmation,
} from '../../services/speechService.js';
import { AudioPlaybackControls } from '../speech/AudioPlaybackControls.jsx';

export function AmountReadback({
  draft,
  customerName,
  speechStatus,
  largeAmountChecked,
  onToggleLargeAmount,
}) {
  if (!draft) return null;

  const thresholdPaise = speechStatus?.largeAmountThresholdPaise ?? 1_000_000;
  const isLarge = requiresAdditionalConfirmation(draft.amount_paise, thresholdPaise);
  const readbackText = buildTransactionReadbackText({ draft, customerName });

  return (
    <Card
      as="div"
      tone="subtle"
      aria-label="Amount Readback"
      actions={
        <AudioPlaybackControls
          text={readbackText}
          speechStatus={speechStatus}
          label="Read Details Aloud"
        />
      }
    >
      <div className="ds-stack ds-stack--sm">
        <div className="ds-muted">Read-back check (Numerals &amp; Words)</div>
        <div>
          <strong className="ds-amount">{formatPaiseToRupees(draft.amount_paise)}</strong> —{' '}
          <span>{amountPaiseToWords(draft.amount_paise)}</span>
        </div>

        {isLarge && (
          <label className="ds-large-confirm">
            <input
              type="checkbox"
              checked={largeAmountChecked}
              onChange={(e) => onToggleLargeAmount(e.target.checked)}
            />
            <span>
              Large amount (&ge; {formatPaiseToRupees(thresholdPaise)}): I have verified{' '}
              <strong>{formatPaiseToRupees(draft.amount_paise)}</strong> (
              {amountPaiseToWords(draft.amount_paise)}) and confirm saving.
            </span>
          </label>
        )}
      </div>
    </Card>
  );
}
