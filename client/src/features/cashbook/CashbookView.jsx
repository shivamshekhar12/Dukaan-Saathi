import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Banknote, Printer, Wallet } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { SubPageHeader } from '../../components/SubPageHeader.jsx';
import {
  addCashbookEntry,
  computeCashbookSummary,
  loadBusinessData,
  setOpeningCashBalance,
} from '../../services/businessStore.js';
import { formatPaiseToRupees, parseRupeesInputToPaise } from '../../services/commandService.js';
import {
  formatIsoToIstDate,
  formatIstDateTime,
  fromIstDateTimeLocalInput,
  getTodayIstDate,
  toIstDateTimeLocalInput,
} from '../../services/dateTimeUtils.js';
import { transactionService } from '../../services/transactionService.js';

export function CashbookView({ user, store, onBack }) {
  const [period, setPeriod] = useState('today');
  const [bizState, setBizState] = useState(null);
  const [ledgerTxns, setLedgerTxns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [openingEdit, setOpeningEdit] = useState(false);
  const [openingInput, setOpeningInput] = useState('0');
  const [entryDir, setEntryDir] = useState(null); // 'in' | 'out' | null
  const [amountInput, setAmountInput] = useState('');
  const [categoryInput, setCategoryInput] = useState('');
  const [partyInput, setPartyInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [dateTimeLocal, setDateTimeLocal] = useState(() => toIstDateTimeLocalInput());
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [biz, txRes] = await Promise.all([
        loadBusinessData(user?.id, store?.id),
        transactionService.getAllTransactions(),
      ]);
      setBizState(biz);
      setOpeningInput(String((biz?.openingCashPaise || 0) / 100));
      setLedgerTxns(txRes?.transactions || []);
    } catch (err) {
      setError(err?.message || 'Failed to load Cashbook');
    } finally {
      setLoading(false);
    }
  }, [user?.id, store?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const { startDate, endDate } = useMemo(() => {
    const today = getTodayIstDate();
    if (period === 'today') return { startDate: today, endDate: today };
    if (period === '7d') {
      const d = formatIsoToIstDate(new Date(Date.now() - 6 * 86400000));
      return { startDate: d, endDate: today };
    }
    if (period === '30d') {
      const d = formatIsoToIstDate(new Date(Date.now() - 29 * 86400000));
      return { startDate: d, endDate: today };
    }
    return { startDate: null, endDate: null };
  }, [period]);

  const cashSummary = useMemo(
    () =>
      computeCashbookSummary({
        transactions: ledgerTxns,
        cashbookEntries: bizState?.cashbookEntries || [],
        openingCashPaise: bizState?.openingCashPaise || 0,
        startDate,
        endDate,
      }),
    [ledgerTxns, bizState, startDate, endDate]
  );

  async function handleSaveOpening(e) {
    e.preventDefault();
    const paise = Math.round(Number(openingInput || 0) * 100);
    if (!Number.isSafeInteger(paise) || paise < 0) {
      setError('Opening cash balance must be ₹0 or positive.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await setOpeningCashBalance(user?.id, store?.id, paise);
      setOpeningEdit(false);
      setNotice('Opening cash balance updated.');
      await loadData();
    } catch (err) {
      setError(err?.message || 'Could not update opening balance');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddEntry(e) {
    e.preventDefault();
    const paise = parseRupeesInputToPaise(amountInput);
    if (!paise) {
      setError('Enter a valid positive amount.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await addCashbookEntry(user?.id, store?.id, {
        direction: entryDir,
        amountPaise: paise,
        category: categoryInput || (entryDir === 'in' ? 'Other Cash In' : 'Shop Expense'),
        partyName: partyInput,
        notes: notesInput,
        occurredAt: fromIstDateTimeLocalInput(dateTimeLocal),
      });
      setEntryDir(null);
      setAmountInput('');
      setCategoryInput('');
      setPartyInput('');
      setNotesInput('');
      setNotice(`Cash ${entryDir === 'in' ? 'In' : 'Out'} entry recorded.`);
      await loadData();
    } catch (err) {
      setError(err?.message || 'Failed to save Cashbook entry');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="ds-stack" aria-label="Cashbook and Cash Register">
      <SubPageHeader
        title="Cashbook (Galla Register)"
        subtitle="Aaj ka cash Jama, Kharcha aur Galla balance"
        onBack={onBack}
      />
      <Card
        title={
          <span className="ds-actions">
            <Wallet size={20} color="var(--ds-primary)" aria-hidden="true" />
            <span>Cashbook (Galla Register)</span>
          </span>
        }
        subtitle="Tracks physical cash movements only (Cash sales, Cash repayments, Cash expenses & Galla entries). UPI/Bank/Udhaar are excluded."
        actions={
          <div className="ds-actions ds-no-print">
            <Button variant="primary" size="sm" onClick={() => { setEntryDir('in'); setDateTimeLocal(toIstDateTimeLocalInput()); }}>
              <ArrowDownLeft size={15} aria-hidden="true" />
              <span>+ Cash In</span>
            </Button>
            <Button variant="danger" size="sm" onClick={() => { setEntryDir('out'); setDateTimeLocal(toIstDateTimeLocalInput()); }}>
              <ArrowUpRight size={15} aria-hidden="true" />
              <span>- Cash Out</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => window.print()}>
              <Printer size={15} aria-hidden="true" />
              <span>Print / PDF</span>
            </Button>
          </div>
        }
      >
        <div className="ds-stack">
          {error && <StateBanner kind="error" message={error} />}
          {notice && <StateBanner kind="success" message={notice} />}

          <div className="ds-kpi-grid">
            <div className="ds-kpi ds-tx--blue">
              <div className="ds-kpi-label">Current Cash in Hand</div>
              <div className="ds-kpi-value">{formatPaiseToRupees(cashSummary.currentCashInHandPaise)}</div>
            </div>
            <div className="ds-kpi ds-tx--green">
              <div className="ds-kpi-label">Total Cash In (Period)</div>
              <div className="ds-kpi-value ds-tx-amount--green">
                +{formatPaiseToRupees(cashSummary.periodCashInPaise)}
              </div>
            </div>
            <div className="ds-kpi ds-tx--red">
              <div className="ds-kpi-label">Total Cash Out (Period)</div>
              <div className="ds-kpi-value ds-tx-amount--red">
                -{formatPaiseToRupees(cashSummary.periodCashOutPaise)}
              </div>
            </div>
            <div className="ds-kpi">
              <div className="ds-kpi-label">Opening Cash Balance</div>
              <div className="ds-row" style={{ gap: '0.35rem' }}>
                <span className="ds-kpi-value">{formatPaiseToRupees(cashSummary.openingCashPaise)}</span>
                <Button variant="ghost" size="sm" className="ds-no-print" onClick={() => setOpeningEdit((v) => !v)}>
                  Edit
                </Button>
              </div>
            </div>
          </div>

          {openingEdit && (
            <form className="ds-toolbar ds-no-print" onSubmit={handleSaveOpening}>
              <FormField id="cb-opening" label="Opening Cash Balance (₹)">
                <input
                  id="cb-opening"
                  type="number"
                  step="0.01"
                  min="0"
                  className="ds-input"
                  value={openingInput}
                  onChange={(e) => setOpeningInput(e.target.value)}
                />
              </FormField>
              <Button type="submit" variant="primary" size="sm" loading={saving}>
                Save Opening
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setOpeningEdit(false)}>
                Cancel
              </Button>
            </form>
          )}

          {entryDir && (
            <Card tone={entryDir === 'in' ? 'success' : 'warning'} title={entryDir === 'in' ? 'Record Cash In' : 'Record Cash Out'}>
              <form className="ds-stack ds-stack--sm" onSubmit={handleAddEntry}>
                <div className="ds-grid-2">
                  <FormField id="cb-amt" label="Amount (₹) *">
                    <input
                      id="cb-amt"
                      type="text"
                      inputMode="decimal"
                      className="ds-input"
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder="e.g. 500"
                      required
                    />
                  </FormField>
                  <FormField id="cb-cat" label="Category / Purpose">
                    <input
                      id="cb-cat"
                      type="text"
                      className="ds-input"
                      value={categoryInput}
                      onChange={(e) => setCategoryInput(e.target.value)}
                      placeholder={entryDir === 'in' ? 'e.g. Counter Cash, Owner Deposit' : 'e.g. Transport, Chai, Bijli Bill'}
                    />
                  </FormField>
                  <FormField id="cb-party" label="Customer / Supplier (Optional)">
                    <input
                      id="cb-party"
                      type="text"
                      className="ds-input"
                      value={partyInput}
                      onChange={(e) => setPartyInput(e.target.value)}
                      placeholder="Optional name"
                    />
                  </FormField>
                  <FormField id="cb-dt" label="Date & Time (IST)">
                    <input
                      id="cb-dt"
                      type="datetime-local"
                      className="ds-input"
                      value={dateTimeLocal}
                      onChange={(e) => setDateTimeLocal(e.target.value)}
                    />
                  </FormField>
                </div>
                <FormField id="cb-notes" label="Notes (Optional)">
                  <input
                    id="cb-notes"
                    type="text"
                    className="ds-input"
                    value={notesInput}
                    onChange={(e) => setNotesInput(e.target.value)}
                    placeholder="Optional details..."
                  />
                </FormField>
                <div className="ds-actions">
                  <Button type="submit" variant="primary" loading={saving}>
                    Save Cash {entryDir === 'in' ? 'In' : 'Out'}
                  </Button>
                  <Button variant="secondary" onClick={() => setEntryDir(null)}>
                    Cancel
                  </Button>
                </div>
              </form>
            </Card>
          )}

          <div className="ds-actions ds-no-print" role="group" aria-label="Cashbook Period">
            {[
              { id: 'today', label: 'Today' },
              { id: '7d', label: 'Last 7 Days' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'all', label: 'All Time' },
            ].map((p) => (
              <Button
                key={p.id}
                variant={period === p.id ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setPeriod(p.id)}
              >
                {p.label}
              </Button>
            ))}
          </div>

          {loading ? (
            <StateBanner kind="loading" message="Reconciling Cashbook..." />
          ) : cashSummary.entries.length === 0 ? (
            <StateBanner kind="empty" message="No physical cash movements recorded for this period." />
          ) : (
            <ul className="ds-list">
              {cashSummary.entries.map((item) => (
                <li
                  key={item.id}
                  className={`ds-list-item ${item.direction === 'in' ? 'ds-tx--green' : 'ds-tx--red'}`}
                >
                  <div>
                    <div className="ds-actions">
                      <Badge tone={item.direction === 'in' ? 'success' : 'error'}>
                        <Banknote size={12} style={{ marginRight: '0.2rem' }} />
                        {item.direction === 'in' ? 'Cash In' : 'Cash Out'}
                      </Badge>
                      <strong>{item.category}</strong>
                      {item.partyName && <span className="ds-muted">({item.partyName})</span>}
                    </div>
                    <div className="ds-muted" style={{ marginTop: '0.2rem' }}>
                      {formatIstDateTime(item.occurredAt)} IST
                      {item.notes ? ` — ${item.notes}` : ''}
                    </div>
                  </div>
                  <span className={`ds-amount ${item.direction === 'in' ? 'ds-tx-amount--green' : 'ds-tx-amount--red'}`}>
                    {item.direction === 'in' ? '+' : '-'}
                    {formatPaiseToRupees(item.amountPaise)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </section>
  );
}
