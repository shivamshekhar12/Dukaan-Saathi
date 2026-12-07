import crypto from 'node:crypto';
import { withTransaction } from '../database/db.js';
import * as fsRepos from '../database/firestoreRepos.js';
import { AppError } from '../middleware/errorHandler.js';
import { MAX_AMOUNT_PAISE, TRANSACTION_TYPES } from '../validators/transaction.schema.js';

const ISO_TIMESTAMP_RE =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i;

function toSafeIsoTimestamp(input, fallbackIso) {
  if (input === null || input === undefined || input === '') return fallbackIso;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!ISO_TIMESTAMP_RE.test(trimmed)) {
      throw new AppError(400, 'invalid_timestamp', 'Invalid occurredAt timestamp');
    }
    const dt = new Date(trimmed);
    if (Number.isNaN(dt.getTime())) {
      throw new AppError(400, 'invalid_timestamp', 'Invalid occurredAt timestamp');
    }
    return dt.toISOString();
  }
  if (input instanceof Date && !Number.isNaN(input.getTime())) {
    return input.toISOString();
  }
  throw new AppError(400, 'invalid_timestamp', 'Invalid occurredAt timestamp');
}

/**
 * Inserts an immutable ledger transaction within a DB transaction.
 * Supports server-side idempotency per store via (store_id, idempotency_key).
 */
export function createTransaction(
  db,
  storeId,
  {
    type,
    customerId = null,
    amountPaise,
    description = null,
    paymentMethod = null,
    occurredAt = null,
    idempotencyKey = null,
  }
) {
  if (!TRANSACTION_TYPES.includes(type)) {
    throw new AppError(400, 'invalid_transaction_type', 'Invalid transaction type');
  }

  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0 || amountPaise > MAX_AMOUNT_PAISE) {
    throw new AppError(
      400,
      'invalid_amount',
      `amountPaise must be a positive integer up to ${MAX_AMOUNT_PAISE}`
    );
  }

  if (db?.isFirestore) {
    return fsRepos.createTransaction(db.firestore, storeId, {
      type,
      customerId,
      amountPaise,
      description,
      paymentMethod,
      occurredAt,
      idempotencyKey,
    });
  }

  const needsCustomer = type === 'credit' || type === 'repayment';
  if (needsCustomer && !customerId) {
    throw new AppError(400, 'customer_required', `customerId is required for ${type}`);
  }
  if (!needsCustomer && customerId) {
    throw new AppError(400, 'customer_not_allowed', `customerId is not allowed for ${type}`);
  }

  const normalizedKey = idempotencyKey?.trim() || null;

  return withTransaction(db, () => {
    if (normalizedKey) {
      const existing = db
        .prepare('SELECT id FROM transactions WHERE store_id = ? AND idempotency_key = ?')
        .get(storeId, normalizedKey);
      if (existing) {
        return {
          transaction: getTransactionById(db, storeId, existing.id),
          created: false,
        };
      }
    }

    if (customerId) {
      const customer = db
        .prepare('SELECT id, archived_at FROM customers WHERE id = ? AND store_id = ?')
        .get(customerId, storeId);

      if (!customer) {
        throw new AppError(404, 'customer_not_found', 'Customer not found in this store');
      }

      if (customer.archived_at) {
        throw new AppError(
          400,
          'customer_archived',
          'Cannot record transactions for an archived customer'
        );
      }
    }

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const effectiveOccurredAt = toSafeIsoTimestamp(occurredAt, createdAt);
    const storedDescription = formatDescriptionWithPaymentMethod(description, paymentMethod);

    db.prepare(
      `INSERT INTO transactions (
        id, store_id, customer_id, type, amount_paise, description,
        occurred_at, created_at, reverses_id, idempotency_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
    ).run(
      id,
      storeId,
      customerId || null,
      type,
      amountPaise,
      storedDescription,
      effectiveOccurredAt,
      createdAt,
      normalizedKey
    );

    return {
      transaction: getTransactionById(db, storeId, id),
      created: true,
    };
  });
}

/**
 * Reverses a saved transaction by creating a linked counter-entry in the same store.
 * Only one direct reversal is allowed per original entry.
 */
export function reverseTransaction(
  db,
  storeId,
  transactionId,
  { description = null, occurredAt = null, idempotencyKey = null } = {}
) {
  if (db?.isFirestore) {
    return fsRepos.reverseTransaction(db.firestore, storeId, transactionId, {
      description,
      occurredAt,
      idempotencyKey,
    });
  }
  const normalizedKey = idempotencyKey?.trim() || null;

  return withTransaction(db, () => {
    if (normalizedKey) {
      const existingByKey = db
        .prepare('SELECT id FROM transactions WHERE store_id = ? AND idempotency_key = ?')
        .get(storeId, normalizedKey);
      if (existingByKey) {
        return {
          transaction: getTransactionById(db, storeId, existingByKey.id),
          created: false,
        };
      }
    }

    const original = db
      .prepare('SELECT * FROM transactions WHERE id = ? AND store_id = ?')
      .get(transactionId, storeId);

    if (!original) {
      throw new AppError(404, 'transaction_not_found', 'Transaction not found');
    }

    if (original.reverses_id !== null) {
      throw new AppError(
        400,
        'cannot_reverse_reversal',
        'Cannot reverse a reversal entry'
      );
    }

    const existingReversal = db
      .prepare('SELECT id FROM transactions WHERE reverses_id = ?')
      .get(original.id);

    if (existingReversal) {
      throw new AppError(
        409,
        'already_reversed',
        'This transaction has already been reversed'
      );
    }

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const effectiveOccurredAt = toSafeIsoTimestamp(occurredAt, createdAt);
    const desc = description?.trim() || `Reversal of ${original.id}`;

    db.prepare(
      `INSERT INTO transactions (
        id, store_id, customer_id, type, amount_paise, description,
        occurred_at, created_at, reverses_id, idempotency_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      storeId,
      original.customer_id,
      original.type,
      original.amount_paise,
      desc,
      effectiveOccurredAt,
      createdAt,
      original.id,
      normalizedKey
    );

    return {
      transaction: getTransactionById(db, storeId, id),
      created: true,
    };
  });
}

