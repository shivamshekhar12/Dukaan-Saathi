import React, { useState } from 'react';
import { MessageSquareShare, Printer, X } from 'lucide-react';
import { Button } from '../../components/Button.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { formatIstDateTime } from '../../services/dateTimeUtils.js';
import { extractBillMetadata } from '../../services/transactionPresentation.js';
import { buildWhatsAppUrl } from '../../utils/phoneUtils.js';

export function InvoicePreviewModal({
  open,
  transaction,
  store,
  customerPhone = null,
  onClose,
}) {
  const [includeGst, setIncludeGst] = useState(false);
  const [gstRate, setGstRate] = useState(5);
  const [copied, setCopied] = useState('');

  if (!open || !transaction) return null;

  const meta = extractBillMetadata(transaction.description);
  const totalPaise = Number(transaction.amountPaise ?? transaction.amount_paise ?? 0);
  const basePaise = includeGst ? Math.round(totalPaise / (1 + gstRate / 100)) : totalPaise;
  const gstPaise = includeGst ? totalPaise - basePaise : 0;

  const billText = [
    `*${store?.name || 'Dukaan Saathi Store'}*`,
    `Bill Ref: #${String(transaction.id || '').slice(0, 8).toUpperCase()}`,
    `Date: ${formatIstDateTime(transaction.occurredAt)}`,
    transaction.customerName ? `Party: ${transaction.customerName}` : null,
    `Type: ${String(transaction.type || 'sale').toUpperCase()}`,
    `Items: ${meta.cleanText}${meta.quantity ? ` (Qty: ${meta.quantity})` : ''}`,
    includeGst
      ? `Taxable: ${formatPaiseToRupees(basePaise)} | GST (${gstRate}%): ${formatPaiseToRupees(gstPaise)}`
      : null,
    `*Total: ${formatPaiseToRupees(totalPaise)}*`,
  ]
    .filter(Boolean)
    .join('\n');

  async function handleCopyBill() {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(billText);
        setCopied('Bill summary copied to clipboard.');
      }
    } catch {
      setCopied('Copy not supported on this device.');
    }
  }

  return (
    <div
      className="ds-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Invoice / Bill Preview"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="ds-modal ds-modal--wide ds-printable-bill">
        <div className="ds-modal-header ds-no-print">
          <h3 className="ds-modal-title">Bill / Invoice Preview</h3>
          <button type="button" className="ds-icon-close" onClick={onClose} aria-label="Close invoice">
            <X size={18} />
          </button>
        </div>

        <div className="ds-invoice-sheet">
          <div className="ds-invoice-head">
            <div>
              <h2 style={{ margin: 0 }}>{store?.name || 'Dukaan Saathi Store'}</h2>
              {store?.address && <div className="ds-muted">{store.address}</div>}
              {store?.phone && <div className="ds-muted">Ph: {store.phone}</div>}
            </div>
            <div style={{ textAlign: 'right' }}>
              <strong>{includeGst ? 'TAX SUMMARY BILL' : 'ESTIMATE / BILL'}</strong>
              <div className="ds-muted">Ref: #{String(transaction.id || '').slice(0, 8).toUpperCase()}</div>
              <div className="ds-muted">{formatIstDateTime(transaction.occurredAt)}</div>
            </div>
          </div>

          <hr className="ds-divider" />

          <div className="ds-row">
            <div>
              <div className="ds-muted">Billed Party</div>
              <strong>{transaction.customerName || 'Walk-in Customer'}</strong>
            </div>
            <div>
              <div className="ds-muted">Payment / Status</div>
              <strong>{transaction.paymentMethod ? transaction.paymentMethod.toUpperCase() : String(transaction.type || '').toUpperCase()}</strong>
            </div>
          </div>

          <table className="ds-invoice-table">
            <thead>
              <tr>
                <th>Item / Description</th>
                <th>Qty</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{meta.cleanText}</td>
                <td>{meta.quantity || '1'}</td>
                <td style={{ textAlign: 'right' }}>{formatPaiseToRupees(basePaise)}</td>
              </tr>
              {includeGst && (
                <tr>
                  <td>Estimated GST ({gstRate}% inclusive split)</td>
                  <td>—</td>
                  <td style={{ textAlign: 'right' }}>{formatPaiseToRupees(gstPaise)}</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr>
                <th colSpan={2}>Total Amount</th>
                <th style={{ textAlign: 'right' }}>{formatPaiseToRupees(totalPaise)}</th>
              </tr>
            </tfoot>
          </table>

          <p className="ds-muted" style={{ fontSize: '0.75rem', marginTop: '0.5rem' }}>
            {includeGst
              ? 'Note: Basic GST breakup for store record reference only. Official e-invoicing / GST filing compliance requires registered GSTIN billing software.'
              : 'Digital estimate / khata bill generated by Dukaan Saathi.'}
          </p>
        </div>

        <div className="ds-row ds-no-print" style={{ marginTop: '0.75rem' }}>
          <label className="ds-checkbox">
            <input
              type="checkbox"
              checked={includeGst}
              onChange={(e) => setIncludeGst(e.target.checked)}
            />
            <span>Show GST split</span>
          </label>
          {includeGst && (
            <label className="ds-actions" style={{ fontSize: '0.875rem' }}>
              <span>GST %</span>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                className="ds-input"
                style={{ width: '90px' }}
                aria-label="GST rate percentage"
                value={gstRate}
                onChange={(e) => {
                  const val = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                  setGstRate(val);
                }}
              />
            </label>
          )}
        </div>

        {copied && <div className="ds-muted ds-no-print">{copied}</div>}

        <div className="ds-actions ds-no-print" style={{ marginTop: '0.75rem' }}>
          <Button variant="primary" onClick={() => window.print()}>
            <Printer size={15} aria-hidden="true" />
            <span>Print / Save PDF</span>
          </Button>
          <a
            href={buildWhatsAppUrl(customerPhone, billText)}
            target="_blank"
            rel="noopener noreferrer"
            className="ds-btn ds-btn--secondary"
          >
            <MessageSquareShare size={15} aria-hidden="true" />
            <span>Share on WhatsApp</span>
          </a>
          <Button variant="secondary" onClick={handleCopyBill}>
            Copy Bill Text
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
