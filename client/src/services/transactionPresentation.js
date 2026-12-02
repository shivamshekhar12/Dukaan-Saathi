const TAG_PATTERN =
  /^(\s*\[(?:UPI|Cash|Transfer In|Transfer Out|Edited|Purchased|Not Purchased|Qty:[^\]]+)\]\s*)+/i;

export function extractBillMetadata(rawDescription) {
  const raw = String(rawDescription || '');
  const transferIn = /\[Transfer In\]/i.test(raw);
  const transferOut = /\[Transfer Out\]/i.test(raw);
  const edited = /\[Edited\]/i.test(raw);
  const purchaseStatus = /\[Purchased\]/i.test(raw)
    ? 'purchased'
    : /\[Not Purchased\]/i.test(raw)
      ? 'not_purchased'
      : 'na';
  const qtyMatch = raw.match(/\[Qty:\s*([^\]]+)\]/i);
  const quantity = qtyMatch ? qtyMatch[1].trim() : '';

  const cleanText = raw
    .replace(/\[(?:UPI|Cash|Transfer In|Transfer Out|Edited|Purchased|Not Purchased|Qty:[^\]]+)\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    transferDirection: transferIn ? 'in' : transferOut ? 'out' : null,
    edited,
    purchaseStatus,
    quantity,
    cleanText: cleanText || 'General Items',
  };
}

export function formatBillDescription({
  item = '',
  quantity = '',
  purchaseStatus = 'na',
  notes = '',
  paymentMethod = null,
  transferDirection = null,
  isEdited = false,
} = {}) {
  const tags = [];
  if (transferDirection === 'in') tags.push('[Transfer In]');
  else if (transferDirection === 'out') tags.push('[Transfer Out]');
  else if (paymentMethod === 'upi') tags.push('[UPI]');
  else if (paymentMethod === 'cash') tags.push('[Cash]');

  if (isEdited) tags.push('[Edited]');
  if (purchaseStatus === 'purchased') tags.push('[Purchased]');
  else if (purchaseStatus === 'not_purchased') tags.push('[Not Purchased]');
  if (String(quantity || '').trim()) {
    tags.push(`[Qty: ${String(quantity).trim()}]`);
  }

  const parts = [];
  if (String(item || '').trim()) parts.push(String(item).trim());
  if (String(notes || '').trim() && String(notes).trim() !== String(item).trim()) {
    parts.push(String(notes).trim());
  }
  const body = parts.join(' — ') || 'General Items';
  return tags.length > 0 ? `${tags.join(' ')} ${body}`.slice(0, 480) : body.slice(0, 480);
}

/**
 * Unified colour coding, icon key, and readable label for every transaction type.
 * Colors:
 *  - green: money received, repayments, incoming transfer
 *  - red: money paid, expenses, outgoing transfer
 *  - blue: sales and normal business income
 *  - orange: udhaar given / outstanding customer credit
 *  - purple: stock purchases
 *  - grey: reversals, reversed entries, neutral records
 */
export function getTransactionPresentation(txn) {
  const meta = extractBillMetadata(txn?.description);
  const type = txn?.type || 'sale';
  const method = txn?.paymentMethod || txn?.payment_method || null;
  const isReversed = Boolean(txn?.isReversed);
  const isReversal = Boolean(txn?.isReversal || txn?.reversesId);

  if (isReversed || isReversal) {
    return {
      tone: 'grey',
      colorClass: 'ds-tx--grey',
      badgeTone: 'neutral',
      iconKey: 'reversal',
      label: isReversal ? 'Reversal Entry' : 'Reversed Entry',
      signPrefix: isReversal ? '-' : '',
      cleanDescription: meta.cleanText,
      meta,
    };
  }

  if (meta.transferDirection === 'in') {
    return {
      tone: 'green',
      colorClass: 'ds-tx--green',
      badgeTone: 'success',
      iconKey: 'transfer_in',
      label: 'Money Transfer (In)',
      signPrefix: '+',
      cleanDescription: meta.cleanText,
      meta,
    };
  }

  if (meta.transferDirection === 'out') {
    return {
      tone: 'red',
      colorClass: 'ds-tx--red',
      badgeTone: 'error',
      iconKey: 'transfer_out',
      label: 'Money Transfer (Out)',
      signPrefix: '-',
      cleanDescription: meta.cleanText,
      meta,
    };
  }

  if (type === 'repayment') {
    return {
      tone: 'green',
      colorClass: 'ds-tx--green',
      badgeTone: 'success',
      iconKey: 'repayment',
      label: 'Udhaar Received',
      signPrefix: '+',
      cleanDescription: meta.cleanText,
      meta,
    };
  }

  if (type === 'expense') {
    return {
      tone: 'red',
      colorClass: 'ds-tx--red',
      badgeTone: 'error',
      iconKey: 'expense',
      label: 'Expense',
      signPrefix: '-',
      cleanDescription: meta.cleanText,
      meta,
    };
  }

  if (type === 'sale') {
    return {
      tone: 'blue',
      colorClass: 'ds-tx--blue',
      badgeTone: 'info',
      iconKey: 'sale',
      label: method === 'upi' ? 'UPI Sale' : 'Cash Sale',
      signPrefix: '+',
      cleanDescription: meta.cleanText,
      meta,
    };
  }

  if (type === 'credit') {
    return {
      tone: 'orange',
      colorClass: 'ds-tx--orange',
      badgeTone: 'warning',
      iconKey: 'credit',
      label: 'Udhaar Given',
      signPrefix: '',
      cleanDescription: meta.cleanText,
      meta,
    };
  }

  if (type === 'purchase') {
    return {
      tone: 'purple',
      colorClass: 'ds-tx--purple',
      badgeTone: 'purple',
      iconKey: 'purchase',
      label: 'Purchase',
      signPrefix: '-',
      cleanDescription: meta.cleanText,
      meta,
    };
  }

  return {
    tone: 'grey',
    colorClass: 'ds-tx--grey',
    badgeTone: 'neutral',
    iconKey: 'neutral',
    label: String(type).toUpperCase(),
    signPrefix: '',
    cleanDescription: meta.cleanText,
    meta,
  };
}

export function stripAllTagsForInput(rawDescription) {
  return String(rawDescription || '').replace(TAG_PATTERN, '').trim();
}