/**
 * Atomically edits an immutable ledger entry via a linked reversal (preserving
 * the original entry's occurred_at so historical IST summaries net accurately)
 * plus a validated replacement entry inside a single SQLite transaction.
 */
export function editTransaction(
  db,
  storeId,
  transactionId,
  {
    type,
    customerId = null,
    amountPaise,
    description = null,
    paymentMethod = null,
    occurredAt = null,
    idempotencyKey = null,
  }
) {
  if (db?.isFirestore) {
    throw new AppError(503, 'edit_sqlite_required', 'Server transaction edit requires SQLite');
  }
  if (!TRANSACTION_TYPES.includes(type)) {
    throw new AppError(400, 'invalid_transaction_type', 'Invalid transaction type');
  }
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0 || amountPaise > MAX_AMOUNT_PAISE) {
    throw new AppError(
      400,
      'invalid_amount',
      `amountPaise must be a positive integer up to ${MAX_AMOUNT_PAISE}`
    );
  }
  const needsCustomer = type === 'credit' || type === 'repayment';
  if (needsCustomer && !customerId) {
    throw new AppError(400, 'customer_required', `customerId is required for ${type}`);
  }
  if (!needsCustomer && customerId) {
    throw new AppError(400, 'customer_not_allowed', `customerId is not allowed for ${type}`);
  }

  const normalizedKey = idempotencyKey?.trim() || crypto.randomUUID();
  const revKey = `${normalizedKey}:rev`;
  const newKey = `${normalizedKey}:new`;

  return withTransaction(db, () => {
    const existing = db
      .prepare('SELECT id FROM transactions WHERE store_id = ? AND idempotency_key = ?')
      .get(storeId, newKey);
    if (existing) {
      return {
        transaction: getTransactionById(db, storeId, existing.id),
        created: false,
      };
    }

    const original = db
      .prepare('SELECT * FROM transactions WHERE id = ? AND store_id = ?')
      .get(transactionId, storeId);

    if (!original) {
      throw new AppError(404, 'transaction_not_found', 'Transaction not found');
    }
    if (original.reverses_id !== null) {
      throw new AppError(400, 'cannot_reverse_reversal', 'Cannot edit a reversal entry');
    }

    const existingReversal = db
      .prepare('SELECT id FROM transactions WHERE reverses_id = ?')
      .get(original.id);
    if (existingReversal) {
      throw new AppError(409, 'already_reversed', 'Transaction has already been reversed or edited');
    }

    if (customerId) {
      const customer = db
        .prepare('SELECT id, archived_at FROM customers WHERE id = ? AND store_id = ?')
        .get(customerId, storeId);
      if (!customer) {
        throw new AppError(404, 'customer_not_found', 'Customer not found in this store');
      }
      if (customer.archived_at) {
        throw new AppError(
          400,
          'customer_archived',
          'Cannot record transactions for an archived customer'
        );
      }
    }

    const now = new Date().toISOString();
    const revId = crypto.randomUUID();
    const newId = crypto.randomUUID();

    db.prepare(
      `INSERT INTO transactions (
        id, store_id, customer_id, type, amount_paise, description,
        occurred_at, created_at, reverses_id, idempotency_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      revId,
      storeId,
      original.customer_id,
      original.type,
      original.amount_paise,
      `[Edited] Reversed original entry (${original.id})`,
      original.occurred_at,
      now,
      original.id,
      revKey
    );

    const rawDesc = String(description ?? '').trim();
    const taggedEdited = /^\[Edited\]/i.test(rawDesc)
      ? rawDesc
      : `[Edited] ${rawDesc || 'Corrected Entry'}`;
    const storedDescription = formatDescriptionWithPaymentMethod(taggedEdited, paymentMethod);
    const effectiveOccurredAt = toSafeIsoTimestamp(occurredAt, original.occurred_at);

    db.prepare(
      `INSERT INTO transactions (
        id, store_id, customer_id, type, amount_paise, description,
        occurred_at, created_at, reverses_id, idempotency_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
    ).run(
      newId,
      storeId,
      customerId || null,
      type,
      amountPaise,
      storedDescription,
      effectiveOccurredAt,
      now,
      newKey
    );

    return {
      transaction: getTransactionById(db, storeId, newId),
      created: true,
    };
  });
}

