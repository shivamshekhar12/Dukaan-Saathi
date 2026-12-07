import crypto from 'node:crypto';
import { withTransaction } from '../database/db.js';
import { AppError } from '../middleware/errorHandler.js';
import { getMessagingStatus, sendMessageViaProvider } from '../services/messagingProvider.js';
import { createTransaction } from '../ledger/ledgerService.js';

const DEFAULT_REMINDER_INTERVAL_DAYS = 3;
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function calculateInvoiceTotals({ items = [], invoiceType = 'gst_invoice', paidPaise = 0 }) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError(400, 'invalid_invoice_items', 'Add at least one item to generate a bill');
  }

  let subtotalPaise = 0;
  let discountPaise = 0;
  let taxPaise = 0;

  const computedItems = items.map((item, idx) => {
    const name = String(item.name || '').trim();
    if (!name) {
      throw new AppError(400, 'invalid_item_name', `Item #${idx + 1} name is required`);
    }
    const qty = Number(item.qty ?? item.quantity ?? 1);
    const ratePaise = Math.round(Number(item.ratePaise ?? Math.round((Number(item.rate) || 0) * 100)));
    const discountPercent = Number(item.discountPercent ?? 0);
    const rawGstPercent = Number(item.gstPercent ?? 0);
    const gstPercent = invoiceType === 'gst_invoice' ? rawGstPercent : 0;

    if (!Number.isFinite(qty) || qty <= 0) {
      throw new AppError(400, 'invalid_item_qty', `Item "${name}" quantity must be greater than 0`);
    }
    if (!Number.isFinite(ratePaise) || ratePaise < 0) {
      throw new AppError(400, 'invalid_item_rate', `Item "${name}" rate cannot be negative`);
    }
    if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
      throw new AppError(400, 'invalid_item_discount', `Item "${name}" discount must be 0–100%`);
    }
    if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 100) {
      throw new AppError(400, 'invalid_item_gst', `Item "${name}" GST rate must be 0–100%`);
    }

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
  const clampedPaid = Math.min(totalPaise, Math.max(0, Math.round(Number(paidPaise) || 0)));
  const balanceDuePaise = Math.max(0, totalPaise - clampedPaid);

  return {
    items: computedItems,
    subtotalPaise,
    discountPaise,
    taxPaise,
    totalPaise,
    paidPaise: clampedPaid,
    balanceDuePaise,
  };
}

export function generateNextInvoiceNumber(db, storeId, now = new Date()) {
  const ym = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const prefix = `INV-${ym}-`;
  const row = db
    .prepare(
      `SELECT invoice_number FROM invoices
       WHERE store_id = ? AND invoice_number LIKE ?
       ORDER BY invoice_number DESC LIMIT 1`
    )
    .get(storeId, `${prefix}%`);

  let nextSeq = 1;
  if (row?.invoice_number) {
    const suffix = row.invoice_number.slice(prefix.length);
    const parsed = Number.parseInt(suffix, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      nextSeq = parsed + 1;
    }
  }
  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
}

