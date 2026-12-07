import React, { useState } from 'react';
import { Download, Image as ImageIcon, Printer } from 'lucide-react';
import { Button } from '../../components/Button.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { downloadBlob } from '../../utils/exportUtils.js';
import {
  generatePurchaseVoucherPdfBlob,
  generatePurchaseVoucherPngBlob,
} from '../../utils/purchaseVoucher.js';

const SAFE_PREVIEW_SRC_RE =
  /^(\/api\/purchase-receipts\/|data:(image\/(jpeg|png|webp)|application\/pdf);base64,|blob:)/i;

function isSafePreviewSrc(url) {
  return typeof url === 'string' && SAFE_PREVIEW_SRC_RE.test(url.trim());
}

function fmtPlainRupees(paise) {
  const num = Number(paise || 0) / 100;
  return Number.isInteger(num) ? String(num) : num.toFixed(2);
}

export function PurchaseVoucherView({
  receipt,
  storeName = 'Dukaan Saathi Store',
  originalSrc = '',
  lang = 'en',
}) {
  const [paneMode, setPaneMode] = useState('slip'); // 'slip' | 'photo'
  const [exportBusy, setExportBusy] = useState(false);

  if (!receipt) return null;

  const isHi = lang === 'hi';
  const items = Array.isArray(receipt.items) ? receipt.items : [];
  const rawEffectiveSrc =
    originalSrc ||
    receipt.originalDataUrl ||
    (receipt.hasOriginalFile && receipt.id
      ? `/api/purchase-receipts/files/${encodeURIComponent(receipt.id)}`
      : '');
  const effectiveSrc = isSafePreviewSrc(rawEffectiveSrc) ? rawEffectiveSrc : '';
  const isPdf = receipt.fileMime === 'application/pdf';

  async function handleExportPdf() {
    setExportBusy(true);
    try {
      const blob = generatePurchaseVoucherPdfBlob(receipt, storeName);
      downloadBlob(
        `purchase-voucher-${receipt.billNumber || receipt.id?.slice(0, 8) || 'bill'}.pdf`,
        blob
      );
    } finally {
      setExportBusy(false);
    }
  }

  async function handleExportPng() {
    setExportBusy(true);
    try {
      const blob = await generatePurchaseVoucherPngBlob(receipt, storeName);
      if (blob) {
        downloadBlob(
          `purchase-voucher-${receipt.billNumber || receipt.id?.slice(0, 8) || 'bill'}.png`,
          blob
        );
      }
    } finally {
      setExportBusy(false);
    }
  }

  const methodUpper = String(receipt.paymentMethod || 'CASH').toUpperCase();
  const stampLabel =
    receipt.paymentStatus === 'paid'
      ? `${methodUpper} • PAID`
      : receipt.paymentStatus === 'partial'
      ? `${methodUpper} • PARTIAL PAID`
      : 'UNPAID • BAAKI';
  const billNoLabel = receipt.billNumber || receipt.id?.slice(0, 8) || 'MANUAL';

  return (
    <div className="ds-slip-shell">
      <div className="ds-row ds-no-print">
        <strong>{isHi ? 'Digital Slip' : 'Digital Slip'}</strong>
        <div className="ds-segmented ds-segmented--light" role="group" aria-label="Voucher View Toggle">
          <button
            type="button"
            className={`ds-segmented-btn ${paneMode === 'slip' ? 'ds-segmented-btn--active' : ''}`}
            style={
              paneMode === 'slip'
                ? { background: 'var(--ds-primary)', color: '#FFFFFF' }
                : undefined
            }
            onClick={() => setPaneMode('slip')}
          >
            {isHi ? 'Slip' : 'Slip'}
          </button>
          <button
            type="button"
            className={`ds-segmented-btn ${paneMode === 'photo' ? 'ds-segmented-btn--active' : ''}`}
            style={
              paneMode === 'photo'
                ? { background: 'var(--ds-primary)', color: '#FFFFFF' }
                : undefined
            }
            onClick={() => setPaneMode('photo')}
          >
            {isHi ? 'Photo' : 'Photo'}
          </button>
        </div>
      </div>

      {paneMode === 'photo' ? (
        <div className="ds-scan-frame">
          {!effectiveSrc ? (
            <div className="ds-muted" style={{ padding: '2rem', textAlign: 'center' }}>
              {isHi
                ? 'Is bill ki original photo upload nahi ki gayi thi (Manual Entry).'
                : 'No original image attached (created via manual entry).'}
            </div>
          ) : isPdf ? (
            <iframe
              src={effectiveSrc}
              title="Original Purchase Bill PDF"
              style={{ width: '100%', height: '420px', border: 0, borderRadius: '8px' }}
            />
          ) : (
            <img
              src={effectiveSrc}
              alt={`Purchase bill from ${receipt.supplierName}`}
              className="ds-scan-img"
            />
          )}
        </div>
      ) : (
        <>
          <div className="ds-voucher-paper ds-printable-bill">
            <div className="ds-voucher-head">
              <div className="ds-voucher-kicker">TAX INVOICE / PURCHASE VOUCHER</div>
              <div className="ds-voucher-title">{receipt.supplierName}</div>
              <div className="ds-voucher-store">
                {isHi ? 'Dukaan:' : 'Store:'} {storeName}
                {receipt.supplierGstin ? ` • GSTIN: ${receipt.supplierGstin}` : ''}
              </div>
            </div>

            <div className="ds-voucher-meta">
              <span>
                Bill No: <strong>{billNoLabel}</strong>
              </span>
              <span>
                Date: <strong>{receipt.billDate}</strong>
              </span>
            </div>

            <div className="ds-table-wrap">
              <table className="ds-voucher-table">
                <thead>
                  <tr>
                    <th style={{ width: '28px' }}>SN</th>
                    <th>ITEM</th>
                    <th style={{ textAlign: 'right' }}>QTY</th>
                    <th style={{ textAlign: 'right' }}>RATE</th>
                    <th style={{ textAlign: 'right' }}>TOTAL</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, idx) => (
                    <tr key={`${it.name}-${idx}`}>
                      <td style={{ color: '#6B7280' }}>{idx + 1}</td>
                      <td style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{it.name}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {it.qty} {it.unit || 'pcs'}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {fmtPlainRupees(it.ratePaise || 0)}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {fmtPlainRupees(it.lineTotalPaise || 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="ds-voucher-totals">
              <div className="ds-row">
                <span>Subtotal:</span>
                <span>{formatPaiseToRupees(receipt.subtotalPaise)}</span>
              </div>
              {(receipt.discountPaise || 0) > 0 && (
                <div className="ds-row">
                  <span>Discount:</span>
                  <span>-{formatPaiseToRupees(receipt.discountPaise)}</span>
                </div>
              )}
              {(receipt.taxPaise || 0) > 0 && (
                <div className="ds-row">
                  <span>GST Tax:</span>
                  <span>{formatPaiseToRupees(receipt.taxPaise)}</span>
                </div>
              )}
              <div className="ds-row ds-voucher-net">
                <span>NET TOTAL:</span>
                <span className="ds-voucher-net-amt">
                  {formatPaiseToRupees(receipt.grandTotalPaise)}
                </span>
              </div>
            </div>

            <div className="ds-voucher-foot">
              <div
                className={`ds-voucher-stamp-box ${
                  receipt.paymentStatus === 'partial' ? 'ds-voucher-stamp-box--partial' : ''
                }`}
              >
                <span>{stampLabel}</span>
                <span style={{ fontSize: '0.64rem', fontWeight: 600, textTransform: 'uppercase' }}>
                  {receipt.supplierName}
                </span>
              </div>
              <div className="ds-voucher-signature">
                <div>Authorized Slip</div>
                <div style={{ fontStyle: 'italic', fontWeight: 600, overflowWrap: 'anywhere' }}>
                  {receipt.supplierName}
                </div>
              </div>
            </div>
          </div>

          <div className="ds-voucher-footer-note">Verified digital bahi-khata slip</div>
        </>
      )}

      <div className="ds-actions ds-no-print" style={{ justifyContent: 'center' }}>
        <Button type="button" size="sm" variant="primary" disabled={exportBusy} onClick={handleExportPdf}>
          <Download size={14} aria-hidden="true" />
          <span>{isHi ? 'PDF Download' : 'Export PDF'}</span>
        </Button>
        <Button type="button" size="sm" variant="secondary" disabled={exportBusy} onClick={handleExportPng}>
          <ImageIcon size={14} aria-hidden="true" />
          <span>{isHi ? 'PNG Slip' : 'Export PNG'}</span>
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={() => window.print()}>
          <Printer size={14} aria-hidden="true" />
          <span>{isHi ? 'Print' : 'Print'}</span>
        </Button>
      </div>
    </div>
  );
}
