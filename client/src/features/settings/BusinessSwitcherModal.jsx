import React, { useEffect, useState } from 'react';
import { Building2, Check, Plus, X } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { authService } from '../../services/authService.js';

export function BusinessSwitcherModal({
  open,
  activeStore,
  onStoreChanged,
  onClose,
}) {
  const [businesses, setBusinesses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Kirana / Grocery');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError('');
    authService
      .listBusinesses()
      .then((res) => {
        setBusinesses(res?.businesses || (activeStore ? [activeStore] : []));
      })
      .catch(() => {
        setBusinesses(activeStore ? [activeStore] : []);
      })
      .finally(() => setLoading(false));
  }, [open, activeStore]);

  if (!open) return null;

  async function handleSwitch(storeId) {
    if (storeId === activeStore?.id || busy) {
      onClose?.();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await authService.switchBusiness(storeId);
      await onStoreChanged?.(res.store);
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Failed to switch business');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await authService.createBusiness({ name, category, address, phone });
      setCreating(false);
      setName('');
      setAddress('');
      setPhone('');
      await onStoreChanged?.(res.store);
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Failed to create business');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="ds-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Switch or Create Business"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="ds-modal ds-stack">
        <div className="ds-modal-header">
          <h3 className="ds-modal-title">
            <Building2 size={18} style={{ verticalAlign: 'middle', marginRight: '0.35rem' }} />
            Manage Businesses
          </h3>
          <button type="button" className="ds-icon-close" onClick={onClose} aria-label="Close business switcher">
            <X size={18} />
          </button>
        </div>

        {error && <StateBanner kind="error" message={error} />}

        {loading ? (
          <StateBanner kind="loading" message="Loading businesses..." />
        ) : (
          <ul className="ds-list">
            {businesses.map((b) => {
              const isCurrent = b.id === activeStore?.id;
              return (
                <li key={b.id} className="ds-list-item">
                  <div>
                    <div className="ds-actions">
                      <strong>{b.name}</strong>
                      {isCurrent && <Badge tone="success">Active</Badge>}
                    </div>
                    <div className="ds-muted">{b.category || 'Kirana / Retail'}</div>
                  </div>
                  <Button
                    variant={isCurrent ? 'secondary' : 'primary'}
                    size="sm"
                    disabled={busy}
                    onClick={() => handleSwitch(b.id)}
                  >
                    {isCurrent ? <Check size={14} /> : null}
                    <span>{isCurrent ? 'Current' : 'Switch'}</span>
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        {creating ? (
          <form className="ds-stack ds-stack--sm" onSubmit={handleCreate}>
            <div className="ds-grid-2">
              <FormField id="biz-new-name" label="New Business Name *">
                <input id="biz-new-name" className="ds-input" value={name} onChange={(e) => setName(e.target.value)} required />
              </FormField>
              <FormField id="biz-new-cat" label="Category">
                <input id="biz-new-cat" className="ds-input" value={category} onChange={(e) => setCategory(e.target.value)} />
              </FormField>
              <FormField id="biz-new-addr" label="Address (Optional)">
                <input id="biz-new-addr" className="ds-input" value={address} onChange={(e) => setAddress(e.target.value)} />
              </FormField>
              <FormField id="biz-new-phone" label="Phone (Optional)">
                <input id="biz-new-phone" type="tel" className="ds-input" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </FormField>
            </div>
            <div className="ds-actions">
              <Button type="submit" variant="primary" loading={busy}>Create &amp; Switch</Button>
              <Button variant="secondary" onClick={() => setCreating(false)}>Cancel</Button>
            </div>
          </form>
        ) : (
          <div className="ds-actions">
            <Button variant="secondary" size="sm" onClick={() => setCreating(true)}>
              <Plus size={14} /> <span>Create Another Business</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
          </div>
        )}
      </div>
    </div>
  );
}
