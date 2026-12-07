import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileText,
  MessageSquareShare,
  Plus,
  Printer,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { SubPageHeader } from '../../components/SubPageHeader.jsx';
import { loadBusinessData } from '../../services/businessStore.js';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { formatIstDateTime } from '../../services/dateTimeUtils.js';
import {
  generateIdempotencyKey,
  transactionService,
} from '../../services/transactionService.js';
import { upgradeService } from '../../services/upgradeService.js';
import { downloadBlob } from '../../utils/exportUtils.js';
import {
  computeInvoiceTotals,
  computeLineTotalRupees,
  computeRateFromLineTotalRupees,
  generateInvoicePdfBlob,
  INVOICE_TYPES,
} from '../../utils/invoiceCalculator.js';
import { buildWhatsAppUrl } from '../../utils/phoneUtils.js';
import { PurchaseBillWorkspace } from './PurchaseBillWorkspace.jsx';

function createEmptyItem() {
  return {
    id: `row_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
    name: '',
    qty: '1',
    rateRupees: '',
    totalRupees: '',
    discountPercent: '0',
    gstPercent: '5',
    lastEdited: 'rate',
  };
}

function getPaymentStatusMeta(inv) {
  const balance = Number(inv?.balanceDuePaise || 0);
  const paid = Number(inv?.paidPaise || 0);
  if (balance <= 0) {
    return { label: 'Paid', tone: 'success' };
  }
  if (paid > 0) {
    return { label: 'Partial Udhaar', tone: 'warning' };
  }
  return { label: 'Udhaar', tone: 'error' };
}

export function BillGeneratorView({
  user,
  store,
  customers = [],
  onBack,
  onDataChanged,
  preselectedCustomerId = '',
}) {
  const [invoiceType, setInvoiceType] = useState('gst_invoice');
  const [billingSection, setBillingSection] = useState('sales'); // 'sales' | 'purchase'
  const [customerId, setCustomerId] = useState(preselectedCustomerId || '');
  const [localAddedCustomers, setLocalAddedCustomers] = useState([]);
  const [shopGstin, setShopGstin] = useState('');
  const [paymentMode, setPaymentMode] = useState('cash');
  const [udhaarRupees, setUdhaarRupees] = useState('');
  const [items, setItems] = useState([createEmptyItem()]);

  const [savedInvoices, setSavedInvoices] = useState([]);
  const [activeInvoice, setActiveInvoice] = useState(null);
  const [modalInvoice, setModalInvoice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Quick Add Customer modal state
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [quickCustName, setQuickCustName] = useState('');
  const [quickCustPhone, setQuickCustPhone] = useState('');
  const [quickCustSaving, setQuickCustSaving] = useState(false);
  const [quickCustErr, setQuickCustErr] = useState('');

  const submittingRef = useRef(false);
  const draftIdempotencyKeyRef = useRef(generateIdempotencyKey());

  const mergedCustomers = useMemo(() => {
    const map = new Map();
    for (const c of customers) {
      if (c && !c.archivedAt) map.set(c.id, c);
    }
    for (const c of localAddedCustomers) {
      if (c && !c.archivedAt && !map.has(c.id)) map.set(c.id, c);
    }
    return Array.from(map.values());
  }, [customers, localAddedCustomers]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [invRes, biz] = await Promise.all([
        upgradeService.listInvoices({ uid: user?.id, storeId: store?.id }).catch(() => ({ invoices: [] })),
        loadBusinessData(user?.id, store?.id).catch(() => null),
      ]);
      setSavedInvoices(invRes?.invoices || []);
      if (biz?.shopGstin && !shopGstin) {
        setShopGstin(biz.shopGstin);
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id, store?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!modalInvoice && !quickCustOpen) return undefined;
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        if (quickCustOpen) setQuickCustOpen(false);
        else if (modalInvoice) setModalInvoice(null);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [modalInvoice, quickCustOpen]);

  const selectedCustomer = useMemo(
    () => mergedCustomers.find((c) => c.id === customerId) || null,
    [mergedCustomers, customerId]
  );

  const liveTotals = useMemo(
    () =>
      computeInvoiceTotals({
        items: items.map((it) => ({
          name: it.name || 'Item',
          qty: Number(it.qty) || 1,
          rateRupees: Number(it.rateRupees) || 0,
          discountPercent: Number(it.discountPercent) || 0,
          gstPercent: Number(it.gstPercent) || 0,
        })),
        invoiceType,
        udhaarRupees: paymentMode === 'udhaar' ? null : udhaarRupees,
        paymentMode,
      }),
    [items, invoiceType, udhaarRupees, paymentMode]
  );

  const udhaarValidationError = useMemo(() => {
    if (paymentMode === 'udhaar' || udhaarRupees === '') return '';
    const val = Number(udhaarRupees);
    if (!Number.isFinite(val) || val < 0) {
      return 'Udhaar amount negative nahi ho sakta.';
    }
    const valPaise = Math.round(val * 100);
    if (valPaise > liveTotals.totalPaise) {
      return `Udhaar rashi bill total (${formatPaiseToRupees(liveTotals.totalPaise)}) se zyada nahi ho sakti.`;
    }
    return '';
  }, [paymentMode, udhaarRupees, liveTotals.totalPaise]);

  function handleInvoiceTypeChange(nextType) {
    setInvoiceType(nextType);
    setItems((prev) =>
      prev.map((row) => {
        if (row.lastEdited === 'total' && row.totalRupees !== '') {
          const nextRate = computeRateFromLineTotalRupees({
            qty: row.qty,
            totalRupees: row.totalRupees,
            discountPercent: row.discountPercent,
            gstPercent: row.gstPercent,
            invoiceType: nextType,
          });
          return { ...row, rateRupees: nextRate > 0 ? String(nextRate) : '0' };
        }
        if (row.rateRupees !== '') {
          const nextTotal = computeLineTotalRupees({
            qty: row.qty,
            rateRupees: row.rateRupees,
            discountPercent: row.discountPercent,
            gstPercent: row.gstPercent,
            invoiceType: nextType,
          });
          return { ...row, totalRupees: String(nextTotal) };
        }
        return row;
      })
    );
  }

  function updateItem(rowId, field, value) {
    setItems((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const next = { ...row, [field]: value };

        if (field === 'rateRupees') {
          next.lastEdited = 'rate';
          if (value === '') {
            next.totalRupees = '';
          } else {
            const calcTotal = computeLineTotalRupees({
              qty: next.qty,
              rateRupees: value,
              discountPercent: next.discountPercent,
              gstPercent: next.gstPercent,
              invoiceType,
            });
            next.totalRupees = String(calcTotal);
          }
          return next;
        }

        if (field === 'totalRupees') {
          next.lastEdited = 'total';
          if (value === '') {
            next.rateRupees = '';
          } else {
            const calcRate = computeRateFromLineTotalRupees({
              qty: next.qty,
              totalRupees: value,
              discountPercent: next.discountPercent,
              gstPercent: next.gstPercent,
              invoiceType,
            });
            next.rateRupees = String(calcRate);
          }
          return next;
        }

        if (field === 'qty' || field === 'discountPercent' || field === 'gstPercent') {
          if (next.lastEdited === 'total' && next.totalRupees !== '') {
            const calcRate = computeRateFromLineTotalRupees({
              qty: next.qty,
              totalRupees: next.totalRupees,
              discountPercent: next.discountPercent,
              gstPercent: next.gstPercent,
              invoiceType,
            });
            next.rateRupees = String(calcRate);
          } else if (next.rateRupees !== '') {
            const calcTotal = computeLineTotalRupees({
              qty: next.qty,
              rateRupees: next.rateRupees,
              discountPercent: next.discountPercent,
              gstPercent: next.gstPercent,
              invoiceType,
            });
            next.totalRupees = String(calcTotal);
          }
        }

        return next;
      })
    );
  }

  function removeItem(rowId) {
    setItems((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== rowId) : prev));
  }

  async function handleQuickAddCustomer(e) {
    e.preventDefault();
    if (quickCustSaving) return;
    const cleanName = quickCustName.trim();
    const cleanPhone = quickCustPhone.trim() || null;
    if (!cleanName) {
      setQuickCustErr('Grahak ka naam zaroori hai.');
      return;
    }

    setQuickCustSaving(true);
    setQuickCustErr('');
    try {
      const res = await transactionService.createCustomer({
        name: cleanName,
        phone: cleanPhone,
      });
      const created = res?.customer;
      if (created?.id) {
        setLocalAddedCustomers((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
        setCustomerId(created.id);
      }
      setQuickCustOpen(false);
      setQuickCustName('');
      setQuickCustPhone('');
      setNotice(`Naya grahak "${created?.name || cleanName}" Khata mein add aur select ho gaya.`);
      onDataChanged?.();
    } catch (err) {
      setQuickCustErr(err?.message || 'Customer save nahi ho saka.');
    } finally {
      setQuickCustSaving(false);
    }
  }

  async function handleGenerateBill(e) {
    e.preventDefault();
    if (submittingRef.current || saving) return;

    setError('');
    setNotice('');

    if (!customerId || !selectedCustomer) {
      setError('Kripya upar se customer select karein ya "+" dabakar naya customer add karein.');
      return;
    }

    const validItems = items
      .filter((it) => String(it.name || '').trim())
      .map((it) => ({
        name: it.name.trim(),
        qty: Math.max(0.01, Number(it.qty) || 1),
        rate: Math.max(0, Number(it.rateRupees) || 0),
        discountPercent: Math.min(100, Math.max(0, Number(it.discountPercent) || 0)),
        gstPercent:
          invoiceType === 'gst_invoice'
            ? Math.min(100, Math.max(0, Number(it.gstPercent) || 0))
            : 0,
      }));

    if (validItems.length === 0) {
      setError('Kam se kam 1 item ka naam aur rate/total daalein.');
      return;
    }

    if (udhaarValidationError) {
      setError(udhaarValidationError);
      return;
    }

    const cleanGstin = shopGstin.trim().toUpperCase();
    if (cleanGstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(cleanGstin)) {
      setError('Sahi 15-character Shop GSTIN daalein (e.g. 27ABCDE1234F1Z5) ya khali chhodein.');
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    try {
      const payload = {
        customerId: selectedCustomer.id,
        customerName: selectedCustomer.name,
        customerPhone: selectedCustomer.phone || null,
        invoiceType,
        shopName: store?.name || 'Dukaan Saathi Store',
        shopGstin: cleanGstin || null,
        items: validItems,
        paymentMode,
        paidPaise: liveTotals.paidPaise,
        idempotencyKey: draftIdempotencyKeyRef.current,
      };
      const res = await upgradeService.createInvoice({
        uid: user?.id,
        storeId: store?.id,
        payload,
      });
      const created = res?.invoice;
      draftIdempotencyKeyRef.current = generateIdempotencyKey();
      setActiveInvoice(created);
      setItems([createEmptyItem()]);
      setUdhaarRupees('');

      const paidSummary =
        created?.paidPaise > 0
          ? ` Jama (${String(created.paymentMode || 'cash').toUpperCase()}): ${formatPaiseToRupees(created.paidPaise)}.`
          : '';
      const udhaarSummary =
        created?.balanceDuePaise > 0
          ? ` Udhaar Khata: ${formatPaiseToRupees(created.balanceDuePaise)} (${selectedCustomer.name} mein link ho gaya).`
          : ' Poora bill Jama ho gaya.';

      setNotice(`Bill ${created?.invoiceNumber || ''} ban gaya!${paidSummary}${udhaarSummary}`);
      await loadData();
      onDataChanged?.();
    } catch (err) {
      setError(err?.message || 'Bill generate nahi ho saka.');
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  }

  function handleDownloadPdf(invoice) {
    if (!invoice) return;
    const blob = generateInvoicePdfBlob(invoice);
    downloadBlob(`${invoice.invoiceNumber || 'dukaan-saathi-bill'}.pdf`, blob);
  }

  function buildShareMessage(invoice) {
    if (!invoice) return '';
    return [
      `*${invoice.shopName || store?.name || 'Dukaan Saathi'}*`,
      invoice.shopGstin ? `GSTIN: ${invoice.shopGstin}` : null,
      `Bill No: ${invoice.invoiceNumber}`,
      `Customer: ${invoice.customerName}`,
      `Items: ${(invoice.items || []).map((i) => `${i.name} x${i.qty}`).join(', ')}`,
      invoice.taxPaise > 0 ? `Tax (GST): ${formatPaiseToRupees(invoice.taxPaise)}` : null,
      `*Total Bill: ${formatPaiseToRupees(invoice.totalPaise)}*`,
      `Jama (${String(invoice.paymentMode || 'cash').toUpperCase()}): ${formatPaiseToRupees(invoice.paidPaise)}`,
      invoice.balanceDuePaise > 0
        ? `*Baaki Udhaar: ${formatPaiseToRupees(invoice.balanceDuePaise)}*`
        : 'Status: Paid in Full',
    ]
      .filter(Boolean)
      .join('\n');
  }

  return (
    <section className="ds-stack" aria-label="Generate Digital Bill">
      <SubPageHeader
        title="Bill Banao (Generate & Scan Bills)"
        subtitle="Sales bills banayein ya supplier purchase bills scan/verify karein"
        onBack={onBack}
        actions={
          <div className="ds-actions" role="tablist" aria-label="Billing Mode Switch">
            <Button
              type="button"
              size="sm"
              variant={billingSection === 'sales' ? 'primary' : 'secondary'}
              onClick={() => setBillingSection('sales')}
            >
              Sales Bill (Bikri)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={billingSection === 'purchase' ? 'primary' : 'secondary'}
              onClick={() => setBillingSection('purchase')}
            >
              Purchase Bills / Upload Bill
            </Button>
          </div>
        }
      />

      {billingSection === 'purchase' ? (
        <PurchaseBillWorkspace user={user} store={store} onDataChanged={onDataChanged} />
      ) : (
        <>

      {error && <StateBanner kind="error" message={error} />}
      {notice && <StateBanner kind="success" message={notice} />}

      <Card
        title={
          <span className="ds-actions">
            <FileText size={18} color="var(--ds-primary)" aria-hidden="true" />
            <span>Naya Bill Details</span>
          </span>
        }
      >
        <form className="ds-stack" onSubmit={handleGenerateBill}>
          <div className="ds-actions" role="group" aria-label="Bill Format">
            {INVOICE_TYPES.map((t) => (
              <Button
                key={t.id}
                type="button"
                size="sm"
                variant={invoiceType === t.id ? 'primary' : 'secondary'}
                onClick={() => handleInvoiceTypeChange(t.id)}
              >
                {t.shortLabel}
              </Button>
            ))}
          </div>

          <div className="ds-grid-2">
            <FormField id="bill-customer" label="Select Customer (Grahak Chunein) *">
              <div className="ds-customer-select-row">
                <select
                  id="bill-customer"
                  className="ds-select"
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  required
                >
                  <option value="">-- Select Customer --</option>
                  {mergedCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `(${c.phone})` : ''}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="ds-quick-add-cust-btn"
                  title="Naya Customer Jodein"
                  aria-label="Quick Add Customer"
                  onClick={() => {
                    setQuickCustErr('');
                    setQuickCustOpen(true);
                  }}
                >
                  <UserPlus size={16} aria-hidden="true" />
                  <span>Add</span>
                </Button>
              </div>
            </FormField>

            <FormField id="bill-gstin" label="Shop GSTIN (Optional)">
              <input
                id="bill-gstin"
                type="text"
                className="ds-input"
                maxLength={15}
                placeholder="e.g. 27ABCDE1234F1Z5"
                value={shopGstin}
                onChange={(e) => setShopGstin(e.target.value.toUpperCase())}
              />
            </FormField>
          </div>

          <div className="ds-stack ds-stack--sm">
            <div className="ds-row">
              <strong>Items List (Rate aur Total dono editable hain)</strong>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setItems((prev) => [...prev, createEmptyItem()])}
              >
                <Plus size={14} /> <span>Add Item</span>
              </Button>
            </div>

            {items.map((row, index) => (
              <div
                key={row.id}
                className={`ds-bill-item-row ${
                  invoiceType !== 'gst_invoice' ? 'ds-bill-item-row--no-gst' : ''
                }`}
              >
                <FormField id={`item-name-${row.id}`} label={index === 0 ? 'Item Name' : 'Item'}>
                  <input
                    id={`item-name-${row.id}`}
                    type="text"
                    className="ds-input"
                    placeholder="e.g. Aata 10kg"
                    value={row.name}
                    onChange={(e) => updateItem(row.id, 'name', e.target.value)}
                  />
                </FormField>
                <FormField id={`item-qty-${row.id}`} label="Qty">
                  <input
                    id={`item-qty-${row.id}`}
                    type="number"
                    min="0.01"
                    step="any"
                    className="ds-input"
                    value={row.qty}
                    onChange={(e) => updateItem(row.id, 'qty', e.target.value)}
                  />
                </FormField>
                <FormField id={`item-rate-${row.id}`} label="Rate (₹)">
                  <input
                    id={`item-rate-${row.id}`}
                    type="number"
                    min="0"
                    step="any"
                    className="ds-input"
                    placeholder="0"
                    value={row.rateRupees}
                    onChange={(e) => updateItem(row.id, 'rateRupees', e.target.value)}
                  />
                </FormField>
                <FormField id={`item-disc-${row.id}`} label="Disc %">
                  <input
                    id={`item-disc-${row.id}`}
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    className="ds-input"
                    value={row.discountPercent}
                    onChange={(e) => updateItem(row.id, 'discountPercent', e.target.value)}
                  />
                </FormField>
                {invoiceType === 'gst_invoice' && (
                  <FormField id={`item-gst-${row.id}`} label="GST %">
                    <input
                      id={`item-gst-${row.id}`}
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      className="ds-input"
                      value={row.gstPercent}
                      onChange={(e) => updateItem(row.id, 'gstPercent', e.target.value)}
                    />
                  </FormField>
                )}
                <FormField id={`item-total-${row.id}`} label="Total (₹)">
                  <input
                    id={`item-total-${row.id}`}
                    type="number"
                    min="0"
                    step="any"
                    className="ds-input"
                    placeholder="0"
                    value={row.totalRupees}
                    onChange={(e) => updateItem(row.id, 'totalRupees', e.target.value)}
                  />
                </FormField>
                <div className="ds-bill-item-remove">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label="Remove item"
                    disabled={items.length <= 1}
                    onClick={() => removeItem(row.id)}
                  >
                    <Trash2 size={15} />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="ds-grid-2">
            <FormField id="bill-payment-mode" label="Payment Mode (Jama kaise hua)">
              <select
                id="bill-payment-mode"
                className="ds-select"
                value={paymentMode}
                onChange={(e) => {
                  const next = e.target.value;
                  setPaymentMode(next);
                  if (next === 'udhaar') {
                    setUdhaarRupees(
                      liveTotals.totalPaise > 0 ? String((liveTotals.totalPaise / 100).toFixed(2)) : '0'
                    );
                  } else if (paymentMode === 'udhaar') {
                    setUdhaarRupees('');
                  }
                }}
              >
                <option value="cash">Cash (Nagad)</option>
                <option value="upi">UPI / PhonePe / GPay</option>
                <option value="card">Card</option>
                <option value="udhaar">Full Udhaar (Credit — Poora Baaki)</option>
              </select>
            </FormField>

            <FormField
              id="bill-udhaar-rupees"
              label="Udhaar (₹) — Unpaid / Credit Amount"
              hint={
                paymentMode === 'udhaar'
                  ? 'Full Udhaar mode mein poora bill credit khate mein jayega.'
                  : 'Agar aadha paisa abhi mila aur kuch baaki hai, toh baaki rashi yahan daalein.'
              }
            >
              <input
                id="bill-udhaar-rupees"
                type="number"
                min="0"
                step="any"
                className="ds-input"
                placeholder="0 (Full Paid)"
                disabled={paymentMode === 'udhaar'}
                value={
                  paymentMode === 'udhaar'
                    ? (liveTotals.totalPaise / 100).toFixed(2)
                    : udhaarRupees
                }
                onChange={(e) => setUdhaarRupees(e.target.value)}
              />
            </FormField>
          </div>

          {udhaarValidationError && <StateBanner kind="error" message={udhaarValidationError} />}

          <div className="ds-kpi ds-kpi--summary">
            <div>
              Subtotal: <strong>{formatPaiseToRupees(liveTotals.subtotalPaise)}</strong>
            </div>
            <div>
              Discount: <strong>-{formatPaiseToRupees(liveTotals.discountPaise)}</strong>
            </div>
            {invoiceType === 'gst_invoice' && (
              <div>
                GST Tax: <strong>{formatPaiseToRupees(liveTotals.taxPaise)}</strong>
              </div>
            )}
            <div>
              Grand Total: <strong>{formatPaiseToRupees(liveTotals.totalPaise)}</strong>
            </div>
            <div>
              Paid ({paymentMode.toUpperCase()}):{' '}
              <strong className="ds-tx-amount--green">{formatPaiseToRupees(liveTotals.paidPaise)}</strong>
            </div>
            <div>
              Udhaar (Credit):{' '}
              <strong className={liveTotals.balanceDuePaise > 0 ? 'ds-tx-amount--red' : ''}>
                {formatPaiseToRupees(liveTotals.balanceDuePaise)}
              </strong>
            </div>
            <div>
              Remaining Amount:{' '}
              <strong>{formatPaiseToRupees(liveTotals.balanceDuePaise)}</strong>
            </div>
          </div>

          <div className="ds-actions">
            <Button type="submit" variant="primary" disabled={saving || Boolean(udhaarValidationError)}>
              {saving ? 'Saving Bill & Khata...' : 'Generate Bill & Save'}
            </Button>
          </div>
        </form>
      </Card>

      {activeInvoice && (
        <Card
          title={`Invoice Preview — ${activeInvoice.invoiceNumber}`}
          className="ds-printable-bill"
          actions={
            <div className="ds-actions ds-no-print">
              <Button variant="primary" size="sm" onClick={() => handleDownloadPdf(activeInvoice)}>
                <Download size={14} /> <span>Download PDF</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => window.print()}>
                <Printer size={14} /> <span>Print</span>
              </Button>
              <a
                href={buildWhatsAppUrl(activeInvoice.customerPhone, buildShareMessage(activeInvoice))}
                target="_blank"
                rel="noopener noreferrer"
                className="ds-btn ds-btn--secondary ds-btn--sm"
              >
                <MessageSquareShare size={14} /> <span>WhatsApp</span>
              </a>
            </div>
          }
        >
          <div className="ds-stack ds-stack--sm">
            <div className="ds-row">
              <div>
                <strong>{activeInvoice.shopName}</strong>
                {activeInvoice.shopGstin && (
                  <div className="ds-muted">GSTIN: {activeInvoice.shopGstin}</div>
                )}
              </div>
              <div style={{ textAlign: 'right' }}>
                <Badge tone="neutral">{activeInvoice.invoiceNumber}</Badge>
                <div className="ds-muted">{formatIstDateTime(activeInvoice.createdAt)}</div>
              </div>
            </div>
            <div>
              <strong>Grahak:</strong> {activeInvoice.customerName}{' '}
              {activeInvoice.customerPhone ? `(${activeInvoice.customerPhone})` : ''}
            </div>
            <div className="ds-kpi">
              <div>Total: <strong>{formatPaiseToRupees(activeInvoice.totalPaise)}</strong></div>
              <div>Jama: <strong>{formatPaiseToRupees(activeInvoice.paidPaise)}</strong></div>
              <div>Remaining Udhaar: <strong>{formatPaiseToRupees(activeInvoice.balanceDuePaise)}</strong></div>
            </div>
          </div>
        </Card>
      )}

      <Card
        title="Recent Bills (Banaye Gaye Bills)"
        subtitle="Kisi bhi bill par click karke poori detail dekhein"
      >
        {loading ? (
          <div className="ds-muted">Loading bills...</div>
        ) : savedInvoices.length === 0 ? (
          <StateBanner kind="empty" message="Abhi tak koi digital bill nahi bana hai." />
        ) : (
          <div className="ds-stack ds-stack--sm">
            {savedInvoices.slice(0, 15).map((inv) => {
              const statusMeta = getPaymentStatusMeta(inv);
              return (
                <div
                  key={inv.id}
                  className="ds-txn-row ds-bill-card-row"
                  role="button"
                  tabIndex={0}
                  onClick={() => setModalInvoice(inv)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setModalInvoice(inv);
                    }
                  }}
                >
                  <div>
                    <div className="ds-actions">
                      <span className="ds-txn-title">
                        {inv.invoiceNumber} — {inv.customerName}
                      </span>
                      <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                    </div>
                    <div className="ds-muted">
                      {formatIstDateTime(inv.createdAt)} • Mode: {String(inv.paymentMode || 'cash').toUpperCase()}
                      {inv.paidPaise > 0 ? ` • Paid: ${formatPaiseToRupees(inv.paidPaise)}` : ''}
                      {inv.balanceDuePaise > 0
                        ? ` • Baaki Udhaar: ${formatPaiseToRupees(inv.balanceDuePaise)}`
                        : ''}
                    </div>
                  </div>
                  <div className="ds-actions" onClick={(e) => e.stopPropagation()}>
                    <strong>{formatPaiseToRupees(inv.totalPaise)}</strong>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => handleDownloadPdf(inv)}
                    >
                      <Download size={14} /> <span>PDF</span>
                    </Button>
                    <a
                      href={buildWhatsAppUrl(inv.customerPhone, buildShareMessage(inv))}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ds-btn ds-btn--ghost ds-btn--sm"
                    >
                      Share
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {quickCustOpen && (
        <div
          className="ds-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Quick Add Customer"
          onClick={(e) => {
            if (e.target === e.currentTarget && !quickCustSaving) setQuickCustOpen(false);
          }}
        >
          <div className="ds-modal">
            <div className="ds-modal-header">
              <h3 className="ds-modal-title">Naya Customer Jodein</h3>
              <button
                type="button"
                className="ds-icon-close"
                onClick={() => !quickCustSaving && setQuickCustOpen(false)}
                aria-label="Close Add Customer popup"
              >
                <X size={18} />
              </button>
            </div>
            <form className="ds-stack ds-stack--sm" onSubmit={handleQuickAddCustomer}>
              <FormField id="quick-cust-name" label="Customer Name *">
                <input
                  id="quick-cust-name"
                  type="text"
                  className="ds-input"
                  placeholder="e.g. Suresh Sharma"
                  value={quickCustName}
                  onChange={(e) => setQuickCustName(e.target.value)}
                  disabled={quickCustSaving}
                  autoFocus
                  required
                />
              </FormField>
              <FormField id="quick-cust-phone" label="Phone Number (Optional)">
                <input
                  id="quick-cust-phone"
                  type="tel"
                  className="ds-input"
                  placeholder="e.g. 9876543210"
                  value={quickCustPhone}
                  onChange={(e) => setQuickCustPhone(e.target.value)}
                  disabled={quickCustSaving}
                />
              </FormField>
              {quickCustErr && <StateBanner kind="error" message={quickCustErr} />}
              <div className="ds-actions">
                <Button type="submit" variant="primary" loading={quickCustSaving}>
                  {quickCustSaving ? 'Saving...' : 'Save & Select Customer'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={quickCustSaving}
                  onClick={() => setQuickCustOpen(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modalInvoice && (
        <div
          className="ds-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Bill Details ${modalInvoice.invoiceNumber}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalInvoice(null);
          }}
        >
          <div className="ds-modal ds-modal--wide ds-printable-bill">
            <div className="ds-modal-header ds-no-print">
              <div className="ds-actions">
                <h3 className="ds-modal-title">Bill Details — {modalInvoice.invoiceNumber}</h3>
                <Badge tone={getPaymentStatusMeta(modalInvoice).tone}>
                  {getPaymentStatusMeta(modalInvoice).label}
                </Badge>
              </div>
              <button
                type="button"
                className="ds-icon-close"
                onClick={() => setModalInvoice(null)}
                aria-label="Close bill popup"
              >
                <X size={18} />
              </button>
            </div>

            <div className="ds-invoice-sheet">
              <div className="ds-invoice-head">
                <div>
                  <h2 style={{ margin: 0 }}>{modalInvoice.shopName || store?.name || 'Dukaan Saathi'}</h2>
                  {modalInvoice.shopGstin && <div className="ds-muted">GSTIN: {modalInvoice.shopGstin}</div>}
                </div>
                <div style={{ textAlign: 'right' }}>
                  <strong>{String(modalInvoice.invoiceType || 'gst_invoice').replace(/_/g, ' ').toUpperCase()}</strong>
                  <div className="ds-muted">#{modalInvoice.invoiceNumber}</div>
                  <div className="ds-muted">{formatIstDateTime(modalInvoice.createdAt)} IST</div>
                </div>
              </div>

              <hr className="ds-divider" />

              <div className="ds-row">
                <div>
                  <div className="ds-muted">Customer (Grahak)</div>
                  <strong>{modalInvoice.customerName}</strong>
                  {modalInvoice.customerPhone && <div className="ds-muted">{modalInvoice.customerPhone}</div>}
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="ds-muted">Payment Mode</div>
                  <strong>{String(modalInvoice.paymentMode || 'cash').toUpperCase()}</strong>
                </div>
              </div>

              <div className="ds-table-wrap">
                <table className="ds-invoice-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Qty</th>
                      <th>Rate</th>
                      <th>Disc %</th>
                      <th>GST %</th>
                      <th style={{ textAlign: 'right' }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(modalInvoice.items || []).map((item, idx) => (
                      <tr key={`${item.name}-${idx}`}>
                        <td>{item.name}</td>
                        <td>{item.qty ?? item.quantity ?? 1}</td>
                        <td>{formatPaiseToRupees(item.ratePaise || 0)}</td>
                        <td>{Number(item.discountPercent || 0)}%</td>
                        <td>{Number(item.gstPercent || 0)}%</td>
                        <td style={{ textAlign: 'right' }}>
                          {formatPaiseToRupees(item.lineTotalPaise || 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <hr className="ds-divider" />

              <div className="ds-kpi ds-kpi--summary">
                <div>
                  Subtotal: <strong>{formatPaiseToRupees(modalInvoice.subtotalPaise)}</strong>
                </div>
                <div>
                  Discount: <strong>-{formatPaiseToRupees(modalInvoice.discountPaise || 0)}</strong>
                </div>
                {modalInvoice.invoiceType === 'gst_invoice' && (
                  <div>
                    GST (CGST+SGST): <strong>{formatPaiseToRupees(modalInvoice.taxPaise || 0)}</strong>
                  </div>
                )}
                <div>
                  Grand Total: <strong>{formatPaiseToRupees(modalInvoice.totalPaise)}</strong>
                </div>
                <div>
                  Paid ({String(modalInvoice.paymentMode || 'cash').toUpperCase()}):{' '}
                  <strong className="ds-tx-amount--green">
                    {formatPaiseToRupees(modalInvoice.paidPaise)}
                  </strong>
                </div>
                <div>
                  Udhaar (Remaining):{' '}
                  <strong className={modalInvoice.balanceDuePaise > 0 ? 'ds-tx-amount--red' : ''}>
                    {formatPaiseToRupees(modalInvoice.balanceDuePaise)}
                  </strong>
                </div>
              </div>
            </div>

            <div className="ds-actions ds-no-print" style={{ marginTop: '0.75rem' }}>
              <Button variant="primary" size="sm" onClick={() => handleDownloadPdf(modalInvoice)}>
                <Download size={14} /> <span>Download PDF</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => window.print()}>
                <Printer size={14} /> <span>Print</span>
              </Button>
              <a
                href={buildWhatsAppUrl(modalInvoice.customerPhone, buildShareMessage(modalInvoice))}
                target="_blank"
                rel="noopener noreferrer"
                className="ds-btn ds-btn--secondary ds-btn--sm"
              >
                <MessageSquareShare size={14} /> <span>WhatsApp</span>
              </a>
              <Button variant="ghost" size="sm" onClick={() => setModalInvoice(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </section>
  );
}
