import { authRequest } from './authService.js';

export function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idemp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export const transactionService = {
  confirmTransaction: ({
    type,
    customer_id,
    amount_paise,
    description,
    occurred_at,
    idempotency_key,
  }) =>
    authRequest('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type,
        customer_id: customer_id ?? null,
        amount_paise,
        description: description ?? null,
        occurred_at: occurred_at ?? null,
        idempotency_key,
      }),
    }),

  listCustomers: ({ search = '', includeArchived = false, page = 1, limit = 100 } = {}) => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (includeArchived) params.set('includeArchived', 'true');
    if (page) params.set('page', String(page));
    if (limit) params.set('limit', String(limit));
    return authRequest(`/api/customers?${params.toString()}`);
  },

  getCustomer: (customerId) =>
    authRequest(`/api/customers/${encodeURIComponent(customerId)}`),

  createCustomer: ({ name, phone }) =>
    authRequest('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name, phone: phone || null }),
    }),

  updateCustomer: (customerId, { name, phone }) =>
    authRequest(`/api/customers/${encodeURIComponent(customerId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name, phone: phone || null }),
    }),

  archiveCustomer: (customerId) =>
    authRequest(`/api/customers/${encodeURIComponent(customerId)}/archive`, {
      method: 'POST',
    }),

  restoreCustomer: (customerId) =>
    authRequest(`/api/customers/${encodeURIComponent(customerId)}/restore`, {
      method: 'POST',
    }),

  getCustomerTransactions: (customerId, { page = 1, limit = 10 } = {}) => {
    const params = new URLSearchParams({
      page: String(page),
      limit: String(limit),
    });
    return authRequest(
      `/api/customers/${encodeURIComponent(customerId)}/transactions?${params.toString()}`
    );
  },

  getCustomerBalance: (customerId) =>
    authRequest(`/api/customers/${encodeURIComponent(customerId)}/balance`),

  reverseTransaction: (transactionId, { description, idempotency_key }) =>
    authRequest(`/api/transactions/${encodeURIComponent(transactionId)}/reverse`, {
      method: 'POST',
      body: JSON.stringify({
        description: description || null,
        idempotencyKey: idempotency_key || null,
      }),
    }),

  async exportTransactionsCsv() {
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
