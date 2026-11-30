import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';
import test from 'node:test';
import {
  amountPaiseToWords,
  formatPaiseToRupees,
} from '../../../client/src/services/commandService.js';
import { getDemoCredentials } from '../../../server/src/config/demoCredentials.js';
import { startServer } from '../../../server/src/server.js';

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
  const sessionToken = cookies.get('dukaan_session');
  const csrf = cookies.get('dukaan_csrf');
  const cookieHeader = `dukaan_session=${sessionToken}; dukaan_csrf=${csrf}`;

  async function api(path, options = {}) {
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
  }

  return { api, sessionToken };
}

function createMockGemini() {
  return {
    isConfigured: () => true,
    async parse({ text }) {
      const base = {
        intent: 'transaction',
        transaction_type: 'credit',
        query_type: null,
        customer_name: 'Ramesh',
        amount_paise: 50000,
        description: 'udhaar',
        occurred_at: null,
        date_reference: null,
        clarification_field: null,
        clarification_question: null,
      };

      if (text.includes('Unknown')) {
        return { ...base, customer_name: 'UnknownCustomer' };
      }
      if (text.includes('kuch')) {
        return { ...base, amount_paise: null };
      }
      if (text.includes('wapas') || text.includes('repay')) {
        return {
          ...base,
          transaction_type: 'repayment',
          amount_paise: 20000,
          description: 'repayment',
        };
      }
      return base;
    },
  };
}

test('Module 05: rupee formatting and amount-in-words helpers', () => {
  assert.equal(formatPaiseToRupees(50000), '₹500');
  assert.equal(formatPaiseToRupees(14865000), '₹1,48,650');
  assert.equal(formatPaiseToRupees(12550), '₹125.50');

  assert.equal(amountPaiseToWords(50000), 'Five Hundred Rupees');
  assert.equal(
    amountPaiseToWords(14865000),
    'One Lakh Forty-Eight Thousand Six Hundred Fifty Rupees'
  );
  assert.equal(amountPaiseToWords(12550), 'One Hundred Twenty-Five Rupees and Fifty Paise');
});

