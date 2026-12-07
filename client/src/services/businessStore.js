import { formatIsoToIstDate } from './dateTimeUtils.js';

const BIZ_DB_NAME = 'dukaan_saathi_business_v1';
const BIZ_DB_VERSION = 1;
const STORE_MODULES = 'businessModules';

const memoryModules = new Map();
let bizDbPromise = null;

function newBizId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
}

export function makeBusinessScopeKey(uid, storeId) {
  return `${uid || 'local'}:${storeId || 'default'}`;
}

function defaultModuleState(uid, storeId) {
  return {
    key: makeBusinessScopeKey(uid, storeId),
    uid: uid || 'local',
    storeId: storeId || 'default',
    openingCashPaise: 0,
    suppliers: [],
    supplierTransactions: [],
    products: [],
    inventoryMovements: [],
    cashbookEntries: [],
    staff: [],
    attendance: [],
    salaryRecords: [],
    attachments: {},
    recycleBin: [],
    backupMeta: {
      lastBackupAt: null,
      lastRestoreAt: null,
    },
    appLock: {
      enabled: false,
      salt: '',
      pinHash: '',
    },
    shopGstin: '',
    reminderSettings: {
      enabled: false,
      intervalDays: 3,
      channel: 'sms',
      updatedAt: null,
    },
    reminderLogs: [],
    invoices: [],
    purchaseSuppliers: [],
    purchaseReceipts: [],
    purchaseCatalogue: [],
    updatedAt: new Date().toISOString(),
  };
}

function openBizDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (bizDbPromise) return bizDbPromise;

  bizDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(BIZ_DB_NAME, BIZ_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_MODULES)) {
          db.createObjectStore(STORE_MODULES, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return bizDbPromise;
}

export async function loadBusinessData(uid, storeId) {
  const key = makeBusinessScopeKey(uid, storeId);
  if (memoryModules.has(key)) {
    return memoryModules.get(key);
  }
  const db = await openBizDb();
  if (!db) {
    const fresh = defaultModuleState(uid, storeId);
    memoryModules.set(key, fresh);
    return fresh;
  }
  const existing = await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MODULES, 'readonly');
      const req = tx.objectStore(STORE_MODULES).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  const state = existing ? { ...defaultModuleState(uid, storeId), ...existing } : defaultModuleState(uid, storeId);
  memoryModules.set(key, state);
  return state;
}

async function saveBusinessData(uid, storeId, nextState) {
  const key = makeBusinessScopeKey(uid, storeId);
  const full = {
    ...defaultModuleState(uid, storeId),
    ...nextState,
    key,
    uid: uid || 'local',
    storeId: storeId || 'default',
    updatedAt: new Date().toISOString(),
  };
  memoryModules.set(key, full);
  const db = await openBizDb();
  if (!db) return full;
  await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MODULES, 'readwrite');
      tx.objectStore(STORE_MODULES).put(full);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  return full;
}

export function clearBusinessMemoryCache() {
  memoryModules.clear();
}

// ---------------- SUPPLIERS (MODULE L) ----------------

export function computeSupplierPayablePaise(supplierId, supplierTransactions = []) {
  let totalPurchasePaise = 0;
  let totalPaidPaise = 0;
  let lastPurchaseAt = null;
  let lastPaymentAt = null;

  for (const tx of supplierTransactions) {
    if (tx.supplierId !== supplierId || tx.reversed) continue;
    const amt = Number(tx.amountPaise || 0);
    if (tx.type === 'purchase' || tx.type === 'payable_adjustment') {
      totalPurchasePaise += amt;
      if (!lastPurchaseAt || tx.occurredAt > lastPurchaseAt) lastPurchaseAt = tx.occurredAt;
    } else if (tx.type === 'payment' || tx.type === 'advance') {
      totalPaidPaise += amt;
      if (!lastPaymentAt || tx.occurredAt > lastPaymentAt) lastPaymentAt = tx.occurredAt;
    }
  }
  return {
    totalPurchasePaise,
    totalPaidPaise,
    payablePaise: totalPurchasePaise - totalPaidPaise,
    lastPurchaseAt,
    lastPaymentAt,
  };
}

