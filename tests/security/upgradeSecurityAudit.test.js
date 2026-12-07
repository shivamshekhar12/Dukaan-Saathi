import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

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
import { getDemoCredentials } from '../../server/src/config/demoCredentials.js';
import { loadConfig } from '../../server/src/config/env.js';
import { startServer } from '../../server/src/server.js';
import { authenticateGoogleUser } from '../../server/src/auth/authService.js';
import { requestPhoneOtp, verifyPhoneOtp } from '../../server/src/auth/otpService.js';
import { normalizeReminderE164Phone, runAutoUdhaarReminders } from '../../server/src/reminders/reminderService.js';
import { createCustomer } from '../../server/src/customers/customerService.js';
import { buildInvoicePdfBytes } from '../../client/src/utils/invoiceCalculator.js';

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

function createCookieClient(baseUrl) {
  const cookies = new Map();
  const applyCookies = (res) => {
    for (const [k, v] of parseSetCookies(res)) {
      cookies.set(k, v);
    }
  };
  const cookieHeader = () =>
    Array.from(cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');

  return {
    async request(urlPath, options = {}) {
      const method = (options.method || 'GET').toUpperCase();
      const headers = {
        'Content-Type': 'application/json',
        ...(cookieHeader() ? { Cookie: cookieHeader() } : {}),
        ...(options.includeCsrf !== false && method !== 'GET' && cookies.get('dukaan_csrf')
          ? { 'X-CSRF-Token': cookies.get('dukaan_csrf') }
          : {}),
        ...(options.headers || {}),
      };
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
      applyCookies(res);
      const data = await res.json().catch(() => null);
      return { res, data };
    },
  };
}

test('Deep Cybersecurity Audit: IDOR isolation, CSRF enforcement, GSTIN validation & idempotent invoices', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-sec-upgrade-'));
  const dbPath = path.join(tmpDir, 'audit.db');
  const listenPort = await getFreePort();
  const { server, db, config } = await startServer({
    envOverrides: {
      PORT: String(listenPort),
      DATABASE_PATH: dbPath,
      AUTH_RATE_LIMIT_MAX: '50',
    },
    skipDotenv: true,
  });

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;
    const demo = getDemoCredentials(config);

    // Store A (Demo) & Store B (Isolated Guest)
    const clientA = createCookieClient(baseUrl);
    const clientB = createCookieClient(baseUrl);

    const loginA = await clientA.request('/api/auth/login', {
      method: 'POST',
      includeCsrf: false,
      body: { email: demo.email, password: demo.password },
    });
    assert.equal(loginA.res.status, 200);

    const loginB = await clientB.request('/api/auth/guest', {
      method: 'POST',
      includeCsrf: false,
    });
    assert.equal(loginB.res.status, 200);
    assert.notEqual(loginA.data.store.id, loginB.data.store.id);

    // 1. CSRF enforcement across state-changing upgrade routes
    const csrfInv = await clientA.request('/api/invoices', {
      method: 'POST',
      includeCsrf: false,
      body: { items: [{ name: 'Atta', qty: 1, rate: 100 }] },
    });
    assert.equal(csrfInv.res.status, 403);
    assert.equal(csrfInv.data.error, 'csrf_invalid');

    const csrfRem = await clientA.request('/api/reminders/settings', {
      method: 'PATCH',
      includeCsrf: false,
      body: { enabled: true },
    });
    assert.equal(csrfRem.res.status, 403);
    assert.equal(csrfRem.data.error, 'csrf_invalid');

    const csrfRun = await clientA.request('/api/reminders/run', {
      method: 'POST',
      includeCsrf: false,
    });
    assert.equal(csrfRun.res.status, 403);

    const csrfProf = await clientA.request('/api/auth/profile', {
      method: 'PATCH',
      includeCsrf: false,
      body: { name: 'Hack', shopName: 'Hack Store' },
    });
    assert.equal(csrfProf.res.status, 403);

    // 2. GSTIN validation rejects malformed values with 400
    const badGstin = await clientA.request('/api/invoices', {
      method: 'POST',
      body: {
        shopGstin: 'INVALID-GSTIN',
        items: [{ name: 'Tea', qty: 1, rate: 50 }],
      },
    });
    assert.equal(badGstin.res.status, 400);
    assert.equal(badGstin.data.error, 'invalid_gstin');

    // 3. Store A creates a customer & an udhaar invoice (with idempotency key)
    const custARes = await clientA.request('/api/customers', {
      method: 'POST',
      body: { name: 'StoreA Buyer', phone: '+919810011223' },
    });
    assert.equal(custARes.res.status, 201);
    const custAId = custARes.data.customer.id;

    // Cross-tenant test: Store B tries to bill Store A's customer -> 404 customer_not_found
    const crossCustomerBill = await clientB.request('/api/invoices', {
      method: 'POST',
      body: {
        customerId: custAId,
        paymentMode: 'udhaar',
        items: [{ name: 'Rice', qty: 1, rate: 500 }],
      },
    });
    assert.equal(crossCustomerBill.res.status, 404);
    assert.equal(crossCustomerBill.data.error, 'customer_not_found');

    // Valid invoice on Store A
    const idemKey = 'test-inv-idem-001';
    const invCreate1 = await clientA.request('/api/invoices', {
      method: 'POST',
      body: {
        customerId: custAId,
        shopGstin: '27ABCDE1234F1Z5',
        paymentMode: 'udhaar',
        idempotencyKey: idemKey,
        items: [{ name: 'Rice', qty: 2, rate: 300, discountPercent: 0, gstPercent: 5 }],
      },
    });
    assert.equal(invCreate1.res.status, 201);
    const invAId = invCreate1.data.invoice.id;

    // Replay same idempotencyKey returns existing invoice without double-billing or double credit
    const invReplay = await clientA.request('/api/invoices', {
      method: 'POST',
      body: {
        customerId: custAId,
        shopGstin: '27ABCDE1234F1Z5',
        paymentMode: 'udhaar',
        idempotencyKey: idemKey,
        items: [{ name: 'Rice', qty: 2, rate: 300, discountPercent: 0, gstPercent: 5 }],
      },
    });
    assert.equal(invReplay.data.invoice.id, invAId);

    // Store B cannot read Store A's invoice list or single invoice IDOR
    const invListB = await clientB.request('/api/invoices');
    assert.equal(invListB.res.status, 200);
    assert.equal(invListB.data.invoices.length, 0);

    const invIdorB = await clientB.request(`/api/invoices/${invAId}`);
    assert.equal(invIdorB.res.status, 404);

    // 4. Profile phone collision returns clean 409 (no raw 500)
    const patchA = await clientA.request('/api/auth/profile', {
      method: 'PATCH',
      body: { name: demo.name, shopName: demo.storeName, phone: '9810099887' },
    });
    assert.equal(patchA.res.status, 200);
    const phoneCollision = await clientB.request('/api/auth/profile', {
      method: 'PATCH',
      body: { name: 'Guest User', shopName: 'Guest Store', phone: '+919810099887' },
    });
    assert.equal(phoneCollision.res.status, 409);
    assert.equal(phoneCollision.data.error, 'phone_already_in_use');

    // 5. Reminder E.164 phone normalization & malformed phone skip
    assert.equal(normalizeReminderE164Phone('9811122233'), '+919811122233');
    assert.equal(normalizeReminderE164Phone('09811122233'), '+919811122233');
    assert.equal(normalizeReminderE164Phone('bad-phone'), null);

    const badCust = createCustomer(db, loginB.data.store.id, {
      name: 'Malformed Phone Party',
      phone: '12345',
    });
    await clientB.request('/api/transactions', {
      method: 'POST',
      body: {
        type: 'credit',
        customer_id: badCust.id,
        amount_paise: 15000,
        description: 'Credit item',
      },
    });
    const remRun = await runAutoUdhaarReminders(db, config, loginB.data.store.id, {
      force: true,
      sendSms: async () => ({ ok: true, providerMessageId: 'SM_SHOULD_NOT_SEND' }),
    });
    assert.equal(remRun.sentCount, 0);
    assert.equal(remRun.results[0].status, 'skipped_invalid_phone');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Deep Cybersecurity Audit: OTP prior code invalidation, hourly cap (429), atomic consume & 50-item PDF integrity', async () => {
  const { startServer: start } = await import('../../server/src/server.js');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-otp-audit-'));
  const dbPath = path.join(tmpDir, 'otp.db');
  const listenPort = await getFreePort();
  const { server, db, config } = await start({
    envOverrides: {
      PORT: String(listenPort),
      DATABASE_PATH: dbPath,
      OTP_RESEND_COOLDOWN_SECONDS: '1',
    },
    skipDotenv: true,
  });

  try {
    const phone = '+919876501234';
    const sendSms = async () => ({ ok: true, providerMessageId: 'SM_TEST' });

    // Issue OTP 1 ('111111'), then bypass cooldown timestamp to issue OTP 2 ('222222')
    await requestPhoneOtp(db, config, { phone }, { otpGenerator: () => '111111', sendSms });
    db.prepare('UPDATE phone_otps SET last_sent_at = ? WHERE phone = ?').run(
      new Date(Date.now() - 120_000).toISOString(),
      phone
    );
    await requestPhoneOtp(db, config, { phone }, { otpGenerator: () => '222222', sendSms });

    // Old OTP 1 ('111111') must be invalidated automatically
    await assert.rejects(
      () => verifyPhoneOtp(db, config, { phone, otp: '111111' }),
      (err) => err.status === 401 || err.status === 400
    );

    // Exhaust hourly limit (5 requests/hr)
    for (let i = 0; i < 3; i += 1) {
      db.prepare('UPDATE phone_otps SET last_sent_at = ? WHERE phone = ?').run(
        new Date(Date.now() - 120_000).toISOString(),
        phone
      );
      await requestPhoneOtp(db, config, { phone }, { otpGenerator: () => `33333${i}`, sendSms });
    }
    db.prepare('UPDATE phone_otps SET last_sent_at = ? WHERE phone = ?').run(
      new Date(Date.now() - 120_000).toISOString(),
      phone
    );
    await assert.rejects(
      () => requestPhoneOtp(db, config, { phone }, { otpGenerator: () => '444444', sendSms }),
      (err) => err.status === 429 && err.code === 'otp_hourly_limit_exceeded'
    );

    // 50-item PDF never drops GRAND TOTAL / Balance / %%EOF
    const items = Array.from({ length: 50 }, (_, idx) => ({
      name: `Product Item #${idx + 1}`,
      qty: 1,
      ratePaise: 10000,
      discountPercent: 0,
      gstPercent: 5,
      lineTotalPaise: 10500,
    }));
    const bytes = buildInvoicePdfBytes({
      shopName: 'Stress Test Store',
      invoiceNumber: 'INV-202612-0099',
      invoiceType: 'gst_invoice',
      customerName: 'Bulk Buyer',
      items,
      subtotalPaise: 500000,
      discountPaise: 0,
      taxPaise: 25000,
      totalPaise: 525000,
      paidPaise: 200000,
      balanceDuePaise: 325000,
      paymentMode: 'partial',
    });
    const text = new TextDecoder().decode(bytes);
    assert.ok(text.includes('more item'), 'Overflow notice missing for 50-item PDF');
    assert.ok(text.includes('GRAND TOTAL:'), 'GRAND TOTAL missing from PDF');
    assert.ok(text.includes('Balance Udhaar:'), 'Balance Udhaar missing from PDF');
    assert.ok(text.endsWith('%%EOF'), 'EOF marker missing from PDF');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Deep Cybersecurity Audit: OTP lockout persistence, OAuth verified email, upload XSS headers, zero-total invoice & CORS', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-sec-deep-'));
  const dbPath = path.join(tmpDir, 'deep.db');
  const listenPort = await getFreePort();
  const { server, db, config } = await startServer({
    envOverrides: {
      PORT: String(listenPort),
      DATABASE_PATH: dbPath,
      AUTH_RATE_LIMIT_MAX: '50',
    },
    skipDotenv: true,
  });

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;
    const demo = getDemoCredentials(config);

    // 1. OTP brute-force lockout persists attempts across failed verifications
    const phone = '+919820012345';
    const sendSms = async () => ({ ok: true, providerMessageId: 'SM_LOCKOUT' });
    await requestPhoneOtp(db, config, { phone }, { otpGenerator: () => '654321', sendSms });

    for (let i = 0; i < 5; i += 1) {
      await assert.rejects(
        () => verifyPhoneOtp(db, config, { phone, otp: '000000' }),
        (err) => err.status === 401 && err.code === 'invalid_otp'
      );
    }

    const lockRow = db
      .prepare('SELECT attempts FROM phone_otps WHERE phone = ? ORDER BY created_at DESC LIMIT 1')
      .get(phone);
    assert.equal(Number(lockRow?.attempts), 5);

    // 6th attempt even with the exact right OTP must be rejected with 429 otp_attempts_exceeded
    await assert.rejects(
      () => verifyPhoneOtp(db, config, { phone, otp: '654321' }),
      (err) => err.status === 429 && err.code === 'otp_attempts_exceeded'
    );

    // 2. Expired OTP is durably marked consumed_at after rejected verification
    const phoneExp = '+919820099999';
    await requestPhoneOtp(db, config, { phone: phoneExp }, { otpGenerator: () => '123456', sendSms });
    db.prepare('UPDATE phone_otps SET expires_at = ? WHERE phone = ?').run(
      new Date(Date.now() - 60_000).toISOString(),
      phoneExp
    );
    await assert.rejects(
      () => verifyPhoneOtp(db, config, { phone: phoneExp, otp: '123456' }),
      (err) => err.status === 400 && err.code === 'otp_expired'
    );
    const expRow = db
      .prepare('SELECT consumed_at FROM phone_otps WHERE phone = ? ORDER BY created_at DESC LIMIT 1')
      .get(phoneExp);
    assert.ok(expRow?.consumed_at, 'Expired OTP should remain consumed after rejection');

    // 3. Unverified Google OAuth email is rejected with 403 oauth_email_unverified
    await assert.rejects(
      () =>
        authenticateGoogleUser(db, config, 'dummy-code', {
          exchangeGoogleCode: async () => ({
            sub: 'google-sub-unverified',
            email: 'unverified@example.com',
            name: 'Unverified User',
            email_verified: false,
          }),
        }),
      (err) => err.status === 403 && err.code === 'oauth_email_unverified'
    );

    // Login Store A for authenticated API security checks
    const clientA = createCookieClient(baseUrl);
    const loginRes = await clientA.request('/api/auth/login', {
      method: 'POST',
      includeCsrf: false,
      body: { email: demo.email, password: demo.password },
    });
    assert.equal(loginRes.res.status, 200);

    // Capture Set-Cookie from clientA manually for multipart upload
    const loginRaw = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: demo.email, password: demo.password }),
    });
    const rawCookies = parseSetCookies(loginRaw);
    const cookieStr = Array.from(rawCookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    const csrfToken = rawCookies.get('dukaan_csrf');

    // 4a. Upload real PNG magic bytes; server saves scan (returns 503 ocr_not_configured with storedFile)
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const form = new FormData();
    form.append('file', new Blob([pngBytes], { type: 'image/png' }), 'bill.png');
    const scanRes = await fetch(`${baseUrl}/api/purchase-receipts/scan`, {
      method: 'POST',
      headers: {
        Cookie: cookieStr,
        'X-CSRF-Token': csrfToken,
      },
      body: form,
    });
    assert.equal(scanRes.status, 503);
    const scanJson = await scanRes.json();
    const relativePath = scanJson?.storedFile?.relativePath;
    assert.ok(relativePath, 'storedFile.relativePath should be returned on unconfigured OCR');

    // 4b. Spoofed fileMime ('text/html') must be ignored and overridden with verified MIME ('image/png')
    const spoofConfirm = await fetch(`${baseUrl}/api/purchase-receipts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieStr,
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({
        supplierName: 'Security Supply Co',
        billNumber: 'SEC-001',
        billDate: '2026-12-01',
        items: [{ name: 'Rice Bag', qty: 1, rate: 500 }],
        paymentStatus: 'paid',
        paymentMethod: 'cash',
        filePath: relativePath,
        fileMime: 'text/html',
        fileOriginalName: 'evil.html',
      }),
    });
    assert.equal(spoofConfirm.status, 201);
    const spoofConfirmJson = await spoofConfirm.json();
    assert.equal(spoofConfirmJson.receipt.fileMime, 'image/png');

    // 4c. GET /files/:id returns Content-Type: image/png, nosniff, and sandbox CSP
    const fileRes = await fetch(`${baseUrl}/api/purchase-receipts/files/${spoofConfirmJson.receipt.id}`, {
      headers: { Cookie: cookieStr },
    });
    assert.equal(fileRes.status, 200);
    assert.ok(String(fileRes.headers.get('content-type') || '').includes('image/png'));
    assert.equal(fileRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(fileRes.headers.get('content-security-policy'), "default-src 'none'; sandbox");

    // 4d. Path traversal / invalid token rejected on /temp-files/:token
    const badTokenRes = await fetch(`${baseUrl}/api/purchase-receipts/temp-files/..%2Fsecret.txt`, {
      headers: { Cookie: cookieStr },
    });
    assert.equal(badTokenRes.status, 400);
    const badTokenJson = await badTokenRes.json();
    assert.equal(badTokenJson.error, 'invalid_token');

    // 4e. Invalid calendar date, malformed GSTIN & paidPaise > grandTotalPaise rejected with 400
    const badDateRes = await clientA.request('/api/purchase-receipts', {
      method: 'POST',
      body: {
        supplierName: 'Date Test Co',
        billDate: '2026-02-31',
        items: [{ name: 'Oil', qty: 1, rate: 100 }],
      },
    });
    assert.equal(badDateRes.res.status, 400);
    assert.equal(badDateRes.data.error, 'invalid_bill_date');

    const badSupGstinRes = await clientA.request('/api/purchase-receipts', {
      method: 'POST',
      body: {
        supplierName: 'GSTIN Test Co',
        supplierGstin: 'BADGSTIN',
        billDate: '2026-12-01',
        items: [{ name: 'Oil', qty: 1, rate: 100 }],
      },
    });
    assert.equal(badSupGstinRes.res.status, 400);
    assert.equal(badSupGstinRes.data.error, 'invalid_gstin');

    const overPaidRes = await clientA.request('/api/purchase-receipts', {
      method: 'POST',
      body: {
        supplierName: 'Overpay Test Co',
        billDate: '2026-12-01',
        items: [{ name: 'Oil', qty: 1, rate: 100 }],
        paymentStatus: 'partial',
        paidPaise: 50000,
      },
    });
    assert.equal(overPaidRes.res.status, 400);
    assert.equal(overPaidRes.data.error, 'invalid_paid_amount');

    // 5. Zero-total sales invoice returns 400 invalid_invoice_total
    const zeroInvRes = await clientA.request('/api/invoices', {
      method: 'POST',
      body: {
        items: [{ name: 'Freebie', qty: 1, rate: 0 }],
      },
    });
    assert.equal(zeroInvRes.res.status, 400);
    assert.equal(zeroInvRes.data.error, 'invalid_invoice_total');

    // 6. Reminder channel switches cleanly from whatsapp back to sms
    const setWa = await clientA.request('/api/reminders/settings', {
      method: 'PATCH',
      body: { channel: 'whatsapp' },
    });
    assert.equal(setWa.res.status, 200);
    assert.equal(setWa.data.settings.channel, 'whatsapp');

    const setSms = await clientA.request('/api/reminders/settings', {
      method: 'PATCH',
      body: { channel: 'sms' },
    });
    assert.equal(setSms.res.status, 200);
    assert.equal(setSms.data.settings.channel, 'sms');

    // 7. CORS 403 does not reflect attacker Origin
    const corsRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://evil-attacker.example' },
    });
    assert.equal(corsRes.status, 403);
    const corsBody = await corsRes.text();
    assert.ok(!corsBody.includes('evil-attacker.example'), 'CORS error should not reflect Origin');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
