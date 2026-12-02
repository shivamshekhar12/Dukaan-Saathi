import { authRequest } from './authService.js';
import { IS_FIREBASE_MODE } from './firebaseClient.js';
import { firebaseLedgerApi } from './firebaseStore.js';

export function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idemp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export const transactionService = {
  confirmTransaction: (payload) =>
    IS_FIREBASE_MODE
      ? firebaseLedgerApi.confirmTransaction(payload)
      : authRequest('/api/transactions', {
          method: 'POST',
          body: JSON.stringify({
            type: payload.type,
            customer_id: payload.customer_id ?? null,
            amount_paise: payload.amount_paise,
            description: payload.description ?? null,
            payment_method: payload.payment_method ?? payload.paymentMethod ?? null,
            occurred_at: payload.occurred_at ?? null,
            idempotency_key: payload.idempotency_key,
          }),
        }),

  listCustomers: (opts = {}) => {
    if (IS_FIREBASE_MODE) return firebaseLedgerApi.listCustomers(opts);
    const { search = '', includeArchived = false, page = 1, limit = 100 } = opts;
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (includeArchived) params.set('includeArchived', 'true');
    if (page) params.set('page', String(page));
    if (limit) params.set('limit', String(limit));
    return authRequest(`/api/customers?${params.toString()}`);
  },

  getCustomer: (customerId) =>
    IS_FIREBASE_MODE
      ? firebaseLedgerApi.getCustomer(customerId)
      : authRequest(`/api/customers/${encodeURIComponent(customerId)}`),

  createCustomer: ({ name, phone, address, notes, dueDate }) =>
    IS_FIREBASE_MODE
      ? firebaseLedgerApi.createCustomer({ name, phone, address, notes, dueDate })
      : authRequest('/api/customers', {
          method: 'POST',
          body: JSON.stringify({
            name,
            phone: phone || null,
            ...(address ? { address } : {}),
            ...(notes ? { notes } : {}),
            ...(dueDate ? { dueDate } : {}),
          }),
        }),

  updateCustomer: (customerId, { name, phone, address, notes, dueDate }) =>
    IS_FIREBASE_MODE
      ? firebaseLedgerApi.updateCustomer(customerId, { name, phone, address, notes, dueDate })
      : authRequest(`/api/customers/${encodeURIComponent(customerId)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            ...(name !== undefined ? { name } : {}),
            ...(phone !== undefined ? { phone: phone || null } : {}),
            ...(address !== undefined ? { address } : {}),
            ...(notes !== undefined ? { notes } : {}),
            ...(dueDate !== undefined ? { dueDate } : {}),
          }),
        }),

  getAllTransactions: (opts = {}) =>
    IS_FIREBASE_MODE
      ? firebaseLedgerApi.getAllStoreTransactions(opts)
      : authRequest('/api/dashboard/recent-transactions?page=1&limit=100'),

  archiveCustomer: (customerId) =>
    IS_FIREBASE_MODE
      ? firebaseLedgerApi.archiveCustomer(customerId)
      : authRequest(`/api/customers/${encodeURIComponent(customerId)}/archive`, {
          method: 'POST',
        }),

  restoreCustomer: (customerId) =>
    IS_FIREBASE_MODE
      ? firebaseLedgerApi.restoreCustomer(customerId)
      : authRequest(`/api/customers/${encodeURIComponent(customerId)}/restore`, {
          method: 'POST',
        }),

  getCustomerTransactions: (customerId, opts = {}) => {
    if (IS_FIREBASE_MODE) return firebaseLedgerApi.getCustomerTransactions(customerId, opts);
    const { page = 1, limit = 10 } = opts;
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    return authRequest(
      `/api/customers/${encodeURIComponent(customerId)}/transactions?${params.toString()}`
    );
  },

  getCustomerBalance: (customerId) =>
    IS_FIREBASE_MODE
      ? firebaseLedgerApi.getCustomerBalance(customerId)
      : authRequest(`/api/customers/${encodeURIComponent(customerId)}/balance`),

  reverseTransaction: (transactionId, { description, occurred_at, idempotency_key }) =>
    IS_FIREBASE_MODE
      ? firebaseLedgerApi.reverseTransaction(transactionId, { description, occurred_at, idempotency_key })
      : authRequest(`/api/transactions/${encodeURIComponent(transactionId)}/reverse`, {
          method: 'POST',
          body: JSON.stringify({
            description: description || null,
            ...(occurred_at ? { occurredAt: occurred_at } : {}),
            idempotencyKey: idempotency_key || null,
          }),
        }),

  async editTransaction(transactionId, payload) {
    if (IS_FIREBASE_MODE) {
      return firebaseLedgerApi.editTransaction(transactionId, payload);
    }
    const baseKey = payload.idempotency_key || generateIdempotencyKey();
    const rawDesc = String(payload.description || '').trim();
    const editedDesc = /^\[Edited\]/i.test(rawDesc)
      ? rawDesc
      : `[Edited] ${rawDesc || 'Corrected Entry'}`;
    return authRequest(`/api/transactions/${encodeURIComponent(transactionId)}/edit`, {
      method: 'POST',
      body: JSON.stringify({
        type: payload.type,
        customer_id:
          payload.type === 'credit' || payload.type === 'repayment' ? payload.customer_id : null,
        amount_paise: payload.amount_paise,
        description: editedDesc,
        payment_method: payload.payment_method ?? null,
        occurred_at: payload.occurred_at || payload.original_occurred_at,
        idempotency_key: baseKey,
      }),
    });
  },

  refreshStoreData: () =>
    IS_FIREBASE_MODE ? firebaseLedgerApi.refreshStoreData() : Promise.resolve({ ok: true }),

  async exportTransactionsCsv() {
    if (IS_FIREBASE_MODE) {
      return firebaseLedgerApi.exportTransactionsCsv();
    }
    const res = await fetch('/api/export/transactions', {
      credentials: 'include',
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new Error(data?.message || `Export failed (${res.status})`);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'dukaan-saathi-transactions.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },
};
