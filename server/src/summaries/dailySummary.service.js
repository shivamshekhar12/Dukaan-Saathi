import * as fsRepos from '../database/firestoreRepos.js';
import { AppError } from '../middleware/errorHandler.js';
import { getIstDateString, getIstDayUtcBounds } from './time.js';

/**
 * Calculates daily store summary strictly in Asia/Kolkata (IST) boundaries
 * using UTC-stored occurred_at timestamps and net reversal math.
 * Reversal entries adjust net totals without incrementing transaction_count.
 */
export function getDailySummary(db, storeId, istDate = getIstDateString()) {
  if (db?.isFirestore) return fsRepos.getDailySummary(db.firestore, storeId, istDate);
  let bounds;
  try {
    bounds = getIstDayUtcBounds(istDate);
  } catch (err) {
    throw new AppError(400, 'invalid_date', err?.message || 'Invalid IST date');
  }

  const row = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN type = 'sale' THEN (CASE WHEN reverses_id IS NULL THEN amount_paise ELSE -amount_paise END) ELSE 0 END), 0) AS sales_paise,
        COALESCE(SUM(CASE WHEN type = 'credit' THEN (CASE WHEN reverses_id IS NULL THEN amount_paise ELSE -amount_paise END) ELSE 0 END), 0) AS credit_paise,
        COALESCE(SUM(CASE WHEN type = 'repayment' THEN (CASE WHEN reverses_id IS NULL THEN amount_paise ELSE -amount_paise END) ELSE 0 END), 0) AS repayments_paise,
        COALESCE(SUM(CASE WHEN type = 'expense' THEN (CASE WHEN reverses_id IS NULL THEN amount_paise ELSE -amount_paise END) ELSE 0 END), 0) AS expenses_paise,
        COALESCE(SUM(CASE WHEN reverses_id IS NULL THEN 1 ELSE 0 END), 0) AS transaction_count
      FROM transactions
      WHERE store_id = ?
        AND occurred_at >= ?
        AND occurred_at < ?`
    )
    .get(storeId, bounds.startUtcIso, bounds.endUtcIso);

  return {
    date: istDate,
    timezone: 'Asia/Kolkata',
    sales_paise: Number(row?.sales_paise || 0),
    credit_paise: Number(row?.credit_paise || 0),
    repayments_paise: Number(row?.repayments_paise || 0),
    expenses_paise: Number(row?.expenses_paise || 0),
    transaction_count: Number(row?.transaction_count || 0),
  };
}

/**
 * Extended daily summary including Cash vs UPI sales, Purchases, and
 * total active customer outstanding udhaar.
 */
export function getExtendedDailySummary(db, storeId, istDate = getIstDateString()) {
  if (db?.isFirestore) return fsRepos.getExtendedDailySummary(db.firestore, storeId, istDate);
  const base = getDailySummary(db, storeId, istDate);
  const bounds = getIstDayUtcBounds(istDate);

  const extraRow = db
    .prepare(
      `SELECT
        COALESCE(SUM(CASE WHEN t.type = 'sale' AND LOWER(COALESCE(orig.description, t.description, '')) LIKE '%[upi]%' THEN (CASE WHEN t.reverses_id IS NULL THEN t.amount_paise ELSE -t.amount_paise END) ELSE 0 END), 0) AS upi_sales_paise,
        COALESCE(SUM(CASE WHEN t.type = 'purchase' THEN (CASE WHEN t.reverses_id IS NULL THEN t.amount_paise ELSE -t.amount_paise END) ELSE 0 END), 0) AS purchases_paise
      FROM transactions t
      LEFT JOIN transactions orig ON orig.id = t.reverses_id AND orig.store_id = t.store_id
      WHERE t.store_id = ?
        AND t.occurred_at >= ?
        AND t.occurred_at < ?`
    )
    .get(storeId, bounds.startUtcIso, bounds.endUtcIso);

  const udhaarRow = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN net_bal > 0 THEN net_bal ELSE 0 END), 0) AS total_outstanding_udhaar_paise
       FROM (
         SELECT
           c.id,
           COALESCE(SUM(
             CASE
               WHEN t.type = 'credit' AND t.reverses_id IS NULL THEN t.amount_paise
               WHEN t.type = 'credit' AND t.reverses_id IS NOT NULL THEN -t.amount_paise
               WHEN t.type = 'repayment' AND t.reverses_id IS NULL THEN -t.amount_paise
               WHEN t.type = 'repayment' AND t.reverses_id IS NOT NULL THEN t.amount_paise
               ELSE 0
             END
           ), 0) AS net_bal
         FROM customers c
         LEFT JOIN transactions t ON t.customer_id = c.id AND t.store_id = c.store_id
         WHERE c.store_id = ? AND c.archived_at IS NULL
         GROUP BY c.id
       )`
    )
    .get(storeId);

  const upiSalesPaise = Number(extraRow?.upi_sales_paise || 0);
  const cashSalesPaise = base.sales_paise - upiSalesPaise;

  return {
    ...base,
    cash_sales_paise: cashSalesPaise,
    upi_sales_paise: upiSalesPaise,
    purchases_paise: Number(extraRow?.purchases_paise || 0),
    total_outstanding_udhaar_paise: Number(udhaarRow?.total_outstanding_udhaar_paise || 0),
  };
}