export async function addSupplier(uid, storeId, { name, phone, address, notes, dueDate }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Supplier name is required');
  const state = await loadBusinessData(uid, storeId);
  const now = new Date().toISOString();
  const supplier = {
    id: newBizId('sup'),
    name: cleanName,
    phone: String(phone || '').trim() || null,
    address: String(address || '').trim() || null,
    notes: String(notes || '').trim() || null,
    dueDate: String(dueDate || '').trim() || null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await saveBusinessData(uid, storeId, {
    ...state,
    suppliers: [supplier, ...state.suppliers],
  });
  return supplier;
}

export async function updateSupplier(uid, storeId, supplierId, patch) {
  const state = await loadBusinessData(uid, storeId);
  const target = state.suppliers.find((s) => s.id === supplierId);
  if (!target) throw new Error('Supplier not found');
  const nextName = patch.name !== undefined ? String(patch.name || '').trim() : target.name;
  if (!nextName) throw new Error('Supplier name is required');
  const updated = {
    ...target,
    name: nextName,
    phone: patch.phone !== undefined ? (String(patch.phone || '').trim() || null) : target.phone,
    address: patch.address !== undefined ? (String(patch.address || '').trim() || null) : target.address,
    notes: patch.notes !== undefined ? (String(patch.notes || '').trim() || null) : target.notes,
    dueDate: patch.dueDate !== undefined ? (String(patch.dueDate || '').trim() || null) : target.dueDate,
    updatedAt: new Date().toISOString(),
  };
  await saveBusinessData(uid, storeId, {
    ...state,
    suppliers: state.suppliers.map((s) => (s.id === supplierId ? updated : s)),
  });
  return updated;
}

export async function archiveSupplier(uid, storeId, supplierId) {
  const state = await loadBusinessData(uid, storeId);
  const target = state.suppliers.find((s) => s.id === supplierId);
  if (!target) throw new Error('Supplier not found');
  const now = new Date().toISOString();
  const binItem = {
    id: newBizId('bin'),
    entityType: 'supplier',
    entityId: supplierId,
    name: target.name,
    deletedAt: now,
  };
  await saveBusinessData(uid, storeId, {
    ...state,
    suppliers: state.suppliers.map((s) => (s.id === supplierId ? { ...s, archivedAt: now, updatedAt: now } : s)),
    recycleBin: [binItem, ...state.recycleBin.filter((r) => !(r.entityType === 'supplier' && r.entityId === supplierId))],
  });
  return binItem;
}

export async function addSupplierTransaction(
  uid,
  storeId,
  { supplierId, type, amountPaise, paymentMethod = 'cash', notes = '', occurredAt, dueDate = null, attachmentDataUrl = null }
) {
  const amt = Math.trunc(Number(amountPaise));
  if (!Number.isSafeInteger(amt) || amt <= 0) throw new Error('Amount must be a positive integer');
  if (!['purchase', 'payment', 'advance', 'payable_adjustment'].includes(type)) {
    throw new Error('Invalid supplier transaction type');
  }
  const state = await loadBusinessData(uid, storeId);
  const sup = state.suppliers.find((s) => s.id === supplierId);
  if (!sup) throw new Error('Supplier not found');

  const id = newBizId('suptx');
  const now = new Date().toISOString();
  const tx = {
    id,
    supplierId,
    supplierName: sup.name,
    type,
    amountPaise: amt,
    paymentMethod,
    notes: String(notes || '').trim() || null,
    occurredAt: occurredAt || now,
    dueDate: dueDate || null,
    createdAt: now,
    reversed: false,
  };
  const nextAttachments = { ...(state.attachments || {}) };
  if (attachmentDataUrl) nextAttachments[id] = attachmentDataUrl;

  const nextSuppliers = dueDate
    ? state.suppliers.map((s) => (s.id === supplierId ? { ...s, dueDate, updatedAt: now } : s))
    : state.suppliers;

  // If paid by cash, record corresponding Cash Out entry automatically without double-counting
  let nextCashbook = state.cashbookEntries;
  if ((type === 'payment' || type === 'advance') && paymentMethod === 'cash') {
    nextCashbook = [
      {
        id: newBizId('cb'),
        direction: 'out',
        amountPaise: amt,
        category: 'Supplier Payment',
        partyName: sup.name,
        linkedSupplierTxId: id,
        notes: `Paid supplier ${sup.name}${tx.notes ? ` — ${tx.notes}` : ''}`,
        occurredAt: tx.occurredAt,
        createdAt: now,
      },
      ...nextCashbook,
    ];
  }

  await saveBusinessData(uid, storeId, {
    ...state,
    suppliers: nextSuppliers,
    supplierTransactions: [tx, ...state.supplierTransactions],
    cashbookEntries: nextCashbook,
    attachments: nextAttachments,
  });
  return tx;
}

// ---------------- INVENTORY & PRODUCTS (MODULE H) ----------------

export async function saveProduct(uid, storeId, productInput) {
  const name = String(productInput.name || '').trim();
  if (!name) throw new Error('Product name is required');
  const state = await loadBusinessData(uid, storeId);
  const now = new Date().toISOString();
  const existing = productInput.id ? state.products.find((p) => p.id === productInput.id) : null;

  const qty = Math.max(0, Number(productInput.currentStock ?? existing?.currentStock ?? 0) || 0);
  const threshold = Math.max(0, Number(productInput.lowStockThreshold ?? existing?.lowStockThreshold ?? 5) || 0);
  const purchasePaise = Math.max(0, Math.round(Number(productInput.purchasePricePaise ?? existing?.purchasePricePaise ?? 0) || 0));
  const sellingPaise = Math.max(0, Math.round(Number(productInput.sellingPricePaise ?? existing?.sellingPricePaise ?? 0) || 0));

  const record = {
    id: existing?.id || newBizId('prod'),
    name,
    sku: String(productInput.sku || existing?.sku || '').trim(),
    category: String(productInput.category || existing?.category || 'General').trim(),
    unit: String(productInput.unit || existing?.unit || 'pcs').trim(),
    purchasePricePaise: purchasePaise,
    sellingPricePaise: sellingPaise,
    currentStock: qty,
    lowStockThreshold: threshold,
    description: String(productInput.description || existing?.description || '').trim(),
    archivedAt: null,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  const nextProducts = existing
    ? state.products.map((p) => (p.id === record.id ? record : p))
    : [record, ...state.products];

  await saveBusinessData(uid, storeId, { ...state, products: nextProducts });
  return record;
}

export async function archiveProduct(uid, storeId, productId) {
  const state = await loadBusinessData(uid, storeId);
  const target = state.products.find((p) => p.id === productId);
  if (!target) throw new Error('Product not found');
  const now = new Date().toISOString();
  const binItem = {
    id: newBizId('bin'),
    entityType: 'product',
    entityId: productId,
    name: target.name,
    deletedAt: now,
  };
  await saveBusinessData(uid, storeId, {
    ...state,
    products: state.products.map((p) => (p.id === productId ? { ...p, archivedAt: now, updatedAt: now } : p)),
    recycleBin: [binItem, ...state.recycleBin.filter((r) => !(r.entityType === 'product' && r.entityId === productId))],
  });
  return binItem;
}

export async function recordStockMovement(
  uid,
  storeId,
  { productId, direction, qty, unitCostPaise = 0, supplierName = '', linkedTransactionId = null, notes = '', occurredAt }
) {
  const numQty = Number(qty);
  if (!Number.isFinite(numQty) || numQty <= 0) throw new Error('Quantity must be greater than zero');
  if (direction !== 'in' && direction !== 'out') throw new Error('Invalid stock movement direction');

  const state = await loadBusinessData(uid, storeId);
  const prod = state.products.find((p) => p.id === productId);
  if (!prod) throw new Error('Product not found');

  // Guard against duplicate automatic stock deduction for the same ledger transaction
  if (
    linkedTransactionId &&
    state.inventoryMovements.some((m) => m.linkedTransactionId === linkedTransactionId && m.productId === productId)
  ) {
    return { product: prod, duplicateSkipped: true };
  }

  const nextStock =
    direction === 'in'
      ? Math.round((Number(prod.currentStock || 0) + numQty) * 100) / 100
      : Math.max(0, Math.round((Number(prod.currentStock || 0) - numQty) * 100) / 100);

  const now = new Date().toISOString();
  const movement = {
    id: newBizId('mov'),
    productId,
    productName: prod.name,
    direction,
    qty: numQty,
    unit: prod.unit || 'pcs',
    unitCostPaise: Math.max(0, Math.round(Number(unitCostPaise || 0))),
    supplierName: String(supplierName || '').trim() || null,
    linkedTransactionId: linkedTransactionId || null,
    notes: String(notes || '').trim() || null,
    occurredAt: occurredAt || now,
    createdAt: now,
  };

  const updatedProduct = { ...prod, currentStock: nextStock, updatedAt: now };
  await saveBusinessData(uid, storeId, {
    ...state,
    products: state.products.map((p) => (p.id === productId ? updatedProduct : p)),
    inventoryMovements: [movement, ...state.inventoryMovements],
  });
  return { product: updatedProduct, movement, duplicateSkipped: false };
}

// ---------------- CASHBOOK & RECONCILIATION (MODULE I) ----------------

export async function setOpeningCashBalance(uid, storeId, openingCashPaise) {
  const val = Math.trunc(Number(openingCashPaise));
  if (!Number.isSafeInteger(val) || val < 0) throw new Error('Opening cash balance must be >= 0');
  const state = await loadBusinessData(uid, storeId);
  return saveBusinessData(uid, storeId, { ...state, openingCashPaise: val });
}

export async function addCashbookEntry(
  uid,
  storeId,
  { direction, amountPaise, category, partyName = '', notes = '', occurredAt }
) {
  const amt = Math.trunc(Number(amountPaise));
  if (!Number.isSafeInteger(amt) || amt <= 0) throw new Error('Amount must be positive');
  if (direction !== 'in' && direction !== 'out') throw new Error('Cashbook direction must be in or out');
  const state = await loadBusinessData(uid, storeId);
  const now = new Date().toISOString();
  const entry = {
    id: newBizId('cb'),
    direction,
    amountPaise: amt,
    category: String(category || (direction === 'in' ? 'Other Cash In' : 'Shop Expense')).trim(),
    partyName: String(partyName || '').trim() || null,
    notes: String(notes || '').trim() || null,
    occurredAt: occurredAt || now,
    createdAt: now,
  };
  await saveBusinessData(uid, storeId, {
    ...state,
    cashbookEntries: [entry, ...state.cashbookEntries],
  });
  return entry;
}

/**
 * Reconciles Cashbook strictly using physical CASH movements only.
 * Excludes UPI, Bank, Credit (Udhaar), and reversed/reversal ledger entries cleanly without double counting.
 */
export function computeCashbookSummary({
  transactions = [],
  cashbookEntries = [],
  openingCashPaise = 0,
  startDate = null,
  endDate = null,
} = {}) {
  const txById = new Map(transactions.map((t) => [t.id, t]));
  const items = [];

  for (const tx of transactions) {
    const amt = Number(tx.amountPaise ?? tx.amount_paise ?? 0);
    const isRev = Boolean(tx.isReversal || tx.reversesId || tx.reverses_id);
    const orig = isRev ? txById.get(tx.reversesId || tx.reverses_id) : null;
    const desc = String(orig?.description || tx.description || '');
    const isUpiOrBank = /\[(upi|bank|card)\]/i.test(desc);
    const method = tx.paymentMethod || orig?.paymentMethod;
    if (isUpiOrBank || method === 'upi') continue;

    let direction = null;
    let label = '';
    if (tx.type === 'sale') {
      direction = isRev ? 'out' : 'in';
      label = isRev ? 'Cash Sale Reversal' : 'Cash Sale';
    } else if (tx.type === 'repayment') {
      direction = isRev ? 'out' : 'in';
      label = isRev ? 'Cash Repayment Reversal' : 'Cash Repayment Received';
    } else if (tx.type === 'expense') {
      direction = isRev ? 'in' : 'out';
      label = isRev ? 'Expense Reversal' : 'Cash Expense';
    } else if (/\[Transfer In\]/i.test(desc)) {
      direction = isRev ? 'out' : 'in';
      label = 'Cash Transfer In';
    } else if (/\[Transfer Out\]/i.test(desc)) {
      direction = isRev ? 'in' : 'out';
      label = 'Cash Transfer Out';
    }

    if (!direction) continue; // Udhaar given ('credit') and supplier credit purchases do not change physical cash immediately
    const occurredAt = tx.occurredAt || tx.occurred_at || tx.createdAt;
    const istDate = formatIsoToIstDate(occurredAt);
    items.push({
      id: `tx_${tx.id}`,
      source: 'ledger',
      direction,
      amountPaise: amt,
      category: label,
      partyName: tx.customerName || orig?.customerName || null,
      notes: desc.replace(/\[(?:UPI|Cash|Edited|Purchased|Not Purchased|Transfer In|Transfer Out|Qty:[^\]]+)\]/gi, '').trim(),
      occurredAt,
      istDate,
    });
  }

  for (const cb of cashbookEntries) {
    const istDate = formatIsoToIstDate(cb.occurredAt);
    items.push({
      ...cb,
      source: 'cashbook',
      istDate,
    });
  }

  items.sort((a, b) => String(b.occurredAt || '').localeCompare(String(a.occurredAt || '')));

  let allCashInPaise = 0;
  let allCashOutPaise = 0;
  let periodCashInPaise = 0;
  let periodCashOutPaise = 0;
  const filtered = [];

  for (const item of items) {
    if (item.direction === 'in') allCashInPaise += item.amountPaise;
    else allCashOutPaise += item.amountPaise;

    const inRange =
      (!startDate || item.istDate >= startDate) &&
      (!endDate || item.istDate <= endDate);
    if (inRange) {
      filtered.push(item);
      if (item.direction === 'in') periodCashInPaise += item.amountPaise;
      else periodCashOutPaise += item.amountPaise;
    }
  }

  return {
    openingCashPaise: Number(openingCashPaise || 0),
    currentCashInHandPaise: Number(openingCashPaise || 0) + allCashInPaise - allCashOutPaise,
    periodCashInPaise,
    periodCashOutPaise,
    allCashInPaise,
    allCashOutPaise,
    entries: filtered,
  };
}

// ---------------- STAFF, ATTENDANCE & SALARY (MODULE M) ----------------

export const DEFAULT_ROLE_PERMISSIONS = {
  manager: ['view_dashboard', 'view_customers', 'add_transactions', 'edit_transactions', 'manage_inventory', 'view_reports'],
  cashier: ['view_dashboard', 'view_customers', 'add_transactions'],
  helper: ['view_customers', 'manage_inventory'],
};

export async function saveStaffMember(uid, storeId, staffInput) {
  const name = String(staffInput.name || '').trim();
  if (!name) throw new Error('Staff name is required');
  const state = await loadBusinessData(uid, storeId);
  const now = new Date().toISOString();
  const existing = staffInput.id ? state.staff.find((s) => s.id === staffInput.id) : null;
  const role = staffInput.role || existing?.role || 'cashier';
  const record = {
    id: existing?.id || newBizId('stf'),
    name,
    phone: String(staffInput.phone || existing?.phone || '').trim() || null,
    role,
    active: staffInput.active !== undefined ? Boolean(staffInput.active) : existing?.active ?? true,
    monthlySalaryPaise: Math.max(0, Math.round(Number(staffInput.monthlySalaryPaise ?? existing?.monthlySalaryPaise ?? 0))),
    permissions: Array.isArray(staffInput.permissions)
      ? staffInput.permissions
      : existing?.permissions || DEFAULT_ROLE_PERMISSIONS[role] || ['view_customers'],
    archivedAt: null,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  const nextStaff = existing
    ? state.staff.map((s) => (s.id === record.id ? record : s))
    : [record, ...state.staff];
  await saveBusinessData(uid, storeId, { ...state, staff: nextStaff });
  return record;
}

export async function archiveStaffMember(uid, storeId, staffId) {
  const state = await loadBusinessData(uid, storeId);
  const target = state.staff.find((s) => s.id === staffId);
  if (!target) throw new Error('Staff member not found');
  const now = new Date().toISOString();
  const binItem = {
    id: newBizId('bin'),
    entityType: 'staff',
    entityId: staffId,
    name: target.name,
    deletedAt: now,
  };
  await saveBusinessData(uid, storeId, {
    ...state,
    staff: state.staff.map((s) => (s.id === staffId ? { ...s, archivedAt: now, active: false, updatedAt: now } : s)),
    recycleBin: [binItem, ...state.recycleBin.filter((r) => !(r.entityType === 'staff' && r.entityId === staffId))],
  });
  return binItem;
}

export async function markStaffAttendance(uid, storeId, { staffId, date, status }) {
  if (!['present', 'absent', 'half_day'].includes(status)) throw new Error('Invalid attendance status');
  const state = await loadBusinessData(uid, storeId);
  const member = state.staff.find((s) => s.id === staffId);
  if (!member) throw new Error('Staff member not found');
  const cleanDate = date || formatIsoToIstDate(new Date());
  const now = new Date().toISOString();
  const filtered = state.attendance.filter((a) => !(a.staffId === staffId && a.date === cleanDate));
  const rec = {
    id: `${staffId}:${cleanDate}`,
    staffId,
    staffName: member.name,
    date: cleanDate,
    status,
    updatedAt: now,
  };
  await saveBusinessData(uid, storeId, { ...state, attendance: [rec, ...filtered] });
  return rec;
}

export async function recordSalaryPayment(uid, storeId, { staffId, amountPaise, status = 'paid', paymentDate, notes = '' }) {
  const amt = Math.trunc(Number(amountPaise));
  if (!Number.isSafeInteger(amt) || amt <= 0) throw new Error('Salary amount must be positive');
  const state = await loadBusinessData(uid, storeId);
  const member = state.staff.find((s) => s.id === staffId);
  if (!member) throw new Error('Staff member not found');
  const now = new Date().toISOString();
  const rec = {
    id: newBizId('sal'),
    staffId,
    staffName: member.name,
    amountPaise: amt,
    status: status === 'pending' ? 'pending' : 'paid',
    paymentDate: paymentDate || formatIsoToIstDate(new Date()),
    notes: String(notes || '').trim() || null,
    createdAt: now,
  };
  await saveBusinessData(uid, storeId, {
    ...state,
    salaryRecords: [rec, ...state.salaryRecords],
  });
  return rec;
}

// ---------------- ATTACHMENTS (MODULE B / G) ----------------

export const MAX_ATTACHMENT_DATA_URL_CHARS = 700_000;
const ALLOWED_IMAGE_DATA_URL_RE = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;
const DANGEROUS_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_BACKUP_ENTITIES = 5000;
const MAX_BACKUP_ATTACHMENTS = 200;

export function validateImageDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string' || !ALLOWED_IMAGE_DATA_URL_RE.test(dataUrl)) {
    throw new Error('Only JPG, PNG, or WebP base64 image attachments are supported');
  }
  if (dataUrl.length > MAX_ATTACHMENT_DATA_URL_CHARS) {
    throw new Error('Image attachment exceeds maximum allowed size');
  }
  return dataUrl;
}

