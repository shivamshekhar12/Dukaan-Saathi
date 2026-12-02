import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { dashboardService } from '../../services/dashboardService.js';
import { formatVoiceReply, speakVoiceReply } from '../../services/voiceResponder.js';
import { AudioPlaybackControls } from '../speech/AudioPlaybackControls.jsx';

export function QueryResultCard({
  query,
  speechStatus,
  voiceReplyMeta,
  onVoiceReplyState,
  onOpenCustomer,
  onClose,
}) {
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
          if (!active) return;
          setBalanceData(res);
          if (voiceReplyMeta?.source === 'voice') {
            const reply = formatVoiceReply(
              'customer_balance',
              { customerName: res.customer_name, balancePaise: res.balance_paise },
              voiceReplyMeta.locale
            );
            speakVoiceReply(reply, voiceReplyMeta.locale, {
              onStart: () => onVoiceReplyState?.(true),
              onEnd: () => onVoiceReplyState?.(false),
            });
          }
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
          if (!active) return;
          setSummaryData(res);
          if (voiceReplyMeta?.source === 'voice') {
            const reply = formatVoiceReply(
              'daily_summary',
              {
                salesPaise: res.sales_paise,
                creditPaise: res.credit_paise,
                repaymentsPaise: res.repayments_paise,
                expensesPaise: res.expenses_paise,
              },
              voiceReplyMeta.locale
            );
            speakVoiceReply(reply, voiceReplyMeta.locale, {
              onStart: () => onVoiceReplyState?.(true),
              onEnd: () => onVoiceReplyState?.(false),
            });
          }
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
  }, [query, voiceReplyMeta]);

  const locale = voiceReplyMeta?.locale || 'hi-IN';
  let speakText = null;
  let naturalAnswer = '';
  if (balanceData) {
    const amt = formatPaiseToRupees(balanceData.balance_paise);
    if (balanceData.balance_paise > 0) {
      naturalAnswer = `${balanceData.customer_name} ke khate mein ${amt} udhaar baaki hai.`;
    } else if (balanceData.balance_paise < 0) {
      naturalAnswer = `${balanceData.customer_name} ka ${formatPaiseToRupees(Math.abs(balanceData.balance_paise))} advance jama hai.`;
    } else {
      naturalAnswer = `${balanceData.customer_name} ka hisaab clear hai (₹0 baaki).`;
    }
    speakText = formatVoiceReply(
      'customer_balance',
      { customerName: balanceData.customer_name, balancePaise: balanceData.balance_paise },
      locale
    );
  } else if (summaryData) {
    naturalAnswer = `Aaj (${summaryData.date}) ki kul bikri ${formatPaiseToRupees(summaryData.sales_paise)}, udhaar ${formatPaiseToRupees(summaryData.credit_paise)}, wapsi ${formatPaiseToRupees(summaryData.repayments_paise)}, aur kharch ${formatPaiseToRupees(summaryData.expenses_paise)} hai.`;
    speakText = formatVoiceReply(
      'daily_summary',
      {
        salesPaise: summaryData.sales_paise,
        creditPaise: summaryData.credit_paise,
        repaymentsPaise: summaryData.repayments_paise,
        expensesPaise: summaryData.expenses_paise,
      },
      locale
    );
  }

  return (
    <Card
      aria-label="Query Result"
      title="Assistant Answer"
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
          <StateBanner kind="loading" message="Checking Khata records..." />
        ) : balanceData ? (
          <div className="ds-stack ds-stack--sm">
            <StateBanner
              kind={balanceData.balance_paise > 0 ? 'warning' : 'success'}
              message={naturalAnswer}
            />
            <div className="ds-kpi">
              <div className="ds-kpi-label">{balanceData.customer_name} Outstanding Balance</div>
              <div className="ds-kpi-value">{formatPaiseToRupees(balanceData.balance_paise)}</div>
            </div>
          </div>
        ) : summaryData ? (
          <div className="ds-stack ds-stack--sm">
            <StateBanner kind="info" message={naturalAnswer} />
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
          </div>
        ) : (
          <StateBanner kind="empty" message="No query data returned." />
        )}

        <div className="ds-actions">
          {balanceData?.customer_id && onOpenCustomer && (
            <Button
              variant="primary"
              onClick={() => {
                onOpenCustomer(balanceData.customer_id);
                onClose();
              }}
            >
              <span>Open {balanceData.customer_name} Khata</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Card>
  );
}