test('Module 05: end-to-end typed command, clarifications, edit, cancel, idempotent confirm, stale/error, and expired session', async () => {
  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
    },
    geminiClient: createMockGemini(),
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;
  const demo = getDemoCredentials(ctx.config);

  const countTransactions = () =>
    ctx.db.prepare('SELECT COUNT(*) AS c FROM transactions').get().c;

  try {
    const { api, sessionToken } = await loginClient(baseUrl, demo.email, demo.password);

    const cRes = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Ramesh' }),
    });
    const rameshId = cRes.json.customer.id;

    // Initial state: 0 transactions
    assert.equal(countTransactions(), 0);

    // 1. Parse credit command -> preview ready, ZERO DB writes before Confirm
    const parseCredit = await api('/api/commands/parse', {
      method: 'POST',
      body: JSON.stringify({ text: 'Ramesh ko 500 rupaye ka udhaar diya' }),
    });
    assert.equal(parseCredit.status, 200);
    assert.equal(parseCredit.json.status, 'ready_for_confirmation');
    assert.equal(parseCredit.json.transaction.amount_paise, 50000);
    assert.equal(countTransactions(), 0);

    // 2. Cancel flow (parse then discard without calling POST /api/transactions) -> still 0 rows
    assert.equal(countTransactions(), 0);

    // 3. Edit before confirmation (user changes amount locally from 50000 -> 60000 and description)
    // and confirms using snake_case payload + idempotency_key
    const idempKey1 = crypto.randomUUID();
    const confirmCredit = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: parseCredit.json.transaction.type,
        customer_id: parseCredit.json.transaction.customer_id,
        amount_paise: 60000,
        description: 'Edited: Rice + Sugar',
        occurred_at: null,
        idempotency_key: idempKey1,
        store_id: 'spoofed-store-id',
      }),
    });
    assert.equal(confirmCredit.status, 201);
    assert.equal(confirmCredit.json.transaction.amountPaise, 60000);
    assert.equal(confirmCredit.json.transaction.description, 'Edited: Rice + Sugar');
    assert.equal(confirmCredit.json.customerBalance.balancePaise, 60000);
    assert.equal(countTransactions(), 1);

    // 4. Double-click Confirm / retry same idempotency_key -> 200 replay, still 1 row
    const retryCredit = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        customer_id: rameshId,
        amount_paise: 60000,
        description: 'Edited: Rice + Sugar',
        occurred_at: null,
        idempotency_key: idempKey1,
      }),
    });
    assert.equal(retryCredit.status, 200);
    assert.equal(retryCredit.json.idempotentReplay, true);
    assert.equal(retryCredit.json.transaction.id, confirmCredit.json.transaction.id);
    assert.equal(countTransactions(), 1);

    // 5. Repayment command -> parse (still 1 row) -> confirm -> updated balance (40000)
    const parseRepay = await api('/api/commands/parse', {
      method: 'POST',
      body: JSON.stringify({ text: 'Ramesh ne 200 rupaye wapas kiye' }),
    });
    assert.equal(parseRepay.status, 200);
    assert.equal(parseRepay.json.transaction.type, 'repayment');
    assert.equal(countTransactions(), 1);

    const confirmRepay = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        ...parseRepay.json.transaction,
        idempotency_key: crypto.randomUUID(),
      }),
    });
    assert.equal(confirmRepay.status, 201);
    assert.equal(confirmRepay.json.customerBalance.balancePaise, 40000);
    assert.equal(countTransactions(), 2);

    // 6. Unknown customer clarification -> no DB writes
    const unknownCust = await api('/api/commands/parse', {
      method: 'POST',
      body: JSON.stringify({ text: 'Unknown ko 500 ka udhaar' }),
    });
    assert.equal(unknownCust.status, 200);
    assert.equal(unknownCust.json.status, 'needs_clarification');
    assert.equal(unknownCust.json.clarification.field, 'customer_id');
    assert.equal(countTransactions(), 2);

    // 7. Ambiguous amount clarification -> no DB writes
    const ambigAmt = await api('/api/commands/parse', {
      method: 'POST',
      body: JSON.stringify({ text: 'Ramesh ko kuch udhaar' }),
    });
    assert.equal(ambigAmt.status, 200);
    assert.equal(ambigAmt.json.status, 'needs_clarification');
    assert.equal(ambigAmt.json.clarification.field, 'amount_paise');
    assert.equal(countTransactions(), 2);

    // 8. API validation failure during confirmation -> 400, no DB write
    const badConfirm = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        customer_id: rameshId,
        amount_paise: -100,
        idempotency_key: crypto.randomUUID(),
      }),
    });
    assert.equal(badConfirm.status, 400);
    assert.equal(countTransactions(), 2);

    // 9. Stale preview safety: customer archived after parse -> confirm fails 400, no DB write
    const c2Res = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Sita' }),
    });
    const sitaId = c2Res.json.customer.id;
    await api(`/api/customers/${sitaId}/archive`, { method: 'POST' });

    const staleConfirm = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        customer_id: sitaId,
        amount_paise: 10000,
        idempotency_key: crypto.randomUUID(),
      }),
    });
    assert.equal(staleConfirm.status, 400);
    assert.equal(countTransactions(), 2);

    // 10. Expired session during confirmation -> 401, no DB write
    ctx.db
      .prepare('UPDATE sessions SET expires_at = ? WHERE id = ?')
      .run('2020-01-01T00:00:00.000Z', sessionToken);

    const expiredConfirm = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({
        type: 'credit',
        customer_id: rameshId,
        amount_paise: 10000,
        idempotency_key: crypto.randomUUID(),
      }),
    });
    assert.equal(expiredConfirm.status, 401);
    assert.equal(countTransactions(), 2);
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});
