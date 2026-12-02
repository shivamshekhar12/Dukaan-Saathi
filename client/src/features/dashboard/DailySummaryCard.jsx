import React from 'react';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { AudioPlaybackControls } from '../speech/AudioPlaybackControls.jsx';

export function DailySummaryCard({
  summary,
  istDate,
  loading,
  error,
  speechStatus,
  onDateChange,
  onNavigate,
}) {
  const speakText = summary
    ? `Daily summary for ${summary.date}: Total Sales ${formatPaiseToRupees(summary.sales_paise)}, Cash Sales ${formatPaiseToRupees(summary.cash_sales_paise ?? summary.sales_paise)}, UPI Sales ${formatPaiseToRupees(summary.upi_sales_paise ?? 0)}, Credit Given ${formatPaiseToRupees(summary.credit_paise)}, Repayments ${formatPaiseToRupees(summary.repayments_paise)}, Expenses ${formatPaiseToRupees(summary.expenses_paise)}, Purchases ${formatPaiseToRupees(summary.purchases_paise ?? 0)}.`
    : '';

  return (
    <Card
      aria-label="Daily Summary"
      title="Daily Business Summary (IST)"
      subtitle="Actual ledger figures in Asia/Kolkata boundaries"
      actions={
        <div className="ds-actions">
          <FormField id="summary-date" label="Date">
            <input
              id="summary-date"
              type="date"
              className="ds-input"
              value={istDate}
              onChange={(e) => onDateChange(e.target.value)}
            />
          </FormField>
          {summary && (
            <AudioPlaybackControls
              text={speakText}
              speechStatus={speechStatus}
              label="Speak Summary"
            />
          )}
        </div>
      }
    >
      <div className="ds-stack ds-stack--sm">
        {error && <StateBanner kind="error" message={error} />}

        {loading ? (
          <StateBanner kind="loading" message="Loading daily summary..." />
        ) : !summary ? null : (
          <>
            <div className="ds-kpi-grid">
              <div
                className="ds-kpi ds-kpi--blue ds-kpi--clickable"
                role={onNavigate ? 'button' : undefined}
                tabIndex={onNavigate ? 0 : undefined}
                onClick={() => onNavigate?.('billing')}
              >
                <div className="ds-kpi-label">Today&apos;s Sales</div>
                <div className="ds-kpi-value ds-tx-amount--blue">
                  {formatPaiseToRupees(summary.sales_paise)}
                </div>
              </div>
              <div
                className="ds-kpi ds-kpi--blue ds-kpi--clickable"
                role={onNavigate ? 'button' : undefined}
                tabIndex={onNavigate ? 0 : undefined}
                onClick={() => onNavigate?.('cashbook')}
              >
                <div className="ds-kpi-label">Cash Received (Sales)</div>
                <div className="ds-kpi-value ds-tx-amount--blue">
                  {formatPaiseToRupees(summary.cash_sales_paise ?? summary.sales_paise)}
                </div>
              </div>
              <div
                className="ds-kpi ds-kpi--blue ds-kpi--clickable"
                role={onNavigate ? 'button' : undefined}
                tabIndex={onNavigate ? 0 : undefined}
                onClick={() => onNavigate?.('collections')}
              >
                <div className="ds-kpi-label">UPI Received</div>
                <div className="ds-kpi-value ds-tx-amount--blue">
                  {formatPaiseToRupees(summary.upi_sales_paise ?? 0)}
                </div>
              </div>
              <div
                className="ds-kpi ds-kpi--orange ds-kpi--clickable"
                role={onNavigate ? 'button' : undefined}
                tabIndex={onNavigate ? 0 : undefined}
                onClick={() => onNavigate?.('customers')}
              >
                <div className="ds-kpi-label">Credit Given (Udhaar)</div>
                <div className="ds-kpi-value ds-tx-amount--orange">
                  {formatPaiseToRupees(summary.credit_paise)}
                </div>
              </div>
              <div
                className="ds-kpi ds-kpi--green ds-kpi--clickable"
                role={onNavigate ? 'button' : undefined}
                tabIndex={onNavigate ? 0 : undefined}
                onClick={() => onNavigate?.('collections')}
              >
                <div className="ds-kpi-label">Repayments Received</div>
                <div className="ds-kpi-value ds-tx-amount--green">
                  {formatPaiseToRupees(summary.repayments_paise)}
                </div>
              </div>
              <div
                className="ds-kpi ds-kpi--red ds-kpi--clickable"
                role={onNavigate ? 'button' : undefined}
                tabIndex={onNavigate ? 0 : undefined}
                onClick={() => onNavigate?.('cashbook')}
              >
                <div className="ds-kpi-label">Today&apos;s Expenses</div>
                <div className="ds-kpi-value ds-tx-amount--red">
                  {formatPaiseToRupees(summary.expenses_paise)}
                </div>
              </div>
              <div
                className="ds-kpi ds-kpi--purple ds-kpi--clickable"
                role={onNavigate ? 'button' : undefined}
                tabIndex={onNavigate ? 0 : undefined}
                onClick={() => onNavigate?.('billing')}
              >
                <div className="ds-kpi-label">Total Purchases</div>
                <div className="ds-kpi-value ds-tx-amount--purple">
                  {formatPaiseToRupees(summary.purchases_paise ?? 0)}
                </div>
              </div>
              <div
                className="ds-kpi ds-kpi--orange ds-kpi--clickable"
                role={onNavigate ? 'button' : undefined}
                tabIndex={onNavigate ? 0 : undefined}
                onClick={() => onNavigate?.('collections')}
              >
                <div className="ds-kpi-label">Outstanding Udhaar</div>
                <div className="ds-kpi-value ds-tx-amount--orange">
                  {formatPaiseToRupees(summary.total_outstanding_udhaar_paise ?? 0)}
                </div>
              </div>
              <div className="ds-kpi">
                <div className="ds-kpi-label">Transactions ({summary.date})</div>
                <div className="ds-kpi-value">{summary.transaction_count ?? 0}</div>
              </div>
            </div>

            {summary.transaction_count === 0 ? (
              <StateBanner
                kind="empty"
                message={`No transactions recorded on ${summary.date} (${summary.timezone}).`}
              />
            ) : (
              <p className="ds-muted" style={{ margin: 0 }}>
                {summary.transaction_count} active transaction(s) recorded on {summary.date}.
              </p>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