export function sanitizePlainValue(value, depth = 0) {
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.slice(0, MAX_BACKUP_ENTITIES).map((item) => sanitizePlainValue(item, depth + 1));
  }
  const clean = {};
  for (const [k, v] of Object.entries(value)) {
    if (DANGEROUS_PROTO_KEYS.has(k)) continue;
    clean[k] = sanitizePlainValue(v, depth + 1);
  }
  return clean;
}

function sanitizeEntityArray(arr) {
  if (!Array.isArray(arr)) return null;
  return arr
    .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
    .slice(0, MAX_BACKUP_ENTITIES)
    .map((item) => sanitizePlainValue(item));
}

function sanitizeAttachmentsMap(rawMap) {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {};
  const clean = {};
  let count = 0;
  for (const [key, val] of Object.entries(rawMap)) {
    if (DANGEROUS_PROTO_KEYS.has(key) || typeof key !== 'string' || key.length > 160) continue;
    try {
      clean[key] = validateImageDataUrl(val);
      count += 1;
      if (count >= MAX_BACKUP_ATTACHMENTS) break;
    } catch {
      // Drop unsafe or non-raster attachments (e.g. SVG XSS payloads)
    }
  }
  return clean;
}

export async function saveAttachment(uid, storeId, entityId, dataUrl) {
  if (!entityId || !dataUrl) return null;
  validateImageDataUrl(dataUrl);
  const state = await loadBusinessData(uid, storeId);
  const attachments = { ...(state.attachments || {}), [entityId]: dataUrl };
  await saveBusinessData(uid, storeId, { ...state, attachments });
  return dataUrl;
}

