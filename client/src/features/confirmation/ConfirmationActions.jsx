import React from 'react';
import { Check, Pencil, X } from 'lucide-react';
import { Button } from '../../components/Button.jsx';

export function ConfirmationActions({
  submitting,
  confirmDisabled = false,
  onEdit,
  onConfirm,
  onCancel,
}) {
  return (
    <div className="ds-actions" aria-label="Confirmation Actions">
      <Button
        variant="primary"
        size="lg"
        onClick={onConfirm}
        loading={submitting}
        disabled={confirmDisabled}
      >
        <Check size={18} aria-hidden="true" />
        <span>{submitting ? 'Saving...' : 'Confirm & Save'}</span>
      </Button>
      <Button
        variant="secondary"
        onClick={onEdit}
        disabled={submitting}
      >
        <Pencil size={16} aria-hidden="true" />
        <span>Edit</span>
      </Button>
      <Button
        variant="ghost"
        onClick={onCancel}
        disabled={submitting}
      >
        <X size={16} aria-hidden="true" />
        <span>Cancel</span>
      </Button>
    </div>
  );
}
