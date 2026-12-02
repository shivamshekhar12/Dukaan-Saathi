import { devanagariToHinglish, normalizeDurationPhrases, normalizeUnicodeDigits } from './languageCatalog.js';
import {
  extractAmountPaise,
  matchCustomerSmart,
  sanitizeCustomerNameCandidate,
} from './localCommandParser.js';

export const SMART_BILL_TYPES = [
  {
    id: 'credit_sale',
    label: 'Udhaar Given',
    type: 'credit',
    paymentMethod: null,
    transferDirection: null,
    needsCustomer: true,
    supportsPurchaseStatus: true,
  },
  {
    id: 'repayment',
    label: 'Udhaar Received / Repayment',
    type: 'repayment',
    paymentMethod: 'cash',
    transferDirection: null,
    needsCustomer: true,
    supportsPurchaseStatus: false,
  },
  {
    id: 'cash_sale',
    label: 'Cash Sale',
    type: 'sale',
    paymentMethod: 'cash',
    transferDirection: null,
    needsCustomer: false,
    supportsPurchaseStatus: true,
  },
  {
    id: 'upi_sale',
    label: 'UPI Sale',
    type: 'sale',
    paymentMethod: 'upi',
    transferDirection: null,
    needsCustomer: false,
    supportsPurchaseStatus: true,
  },
  {
    id: 'purchase',
    label: 'Purchase',
    type: 'purchase',
    paymentMethod: 'cash',
    transferDirection: null,
    needsCustomer: false,
    supportsPurchaseStatus: true,
  },
  {
    id: 'expense',
    label: 'Expense',
    type: 'expense',
    paymentMethod: 'cash',
    transferDirection: null,
    needsCustomer: false,
    supportsPurchaseStatus: false,
  },
  {
    id: 'transfer_in',
    label: 'Money Transfer (Received)',
    type: 'repayment',
    paymentMethod: 'upi',
    transferDirection: 'in',
    needsCustomer: true,
    supportsPurchaseStatus: false,
  },
  {
    id: 'transfer_out',
    label: 'Money Transfer (Sent)',
    type: 'expense',
    paymentMethod: 'upi',
    transferDirection: 'out',
    needsCustomer: false,
    supportsPurchaseStatus: false,
  },
];

function detectSmartBillOption(cleanText) {
  const t = cleanText.toLowerCase();

  // Check reversed borrowing direction first
  const hasRepay = /\b(?:wapas|vaapas|wapsi|jama|repay|repayment|returned|kar diye|mil gaye)\b/i.test(t);
  const reversedBorrow =
    !hasRepay &&
    /\b(?:maine|main|humne|hamne|i)\b[\s\S]*\b(?:se|from)\b[\s\S]*\b(?:udhaar|udhar|credit|borrow|borrowed|loan)\b/i.test(
      t
    );
  if (reversedBorrow) {
    return { optionId: null, unclearReason: 'reversed_udhaar' };
  }

  if (/\b(?:transfer|bheja|sent|transferred|gpay kiya|phonepe kiya|paytm kiya)\b/i.test(t)) {
    if (/\b(?:mila|received|aaya|in|from)\b/i.test(t)) return { optionId: 'transfer_in' };
    return { optionId: 'transfer_out' };
  }
  if (hasRepay) return { optionId: 'repayment' };
  if (/\b(?:udhaar|udhar|credit|baaki|baki|samaan liya|le gaya)\b/i.test(t)) {
    return { optionId: 'credit_sale' };
  }
  if (/\b(?:kharida|khareeda|purchase|stock|maal aaya|wholesale)\b/i.test(t)) {
    return { optionId: 'purchase' };
  }
  if (/\b(?:kharch|kharcha|expense|bijli|kiraya|rent|petrol|salary|bill bhara|tea|chai)\b/i.test(t)) {
    return { optionId: 'expense' };
  }
  if (/\b(?:upi|gpay|phonepe|paytm|online)\b/i.test(t) && /\b(?:sale|bikri|becha|payment)\b/i.test(t)) {
    return { optionId: 'upi_sale' };
  }
  if (/\b(?:sale|bikri|becha|cash sale)\b/i.test(t)) {
    return /\bupi\b/i.test(t) ? { optionId: 'upi_sale' } : { optionId: 'cash_sale' };
  }
  if (/\bko\b.*\b(?:diya|diye|di)\b/i.test(t)) return { optionId: 'credit_sale' };
  if (/\bne\b.*\b(?:diya|diye|di)\b/i.test(t)) return { optionId: 'repayment' };

  return { optionId: null, unclearReason: null };
}

