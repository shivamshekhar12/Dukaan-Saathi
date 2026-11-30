import { AppError } from '../middleware/errorHandler.js';
import { getIstDateString, getIstDayUtcBounds } from './time.js';

/**
 * Calculates daily store summary strictly in Asia/Kolkata (IST) boundaries
 * using UTC-stored occurred_at timestamps and net reversal math.
 * Reversal entries adjust net totals without incrementing transaction_count.
 */
export function getDailySummary(db, storeId, istDate = getIstDateString()) {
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