export async function removeAttachment(uid, storeId, entityId) {
  const state = await loadBusinessData(uid, storeId);
  const attachments = { ...(state.attachments || {}) };
  delete attachments[entityId];
  await saveBusinessData(uid, storeId, { ...state, attachments });
}

// ---------------- RECYCLE BIN, BACKUP & RESTORE (MODULE O) ----------------

export async function restoreFromRecycleBin(uid, storeId, entityType, entityId) {
  const state = await loadBusinessData(uid, storeId);
  const now = new Date().toISOString();
  let next = { ...state };
  if (entityType === 'supplier') {
    next.suppliers = state.suppliers.map((s) => (s.id === entityId ? { ...s, archivedAt: null, updatedAt: now } : s));
  } else if (entityType === 'product') {
    next.products = state.products.map((p) => (p.id === entityId ? { ...p, archivedAt: null, updatedAt: now } : p));
  } else if (entityType === 'staff') {
    next.staff = state.staff.map((s) => (s.id === entityId ? { ...s, archivedAt: null, active: true, updatedAt: now } : s));
  }
  next.recycleBin = state.recycleBin.filter((r) => !(r.entityType === entityType && r.entityId === entityId));
  return saveBusinessData(uid, storeId, next);
}

export async function permanentlyDeleteFromRecycleBin(uid, storeId, entityType, entityId) {
  const state = await loadBusinessData(uid, storeId);
  let next = { ...state };
  if (entityType === 'supplier') {
    next.suppliers = state.suppliers.filter((s) => s.id !== entityId);
  } else if (entityType === 'product') {
    next.products = state.products.filter((p) => p.id !== entityId);
  } else if (entityType === 'staff') {
    next.staff = state.staff.filter((s) => s.id !== entityId);
  }
  next.recycleBin = state.recycleBin.filter((r) => !(r.entityType === entityType && r.entityId === entityId));
  return saveBusinessData(uid, storeId, next);
}

