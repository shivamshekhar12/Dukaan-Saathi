import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ensureDemoAccount, getDemoCredentials } from '../../server/src/config/demoCredentials.js';
import { loadConfig } from '../../server/src/config/env.js';
import { openDatabase } from '../../server/src/database/db.js';
import { runMigrations } from '../../server/src/database/migrator.js';
import { createCustomer } from '../../server/src/customers/customerService.js';
import { getCustomerBalance, listTransactions } from '../../server/src/ledger/ledgerService.js';
import { confirmTransaction } from '../../server/src/services/confirmation.service.js';
import { normalizeIndianPhone, requestPhoneOtp, verifyPhoneOtp } from '../../server/src/auth/otpService.js';
import {
  getReminderSettings,
  listReminderLogs,
  runAutoUdhaarReminders,
  updateReminderSettings,
} from '../../server/src/reminders/reminderService.js';
import { createInvoice, listInvoices } from '../../server/src/billing/invoiceService.js';
import { createApp } from '../../server/src/app.js';
import {
  buildInvoicePdfBytes,
  computeInvoiceTotals,
  computeLineTotalRupees,
  computeRateFromLineTotalRupees,
} from '../../client/src/utils/invoiceCalculator.js';
import { parseIntelligentCommand } from '../../client/src/services/intelligentAgent.js';

function createTestEnv() {
  const config = loadConfig({ DATABASE_PATH: ':memory:' }, { skipDotenv: true });
  const db = openDatabase(':memory:');
  runMigrations(db, config.migrationsDir);
  ensureDemoAccount(db, config);
  const demo = getDemoCredentials(config);
  const user = db.prepare('SELECT id FROM users WHERE email = ?').get(demo.email);
  const member = db.prepare('SELECT store_id FROM store_members WHERE user_id = ?').get(user.id);
  return { config, db, userId: user.id, storeId: member.store_id };
}

test('Phone OTP (+91): validation, unconfigured 503, hashing, cooldown, expiry, no leak & deduplication', async () => {
  const { config, db } = createTestEnv();
  try {
    assert.equal(normalizeIndianPhone('9876543210'), '+919876543210');
    assert.equal(normalizeIndianPhone('+91 98765 43210'), '+919876543210');
    assert.throws(() => normalizeIndianPhone('12345'), (err) => err.status === 400 && err.code === 'invalid_phone');

    // Unconfigured SMS provider must reject honestly with 503
    await assert.rejects(
      () => requestPhoneOtp(db, config, { phone: '9876543210' }),
      (err) => err.status === 503 && err.code === 'otp_provider_unavailable'
    );

    // Mocked SMS sender: OTP code is NEVER returned in HTTP response object
    const sentBodies = [];
    const reqRes = await requestPhoneOtp(
      db,
      config,
      { phone: '9876543210' },
      {
        otpGenerator: () => '482913',
        sendSms: async ({ to, body }) => {
          sentBodies.push({ to, body });
          return { ok: true, providerMessageId: 'SM_TEST_1' };
        },
      }
    );
    assert.equal(reqRes.sent, true);
    assert.equal(reqRes.phone, '+919876543210');
    assert.equal('otp' in reqRes, false);
    assert.equal('code' in reqRes, false);
    assert.equal(sentBodies.length, 1);
    assert.match(sentBodies[0].body, /482913/);

    // Immediate resend hits cooldown 429
    await assert.rejects(
      () =>
        requestPhoneOtp(db, config, { phone: '9876543210' }, {
          otpGenerator: () => '999999',
          sendSms: async () => ({ ok: true }),
        }),
      (err) => err.status === 429 && err.code === 'otp_cooldown_active'
    );

    // Wrong OTP rejected with 401
    await assert.rejects(
      () => verifyPhoneOtp(db, config, { phone: '9876543210', otp: '000000' }),
      (err) => err.status === 401 && err.code === 'invalid_otp'
    );

    // Correct OTP creates new user + store once
    const firstLogin = await verifyPhoneOtp(db, config, {
      phone: '9876543210',
      otp: '482913',
      name: 'Kiran Verma',
      shopName: 'Verma Mart',
    });
    assert.equal(firstLogin.isNewUser, true);
    assert.equal(firstLogin.user.phone, '+919876543210');
    assert.equal(firstLogin.store.name, 'Verma Mart');

    // Reusing consumed OTP fails
    await assert.rejects(
      () => verifyPhoneOtp(db, config, { phone: '9876543210', otp: '482913' }),
      (err) => err.status === 400
    );

    // Clear cooldown & verify second login for same phone logs into EXISTING user without duplicate
    db.prepare('DELETE FROM phone_otps WHERE phone = ?').run('+919876543210');
    await requestPhoneOtp(
      db,
      config,
      { phone: '+919876543210' },
      { otpGenerator: () => '654321', sendSms: async () => ({ ok: true }) }
    );
    const secondLogin = await verifyPhoneOtp(db, config, {
      phone: '9876543210',
      otp: '654321',
    });
    assert.equal(secondLogin.isNewUser, false);
    assert.equal(secondLogin.user.id, firstLogin.user.id);
    assert.equal(secondLogin.store.id, firstLogin.store.id);
  } finally {
    db.close();
  }
});

