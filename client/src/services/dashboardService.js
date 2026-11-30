import { authRequest } from './authService.js';

export function getTodayIstDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export const dashboardService = {
  getDailySummary: (date) => {
    const qs = date ? `?date=${encodeURIComponent(date)}` : '';
    return authRequest(`/api/dashboard/summary${qs}`);
  },

  getRecentTransactions: ({ page = 1, limit = 20 } = {}) => {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    return authRequest(`/api/dashboard/recent-transactions?${params.toString()}`);
  },

  queryCustomerBalance: (customerId) =>
    authRequest(
      `/api/queries/customer-balance?customer_id=${encodeURIComponent(customerId)}`
    ),
};
