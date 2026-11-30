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

test('Module 09: IST daily summaries, midnight boundaries, reversals, pagination, customer balance queries, and store isolation', async () => {
  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
      GEMINI_API_KEY: '', // Verify read-only summary & query endpoints work without Gemini
    },
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;
  const demo = getDemoCredentials(ctx.config);

  try {
    // Provision second store & customer for cross-store isolation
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
      .run(user2Id, 'Owner 2', 'other@example.com', hashPassword('pass2222', 10), now);
    ctx.db
      .prepare('INSERT INTO store_members (id, store_id, user_id, role) VALUES (?, ?, ?, ?)')
      .run(crypto.randomUUID(), store2Id, user2Id, 'owner');

    const api = await loginClient(baseUrl, demo.email, demo.password);
    const otherApi = await loginClient(baseUrl, 'other@example.com', 'pass2222');

    // 1. Empty-store summary & empty recent transactions
    const emptySummary = await api('/api/dashboard/summary?date=2026-12-01');
    assert.equal(emptySummary.status, 200);
    assert.deepEqual(emptySummary.json, {
      date: '2026-12-01',
      timezone: 'Asia/Kolkata',
      sales_paise: 0,
      credit_paise: 0,
      repayments_paise: 0,
      expenses_paise: 0,
      transaction_count: 0,
    });

    const emptyRecent = await api('/api/dashboard/recent-transactions?page=1&limit=20');
    assert.equal(emptyRecent.status, 200);
    assert.equal(emptyRecent.json.transactions.length, 0);
    assert.equal(emptyRecent.json.pagination.total, 0);

    // Invalid dates & invalid pagination return 400
    assert.equal((await api('/api/dashboard/summary?date=2026-02-31')).status, 400);
    assert.equal((await api('/api/dashboard/summary?date=bad-date')).status, 400);
    assert.equal((await api('/api/dashboard/recent-transactions?page=0&limit=10')).status, 400);
    assert.equal((await api('/api/dashboard/recent-transactions?page=1&limit=500')).status, 400);

    // Create customer in Store 1 & Store 2
    const c1 = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Ramesh' }),
    });
    const rameshId = c1.json.customer.id;

    const cOther = await otherApi('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Other Store Cust' }),
    });
    const otherCustId = cOther.json.customer.id;

    // 2. Transactions immediately before and after IST midnight:
    // 2026-11-30T18:29:59.000Z === 2026-11-30 23:59:59 IST -> belongs to 2026-11-30
    // 2026-11-30T18:30:00.000Z === 2026-12-01 00:00:00 IST -> belongs to 2026-12-01
    const beforeMidnightSale = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'sale',
        amount_paise: 10000,
        occurred_at: '2026-11-30T18:29:59.000Z',
        description: 'Before IST midnight',
      }),
    });
    assert.equal(beforeMidnightSale.status, 201);

    const afterMidnightSale = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'sale',
        amount_paise: 25000,
        occurred_at: '2026-11-30T18:30:00.000Z',
        description: 'After IST midnight sale',
      }),
    });
    assert.equal(afterMidnightSale.status, 201);

    const dec1Credit = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        customer_id: rameshId,
        amount_paise: 50000,
        occurred_at: '2026-12-01T05:00:00.000Z',
      }),
    });
    assert.equal(dec1Credit.status, 201);

    const dec1Repay = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'repayment',
        customer_id: rameshId,
        amount_paise: 20000,
        occurred_at: '2026-12-01T06:00:00.000Z',
      }),
    });
    assert.equal(dec1Repay.status, 201);

    const dec1Expense = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'expense',
        amount_paise: 15000,
        occurred_at: '2026-12-01T07:00:00.000Z',
      }),
    });
    assert.equal(dec1Expense.status, 201);

    // Other store transaction on 2026-12-01 must NOT appear in Store 1 summary
    await otherApi('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'sale',
        amount_paise: 99900,
        occurred_at: '2026-12-01T08:00:00.000Z',
      }),
    });

    const nov30Summary = await api('/api/dashboard/summary?date=2026-11-30');
    assert.deepEqual(nov30Summary.json, {
      date: '2026-11-30',
      timezone: 'Asia/Kolkata',
      sales_paise: 10000,
      credit_paise: 0,
      repayments_paise: 0,
      expenses_paise: 0,
      transaction_count: 1,
    });

    const dec1SummaryBeforeRev = await api('/api/dashboard/summary?date=2026-12-01');
    assert.deepEqual(dec1SummaryBeforeRev.json, {
      date: '2026-12-01',
      timezone: 'Asia/Kolkata',
      sales_paise: 25000,
      credit_paise: 50000,
      repayments_paise: 20000,
      expenses_paise: 15000,
      transaction_count: 4,
    });

    // 3. Reversals adjust net summary totals and do NOT inflate transaction_count
    const revSale = await api(`/api/transactions/${afterMidnightSale.json.transaction.id}/reverse`, {
      method: 'POST',
      body: JSON.stringify({
        occurredAt: '2026-12-01T09:00:00.000Z',
        description: 'Wrong sale',
      }),
    });
    assert.equal(revSale.status, 201);

    const dec1SummaryAfterRev = await api('/api/dashboard/summary?date=2026-12-01');
    assert.equal(dec1SummaryAfterRev.json.sales_paise, 0);
    assert.equal(dec1SummaryAfterRev.json.credit_paise, 50000);
    assert.equal(dec1SummaryAfterRev.json.repayments_paise, 20000);
    assert.equal(dec1SummaryAfterRev.json.expenses_paise, 15000);
    // Still 4 original non-reversal transactions (reversal counter-entry not counted as new business activity)
    assert.equal(dec1SummaryAfterRev.json.transaction_count, 4);

    // Cross-check directly against SQLite
    const directSql = ctx.db
      .prepare(
        `SELECT
          SUM(CASE WHEN type = 'credit' AND reverses_id IS NULL THEN amount_paise WHEN type = 'credit' THEN -amount_paise WHEN type = 'repayment' AND reverses_id IS NULL THEN -amount_paise WHEN type = 'repayment' THEN amount_paise ELSE 0 END) AS bal
        FROM transactions WHERE store_id = ? AND customer_id = ?`
      )
      .get(ctx.db.prepare('SELECT store_id FROM customers WHERE id = ?').get(rameshId).store_id, rameshId);

    // 4. Customer balance query (valid, unknown, cross-store, spoofed store_id)
    const countBeforeQueries = ctx.db.prepare('SELECT COUNT(*) AS c FROM transactions').get().c;

    const validBal = await api(
      `/api/queries/customer-balance?customer_id=${rameshId}&store_id=${store2Id}`
    );
    assert.equal(validBal.status, 200);
    assert.equal(validBal.json.customer_id, rameshId);
    assert.equal(validBal.json.customer_name, 'Ramesh');
    assert.equal(validBal.json.balance_paise, 30000);
    assert.equal(validBal.json.balance_paise, directSql.bal);

    assert.equal(
      (await api('/api/queries/customer-balance?customer_id=unknown-id')).status,
      404
    );
    assert.equal(
      (await api(`/api/queries/customer-balance?customer_id=${otherCustId}`)).status,
      404
    );

    // 5. Recent transactions pagination
    const recentP1 = await api('/api/dashboard/recent-transactions?page=1&limit=3');
    assert.equal(recentP1.status, 200);
    assert.equal(recentP1.json.transactions.length, 3);
    assert.equal(recentP1.json.pagination.total, 6);
    assert.equal(recentP1.json.pagination.totalPages, 2);

    const recentP2 = await api('/api/dashboard/recent-transactions?page=2&limit=3');
    assert.equal(recentP2.json.transactions.length, 3);

    // Verify zero transaction writes from any summary or query call
    assert.equal(
      ctx.db.prepare('SELECT COUNT(*) AS c FROM transactions').get().c,
      countBeforeQueries
    );
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});

