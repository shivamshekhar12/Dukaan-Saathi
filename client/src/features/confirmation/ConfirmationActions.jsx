import React from 'react';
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
        {submitting ? 'Saving...' : 'Confirm'}
      </Button>
      <Button
        variant="secondary"
        onClick={onEdit}
        disabled={submitting}
      >
        Edit
      </Button>
      <Button
        variant="ghost"
        onClick={onCancel}
        disabled={submitting}
      >
        Cancel
      </Button>
    </div>
  );
}
