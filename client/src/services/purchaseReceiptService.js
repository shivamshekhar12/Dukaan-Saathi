import { IS_FIREBASE_MODE } from './firebaseClient.js';
import { authRequest, readCookie } from './authService.js';
import {
  extractPurchaseReceiptWithBrowserGemini,
  isPurchaseOcrConfigured,
} from './geminiBrowserClient.js';
import {
  computeBusinessPurchaseAnalytics,
  listBusinessPurchaseCatalogue,
  listBusinessPurchaseReceipts,
  listBusinessPurchaseSuppliers,
  saveBusinessPurchaseReceipt,
  upsertBusinessPurchaseSupplier,
} from './businessStore.js';
import { generateIdempotencyKey, transactionService } from './transactionService.js';
import { computePurchaseTotals } from '../utils/purchaseVoucher.js';

export const purchaseReceiptService = {
  async getOcrStatus() {
    if (IS_FIREBASE_MODE) {
      const configured = isPurchaseOcrConfigured();
      return {
        ocrConfigured: configured,
        provider: 'gemini-vision',
        maxFileBytes: 10 * 1024 * 1024,
        message: configured
          ? 'Gemini Vision AI ready.'
          : 'Automatic OCR is currently unavailable; manual entry is active.',
      };
    }
    return authRequest('/api/purchase-receipts/status');
  },

  async scanReceiptFile(file) {
    if (IS_FIREBASE_MODE) {
      if (isPurchaseOcrConfigured()) {
        return extractPurchaseReceiptWithBrowserGemini({ file });
      }
      return {
        extracted: null,
        arithmeticWarnings: [],
        lowConfidenceFields: ['supplierName', 'billDate', 'grandTotal'],
        ocrUnavailable: true,
        message: 'Automatic OCR is currently unavailable. Review the photo and fill details manually.',
      };
    }

    const form = new FormData();
    form.append('file', file);
    const headers = {};
    const csrf = readCookie('dukaan_csrf');
    if (csrf) headers['X-CSRF-Token'] = csrf;

    const res = await fetch('/api/purchase-receipts/scan', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: form,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      if (res.status === 503 && data?.error === 'ocr_not_configured') {
        return {
          extracted: null,
          arithmeticWarnings: [],
          lowConfidenceFields: ['supplierName', 'billDate', 'grandTotal'],
          ocrUnavailable: true,
          message: data.message,
          storedFile: data.storedFile || null,
        };
      }
      const err = new Error(data?.message || `Scan failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  },

  async confirmAndSave({ uid, storeId, payload } = {}) {
    if (IS_FIREBASE_MODE) {
      const paidRupees =
        payload?.paidPaise !== undefined && payload?.paidPaise !== null
          ? Number(payload.paidPaise) / 100
          : null;
      const computed = computePurchaseTotals({
        items: payload?.items || [],
        paidRupees,
        paymentStatus: payload?.paymentStatus || 'paid',
      });
      const idem = payload?.idempotencyKey || generateIdempotencyKey();
      const res = await saveBusinessPurchaseReceipt(uid, storeId, {
        ...payload,
        items: computed.items,
        subtotalPaise: computed.subtotalPaise,
        discountPaise: computed.discountPaise,
        taxPaise: computed.taxPaise,
        grandTotalPaise: computed.grandTotalPaise,
        paidPaise: computed.paidPaise,
        paymentStatus: payload?.paymentStatus || 'paid',
        idempotencyKey: idem,
      });

      if (res.created && payload?.verificationStatus === 'verified' && computed.grandTotalPaise > 0) {
        await transactionService.createTransaction({
          type: 'purchase',
          amount_paise: computed.grandTotalPaise,
          payment_method: payload?.paymentStatus === 'unpaid' ? null : payload?.paymentMethod || 'cash',
          description: `Purchase Bill ${payload?.billNumber || res.receipt.id.slice(0, 8)} - ${res.receipt.supplierName}`,
          idempotency_key: `purchase:${idem}`,
        });
      }
      return res;
    }

    return authRequest('/api/purchase-receipts', {
      method: 'POST',
      headers: payload?.idempotencyKey ? { 'Idempotency-Key': payload.idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    });
  },

  async listReceipts({ uid, storeId, filters = {} } = {}) {
    if (IS_FIREBASE_MODE) {
      const receipts = await listBusinessPurchaseReceipts(uid, storeId, filters);
      return { receipts };
    }
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
      if (v) params.set(k, v);
    }
    const qs = params.toString();
    return authRequest(`/api/purchase-receipts${qs ? `?${qs}` : ''}`);
  },

  async listSuppliers({ uid, storeId } = {}) {
    if (IS_FIREBASE_MODE) {
      const suppliers = await listBusinessPurchaseSuppliers(uid, storeId);
      return { suppliers };
    }
    return authRequest('/api/purchase-receipts/suppliers');
  },

  async upsertSupplier({ uid, storeId, payload } = {}) {
    if (IS_FIREBASE_MODE) {
      const supplier = await upsertBusinessPurchaseSupplier(uid, storeId, payload);
      return { supplier };
    }
    return authRequest('/api/purchase-receipts/suppliers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async listCatalogue({ uid, storeId, search = '' } = {}) {
    if (IS_FIREBASE_MODE) {
      const catalogue = await listBusinessPurchaseCatalogue(uid, storeId, { search });
      return { catalogue };
    }
    const qs = search ? `?search=${encodeURIComponent(search)}` : '';
    return authRequest(`/api/purchase-receipts/catalogue${qs}`);
  },

  async getAnalytics({ uid, storeId, startDate = '', endDate = '', lang = 'en' } = {}) {
    if (IS_FIREBASE_MODE) {
      return computeBusinessPurchaseAnalytics(uid, storeId, {
        startDate,
        endDate,
        language: lang,
      });
    }
    const params = new URLSearchParams();
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    if (lang) params.set('lang', lang);
    const qs = params.toString();
    return authRequest(`/api/purchase-receipts/analytics${qs ? `?${qs}` : ''}`);
  },
};
