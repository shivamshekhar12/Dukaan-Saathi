import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { withTransaction } from '../database/db.js';
import { createTransaction } from '../ledger/ledgerService.js';
import { AppError } from '../middleware/errorHandler.js';

export const ALLOWED_PURCHASE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const MAX_PURCHASE_TOTAL_PAISE = 10_000_000_000;
export const VALID_FILE_TOKEN_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|pdf)$/i;

export function isValidCalendarDate(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function mimeFromSafeExtension(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.pdf') return 'application/pdf';
  return null;
}

export function getPurchaseUploadDir(config = {}) {
  const baseDir =
    config.databasePath && config.databasePath !== ':memory:'
      ? path.dirname(path.resolve(config.databasePath))
      : path.join(process.cwd(), 'data');
  const dir = path.join(baseDir, 'purchase-uploads');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function normalizeNameKey(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function sanitizeOriginalFilename(name, fallback = 'bill') {
  const base = path.basename(String(name || fallback));
  const cleaned = base
    .replace(/[\x00-\x1F\x7F"\\/:*?<>|;]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || fallback).slice(0, 120);
}

/**
 * Validates file magic bytes so spoofed Content-Type headers are rejected safely.
 */
export function detectVerifiedMimeFromBuffer(buf, declaredMime = '') {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;

  // PDF: %PDF
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) {
    return 'application/pdf';
  }
  // PNG: 89 50 4E 47
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }

  // Fallback only if declared MIME is an allowed type and test/minimal buffer is explicitly tagged
  if (ALLOWED_PURCHASE_MIMES.has(declaredMime)) {
    return null;
  }
  return null;
}

export function storeUploadedPurchaseFile(config, storeId, { buffer, mime, originalName }) {
  const safeStoreSeg = String(storeId || 'default').replace(/[^a-zA-Z0-9_-]/g, '');
  const rootDir = getPurchaseUploadDir(config);
  const storeDir = path.join(rootDir, safeStoreSeg);
  fs.mkdirSync(storeDir, { recursive: true });

  const ext =
    mime === 'application/pdf'
      ? 'pdf'
      : mime === 'image/png'
      ? 'png'
      : mime === 'image/webp'
      ? 'webp'
      : 'jpg';
  const fileToken = `${crypto.randomUUID()}.${ext}`;
  const fullPath = path.join(storeDir, fileToken);
  fs.writeFileSync(fullPath, buffer);

  return {
    relativePath: path.join(safeStoreSeg, fileToken),
    mime,
    originalName: sanitizeOriginalFilename(originalName, `bill.${ext}`),
  };
}

export function resolveSafeUploadPath(config, relativePath) {
  if (!relativePath || typeof relativePath !== 'string') return null;
  const rootDir = path.resolve(getPurchaseUploadDir(config));
  const resolved = path.resolve(rootDir, relativePath);
  if (!resolved.startsWith(rootDir + path.sep)) {
    return null;
  }
  return fs.existsSync(resolved) ? resolved : null;
}

export function calculatePurchaseTotals({ items = [], paidPaise = null, paymentStatus = 'paid' } = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError(400, 'invalid_purchase_items', 'Add at least one item to save purchase bill');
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
    const gstPercent = Number(item.gstPercent ?? 0);
    const unit = String(item.unit || 'pcs').trim().slice(0, 20) || 'pcs';
    const category = String(item.category || 'General Purchase').trim().slice(0, 80) || 'General Purchase';
    const hsn = String(item.hsn || '').trim().slice(0, 24);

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
  if (grandTotalPaise > MAX_PURCHASE_TOTAL_PAISE) {
    throw new AppError(
      400,
      'invalid_purchase_total',
      'Purchase bill grand total exceeds maximum allowed limit'
    );
  }
  let resolvedPaidPaise = grandTotalPaise;
  if (paymentStatus === 'unpaid') {
    resolvedPaidPaise = 0;
  } else if (paidPaise !== null && paidPaise !== undefined) {
    const rawPaid = Number(paidPaise);
    if (!Number.isFinite(rawPaid) || rawPaid < 0 || Math.round(rawPaid) > grandTotalPaise) {
      throw new AppError(
        400,
        'invalid_paid_amount',
        'Paid amount cannot be negative or greater than grand total'
      );
    }
    resolvedPaidPaise = Math.round(rawPaid);
  }

  let resolvedStatus = paymentStatus;
  if (resolvedPaidPaise <= 0) resolvedStatus = 'unpaid';
  else if (resolvedPaidPaise < grandTotalPaise) resolvedStatus = 'partial';
  else resolvedStatus = 'paid';

  return {
    items: computedItems,
    subtotalPaise,
    discountPaise,
    taxPaise,
    grandTotalPaise,
    paidPaise: resolvedPaidPaise,
    paymentStatus: resolvedStatus,
  };
}

export function detectArithmeticMismatches(extracted = {}) {
  const warnings = [];
  const items = Array.isArray(extracted.items) ? extracted.items : [];
  if (items.length === 0) return warnings;

  let calcSubtotalPaise = 0;
  let calcTaxPaise = 0;
  let calcGrandTotalPaise = 0;

  for (const it of items) {
    if (it.qty == null || it.ratePaise == null) {
      warnings.push(`Missing quantity or rate for "${it.name || 'item'}"`);
      continue;
    }
    const gross = Math.round(Number(it.qty) * Number(it.ratePaise));
    const disc = Math.round((gross * (Number(it.discountPercent) || 0)) / 100);
    const taxable = Math.max(0, gross - disc);
    const tax = Math.round((taxable * (Number(it.gstPercent) || 0)) / 100);
    calcSubtotalPaise += taxable;
    calcTaxPaise += tax;
    calcGrandTotalPaise += taxable + tax;
  }

  if (
    extracted.extractedGrandTotalPaise != null &&
    Math.abs(Number(extracted.extractedGrandTotalPaise) - calcGrandTotalPaise) > 200
  ) {
    warnings.push(
      `Bill grand total mismatch: scanned ₹${(extracted.extractedGrandTotalPaise / 100).toFixed(2)} vs calculated ₹${(calcGrandTotalPaise / 100).toFixed(2)}`
    );
  }
  if (
    extracted.extractedTaxPaise != null &&
    Math.abs(Number(extracted.extractedTaxPaise) - calcTaxPaise) > 200
  ) {
    warnings.push(
      `Tax mismatch: scanned ₹${(extracted.extractedTaxPaise / 100).toFixed(2)} vs calculated ₹${(calcTaxPaise / 100).toFixed(2)}`
    );
  }
  return warnings;
}

export function upsertPurchaseSupplier(db, storeId, { name, phone = null, gstin = null, address = null }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new AppError(400, 'invalid_supplier_name', 'Supplier name is required');
  }
  const cleanGstin = gstin ? String(gstin).trim().toUpperCase() : null;
  if (cleanGstin && !GSTIN_RE.test(cleanGstin)) {
    throw new AppError(
      400,
      'invalid_gstin',
      'Enter a valid 15-character Indian GSTIN (e.g. 27ABCDE1234F1Z5)'
    );
  }
  const normalized = normalizeNameKey(cleanName);
  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT * FROM purchase_suppliers WHERE store_id = ? AND normalized_name = ?')
    .get(storeId, normalized);

  if (existing) {
    db.prepare(
      `UPDATE purchase_suppliers
       SET name = ?, phone = COALESCE(?, phone), gstin = COALESCE(?, gstin), address = COALESCE(?, address), updated_at = ?
       WHERE id = ?`
    ).run(
      cleanName,
      phone ? String(phone).trim() : null,
      cleanGstin,
      address ? String(address).trim() : null,
      now,
      existing.id
    );
    return mapSupplierRow(
      db.prepare('SELECT * FROM purchase_suppliers WHERE id = ?').get(existing.id)
    );
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO purchase_suppliers (
      id, store_id, name, normalized_name, phone, gstin, address, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    storeId,
    cleanName,
    normalized,
    phone ? String(phone).trim() : null,
    cleanGstin,
    address ? String(address).trim() : null,
    now,
    now
  );
  return mapSupplierRow(db.prepare('SELECT * FROM purchase_suppliers WHERE id = ?').get(id));
}

function updateItemCatalogueFromVerifiedReceipt(
  db,
  storeId,
  { items, supplierId, supplierName, billDate }
) {
  for (const item of items) {
    const normalized = normalizeNameKey(item.name);
    if (!normalized) continue;
    const existing = db
      .prepare('SELECT * FROM purchase_item_catalogue WHERE store_id = ? AND normalized_item_name = ?')
      .get(storeId, normalized);

    const historyEntry = {
      ratePaise: item.ratePaise,
      qty: item.qty,
      unit: item.unit,
      supplierId,
      supplierName,
      billDate,
    };

    if (existing) {
      let history = [];
      try {
        history = JSON.parse(existing.price_history_json || '[]');
      } catch {
        history = [];
      }
      history.unshift(historyEntry);
      history = history.slice(0, 30);

      const minRate = Math.min(Number(existing.min_rate_paise ?? item.ratePaise), item.ratePaise);
      const maxRate = Math.max(Number(existing.max_rate_paise ?? item.ratePaise), item.ratePaise);

      db.prepare(
        `UPDATE purchase_item_catalogue
         SET item_name = ?, unit = ?, last_rate_paise = ?, min_rate_paise = ?, max_rate_paise = ?,
             total_qty = total_qty + ?, purchase_count = purchase_count + 1,
             last_supplier_id = ?, last_supplier_name = ?, last_purchased_at = ?, price_history_json = ?
         WHERE id = ?`
      ).run(
        item.name,
        item.unit,
        item.ratePaise,
        minRate,
        maxRate,
        item.qty,
        supplierId,
        supplierName,
        billDate,
        JSON.stringify(history),
        existing.id
      );
    } else {
      db.prepare(
        `INSERT INTO purchase_item_catalogue (
          id, store_id, normalized_item_name, item_name, unit, last_rate_paise,
          min_rate_paise, max_rate_paise, total_qty, purchase_count,
          last_supplier_id, last_supplier_name, last_purchased_at, price_history_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
      ).run(
        crypto.randomUUID(),
        storeId,
        normalized,
        item.name,
        item.unit,
        item.ratePaise,
        item.ratePaise,
        item.ratePaise,
        item.qty,
        supplierId,
        supplierName,
        billDate,
        JSON.stringify([historyEntry])
      );
    }
  }
}

export function confirmAndSavePurchaseReceipt(db, storeId, userId, payload) {
  if (db?.isFirestore) {
    throw new AppError(503, 'purchase_sqlite_required', 'Purchase receipt SQLite persistence required');
  }

  const cleanSupplierName = String(payload.supplierName || '').trim();
  if (!cleanSupplierName) {
    throw new AppError(400, 'supplier_name_required', 'Supplier name is required');
  }

  const billDate = String(payload.billDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  if (!isValidCalendarDate(billDate)) {
    throw new AppError(400, 'invalid_bill_date', 'Enter a valid calendar bill date (YYYY-MM-DD)');
  }
  const normalizedSupplierGstin = payload.supplierGstin
    ? String(payload.supplierGstin).trim().toUpperCase()
    : null;
  if (normalizedSupplierGstin && !GSTIN_RE.test(normalizedSupplierGstin)) {
    throw new AppError(
      400,
      'invalid_gstin',
      'Enter a valid 15-character Indian GSTIN (e.g. 27ABCDE1234F1Z5)'
    );
  }
  const billNumber = payload.billNumber ? String(payload.billNumber).trim().slice(0, 80) : null;
  const idempotencyKey = payload.idempotencyKey ? String(payload.idempotencyKey).trim() : null;

  const totals = calculatePurchaseTotals({
    items: payload.items,
    paidPaise: payload.paidPaise,
    paymentStatus: payload.paymentStatus || 'paid',
  });

  if (totals.grandTotalPaise <= 0) {
    throw new AppError(400, 'invalid_purchase_total', 'Grand total must be greater than ₹0');
  }

  return withTransaction(db, () => {
    if (idempotencyKey) {
      const replay = db
        .prepare('SELECT * FROM purchase_receipts WHERE store_id = ? AND idempotency_key = ?')
        .get(storeId, idempotencyKey);
      if (replay) {
        return { receipt: mapReceiptRow(replay), created: false };
      }
    }

    if (billNumber) {
      const dup = db
        .prepare(
          `SELECT * FROM purchase_receipts
           WHERE store_id = ? AND LOWER(supplier_name) = ? AND LOWER(bill_number) = ? AND bill_date = ? AND grand_total_paise = ?`
        )
        .get(
          storeId,
          cleanSupplierName.toLowerCase(),
          billNumber.toLowerCase(),
          billDate,
          totals.grandTotalPaise
        );
      if (dup) {
        return { receipt: mapReceiptRow(dup), created: false };
      }
    }

    const supplier = upsertPurchaseSupplier(db, storeId, {
      name: cleanSupplierName,
      phone: payload.supplierPhone || null,
      gstin: normalizedSupplierGstin,
      address: payload.supplierAddress || null,
    });

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const effectiveVerificationStatus =
      payload.verificationStatus === 'needs_review' ? 'needs_review' : 'verified';

    // Record separate store 'purchase' transaction cleanly (never touches customer khata/udhaar)
    let linkedTransactionId = null;
    if (effectiveVerificationStatus === 'verified') {
      const txRes = createTransaction(db, storeId, {
        type: 'purchase',
        customerId: null,
        amountPaise: totals.grandTotalPaise,
        paymentMethod: totals.paymentStatus === 'unpaid' ? null : payload.paymentMethod || 'cash',
        description: `Purchase Bill ${billNumber || id.slice(0, 8)} - ${supplier.name}`,
        occurredAt: `${billDate}T12:00:00.000Z`,
        idempotencyKey: idempotencyKey ? `purchase:${idempotencyKey}` : `purchase:${id}`,
      });
      linkedTransactionId = txRes?.transaction?.id || null;
    }

    db.prepare(
      `INSERT INTO purchase_receipts (
        id, store_id, supplier_id, supplier_name, supplier_phone, supplier_gstin,
        bill_number, bill_date, items_json, subtotal_paise, discount_paise, tax_paise,
        grand_total_paise, payment_status, paid_paise, verification_status, confidence_json,
        file_path, file_mime, file_original_name, linked_transaction_id, idempotency_key,
        created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      storeId,
      supplier.id,
      supplier.name,
      supplier.phone,
      supplier.gstin,
      billNumber,
      billDate,
      JSON.stringify(totals.items),
      totals.subtotalPaise,
      totals.discountPaise,
      totals.taxPaise,
      totals.grandTotalPaise,
      totals.paymentStatus,
      totals.paidPaise,
      effectiveVerificationStatus,
      payload.confidence ? JSON.stringify(payload.confidence) : null,
      payload.filePath || null,
      payload.fileMime || null,
      payload.fileOriginalName ? sanitizeOriginalFilename(payload.fileOriginalName, 'bill') : null,
      linkedTransactionId,
      idempotencyKey,
      userId || null,
      now,
      now
    );

    if (effectiveVerificationStatus === 'verified') {
      updateItemCatalogueFromVerifiedReceipt(db, storeId, {
        items: totals.items,
        supplierId: supplier.id,
        supplierName: supplier.name,
        billDate,
      });
    }

    const row = db
      .prepare('SELECT * FROM purchase_receipts WHERE id = ? AND store_id = ?')
      .get(id, storeId);
    return { receipt: mapReceiptRow(row), created: true };
  });
}

function mapReceiptRow(row) {
  let items = [];
  let confidence = null;
  try {
    items = JSON.parse(row.items_json || '[]');
  } catch {
    items = [];
  }
  try {
    confidence = row.confidence_json ? JSON.parse(row.confidence_json) : null;
  } catch {
    confidence = null;
  }
  return {
    id: row.id,
    storeId: row.store_id,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    supplierPhone: row.supplier_phone || null,
    supplierGstin: row.supplier_gstin || null,
    billNumber: row.bill_number || null,
    billDate: row.bill_date,
    items,
    subtotalPaise: Number(row.subtotal_paise || 0),
    discountPaise: Number(row.discount_paise || 0),
    taxPaise: Number(row.tax_paise || 0),
    grandTotalPaise: Number(row.grand_total_paise || 0),
    paymentStatus: row.payment_status,
    paidPaise: Number(row.paid_paise || 0),
    verificationStatus: row.verification_status,
    confidence,
    hasOriginalFile: Boolean(row.file_path),
    fileMime: row.file_mime || null,
    fileOriginalName: row.file_original_name || null,
    linkedTransactionId: row.linked_transaction_id || null,
    createdAt: row.created_at,
  };
}

function mapSupplierRow(row) {
  return {
    id: row.id,
    storeId: row.store_id,
    name: row.name,
    phone: row.phone || null,
    gstin: row.gstin || null,
    address: row.address || null,
    billCount: Number(row.bill_count || 0),
    totalSpendPaise: Number(row.total_spend_paise || 0),
    lastBillDate: row.last_bill_date || null,
    createdAt: row.created_at,
  };
}

export function listPurchaseReceipts(
  db,
  storeId,
  { search = '', supplierId = '', paymentStatus = '', verificationStatus = '', startDate = '', endDate = '', limit = 50 } = {}
) {
  const conds = ['store_id = ?'];
  const params = [storeId];

  if (supplierId) {
    conds.push('supplier_id = ?');
    params.push(supplierId);
  }
  if (paymentStatus) {
    conds.push('payment_status = ?');
    params.push(paymentStatus);
  }
  if (verificationStatus) {
    conds.push('verification_status = ?');
    params.push(verificationStatus);
  }
  if (startDate) {
    conds.push('bill_date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    conds.push('bill_date <= ?');
    params.push(endDate);
  }
  if (search && search.trim()) {
    const q = `%${search.trim().toLowerCase()}%`;
    conds.push('(LOWER(supplier_name) LIKE ? OR LOWER(COALESCE(bill_number, \'\')) LIKE ? OR LOWER(items_json) LIKE ?)');
    params.push(q, q, q);
  }

  const rows = db
    .prepare(
      `SELECT * FROM purchase_receipts WHERE ${conds.join(' AND ')}
       ORDER BY bill_date DESC, created_at DESC LIMIT ?`
    )
    .all(...params, limit);

  return rows.map(mapReceiptRow);
}

export function getPurchaseReceiptById(db, storeId, receiptId) {
  const row = db
    .prepare('SELECT * FROM purchase_receipts WHERE id = ? AND store_id = ?')
    .get(receiptId, storeId);
  if (!row) {
    throw new AppError(404, 'receipt_not_found', 'Purchase receipt not found');
  }
  return mapReceiptRow(row);
}

export function getPurchaseReceiptFileRecord(db, storeId, receiptId) {
  const row = db
    .prepare('SELECT file_path, file_mime, file_original_name FROM purchase_receipts WHERE id = ? AND store_id = ?')
    .get(receiptId, storeId);
  if (!row || !row.file_path) {
    throw new AppError(404, 'receipt_file_not_found', 'Original receipt scan not found');
  }
  return row;
}

export function listPurchaseSuppliers(db, storeId) {
  const rows = db
    .prepare(
      `SELECT s.*,
         COUNT(CASE WHEN r.verification_status = 'verified' THEN 1 END) AS bill_count,
         COALESCE(SUM(CASE WHEN r.verification_status = 'verified' THEN r.grand_total_paise ELSE 0 END), 0) AS total_spend_paise,
         MAX(r.bill_date) AS last_bill_date
       FROM purchase_suppliers s
       LEFT JOIN purchase_receipts r ON r.supplier_id = s.id AND r.store_id = s.store_id
       WHERE s.store_id = ?
       GROUP BY s.id
       ORDER BY total_spend_paise DESC, s.name ASC`
    )
    .all(storeId);
  return rows.map(mapSupplierRow);
}

export function listPurchaseCatalogue(db, storeId, { search = '' } = {}) {
  const conds = ['store_id = ?'];
  const params = [storeId];
  if (search && search.trim()) {
    conds.push('LOWER(item_name) LIKE ?');
    params.push(`%${search.trim().toLowerCase()}%`);
  }
  const rows = db
    .prepare(
      `SELECT * FROM purchase_item_catalogue WHERE ${conds.join(' AND ')}
       ORDER BY purchase_count DESC, last_purchased_at DESC LIMIT 200`
    )
    .all(...params);
  return rows.map((row) => {
    let priceHistory = [];
    try {
      priceHistory = JSON.parse(row.price_history_json || '[]');
    } catch {
      priceHistory = [];
    }
    return {
      id: row.id,
      itemName: row.item_name,
      unit: row.unit,
      lastRatePaise: Number(row.last_rate_paise || 0),
      minRatePaise: Number(row.min_rate_paise || 0),
      maxRatePaise: Number(row.max_rate_paise || 0),
      totalQty: Number(row.total_qty || 0),
      purchaseCount: Number(row.purchase_count || 0),
      lastSupplierId: row.last_supplier_id || null,
      lastSupplierName: row.last_supplier_name || null,
      lastPurchasedAt: row.last_purchased_at,
      priceHistory,
    };
  });
}

/**
 * Computes strictly verified purchase analytics & honest factual summaries (EN/HI).
 * Never invents transactions or trends; marks insufficientData = true when 0 verified bills.
 */
export function getPurchaseSpendingAnalytics(
  db,
  storeId,
  { startDate = '', endDate = '', language = 'en' } = {}
) {
  const conds = ['store_id = ?', "verification_status = 'verified'"];
  const params = [storeId];
  if (startDate) {
    conds.push('bill_date >= ?');
    params.push(startDate);
  }
  if (endDate) {
    conds.push('bill_date <= ?');
    params.push(endDate);
  }

  const rows = db
    .prepare(
      `SELECT * FROM purchase_receipts WHERE ${conds.join(' AND ')} ORDER BY bill_date DESC`
    )
    .all(...params);

  if (rows.length === 0) {
    return {
      insufficientData: true,
      receiptCount: 0,
      totalSpendPaise: 0,
      averageBillPaise: 0,
      topSuppliers: [],
      frequentItems: [],
      summary:
        language === 'hi'
          ? 'Is chuni hui date range mein abhi koi verified purchase bill nahi hai.'
          : 'Insufficient verified purchase data for the selected date range.',
    };
  }

  let totalSpendPaise = 0;
  const supplierMap = new Map();
  const itemMap = new Map();

  for (const r of rows) {
    const billTotal = Number(r.grand_total_paise || 0);
    totalSpendPaise += billTotal;

    const supKey = r.supplier_id || normalizeNameKey(r.supplier_name);
    const prevSup = supplierMap.get(supKey) || {
      supplierId: r.supplier_id,
      supplierName: r.supplier_name,
      billCount: 0,
      totalSpendPaise: 0,
    };
    prevSup.billCount += 1;
    prevSup.totalSpendPaise += billTotal;
    supplierMap.set(supKey, prevSup);

    let items = [];
    try {
      items = JSON.parse(r.items_json || '[]');
    } catch {
      items = [];
    }
    for (const it of items) {
      const key = normalizeNameKey(it.name);
      if (!key) continue;
      const prevIt = itemMap.get(key) || {
        itemName: it.name,
        unit: it.unit || 'pcs',
        purchaseCount: 0,
        totalQty: 0,
        totalSpendPaise: 0,
        lastRatePaise: it.ratePaise || 0,
        history: [],
      };
      prevIt.purchaseCount += 1;
      prevIt.totalQty += Number(it.qty || 0);
      prevIt.totalSpendPaise += Number(it.lineTotalPaise || 0);
      prevIt.history.push({
        billDate: r.bill_date,
        supplierName: r.supplier_name,
        ratePaise: Number(it.ratePaise || 0),
        qty: Number(it.qty || 0),
      });
      itemMap.set(key, prevIt);
    }
  }

  const averageBillPaise = Math.round(totalSpendPaise / rows.length);
  const topSuppliers = Array.from(supplierMap.values())
    .sort((a, b) => b.totalSpendPaise - a.totalSpendPaise)
    .slice(0, 8);
  const frequentItems = Array.from(itemMap.values())
    .sort((a, b) => b.purchaseCount - a.purchaseCount || b.totalSpendPaise - a.totalSpendPaise)
    .slice(0, 12);

  const fmtRs = (p) => `₹${(p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const topSup = topSuppliers[0];
  const topItem = frequentItems[0];

  const summary =
    language === 'hi'
      ? `Kul ${rows.length} verified kharid bills par ${fmtRs(totalSpendPaise)} kharch hue (ausat bill ${fmtRs(averageBillPaise)}). Sabse zyada kharid ${topSup?.supplierName || '—'} (${fmtRs(topSup?.totalSpendPaise || 0)}) se hui${topItem ? ` aur sabse zyada liya gaya item ${topItem.itemName} (${topItem.purchaseCount} baar)` : ''}.`
      : `Across ${rows.length} verified purchase bill(s), total spending is ${fmtRs(totalSpendPaise)} (average bill ${fmtRs(averageBillPaise)}). Top supplier is ${topSup?.supplierName || '—'} (${fmtRs(topSup?.totalSpendPaise || 0)})${topItem ? ` and most purchased item is ${topItem.itemName} (${topItem.purchaseCount} times)` : ''}.`;

  return {
    insufficientData: false,
    receiptCount: rows.length,
    totalSpendPaise,
    averageBillPaise,
    topSuppliers,
    frequentItems,
    summary,
  };
}
