import React, { useEffect, useState } from 'react';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { dashboardService } from '../../services/dashboardService.js';
import { AudioPlaybackControls } from '../speech/AudioPlaybackControls.jsx';

export function QueryResultCard({ query, speechStatus, onClose }) {
  const [loading, setLoading] = useState(true);
  const [balanceData, setBalanceData] = useState(null);
  const [summaryData, setSummaryData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setBalanceData(null);
    setSummaryData(null);

    if (query?.type === 'customer_balance' && query.customer_id) {
      dashboardService
        .queryCustomerBalance(query.customer_id)
        .then((res) => {
          if (active) setBalanceData(res);
        })
        .catch((err) => {
          if (active) setError(err?.message || 'Failed to load customer balance');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else if (query?.type === 'daily_summary') {
      dashboardService
        .getDailySummary(query.date || undefined)
        .then((res) => {
          if (active) setSummaryData(res);
        })
        .catch((err) => {
          if (active) setError(err?.message || 'Failed to load daily summary');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      setLoading(false);
    }

    return () => {
      active = false;
    };
  }, [query]);

  let speakText = null;
  if (balanceData) {
    speakText = `${balanceData.customer_name} balance is ${formatPaiseToRupees(balanceData.balance_paise)}.`;
  } else if (summaryData) {
    speakText = `Daily summary for ${summaryData.date}: Sales ${formatPaiseToRupees(summaryData.sales_paise)}, Credit ${formatPaiseToRupees(summaryData.credit_paise)}, Repayments ${formatPaiseToRupees(summaryData.repayments_paise)}, Expenses ${formatPaiseToRupees(summaryData.expenses_paise)}.`;
  }

  return (
    <Card
      aria-label="Query Result"
      title="Read-Only Query Result"
      subtitle="Verified against current ledger records."
      actions={
        speakText ? (
          <AudioPlaybackControls
            text={speakText}
            speechStatus={speechStatus}
            label="Speak Result"
          />
        ) : null
      }
    >
      <div className="ds-stack">
        {error && <StateBanner kind="error" message={error} />}

        {loading ? (
          <StateBanner kind="loading" message="Running read-only query..." />
        ) : balanceData ? (
          <div className="ds-kpi">
            <div className="ds-kpi-label">{balanceData.customer_name} Outstanding Balance</div>
            <div className="ds-kpi-value">{formatPaiseToRupees(balanceData.balance_paise)}</div>
          </div>
        ) : summaryData ? (
          <div className="ds-kpi-grid">
            <div className="ds-kpi">
              <div className="ds-kpi-label">Sales ({summaryData.date})</div>
              <div className="ds-kpi-value">{formatPaiseToRupees(summaryData.sales_paise)}</div>
            </div>
            <div className="ds-kpi">
              <div className="ds-kpi-label">Credit</div>
              <div className="ds-kpi-value">{formatPaiseToRupees(summaryData.credit_paise)}</div>
            </div>
            <div className="ds-kpi">
              <div className="ds-kpi-label">Repayments</div>
              <div className="ds-kpi-value">{formatPaiseToRupees(summaryData.repayments_paise)}</div>
            </div>
            <div className="ds-kpi">
              <div className="ds-kpi-label">Expenses</div>
              <div className="ds-kpi-value">{formatPaiseToRupees(summaryData.expenses_paise)}</div>
            </div>
          </div>
        ) : (
          <StateBanner kind="empty" message="No query data returned." />
        )}

        <div className="ds-actions">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Card>
  );
}
