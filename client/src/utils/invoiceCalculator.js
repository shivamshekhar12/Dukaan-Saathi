/**
 * Shared integer-paise invoice calculation + real pure-JS %PDF-1.4 generator.
 * Zero external runtime dependencies; works offline in browser and Node tests.
 */

export const INVOICE_TYPES = [
  { id: 'gst_invoice', label: 'GST Tax Invoice', shortLabel: 'GST Invoice' },
  { id: 'bill_of_supply', label: 'Bill of Supply (Non-GST)', shortLabel: 'Bill of Supply' },
  { id: 'simple_receipt', label: 'Simple Receipt / Kacchi Parchi', shortLabel: 'Simple Receipt' },
];

export function computeLineTotalRupees({
  qty = 1,
  rateRupees = 0,
  discountPercent = 0,
  gstPercent = 0,
  invoiceType = 'gst_invoice',
} = {}) {
  const safeQty = Number(qty);
  const safeRate = Number(rateRupees);
  if (!Number.isFinite(safeQty) || safeQty <= 0 || !Number.isFinite(safeRate) || safeRate < 0) {
    return 0;
  }
  const disc = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const gst = invoiceType === 'gst_invoice' ? Math.min(100, Math.max(0, Number(gstPercent) || 0)) : 0;
  const grossPaise = Math.round(safeQty * Math.round(safeRate * 100));
  const discPaise = Math.round((grossPaise * disc) / 100);
  const taxablePaise = Math.max(0, grossPaise - discPaise);
  const taxPaise = Math.round((taxablePaise * gst) / 100);
  return Number(((taxablePaise + taxPaise) / 100).toFixed(2));
}

export function computeRateFromLineTotalRupees({
  qty = 1,
  totalRupees = 0,
  discountPercent = 0,
  gstPercent = 0,
  invoiceType = 'gst_invoice',
} = {}) {
  const safeQty = Number(qty);
  const safeTotal = Number(totalRupees);
  if (!Number.isFinite(safeQty) || safeQty <= 0 || !Number.isFinite(safeTotal) || safeTotal <= 0) {
    return 0;
  }
  const disc = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  if (disc >= 100) return 0;
  const gst = invoiceType === 'gst_invoice' ? Math.min(100, Math.max(0, Number(gstPercent) || 0)) : 0;
  const factor = (1 - disc / 100) * (1 + gst / 100);
  if (!Number.isFinite(factor) || factor <= 0) return 0;
  return Number((safeTotal / (safeQty * factor)).toFixed(2));
}

export function computeInvoiceTotals({
  items = [],
  invoiceType = 'gst_invoice',
  paidRupees = null,
  udhaarRupees = null,
  paymentMode = 'cash',
}) {
  let subtotalPaise = 0;
  let discountPaise = 0;
  let taxPaise = 0;

  const computedItems = items.map((item) => {
    const name = String(item.name || '').trim() || 'Item';
    const qty = Math.max(0.001, Number(item.qty ?? item.quantity ?? 1) || 0);
    const rateRupees = Math.max(0, Number(item.rateRupees ?? item.rate ?? 0) || 0);
    const ratePaise =
      item.ratePaise !== undefined && item.ratePaise !== null
        ? Math.max(0, Math.round(Number(item.ratePaise) || 0))
        : Math.round(rateRupees * 100);
    const discountPercent = Math.min(100, Math.max(0, Number(item.discountPercent ?? 0) || 0));
    const rawGst = Math.min(100, Math.max(0, Number(item.gstPercent ?? 0) || 0));
    const gstPercent = invoiceType === 'gst_invoice' ? rawGst : 0;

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
      qty,
      ratePaise,
      discountPercent,
      gstPercent,
      lineGrossPaise,
      lineDiscountPaise,
      taxablePaise,
      lineTaxPaise,
      lineTotalPaise,
    };
  });

  const totalPaise = Math.max(0, subtotalPaise - discountPaise + taxPaise);
  let resolvedPaidPaise = totalPaise;
  if (paymentMode === 'udhaar' || paymentMode === 'credit') {
    resolvedPaidPaise = 0;
  } else if (udhaarRupees !== null && udhaarRupees !== undefined && udhaarRupees !== '') {
    const parsedUdhaarPaise = Math.min(
      totalPaise,
      Math.max(0, Math.round((Number(udhaarRupees) || 0) * 100))
    );
    resolvedPaidPaise = Math.max(0, totalPaise - parsedUdhaarPaise);
  } else if (paidRupees !== null && paidRupees !== undefined && paidRupees !== '') {
    resolvedPaidPaise = Math.min(totalPaise, Math.max(0, Math.round(Number(paidRupees) * 100)));
  }
  const balanceDuePaise = Math.max(0, totalPaise - resolvedPaidPaise);

  return {
    items: computedItems,
    subtotalPaise,
    discountPaise,
    taxPaise,
    totalPaise,
    paidPaise: resolvedPaidPaise,
    balanceDuePaise,
  };
}

export function formatRsAscii(paise) {
  const num = Number(paise || 0) / 100;
  return `Rs. ${num.toFixed(2)}`;
}

