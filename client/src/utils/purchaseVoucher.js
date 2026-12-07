/**
 * Integer-paise purchase calculations + Digital Purchase Voucher PDF (%PDF-1.4) & PNG generator.
 */

export function computePurchaseTotals({ items = [], paidRupees = null, paymentStatus = 'paid' } = {}) {
  let subtotalPaise = 0;
  let discountPaise = 0;
  let taxPaise = 0;

  const computedItems = items.map((item) => {
    const name = String(item.name || '').trim() || 'Item';
    const qty = Math.max(0.001, Number(item.qty ?? 1) || 0);
    const ratePaise =
      item.ratePaise !== undefined && item.ratePaise !== null
        ? Math.max(0, Math.round(Number(item.ratePaise) || 0))
        : Math.max(0, Math.round((Number(item.rateRupees ?? item.rate ?? 0) || 0) * 100));
    const discountPercent = Math.min(100, Math.max(0, Number(item.discountPercent ?? 0) || 0));
    const gstPercent = Math.min(100, Math.max(0, Number(item.gstPercent ?? 0) || 0));
    const unit = String(item.unit || 'pcs').trim() || 'pcs';
    const category = String(item.category || 'General Purchase').trim() || 'General Purchase';
    const hsn = String(item.hsn || '').trim();

    const lineGrossPaise = Math.round(qty * ratePaise);
    const lineDiscountPaise = Math.round((lineGrossPaise * discountPercent) / 100);
    const taxablePaise = Math.max(0, lineGrossPaise - lineDiscountPaise);
    const lineTaxPaise = Math.round((taxablePaise * gstPercent) / 100);
    const lineTotalPaise = taxablePaise + lineTaxPaise;

    subtotalPaise += lineGrossPaise;
    discountPaise += lineDiscountPaise;
    taxPaise += lineTaxPaise;

    return {
      name,
      category,
      hsn,
      qty,
      unit,
      ratePaise,
      discountPercent,
      gstPercent,
      lineGrossPaise,
      lineDiscountPaise,
      taxablePaise,
      lineTaxPaise,
      lineTotalPaise,
      confidence: item.confidence !== undefined ? Number(item.confidence) : 1,
    };
  });

  const grandTotalPaise = Math.max(0, subtotalPaise - discountPaise + taxPaise);
  let resolvedPaidPaise = grandTotalPaise;
  if (paymentStatus === 'unpaid') {
    resolvedPaidPaise = 0;
  } else if (paidRupees !== null && paidRupees !== undefined && paidRupees !== '') {
    resolvedPaidPaise = Math.min(grandTotalPaise, Math.max(0, Math.round(Number(paidRupees) * 100)));
  }

  return {
    items: computedItems,
    subtotalPaise,
    discountPaise,
    taxPaise,
    grandTotalPaise,
    paidPaise: resolvedPaidPaise,
    balancePaise: Math.max(0, grandTotalPaise - resolvedPaidPaise),
  };
}

function fmtRsAscii(paise) {
  return `Rs. ${(Number(paise || 0) / 100).toFixed(2)}`;
}