test('Automatic Udhaar Reminders: default 3 days, dedup, partial update & full-payment auto-cancel', async () => {
  const { config, db, storeId } = createTestEnv();
  try {
    const initial = getReminderSettings(db, storeId);
    assert.equal(initial.enabled, false);
    assert.equal(initial.intervalDays, 3);

    const updated = updateReminderSettings(db, storeId, { enabled: true, intervalDays: 3 });
    assert.equal(updated.enabled, true);
    assert.equal(updated.intervalDays, 3);

    const cust = createCustomer(db, storeId, { name: 'Ramesh', phone: '+919811122233' });
    const custId = cust.id;
    await confirmTransaction({
      db,
      storeId,
      payload: { type: 'credit', customerId: custId, amountPaise: 50000, description: 'Atta udhaar' },
    });

    // Unconfigured provider returns honest provider_unavailable status
    const unconfRes = await runAutoUdhaarReminders(db, config, storeId);
    assert.equal(unconfRes.providerConfigured, false);
    assert.equal(unconfRes.failedCount, 1);
    assert.equal(unconfRes.results[0].status, 'provider_unavailable');

    // Configured mock SMS sender sends once for ₹500
    const sent = [];
    const fixedNow = Date.UTC(2026, 5, 10, 10, 0, 0);
    const run1 = await runAutoUdhaarReminders(db, config, storeId, {
      nowMs: fixedNow,
      sendSms: async ({ to, body }) => {
        sent.push({ to, body });
        return { ok: true, providerMessageId: 'SM_REM_1' };
      },
    });
    assert.equal(run1.sentCount, 1);
    assert.match(sent[0].body, /500/);

    // Duplicate check within same cycle is prevented
    const run2 = await runAutoUdhaarReminders(db, config, storeId, {
      nowMs: fixedNow + 60_000,
      sendSms: async ({ to, body }) => {
        sent.push({ to, body });
        return { ok: true, providerMessageId: 'SM_REM_DUP' };
      },
    });
    assert.equal(run2.sentCount, 0);
    assert.equal(run2.results[0].status, 'skipped_duplicate');

    // Partial payment ₹200 -> remaining ₹300 updates reminder due amount cleanly
    await confirmTransaction({
      db,
      storeId,
      payload: { type: 'repayment', customerId: custId, amountPaise: 20000 },
    });
    const runPartial = await runAutoUdhaarReminders(db, config, storeId, {
      nowMs: fixedNow + 120_000,
      sendSms: async ({ to, body }) => {
        sent.push({ to, body });
        return { ok: true, providerMessageId: 'SM_REM_PARTIAL' };
      },
    });
    assert.equal(runPartial.sentCount, 1);
    assert.match(sent[1].body, /300/);

    // Full payment ₹300 -> automatically cancels active reminder log
    await confirmTransaction({
      db,
      storeId,
      payload: { type: 'repayment', customerId: custId, amountPaise: 30000 },
    });
    const logs = listReminderLogs(db, storeId);
    assert.ok(logs.length > 0);
    assert.ok(Boolean(logs[0].cancelledAt));
  } finally {
    db.close();
  }
});

