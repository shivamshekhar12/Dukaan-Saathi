import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { dashboardService } from '../../services/dashboardService.js';

export function DashboardAnalytics({ refreshTrigger = 0 }) {
  const [days, setDays] = useState(7);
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
        <div className="ds-actions" role="group" aria-label="Analytics Date Range">
          <Button
            variant={days === 7 ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setDays(7)}
          >
            7 Days
          </Button>
          <Button
            variant={days === 30 ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setDays(30)}
          >
            30 Days
          </Button>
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
            <div className="ds-chart-panel">
              <div className="ds-row" style={{ marginBottom: '0.5rem' }}>
                <strong>Daily Sales Trend ({formatPaiseToRupees(totals.salesPaise)})</strong>
                {selectedPoint ? (
                  <span className="ds-chart-tooltip">
                    {selectedPoint.label}: <strong>{formatPaiseToRupees(selectedPoint.salesPaise)}</strong>{' '}
                    (Cash {formatPaiseToRupees(selectedPoint.cashSalesPaise)} · UPI{' '}
                    {formatPaiseToRupees(selectedPoint.upiSalesPaise)})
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
                  const pct = Math.max(0, Math.round((Math.max(0, pt.salesPaise) / maxSales) * 100));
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
                      aria-label={`${pt.date}: Sales ${formatPaiseToRupees(pt.salesPaise)}`}
                    >
                      <div className="ds-bar-track">
                        <div
                          className="ds-bar-fill ds-bar-fill--blue"
                          style={{ height: `${pt.salesPaise > 0 ? Math.max(6, pct) : 0}%` }}
                        >
                          {pt.upiSalesPaise > 0 && (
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
                <div className="ds-field-label">Gross Sales vs Business Expenses</div>
                <div className="ds-compare-row">
                  <span>Total Sales (Revenue)</span>
                  <strong className="ds-tx-amount--blue">
                    {formatPaiseToRupees(totals.salesPaise)}
                  </strong>
                </div>
                <div className="ds-progress-track">
                  <div
                    className="ds-progress-fill ds-progress-fill--blue"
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
