import React, { useEffect, useState } from 'react';
import { Button } from '../../components/Button.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';

export function CustomerForm({
  initialCustomer = null,
  prefill = null,
  submitLabel = 'Save Customer',
  onSubmit,
  onCancel = null,
}) {
  const [name, setName] = useState(initialCustomer?.name || prefill?.name || '');
  const [phone, setPhone] = useState(initialCustomer?.phone || prefill?.phone || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!initialCustomer && prefill) {
      setName(prefill.name || '');
      setPhone(prefill.phone || '');
      setError('');
    }
  }, [prefill, initialCustomer]);

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Customer name is required.');
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      await onSubmit({
        name: trimmedName,
        phone: phone.trim() || null,
      });
      if (!initialCustomer) {
        setName('');
        setPhone('');
      }
    } catch (err) {
      setError(err?.message || 'Failed to save customer');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="ds-stack ds-stack--sm" onSubmit={handleSubmit}>
      {prefill && (
        <StateBanner
          kind="success"
          message="Contact loaded! Review the name and phone number below before saving."
        />
      )}

      <div className="ds-grid-2">
        <FormField id="customer-name" label="Customer Name *">
          <input
            id="customer-name"
            type="text"
            className="ds-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Ramesh Sharma"
            disabled={submitting}
            required
          />
        </FormField>

        <FormField id="customer-phone" label="Phone (Optional)">
          <input
            id="customer-phone"
            type="tel"
            className="ds-input"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="e.g. 9876543210"
            disabled={submitting}
          />
        </FormField>
      </div>

      {error && <StateBanner kind="error" message={error} />}

      <div className="ds-actions">
        <Button
          type="submit"
          variant="primary"
          loading={submitting}
          disabled={!name.trim()}
        >
          {submitting ? 'Saving...' : submitLabel}
        </Button>
        {onCancel && (
          <Button
            variant="secondary"
            onClick={onCancel}
            disabled={submitting}
          >
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