export function createInvoice(
  db,
  storeId,
  userId,
  {
    customerId = null,
    customerName = 'Walk-in Customer',
    customerPhone = null,
    invoiceType = 'gst_invoice',
    shopName,
    shopGstin = null,
    items = [],
    paymentMode = 'cash',
    paidPaise = null,
    idempotencyKey = null,
  }
) {
  if (db?.isFirestore) {
    throw new AppError(503, 'invoice_sqlite_required', 'Server invoice persistence requires SQLite');
  }

  const normalizedGstin = shopGstin ? String(shopGstin).trim().toUpperCase() : null;
  if (normalizedGstin && !GSTIN_RE.test(normalizedGstin)) {
    throw new AppError(
      400,
      'invalid_gstin',
      'Enter a valid 15-character Indian GSTIN (e.g. 27ABCDE1234F1Z5)'
    );
  }

  const normalizedKey = idempotencyKey ? String(idempotencyKey).trim() : null;
  if (normalizedKey) {
    const existingTx = db
      .prepare(
        `SELECT id FROM transactions
         WHERE store_id = ? AND idempotency_key IN (?, ?, ?)`
      )
      .get(
        storeId,
        `invoice:${normalizedKey}`,
        `invoice:${normalizedKey}:credit`,
        `invoice:${normalizedKey}:paid`
      );
    if (existingTx) {
      const existingInv = db
        .prepare('SELECT id FROM invoices WHERE store_id = ? AND linked_transaction_id = ?')
        .get(storeId, existingTx.id);
      if (existingInv) {
        return getInvoiceById(db, storeId, existingInv.id);
      }
    }
  }

  const normalizedPaidPaise =
    paidPaise !== null && paidPaise !== undefined
      ? Math.round(Number(paidPaise) || 0)
      : paymentMode === 'udhaar' || paymentMode === 'credit'
      ? 0
      : null;

  const tempTotals = calculateInvoiceTotals({
    items,
    invoiceType,
    paidPaise: normalizedPaidPaise === null ? 0 : normalizedPaidPaise,
  });
  if (tempTotals.totalPaise <= 0) {
    throw new AppError(400, 'invalid_invoice_total', 'Bill total must be greater than ₹0');
  }
  if (tempTotals.totalPaise > 10_000_000_000) {
    throw new AppError(400, 'invalid_invoice_total', 'Bill total exceeds maximum allowed limit');
  }

  const resolvedPaidPaise =
    normalizedPaidPaise === null ? tempTotals.totalPaise : tempTotals.paidPaise;
  const resolvedBalanceDue = Math.max(0, tempTotals.totalPaise - resolvedPaidPaise);

  if (resolvedBalanceDue > 0 && !customerId) {
    throw new AppError(
      400,
      'customer_required_for_credit_bill',
      'Select a customer to put remaining balance on Udhaar'
    );
  }

  let resolvedCustomerName = String(customerName || 'Walk-in Customer').trim() || 'Walk-in Customer';
  let resolvedCustomerPhone = customerPhone ? String(customerPhone).trim() : null;

  if (customerId) {
    const cust = db
      .prepare('SELECT id, name, phone, archived_at FROM customers WHERE id = ? AND store_id = ?')
      .get(customerId, storeId);
    if (!cust) {
      throw new AppError(404, 'customer_not_found', 'Selected customer not found');
    }
    if (cust.archived_at) {
      throw new AppError(400, 'customer_archived', 'Selected customer is archived');
    }
    resolvedCustomerName = cust.name;
    resolvedCustomerPhone = resolvedCustomerPhone || cust.phone || null;
  }

  const store = db.prepare('SELECT name FROM stores WHERE id = ?').get(storeId);
  const resolvedShopName = String(shopName || store?.name || 'Dukaan Saathi').trim();
  const id = crypto.randomUUID();
  const now = new Date();
  const createdAt = now.toISOString();

  withTransaction(db, () => {
    const invoiceNumber = generateNextInvoiceNumber(db, storeId, now);

    let linkedTransactionId = null;
    if (resolvedBalanceDue > 0 && customerId) {
      const creditTxRes = createTransaction(db, storeId, {
        type: 'credit',
        customerId,
        amountPaise: resolvedBalanceDue,
        description: `Credit Bill ${invoiceNumber}`,
        occurredAt: createdAt,
        idempotencyKey: normalizedKey ? `invoice:${normalizedKey}:credit` : `invoice:${id}:credit`,
      });
      linkedTransactionId = creditTxRes?.transaction?.id || null;
    }

    if (resolvedPaidPaise > 0) {
      const paidMethod = paymentMode === 'upi' ? 'upi' : 'cash';
      const paidTxRes = createTransaction(db, storeId, {
        type: 'sale',
        customerId: null,
        amountPaise: resolvedPaidPaise,
        paymentMethod: paidMethod,
        description: `Bill ${invoiceNumber} (${String(paymentMode || 'cash').toUpperCase()}) - ${resolvedCustomerName}`,
        occurredAt: createdAt,
        idempotencyKey: normalizedKey ? `invoice:${normalizedKey}:paid` : `invoice:${id}:paid`,
      });
      if (!linkedTransactionId) {
        linkedTransactionId = paidTxRes?.transaction?.id || null;
      }
    }

    db.prepare(
      `INSERT INTO invoices (
        id, store_id, customer_id, customer_name, customer_phone,
        invoice_number, invoice_type, shop_name, shop_gstin,
        items_json, subtotal_paise, discount_paise, tax_paise, total_paise,
        payment_mode, paid_paise, balance_due_paise, linked_transaction_id,
        created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      storeId,
      customerId,
      resolvedCustomerName,
      resolvedCustomerPhone,
      invoiceNumber,
      invoiceType,
      resolvedShopName,
      normalizedGstin,
      JSON.stringify(tempTotals.items),
      tempTotals.subtotalPaise,
      tempTotals.discountPaise,
      tempTotals.taxPaise,
      tempTotals.totalPaise,
      paymentMode,
      resolvedPaidPaise,
      resolvedBalanceDue,
      linkedTransactionId,
      userId || null,
      createdAt
    );
  });

  return getInvoiceById(db, storeId, id);
}

function mapInvoiceRow(row) {
  let parsedItems = [];
  try {
    parsedItems = JSON.parse(row.items_json || '[]');
  } catch {
    parsedItems = [];
  }
  return {
    id: row.id,
    storeId: row.store_id,
    customerId: row.customer_id,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    invoiceNumber: row.invoice_number,
    invoiceType: row.invoice_type,
    shopName: row.shop_name,
    shopGstin: row.shop_gstin,
    items: parsedItems,
    subtotalPaise: row.subtotal_paise,
    discountPaise: row.discount_paise,
    taxPaise: row.tax_paise,
    totalPaise: row.total_paise,
    paymentMode: row.payment_mode,
    paidPaise: row.paid_paise,
    balanceDuePaise: row.balance_due_paise,
    linkedTransactionId: row.linked_transaction_id,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

export function getInvoiceById(db, storeId, invoiceId) {
  const row = db
    .prepare('SELECT * FROM invoices WHERE id = ? AND store_id = ?')
    .get(invoiceId, storeId);
  if (!row) {
    throw new AppError(404, 'invoice_not_found', 'Invoice not found');
  }
  return mapInvoiceRow(row);
}

export function listInvoices(db, storeId, { limit = 50, customerId = null } = {}) {
  const rows = customerId
    ? db
        .prepare(
          'SELECT * FROM invoices WHERE store_id = ? AND customer_id = ? ORDER BY created_at DESC LIMIT ?'
        )
        .all(storeId, customerId, limit)
    : db
        .prepare('SELECT * FROM invoices WHERE store_id = ? ORDER BY created_at DESC LIMIT ?')
        .all(storeId, limit);
  return rows.map(mapInvoiceRow);
}

export { DEFAULT_REMINDER_INTERVAL_DAYS, getMessagingStatus, sendMessageViaProvider };