export async function exportBusinessBackup(uid, storeId, ledgerSnapshot = {}) {
  const state = await loadBusinessData(uid, storeId);
  const now = new Date().toISOString();
  await saveBusinessData(uid, storeId, {
    ...state,
    backupMeta: { ...(state.backupMeta || {}), lastBackupAt: now },
  });
  return {
    schemaVersion: 1,
    app: 'Dukaan Saathi',
    exportedAt: now,
    storeId,
    businessModules: state,
    ledger: {
      customers: ledgerSnapshot.customers || [],
      transactions: ledgerSnapshot.transactions || [],
    },
  };
}

export async function importBusinessBackup(uid, storeId, backupJson) {
  if (
    !backupJson ||
    typeof backupJson !== 'object' ||
    Array.isArray(backupJson) ||
    backupJson.schemaVersion !== 1 ||
    !backupJson.businessModules ||
    typeof backupJson.businessModules !== 'object' ||
    Array.isArray(backupJson.businessModules)
  ) {
    throw new Error('Invalid Dukaan Saathi backup file');
  }
  const incoming = sanitizePlainValue(backupJson.businessModules);
  const now = new Date().toISOString();
  const current = await loadBusinessData(uid, storeId);
  const openingCash = Math.max(0, Math.trunc(Number(incoming.openingCashPaise ?? current.openingCashPaise ?? 0) || 0));

  const restored = await saveBusinessData(uid, storeId, {
    ...current,
    openingCashPaise: Number.isSafeInteger(openingCash) ? openingCash : 0,
    suppliers: sanitizeEntityArray(incoming.suppliers) ?? current.suppliers,
    supplierTransactions: sanitizeEntityArray(incoming.supplierTransactions) ?? current.supplierTransactions,
    products: sanitizeEntityArray(incoming.products) ?? current.products,
    inventoryMovements: sanitizeEntityArray(incoming.inventoryMovements) ?? current.inventoryMovements,
    cashbookEntries: sanitizeEntityArray(incoming.cashbookEntries) ?? current.cashbookEntries,
    staff: sanitizeEntityArray(incoming.staff) ?? current.staff,
    attendance: sanitizeEntityArray(incoming.attendance) ?? current.attendance,
    salaryRecords: sanitizeEntityArray(incoming.salaryRecords) ?? current.salaryRecords,
    attachments: incoming.attachments ? sanitizeAttachmentsMap(incoming.attachments) : current.attachments,
    recycleBin: sanitizeEntityArray(incoming.recycleBin) ?? current.recycleBin,
    backupMeta: {
      ...(current.backupMeta || {}),
      lastRestoreAt: now,
    },
  });
  return restored;
}

