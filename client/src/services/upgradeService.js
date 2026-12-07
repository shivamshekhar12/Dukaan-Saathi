import { IS_FIREBASE_MODE } from './firebaseClient.js';
import { authRequest } from './authService.js';
import {
  getBusinessRemindersState,
  listBusinessInvoices,
  saveBusinessInvoice,
  updateBusinessRemindersState,
} from './businessStore.js';
import { generateIdempotencyKey, transactionService } from './transactionService.js';
import { computeInvoiceTotals } from '../utils/invoiceCalculator.js';

export const upgradeService = {
  async getReminderSettings({ uid, storeId } = {}) {
    if (IS_FIREBASE_MODE) {
      return getBusinessRemindersState(uid, storeId);
    }
    return authRequest('/api/reminders/settings');
  },

  async updateReminderSettings({ uid, storeId, enabled, intervalDays, channel } = {}) {
    if (IS_FIREBASE_MODE) {
      return updateBusinessRemindersState(uid, storeId, { enabled, intervalDays, channel });
    }
    return authRequest('/api/reminders/settings', {
      method: 'PATCH',
      body: JSON.stringify({ enabled, intervalDays, channel }),
    });
  },

  async getReminderLogs({ uid, storeId } = {}) {
    if (IS_FIREBASE_MODE) {
      const state = await getBusinessRemindersState(uid, storeId);
      return { logs: state.logs || [] };
    }
    return authRequest('/api/reminders/logs');
  },

  async runReminders({ uid, storeId } = {}) {
    if (IS_FIREBASE_MODE) {
      return {
        ran: false,
        providerConfigured: false,
        reason: 'provider_unavailable',
        sentCount: 0,
        skippedCount: 0,
        failedCount: 0,
        results: [],
      };
    }
    return authRequest('/api/reminders/run', { method: 'POST' });
  },

  async listInvoices({ uid, storeId, customerId = null } = {}) {
    if (IS_FIREBASE_MODE) {
      const invoices = await listBusinessInvoices(uid, storeId, { customerId });
      return { invoices };
    }
    const qs = customerId ? `?customerId=${encodeURIComponent(customerId)}` : '';
    return authRequest(`/api/invoices${qs}`);
  },

  async createInvoice({ uid, storeId, payload } = {}) {
    if (IS_FIREBASE_MODE) {
      const existingList = await listBusinessInvoices(uid, storeId);
      const clientKey = payload?.idempotencyKey || null;
      if (clientKey) {
        const matched = existingList.find((inv) => inv.idempotencyKey === clientKey);
        if (matched) return { invoice: matched };
      }

      const paidRupees =
        payload?.paidPaise !== undefined && payload?.paidPaise !== null
          ? Number(payload.paidPaise) / 100
          : null;
      const computed = computeInvoiceTotals({
        items: payload?.items || [],
        invoiceType: payload?.invoiceType || 'gst_invoice',
        paymentMode: payload?.paymentMode || 'cash',
        paidRupees,
      });

      const enriched = {
        ...payload,
        items: computed.items,
        subtotalPaise: computed.subtotalPaise,
        discountPaise: computed.discountPaise,
        taxPaise: computed.taxPaise,
        totalPaise: computed.totalPaise,
        paidPaise: computed.paidPaise,
        balanceDuePaise: computed.balanceDuePaise,
      };
      const invoice = await saveBusinessInvoice(uid, storeId, enriched);
      const idemBase = clientKey || invoice.id || generateIdempotencyKey();

      if (computed.paidPaise > 0) {
        await transactionService.createTransaction({
          type: 'sale',
          amount_paise: computed.paidPaise,
          payment_method: payload?.paymentMode === 'upi' ? 'upi' : 'cash',
          description: `Bill ${invoice.invoiceNumber} (${String(
            payload?.paymentMode || 'cash'
          ).toUpperCase()}) - ${invoice.customerName}`,
          idempotency_key: `invoice:${idemBase}:paid`,
        });
      }

      if (computed.balanceDuePaise > 0 && payload?.customerId) {
        await transactionService.createTransaction({
          type: 'credit',
          customer_id: payload.customerId,
          amount_paise: computed.balanceDuePaise,
          description: `Credit Bill ${invoice.invoiceNumber}`,
          idempotency_key: `invoice:${idemBase}:credit`,
        });
      }

      return { invoice };
    }
    return authRequest('/api/invoices', {
      method: 'POST',
      headers: payload?.idempotencyKey ? { 'Idempotency-Key': payload.idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    });
  },
};