function extractQuantityAndItem(cleanText) {
  const qtyMatch = cleanText.match(
    /\b(\d+(?:\.\d+)?\s*(?:kg|g|gm|gram|grams|litre|litres|ltr|l|ml|packet|packets|pack|pcs|piece|pieces|dozen|box|bori|bag|bags|bottle|bottles))\b/i
  );
  const quantity = qtyMatch ? qtyMatch[1].trim() : '';

  const itemMatch = cleanText.match(
    /\b(?:ka|ki|ke|for|of)\s+([a-z\s]{2,40}?)(?=\s+(?:udhaar|udhar|credit|wapas|jama|cash|upi|sale|kharida|kharcha|liya|diye|diya|mila|$))/i
  );
  let item = itemMatch ? itemMatch[1].trim() : '';
  if (!item && /\bsamaan\b/i.test(cleanText)) {
    item = 'Samaan / Grocery items';
  }
  item = item.replace(/\b(?:rupaye|rupay|rs|inr)\b/gi, '').replace(/\s+/g, ' ').trim();
  return { quantity, item };
}

/**
 * Extracts structured bill fields from natural Hindi/Hinglish/English speech,
 * leaving uncertain/missing fields untouched and asking ONE focused question only for missing REQUIRED fields.
 */
export function extractBillFieldsFromSpeech(rawSpeech, customers = [], currentDraft = {}) {
  const normalized = normalizeDurationPhrases(devanagariToHinglish(normalizeUnicodeDigits(rawSpeech || '')));
  const cleanText = normalized.trim();
  if (!cleanText) {
    return {
      fields: currentDraft,
      missingQuestion: 'Bataiye, kya transaction record karna hai?',
      missingField: 'optionId',
    };
  }

  const next = { ...currentDraft };

  // 1. Type detection (preserve user's already-selected type if follow-up doesn't overwrite)
  const detectedType = detectSmartBillOption(cleanText);
  if (detectedType.optionId) {
    next.optionId = detectedType.optionId;
  }

  // 2. Amount detection (in rupees string)
  const amountPaise = extractAmountPaise(cleanText);
  if (amountPaise) {
    next.amountInput = String(amountPaise / 100);
  }

  // 3. Customer detection (existing customer OR clean new customer name)
  const custMatch = matchCustomerSmart(cleanText, customers);
  if (custMatch.matched) {
    next.customerId = custMatch.matched.id;
    next.customerName = custMatch.matched.name;
  } else if (custMatch.extractedName) {
    const cleanName = sanitizeCustomerNameCandidate(custMatch.extractedName);
    if (cleanName) {
      next.customerId = '';
      next.customerName = cleanName;
    }
  }

  // 4. Phone (optional)
  const phoneMatch = cleanText.match(/(?:\+91[\s-]?)?([6-9]\d{9})\b/);
  if (phoneMatch) {
    next.phone = phoneMatch[1];
  }

  // 5. Optional item, quantity, purchase status, notes
  const { quantity, item } = extractQuantityAndItem(cleanText);
  if (quantity && !next.quantity) next.quantity = quantity;
  if (item && !next.item) next.item = item;

  if (/\b(?:samaan liya|le gaya|kharida|khareeda|purchased|maal liya|bought)\b/i.test(cleanText)) {
    next.purchaseStatus = 'purchased';
  } else if (/\b(?:not purchased|bina samaan|sirf paise|cash loan)\b/i.test(cleanText)) {
    next.purchaseStatus = 'not_purchased';
  } else if (!next.purchaseStatus) {
    next.purchaseStatus = next.optionId === 'credit_sale' || next.optionId === 'cash_sale' || next.optionId === 'upi_sale' || next.optionId === 'purchase' ? 'purchased' : 'na';
  }

  if (!next.notes && !next.item) {
    next.notes = cleanText;
  }

  // 6. Compute ONLY ONE focused question for missing REQUIRED fields (never ask for optional blank fields!)
  let missingField = null;
  let missingQuestion = null;

  if (detectedType.unclearReason === 'reversed_udhaar' && !next.optionId) {
    missingField = 'optionId';
    missingQuestion =
      'Mujhe samajh nahi aaya — kya aapko customer ko Udhaar Given likhna hai ya customer se Udhaar Received (wapsi)?';
  } else if (!next.optionId) {
    missingField = 'optionId';
    missingQuestion = 'Yeh payment udhaar ki hai ya cash sale ki?';
  } else {
    const typeMeta = SMART_BILL_TYPES.find((t) => t.id === next.optionId);
    const hasAmount = Number(next.amountInput) > 0;
    const hasCustomer = Boolean(next.customerId || (next.customerName && next.customerName.trim()));

    if (!hasAmount) {
      missingField = 'amount';
      missingQuestion = 'Kitne rupaye ka transaction hai?';
    } else if (typeMeta?.needsCustomer && !hasCustomer) {
      missingField = 'customer';
      missingQuestion = 'Kis grahak ka naam likhna hai?';
    }
  }

  return {
    normalizedTranscript: cleanText,
    fields: next,
    missingField,
    missingQuestion,
    ambiguousDateWarning: /\b(?:kal|parso|parson)\b/i.test(cleanText),
  };
}
