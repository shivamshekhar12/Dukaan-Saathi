import { authRequest } from './authService.js';
import { IS_FIREBASE_MODE } from './firebaseClient.js';
import { firebaseLedgerApi } from './firebaseStore.js';

export function getTodayIstDate() {
  return formatIsoToIstDate(new Date());
}

export function formatIsoToIstDate(isoOrDate) {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return String(isoOrDate || '').slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/**
 * Resolves a YYYY-MM-DD date picker value to an ISO UTC timestamp:
 * - For today (IST), uses the exact current instant so message times match real time.
 * - For past/custom dates, uses 12:00 PM IST on that date so IST calendar date is preserved.
 */
export function buildOccurredAtFromDateInput(dateInput) {
  if (!dateInput) return new Date().toISOString();
  if (dateInput === getTodayIstDate()) return new Date().toISOString();
  return new Date(`${dateInput}T12:00:00+05:30`).toISOString();
}

export const dashboardService = {
  getDailySummary: (date) => {
    if (IS_FIREBASE_MODE) return firebaseLedgerApi.getDailySummary(date);
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    return authRequest(`/api/dashboard/summary-extended${qs}`);
  },

  getRecentTransactions: (opts = {}) => {
    if (IS_FIREBASE_MODE) return firebaseLedgerApi.getRecentTransactions(opts);
    const { page = 1, limit = 20 } = opts;
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    return authRequest(`/api/dashboard/recent-transactions?${params.toString()}`);
  },

  queryCustomerBalance: (customerId) =>
    IS_FIREBASE_MODE
      ? firebaseLedgerApi.queryCustomerBalance(customerId)
      : authRequest(`/api/queries/customer-balance?customer_id=${encodeURIComponent(customerId)}`),
};