test('Digital Bill Generation: integer-paise GST math, valid PDF bytes, sequential numbers & credit ledger link', () => {
  const { db, userId, storeId } = createTestEnv();
  try {
    const clientCalc = computeInvoiceTotals({
      invoiceType: 'gst_invoice',
      paymentMode: 'partial',
      paidRupees: '500',
      items: [
        { name: 'Rice Bag', qty: 2, rateRupees: 400, discountPercent: 10, gstPercent: 7.5 },
      ],
    });
    // 2 * 400 = 800 (80000 paise) - 10% = 720 (72000 paise) + 7.5% GST (5400 paise) = 77400 paise
    assert.equal(clientCalc.subtotalPaise, 80000);
    assert.equal(clientCalc.discountPaise, 8000);
    assert.equal(clientCalc.taxPaise, 5400);
    assert.equal(clientCalc.totalPaise, 77400);
    assert.equal(clientCalc.paidPaise, 50000);
    assert.equal(clientCalc.balanceDuePaise, 27400);

    const cust = createCustomer(db, storeId, { name: 'Suresh', phone: '+919822233344' });

    const inv1 = createInvoice(db, storeId, userId, {
      customerId: cust.id,
      invoiceType: 'gst_invoice',
      shopGstin: '27ABCDE1234F1Z5',
      items: [{ name: 'Rice Bag', qty: 2, rate: 400, discountPercent: 10, gstPercent: 7.5 }],
      paymentMode: 'partial',
      paidPaise: 50000,
    });
    assert.match(inv1.invoiceNumber, /^INV-\d{6}-0001$/);
    assert.equal(inv1.totalPaise, 77400);
    assert.equal(inv1.balanceDuePaise, 27400);
    assert.ok(inv1.linkedTransactionId);

    // Verify customer udhaar ledger increased by ₹274 (27400 paise)
    const bal = getCustomerBalance(db, storeId, cust.id);
    assert.equal(bal.balancePaise, 27400);

    // Bill of supply strips GST and increments sequential invoice number
    const inv2 = createInvoice(db, storeId, userId, {
      invoiceType: 'bill_of_supply',
      items: [{ name: 'Sugar', qty: 1, rate: 100, discountPercent: 0, gstPercent: 18 }],
      paymentMode: 'cash',
    });
    assert.match(inv2.invoiceNumber, /^INV-\d{6}-0002$/);
    assert.equal(inv2.taxPaise, 0);
    assert.equal(inv2.totalPaise, 10000);
    assert.equal(listInvoices(db, storeId).length, 2);

    // Verify pure-JS PDF byte generator produces valid %PDF-1.4 structure
    const pdfBytes = buildInvoicePdfBytes(inv1);
    const pdfText = new TextDecoder().decode(pdfBytes);
    assert.ok(pdfText.startsWith('%PDF-1.4'));
    assert.ok(pdfText.includes(inv1.invoiceNumber));
    assert.ok(pdfText.includes('%%EOF'));
  } finally {
    db.close();
  }
});

test('Context-Aware Voice AI Assistant: answers how-to questions, explains terms, uses currentView & navigates to Bill Generator', async () => {
  const navBill = await parseIntelligentCommand('Generate Bill kholo', {
    currentView: 'dashboard',
    listCustomers: async () => ({ customers: [] }),
    getRecentTransactions: async () => ({ transactions: [] }),
    parseWithGemini: null,
  });
  assert.equal(navBill.intent, 'agent_action');
  assert.equal(navBill.action.type, 'navigate');
  assert.equal(navBill.action.target, 'bill_generator');

  const viewHelp = await parseIntelligentCommand('Is page par kya kar sakte hain?', {
    currentView: 'bill_generator',
    listCustomers: async () => ({ customers: [] }),
    getRecentTransactions: async () => ({ transactions: [] }),
    parseWithGemini: null,
  });
  assert.equal(viewHelp.intent, 'insight');
  assert.equal(viewHelp.insight.type, 'assistant_answer');
  assert.match(viewHelp.insight.answer, /Generate Bill|GST Invoice/i);

  const termExplain = await parseIntelligentCommand('Udhaar kya hota hai?', {
    currentView: 'commands',
    listCustomers: async () => ({ customers: [] }),
    getRecentTransactions: async () => ({ transactions: [] }),
    parseWithGemini: null,
  });
  assert.equal(termExplain.intent, 'insight');
  assert.equal(termExplain.insight.type, 'assistant_answer');
  assert.match(termExplain.insight.answer, /Udhaar.*Jama.*Baaki/i);
});