// ---------------- SECURITY APP LOCK (MODULE P) ----------------

const PIN_PBKDF2_ITERATIONS = 100_000;
const PIN_MAX_ATTEMPTS_STEP1 = 5;
const PIN_LOCKOUT_MS_STEP1 = 30_000;
const PIN_LOCKOUT_MS_STEP2 = 5 * 60_000;

function timingSafeEqualStr(a, b) {
  const sA = String(a || '');
  const sB = String(b || '');
  let diff = sA.length ^ sB.length;
  const maxLen = Math.max(sA.length, sB.length);
  for (let i = 0; i < maxLen; i += 1) {
    const codeA = i < sA.length ? sA.charCodeAt(i) : 0;
    const codeB = i < sB.length ? sB.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0;
}

async function hashPinWithSalt(pin, salt, iterations = PIN_PBKDF2_ITERATIONS) {
  const pinStr = String(pin);
  const saltStr = String(salt);
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(pinStr),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        hash: 'SHA-256',
        salt: enc.encode(`ds_pin_v2:${saltStr}`),
        iterations,
      },
      keyMaterial,
      256
    );
    const hex = Array.from(new Uint8Array(bits))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `pbkdf2$${iterations}$${hex}`;
  }
  // Fallback deterministic digest for non-WebCrypto runtimes
  let acc = `${saltStr}:${pinStr}`;
  for (let round = 0; round < 64; round += 1) {
    let h = 2166136261;
    for (let i = 0; i < acc.length; i += 1) {
      h ^= acc.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    acc = `${(h >>> 0).toString(16)}:${round}:${pinStr}`;
  }
  return `fnv2$${acc}`;
}

async function legacySha256Hash(pin, salt) {
  const input = `${salt}:${String(pin)}`;
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return '';
}

export async function setAppLockPin(uid, storeId, pin) {
  const cleanPin = String(pin || '').trim();
  if (!/^\d{4,6}$/.test(cleanPin)) {
    throw new Error('PIN must be 4 to 6 digits');
  }
  const salt = newBizId('salt');
  const pinHash = await hashPinWithSalt(cleanPin, salt);
  const state = await loadBusinessData(uid, storeId);
  return saveBusinessData(uid, storeId, {
    ...state,
    appLock: { enabled: true, salt, pinHash, failedAttempts: 0, lockedUntil: 0 },
  });
}

export async function verifyAppLockPinDetailed(uid, storeId, pin) {
  const state = await loadBusinessData(uid, storeId);
  if (!state.appLock?.enabled || !state.appLock.pinHash) {
    return { ok: true, lockedUntil: 0, remainingAttempts: PIN_MAX_ATTEMPTS_STEP1 };
  }

  const now = Date.now();
  const lockedUntil = Number(state.appLock.lockedUntil || 0);
  if (lockedUntil > now) {
    return { ok: false, lockedUntil, remainingAttempts: 0 };
  }

  const cleanPin = String(pin || '').trim();
  const storedHash = String(state.appLock.pinHash);
  const isV2 = storedHash.startsWith('pbkdf2$') || storedHash.startsWith('fnv2$');
  const computed = isV2
    ? await hashPinWithSalt(cleanPin, state.appLock.salt)
    : await legacySha256Hash(cleanPin, state.appLock.salt);

  if (computed && timingSafeEqualStr(computed, storedHash)) {
    if (state.appLock.failedAttempts || state.appLock.lockedUntil) {
      await saveBusinessData(uid, storeId, {
        ...state,
        appLock: { ...state.appLock, failedAttempts: 0, lockedUntil: 0 },
      });
    }
    return { ok: true, lockedUntil: 0, remainingAttempts: PIN_MAX_ATTEMPTS_STEP1 };
  }

  const nextFailures = Number(state.appLock.failedAttempts || 0) + 1;
  let nextLockedUntil = 0;
  if (nextFailures >= PIN_MAX_ATTEMPTS_STEP1 * 2) {
    nextLockedUntil = now + PIN_LOCKOUT_MS_STEP2;
  } else if (nextFailures >= PIN_MAX_ATTEMPTS_STEP1) {
    nextLockedUntil = now + PIN_LOCKOUT_MS_STEP1;
  }

  await saveBusinessData(uid, storeId, {
    ...state,
    appLock: {
      ...state.appLock,
      failedAttempts: nextFailures,
      lockedUntil: nextLockedUntil,
    },
  });

  const rem = Math.max(0, PIN_MAX_ATTEMPTS_STEP1 - (nextFailures % PIN_MAX_ATTEMPTS_STEP1 || (nextFailures >= PIN_MAX_ATTEMPTS_STEP1 ? PIN_MAX_ATTEMPTS_STEP1 : 0)));
  return {
    ok: false,
    lockedUntil: nextLockedUntil,
    remainingAttempts: nextLockedUntil ? 0 : rem,
  };
}

export async function verifyAppLockPin(uid, storeId, pin) {
  const res = await verifyAppLockPinDetailed(uid, storeId, pin);
  return res.ok;
}

export async function disableAppLockPin(uid, storeId) {
  const state = await loadBusinessData(uid, storeId);
  return saveBusinessData(uid, storeId, {
    ...state,
    appLock: { enabled: false, salt: '', pinHash: '', failedAttempts: 0, lockedUntil: 0 },
  });
}

