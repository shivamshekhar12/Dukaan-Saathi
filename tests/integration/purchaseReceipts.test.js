import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getDemoCredentials } from '../../server/src/config/demoCredentials.js';
import { startServer } from '../../server/src/server.js';
import { createCustomer } from '../../server/src/customers/customerService.js';
import { getCustomerBalance } from '../../server/src/ledger/ledgerService.js';
import { normalizeExtractedOcrPayload } from '../../server/src/ai/purchaseOcr.client.js';
import {
  buildPurchaseVoucherPdfBytes,
  computePurchaseTotals,
} from '../../client/src/utils/purchaseVoucher.js';
import { extractPurchaseReceiptWithBrowserGemini } from '../../client/src/services/geminiBrowserClient.js';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function parseSetCookies(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  const map = new Map();
  for (const line of raw) {
    const [pair] = line.split(';');
    const eqIdx = pair.indexOf('=');
    if (eqIdx > 0) {
      map.set(pair.slice(0, eqIdx).trim(), pair.slice(eqIdx + 1).trim());
    }
  }
  return map;
}

function createCookieSession(baseUrl) {
  const cookies = new Map();
  const apply = (res) => {
    for (const [k, v] of parseSetCookies(res)) cookies.set(k, v);
  };
  const cookieHeader = () =>
    Array.from(cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');

  return {
    getCsrf: () => cookies.get('dukaan_csrf') || '',
    getCookieHeader: cookieHeader,
    async request(urlPath, options = {}) {
      const method = (options.method || 'GET').toUpperCase();
      const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
      const headers = {
        ...(!isForm ? { 'Content-Type': 'application/json' } : {}),
        ...(cookieHeader() ? { Cookie: cookieHeader() } : {}),
        ...(options.includeCsrf !== false && method !== 'GET' && cookies.get('dukaan_csrf')
          ? { 'X-CSRF-Token': cookies.get('dukaan_csrf') }
          : {}),
        ...(options.headers || {}),
      };
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers,
        body: isForm
          ? options.body
          : options.body !== undefined
          ? JSON.stringify(options.body)
          : undefined,
      });
      apply(res);
      const data = await res.json().catch(() => null);
      return { res, data };
    },
  };
}

// Valid minimal PNG header + IHDR bytes
const SAMPLE_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

