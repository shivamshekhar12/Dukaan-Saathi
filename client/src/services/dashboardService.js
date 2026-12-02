import { authRequest } from './authService.js';
import {
  buildOccurredAtFromDateInput,
  formatIsoToIstDate,
  getTodayIstDate,
} from './dateTimeUtils.js';
import { IS_FIREBASE_MODE } from './firebaseClient.js';
import { firebaseLedgerApi } from './firebaseStore.js';
import { getTransactionPresentation } from './transactionPresentation.js';

export { buildOccurredAtFromDateInput, formatIsoToIstDate, getTodayIstDate };

export function computeDashboardAnalytics(transactions = [], days = 7) {
  const safeDays = days === 30 ? 30 : 7;
  const todayStr = getTodayIstDate();
  const todayMidnightMs = new Date(`${todayStr}T00:00:00+05:30`).getTime();

  const buckets = [];
  const bucketMap = new Map();
  const shortLabelFmt = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
  });

  for (let i = safeDays - 1; i >= 0; i -= 1) {
    const dayMs = todayMidnightMs - i * 86400000;
    const dateKey = formatIsoToIstDate(new Date(dayMs));
    const entry = {
      date: dateKey,
      label: shortLabelFmt.format(new Date(dayMs)),
      salesPaise: 0,
      cashSalesPaise: 0,
      upiSalesPaise: 0,
      creditPaise: 0,
      repaymentPaise: 0,
      expensePaise: 0,
      purchasePaise: 0,
      count: 0,
    };
    buckets.push(entry);
    bucketMap.set(dateKey, entry);
  }

  const txById = new Map(transactions.map((t) => [t.id, t]));
  const popularCounts = new Map();
  let totalSalesPaise = 0;
  let totalCashSalesPaise = 0;
  let totalUpiSalesPaise = 0;
  let totalCreditPaise = 0;
  let totalRepaymentPaise = 0;
  let totalExpensePaise = 0;
  let totalPurchasePaise = 0;
  let transactionCount = 0;

  for (const tx of transactions) {
    const occ = tx.occurredAt || tx.occurred_at;
    if (!occ) continue;
    const dateKey = formatIsoToIstDate(occ);
    const bucket = bucketMap.get(dateKey);
    if (!bucket) continue;

    const amt = Number(tx.amountPaise ?? tx.amount_paise ?? 0);
    const isRev = Boolean(tx.isReversal || tx.reversesId || tx.reverses_id);
    const signed = isRev ? -amt : amt;
    const orig = isRev ? txById.get(tx.reversesId || tx.reverses_id) : null;
    const desc = String(orig?.description || tx.description || '').toLowerCase();

    if (tx.type === 'sale') {
      bucket.salesPaise += signed;
      totalSalesPaise += signed;
      if (desc.includes('[upi]')) {
        bucket.upiSalesPaise += signed;
        totalUpiSalesPaise += signed;
      } else {
        bucket.cashSalesPaise += signed;
        totalCashSalesPaise += signed;
      }
    } else if (tx.type === 'credit') {
      bucket.creditPaise += signed;
      totalCreditPaise += signed;
    } else if (tx.type === 'repayment') {
      bucket.repaymentPaise += signed;
      totalRepaymentPaise += signed;
    } else if (tx.type === 'expense') {
      bucket.expensePaise += signed;
      totalExpensePaise += signed;
    } else if (tx.type === 'purchase') {
      bucket.purchasePaise += signed;
      totalPurchasePaise += signed;
    }

    if (!isRev && !tx.isReversed) {
      bucket.count += 1;
      transactionCount += 1;
      const pres = getTransactionPresentation(tx);
      popularCounts.set(pres.label, (popularCounts.get(pres.label) || 0) + 1);
    }
  }

  const popularTypes = [...popularCounts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count);

  return {
    days: safeDays,
    series: buckets,
    totals: {
      salesPaise: totalSalesPaise,
      cashSalesPaise: totalCashSalesPaise,
      upiSalesPaise: totalUpiSalesPaise,
      creditPaise: totalCreditPaise,
      repaymentPaise: totalRepaymentPaise,
      expensePaise: totalExpensePaise,
      purchasePaise: totalPurchasePaise,
      transactionCount,
    },
    popularTypes,
  };
}

export const dashboardService = {
  getDailySummary: (date, opts = {}) => {
    if (IS_FIREBASE_MODE) return firebaseLedgerApi.getDailySummary(date, opts);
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

  getAnalytics: async (days = 7, opts = {}) => {
    if (IS_FIREBASE_MODE) {
      const { transactions } = await firebaseLedgerApi.getAllStoreTransactions(opts);
      return computeDashboardAnalytics(transactions, days);
    }
    const res = await authRequest('/api/dashboard/recent-transactions?page=1&limit=100');
    return computeDashboardAnalytics(res.transactions || [], days);
  },

  queryCustomerBalance: (customerId) =>
    IS_FIREBASE_MODE
      ? firebaseLedgerApi.queryCustomerBalance(customerId)
      : authRequest(`/api/queries/customer-balance?customer_id=${encodeURIComponent(customerId)}`),
};