export async function getBusinessRemindersState(uid, storeId) {
  const state = await loadBusinessData(uid, storeId);
  return {
    settings: {
      enabled: false,
      intervalDays: 3,
      channel: 'sms',
      updatedAt: null,
      ...(state.reminderSettings || {}),
    },
    logs: state.reminderLogs || [],
    messaging: {
      provider: 'twilio',
      smsConfigured: false,
      whatsappConfigured: false,
      configured: false,
    },
  };
}

export async function updateBusinessRemindersState(uid, storeId, { enabled, intervalDays, channel } = {}) {
  const state = await loadBusinessData(uid, storeId);
  const current = state.reminderSettings || { enabled: false, intervalDays: 3, channel: 'sms' };
  const nextSettings = {
    enabled: enabled !== undefined ? Boolean(enabled) : Boolean(current.enabled),
    intervalDays:
      intervalDays !== undefined
        ? Math.min(90, Math.max(1, Math.round(Number(intervalDays) || 3)))
        : current.intervalDays || 3,
    channel: channel === 'whatsapp' ? 'whatsapp' : current.channel || 'sms',
    updatedAt: new Date().toISOString(),
  };
  await saveBusinessData(uid, storeId, { ...state, reminderSettings: nextSettings });
  return getBusinessRemindersState(uid, storeId);
}

export async function listBusinessInvoices(uid, storeId, { customerId = null } = {}) {
  const state = await loadBusinessData(uid, storeId);
  const all = Array.isArray(state.invoices) ? state.invoices : [];
  return customerId ? all.filter((inv) => inv.customerId === customerId) : all;
}

export async function saveBusinessInvoice(uid, storeId, invoice) {
  const state = await loadBusinessData(uid, storeId);
  const existing = Array.isArray(state.invoices) ? state.invoices : [];
  const nextSeq = existing.length + 1;
  const ym = new Date().toISOString().slice(0, 7).replace('-', '');
  const saved = {
    ...invoice,
    id: invoice.id || newBizId('inv'),
    invoiceNumber: invoice.invoiceNumber || `INV-${ym}-${String(nextSeq).padStart(4, '0')}`,
    createdAt: invoice.createdAt || new Date().toISOString(),
  };
  await saveBusinessData(uid, storeId, {
    ...state,
    shopGstin: invoice.shopGstin !== undefined ? invoice.shopGstin || '' : state.shopGstin || '',
    invoices: [saved, ...existing].slice(0, 200),
  });
  return saved;
}

export async function upsertBusinessPurchaseSupplier(uid, storeId, { name, phone = null, gstin = null, address = null }) {
  const state = await loadBusinessData(uid, storeId);
  const list = Array.isArray(state.purchaseSuppliers) ? state.purchaseSuppliers : [];
  const cleanName = String(name || '').trim();
  const norm = cleanName.toLowerCase().replace(/\s+/g, ' ');
  const existing = list.find((s) => s.normalizedName === norm);
  const now = new Date().toISOString();
  const supplier = existing
    ? {
        ...existing,
        name: cleanName,
        phone: phone || existing.phone || null,
        gstin: gstin || existing.gstin || null,
        address: address || existing.address || null,
        updatedAt: now,
      }
    : {
        id: newBizId('psup'),
        name: cleanName,
        normalizedName: norm,
        phone: phone || null,
        gstin: gstin || null,
        address: address || null,
        createdAt: now,
        updatedAt: now,
      };
  const nextList = existing
    ? list.map((s) => (s.id === existing.id ? supplier : s))
    : [supplier, ...list];
  await saveBusinessData(uid, storeId, { ...state, purchaseSuppliers: nextList });
  return supplier;
}

export async function listBusinessPurchaseSuppliers(uid, storeId) {
  const state = await loadBusinessData(uid, storeId);
  const suppliers = Array.isArray(state.purchaseSuppliers) ? state.purchaseSuppliers : [];
  const receipts = Array.isArray(state.purchaseReceipts) ? state.purchaseReceipts : [];
  return suppliers.map((s) => {
    const verified = receipts.filter((r) => r.supplierId === s.id && r.verificationStatus === 'verified');
    return {
      ...s,
      billCount: verified.length,
      totalSpendPaise: verified.reduce((acc, r) => acc + Number(r.grandTotalPaise || 0), 0),
      lastBillDate: verified[0]?.billDate || null,
    };
  });
}

