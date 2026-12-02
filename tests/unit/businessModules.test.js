import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addCashbookEntry,
  addSupplier,
  addSupplierTransaction,
  archiveProduct,
  archiveSupplier,
  clearBusinessMemoryCache,
  computeCashbookSummary,
  computeSupplierPayablePaise,
  disableAppLockPin,
  exportBusinessBackup,
  importBusinessBackup,
  loadBusinessData,
  markStaffAttendance,
  permanentlyDeleteFromRecycleBin,
  recordSalaryPayment,
  recordStockMovement,
  restoreFromRecycleBin,
  saveAttachment,
  saveProduct,
  saveStaffMember,
  setAppLockPin,
  setOpeningCashBalance,
  verifyAppLockPin,
} from '../../client/src/services/businessStore.js';
import { formatInrFromPaise, t } from '../../client/src/services/i18n.js';
import { parseIntelligentCommand } from '../../client/src/services/intelligentAgent.js';
import { buildDefaultReminderText, sanitizePhoneForTel } from '../../client/src/utils/phoneUtils.js';

test('Business Store: supplier ledger isolation, payable balance & cash out linkage', async () => {
  clearBusinessMemoryCache();
  const uid = 'u-test-1';
  const storeId = 'store-test-1';

  const sup = await addSupplier(uid, storeId, { name: 'Sharma Traders', phone: '9876543210' });
  await addSupplierTransaction(uid, storeId, {
    supplierId: sup.id,
    type: 'purchase',
    amountPaise: 50000,
    paymentMethod: 'credit',
    notes: 'Wheat bags',
  });
  await addSupplierTransaction(uid, storeId, {
    supplierId: sup.id,
    type: 'payment',
    amountPaise: 20000,
    paymentMethod: 'cash',
    notes: 'Part payment',
  });

  const data = await loadBusinessData(uid, storeId);
  const bal = computeSupplierPayablePaise(sup.id, data.supplierTransactions);
  assert.equal(bal.totalPurchasePaise, 50000);
  assert.equal(bal.totalPaidPaise, 20000);
  assert.equal(bal.payablePaise, 30000);
  // Cash supplier payment creates a matching Cash Out cashbook entry
  assert.equal(data.cashbookEntries.length, 1);
  assert.equal(data.cashbookEntries[0].direction, 'out');
  assert.equal(data.cashbookEntries[0].amountPaise, 20000);
});

test('Business Store: inventory stock-in/out & duplicate deduction guard', async () => {
  clearBusinessMemoryCache();
  const uid = 'u-inv';
  const storeId = 'store-inv';

  const prod = await saveProduct(uid, storeId, {
    name: 'Maggi',
    unit: 'pkt',
    currentStock: 10,
    lowStockThreshold: 5,
    sellingPricePaise: 1400,
  });

  const m1 = await recordStockMovement(uid, storeId, {
    productId: prod.id,
    direction: 'out',
    qty: 3,
    linkedTransactionId: 'tx-100',
  });
  assert.equal(m1.product.currentStock, 7);
  assert.equal(m1.duplicateSkipped, false);

  // Re-running with same linkedTransactionId must not deduct twice
  const m2 = await recordStockMovement(uid, storeId, {
    productId: prod.id,
    direction: 'out',
    qty: 3,
    linkedTransactionId: 'tx-100',
  });
  assert.equal(m2.duplicateSkipped, true);
  assert.equal(m2.product.currentStock, 7);

  await archiveProduct(uid, storeId, prod.id);
  await restoreFromRecycleBin(uid, storeId, 'product', prod.id);
  const afterRestore = await loadBusinessData(uid, storeId);
  assert.equal(afterRestore.products[0].archivedAt, null);
  assert.equal(afterRestore.recycleBin.length, 0);
});

test('Business Store: Cashbook strictly counts cash only & excludes UPI/Udhaar/reversals safely', async () => {
  clearBusinessMemoryCache();
  const uid = 'u-cb';
  const storeId = 'store-cb';

  await setOpeningCashBalance(uid, storeId, 100000); // ₹1,000
  await addCashbookEntry(uid, storeId, {
    direction: 'out',
    amountPaise: 15000, // ₹150
    category: 'Chai',
    occurredAt: '2026-12-02T10:00:00.000Z',
  });
  const biz = await loadBusinessData(uid, storeId);

  const summary = computeCashbookSummary({
    openingCashPaise: biz.openingCashPaise,
    cashbookEntries: biz.cashbookEntries,
    transactions: [
      { id: '1', type: 'sale', paymentMethod: 'cash', amountPaise: 50000, occurredAt: '2026-12-02T09:00:00.000Z' },
      { id: '2', type: 'sale', paymentMethod: 'upi', amountPaise: 80000, description: '[UPI] Tea', occurredAt: '2026-12-02T09:30:00.000Z' },
      { id: '3', type: 'credit', amountPaise: 40000, occurredAt: '2026-12-02T09:45:00.000Z' },
      { id: '4', type: 'repayment', paymentMethod: 'cash', amountPaise: 20000, occurredAt: '2026-12-02T10:15:00.000Z' },
    ],
  });

  // Opening 1000 + Cash Sale 500 + Cash Repay 200 - Chai 150 = ₹1,550 (155000 paise)
  assert.equal(summary.currentCashInHandPaise, 155000);
});

