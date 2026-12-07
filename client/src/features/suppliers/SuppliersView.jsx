import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  MapPin,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  Printer,
  Search,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { SubPageHeader } from '../../components/SubPageHeader.jsx';
import {
  addSupplier,
  addSupplierTransaction,
  archiveSupplier,
  computeSupplierPayablePaise,
  loadBusinessData,
  updateSupplier,
} from '../../services/businessStore.js';
import { formatPaiseToRupees, parseRupeesInputToPaise } from '../../services/commandService.js';
import {
  formatIstDateTime,
  formatIstShortDate,
  fromIstDateTimeLocalInput,
  toIstDateTimeLocalInput,
} from '../../services/dateTimeUtils.js';
import { sanitizePhoneForTel } from '../../utils/phoneUtils.js';
import { AttachmentPicker, AttachmentZoomModal } from '../ledger/AttachmentPicker.jsx';

export function SuppliersView({ user, store, onBack }) {
  const [bizState, setBizState] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'payable' | 'settled'
  const [locationFilter, setLocationFilter] = useState('all');
  const [sortBy, setSortBy] = useState('payable_desc'); // 'payable_desc' | 'spend_desc' | 'name_asc' | 'recent'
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

  useEffect(() => {
    if (!formOpen && !txModalType) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        if (formOpen) setFormOpen(false);
        else if (txModalType) setTxModalType(null);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [formOpen, txModalType]);

  const activeSuppliers = useMemo(
    () => (bizState?.suppliers || []).filter((s) => !s.archivedAt),
    [bizState?.suppliers]
  );

  const supplierBalances = useMemo(() => {
    const txns = bizState?.supplierTransactions || [];
    const map = new Map();
    for (const s of activeSuppliers) {
      map.set(s.id, computeSupplierPayablePaise(s.id, txns));
    }
    return map;
  }, [activeSuppliers, bizState?.supplierTransactions]);

  const locations = useMemo(() => {
    const set = new Set();
    for (const s of activeSuppliers) {
      const addr = String(s.address || '').trim();
      if (addr) set.add(addr);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeSuppliers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = activeSuppliers.filter((s) => {
      const bal = supplierBalances.get(s.id) || { payablePaise: 0 };
      if (statusFilter === 'payable' && bal.payablePaise <= 0) return false;
      if (statusFilter === 'settled' && bal.payablePaise > 0) return false;
      if (locationFilter !== 'all' && String(s.address || '').trim() !== locationFilter) return false;
      if (q) {
        const hay = `${s.name} ${s.phone || ''} ${s.address || ''} ${s.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const balA = supplierBalances.get(a.id) || { payablePaise: 0, totalPurchasePaise: 0, lastPurchaseAt: '' };
      const balB = supplierBalances.get(b.id) || { payablePaise: 0, totalPurchasePaise: 0, lastPurchaseAt: '' };
      if (sortBy === 'payable_desc') return balB.payablePaise - balA.payablePaise || a.name.localeCompare(b.name);
      if (sortBy === 'spend_desc') return balB.totalPurchasePaise - balA.totalPurchasePaise || a.name.localeCompare(b.name);
      if (sortBy === 'recent') return String(balB.lastPurchaseAt || '').localeCompare(String(balA.lastPurchaseAt || ''));
      return a.name.localeCompare(b.name);
    });
    return list;
  }, [activeSuppliers, supplierBalances, search, statusFilter, locationFilter, sortBy]);

  const selectedSupplier = activeSuppliers.find((s) => s.id === selectedId) || null;
  const supTxns = (bizState?.supplierTransactions || []).filter((t) => t.supplierId === selectedId);
  const selectedBalance = selectedId ? supplierBalances.get(selectedId) || null : null;

  function openAddSupplier() {
    setError('');
    setEditTarget(null);
    setSupName('');
    setSupPhone('');
    setSupAddr('');
    setSupDue('');
    setSupNotes('');
    setFormOpen(true);
  }

  function openEditSupplier(sup) {
    setError('');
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
    if (!supName.trim() || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (editTarget) {
        await updateSupplier(user?.id, store?.id, editTarget.id, {
          name: supName.trim(),
          phone: supPhone.trim(),
          address: supAddr.trim(),
          dueDate: supDue,
          notes: supNotes.trim(),
        });
        setNotice('Supplier updated.');
      } else {
        await addSupplier(user?.id, store?.id, {
          name: supName.trim(),
          phone: supPhone.trim(),
          address: supAddr.trim(),
          dueDate: supDue,
          notes: supNotes.trim(),
        });
        setNotice('Supplier added.');
      }
      setFormOpen(false);
      setEditTarget(null);
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to save supplier');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSupTxn(e) {
    e.preventDefault();
    if (!selectedSupplier || !txModalType || busy) return;
    const paise = parseRupeesInputToPaise(txAmount);
    if (!paise) {
      setError('Enter a valid positive amount.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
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
    if (busy) return;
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

  const netPayable = selectedBalance ? selectedBalance.payablePaise : 0;

  return (
    <section
      className="ds-stack"
      aria-label={selectedSupplier ? 'Supplier Khata Profile' : 'Suppliers Management'}
    >
      {selectedSupplier && selectedBalance ? (
        <>
          <div className="ds-row ds-no-print">
            <Button variant="secondary" onClick={() => setSelectedId(null)}>
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Back to Suppliers</span>
            </Button>
            <div className="ds-actions">
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setTxModalType('purchase');
                  setTxDt(toIstDateTimeLocalInput());
                }}
              >
                <Plus size={14} aria-hidden="true" />
                <span>Purchase Bill</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setTxModalType('payment');
                  setTxDt(toIstDateTimeLocalInput());
                }}
              >
                <span>Record Payment</span>
              </Button>
            </div>
          </div>

          {error && <StateBanner kind="error" message={error} />}
          {notice && <StateBanner kind="success" message={notice} />}

          <Card>
            <div className="ds-stack">
              <div className="ds-row">
                <div className="ds-supplier-card-id">
                  <div className="ds-supplier-icon">
                    <Store size={20} aria-hidden="true" />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="ds-actions">
                      <h2 className="ds-card-title" style={{ overflowWrap: 'anywhere' }}>
                        {selectedSupplier.name}
                      </h2>
                      <Badge tone={netPayable > 0 ? 'warning' : 'success'}>
                        {netPayable > 0 ? 'Payable Due' : netPayable < 0 ? 'Advance Credit' : 'Settled'}
                      </Badge>
                    </div>
                    <p className="ds-muted" style={{ margin: '0.25rem 0 0' }}>
                      {selectedSupplier.phone || 'No mobile'}
                      {selectedSupplier.address ? ` · ${selectedSupplier.address}` : ''}
                    </p>
                    {selectedSupplier.dueDate && (
                      <p className="ds-muted" style={{ margin: '0.15rem 0 0' }}>
                        Due date: {formatIstShortDate(selectedSupplier.dueDate)}
                      </p>
                    )}
                    {selectedSupplier.notes && (
                      <p className="ds-muted" style={{ margin: '0.15rem 0 0' }}>
                        Note: {selectedSupplier.notes}
                      </p>
                    )}
                  </div>
                </div>

                <div className="ds-kpi-card" style={{ minWidth: '210px' }}>
                  <div className="ds-kpi-card-head">
                    <span>{netPayable >= 0 ? 'Outstanding Payable' : 'Advance Credit'}</span>
                  </div>
                  <div
                    className={`ds-kpi-card-val ${
                      netPayable > 0 ? 'ds-tx-amount--red' : 'ds-tx-amount--green'
                    }`}
                  >
                    {formatPaiseToRupees(Math.abs(netPayable))}
                  </div>
                </div>
              </div>

              <div className="ds-grid-2">
                <div className="ds-kpi-card">
                  <div className="ds-kpi-card-head">Total Purchases</div>
                  <div className="ds-kpi-card-val">
                    {formatPaiseToRupees(selectedBalance.totalPurchasePaise)}
                  </div>
                </div>
                <div className="ds-kpi-card">
                  <div className="ds-kpi-card-head">Total Paid</div>
                  <div className="ds-kpi-card-val ds-tx-amount--green">
                    {formatPaiseToRupees(selectedBalance.totalPaidPaise)}
                  </div>
                </div>
              </div>

              <div className="ds-actions ds-no-print">
                {sanitizePhoneForTel(selectedSupplier.phone) && (
                  <a
                    href={`tel:${sanitizePhoneForTel(selectedSupplier.phone)}`}
                    className="ds-btn ds-btn--secondary ds-btn--sm"
                  >
                    <Phone size={14} aria-hidden="true" />
                    <span>Call</span>
                  </a>
                )}
                <Button variant="secondary" size="sm" onClick={() => window.print()}>
                  <Printer size={14} aria-hidden="true" />
                  <span>Print Statement</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => openEditSupplier(selectedSupplier)}
                >
                  <Pencil size={14} aria-hidden="true" />
                  <span>Edit Supplier</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  loading={busy}
                  onClick={() => handleArchiveSupplier(selectedSupplier)}
                >
                  <Trash2 size={14} aria-hidden="true" />
                  <span>Archive</span>
                </Button>
              </div>
            </div>
          </Card>

          <Card title={`Supplier Ledger (${supTxns.length})`}>
            {supTxns.length === 0 ? (
              <StateBanner
                kind="empty"
                message="No purchases or payments recorded for this supplier yet."
              />
            ) : (
              <ul className="ds-list">
                {supTxns.map((t) => {
                  const isPurchase = t.type === 'purchase' || t.type === 'payable_adjustment';
                  const img = bizState?.attachments?.[t.id];
                  return (
                    <li
                      key={t.id}
                      className={`ds-list-item ${isPurchase ? 'ds-tx--purple' : 'ds-tx--green'}`}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="ds-actions">
                          <Badge tone={isPurchase ? 'purple' : 'success'}>
                            {t.type === 'purchase'
                              ? 'Purchase'
                              : t.type === 'payment'
                              ? 'Payment Paid'
                              : t.type === 'advance'
                              ? 'Advance'
                              : 'Adjustment'}
                          </Badge>
                          <Badge tone="neutral">
                            {String(t.paymentMethod || 'cash').toUpperCase()}
                          </Badge>
                        </div>
                        <div className="ds-muted" style={{ marginTop: '0.2rem' }}>
                          {formatIstDateTime(t.occurredAt)} IST{t.notes ? ` — ${t.notes}` : ''}
                        </div>
                      </div>
                      <div className="ds-actions">
                        {img && (
                          <Button variant="ghost" size="sm" onClick={() => setZoomImg(img)}>
                            <Paperclip size={14} aria-hidden="true" />
                            <span>Bill</span>
                          </Button>
                        )}
                        <span
                          className={`ds-amount ${
                            isPurchase ? 'ds-tx-amount--purple' : 'ds-tx-amount--green'
                          }`}
                        >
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
            <div
              className="ds-modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="Supplier Entry"
              onClick={(e) => {
                if (e.target === e.currentTarget) setTxModalType(null);
              }}
            >
              <div className="ds-modal ds-stack">
                <div className="ds-modal-header">
                  <h3 className="ds-modal-title">
                    {txModalType === 'purchase'
                      ? 'Record Supplier Purchase'
                      : 'Record Supplier Payment'}
                  </h3>
                  <button
                    type="button"
                    className="ds-icon-close"
                    aria-label="Close supplier entry modal"
                    onClick={() => setTxModalType(null)}
                  >
                    <X size={18} />
                  </button>
                </div>
                <form className="ds-stack ds-stack--sm" onSubmit={handleAddSupTxn}>
                  <FormField id="stx-type" label="Entry Type">
                    <select
                      id="stx-type"
                      className="ds-select"
                      value={txModalType}
                      onChange={(e) => setTxModalType(e.target.value)}
                    >
                      <option value="purchase">Purchase Recorded (Payable +)</option>
                      <option value="payment">Payment Made (Payable -)</option>
                      <option value="advance">Advance Payment (Payable -)</option>
                      <option value="payable_adjustment">Payable Adjustment (+)</option>
                    </select>
                  </FormField>
                  <div className="ds-grid-2">
                    <FormField id="stx-amt" label="Amount (₹) *">
                      <input
                        id="stx-amt"
                        className="ds-input"
                        inputMode="decimal"
                        value={txAmount}
                        onChange={(e) => setTxAmount(e.target.value)}
                        required
                      />
                    </FormField>
                    <FormField id="stx-pm" label="Payment Mode">
                      <select
                        id="stx-pm"
                        className="ds-select"
                        value={txMethod}
                        onChange={(e) => setTxMethod(e.target.value)}
                      >
                        <option value="cash">Cash</option>
                        <option value="upi">UPI</option>
                        <option value="bank">Bank Transfer</option>
                        <option value="credit">Credit / Unpaid</option>
                      </select>
                    </FormField>
                  </div>
                  <FormField id="stx-dt" label="Date & Time (IST)">
                    <input
                      id="stx-dt"
                      type="datetime-local"
                      className="ds-input"
                      value={txDt}
                      onChange={(e) => setTxDt(e.target.value)}
                    />
                  </FormField>
                  <FormField id="stx-notes" label="Notes / Bill Number">
                    <input
                      id="stx-notes"
                      className="ds-input"
                      value={txNotes}
                      onChange={(e) => setTxNotes(e.target.value)}
                    />
                  </FormField>
                  <AttachmentPicker
                    value={txAttachment}
                    onChange={setTxAttachment}
                    disabled={busy}
                  />
                  <div className="ds-actions">
                    <Button type="submit" variant="primary" loading={busy}>
                      Save Entry
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setTxModalType(null)}
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              </div>
            </div>
          )}

          <AttachmentZoomModal
            imageUrl={zoomImg}
            title="Supplier Bill"
            onClose={() => setZoomImg(null)}
          />
        </>
      ) : (
        <>
          <SubPageHeader
            title="Suppliers (Vyapari Khata)"
            subtitle="Manage wholesale vendors, mandi suppliers, contacts, and payable balances."
            onBack={onBack}
            actions={
              <Button variant="primary" className="ds-btn--pill" onClick={openAddSupplier}>
                <Plus size={16} aria-hidden="true" />
                <span>+ Supplier</span>
              </Button>
            }
          />

          {error && <StateBanner kind="error" message={error} />}
          {notice && <StateBanner kind="success" message={notice} />}

          <div className="ds-filter-bar">
            <div className="ds-search-box">
              <Search size={16} className="ds-search-box-icon" aria-hidden="true" />
              <input
                type="search"
                className="ds-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search suppliers by name, phone, or location..."
                aria-label="Search suppliers"
              />
            </div>

            <div className="ds-filter-controls">
              <select
                className="ds-select ds-select--filter"
                aria-label="Filter by supplier status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All Statuses</option>
                <option value="payable">Payable Due</option>
                <option value="settled">Settled / Active</option>
              </select>

              {locations.length > 0 && (
                <select
                  className="ds-select ds-select--filter"
                  aria-label="Filter by location or market"
                  value={locationFilter}
                  onChange={(e) => setLocationFilter(e.target.value)}
                >
                  <option value="all">All Markets / Locations</option>
                  {locations.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              )}

              <select
                className="ds-select ds-select--filter"
                aria-label="Sort suppliers"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
              >
                <option value="payable_desc">Sort: Highest Payable</option>
                <option value="spend_desc">Sort: Highest Spend</option>
                <option value="name_asc">Sort: Name (A–Z)</option>
                <option value="recent">Sort: Recent Purchase</option>
              </select>
            </div>
          </div>

          {loading ? (
            <StateBanner kind="loading" message="Loading suppliers..." />
          ) : filtered.length === 0 ? (
            <StateBanner
              kind="empty"
              message={
                activeSuppliers.length === 0
                  ? 'No suppliers added yet. Click "+ Supplier" to add wholesalers you buy stock from.'
                  : 'No suppliers match your search or filter.'
              }
            />
          ) : (
            <div className="ds-supplier-grid">
              {filtered.map((s) => {
                const bal = supplierBalances.get(s.id) || {
                  payablePaise: 0,
                  totalPurchasePaise: 0,
                  lastPurchaseAt: null,
                };
                const isPayable = bal.payablePaise > 0;
                const displayAmount = isPayable ? bal.payablePaise : bal.totalPurchasePaise;
                const amountCaption = isPayable
                  ? 'Outstanding Payable'
                  : bal.payablePaise < 0
                  ? 'Advance Credit'
                  : bal.lastPurchaseAt
                  ? `Last: ${formatIstShortDate(bal.lastPurchaseAt)}`
                  : 'Total Spend';

                return (
                  <article
                    key={s.id}
                    className="ds-supplier-card"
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
                    <div className="ds-stack ds-stack--sm">
                      <div className="ds-supplier-card-top">
                        <div className="ds-supplier-card-id">
                          <div className="ds-supplier-icon">
                            <Store size={18} aria-hidden="true" />
                          </div>
                          <h3 className="ds-supplier-name" title={s.name}>
                            {s.name}
                          </h3>
                        </div>
                        <Badge tone={isPayable ? 'warning' : 'success'}>
                          {isPayable ? 'Payable' : 'Active'}
                        </Badge>
                      </div>

                      <div className="ds-supplier-meta">
                        <div className="ds-supplier-meta-line">
                          <MapPin size={14} aria-hidden="true" />
                          <span>{s.address || 'Local Market'}</span>
                        </div>
                        <div className="ds-supplier-meta-line">
                          <Phone size={14} aria-hidden="true" />
                          <span>{s.phone || 'No mobile number'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="ds-supplier-footer">
                      <div>
                        <div className="ds-muted" style={{ fontSize: '0.72rem' }}>
                          {amountCaption}
                        </div>
                        <div
                          className={`ds-amount ${
                            isPayable ? 'ds-tx-amount--red' : 'ds-text'
                          }`}
                          style={{ fontSize: '1.08rem' }}
                        >
                          {formatPaiseToRupees(
                            bal.payablePaise < 0 ? Math.abs(bal.payablePaise) : displayAmount
                          )}
                        </div>
                      </div>
                      <span className="ds-supplier-ledger-link">
                        <span>View Ledger</span>
                        <ArrowRight size={14} aria-hidden="true" />
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {formOpen && (
        <div
          className="ds-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Supplier Form"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setFormOpen(false);
              setEditTarget(null);
            }
          }}
        >
          <div className="ds-modal ds-stack">
            <div className="ds-modal-header">
              <h3 className="ds-modal-title">{editTarget ? 'Edit Supplier' : 'Add Supplier'}</h3>
              <button
                type="button"
                className="ds-icon-close"
                aria-label="Close supplier form"
                onClick={() => {
                  setFormOpen(false);
                  setEditTarget(null);
                }}
              >
                <X size={18} />
              </button>
            </div>
            <form className="ds-stack ds-stack--sm" onSubmit={handleSaveSupplier}>
              <div className="ds-grid-2">
                <FormField id="sup-name" label="Supplier Name *">
                  <input
                    id="sup-name"
                    className="ds-input"
                    value={supName}
                    onChange={(e) => setSupName(e.target.value)}
                    placeholder="e.g. Gupta Wholesaler"
                    required
                  />
                </FormField>
                <FormField id="sup-phone" label="Mobile Number">
                  <input
                    id="sup-phone"
                    type="tel"
                    className="ds-input"
                    value={supPhone}
                    onChange={(e) => setSupPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                  />
                </FormField>
                <FormField id="sup-addr" label="Market / Address">
                  <input
                    id="sup-addr"
                    className="ds-input"
                    value={supAddr}
                    onChange={(e) => setSupAddr(e.target.value)}
                    placeholder="e.g. Local Mandi"
                  />
                </FormField>
                <FormField id="sup-due" label="Payment Due Date">
                  <input
                    id="sup-due"
                    type="date"
                    className="ds-input"
                    value={supDue}
                    onChange={(e) => setSupDue(e.target.value)}
                  />
                </FormField>
              </div>
              <FormField id="sup-notes" label="Notes">
                <input
                  id="sup-notes"
                  className="ds-input"
                  value={supNotes}
                  onChange={(e) => setSupNotes(e.target.value)}
                  placeholder="Optional payment terms or remarks"
                />
              </FormField>
              <div className="ds-actions">
                <Button type="submit" variant="primary" loading={busy}>
                  Save Supplier
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setFormOpen(false);
                    setEditTarget(null);
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