test('Purchase Receipt Intelligence E2E: printed scan -> review -> confirm, blurred low-conf, math, PDF, suppliers/catalogue, EN/HI analytics & isolation', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-purchase-e2e-'));
  const dbPath = path.join(tmpDir, 'purchase.db');
  const listenPort = await getFreePort();

  // Mock Gemini OCR client switching responses by call index
  let ocrMode = 'printed';
  const mockPurchaseOcrClient = {
    isConfigured: () => true,
    async extractReceipt() {
      if (ocrMode === 'blurred') {
        return normalizeExtractedOcrPayload({
          billType: 'handwritten',
          supplierName: null,
          billNumber: null,
          billDate: null,
          items: [
            {
              name: 'Arwa Chawal',
              qty: 50,
              unit: 'kg',
              rateRupees: null,
              discountPercent: 0,
              gstPercent: 0,
              lineTotalRupees: null,
              confidence: 0.42,
              needsCorrection: true,
            },
          ],
          extractedGrandTotalRupees: 999,
          overallConfidence: 0.48,
          confidence: {
            supplierName: 0.25,
            billNumber: 0.3,
            billDate: 0.4,
            grandTotal: 0.45,
          },
        });
      }
      return normalizeExtractedOcrPayload({
        billType: 'printed',
        supplierName: 'Mahavir Agro Wholesale',
        supplierPhone: '+919820011223',
        billNumber: 'MW-2026-101',
        billDate: '2026-12-01',
        items: [
          {
            name: 'Toor Dal',
            qty: 10,
            unit: 'kg',
            rateRupees: 150,
            discountPercent: 10,
            gstPercent: 5,
            lineTotalRupees: 1417.5,
            confidence: 0.96,
            needsCorrection: false,
          },
        ],
        extractedSubtotalRupees: 1500,
        extractedTaxRupees: 67.5,
        extractedGrandTotalRupees: 2000, // intentional mismatch to test detection!
        overallConfidence: 0.91,
        confidence: {
          supplierName: 0.96,
          billNumber: 0.94,
          billDate: 0.92,
          grandTotal: 0.88,
        },
      });
    },
  };

  const { server, db, config } = await startServer({
    envOverrides: {
      PORT: String(listenPort),
      DATABASE_PATH: dbPath,
      AUTH_RATE_LIMIT_MAX: '50',
    },
    skipDotenv: true,
    purchaseOcrClient: mockPurchaseOcrClient,
  });

  try {
    const baseUrl = `http://127.0.0.1:${listenPort}`;
    const demo = getDemoCredentials(config);
    const clientA = createCookieSession(baseUrl);
    const clientB = createCookieSession(baseUrl);

    const loginA = await clientA.request('/api/auth/login', {
      method: 'POST',
      includeCsrf: false,
      body: { email: demo.email, password: demo.password },
    });
    assert.equal(loginA.res.status, 200);
    await clientB.request('/api/auth/guest', { method: 'POST', includeCsrf: false });

    // Verify empty analytics reports insufficientData=true cleanly in EN & HI (no invented data!)
    const emptyEn = await clientA.request('/api/purchase-receipts/analytics?lang=en');
    assert.equal(emptyEn.res.status, 200);
    assert.equal(emptyEn.data.insufficientData, true);
    assert.equal(emptyEn.data.totalSpendPaise, 0);

    const emptyHi = await clientA.request('/api/purchase-receipts/analytics?lang=hi');
    assert.equal(emptyHi.res.status, 200);
    assert.equal(emptyHi.data.insufficientData, true);
    assert.match(emptyHi.data.summary, /verified/i);

    // 1. Scan printed bill -> check OCR extraction & arithmetic mismatch detection, confirm ZERO ledger write yet
    const formPrinted = new FormData();
    formPrinted.append('file', new Blob([SAMPLE_PNG_BYTES], { type: 'image/png' }), 'printed-bill.png');
    const scanPrinted = await clientA.request('/api/purchase-receipts/scan', {
      method: 'POST',
      body: formPrinted,
    });
    assert.equal(scanPrinted.res.status, 200);
    assert.equal(scanPrinted.data.extracted.supplierName, 'Mahavir Agro Wholesale');
    assert.ok(scanPrinted.data.arithmeticWarnings.length >= 1, 'Expected mismatch warning');

    // Confirm scanning alone did NOT save any receipt or purchase transaction
    const preReceipts = await clientA.request('/api/purchase-receipts');
    assert.equal(preReceipts.data.receipts.length, 0);

    // 2. Scan blurred/handwritten bill -> verify low-confidence fields & zero guessed rates
    ocrMode = 'blurred';
    const formBlurred = new FormData();
    formBlurred.append('file', new Blob([SAMPLE_PNG_BYTES], { type: 'image/png' }), 'blurred-mandi.png');
    const scanBlurred = await clientA.request('/api/purchase-receipts/scan', {
      method: 'POST',
      body: formBlurred,
    });
    assert.equal(scanBlurred.res.status, 200);
    assert.equal(scanBlurred.data.extracted.supplierName, null);
    assert.equal(scanBlurred.data.extracted.items[0].ratePaise, null);
    assert.equal(scanBlurred.data.extracted.items[0].needsCorrection, true);
    assert.ok(scanBlurred.data.lowConfidenceFields.includes('supplierName'));

    // Reject spoofed invalid file bytes (XSS/text pretending to be image)
    const spoofForm = new FormData();
    spoofForm.append('file', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'xss.png');
    const spoofRes = await clientA.request('/api/purchase-receipts/scan', {
      method: 'POST',
      body: spoofForm,
    });
    assert.equal(spoofRes.res.status, 400);
    assert.equal(spoofRes.data.error, 'invalid_file_type');

    // 3. Create a customer in A to verify purchase receipts stay 100% separate from customer Khata/udhaar
    const customerA = createCustomer(db, loginA.data.store.id, { name: 'Retail Buyer' });
    assert.equal(getCustomerBalance(db, loginA.data.store.id, customerA.id).balancePaise, 0);

    // Confirm & Save verified receipt with integer paise math + idempotency
    // 10 * 150 = 1500 - 10% (150) = 1350 + 5% GST (67.50) = 1417.50 -> 141750 paise
    const localTotals = computePurchaseTotals({
      items: [{ name: 'Toor Dal', qty: 10, unit: 'kg', rateRupees: 150, discountPercent: 10, gstPercent: 5 }],
      paymentStatus: 'paid',
    });
    assert.equal(localTotals.grandTotalPaise, 141750);

    const idemKey = 'purchase-e2e-001';
    const confirmPayload = {
      supplierName: 'Mahavir Agro Wholesale',
      supplierPhone: '+919820011223',
      billNumber: 'MW-2026-101',
      billDate: '2026-12-01',
      items: [{ name: 'Toor Dal', qty: 10, unit: 'kg', rate: 150, discountPercent: 10, gstPercent: 5 }],
      paymentStatus: 'paid',
      paymentMethod: 'upi',
      verificationStatus: 'verified',
      filePath: scanPrinted.data.storedFile.relativePath,
      fileMime: scanPrinted.data.storedFile.mime,
      fileOriginalName: scanPrinted.data.storedFile.originalName,
      idempotencyKey: idemKey,
    };

    const save1 = await clientA.request('/api/purchase-receipts', {
      method: 'POST',
      body: confirmPayload,
    });
    assert.equal(save1.res.status, 201);
    assert.equal(save1.data.receipt.grandTotalPaise, 141750);
    assert.ok(save1.data.receipt.linkedTransactionId);

    // Retry duplicate confirmation -> reuses same receipt & zero duplicate transaction
    const saveReplay = await clientA.request('/api/purchase-receipts', {
      method: 'POST',
      body: confirmPayload,
    });
    assert.equal(saveReplay.res.status, 200);
    assert.equal(saveReplay.data.idempotentReplay, true);
    assert.equal(saveReplay.data.receipt.id, save1.data.receipt.id);

    // Customer balance remained strictly untouched at 0!
    assert.equal(getCustomerBalance(db, loginA.data.store.id, customerA.id).balancePaise, 0);

    // 4. Open saved receipt, verify original scan file stream & generate PDF voucher
    const getRec = await clientA.request(`/api/purchase-receipts/${save1.data.receipt.id}`);
    assert.equal(getRec.res.status, 200);
    assert.equal(getRec.data.receipt.hasOriginalFile, true);

    const fileRes = await fetch(`${baseUrl}/api/purchase-receipts/files/${save1.data.receipt.id}`, {
      headers: { Cookie: clientA.getCookieHeader() },
    });
    assert.equal(fileRes.status, 200);
    const fileBuf = Buffer.from(await fileRes.arrayBuffer());
    assert.deepEqual(fileBuf, SAMPLE_PNG_BYTES);

    const voucherPdf = buildPurchaseVoucherPdfBytes(getRec.data.receipt, 'Demo Kirana Store');
    const voucherText = new TextDecoder().decode(voucherPdf);
    assert.ok(voucherText.startsWith('%PDF-1.4'));
    assert.ok(voucherText.includes('Mahavir Agro Wholesale'));
    assert.ok(voucherText.includes('%%EOF'));

    // 5. Verify supplier profile, spend total, and verified item catalogue
    const addSup = await clientA.request('/api/purchase-receipts/suppliers', {
      method: 'POST',
      body: { name: 'Sharma Mandi Traders', phone: '+919811199900' },
    });
    assert.equal(addSup.res.status, 201);

    const supsRes = await clientA.request('/api/purchase-receipts/suppliers');
    assert.equal(supsRes.res.status, 200);
    const mahavir = supsRes.data.suppliers.find((s) => s.name === 'Mahavir Agro Wholesale');
    assert.ok(mahavir);
    assert.equal(mahavir.totalSpendPaise, 141750);
    assert.equal(mahavir.billCount, 1);

    const catRes = await clientA.request('/api/purchase-receipts/catalogue?search=toor');
    assert.equal(catRes.res.status, 200);
    assert.equal(catRes.data.catalogue.length, 1);
    assert.equal(catRes.data.catalogue[0].lastRatePaise, 15000);

    // 6 & 7. Save an unverified ('needs_review') receipt and verify analytics ignores it (uses verified only!)
    const unverifiedRes = await clientA.request('/api/purchase-receipts', {
      method: 'POST',
      body: {
        supplierName: 'Draft Vendor',
        billDate: '2026-12-01',
        items: [{ name: 'Draft Sugar', qty: 5, unit: 'kg', rate: 999 }],
        verificationStatus: 'needs_review',
        idempotencyKey: 'draft-ignore-analytics',
      },
    });
    assert.equal(unverifiedRes.res.status, 201);

    const anaEn = await clientA.request('/api/purchase-receipts/analytics?lang=en');
    assert.equal(anaEn.data.insufficientData, false);
    assert.equal(anaEn.data.receiptCount, 1);
    assert.equal(anaEn.data.totalSpendPaise, 141750);
    assert.match(anaEn.data.summary, /Mahavir Agro Wholesale/);

    const anaHi = await clientA.request('/api/purchase-receipts/analytics?lang=hi');
    assert.match(anaHi.data.summary, /verified kharid bills/);

    // 8. Tenant isolation & CSRF protection
    const idorRec = await clientB.request(`/api/purchase-receipts/${save1.data.receipt.id}`);
    assert.equal(idorRec.res.status, 404);

    const idorFile = await fetch(`${baseUrl}/api/purchase-receipts/files/${save1.data.receipt.id}`, {
      headers: { Cookie: clientB.getCookieHeader() },
    });
    assert.equal(idorFile.status, 404);

    const csrfFail = await clientA.request('/api/purchase-receipts', {
      method: 'POST',
      includeCsrf: false,
      body: confirmPayload,
    });
    assert.equal(csrfFail.res.status, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Browser Gemini Vision OCR extracts purchase items in integer paise, flags low-confidence fields & arithmetic mismatches', async () => {
  let capturedUrl = '';
  let capturedHeaders = {};
  let capturedBody = null;

  const mockFetch = async (url, init) => {
    capturedUrl = String(url);
    capturedHeaders = init?.headers || {};
    capturedBody = JSON.parse(init?.body || '{}');
    return {
      ok: true,
      async json() {
        return {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      billType: 'handwritten',
                      supplierName: null,
                      supplierPhone: null,
                      supplierGstin: null,
                      billNumber: 'SCAN-104',
                      billDate: null,
                      items: [
                        {
                          name: 'Arwa Chawal',
                          qty: 50,
                          unit: 'kg',
                          rateRupees: 90,
                          discountPercent: 0,
                          gstPercent: 0,
                          lineTotalRupees: 4500,
                          confidence: 0.94,
                          needsCorrection: false,
                        },
                        {
                          name: 'Tel',
                          qty: 5,
                          unit: 'ltr',
                          rateRupees: null,
                          discountPercent: 0,
                          gstPercent: 0,
                          lineTotalRupees: null,
                          confidence: 0.42,
                          needsCorrection: true,
                        },
                      ],
                      extractedSubtotalRupees: 4500,
                      extractedDiscountRupees: 0,
                      extractedTaxRupees: 0,
                      extractedGrandTotalRupees: 6000,
                      overallConfidence: 0.68,
                      confidence: {
                        supplierName: 0.25,
                        billNumber: 0.9,
                        billDate: 0.3,
                        grandTotal: 0.55,
                      },
                    }),
                  },
                ],
              },
            },
          ],
        };
      },
    };
  };

  const result = await extractPurchaseReceiptWithBrowserGemini({
    base64Data: 'ZmFrZS1pbWFnZS1ieXRlcw==',
    mimeType: 'image/jpeg',
    apiKey: 'test-session-gemini-key',
    fetchImpl: mockFetch,
  });

  assert.equal(capturedUrl.includes('test-session-gemini-key'), false);
  assert.equal(capturedHeaders['x-goog-api-key'], 'test-session-gemini-key');
  assert.equal(
    capturedBody?.contents?.[0]?.parts?.[1]?.inline_data?.mime_type,
    'image/jpeg'
  );
  assert.equal(result.ocrUnavailable, false);
  assert.equal(result.extracted.billType, 'handwritten');
  assert.equal(result.extracted.items.length, 2);
  assert.equal(result.extracted.items[0].ratePaise, 9000);
  assert.equal(result.extracted.items[0].lineTotalPaise, 450000);
  assert.equal(result.extracted.items[1].needsCorrection, true);
  assert.deepEqual(result.lowConfidenceFields, ['supplierName', 'billDate', 'grandTotal']);
  assert.ok(result.arithmeticWarnings.some((w) => w.includes('Missing quantity or rate')));
  assert.ok(result.arithmeticWarnings.some((w) => w.includes('Bill grand total mismatch')));
});
