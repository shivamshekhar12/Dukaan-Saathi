import React, { useState } from 'react';
import { ContactRound } from 'lucide-react';
import { Button } from '../../components/Button.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';

export function isContactsPickerSupported() {
  return Boolean(
    typeof navigator !== 'undefined' &&
      navigator.contacts &&
      typeof navigator.contacts.select === 'function'
  );
}

export function ContactImportButton({ existingCustomers = [], onContactSelected }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const supported = isContactsPickerSupported();

  async function handleImport() {
    setNotice('');
    if (!supported) {
      setNotice(
        'Phone Contacts Picker is not supported in this browser (available on Android Chrome). Please enter the customer name and phone manually below.'
      );
      return;
    }

    setBusy(true);
    try {
      const selected = await navigator.contacts.select(['name', 'tel'], { multiple: false });
      if (!selected || selected.length === 0) {
        return;
      }

      const contact = selected[0];
      const name = String(contact.name?.[0] || '').trim();
      const rawPhone = String(contact.tel?.[0] || '').trim();
      const phone = rawPhone.replace(/[^\d+]/g, '') || null;

      if (!name) {
        setNotice('Selected contact has no name. Please enter the customer details manually below.');
        return;
      }

      const norm = name.toLowerCase().replace(/\s+/g, ' ');
      const dup = existingCustomers.find(
        (c) =>
          (c.normalizedName || c.name?.toLowerCase().replace(/\s+/g, ' ')) === norm ||
          (phone && c.phone && c.phone === phone)
      );

      if (dup) {
        setNotice(`"${dup.name}" already exists in your Khata.`);
        return;
      }

      onContactSelected({ name, phone: phone || '' });
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setNotice(err?.message || 'Could not import contact. Enter customer details manually.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ds-stack ds-stack--sm">
      <Button variant="secondary" loading={busy} onClick={handleImport}>
        <ContactRound size={16} aria-hidden="true" />
        <span>Import from Contacts</span>
      </Button>
      {notice && <StateBanner kind="warning" message={notice} />}
    </div>
  );
}
