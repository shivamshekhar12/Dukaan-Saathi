import * as fsRepos from '../database/firestoreRepos.js';

const FORMULA_LEADING_PATTERN = /^[\s]*[=+\-@\t\r]/;

/**
 * Escapes a single CSV cell against both RFC 4180 delimiters/quotes and
 * spreadsheet formula injection (=, +, -, @, tab, CR).
 */
export function escapeCsvCell(value) {
  if (value === null || value === undefined) {
    return '';
  }

  let str = String(value);
  if (FORMULA_LEADING_PATTERN.test(str)) {
    str = `'${str}`;
  }

  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

function formatPaiseAsRupeesPlain(paise) {
  const whole = Math.floor(paise / 100);
  const rem = paise % 100;
  return `${whole}.${String(rem).padStart(2, '0')}`;
}

/**
 * Exports all immutable transactions belonging strictly to storeId as RFC 4180 CSV.
 */
export function exportStoreTransactionsCsv(db, storeId) {
  if (db?.isFirestore) return fsRepos.exportStoreTransactionsCsv(db.firestore, storeId);
  const rows = db
    .prepare(
      `SELECT
        t.id,
        t.occurred_at,
        t.created_at,
        t.type,
        c.name AS customer_name,
        t.amount_paise,
        t.description,
        t.reverses_id
      FROM transactions t
      LEFT JOIN customers c ON c.id = t.customer_id AND c.store_id = t.store_id
      WHERE t.store_id = ?
      ORDER BY t.occurred_at DESC, t.created_at DESC, t.rowid DESC`
    )
    .all(storeId);

  const header = [
    'id',
    'occurred_at',
    'created_at',
    'type',
    'customer_name',
    'amount_paise',
    'amount_inr',
    'description',
    'reverses_id',
  ].join(',');

  const lines = rows.map((row) =>
    [
      escapeCsvCell(row.id),
      escapeCsvCell(row.occurred_at),
      escapeCsvCell(row.created_at),
      escapeCsvCell(row.type),
      escapeCsvCell(row.customer_name || ''),
      escapeCsvCell(row.amount_paise),
      escapeCsvCell(formatPaiseAsRupeesPlain(Number(row.amount_paise))),
      escapeCsvCell(row.description || ''),
      escapeCsvCell(row.reverses_id || ''),
    ].join(',')
  );

  return [header, ...lines].join('\r\n');
}