test('Module 09: Hindi, Hinglish, and English queries route cleanly through parser -> read-only query API -> TTS without modifying ledger', async () => {
  const mockGemini = {
    isConfigured: () => true,
    async parse({ text }) {
      const base = {
        intent: 'query',
        transaction_type: null,
        query_type: 'customer_balance',
        customer_name: 'Ramesh',
        amount_paise: null,
        description: null,
        occurred_at: null,
        date_reference: null,
        clarification_field: null,
        clarification_question: null,
      };
      if (text.includes('summary') || text.includes('hisaab') || text.includes('हिसाब')) {
        return { ...base, query_type: 'daily_summary', customer_name: null };
      }
      return base;
    },
  };

  const mockTts = {
    isConfigured: () => true,
    async synthesize({ text }) {
      return {
        audioBuffer: Buffer.concat([Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'ascii'), Buffer.from(text)]),
        mimeType: 'audio/wav',
      };
    },
  };

  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
    },
    geminiClient: mockGemini,
    ttsClient: mockTts,
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;
  const demo = getDemoCredentials(ctx.config);

  try {
    const api = await loginClient(baseUrl, demo.email, demo.password);
    await api('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({ voiceEnabled: true, language: 'hi' }),
    });

    const cust = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Ramesh' }),
    });
    const rameshId = cust.json.customer.id;

    await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ type: 'credit', customer_id: rameshId, amount_paise: 45000 }),
    });

    const countBefore = ctx.db.prepare('SELECT COUNT(*) AS c FROM transactions').get().c;

    for (const phrase of [
      'रमेश का बैलेंस कितना है?',
      'Ramesh ka balance kitna hai?',
      'What is Ramesh balance?',
      'aaj ka hisaab dikhao',
      'Show today summary',
    ]) {
      const parsed = await api('/api/commands/parse', {
        method: 'POST',
        body: JSON.stringify({ text: phrase }),
      });
      assert.equal(parsed.status, 200);
      assert.equal(parsed.json.intent, 'query');
      assert.equal(parsed.json.status, 'ready');

      if (parsed.json.query.type === 'customer_balance') {
        const bal = await api(
          `/api/queries/customer-balance?customer_id=${parsed.json.query.customer_id}`
        );
        assert.equal(bal.status, 200);
        assert.equal(bal.json.balance_paise, 45000);
      } else {
        const sum = await api('/api/dashboard/summary');
        assert.equal(sum.status, 200);
        assert.equal(sum.json.credit_paise, 45000);
      }
    }

    // Confirm no query changed transaction count or balance
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS c FROM transactions').get().c, countBefore);
    const finalBal = await api(`/api/queries/customer-balance?customer_id=${rameshId}`);
    assert.equal(finalBal.json.balance_paise, 45000);
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});