export function getTransactionById(db, storeId, transactionId) {
  if (db?.isFirestore) return fsRepos.getTransactionById(db.firestore, storeId, transactionId);
  const row = db
    .prepare(
      `SELECT
        t.*,
        c.name AS customer_name,
        EXISTS(
          SELECT 1 FROM transactions rev WHERE rev.reverses_id = t.id
        ) AS is_reversed
      FROM transactions t
      LEFT JOIN customers c ON c.id = t.customer_id AND c.store_id = t.store_id
      WHERE t.store_id = ? AND t.id = ?`
    )
    .get(storeId, transactionId);

  if (!row) {
    throw new AppError(404, 'transaction_not_found', 'Transaction not found');
  }

  return mapTransactionRow(row);
}

export function listTransactions(
  db,
  storeId,
  { customerId, type, page = undefined, limit = 50, offset = 0 } = {}
) {
  if (db?.isFirestore) {
    return fsRepos.listTransactions(db.firestore, storeId, {
      customerId,
      type,
      page,
      limit,
      offset,
    });
  }
  const effectiveOffset = page !== undefined ? (page - 1) * limit : offset;
  const effectivePage = page !== undefined ? page : Math.floor(offset / limit) + 1;

  const conditions = ['t.store_id = ?'];
  const params = [storeId];

  if (customerId) {
    const customer = db
      .prepare('SELECT id FROM customers WHERE id = ? AND store_id = ?')
      .get(customerId, storeId);
    if (!customer) {
      throw new AppError(404, 'customer_not_found', 'Customer not found in this store');
    }
    conditions.push('t.customer_id = ?');
    params.push(customerId);
  }

  if (type) {
    conditions.push('t.type = ?');
    params.push(type);
  }

  const whereClause = conditions.join(' AND ');

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS total FROM transactions t WHERE ${whereClause}`)
    .get(...params);

  const total = Number(totalRow?.total || 0);

  const rows = db
    .prepare(
      `SELECT
        t.*,
        c.name AS customer_name,
        EXISTS(
          SELECT 1 FROM transactions rev WHERE rev.reverses_id = t.id
        ) AS is_reversed
      FROM transactions t
      LEFT JOIN customers c ON c.id = t.customer_id AND c.store_id = t.store_id
      WHERE ${whereClause}
      ORDER BY t.occurred_at DESC, t.created_at DESC, t.rowid DESC
      LIMIT ? OFFSET ?`
    )
    .all(...params, limit, effectiveOffset);

  return {
    transactions: rows.map(mapTransactionRow),
    pagination: {
      page: effectivePage,
      limit,
      offset: effectiveOffset,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

/**
 * Computes authoritative customer balance from immutable transactions:
 * sum(credit amounts) - sum(repayment amounts), with reversals applying opposite effect.
 */
export function getCustomerBalance(db, storeId, customerId) {
  if (db?.isFirestore) return fsRepos.getCustomerBalance(db.firestore, storeId, customerId);
  const customer = db
    .prepare('SELECT id FROM customers WHERE id = ? AND store_id = ?')
    .get(customerId, storeId);

  if (!customer) {
    throw new AppError(404, 'customer_not_found', 'Customer not found');
  }

  const row = db
    .prepare(
      `SELECT
        COALESCE(SUM(
          CASE
            WHEN type = 'credit' AND reverses_id IS NULL THEN amount_paise
            WHEN type = 'credit' AND reverses_id IS NOT NULL THEN -amount_paise
            ELSE 0
          END
        ), 0) AS total_credit_paise,
        COALESCE(SUM(
          CASE
            WHEN type = 'repayment' AND reverses_id IS NULL THEN amount_paise
            WHEN type = 'repayment' AND reverses_id IS NOT NULL THEN -amount_paise
            ELSE 0
          END
        ), 0) AS total_repayment_paise,
        COALESCE(SUM(
          CASE
            WHEN type = 'credit' AND reverses_id IS NULL THEN amount_paise
            WHEN type = 'credit' AND reverses_id IS NOT NULL THEN -amount_paise
            WHEN type = 'repayment' AND reverses_id IS NULL THEN -amount_paise
            WHEN type = 'repayment' AND reverses_id IS NOT NULL THEN amount_paise
            ELSE 0
          END
        ), 0) AS balance_paise,
        COUNT(*) AS transaction_count
      FROM transactions
      WHERE store_id = ? AND customer_id = ?`
    )
    .get(storeId, customerId);

  return {
    customerId,
    balancePaise: Number(row?.balance_paise || 0),
    totalCreditPaise: Number(row?.total_credit_paise || 0),
    totalRepaymentPaise: Number(row?.total_repayment_paise || 0),
    transactionCount: Number(row?.transaction_count || 0),
  };
}

function formatDescriptionWithPaymentMethod(description, paymentMethod) {
  const clean = description?.trim() || '';
  if (!paymentMethod) return clean || null;
  const tag = paymentMethod === 'upi' ? '[UPI]' : '[Cash]';
  if (/^\[(upi|cash)\]/i.test(clean)) {
    return clean;
  }
  return clean ? `${tag} ${clean}` : tag;
}

function extractPaymentMethod(type, description) {
  const desc = description || '';
  if (/\[upi\]/i.test(desc)) return 'upi';
  if (/\[cash\]/i.test(desc)) return 'cash';
  if (type === 'sale') return 'cash';
  return null;
}

function mapTransactionRow(row) {
  return {
    id: row.id,
    storeId: row.store_id,
    customerId: row.customer_id,
    customerName: row.customer_name || null,
    type: row.type,
    amountPaise: Number(row.amount_paise),
    description: row.description || null,
    paymentMethod: extractPaymentMethod(row.type, row.description),
    occurredAt: row.occurred_at,
    createdAt: row.created_at,
    reversesId: row.reverses_id || null,
    isReversal: row.reverses_id !== null,
    isReversed: row.is_reversed === 1,
    idempotencyKey: row.idempotency_key || null,
  };
}