test('Business Store: multi-business isolation, backup/restore, PIN lock & staff management', async () => {
  clearBusinessMemoryCache();
  await addSupplier('u1', 'store-a', { name: 'Store A Wholesaler' });
  const storeBData = await loadBusinessData('u1', 'store-b');
  assert.equal(storeBData.suppliers.length, 0);

  const staff = await saveStaffMember('u1', 'store-a', { name: 'Raju', role: 'cashier', monthlySalaryPaise: 800000 });
  await markStaffAttendance('u1', 'store-a', { staffId: staff.id, date: '2026-12-02', status: 'present' });
  await recordSalaryPayment('u1', 'store-a', { staffId: staff.id, amountPaise: 800000, status: 'paid' });
  await saveAttachment('u1', 'store-a', 'tx-img-1', 'data:image/jpeg;base64,/9j/4AAQ');

  // Recycle bin archive + permanent delete
  const supA = (await loadBusinessData('u1', 'store-a')).suppliers[0];
  await archiveSupplier('u1', 'store-a', supA.id);
  await permanentlyDeleteFromRecycleBin('u1', 'store-a', 'supplier', supA.id);
  assert.equal((await loadBusinessData('u1', 'store-a')).suppliers.length, 0);

  // Salted SHA-256 PIN verification
  await setAppLockPin('u1', 'store-a', '2580');
  assert.equal(await verifyAppLockPin('u1', 'store-a', '2580'), true);
  assert.equal(await verifyAppLockPin('u1', 'store-a', '9999'), false);
  await disableAppLockPin('u1', 'store-a');
  assert.equal(await verifyAppLockPin('u1', 'store-a', 'anything'), true);

  // Backup export & validation on import
  const backup = await exportBusinessBackup('u1', 'store-a', {});
  assert.equal(backup.schemaVersion, 1);
  await assert.rejects(() => importBusinessBackup('u1', 'store-a', { bad: true }), /Invalid/);
  await importBusinessBackup('u1', 'store-b', backup);
  assert.equal((await loadBusinessData('u1', 'store-b')).staff.length, 1);
});

test('i18n, Phone Utils & Intelligent Voice Agent Business Module Commands', async () => {
  assert.equal(t('cash_in_hand', 'hinglish'), 'Cash in Hand (Galla)');
  assert.equal(formatInrFromPaise(125050), '₹1,250.50');
  assert.equal(sanitizePhoneForTel('+91 98765-43210'), '+919876543210');
  assert.equal(sanitizePhoneForTel('abc'), null);
  assert.match(buildDefaultReminderText({ customerName: 'Ramesh', outstandingPaise: 50000, formatRupees: (p) => `₹${p / 100}` }), /₹500/);

  const stockCmd = await parseIntelligentCommand('10 packet Maggi stock mein add karo', {
    listCustomers: async () => ({ customers: [] }),
    parseWithGemini: null,
  });
  assert.equal(stockCmd.intent, 'agent_action');
  assert.equal(stockCmd.action.type, 'add_stock');
  assert.equal(stockCmd.action.qty, 10);
  assert.equal(stockCmd.action.productName, 'Maggi');

  const cashCmd = await parseIntelligentCommand('Cash in hand kitna hai?', {
    listCustomers: async () => ({ customers: [] }),
    parseWithGemini: null,
  });
  assert.equal(cashCmd.action.type, 'navigate');
  assert.equal(cashCmd.action.target, 'cashbook');

  const thresholdCmd = await parseIntelligentCommand('Jin logon ka 1000 se zyada udhaar hai unki list dikhao', {
    listCustomers: async () => ({
      customers: [
        { id: 'c1', name: 'Ramesh', balancePaise: 150000 },
        { id: 'c2', name: 'Mohan', balancePaise: 50000 },
      ],
    }),
    parseWithGemini: null,
  });
  assert.equal(thresholdCmd.intent, 'insight');
  assert.equal(thresholdCmd.insight.customers.length, 1);
  assert.equal(thresholdCmd.insight.customers[0].name, 'Ramesh');
});
