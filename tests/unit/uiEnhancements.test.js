import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createCustomer, listCustomers } from '../../server/src/customers/customerService.js';
import { loadConfig } from '../../server/src/config/env.js';
import { openDatabase } from '../../server/src/database/db.js';
import { runMigrations } from '../../server/src/database/migrator.js';
import { createTransaction, reverseTransaction } from '../../server/src/ledger/ledgerService.js';
import { getExtendedDailySummary } from '../../server/src/summaries/dailySummary.service.js';
import { getIstDateString } from '../../server/src/summaries/time.js';

const ROOT = process.cwd();

function readClient(rel) {
  return fs.readFileSync(path.join(ROOT, 'client', 'src', rel), 'utf8');
}

describe('UI Redesign & Feature Enhancements', () => {
  it('Login page removes API Ready, places DukaanSaathiLogo outside card, and adds Eye/EyeOff password toggle', () => {
    const authLayout = readClient('layouts/AuthLayout.jsx');
    const loginForm = readClient('features/auth/LoginForm.jsx');

    assert.equal(authLayout.includes('API Ready'), false);
    assert.equal(authLayout.includes('API Offline'), false);
    assert.match(authLayout, /ds-auth-brand/);
    assert.match(authLayout, /DukaanSaathiLogo/);
    assert.ok(
      authLayout.indexOf('ds-auth-brand') < authLayout.indexOf('ds-auth-card'),
      'Logo must appear above and outside ds-auth-card'
    );

    assert.match(loginForm, /EyeOff/);
    assert.match(loginForm, /showPassword/);
    assert.match(loginForm, /Hide password/);
    assert.match(loginForm, /Show password/);
  });

  it('Navigation uses Speak, Dashboard, Khata, Setting with Lucide icons', () => {
    const appShell = readClient('layouts/AppShell.jsx');
    assert.match(appShell, /lucide-react/);
    assert.match(appShell, /label:\s*'Speak'/);
    assert.match(appShell, /label:\s*'Dashboard'/);
    assert.match(appShell, /label:\s*'Khata'/);
    assert.match(appShell, /label:\s*'Setting'/);
  });

  it('Voice assistant, conversational modal, manual entry, and Khata messaging features are wired', () => {
    const appSrc = readClient('App.jsx');
    const voiceSrc = readClient('features/voice/VoiceControls.jsx');
    const txModalSrc = readClient('features/commands/TransactionModal.jsx');
    const manualModalSrc = readClient('features/commands/ManualTransactionModal.jsx');
    const contactBtnSrc = readClient('features/customers/ContactImportButton.jsx');
    const khataChatSrc = readClient('features/ledger/KhataConversation.jsx');

    assert.match(voiceSrc, /Idle/);
    assert.match(voiceSrc, /Listening/);
    assert.match(voiceSrc, /Processing/);
    assert.match(voiceSrc, /Clarification/);
    assert.match(voiceSrc, /Confirmation/);
    assert.match(voiceSrc, /Success/);
    assert.match(voiceSrc, /Error/);

    assert.match(txModalSrc, /Koi baat nahi/);
    assert.match(txModalSrc, /General Items/);
    assert.match(manualModalSrc, /UPI Sale/);
    assert.match(manualModalSrc, /Cash Sale/);
    assert.match(appSrc, /Ho gaya! Transaction successfully save ho gaya\./);
    assert.match(appSrc, /Undo/);

    assert.match(contactBtnSrc, /navigator\.contacts\.select/);
    assert.match(khataChatSrc, /ds-chat-row--left/);
    assert.match(khataChatSrc, /ds-chat-row--right/);
    assert.match(khataChatSrc, /formatIstDateSeparator/);
    const dtUtilsSrc = readClient('services/dateTimeUtils.js');
    assert.match(dtUtilsSrc, /Today/);
    assert.match(dtUtilsSrc, /Yesterday/);
  });

  it('Backend tracks paymentMethod (cash/upi), lastTransactionAt, purchases, and outstanding udhaar accurately', () => {
    const config = loadConfig({ DATABASE_PATH: ':memory:' }, { skipDotenv: true });
    const db = openDatabase(':memory:');
    try {
      runMigrations(db, config.migrationsDir);
      db.prepare('INSERT INTO stores (id, name, created_at) VALUES (?, ?, ?)').run(
        'store-1',
        'Test Store',
        new Date().toISOString()
      );

      const cust = createCustomer(db, 'store-1', { name: 'Ramesh', phone: '9876543210' });
      createTransaction(db, 'store-1', {
        type: 'credit',
        customerId: cust.id,
        amountPaise: 50000,
        description: 'Atta',
      });
      const upiSale = createTransaction(db, 'store-1', {
        type: 'sale',
        amountPaise: 25000,
        description: 'Milk',
        paymentMethod: 'upi',
      });
      createTransaction(db, 'store-1', {
        type: 'sale',
        amountPaise: 15000,
        description: 'Sugar',
        paymentMethod: 'cash',
      });
      createTransaction(db, 'store-1', {
        type: 'purchase',
        amountPaise: 40000,
        description: 'Wholesale stock',
      });

      const list = listCustomers(db, 'store-1', {});
      assert.equal(list.customers.length, 1);
      assert.ok(list.customers[0].lastTransactionAt);
      assert.equal(list.customers[0].balancePaise, 50000);

      const summary = getExtendedDailySummary(db, 'store-1', getIstDateString());
      assert.equal(summary.sales_paise, 40000);
      assert.equal(summary.upi_sales_paise, 25000);
      assert.equal(summary.cash_sales_paise, 15000);
      assert.equal(summary.credit_paise, 50000);
      assert.equal(summary.purchases_paise, 40000);
      assert.equal(summary.total_outstanding_udhaar_paise, 50000);

      // Reversing a UPI sale must subtract from upi_sales_paise, not cash_sales_paise
      reverseTransaction(db, 'store-1', upiSale.transaction.id, {
        description: 'Wrong UPI amount',
      });
      const afterRev = getExtendedDailySummary(db, 'store-1', getIstDateString());
      assert.equal(afterRev.sales_paise, 15000);
      assert.equal(afterRev.upi_sales_paise, 0);
      assert.equal(afterRev.cash_sales_paise, 15000);
    } finally {
      db.close();
    }
  });

  it('SuppliersView renders Edit Supplier modal unconditionally, and PurchaseBillWorkspace + Digital Slip enhancements are wired', () => {
    const suppliersSrc = readClient('features/suppliers/SuppliersView.jsx');
    const detailBranchIdx = suppliersSrc.indexOf('selectedSupplier && selectedBalance ?');
    const formModalIdx = suppliersSrc.indexOf('aria-label="Supplier Form"');
    assert.ok(detailBranchIdx > 0, 'SuppliersView should render detail branch');
    assert.ok(formModalIdx > detailBranchIdx, 'Supplier Form modal must render outside detail branch so Edit Supplier opens immediately');

    const purchaseSrc = readClient('features/billing/PurchaseBillWorkspace.jsx');
    assert.match(purchaseSrc, /Drag & drop your bill here or browse files/);
    assert.match(purchaseSrc, /onDragOver=\{handleDropzoneDragOver\}/);
    assert.match(purchaseSrc, /onDrop=\{handleDropzoneDrop\}/);
    assert.match(purchaseSrc, /validatePurchaseUploadFile/);
    assert.match(purchaseSrc, /ds-extracted-table/);
    assert.match(purchaseSrc, /ds-catalog-table/);
    assert.match(purchaseSrc, /Spend \(₹\)/);
    assert.match(purchaseSrc, /Receipts/);

    const voucherSrc = readClient('features/billing/PurchaseVoucherView.jsx');
    assert.match(voucherSrc, /TAX INVOICE \/ PURCHASE VOUCHER/);
    assert.match(voucherSrc, /ds-voucher-paper/);
    assert.match(voucherSrc, /Slip/);
    assert.match(voucherSrc, /Photo/);
  });
});
