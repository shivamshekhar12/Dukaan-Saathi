import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart2, Download, Printer } from 'lucide-react';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { SubPageHeader } from '../../components/SubPageHeader.jsx';
import { computeCashbookSummary, loadBusinessData } from '../../services/businessStore.js';
import { formatPaiseToRupees } from '../../services/commandService.js';
import {
  formatIsoToIstDate,
  formatIstDateTime,
  getTodayIstDate,
} from '../../services/dateTimeUtils.js';
import { transactionService } from '../../services/transactionService.js';
import { downloadBlob, escapeCsvCell, escapeExcelHtmlCell } from '../../utils/exportUtils.js';

export function ReportsView({ user, store, onBack }) {
  const [reportType, setReportType] = useState('sales');
  const [rangePreset, setRangePreset] = useState('7d');
  const [customStart, setCustomStart] = useState(() => getTodayIstDate());
  const [customEnd, setCustomEnd] = useState(() => getTodayIstDate());
  const [txns, setTxns] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [biz, setBiz] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [txRes, custRes, bizData] = await Promise.all([
        transactionService.getAllTransactions(),
        transactionService.listCustomers({ limit: 100 }),
        loadBusinessData(user?.id, store?.id),
      ]);
      setTxns(txRes?.transactions || []);
      setCustomers(custRes?.customers || []);
      setBiz(bizData);
    } catch (err) {
      setError(err?.message || 'Failed to load reports');
    } finally {
      setLoading(false);
    }
  }, [user?.id, store?.id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const { startDate, endDate } = useMemo(() => {
    const today = getTodayIstDate();
    if (rangePreset === 'today') return { startDate: today, endDate: today };
    if (rangePreset === 'yesterday') {
      const y = formatIsoToIstDate(new Date(Date.now() - 86400000));
      return { startDate: y, endDate: y };
    }
    if (rangePreset === '7d') {
      return { startDate: formatIsoToIstDate(new Date(Date.now() - 6 * 86400000)), endDate: today };
    }
    if (rangePreset === '30d') {
      return { startDate: formatIsoToIstDate(new Date(Date.now() - 29 * 86400000)), endDate: today };
    }
    if (rangePreset === 'this_month') {
      return { startDate: `${today.slice(0, 7)}-01`, endDate: today };
    }
    if (rangePreset === 'prev_month') {
      const [yr, mo] = today.split('-').map(Number);
      const prevEnd = new Date(Date.UTC(yr, mo - 1, 0));
      const prevStart = new Date(Date.UTC(prevEnd.getUTCFullYear(), prevEnd.getUTCMonth(), 1));
      return {
        startDate: prevStart.toISOString().slice(0, 10),
        endDate: prevEnd.toISOString().slice(0, 10),
      };
    }
    return { startDate: customStart || today, endDate: customEnd || today };
  }, [rangePreset, customStart, customEnd]);

  const reportData = useMemo(() => {
    const active = txns.filter((t) => !t.isReversal && !t.isReversed);
    const inRange = active.filter((t) => {
      const d = formatIsoToIstDate(t.occurredAt);
      return (!startDate || d >= startDate) && (!endDate || d <= endDate);
    });

    if (reportType === 'sales' || reportType === 'purchases' || reportType === 'expenses' || reportType === 'repayments') {
      const target =
        reportType === 'sales'
          ? 'sale'
          : reportType === 'purchases'
            ? 'purchase'
            : reportType === 'expenses'
              ? 'expense'
              : 'repayment';
      const rows = inRange.filter((t) => t.type === target).map((t) => ({
        date: formatIstDateTime(t.occurredAt),
        party: t.customerName || 'Store',
        details: t.description || target,
        amountPaise: t.amountPaise,
      }));
      return {
        title: `${reportType.toUpperCase()} Report`,
        columns: ['Date (IST)', 'Party / Store', 'Description', 'Amount'],
        rows: rows.map((r) => [r.date, r.party, r.details, formatPaiseToRupees(r.amountPaise)]),
        totalLabel: `Total (${rows.length} entries)`,
        totalValue: formatPaiseToRupees(rows.reduce((s, r) => s + r.amountPaise, 0)),
      };
    }

    if (reportType === 'credit') {
      const due = customers.filter((c) => !c.archivedAt && c.balancePaise > 0).sort((a, b) => b.balancePaise - a.balancePaise);
      return {
        title: 'Outstanding Credit (Udhaar) Report',
        columns: ['Customer', 'Phone', 'Due Date', 'Outstanding Balance'],
        rows: due.map((c) => [c.name, c.phone || '—', c.dueDate || '—', formatPaiseToRupees(c.balancePaise)]),
        totalLabel: `Total Outstanding (${due.length} customers)`,
        totalValue: formatPaiseToRupees(due.reduce((s, c) => s + c.balancePaise, 0)),
      };
    }

    if (reportType === 'cashbook') {
      const cb = computeCashbookSummary({
        transactions: txns,
        cashbookEntries: biz?.cashbookEntries || [],
        openingCashPaise: biz?.openingCashPaise || 0,
        startDate,
        endDate,
      });
      return {
        title: 'Cashbook Summary Report',
        columns: ['Date (IST)', 'Type', 'Category', 'Amount'],
        rows: cb.entries.map((e) => [
          formatIstDateTime(e.occurredAt),
          e.direction === 'in' ? 'Cash In' : 'Cash Out',
          e.category,
          `${e.direction === 'in' ? '+' : '-'}${formatPaiseToRupees(e.amountPaise)}`,
        ]),
        totalLabel: 'Current Cash in Hand',
        totalValue: formatPaiseToRupees(cb.currentCashInHandPaise),
      };
    }

    // Inventory report
    const prods = (biz?.products || []).filter((p) => !p.archivedAt);
    return {
      title: 'Inventory Stock Report',
      columns: ['Product', 'Category', 'Stock Qty', 'Low Threshold'],
      rows: prods.map((p) => [p.name, p.category, `${p.currentStock} ${p.unit}`, String(p.lowStockThreshold)]),
      totalLabel: 'Active Products',
      totalValue: `${prods.length} items`,
    };
  }, [txns, customers, biz, reportType, startDate, endDate]);

  function handleExportCsv() {
    const lines = [
      reportData.columns.map(escapeCsvCell).join(','),
      ...reportData.rows.map((r) => r.map(escapeCsvCell).join(',')),
    ];
    downloadBlob(`dukaan-saathi-${reportType}-${startDate}.csv`, lines.join('\r\n'), 'text/csv;charset=utf-8');
  }

  function handleExportExcel() {
    const headerRow = `<tr>${reportData.columns.map((c) => `<th>${escapeExcelHtmlCell(c)}</th>`).join('')}</tr>`;
    const bodyRows = reportData.rows
      .map((r) => `<tr>${r.map((cell) => `<td>${escapeExcelHtmlCell(cell)}</td>`).join('')}</tr>`)
      .join('');
    const safeHeading = `${escapeExcelHtmlCell(reportData.title)} (${escapeExcelHtmlCell(startDate)} to ${escapeExcelHtmlCell(endDate)})`;
    const html = `<html><head><meta charset="UTF-8"/></head><body><h3>${safeHeading}</h3><table border="1">${headerRow}${bodyRows}</table></body></html>`;
    downloadBlob(`dukaan-saathi-${reportType}-${startDate}.xls`, html, 'application/vnd.ms-excel');
  }

  return (
    <section className="ds-stack" aria-label="Business Reports and Exports">
      <SubPageHeader
        title="Reports & Statements"
        subtitle="Bikri, Udhaar aur Galla report CSV/Excel/Print mein nikalein"
        onBack={onBack}
      />
      <Card
        title={
          <span className="ds-actions">
            <BarChart2 size={20} color="var(--ds-primary)" aria-hidden="true" />
            <span>Business Reports &amp; Statements</span>
          </span>
        }
        actions={
          <div className="ds-actions ds-no-print">
            <Button variant="secondary" size="sm" onClick={handleExportCsv}>
              <Download size={14} /> <span>CSV</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportExcel}>
              <Download size={14} /> <span>Excel</span>
            </Button>
            <Button variant="primary" size="sm" onClick={() => window.print()}>
              <Printer size={14} /> <span>Print / PDF</span>
            </Button>
          </div>
        }
      >
        <div className="ds-stack">
          {error && <StateBanner kind="error" message={error} />}

          <div className="ds-actions ds-no-print">
            {[
              { id: 'sales', label: 'Sales' },
              { id: 'purchases', label: 'Purchases' },
              { id: 'expenses', label: 'Expenses' },
              { id: 'cashbook', label: 'Cashbook' },
              { id: 'credit', label: 'Outstanding Udhaar' },
              { id: 'repayments', label: 'Repayments' },
              { id: 'inventory', label: 'Inventory' },
            ].map((t) => (
              <Button
                key={t.id}
                variant={reportType === t.id ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setReportType(t.id)}
              >
                {t.label}
              </Button>
            ))}
          </div>

          <div className="ds-row ds-no-print">
            <select
              className="ds-select ds-select--filter"
              aria-label="Select report date range"
              value={rangePreset}
              onChange={(e) => setRangePreset(e.target.value)}
            >
              <option value="today">Today</option>
              <option value="yesterday">Yesterday</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="this_month">This Month</option>
              <option value="prev_month">Previous Month</option>
              <option value="custom">Custom Date Range</option>
            </select>

            {rangePreset === 'custom' && (
              <div className="ds-actions">
                <input type="date" className="ds-input" style={{ width: 'auto' }} value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
                <span>to</span>
                <input type="date" className="ds-input" style={{ width: 'auto' }} value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
              </div>
            )}

            <span className="ds-muted">Range: {startDate} to {endDate} (IST)</span>
          </div>

          <div className="ds-kpi">
            <div className="ds-kpi-label">{reportData.totalLabel}</div>
            <div className="ds-kpi-value">{reportData.totalValue}</div>
          </div>

          {loading ? (
            <StateBanner kind="loading" message="Generating report from stored records..." />
          ) : reportData.rows.length === 0 ? (
            <StateBanner kind="empty" message="No matching records for the selected report & period." />
          ) : (
            <div className="ds-table-wrap">
              <table className="ds-invoice-table">
                <thead>
                  <tr>
                    {reportData.columns.map((c) => <th key={c}>{c}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {reportData.rows.map((r, idx) => (
                    <tr key={idx}>
                      {r.map((cell, cidx) => <td key={cidx}>{cell}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>
    </section>
  );
}