export async function saveBusinessPurchaseReceipt(uid, storeId, receipt) {
  const state = await loadBusinessData(uid, storeId);
  const existing = Array.isArray(state.purchaseReceipts) ? state.purchaseReceipts : [];
  if (receipt.idempotencyKey) {
    const replay = existing.find((r) => r.idempotencyKey === receipt.idempotencyKey);
    if (replay) return { receipt: replay, created: false };
  }
  const supplier = await upsertBusinessPurchaseSupplier(uid, storeId, {
    name: receipt.supplierName,
    phone: receipt.supplierPhone || null,
    gstin: receipt.supplierGstin || null,
  });
  const freshState = await loadBusinessData(uid, storeId);
  const catList = Array.isArray(freshState.purchaseCatalogue) ? [...freshState.purchaseCatalogue] : [];
  const billDate = receipt.billDate || new Date().toISOString().slice(0, 10);

  if (receipt.verificationStatus === 'verified') {
    for (const it of receipt.items || []) {
      const norm = String(it.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (!norm) continue;
      const idx = catList.findIndex((c) => c.normalizedName === norm);
      const entry = {
        ratePaise: it.ratePaise,
        qty: it.qty,
        unit: it.unit || 'pcs',
        category: it.category || 'General Purchase',
        hsn: it.hsn || '',
        supplierId: supplier.id,
        supplierName: supplier.name,
        billDate,
      };
      if (idx >= 0) {
        const cur = catList[idx];
        catList[idx] = {
          ...cur,
          itemName: it.name,
          unit: it.unit || cur.unit,
          category: it.category || cur.category || 'General Purchase',
          hsn: it.hsn || cur.hsn || '',
          lastRatePaise: it.ratePaise,
          minRatePaise: Math.min(cur.minRatePaise, it.ratePaise),
          maxRatePaise: Math.max(cur.maxRatePaise, it.ratePaise),
          totalQty: Number(cur.totalQty || 0) + Number(it.qty || 0),
          purchaseCount: Number(cur.purchaseCount || 0) + 1,
          lastSupplierId: supplier.id,
          lastSupplierName: supplier.name,
          lastPurchasedAt: billDate,
          priceHistory: [entry, ...(cur.priceHistory || [])].slice(0, 30),
        };
      } else {
        catList.unshift({
          id: newBizId('pcat'),
          normalizedName: norm,
          itemName: it.name,
          unit: it.unit || 'pcs',
          category: it.category || 'General Purchase',
          hsn: it.hsn || '',
          lastRatePaise: it.ratePaise,
          minRatePaise: it.ratePaise,
          maxRatePaise: it.ratePaise,
          totalQty: Number(it.qty || 0),
          purchaseCount: 1,
          lastSupplierId: supplier.id,
          lastSupplierName: supplier.name,
          lastPurchasedAt: billDate,
          priceHistory: [entry],
        });
      }
    }
  }

  const saved = {
    ...receipt,
    id: receipt.id || newBizId('prec'),
    supplierId: supplier.id,
    supplierName: supplier.name,
    billDate,
    hasOriginalFile: Boolean(receipt.originalDataUrl),
    createdAt: new Date().toISOString(),
  };
  await saveBusinessData(uid, storeId, {
    ...freshState,
    purchaseReceipts: [saved, ...(freshState.purchaseReceipts || [])].slice(0, 300),
    purchaseCatalogue: catList.slice(0, 300),
  });
  return { receipt: saved, created: true };
}

export async function listBusinessPurchaseReceipts(uid, storeId, filters = {}) {
  const state = await loadBusinessData(uid, storeId);
  let list = Array.isArray(state.purchaseReceipts) ? state.purchaseReceipts : [];
  if (filters.supplierId) list = list.filter((r) => r.supplierId === filters.supplierId);
  if (filters.paymentStatus) list = list.filter((r) => r.paymentStatus === filters.paymentStatus);
  if (filters.verificationStatus) list = list.filter((r) => r.verificationStatus === filters.verificationStatus);
  if (filters.startDate) list = list.filter((r) => r.billDate >= filters.startDate);
  if (filters.endDate) list = list.filter((r) => r.billDate <= filters.endDate);
  if (filters.search) {
    const q = filters.search.trim().toLowerCase();
    list = list.filter(
      (r) =>
        (r.supplierName || '').toLowerCase().includes(q) ||
        (r.billNumber || '').toLowerCase().includes(q)
    );
  }
  return list;
}

export async function listBusinessPurchaseCatalogue(uid, storeId, { search = '' } = {}) {
  const state = await loadBusinessData(uid, storeId);
  const cat = Array.isArray(state.purchaseCatalogue) ? state.purchaseCatalogue : [];
  if (!search.trim()) return cat;
  const q = search.trim().toLowerCase();
  return cat.filter((c) => (c.itemName || '').toLowerCase().includes(q));
}

export async function computeBusinessPurchaseAnalytics(uid, storeId, { startDate = '', endDate = '', language = 'en' } = {}) {
  const receipts = (await listBusinessPurchaseReceipts(uid, storeId, { startDate, endDate }))
    .filter((r) => r.verificationStatus === 'verified');
  if (receipts.length === 0) {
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
  const supMap = new Map();
  const itMap = new Map();
  for (const r of receipts) {
    const tot = Number(r.grandTotalPaise || 0);
    totalSpendPaise += tot;
    const sKey = r.supplierId || r.supplierName;
    const prevS = supMap.get(sKey) || { supplierId: r.supplierId, supplierName: r.supplierName, billCount: 0, totalSpendPaise: 0 };
    prevS.billCount += 1;
    prevS.totalSpendPaise += tot;
    supMap.set(sKey, prevS);
    for (const it of r.items || []) {
      const iKey = String(it.name || '').toLowerCase();
      const prevI = itMap.get(iKey) || { itemName: it.name, unit: it.unit || 'pcs', purchaseCount: 0, totalQty: 0, totalSpendPaise: 0, lastRatePaise: it.ratePaise || 0, history: [] };
      prevI.purchaseCount += 1;
      prevI.totalQty += Number(it.qty || 0);
      prevI.totalSpendPaise += Number(it.lineTotalPaise || 0);
      prevI.history.push({ billDate: r.billDate, supplierName: r.supplierName, ratePaise: it.ratePaise || 0, qty: it.qty || 0 });
      itMap.set(iKey, prevI);
    }
  }
  const topSuppliers = Array.from(supMap.values()).sort((a, b) => b.totalSpendPaise - a.totalSpendPaise);
  const frequentItems = Array.from(itMap.values()).sort((a, b) => b.purchaseCount - a.purchaseCount);
  const averageBillPaise = Math.round(totalSpendPaise / receipts.length);
  return {
    insufficientData: false,
    receiptCount: receipts.length,
    totalSpendPaise,
    averageBillPaise,
    topSuppliers,
    frequentItems,
    receipts: receipts.map((r) => ({
      id: r.id,
      billDate: r.billDate,
      grandTotalPaise: Number(r.grandTotalPaise || 0),
      supplierName: r.supplierName,
      itemCount: Array.isArray(r.items) ? r.items.length : 0,
    })),
    summary:
      language === 'hi'
        ? `Kul ${receipts.length} verified bills par ₹${(totalSpendPaise / 100).toFixed(2)} kharch hue (Top supplier: ${topSuppliers[0]?.supplierName || '—'}).`
        : `Across ${receipts.length} verified bill(s), total spend is ₹${(totalSpendPaise / 100).toFixed(2)} (Top supplier: ${topSuppliers[0]?.supplierName || '—'}).`,
  };
}
