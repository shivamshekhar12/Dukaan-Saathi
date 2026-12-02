import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { dashboardService, getTodayIstDate } from '../../services/dashboardService.js';
import { AudioPlaybackControls } from '../speech/AudioPlaybackControls.jsx';
import { DailySummaryCard } from './DailySummaryCard.jsx';
import { DashboardAnalytics } from './DashboardAnalytics.jsx';
import { RecentTransactionsList } from './RecentTransactionsList.jsx';

export function DashboardView({ customers, speechStatus, onDataChanged }) {
  const [istDate, setIstDate] = useState(() => getTodayIstDate());
  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState('');

  const [page, setPage] = useState(1);
  const [transactions, setTransactions] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [txnsLoading, setTxnsLoading] = useState(true);
  const [txnsError, setTxnsError] = useState('');
  const [analyticsTick, setAnalyticsTick] = useState(0);

  const [lookupCustomerId, setLookupCustomerId] = useState('');
  const [lookupResult, setLookupResult] = useState(null);
  const [lookupError, setLookupError] = useState('');

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    setSummaryError('');
    try {
      const data = await dashboardService.getDailySummary(istDate);
      setSummary(data);
    } catch (err) {
      setSummaryError(err?.message || 'Failed to load daily summary');
    } finally {
      setSummaryLoading(false);
    }
  }, [istDate]);

  const loadRecent = useCallback(async () => {
    setTxnsLoading(true);
    setTxnsError('');
    try {
      const data = await dashboardService.getRecentTransactions({ page, limit: 10 });
      setTransactions(data.transactions || []);
      setPagination(data.pagination || null);
    } catch (err) {
      setTxnsError(err?.message || 'Failed to load recent transactions');
    } finally {
      setTxnsLoading(false);
    }
  }, [page]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    loadRecent();
  }, [loadRecent]);

  async function handleLookupBalance(e) {
    e.preventDefault();
    if (!lookupCustomerId) return;
    setLookupError('');
    setLookupResult(null);
    try {
      const data = await dashboardService.queryCustomerBalance(lookupCustomerId);
      setLookupResult(data);
    } catch (err) {
      setLookupError(err?.message || 'Failed to query customer balance');
    }
  }

  return (
    <section className="ds-stack" aria-label="Store Dashboard">
      <DailySummaryCard
        summary={summary}
        istDate={istDate}
        loading={summaryLoading}
        error={summaryError}
        speechStatus={speechStatus}
        onDateChange={setIstDate}
      />

      <DashboardAnalytics refreshTrigger={analyticsTick} />

      <Card
        aria-label="Quick Customer Balance Query"
        title="Check Customer Balance (Read-Only)"
      >
        <div className="ds-stack ds-stack--sm">
          {customers.length === 0 ? (
            <StateBanner
              kind="empty"
              message="No active customers yet. Add a customer in Khata to check balances."
            />
          ) : (
            <form className="ds-toolbar" onSubmit={handleLookupBalance}>
              <div className="ds-toolbar-grow">
                <FormField id="dashboard-customer-lookup" label="Select Customer">
                  <select
                    id="dashboard-customer-lookup"
                    className="ds-select"
                    value={lookupCustomerId}
                    onChange={(e) => setLookupCustomerId(e.target.value)}
                  >
                    <option value="">-- Select customer --</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>
              <Button
                type="submit"
                variant="primary"
                disabled={!lookupCustomerId}
              >
                Check Balance
              </Button>
            </form>
          )}

          {lookupError && <StateBanner kind="error" message={lookupError} />}

          {lookupResult && (
            <div className="ds-banner">
              <div>
                <strong>{lookupResult.customer_name}</strong> owes{' '}
                <span className="ds-amount">
                  {formatPaiseToRupees(lookupResult.balance_paise)}
                </span>
              </div>
              <AudioPlaybackControls
                text={`${lookupResult.customer_name} balance is ${formatPaiseToRupees(lookupResult.balance_paise)}.`}
                speechStatus={speechStatus}
                label="Speak Balance"
              />
            </div>
          )}
        </div>
      </Card>

      <RecentTransactionsList
        transactions={transactions}
        customers={customers}
        pagination={pagination}
        loading={txnsLoading}
        error={txnsError}
        onPageChange={setPage}
        onTransactionChanged={async () => {
          setAnalyticsTick((n) => n + 1);
          await Promise.all([loadSummary(), loadRecent()]);
          onDataChanged?.();
        }}
      />
    </section>
  );
}
