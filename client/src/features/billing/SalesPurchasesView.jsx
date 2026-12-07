import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FileText, Pencil, Plus, Search, ShoppingBag } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { SubPageHeader } from '../../components/SubPageHeader.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { formatIstDateTime, getTodayIstDate, formatIsoToIstDate } from '../../services/dateTimeUtils.js';
import { getTransactionPresentation } from '../../services/transactionPresentation.js';
import { transactionService } from '../../services/transactionService.js';
import { EditTransactionModal } from '../ledger/EditTransactionModal.jsx';
import { InvoicePreviewModal } from './InvoicePreviewModal.jsx';

export function SalesPurchasesView({ user, store, customers = [], onOpenSmartBill, onOpenBillGenerator, onBack }) {
  const [mode, setMode] = useState('sales'); // 'sales' | 'purchases'
  const [search, setSearch] = useState('');
  const [subFilter, setSubFilter] = useState('all');
  const [txns, setTxns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingTxn, setEditingTxn] = useState(null);
  const [invoiceTxn, setInvoiceTxn] = useState(null);

  const loadTxns = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await transactionService.getAllTransactions();
      setTxns(res?.transactions || []);
    } catch (err) {
      setError(err?.message || 'Failed to load sales & purchases');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTxns();
  }, [loadTxns]);

  const today = getTodayIstDate();

  const stats = useMemo(() => {
    const active = txns.filter((t) => !t.isReversal && !t.isReversed);
    let todaySales = 0;
    let totalSales = 0;
    let cashSales = 0;
    let upiSales = 0;
    let creditSales = 0;
    let todayPurchases = 0;
    let totalPurchases = 0;
    let purchasedDone = 0;
    let purchasedPending = 0;

    for (const t of active) {
      const isToday = formatIsoToIstDate(t.occurredAt) === today;
      const pres = getTransactionPresentation(t);
      if (t.type === 'sale') {
        totalSales += t.amountPaise;
        if (isToday) todaySales += t.amountPaise;
        if (t.paymentMethod === 'upi') upiSales += t.amountPaise;
        else cashSales += t.amountPaise;
      } else if (t.type === 'credit') {
        creditSales += t.amountPaise;
      } else if (t.type === 'purchase') {
        totalPurchases += t.amountPaise;
        if (isToday) todayPurchases += t.amountPaise;
        if (pres.meta.purchaseStatus === 'not_purchased') purchasedPending += t.amountPaise;
        else purchasedDone += t.amountPaise;
      }
    }

    const q = search.trim().toLowerCase();
    const list = active.filter((t) => {
      if (mode === 'sales' && t.type !== 'sale' && t.type !== 'credit') return false;
      if (mode === 'purchases' && t.type !== 'purchase') return false;
      if (mode === 'sales') {
        if (subFilter === 'cash' && !(t.type === 'sale' && t.paymentMethod !== 'upi')) return false;
        if (subFilter === 'upi' && !(t.type === 'sale' && t.paymentMethod === 'upi')) return false;
        if (subFilter === 'credit' && t.type !== 'credit') return false;
      } else if (subFilter === 'not_purchased') {
        if (getTransactionPresentation(t).meta.purchaseStatus !== 'not_purchased') return false;
      }
      if (q) {
        const hay = `${t.customerName || ''} ${t.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return {
      todaySales,
      totalSales,
      cashSales,
      upiSales,
      creditSales,
      todayPurchases,
      totalPurchases,
      purchasedDone,
      purchasedPending,
      list,
    };
  }, [txns, today, mode, subFilter, search]);

  return (
    <section className="ds-stack" aria-label="Sales and Purchases Billing">
      <SubPageHeader
        title="Bikri & Kharid (Sales & Bills)"
        subtitle="Bikri, Kharid bills aur PDF invoice generate karein"
        onBack={onBack}
        actions={
          onOpenBillGenerator && (
            <Button variant="primary" size="sm" onClick={onOpenBillGenerator}>
              <FileText size={14} aria-hidden="true" />
              <span>Generate Bill</span>
            </Button>
          )
        }
      />
      <Card
        title={
          <span className="ds-actions">
            <ShoppingBag size={20} color="var(--ds-primary)" aria-hidden="true" />
            <span>{mode === 'sales' ? 'Sales & Invoices' : 'Purchases & Stock Bills'}</span>
          </span>
        }
        actions={
          <div className="ds-actions">
            <Button
              variant={mode === 'sales' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => { setMode('sales'); setSubFilter('all'); }}
            >
              Sales
            </Button>
            <Button
              variant={mode === 'purchases' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => { setMode('purchases'); setSubFilter('all'); }}
            >
              Purchases
            </Button>
            {onOpenSmartBill && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => onOpenSmartBill(mode === 'purchases' ? 'purchase' : 'cash_sale')}
              >
                <Plus size={14} aria-hidden="true" />
                <span>{mode === 'sales' ? 'Add Sale Bill' : 'Add Purchase'}</span>
              </Button>
            )}
          </div>
        }
      >
        <div className="ds-stack">
          {error && <StateBanner kind="error" message={error} />}

          {mode === 'sales' ? (
            <div className="ds-kpi-grid">
              <div className="ds-kpi ds-tx--blue">
                <div className="ds-kpi-label">Today&apos;s Sales</div>
                <div className="ds-kpi-value">{formatPaiseToRupees(stats.todaySales)}</div>
              </div>
              <div className="ds-kpi ds-tx--blue">
                <div className="ds-kpi-label">Cash / UPI Sales</div>
                <div className="ds-muted" style={{ marginTop: '0.2rem' }}>
                  Cash: {formatPaiseToRupees(stats.cashSales)} &middot; UPI: {formatPaiseToRupees(stats.upiSales)}
                </div>
              </div>
              <div className="ds-kpi ds-tx--orange">
                <div className="ds-kpi-label">Credit Sales (Udhaar)</div>
                <div className="ds-kpi-value ds-tx-amount--orange">{formatPaiseToRupees(stats.creditSales)}</div>
              </div>
            </div>
          ) : (
            <div className="ds-kpi-grid">
              <div className="ds-kpi ds-tx--purple">
                <div className="ds-kpi-label">Today&apos;s Purchases</div>
                <div className="ds-kpi-value">{formatPaiseToRupees(stats.todayPurchases)}</div>
              </div>
              <div className="ds-kpi ds-tx--purple">
                <div className="ds-kpi-label">Total Purchases</div>
                <div className="ds-kpi-value">{formatPaiseToRupees(stats.totalPurchases)}</div>
              </div>
              <div className="ds-kpi">
                <div className="ds-kpi-label">Purchased vs Pending</div>
                <div className="ds-muted" style={{ marginTop: '0.2rem' }}>
                  Done: {formatPaiseToRupees(stats.purchasedDone)} &middot; Pending: {formatPaiseToRupees(stats.purchasedPending)}
                </div>
              </div>
            </div>
          )}

          <div className="ds-filter-bar">
            <div className="ds-search-box">
              <Search size={16} className="ds-search-box-icon" aria-hidden="true" />
              <input
                type="search"
                className="ds-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${mode} by customer, supplier, or item...`}
                aria-label={`Search ${mode}`}
              />
            </div>
            <div className="ds-filter-controls">
              <select
                className="ds-select ds-select--filter"
                aria-label={`Filter ${mode}`}
                value={subFilter}
                onChange={(e) => setSubFilter(e.target.value)}
              >
                <option value="all">All</option>
                {mode === 'sales' ? (
                  <>
                    <option value="cash">Cash Sales</option>
                    <option value="upi">UPI Sales</option>
                    <option value="credit">Credit (Udhaar) Sales</option>
                  </>
                ) : (
                  <option value="not_purchased">Pending / Not Purchased</option>
                )}
              </select>
            </div>
          </div>

          {loading ? (
            <StateBanner kind="loading" message={`Loading ${mode}...`} />
          ) : stats.list.length === 0 ? (
            <StateBanner kind="empty" message={`No ${mode} entries found.`} />
          ) : (
            <ul className="ds-list">
              {stats.list.map((t) => {
                const pres = getTransactionPresentation(t);
                return (
                  <li key={t.id} className={`ds-list-item ${pres.colorClass}`}>
                    <div>
                      <div className="ds-actions">
                        <Badge tone={pres.badgeTone}>{pres.label}</Badge>
                        {t.customerName && <strong>{t.customerName}</strong>}
                        {pres.meta.quantity && <Badge tone="neutral">Qty: {pres.meta.quantity}</Badge>}
                      </div>
                      <div className="ds-muted">
                        {formatIstDateTime(t.occurredAt)} IST — {pres.cleanDescription}
                      </div>
                    </div>
                    <div className="ds-actions">
                      <span className={`ds-amount ds-tx-amount--${pres.tone}`}>
                        {formatPaiseToRupees(t.amountPaise)}
                      </span>
                      <Button variant="secondary" size="sm" onClick={() => setInvoiceTxn(t)}>
                        <FileText size={14} aria-hidden="true" />
                        <span>Bill</span>
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setEditingTxn(t)}>
                        <Pencil size={14} aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Card>

      {editingTxn && (
        <EditTransactionModal
          transaction={editingTxn}
          customers={customers}
          user={user}
          store={store}
          onClose={() => setEditingTxn(null)}
          onSaved={async () => {
            setEditingTxn(null);
            await loadTxns();
          }}
        />
      )}

      <InvoicePreviewModal
        open={Boolean(invoiceTxn)}
        transaction={invoiceTxn}
        store={store}
        customerPhone={customers.find((c) => c.id === invoiceTxn?.customerId)?.phone || null}
        onClose={() => setInvoiceTxn(null)}
      />
    </section>
  );
}
