import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, Paperclip, Phone, Plus, Printer, Trash2, Truck, X } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import {
  addSupplier,
  addSupplierTransaction,
  archiveSupplier,
  computeSupplierPayablePaise,
  loadBusinessData,
  updateSupplier,
} from '../../services/businessStore.js';
import { formatPaiseToRupees, parseRupeesInputToPaise } from '../../services/commandService.js';
import { formatIstDateTime, formatIstShortDate, fromIstDateTimeLocalInput, toIstDateTimeLocalInput } from '../../services/dateTimeUtils.js';
import { sanitizePhoneForTel } from '../../utils/phoneUtils.js';
import { AttachmentPicker, AttachmentZoomModal } from '../ledger/AttachmentPicker.jsx';

export function SuppliersView({ user, store }) {
  const [bizState, setBizState] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supAddr, setSupAddr] = useState('');
  const [supDue, setSupDue] = useState('');
  const [supNotes, setSupNotes] = useState('');

  const [txModalType, setTxModalType] = useState(null); // 'purchase' | 'payment' | 'advance' | 'payable_adjustment'
  const [txAmount, setTxAmount] = useState('');
  const [txMethod, setTxMethod] = useState('cash');
  const [txNotes, setTxNotes] = useState('');
  const [txDt, setTxDt] = useState(() => toIstDateTimeLocalInput());
  const [txAttachment, setTxAttachment] = useState(null);
  const [zoomImg, setZoomImg] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const biz = await loadBusinessData(user?.id, store?.id);
      setBizState(biz);
    } catch (err) {
      setError(err?.message || 'Failed to load suppliers');
    } finally {
      setLoading(false);
    }
  }, [user?.id, store?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activeSuppliers = (bizState?.suppliers || []).filter((s) => !s.archivedAt);
  const filtered = activeSuppliers.filter((s) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return `${s.name} ${s.phone || ''} ${s.address || ''}`.toLowerCase().includes(q);
  });

  const selectedSupplier = activeSuppliers.find((s) => s.id === selectedId) || null;
  const supTxns = (bizState?.supplierTransactions || []).filter((t) => t.supplierId === selectedId);
  const selectedBalance = selectedId
    ? computeSupplierPayablePaise(selectedId, bizState?.supplierTransactions || [])
    : null;

  function openAddSupplier() {
    setEditTarget(null);
    setSupName('');
    setSupPhone('');
    setSupAddr('');
    setSupDue('');
    setSupNotes('');
    setFormOpen(true);
  }

  function openEditSupplier(sup) {
    setEditTarget(sup);
    setSupName(sup.name);
    setSupPhone(sup.phone || '');
    setSupAddr(sup.address || '');
    setSupDue(sup.dueDate || '');
    setSupNotes(sup.notes || '');
    setFormOpen(true);
  }

  async function handleSaveSupplier(e) {
    e.preventDefault();
    if (!supName.trim()) return;
    setBusy(true);
    setError('');
    try {
      if (editTarget) {
        await updateSupplier(user?.id, store?.id, editTarget.id, {
          name: supName,
          phone: supPhone,
          address: supAddr,
          dueDate: supDue,
          notes: supNotes,
        });
        setNotice('Supplier updated.');
      } else {
        await addSupplier(user?.id, store?.id, {
          name: supName,
          phone: supPhone,
          address: supAddr,
          dueDate: supDue,
          notes: supNotes,
        });
        setNotice('Supplier added.');
      }
      setFormOpen(false);
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to save supplier');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSupTxn(e) {
    e.preventDefault();
    if (!selectedSupplier || !txModalType) return;
    const paise = parseRupeesInputToPaise(txAmount);
    if (!paise) {
      setError('Enter a valid positive amount.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await addSupplierTransaction(user?.id, store?.id, {
        supplierId: selectedSupplier.id,
        type: txModalType,
        amountPaise: paise,
        paymentMethod: txMethod,
        notes: txNotes,
        occurredAt: fromIstDateTimeLocalInput(txDt),
        attachmentDataUrl: txAttachment,
      });
      setTxModalType(null);
      setTxAmount('');
      setTxNotes('');
      setTxAttachment(null);
      setNotice('Supplier khata updated.');
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to save supplier entry');
    } finally {
      setBusy(false);
    }
  }

  async function handleArchiveSupplier(sup) {
    setBusy(true);
    try {
      await archiveSupplier(user?.id, store?.id, sup.id);
      setSelectedId(null);
      setNotice(`Supplier "${sup.name}" moved to Recycle Bin.`);
      await loadData();
    } catch (err) {
      setError(err?.message || 'Archive failed');
    } finally {
      setBusy(false);
    }
  }

  if (selectedSupplier && selectedBalance) {
    const netPayable = selectedBalance.payablePaise;
    return (
      <section className="ds-stack" aria-label="Supplier Khata Profile">
        <div className="ds-row ds-no-print">
          <Button variant="secondary" onClick={() => setSelectedId(null)}>
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Back to Suppliers</span>
          </Button>
          <div className="ds-actions">
            <Button variant="primary" size="sm" onClick={() => { setTxModalType('purchase'); setTxDt(toIstDateTimeLocalInput()); }}>
              + Purchase Bill
            </Button>
            <Button variant="secondary" size="sm" onClick={() => { setTxModalType('payment'); setTxDt(toIstDateTimeLocalInput()); }}>
              Record Payment
            </Button>
          </div>
        </div>

        {error && <StateBanner kind="error" message={error} />}
        {notice && <StateBanner kind="success" message={notice} />}

        <Card>
          <div className="ds-stack">
            <div className="ds-row">
              <div>
                <h2 className="ds-card-title">{selectedSupplier.name}</h2>
                <p className="ds-muted" style={{ margin: '0.2rem 0 0' }}>
                  {selectedSupplier.phone || 'No mobile'} {selectedSupplier.address ? `· ${selectedSupplier.address}` : ''}
                </p>
                {selectedSupplier.dueDate && (
                  <p className="ds-muted" style={{ margin: '0.15rem 0 0' }}>
                    Due date: {formatIstShortDate(selectedSupplier.dueDate)}
                  </p>
                )}
              </div>
              <div className="ds-kpi ds-tx--purple">
                <div className="ds-kpi-label">{netPayable >= 0 ? 'Amount Payable (To Give)' : 'Advance Credit'}</div>
                <div className={`ds-kpi-value ${netPayable > 0 ? 'ds-tx-amount--red' : 'ds-tx-amount--green'}`}>
                  {formatPaiseToRupees(Math.abs(netPayable))}
                </div>
              </div>
            </div>

            <div className="ds-grid-2">
              <div className="ds-kpi">
                <div className="ds-kpi-label">Total Purchases</div>
                <div className="ds-kpi-value">{formatPaiseToRupees(selectedBalance.totalPurchasePaise)}</div>
              </div>
              <div className="ds-kpi">
                <div className="ds-kpi-label">Total Paid</div>
                <div className="ds-kpi-value ds-tx-amount--green">{formatPaiseToRupees(selectedBalance.totalPaidPaise)}</div>
              </div>
            </div>

            <div className="ds-actions ds-no-print">
              {sanitizePhoneForTel(selectedSupplier.phone) && (
                <a href={`tel:${sanitizePhoneForTel(selectedSupplier.phone)}`} className="ds-btn ds-btn--secondary ds-btn--sm">
                  <Phone size={14} /> <span>Call</span>
                </a>
              )}
              <Button variant="secondary" size="sm" onClick={() => window.print()}>
                <Printer size={14} /> <span>Print Statement</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => openEditSupplier(selectedSupplier)}>
                Edit Supplier
              </Button>
              <Button variant="ghost" size="sm" loading={busy} onClick={() => handleArchiveSupplier(selectedSupplier)}>
                <Trash2 size={14} /> <span>Archive</span>
              </Button>
            </div>
          </div>
        </Card>

        <Card title="Supplier Ledger">
          {supTxns.length === 0 ? (
            <StateBanner kind="empty" message="No purchases or payments recorded for this supplier yet." />
          ) : (
            <ul className="ds-list">
              {supTxns.map((t) => {
                const isPurchase = t.type === 'purchase' || t.type === 'payable_adjustment';
                const img = bizState?.attachments?.[t.id];
                return (
                  <li key={t.id} className={`ds-list-item ${isPurchase ? 'ds-tx--purple' : 'ds-tx--green'}`}>
                    <div>
                      <div className="ds-actions">
                        <Badge tone={isPurchase ? 'purple' : 'success'}>
                          {t.type === 'purchase' ? 'Purchase' : t.type === 'payment' ? 'Payment Paid' : t.type === 'advance' ? 'Advance' : 'Adjustment'}
                        </Badge>
                        <Badge tone="neutral">{String(t.paymentMethod || 'cash').toUpperCase()}</Badge>
                      </div>
                      <div className="ds-muted">
                        {formatIstDateTime(t.occurredAt)} IST{t.notes ? ` — ${t.notes}` : ''}
                      </div>
                    </div>
                    <div className="ds-actions">
                      {img && (
                        <Button variant="ghost" size="sm" onClick={() => setZoomImg(img)}>
                          <Paperclip size={14} /> <span>Bill</span>
                        </Button>
                      )}
                      <span className={`ds-amount ${isPurchase ? 'ds-tx-amount--purple' : 'ds-tx-amount--green'}`}>
                        {formatPaiseToRupees(t.amountPaise)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {txModalType && (
          <div className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-label="Supplier Entry">
            <div className="ds-modal ds-stack">
              <div className="ds-modal-header">
                <h3 className="ds-modal-title">
                  {txModalType === 'purchase' ? 'Record Supplier Purchase' : 'Record Supplier Payment'}
                </h3>
                <button type="button" className="ds-icon-close" onClick={() => setTxModalType(null)}><X size={18} /></button>
              </div>
              <form className="ds-stack ds-stack--sm" onSubmit={handleAddSupTxn}>
                <FormField id="stx-type" label="Entry Type">
                  <select id="stx-type" className="ds-select" value={txModalType} onChange={(e) => setTxModalType(e.target.value)}>
                    <option value="purchase">Purchase Recorded (Payable +)</option>
                    <option value="payment">Payment Made (Payable -)</option>
                    <option value="advance">Advance Payment (Payable -)</option>
                    <option value="payable_adjustment">Payable Adjustment (+)</option>
                  </select>
                </FormField>
                <div className="ds-grid-2">
                  <FormField id="stx-amt" label="Amount (₹) *">
                    <input id="stx-amt" className="ds-input" inputMode="decimal" value={txAmount} onChange={(e) => setTxAmount(e.target.value)} required />
                  </FormField>
                  <FormField id="stx-pm" label="Payment Mode">
                    <select id="stx-pm" className="ds-select" value={txMethod} onChange={(e) => setTxMethod(e.target.value)}>
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                      <option value="bank">Bank Transfer</option>
                      <option value="credit">Credit / Unpaid</option>
                    </select>
                  </FormField>
                </div>
                <FormField id="stx-dt" label="Date & Time (IST)">
                  <input id="stx-dt" type="datetime-local" className="ds-input" value={txDt} onChange={(e) => setTxDt(e.target.value)} />
                </FormField>
                <FormField id="stx-notes" label="Notes / Bill Number">
                  <input id="stx-notes" className="ds-input" value={txNotes} onChange={(e) => setTxNotes(e.target.value)} />
                </FormField>
                <AttachmentPicker value={txAttachment} onChange={setTxAttachment} disabled={busy} />
                <div className="ds-actions">
                  <Button type="submit" variant="primary" loading={busy}>Save Entry</Button>
                  <Button variant="secondary" onClick={() => setTxModalType(null)}>Cancel</Button>
                </div>
              </form>
            </div>
          </div>
        )}

        <AttachmentZoomModal imageUrl={zoomImg} title="Supplier Bill" onClose={() => setZoomImg(null)} />
      </section>
    );
  }

  return (
    <section className="ds-stack" aria-label="Suppliers Management">
      <Card
        title={
          <span className="ds-actions">
            <Truck size={20} color="var(--ds-primary)" aria-hidden="true" />
            <span>Suppliers (Wholesalers / Payable Khata)</span>
          </span>
        }
        subtitle="Track supplier purchases and payments separately from customer receivables."
        actions={
          <Button variant="primary" size="sm" onClick={openAddSupplier}>
            <Plus size={15} /> <span>Add Supplier</span>
          </Button>
        }
      >
        <div className="ds-stack">
          {error && <StateBanner kind="error" message={error} />}
          {notice && <StateBanner kind="success" message={notice} />}

          <input
            type="search"
            className="ds-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search suppliers by name or phone..."
          />

          {loading ? (
            <StateBanner kind="loading" message="Loading suppliers..." />
          ) : filtered.length === 0 ? (
            <StateBanner kind="empty" message="No suppliers added yet. Add wholesalers you buy stock from." />
          ) : (
            <ul className="ds-list">
              {filtered.map((s) => {
                const bal = computeSupplierPayablePaise(s.id, bizState?.supplierTransactions || []);
                return (
                  <li
                    key={s.id}
                    className="ds-list-item ds-customer-card"
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedId(s.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId(s.id);
                      }
                    }}
                  >
                    <div>
                      <div className="ds-actions">
                        <strong>{s.name}</strong>
                        <Badge tone={bal.payablePaise > 0 ? 'error' : 'success'}>
                          {bal.payablePaise > 0 ? 'Payable' : 'Settled'}
                        </Badge>
                      </div>
                      <div className="ds-muted">
                        {s.phone || 'No mobile'}
                        {bal.lastPurchaseAt ? ` · Last purchase: ${formatIstShortDate(bal.lastPurchaseAt)}` : ''}
                      </div>
                    </div>
                    <div className="ds-actions">
                      <span className={`ds-amount ${bal.payablePaise > 0 ? 'ds-tx-amount--red' : 'ds-tx-amount--green'}`}>
                        {formatPaiseToRupees(Math.abs(bal.payablePaise))}
                      </span>
                      <ChevronRight size={18} color="var(--ds-text-muted)" />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Card>

      {formOpen && (
        <div className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-label="Supplier Form">
          <div className="ds-modal ds-stack">
            <div className="ds-modal-header">
              <h3 className="ds-modal-title">{editTarget ? 'Edit Supplier' : 'Add Supplier'}</h3>
              <button type="button" className="ds-icon-close" onClick={() => setFormOpen(false)}><X size={18} /></button>
            </div>
            <form className="ds-stack ds-stack--sm" onSubmit={handleSaveSupplier}>
              <div className="ds-grid-2">
                <FormField id="sup-name" label="Supplier Name *">
                  <input id="sup-name" className="ds-input" value={supName} onChange={(e) => setSupName(e.target.value)} required />
                </FormField>
                <FormField id="sup-phone" label="Mobile Number">
                  <input id="sup-phone" type="tel" className="ds-input" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} />
                </FormField>
                <FormField id="sup-addr" label="Address">
                  <input id="sup-addr" className="ds-input" value={supAddr} onChange={(e) => setSupAddr(e.target.value)} />
                </FormField>
                <FormField id="sup-due" label="Payment Due Date">
                  <input id="sup-due" type="date" className="ds-input" value={supDue} onChange={(e) => setSupDue(e.target.value)} />
                </FormField>
              </div>
              <FormField id="sup-notes" label="Notes">
                <input id="sup-notes" className="ds-input" value={supNotes} onChange={(e) => setSupNotes(e.target.value)} />
              </FormField>
              <div className="ds-actions">
                <Button type="submit" variant="primary" loading={busy}>Save Supplier</Button>
                <Button variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
