import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';
import test from 'node:test';
import { hashPassword } from '../../server/src/auth/authService.js';
import { getDemoCredentials } from '../../server/src/config/demoCredentials.js';
import { startServer } from '../../server/src/server.js';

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

async function loginClient(baseUrl, email, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200);
  const cookies = parseSetCookies(res);
  const csrf = cookies.get('dukaan_csrf');
  const cookieHeader = `dukaan_session=${cookies.get('dukaan_session')}; dukaan_csrf=${csrf}`;

  return async function api(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const r = await fetch(`${baseUrl}${path}`, {
      ...options,
      method,
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        ...(method !== 'GET' ? { 'X-CSRF-Token': csrf } : {}),
        ...(options.headers || {}),
      },
    });
    return { status: r.status, json: await r.json().catch(() => null) };
  };
}

test('Module 03: ledger rules, balances, reversals, idempotency, immutability, and validation', async () => {
  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
    },
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;
  const demo = getDemoCredentials(ctx.config);

  try {
    // Provision second store & user
    const now = new Date().toISOString();
    const store2Id = crypto.randomUUID();
    const user2Id = crypto.randomUUID();
    ctx.db
      .prepare('INSERT INTO stores (id, name, created_at) VALUES (?, ?, ?)')
      .run(store2Id, 'Other Store', now);
    ctx.db
      .prepare(
        'INSERT INTO users (id, name, email, password_hash, google_subject, created_at) VALUES (?, ?, ?, ?, NULL, ?)'
      )
      .run(user2Id, 'Owner 2', 'other@example.com', hashPassword('otherpass', 10), now);
    ctx.db
      .prepare('INSERT INTO store_members (id, store_id, user_id, role) VALUES (?, ?, ?, ?)')
      .run(crypto.randomUUID(), store2Id, user2Id, 'owner');

    const api = await loginClient(baseUrl, demo.email, demo.password);
    const otherApi = await loginClient(baseUrl, 'other@example.com', 'otherpass');

    const custRes = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Mohan Kirana' }),
    });
    const customerId = custRes.json.customer.id;

    const otherCustRes = await otherApi('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Store 2 Customer' }),
    });
    const otherCustomerId = otherCustRes.json.customer.id;

    // 1. Validation: invalid type, zero, negative, fractional, excessively large amounts
    const invalidInputs = [
      { type: 'udhaar', customerId, amountPaise: 1000 },
      { type: 'credit', customerId, amountPaise: 0 },
      { type: 'credit', customerId, amountPaise: -500 },
      { type: 'credit', customerId, amountPaise: 12.34 },
      { type: 'credit', customerId, amountPaise: 99_999_999_999 },
      { type: 'credit', amountPaise: 1000 }, // missing customerId
      { type: 'repayment', amountPaise: 1000 }, // missing customerId
      { type: 'sale', customerId, amountPaise: 1000 }, // credit sale must be credit, not sale with customerId
      { type: 'expense', customerId, amountPaise: 1000 },
      { type: 'purchase', customerId, amountPaise: 1000 },
    ];
    for (const payload of invalidInputs) {
      const bad = await api('/api/transactions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      assert.equal(bad.status, 400, `Expected 400 for ${JSON.stringify(payload)}`);
    }

    // 2. Credit increases balance (50000 + 30000 = 80000 paise)
    const c1 = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        customerId,
        amountPaise: 50000,
        description: 'Credit sale: Rice & Dal',
        idempotencyKey: 'txn-credit-1',
      }),
    });
    assert.equal(c1.status, 201);
    assert.equal(c1.json.transaction.amountPaise, 50000);
    assert.equal(Number.isInteger(c1.json.transaction.amountPaise), true);

    // Duplicate idempotency key does NOT create duplicate entry
    const c1Dup = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        customerId,
        amountPaise: 50000,
        idempotencyKey: 'txn-credit-1',
      }),
    });
    assert.equal(c1Dup.status, 200);
    assert.equal(c1Dup.json.idempotentReplay, true);
    assert.equal(c1Dup.json.transaction.id, c1.json.transaction.id);

    const c2 = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        customerId,
        amountPaise: 30000,
        description: 'Credit sale: Oil',
      }),
    });
    assert.equal(c2.status, 201);

    // 3. Repayment decreases balance (80000 - 25000 - 10000 = 45000 paise)
    const r1 = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'repayment',
        customerId,
        amountPaise: 25000,
      }),
    });
    assert.equal(r1.status, 201);

    const r2 = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'repayment',
        customerId,
        amountPaise: 10000,
      }),
    });
    assert.equal(r2.status, 201);

    // 4. Sale, expense, and purchase do NOT change customer balance
    for (const nonCustomerType of ['sale', 'expense', 'purchase']) {
      const res = await api('/api/transactions', {
        method: 'POST',
        body: JSON.stringify({
          type: nonCustomerType,
          amountPaise: 12000,
          description: `Store ${nonCustomerType}`,
        }),
      });
      assert.equal(res.status, 201);
    }

    let bal = await api(`/api/customers/${customerId}/balance`);
    assert.equal(bal.status, 200);
    assert.equal(bal.json.balancePaise, 45000);
    assert.equal(bal.json.totalCreditPaise, 80000);
    assert.equal(bal.json.totalRepaymentPaise, 35000);

    // 5. Reversing a credit removes its balance effect (45000 - 30000 = 15000)
    const revCredit = await api(`/api/transactions/${c2.json.transaction.id}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ description: 'Wrong credit amount' }),
    });
    assert.equal(revCredit.status, 201);
    assert.equal(revCredit.json.transaction.type, 'credit');
    assert.equal(revCredit.json.transaction.amountPaise, 30000);
    assert.equal(revCredit.json.transaction.reversesId, c2.json.transaction.id);

    bal = await api(`/api/customers/${customerId}/balance`);
    assert.equal(bal.json.balancePaise, 15000);

    // 6. Reversing a repayment restores its balance effect (15000 + 25000 = 40000)
    const revRepay = await api(`/api/transactions/${r1.json.transaction.id}/reverse`, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'rev-repay-1' },
      body: JSON.stringify({ description: 'Cheque bounced' }),
    });
    assert.equal(revRepay.status, 201);

    bal = await api(`/api/customers/${customerId}/balance`);
    assert.equal(bal.json.balancePaise, 40000);

    // Idempotent reversal replay returns existing reversal
    const revRepayDup = await api(`/api/transactions/${r1.json.transaction.id}/reverse`, {
      method: 'POST',
      headers: { 'Idempotency-Key': 'rev-repay-1' },
      body: JSON.stringify({ description: 'Cheque bounced' }),
    });
    assert.equal(revRepayDup.status, 200);
    assert.equal(revRepayDup.json.idempotentReplay, true);

    // 7. Reversing an already reversed transaction is rejected (409)
    const doubleRev = await api(`/api/transactions/${c2.json.transaction.id}/reverse`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    assert.equal(doubleRev.status, 409);

    // Reversing a reversal entry is rejected (400)
    const revOfRev = await api(`/api/transactions/${revCredit.json.transaction.id}/reverse`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    assert.equal(revOfRev.status, 400);

    // 8. Cross-store customer & transaction IDs are rejected (404)
    const crossCustTxn = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        customerId: otherCustomerId,
        amountPaise: 5000,
      }),
    });
    assert.equal(crossCustTxn.status, 404);

    const crossGetTxn = await otherApi(`/api/transactions/${c1.json.transaction.id}`);
    assert.equal(crossGetTxn.status, 404);

    const crossRevTxn = await otherApi(`/api/transactions/${c1.json.transaction.id}/reverse`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    assert.equal(crossRevTxn.status, 404);

    // 9. Transactions cannot be edited or deleted (HTTP routes absent -> 404; SQLite triggers abort)
    const httpPatch = await api(`/api/transactions/${c1.json.transaction.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ amountPaise: 1 }),
    });
    assert.equal(httpPatch.status, 404);

    const httpDelete = await api(`/api/transactions/${c1.json.transaction.id}`, {
      method: 'DELETE',
    });
    assert.equal(httpDelete.status, 404);

    assert.throws(() =>
      ctx.db
        .prepare('UPDATE transactions SET amount_paise = 1 WHERE id = ?')
        .run(c1.json.transaction.id)
    );
    assert.throws(() =>
      ctx.db.prepare('DELETE FROM transactions WHERE id = ?').run(c1.json.transaction.id)
    );

    // 10. Customer transactions pagination & listing
    const custTxns = await api(`/api/customers/${customerId}/transactions?limit=3&offset=0`);
    assert.equal(custTxns.status, 200);
    assert.equal(custTxns.json.transactions.length, 3);
    assert.equal(custTxns.json.pagination.total, 6);
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});
