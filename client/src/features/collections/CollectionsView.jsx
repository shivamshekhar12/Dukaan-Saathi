import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckSquare, CreditCard, MessageSquareShare, Square, X } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { SubPageHeader } from '../../components/SubPageHeader.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { formatIstDateTime, formatIstShortDate, getTodayIstDate } from '../../services/dateTimeUtils.js';
import { getTransactionPresentation } from '../../services/transactionPresentation.js';
import { transactionService } from '../../services/transactionService.js';
import {
  buildDefaultReminderText,
  buildSmsUrl,
  buildWhatsAppUrl,
} from '../../utils/phoneUtils.js';

export function CollectionsView({ onSelectCustomer, onBack }) {
  const [sectionTab, setSectionTab] = useState('planner'); // 'planner' | 'payments'
  const [statusTab, setStatusTab] = useState('pending'); // 'pending' | 'today' | 'upcoming' | 'overdue'
  const [sortBy, setSortBy] = useState('highest');
  const [customers, setCustomers] = useState([]);
  const [txns, setTxns] = useState([]);
  const [selectedIds, setSelectedIds] = useState([]);
  const [paymentSearch, setPaymentSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [editingReminderCust, setEditingReminderCust] = useState(null);
  const [reminderMsg, setReminderMsg] = useState('');
  const [dueDateDraft, setDueDateDraft] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [custRes, txRes] = await Promise.all([
        transactionService.listCustomers({ limit: 100 }),
        transactionService.getAllTransactions(),
      ]);
      setCustomers(custRes?.customers || []);
      setTxns(txRes?.transactions || []);
    } catch (err) {
      setError(err?.message || 'Failed to load Collections & Payments');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const today = getTodayIstDate();

  const dueCustomers = useMemo(() => {
    const activeDue = customers.filter((c) => !c.archivedAt && c.balancePaise > 0);
    const filtered = activeDue.filter((c) => {
      if (statusTab === 'today') return c.dueDate === today;
      if (statusTab === 'upcoming') return Boolean(c.dueDate && c.dueDate > today);
      if (statusTab === 'overdue') return Boolean(c.dueDate && c.dueDate < today);
      return true;
    });

    filtered.sort((a, b) => {
      if (sortBy === 'highest') return b.balancePaise - a.balancePaise;
      if (sortBy === 'oldest') return String(a.lastTransactionAt || '').localeCompare(String(b.lastTransactionAt || ''));
      if (sortBy === 'due_date') return String(a.dueDate || '9999-12-31').localeCompare(String(b.dueDate || '9999-12-31'));
      if (sortBy === 'overdue_first') {
        const aOver = a.dueDate && a.dueDate < today ? 0 : 1;
        const bOver = b.dueDate && b.dueDate < today ? 0 : 1;
        if (aOver !== bOver) return aOver - bOver;
        return b.balancePaise - a.balancePaise;
      }
      return String(a.name || '').localeCompare(String(b.name || ''));
    });

    return filtered;
  }, [customers, statusTab, sortBy, today]);

  const paymentStats = useMemo(() => {
    let receivedPaise = 0;
    let sentPaise = 0;
    let cashPaise = 0;
    let upiPaise = 0;
    const rows = [];

    for (const t of txns) {
      if (t.isReversal || t.isReversed) continue;
      if (t.type === 'credit') continue;
      const pres = getTransactionPresentation(t);
      const isIncoming = t.type === 'sale' || t.type === 'repayment' || pres.meta.transferDirection === 'in';
      const isOutgoing = t.type === 'expense' || t.type === 'purchase' || pres.meta.transferDirection === 'out';
      if (isIncoming) receivedPaise += t.amountPaise;
      if (isOutgoing) sentPaise += t.amountPaise;
      if (t.paymentMethod === 'upi') upiPaise += t.amountPaise;
      else cashPaise += t.amountPaise;
      rows.push({ ...t, pres, isIncoming });
    }

    const totalPendingPaise = customers
      .filter((c) => !c.archivedAt && c.balancePaise > 0)
      .reduce((s, c) => s + c.balancePaise, 0);

    const q = paymentSearch.trim().toLowerCase();
    const filteredRows = q
      ? rows.filter((r) => `${r.customerName || ''} ${r.pres.cleanDescription} ${r.paymentMethod || ''}`.toLowerCase().includes(q))
      : rows;

    return { receivedPaise, sentPaise, cashPaise, upiPaise, totalPendingPaise, rows: filteredRows };
  }, [txns, customers, paymentSearch]);

  function toggleSelect(id) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function openReminderFor(cust) {
    setEditingReminderCust(cust);
    setReminderMsg(
      buildDefaultReminderText({
        customerName: cust.name,
        outstandingPaise: cust.balancePaise,
        formatRupees: formatPaiseToRupees,
      })
    );
    setDueDateDraft(cust.dueDate || '');
  }

  async function saveDueDateFromModal(e) {
    e.preventDefault();
    if (!editingReminderCust) return;
    try {
      await transactionService.updateCustomer(editingReminderCust.id, { dueDate: dueDateDraft || null });
      setNotice(`Due date updated for ${editingReminderCust.name}.`);
      setEditingReminderCust(null);
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to update due date');
    }
  }

  const selectedCustomers = customers.filter((c) => selectedIds.includes(c.id));
  const selectedTotalPaise = selectedCustomers.reduce((s, c) => s + Math.max(0, c.balancePaise), 0);

  return (
    <section className="ds-stack" aria-label="Collections and Payments">
      <SubPageHeader
        title="Vasooli & Reminders (Collections)"
        subtitle="Baaki Udhaar list aur WhatsApp/SMS reminders"
        onBack={onBack}
      />
      <Card
        title={
          <span className="ds-actions">
            <CalendarClock size={20} color="var(--ds-primary)" aria-hidden="true" />
            <span>Collections &amp; Payments</span>
          </span>
        }
        actions={
          <div className="ds-actions">
            <Button
              variant={sectionTab === 'planner' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setSectionTab('planner')}
            >
              Collection Planner
            </Button>
            <Button
              variant={sectionTab === 'payments' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setSectionTab('payments')}
            >
              <CreditCard size={14} aria-hidden="true" />
              <span>Payments Overview</span>
            </Button>
          </div>
        }
      >
        <div className="ds-stack">
          {error && <StateBanner kind="error" message={error} />}
          {notice && <StateBanner kind="success" message={notice} />}

          {sectionTab === 'planner' ? (
            <>
              <div className="ds-row">
                <div className="ds-actions">
                  {[
                    { id: 'pending', label: 'All Pending' },
                    { id: 'overdue', label: 'Overdue' },
                    { id: 'today', label: 'Due Today' },
                    { id: 'upcoming', label: 'Upcoming' },
                  ].map((tab) => (
                    <Button
                      key={tab.id}
                      variant={statusTab === tab.id ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => setStatusTab(tab.id)}
                    >
                      {tab.label}
                    </Button>
                  ))}
                </div>

                <select
                  className="ds-select ds-select--filter"
                  aria-label="Sort pending customers"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                >
                  <option value="highest">Highest Outstanding</option>
                  <option value="overdue_first">Overdue First</option>
                  <option value="due_date">Nearest Due Date</option>
                  <option value="oldest">Oldest Activity</option>
                  <option value="name">Customer Name</option>
                </select>
              </div>

              {selectedCustomers.length > 0 && (
                <div className="ds-banner ds-banner--warning">
                  <div>
                    <strong>{selectedCustomers.length} selected</strong> &middot; Total Outstanding:{' '}
                    <span className="ds-amount">{formatPaiseToRupees(selectedTotalPaise)}</span>
                  </div>
                  <div className="ds-actions">
                    <Button variant="primary" size="sm" onClick={() => setBulkOpen(true)}>
                      Review Bulk Reminders
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setSelectedIds([])}>
                      Clear
                    </Button>
                  </div>
                </div>
              )}

              {loading ? (
                <StateBanner kind="loading" message="Loading pending collections..." />
              ) : dueCustomers.length === 0 ? (
                <StateBanner kind="empty" message="No pending collections match this tab." />
              ) : (
                <ul className="ds-list">
                  {dueCustomers.map((c) => {
                    const isOver = c.dueDate && c.dueDate < today;
                    const isChecked = selectedIds.includes(c.id);
                    return (
                      <li key={c.id} className={`ds-list-item ${isOver ? 'ds-tx--red' : 'ds-tx--orange'}`}>
                        <div className="ds-actions">
                          <button
                            type="button"
                            className="ds-btn ds-btn--ghost ds-btn--sm"
                            aria-label={`Select ${c.name} for reminder`}
                            onClick={() => toggleSelect(c.id)}
                          >
                            {isChecked ? <CheckSquare size={18} color="var(--ds-primary)" /> : <Square size={18} />}
                          </button>
                          <div>
                            <div className="ds-actions">
                              <button
                                type="button"
                                className="ds-link-btn"
                                onClick={() => onSelectCustomer?.(c.id)}
                              >
                                <strong>{c.name}</strong>
                              </button>
                              {isOver && <Badge tone="error">Overdue</Badge>}
                              {c.dueDate && !isOver && <Badge tone="info">Due: {formatIstShortDate(c.dueDate)}</Badge>}
                            </div>
                            <div className="ds-muted">
                              {c.phone || 'No phone'} &middot; Last activity:{' '}
                              {c.lastTransactionAt ? formatIstShortDate(c.lastTransactionAt) : 'None'}
                            </div>
                          </div>
                        </div>

                        <div className="ds-actions">
                          <span className="ds-amount ds-tx-amount--orange">
                            {formatPaiseToRupees(c.balancePaise)}
                          </span>
                          <Button variant="secondary" size="sm" onClick={() => openReminderFor(c)}>
                            <MessageSquareShare size={14} aria-hidden="true" />
                            <span>Remind</span>
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          ) : (
            <>
              <div className="ds-kpi-grid">
                <div className="ds-kpi ds-tx--green">
                  <div className="ds-kpi-label">Money Received (Recorded)</div>
                  <div className="ds-kpi-value ds-tx-amount--green">+{formatPaiseToRupees(paymentStats.receivedPaise)}</div>
                </div>
                <div className="ds-kpi ds-tx--red">
                  <div className="ds-kpi-label">Money Sent (Recorded)</div>
                  <div className="ds-kpi-value ds-tx-amount--red">-{formatPaiseToRupees(paymentStats.sentPaise)}</div>
                </div>
                <div className="ds-kpi ds-tx--blue">
                  <div className="ds-kpi-label">Cash / UPI Split</div>
                  <div className="ds-muted" style={{ marginTop: '0.2rem' }}>
                    Cash: {formatPaiseToRupees(paymentStats.cashPaise)} &middot; UPI: {formatPaiseToRupees(paymentStats.upiPaise)}
                  </div>
                </div>
                <div className="ds-kpi ds-tx--orange">
                  <div className="ds-kpi-label">Pending Customer Receivables</div>
                  <div className="ds-kpi-value ds-tx-amount--orange">{formatPaiseToRupees(paymentStats.totalPendingPaise)}</div>
                </div>
              </div>

              <StateBanner
                kind="info"
                message="Payment records reflect entries saved in Dukaan Saathi. Live automated UPI payment gateway / QR verification is not connected and is not simulated."
              />

              <input
                type="search"
                className="ds-input"
                value={paymentSearch}
                onChange={(e) => setPaymentSearch(e.target.value)}
                placeholder="Search recorded payments by customer, method (UPI/Cash), or note..."
                aria-label="Search payment history"
              />

              <ul className="ds-list">
                {paymentStats.rows.slice(0, 40).map((r) => (
                  <li key={r.id} className={`ds-list-item ${r.pres.colorClass}`}>
                    <div>
                      <div className="ds-actions">
                        <Badge tone={r.pres.badgeTone}>{r.pres.label}</Badge>
                        {r.customerName && <strong>{r.customerName}</strong>}
                        {r.paymentMethod && <Badge tone="neutral">{r.paymentMethod.toUpperCase()}</Badge>}
                      </div>
                      <div className="ds-muted">
                        {formatIstDateTime(r.occurredAt)} IST — {r.pres.cleanDescription}
                      </div>
                    </div>
                    <span className={`ds-amount ds-tx-amount--${r.pres.tone}`}>
                      {r.pres.signPrefix}{formatPaiseToRupees(r.amountPaise)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </Card>

      {editingReminderCust && (
        <div className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-label="Send Payment Reminder">
          <div className="ds-modal ds-stack">
            <div className="ds-modal-header">
              <h3 className="ds-modal-title">Remind {editingReminderCust.name}</h3>
              <button type="button" className="ds-icon-close" onClick={() => setEditingReminderCust(null)}>
                <X size={18} />
              </button>
            </div>
            <form className="ds-row" onSubmit={saveDueDateFromModal}>
              <FormField id="col-due-date" label="Repayment Due Date">
                <input
                  id="col-due-date"
                  type="date"
                  className="ds-input"
                  value={dueDateDraft}
                  onChange={(e) => setDueDateDraft(e.target.value)}
                />
              </FormField>
              <Button type="submit" variant="secondary" size="sm">Save Due Date</Button>
            </form>
            <FormField id="col-rem-msg" label="Reminder Message">
              <textarea className="ds-textarea" value={reminderMsg} onChange={(e) => setReminderMsg(e.target.value)} />
            </FormField>
            <div className="ds-actions">
              <a
                href={buildWhatsAppUrl(editingReminderCust.phone, reminderMsg)}
                target="_blank"
                rel="noopener noreferrer"
                className="ds-btn ds-btn--primary ds-btn--sm"
              >
                Open WhatsApp
              </a>
              <a href={buildSmsUrl(editingReminderCust.phone, reminderMsg)} className="ds-btn ds-btn--secondary ds-btn--sm">
                Open SMS
              </a>
              <Button variant="ghost" size="sm" onClick={() => setEditingReminderCust(null)}>Close</Button>
            </div>
          </div>
        </div>
      )}

      {bulkOpen && (
        <div className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-label="Bulk Reminder Preview">
          <div className="ds-modal ds-modal--wide ds-stack">
            <div className="ds-modal-header">
              <h3 className="ds-modal-title">
                Bulk Reminders ({selectedCustomers.length} customers &middot; {formatPaiseToRupees(selectedTotalPaise)})
              </h3>
              <button type="button" className="ds-icon-close" onClick={() => setBulkOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <p className="ds-muted" style={{ margin: 0 }}>
              Review and send each customer reminder individually using WhatsApp or SMS with your approval:
            </p>
            <ul className="ds-list">
              {selectedCustomers.map((c) => {
                const msg = buildDefaultReminderText({
                  customerName: c.name,
                  outstandingPaise: c.balancePaise,
                  formatRupees: formatPaiseToRupees,
                });
                return (
                  <li key={c.id} className="ds-list-item">
                    <div>
                      <strong>{c.name}</strong> ({formatPaiseToRupees(c.balancePaise)})
                      <div className="ds-muted">{msg}</div>
                    </div>
                    <a
                      href={buildWhatsAppUrl(c.phone, msg)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ds-btn ds-btn--primary ds-btn--sm"
                    >
                      WhatsApp
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
