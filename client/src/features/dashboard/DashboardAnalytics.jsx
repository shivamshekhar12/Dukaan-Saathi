import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Card } from '../../components/Card.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { dashboardService } from '../../services/dashboardService.js';

export function DashboardAnalytics({ refreshTrigger = 0 }) {
  const [days, setDays] = useState(7);
  const [metric, setMetric] = useState('sales'); // 'sales' | 'count'
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeBarIndex, setActiveBarIndex] = useState(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await dashboardService.getAnalytics(days);
      setAnalytics(data);
      setActiveBarIndex(null);
    } catch (err) {
      setError(err?.message || 'Failed to load analytics');
    } finally {
      setLoading(false);
    }
  }, [days, refreshTrigger]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const series = analytics?.series || [];
  const totals = analytics?.totals || {
    salesPaise: 0,
    cashSalesPaise: 0,
    upiSalesPaise: 0,
    creditPaise: 0,
    repaymentPaise: 0,
    expensePaise: 0,
    purchasePaise: 0,
    transactionCount: 0,
  };
  const popularTypes = analytics?.popularTypes || [];

  const maxSales = Math.max(1, ...series.map((d) => Math.max(0, d.salesPaise)));
  const maxCount = Math.max(1, ...series.map((d) => Math.max(0, d.transactionCount || 0)));
  const selectedPoint =
    activeBarIndex !== null && series[activeBarIndex] ? series[activeBarIndex] : null;

  const creditVsRepayMax = Math.max(1, totals.creditPaise, totals.repaymentPaise);
  const salesVsExpenseMax = Math.max(1, totals.salesPaise, totals.expensePaise);

  return (
    <Card
      aria-label="Sales and Ledger Analytics"
      title={
        <span className="ds-actions">
          <BarChart3 size={18} color="var(--ds-primary)" aria-hidden="true" />
          <span>Sales &amp; Cashflow Analytics (Last {days} Days)</span>
        </span>
      }
      subtitle="Computed directly from your stored ledger entries (Sales shown are gross revenue, not profit)."
      actions={
        <div className="ds-actions">
          <div className="ds-segmented ds-segmented--light" role="group" aria-label="Analytics Date Range">
            <button
              type="button"
              className={`ds-segmented-btn ${days === 7 ? 'ds-segmented-btn--active' : ''}`}
              onClick={() => setDays(7)}
            >
              7 Days
            </button>
            <button
              type="button"
              className={`ds-segmented-btn ${days === 30 ? 'ds-segmented-btn--active' : ''}`}
              onClick={() => setDays(30)}
            >
              30 Days
            </button>
          </div>
          <div className="ds-segmented" role="group" aria-label="Analytics Metric">
            <button
              type="button"
              className={`ds-segmented-btn ${metric === 'sales' ? 'ds-segmented-btn--active' : ''}`}
              onClick={() => setMetric('sales')}
            >
              Sales (₹)
            </button>
            <button
              type="button"
              className={`ds-segmented-btn ${metric === 'count' ? 'ds-segmented-btn--active' : ''}`}
              onClick={() => setMetric('count')}
            >
              Entries
            </button>
          </div>
        </div>
      }
    >
      <div className="ds-stack">
        {error && <StateBanner kind="error" message={error} />}

        {loading ? (
          <StateBanner kind="loading" message="Calculating sales charts from ledger..." />
        ) : totals.transactionCount === 0 ? (
          <StateBanner
            kind="empty"
            message={`No transactions recorded in the last ${days} days yet. Record a sale or udhaar entry to view trends.`}
          />
        ) : (
          <>
            <div className="ds-chart-panel" style={{ background: 'var(--ds-surface)' }}>
              <div className="ds-row" style={{ marginBottom: '0.65rem' }}>
                <div className="ds-actions" style={{ gap: '0.75rem' }}>
                  <strong>
                    {metric === 'sales'
                      ? `Daily Gross Sales (${formatPaiseToRupees(totals.salesPaise)})`
                      : `Daily Ledger Entries (${totals.transactionCount})`}
                  </strong>
                  {metric === 'sales' && (
                    <span className="ds-actions ds-muted" style={{ fontSize: '0.75rem', gap: '0.65rem' }}>
                      <span className="ds-actions" style={{ gap: '0.3rem' }}>
                        <span
                          style={{
                            width: '9px',
                            height: '9px',
                            borderRadius: '9999px',
                            background: 'var(--ds-primary)',
                            display: 'inline-block',
                          }}
                        />
                        Cash
                      </span>
                      <span className="ds-actions" style={{ gap: '0.3rem' }}>
                        <span
                          style={{
                            width: '9px',
                            height: '9px',
                            borderRadius: '9999px',
                            background: '#16a34a',
                            display: 'inline-block',
                          }}
                        />
                        UPI
                      </span>
                    </span>
                  )}
                </div>

                {selectedPoint ? (
                  <span className="ds-chart-tooltip">
                    {selectedPoint.label}:{' '}
                    <strong>{formatPaiseToRupees(selectedPoint.salesPaise)}</strong> (Cash{' '}
                    {formatPaiseToRupees(selectedPoint.cashSalesPaise)} · UPI{' '}
                    {formatPaiseToRupees(selectedPoint.upiSalesPaise)} ·{' '}
                    {selectedPoint.transactionCount || 0} entries)
                  </span>
                ) : (
                  <span className="ds-muted">Tap or hover a bar to inspect daily total</span>
                )}
              </div>

              <div
                className={`ds-bar-chart ${days === 30 ? 'ds-bar-chart--compact' : ''}`}
                role="img"
                aria-label={`Bar chart showing daily sales over the last ${days} days`}
              >
                {series.map((pt, idx) => {
                  const val = metric === 'sales' ? Math.max(0, pt.salesPaise) : Math.max(0, pt.transactionCount || 0);
                  const maxVal = metric === 'sales' ? maxSales : maxCount;
                  const pct = Math.max(0, Math.round((val / maxVal) * 100));
                  const cashPct =
                    pt.salesPaise > 0
                      ? Math.round((Math.max(0, pt.cashSalesPaise) / pt.salesPaise) * 100)
                      : 0;
                  const isActive = activeBarIndex === idx;
                  return (
                    <button
                      key={pt.date}
                      type="button"
                      className={`ds-bar-col ${isActive ? 'ds-bar-col--active' : ''}`}
                      onMouseEnter={() => setActiveBarIndex(idx)}
                      onFocus={() => setActiveBarIndex(idx)}
                      onClick={() => setActiveBarIndex(idx)}
                      aria-label={`${pt.date}: Sales ${formatPaiseToRupees(pt.salesPaise)}, ${pt.transactionCount || 0} entries`}
                    >
                      <div className="ds-bar-track">
                        <div
                          className="ds-bar-fill ds-bar-fill--blue"
                          style={{ height: `${val > 0 ? Math.max(6, pct) : 0}%` }}
                        >
                          {metric === 'sales' && pt.upiSalesPaise > 0 && (
                            <span
                              className="ds-bar-upi-slice"
                              style={{ height: `${Math.max(0, 100 - cashPct)}%` }}
                            />
                          )}
                        </div>
                      </div>
                      <span className="ds-bar-label">
                        {days === 7 || idx % 5 === 0 || idx === series.length - 1 ? pt.label : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="ds-grid-2">
              <div className="ds-compare-card">
                <div className="ds-field-label">Udhaar Given vs Repayments Received</div>
                <div className="ds-compare-row">
                  <span>Udhaar Given</span>
                  <strong className="ds-tx-amount--orange">
                    {formatPaiseToRupees(totals.creditPaise)}
                  </strong>
                </div>
                <div className="ds-progress-track">
                  <div
                    className="ds-progress-fill ds-progress-fill--orange"
                    style={{
                      width: `${totals.creditPaise > 0 ? Math.max(4, Math.round((totals.creditPaise / creditVsRepayMax) * 100)) : 0}%`,
                    }}
                  />
                </div>
                <div className="ds-compare-row">
                  <span>Repayments Received</span>
                  <strong className="ds-tx-amount--green">
                    {formatPaiseToRupees(totals.repaymentPaise)}
                  </strong>
                </div>
                <div className="ds-progress-track">
                  <div
                    className="ds-progress-fill ds-progress-fill--green"
                    style={{
                      width: `${totals.repaymentPaise > 0 ? Math.max(4, Math.round((totals.repaymentPaise / creditVsRepayMax) * 100)) : 0}%`,
                    }}
                  />
                </div>
              </div>

              <div className="ds-compare-card">
                <div className="ds-field-label">Gross Sales (Revenue) vs Business Expenses</div>
                <div className="ds-compare-row">
                  <span>Total Sales (Gross Revenue)</span>
                  <strong className="ds-tx-amount--green">
                    {formatPaiseToRupees(totals.salesPaise)}
                  </strong>
                </div>
                <div className="ds-progress-track">
                  <div
                    className="ds-progress-fill ds-progress-fill--green"
                    style={{
                      width: `${totals.salesPaise > 0 ? Math.max(4, Math.round((totals.salesPaise / salesVsExpenseMax) * 100)) : 0}%`,
                    }}
                  />
                </div>
                <div className="ds-compare-row">
                  <span>Total Expenses</span>
                  <strong className="ds-tx-amount--red">
                    {formatPaiseToRupees(totals.expensePaise)}
                  </strong>
                </div>
                <div className="ds-progress-track">
                  <div
                    className="ds-progress-fill ds-progress-fill--red"
                    style={{
                      width: `${totals.expensePaise > 0 ? Math.max(4, Math.round((totals.expensePaise / salesVsExpenseMax) * 100)) : 0}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            {popularTypes.length > 0 && (
              <div className="ds-stack ds-stack--sm">
                <span className="ds-field-label">
                  Transaction Activity ({totals.transactionCount} entries)
                </span>
                <div className="ds-chip-group">
                  {popularTypes.map((item) => (
                    <Badge key={item.label} tone="neutral">
                      {item.label}: {item.count}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
