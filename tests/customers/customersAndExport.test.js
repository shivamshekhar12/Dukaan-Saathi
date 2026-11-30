import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';
import test from 'node:test';
import { hashPassword } from '../../server/src/auth/authService.js';
import { getDemoCredentials } from '../../server/src/config/demoCredentials.js';
import { escapeCsvCell } from '../../server/src/export/csvExport.js';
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
    const contentType = r.headers.get('content-type') || '';
    const body = contentType.includes('application/json')
      ? await r.json().catch(() => null)
      : await r.text();
    return { status: r.status, contentType, body };
  };
}

test('Module 06: escapeCsvCell prevents CSV formula injection', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('+1+1'), "'+1+1");
  assert.equal(escapeCsvCell('-2+3'), "'-2+3");
  assert.equal(escapeCsvCell('@CMD'), "'@CMD");
  assert.equal(escapeCsvCell('\t=1'), "'\t=1");
  assert.equal(escapeCsvCell('  =HYPERLINK("x")'), "\"'  =HYPERLINK(\"\"x\"\")\"");
  assert.equal(escapeCsvCell('Normal text, ok'), '"Normal text, ok"');
});

test('Module 06: customer CRUD, pagination, archive/restore, manual repayment, reversals, and store-scoped CSV export', async () => {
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
      .run(store2Id, 'Store Two', now);
    ctx.db
      .prepare(
        'INSERT INTO users (id, name, email, password_hash, google_subject, created_at) VALUES (?, ?, ?, ?, NULL, ?)'
      )
      .run(user2Id, 'Owner 2', 'owner2@example.com', hashPassword('pass2222', 10), now);
    ctx.db
      .prepare('INSERT INTO store_members (id, store_id, user_id, role) VALUES (?, ?, ?, ?)')
      .run(crypto.randomUUID(), store2Id, user2Id, 'owner');

    const api = await loginClient(baseUrl, demo.email, demo.password);
    const otherApi = await loginClient(baseUrl, 'owner2@example.com', 'pass2222');

    // 1. Empty store lists & header-only CSV
    const emptyList = await api('/api/customers?page=1&limit=10');
    assert.equal(emptyList.status, 200);
    assert.equal(emptyList.body.customers.length, 0);
    assert.equal(emptyList.body.pagination.total, 0);

    const emptyCsv = await api('/api/export/transactions');
    assert.equal(emptyCsv.status, 200);
    assert.match(emptyCsv.contentType, /text\/csv/);
    assert.equal(
      emptyCsv.body,
      'id,occurred_at,created_at,type,customer_name,amount_paise,amount_inr,description,reverses_id'
    );

    // 2. Invalid pagination bounds & invalid IDs
    assert.equal((await api('/api/customers?page=0&limit=10')).status, 400);
    assert.equal((await api('/api/customers?page=1&limit=500')).status, 400);
    assert.equal((await api('/api/customers/non-existent-id')).status, 404);
    assert.equal((await api('/api/customers/non-existent-id/transactions?page=1&limit=5')).status, 404);

    // 3. Add, edit, search, and paginate customers
    const c1 = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Amit Patel', phone: '9000011111' }),
    });
    const c2 = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Bina Shah' }),
    });
    const c3 = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: '=SUM(1,2) Malicious' }),
    });
    assert.equal(c1.status, 201);
    assert.equal(c2.status, 201);
    assert.equal(c3.status, 201);

    const edited = await api(`/api/customers/${c1.body.customer.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Amit Kumar Patel', phone: '9888877777' }),
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.customer.name, 'Amit Kumar Patel');

    const page1 = await api('/api/customers?page=1&limit=2');
    assert.equal(page1.body.customers.length, 2);
    assert.equal(page1.body.pagination.page, 1);
    assert.equal(page1.body.pagination.total, 3);
    assert.equal(page1.body.pagination.totalPages, 2);

    const page2 = await api('/api/customers?page=2&limit=2');
    assert.equal(page2.body.customers.length, 1);

    const searchAmit = await api('/api/customers?search=amit');
    assert.equal(searchAmit.body.customers.length, 1);
    assert.equal(searchAmit.body.customers[0].id, c1.body.customer.id);

    // 4. Archive & safe restore (preserves ledger history)
    const custId = c1.body.customer.id;
    const creditTxn = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        customer_id: custId,
        amount_paise: 50000,
        description: '=CMD|calc!A0',
        idempotency_key: 'm6-credit-1',
      }),
    });
    assert.equal(creditTxn.status, 201);

    const archived = await api(`/api/customers/${custId}/archive`, { method: 'POST' });
    assert.ok(archived.body.customer.archivedAt);

    // Archived customer excluded from active search
    assert.equal((await api('/api/customers?search=amit')).body.customers.length, 0);
    // Visible when includeArchived=true
    assert.equal((await api('/api/customers?search=amit&includeArchived=true')).body.customers.length, 1);

    // Safe restore keeps transaction history and balance intact
    const restored = await api(`/api/customers/${custId}/restore`, { method: 'POST' });
    assert.equal(restored.status, 200);
    assert.equal(restored.body.customer.archivedAt, null);
    assert.equal(restored.body.customer.balancePaise, 50000);

    // 5. Manual repayment & transaction history pagination
    const repayTxn = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'repayment',
        customer_id: custId,
        amount_paise: 20000,
        description: '+200 cash',
        idempotency_key: 'm6-repay-1',
      }),
    });
    assert.equal(repayTxn.status, 201);
    assert.equal(repayTxn.body.customerBalance.balancePaise, 30000);

    // 6. Reverse repayment -> balance returns to 50000
    const reversed = await api(`/api/transactions/${repayTxn.body.transaction.id}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ description: '@reversed_note' }),
    });
    assert.equal(reversed.status, 201);

    const balAfterRev = await api(`/api/customers/${custId}/balance`);
    assert.equal(balAfterRev.body.balancePaise, 50000);

    const txnPage1 = await api(`/api/customers/${custId}/transactions?page=1&limit=2`);
    assert.equal(txnPage1.body.transactions.length, 2);
    assert.equal(txnPage1.body.pagination.total, 3);
    assert.equal(txnPage1.body.pagination.totalPages, 2);

    const txnPage2 = await api(`/api/customers/${custId}/transactions?page=2&limit=2`);
    assert.equal(txnPage2.body.transactions.length, 1);

    // 7. Formula-like credit on Malicious customer & secret transaction in Store 2
    await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        customer_id: c3.body.customer.id,
        amount_paise: 10000,
        description: '-100+200',
        idempotency_key: 'm6-formula-1',
      }),
    });

    const otherCust = await otherApi('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'SECRET_OTHER_STORE_CUSTOMER' }),
    });
    await otherApi('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        customer_id: otherCust.body.customer.id,
        amount_paise: 99900,
        description: 'SECRET_OTHER_STORE_TXN',
        idempotency_key: 'm6-other-1',
      }),
    });

    // Export CSV for Store 1 -> contains escaped formulas and ZERO Store 2 records
    const csvRes = await api('/api/export/transactions');
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.contentType, /text\/csv/);
    assert.ok(csvRes.body.includes("'=CMD|calc!A0"));
    assert.ok(csvRes.body.includes("'+200 cash"));
    assert.ok(csvRes.body.includes("'-100+200"));
    assert.ok(csvRes.body.includes("'@reversed_note"));
    assert.ok(csvRes.body.includes("'=SUM(1,2) Malicious"));
    assert.equal(csvRes.body.includes('SECRET_OTHER_STORE_CUSTOMER'), false);
    assert.equal(csvRes.body.includes('SECRET_OTHER_STORE_TXN'), false);
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});