function pdfEscape(text) {
  return String(text || '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Builds valid %PDF-1.4 bytes for an invoice using Helvetica standard Type1 font.
 */
export function buildInvoicePdfBytes(invoice) {
  const typeLabel =
    invoice.invoiceType === 'bill_of_supply'
      ? 'BILL OF SUPPLY'
      : invoice.invoiceType === 'simple_receipt'
      ? 'CASH RECEIPT'
      : 'TAX INVOICE';

  const bodyLines = [];
  const pushBody = (text, size = 10, bold = false, yStep = 14) => {
    bodyLines.push({ text: String(text || ''), size, bold, yStep });
  };
  const footerLines = [];
  const pushFooter = (text, size = 10, bold = false, yStep = 14) => {
    footerLines.push({ text: String(text || ''), size, bold, yStep });
  };

  pushBody(invoice.shopName || 'Dukaan Saathi Store', 15, true, 18);
  if (invoice.shopGstin) {
    pushBody(`GSTIN: ${invoice.shopGstin}`, 9, false, 13);
  }
  pushBody(`${typeLabel}   |   Invoice #: ${invoice.invoiceNumber || 'DRAFT'}`, 11, true, 16);
  pushBody(
    `Date: ${new Date(invoice.createdAt || Date.now()).toLocaleDateString('en-IN')}   Mode: ${String(
      invoice.paymentMode || 'cash'
    ).toUpperCase()}`,
    9,
    false,
    14
  );
  pushBody(
    `Customer: ${invoice.customerName || 'Walk-in Customer'}${
      invoice.customerPhone ? ` (${invoice.customerPhone})` : ''
    }`,
    10,
    false,
    16
  );
  pushBody('--------------------------------------------------------------------------', 9, false, 12);
  pushBody('Item                      Qty    Rate        Disc%   GST%    Line Total', 9, true, 14);
  pushBody('--------------------------------------------------------------------------', 9, false, 12);

  pushFooter('--------------------------------------------------------------------------', 9, false, 14);
  pushFooter(`Subtotal:      ${formatRsAscii(invoice.subtotalPaise)}`, 10, false, 14);
  if ((invoice.discountPaise || 0) > 0) {
    pushFooter(`Discount:     -${formatRsAscii(invoice.discountPaise)}`, 10, false, 14);
  }
  if (invoice.invoiceType === 'gst_invoice') {
    const halfTax = Math.round((invoice.taxPaise || 0) / 2);
    const otherHalf = (invoice.taxPaise || 0) - halfTax;
    pushFooter(
      `GST (CGST + SGST): ${formatRsAscii(invoice.taxPaise)} (${formatRsAscii(halfTax)} + ${formatRsAscii(otherHalf)})`,
      10,
      false,
      14
    );
  }
  pushFooter(`GRAND TOTAL:   ${formatRsAscii(invoice.totalPaise)}`, 12, true, 16);
  pushFooter(`Paid Amount:   ${formatRsAscii(invoice.paidPaise)}`, 10, false, 14);
  pushFooter(`Balance Udhaar:${formatRsAscii(invoice.balanceDuePaise)}`, 10, true, 18);
  pushFooter('Thank you for your business! Generated by Dukaan Saathi.', 8, false, 12);

  const footerHeight = footerLines.reduce((sum, l) => sum + l.yStep, 0);
  const minItemStopY = 48 + footerHeight + 16;

  const allItems = invoice.items || [];
  const itemLines = [];
  for (let i = 0; i < allItems.length; i += 1) {
    const item = allItems[i];
    const nameCol = String(item.name || '').slice(0, 22).padEnd(24, ' ');
    const qtyCol = String(item.qty ?? item.quantity ?? 1).padEnd(6, ' ');
    const rateCol = formatRsAscii(item.ratePaise).padEnd(11, ' ');
    const discCol = `${Number(item.discountPercent || 0)}%`.padEnd(7, ' ');
    const gstCol = `${Number(item.gstPercent || 0)}%`.padEnd(7, ' ');
    const totalCol = formatRsAscii(item.lineTotalPaise);
    itemLines.push({
      text: `${nameCol}${qtyCol}${rateCol}${discCol}${gstCol}${totalCol}`,
      size: 9,
      bold: false,
      yStep: 13,
    });
  }

  const ops = ['BT'];
  let y = 795;
  for (const line of bodyLines) {
    const fontName = line.bold ? '/F2' : '/F1';
    ops.push(`${fontName} ${line.size} Tf`);
    ops.push(`1 0 0 1 42 ${y} Tm`);
    ops.push(`(${pdfEscape(line.text)}) Tj`);
    y -= line.yStep;
  }

  let renderedItems = 0;
  for (const line of itemLines) {
    if (y - line.yStep < minItemStopY) {
      const remaining = itemLines.length - renderedItems;
      if (remaining > 0) {
        ops.push('/F2 9 Tf');
        ops.push(`1 0 0 1 42 ${y} Tm`);
        ops.push(`(${pdfEscape(`... +${remaining} more item(s) (see invoice record)`)}) Tj`);
        y -= 13;
      }
      break;
    }
    ops.push('/F1 9 Tf');
    ops.push(`1 0 0 1 42 ${y} Tm`);
    ops.push(`(${pdfEscape(line.text)}) Tj`);
    y -= line.yStep;
    renderedItems += 1;
  }

  for (const line of footerLines) {
    const fontName = line.bold ? '/F2' : '/F1';
    ops.push(`${fontName} ${line.size} Tf`);
    ops.push(`1 0 0 1 42 ${y} Tm`);
    ops.push(`(${pdfEscape(line.text)}) Tj`);
    y -= line.yStep;
  }
  ops.push('ET');
  const stream = ops.join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  return new TextEncoder().encode(pdf);
}

export function generateInvoicePdfBlob(invoice) {
  const bytes = buildInvoicePdfBytes(invoice);
  return new Blob([bytes], { type: 'application/pdf' });
}
