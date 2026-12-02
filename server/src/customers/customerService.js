import crypto from 'node:crypto';
import * as fsRepos from '../database/firestoreRepos.js';
import { AppError } from '../middleware/errorHandler.js';

export function normalizeCustomerName(name) {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

const CUSTOMER_BALANCE_SQL = `
  COALESCE(SUM(
    CASE
      WHEN t.type = 'credit' AND t.reverses_id IS NULL THEN t.amount_paise
      WHEN t.type = 'credit' AND t.reverses_id IS NOT NULL THEN -t.amount_paise
      WHEN t.type = 'repayment' AND t.reverses_id IS NULL THEN -t.amount_paise
      WHEN t.type = 'repayment' AND t.reverses_id IS NOT NULL THEN t.amount_paise
      ELSE 0
    END
  ), 0)
`;

export function createCustomer(db, storeId, { name, phone = null }) {
  if (db?.isFirestore) return fsRepos.createCustomer(db.firestore, storeId, { name, phone });
  const trimmedName = name.trim();
  const normalizedName = normalizeCustomerName(trimmedName);
  const cleanedPhone = phone?.trim() || null;

  const existing = db
    .prepare(
      'SELECT id FROM customers WHERE store_id = ? AND normalized_name = ? AND archived_at IS NULL'
    )
    .get(storeId, normalizedName);

  if (existing) {
    throw new AppError(
      409,
      'duplicate_customer',
      `An active customer named "${trimmedName}" already exists`
    );
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO customers (
      id, store_id, name, normalized_name, phone, archived_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`
  ).run(id, storeId, trimmedName, normalizedName, cleanedPhone, now, now);

  return getCustomerById(db, storeId, id);
}

export function listCustomers(
  db,
  storeId,
  { search = '', includeArchived = false, page = undefined, limit = 50, offset = 0 } = {}
) {
  if (db?.isFirestore) {
    return fsRepos.listCustomers(db.firestore, storeId, {
      search,
      includeArchived,
      page,
      limit,
      offset,
    });
  }
  const effectiveOffset = page !== undefined ? (page - 1) * limit : offset;
  const effectivePage = page !== undefined ? page : Math.floor(offset / limit) + 1;

  const conditions = ['c.store_id = ?'];
  const params = [storeId];

  if (!includeArchived) {
    conditions.push('c.archived_at IS NULL');
  }

  if (search && search.trim()) {
    const normalizedSearch = normalizeCustomerName(search);
    const rawSearch = search.trim();
    conditions.push("(c.normalized_name LIKE ? OR COALESCE(c.phone, '') LIKE ?)");
    params.push(`%${normalizedSearch}%`, `%${rawSearch}%`);
  }

  const whereClause = conditions.join(' AND ');

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS total FROM customers c WHERE ${whereClause}`)
    .get(...params);

  const total = Number(totalRow?.total || 0);

  const rows = db
    .prepare(
      `SELECT
        c.id,
        c.store_id,
        c.name,
        c.normalized_name,
        c.phone,
        c.archived_at,
        c.created_at,
        c.updated_at,
        ${CUSTOMER_BALANCE_SQL} AS balance_paise,
        MAX(t.occurred_at) AS last_transaction_at
      FROM customers c
      LEFT JOIN transactions t ON t.customer_id = c.id AND t.store_id = c.store_id
      WHERE ${whereClause}
      GROUP BY c.id
      ORDER BY (c.archived_at IS NOT NULL) ASC, c.normalized_name ASC
      LIMIT ? OFFSET ?`
    )
    .all(...params, limit, effectiveOffset);

  return {
    customers: rows.map(mapCustomerRow),
    pagination: {
      page: effectivePage,
      limit,
      offset: effectiveOffset,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export function getCustomerById(db, storeId, customerId) {
  if (db?.isFirestore) return fsRepos.getCustomerById(db.firestore, storeId, customerId);
  const row = db
    .prepare(
      `SELECT
        c.id,
        c.store_id,
        c.name,
        c.normalized_name,
        c.phone,
        c.archived_at,
        c.created_at,
        c.updated_at,
        ${CUSTOMER_BALANCE_SQL} AS balance_paise,
        MAX(t.occurred_at) AS last_transaction_at
      FROM customers c
      LEFT JOIN transactions t ON t.customer_id = c.id AND t.store_id = c.store_id
      WHERE c.store_id = ? AND c.id = ?
      GROUP BY c.id`
    )
    .get(storeId, customerId);

  if (!row) {
    throw new AppError(404, 'customer_not_found', 'Customer not found');
  }

  return mapCustomerRow(row);
}

export function updateCustomer(db, storeId, customerId, { name, phone }) {
  if (db?.isFirestore) {
    return fsRepos.updateCustomer(db.firestore, storeId, customerId, { name, phone });
  }
  const current = getCustomerById(db, storeId, customerId);

  const nextName = name !== undefined ? name.trim() : current.name;
  const nextNormalized = normalizeCustomerName(nextName);
  const nextPhone = phone !== undefined ? phone?.trim() || null : current.phone;

  if (!current.archivedAt && nextNormalized !== current.normalizedName) {
    const duplicate = db
      .prepare(
        'SELECT id FROM customers WHERE store_id = ? AND normalized_name = ? AND id != ? AND archived_at IS NULL'
      )
      .get(storeId, nextNormalized, customerId);

    if (duplicate) {
      throw new AppError(
        409,
        'duplicate_customer',
        `Another active customer named "${nextName}" already exists`
      );
    }
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE customers
     SET name = ?, normalized_name = ?, phone = ?, updated_at = ?
     WHERE store_id = ? AND id = ?`
  ).run(nextName, nextNormalized, nextPhone, now, storeId, customerId);

  return getCustomerById(db, storeId, customerId);
}

export function archiveCustomer(db, storeId, customerId) {
  if (db?.isFirestore) return fsRepos.archiveCustomer(db.firestore, storeId, customerId);
  const current = getCustomerById(db, storeId, customerId);
  if (current.archivedAt) {
    return current;
  }

  const now = new Date().toISOString();
  db.prepare(
    'UPDATE customers SET archived_at = ?, updated_at = ? WHERE store_id = ? AND id = ?'
  ).run(now, now, storeId, customerId);

  return getCustomerById(db, storeId, customerId);
}

/**
 * Safely restores an archived customer without touching ledger history.
 * Rejects restoration with 409 if another active customer already uses the same normalized name.
 */
export function restoreCustomer(db, storeId, customerId) {
  if (db?.isFirestore) return fsRepos.restoreCustomer(db.firestore, storeId, customerId);
  const current = getCustomerById(db, storeId, customerId);
  if (!current.archivedAt) {
    return current;
  }

  const duplicate = db
    .prepare(
      'SELECT id FROM customers WHERE store_id = ? AND normalized_name = ? AND id != ? AND archived_at IS NULL'
    )
    .get(storeId, current.normalizedName, customerId);

  if (duplicate) {
    throw new AppError(
      409,
      'duplicate_customer',
      `Cannot restore: another active customer named "${current.name}" already exists`
    );
  }

  const now = new Date().toISOString();
  db.prepare(
    'UPDATE customers SET archived_at = NULL, updated_at = ? WHERE store_id = ? AND id = ?'
  ).run(now, storeId, customerId);

  return getCustomerById(db, storeId, customerId);
}

function mapCustomerRow(row) {
  return {
    id: row.id,
    storeId: row.store_id,
    name: row.name,
    normalizedName: row.normalized_name,
    phone: row.phone,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    balancePaise: Number(row.balance_paise || 0),
    lastTransactionAt: row.last_transaction_at || null,
  };
}