function pdfEscape(text) {
  return String(text || '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

export function buildPurchaseVoucherPdfBytes(receipt, storeName = 'Dukaan Saathi') {
  const billNo = receipt.billNumber || receipt.id?.slice(0, 8) || 'MANUAL';
  const methodUpper = String(receipt.paymentMethod || 'CASH').toUpperCase();
  const stampText =
    receipt.paymentStatus === 'paid'
      ? `${methodUpper} - PAID`
      : receipt.paymentStatus === 'partial'
      ? `${methodUpper} - PARTIAL PAID`
      : 'UNPAID - BAAKI';

  const headerLines = [
    { text: 'TAX INVOICE / PURCHASE VOUCHER', size: 10, bold: true, yStep: 15 },
    { text: String(receipt.supplierName || 'Supplier').toUpperCase(), size: 14, bold: true, yStep: 18 },
    {
      text: `Store: ${storeName || 'Dukaan Saathi'}${receipt.supplierGstin ? `  |  GSTIN: ${receipt.supplierGstin}` : ''}`,
      size: 9,
      bold: false,
      yStep: 14,
    },
    {
      text: `Bill No: ${billNo}                  Date: ${receipt.billDate || '—'}`,
      size: 9,
      bold: false,
      yStep: 15,
    },
    { text: '--------------------------------------------------------------------------', size: 9, bold: false, yStep: 12 },
    { text: 'SN  ITEM                     QTY          RATE          TOTAL', size: 9, bold: true, yStep: 14 },
    { text: '--------------------------------------------------------------------------', size: 9, bold: false, yStep: 12 },
  ];

  const footerLines = [
    { text: '--------------------------------------------------------------------------', size: 9, bold: false, yStep: 14 },
    { text: `Subtotal:          ${fmtRsAscii(receipt.subtotalPaise)}`, size: 10, bold: false, yStep: 14 },
    ...((receipt.discountPaise || 0) > 0
      ? [{ text: `Discount:         -${fmtRsAscii(receipt.discountPaise)}`, size: 10, bold: false, yStep: 14 }]
      : []),
    ...((receipt.taxPaise || 0) > 0
      ? [{ text: `GST Tax:           ${fmtRsAscii(receipt.taxPaise)}`, size: 10, bold: false, yStep: 14 }]
      : []),
    { text: `NET TOTAL:         ${fmtRsAscii(receipt.grandTotalPaise)}`, size: 12, bold: true, yStep: 18 },
    { text: `Status: [${stampText}]   |   Authorized Slip: ${receipt.supplierName || ''}`, size: 9, bold: true, yStep: 14 },
    { text: 'Verified digital bahi-khata slip — Dukaan Saathi', size: 8, bold: false, yStep: 12 },
  ];

  const footerHeight = footerLines.reduce((s, l) => s + l.yStep, 0);
  const minStopY = 48 + footerHeight + 16;

  const ops = ['BT'];
  let y = 795;
  for (const l of headerLines) {
    ops.push(`${l.bold ? '/F2' : '/F1'} ${l.size} Tf`);
    ops.push(`1 0 0 1 42 ${y} Tm`);
    ops.push(`(${pdfEscape(l.text)}) Tj`);
    y -= l.yStep;
  }

  const items = Array.isArray(receipt.items) ? receipt.items : [];
  let rendered = 0;
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    if (y - 13 < minStopY) {
      const rem = items.length - rendered;
      if (rem > 0) {
        ops.push('/F2 9 Tf');
        ops.push(`1 0 0 1 42 ${y} Tm`);
        ops.push(`(${pdfEscape(`... +${rem} more item(s)`)}) Tj`);
        y -= 13;
      }
      break;
    }
    const snCol = String(i + 1).padEnd(4, ' ');
    const nameCol = String(it.name || '').slice(0, 23).padEnd(25, ' ');
    const qtyCol = `${it.qty ?? 1} ${it.unit || 'pcs'}`.slice(0, 11).padEnd(13, ' ');
    const rateCol = `${(Number(it.ratePaise || 0) / 100).toFixed(2)}`.padEnd(14, ' ');
    const totCol = `${(Number(it.lineTotalPaise || 0) / 100).toFixed(2)}`;
    ops.push('/F1 9 Tf');
    ops.push(`1 0 0 1 42 ${y} Tm`);
    ops.push(`(${pdfEscape(`${snCol}${nameCol}${qtyCol}${rateCol}${totCol}`)}) Tj`);
    y -= 13;
    rendered += 1;
  }

  for (const l of footerLines) {
    ops.push(`${l.bold ? '/F2' : '/F1'} ${l.size} Tf`);
    ops.push(`1 0 0 1 42 ${y} Tm`);
    ops.push(`(${pdfEscape(l.text)}) Tj`);
    y -= l.yStep;
  }
  ops.push('ET');
  const stream = ops.join('\n');

  const objs = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const o of objs) {
    offsets.push(pdf.length);
    pdf += o;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;

  return new TextEncoder().encode(pdf);
}

export function generatePurchaseVoucherPdfBlob(receipt, storeName) {
  return new Blob([buildPurchaseVoucherPdfBytes(receipt, storeName)], { type: 'application/pdf' });
}

export async function generatePurchaseVoucherPngBlob(receipt, storeName = 'Dukaan Saathi') {
  const items = Array.isArray(receipt.items) ? receipt.items : [];
  const height = Math.max(540, 300 + items.length * 26 + 170);
  const width = 620;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Outer white sheet
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Warm thermal-receipt paper box
  ctx.fillStyle = '#FAF8F2';
  ctx.strokeStyle = '#E6E0D2';
  ctx.lineWidth = 2;
  ctx.fillRect(24, 24, width - 48, height - 74);
  ctx.strokeRect(24, 24, width - 48, height - 74);

  const centerX = width / 2;
  let y = 58;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#6B7280';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText('TAX INVOICE / PURCHASE VOUCHER', centerX, y);
  y += 26;

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(String(receipt.supplierName || 'SUPPLIER').toUpperCase().slice(0, 34), centerX, y);
  y += 20;

  ctx.fillStyle = '#4B5563';
  ctx.font = '13px sans-serif';
  ctx.fillText(`Store: ${storeName || 'Dukaan Saathi'}`, centerX, y);
  y += 22;

  ctx.textAlign = 'left';
  ctx.strokeStyle = '#CBD5E1';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(46, y);
  ctx.lineTo(width - 46, y);
  ctx.stroke();
  ctx.setLineDash([]);
  y += 22;

  ctx.fillStyle = '#111827';
  ctx.font = '13px monospace';
  const billNo = receipt.billNumber || receipt.id?.slice(0, 8) || 'MANUAL';
  ctx.fillText(`Bill No: ${billNo}`, 46, y);
  ctx.textAlign = 'right';
  ctx.fillText(`Date: ${receipt.billDate || '—'}`, width - 46, y);
  ctx.textAlign = 'left';
  y += 12;

  ctx.strokeStyle = '#374151';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(46, y);
  ctx.lineTo(width - 46, y);
  ctx.stroke();
  y += 22;

  ctx.font = 'bold 12px monospace';
  ctx.fillStyle = '#111827';
  ctx.fillText('SN  ITEM', 46, y);
  ctx.textAlign = 'right';
  ctx.fillText('QTY', width - 210, y);
  ctx.fillText('RATE', width - 130, y);
  ctx.fillText('TOTAL', width - 46, y);
  ctx.textAlign = 'left';
  y += 10;

  ctx.strokeStyle = '#9CA3AF';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(46, y);
  ctx.lineTo(width - 46, y);
  ctx.stroke();
  y += 20;

  ctx.font = '12px monospace';
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    ctx.fillStyle = '#6B7280';
    ctx.fillText(String(i + 1), 46, y);
    ctx.fillStyle = '#111827';
    ctx.fillText(String(it.name || '').slice(0, 26), 78, y);
    ctx.textAlign = 'right';
    ctx.fillText(`${it.qty ?? 1} ${it.unit || 'pcs'}`, width - 210, y);
    ctx.fillText((Number(it.ratePaise || 0) / 100).toFixed(0), width - 130, y);
    ctx.font = 'bold 12px monospace';
    ctx.fillText((Number(it.lineTotalPaise || 0) / 100).toFixed(0), width - 46, y);
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    y += 24;
  }

  y += 6;
  ctx.strokeStyle = '#374151';
  ctx.beginPath();
  ctx.moveTo(46, y);
  ctx.lineTo(width - 46, y);
  ctx.stroke();
  y += 22;

  ctx.fillStyle = '#1F2937';
  ctx.font = '13px monospace';
  ctx.fillText('Subtotal:', 46, y);
  ctx.textAlign = 'right';
  ctx.fillText(`Rs. ${(Number(receipt.subtotalPaise || 0) / 100).toFixed(2)}`, width - 46, y);
  ctx.textAlign = 'left';
  y += 16;

  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(46, y);
  ctx.lineTo(width - 46, y);
  ctx.stroke();
  y += 26;

  ctx.font = 'bold 16px sans-serif';
  ctx.fillStyle = '#111827';
  ctx.fillText('NET TOTAL:', 46, y);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#145338';
  ctx.fillText(`Rs. ${(Number(receipt.grandTotalPaise || 0) / 100).toFixed(2)}`, width - 46, y);
  ctx.textAlign = 'left';
  y += 26;

  // Stamp box & Authorized slip
  const methodUpper = String(receipt.paymentMethod || 'CASH').toUpperCase();
  const stampLabel =
    receipt.paymentStatus === 'paid'
      ? `${methodUpper} • PAID`
      : receipt.paymentStatus === 'partial'
      ? `${methodUpper} • PARTIAL`
      : 'UNPAID • BAAKI';
  ctx.save();
  ctx.translate(46, y + 6);
  ctx.rotate(-0.04);
  ctx.strokeStyle = '#B91C1C';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 3]);
  ctx.strokeRect(0, 0, 210, 44);
  ctx.setLineDash([]);
  ctx.fillStyle = '#B91C1C';
  ctx.font = 'bold 12px monospace';
  ctx.fillText(stampLabel, 10, 18);
  ctx.font = '11px monospace';
  ctx.fillText(String(receipt.supplierName || '').toUpperCase().slice(0, 24), 10, 34);
  ctx.restore();

  ctx.textAlign = 'right';
  ctx.fillStyle = '#4B5563';
  ctx.font = '12px monospace';
  ctx.fillText('Authorized Slip', width - 46, y + 22);
  ctx.font = 'italic 12px monospace';
  ctx.fillText(String(receipt.supplierName || '').slice(0, 26), width - 46, y + 40);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#6B7280';
  ctx.font = '12px sans-serif';
  ctx.fillText('Verified digital bahi-khata slip', centerX, height - 22);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}