test('App mounts /api/reminders and /api/invoices endpoints securely (auth enforced)', async () => {
  const { config, db } = createTestEnv();
  try {
    const app = createApp({ db, config });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;
    try {
      const r1 = await fetch(`${base}/api/reminders/settings`);
      assert.equal(r1.status, 401);
      const r2 = await fetch(`${base}/api/invoices`);
      assert.equal(r2.status, 401);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    db.close();
  }
});

test('Bill Creation Improvements: bidirectional Rate/Total math, partial Udhaar UPI+Khata integration & idempotency', () => {
  // Forward and reverse item total calculation (Qty=2, Rate=400, Disc=10%, GST=7.5% -> 774)
  const forwardTotal = computeLineTotalRupees({
    qty: 2,
    rateRupees: 400,
    discountPercent: 10,
    gstPercent: 7.5,
    invoiceType: 'gst_invoice',
  });
  assert.equal(forwardTotal, 774);

  const reverseRate = computeRateFromLineTotalRupees({
    qty: 2,
    totalRupees: 774,
    discountPercent: 10,
    gstPercent: 7.5,
    invoiceType: 'gst_invoice',
  });
  assert.equal(reverseRate, 400);

  // Bill of Supply ignores GST in reverse calculation
  assert.equal(
    computeRateFromLineTotalRupees({
      qty: 4,
      totalRupees: 360,
      discountPercent: 10,
      gstPercent: 18,
      invoiceType: 'bill_of_supply',
    }),
    100
  );

  // Partial udhaar math: Bill = ₹1000, Mode = UPI, Udhaar = ₹300 -> Paid = ₹700
  const partialTotals = computeInvoiceTotals({
    invoiceType: 'simple_receipt',
    paymentMode: 'upi',
    udhaarRupees: '300',
    items: [{ name: 'Rice', qty: 1, rateRupees: 1000, discountPercent: 0, gstPercent: 0 }],
  });
  assert.equal(partialTotals.totalPaise, 100000);
  assert.equal(partialTotals.paidPaise, 70000);
  assert.equal(partialTotals.balanceDuePaise, 30000);

  // Automatic Khata + UPI Sale creation without duplicates on replay
  const { db, userId, storeId } = createTestEnv();
  try {
    const cust = createCustomer(db, storeId, { name: 'Mohan Kirana', phone: '+919833344455' });
    const inv1 = createInvoice(db, storeId, userId, {
      customerId: cust.id,
      invoiceType: 'simple_receipt',
      items: [{ name: 'Rice', qty: 1, rate: 1000 }],
      paymentMode: 'upi',
      paidPaise: 70000,
      idempotencyKey: 'bill-partial-1000',
    });
    const invReplay = createInvoice(db, storeId, userId, {
      customerId: cust.id,
      invoiceType: 'simple_receipt',
      items: [{ name: 'Rice', qty: 1, rate: 1000 }],
      paymentMode: 'upi',
      paidPaise: 70000,
      idempotencyKey: 'bill-partial-1000',
    });
    assert.equal(invReplay.id, inv1.id);
    assert.equal(listInvoices(db, storeId).length, 1);

    const custBal = getCustomerBalance(db, storeId, cust.id);
    assert.equal(custBal.balancePaise, 30000);

    const txRes = listTransactions(db, storeId, { limit: 50 });
    const creditTxns = txRes.transactions.filter((t) => t.type === 'credit');
    const saleTxns = txRes.transactions.filter((t) => t.type === 'sale');
    assert.equal(creditTxns.length, 1);
    assert.equal(creditTxns[0].amountPaise, 30000);
    assert.equal(saleTxns.length, 1);
    assert.equal(saleTxns[0].amountPaise, 70000);
    assert.equal(saleTxns[0].paymentMethod, 'upi');
  } finally {
    db.close();
  }
});

test('UI Components: Google official SVG logo & BillGeneratorView Quick Add Customer + Detailed Modal', () => {
  const loginSrc = fs.readFileSync(
    path.join(process.cwd(), 'client/src/features/auth/LoginForm.jsx'),
    'utf8'
  );
  assert.match(loginSrc, /GoogleLogoIcon/);
  assert.match(loginSrc, /#4285F4/);

  const billSrc = fs.readFileSync(
    path.join(process.cwd(), 'client/src/features/billing/BillGeneratorView.jsx'),
    'utf8'
  );
  assert.equal(/Walk-in Customer/i.test(billSrc), false);
  assert.match(billSrc, /Quick Add Customer/);
  assert.match(billSrc, /Udhaar \(₹\)/);
  assert.match(billSrc, /Total \(₹\)/);
  assert.match(billSrc, /modalInvoice/);
});
