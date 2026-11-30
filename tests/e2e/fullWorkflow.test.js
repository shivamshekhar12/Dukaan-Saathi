import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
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

async function loginAsDemo(baseUrl, config) {
  const { email, password } = getDemoCredentials(config);
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  const cookies = parseSetCookies(res);
  const cookieHeader = `dukaan_session=${cookies.get('dukaan_session')}; dukaan_csrf=${cookies.get('dukaan_csrf')}`;
  const csrf = cookies.get('dukaan_csrf');

  async function api(urlPath, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const r = await fetch(`${baseUrl}${urlPath}`, {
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

  return { body, api };
}

function createE2eMockGemini() {
  return {
    isConfigured: () => true,
    async parse({ text }) {
      const lower = text.toLowerCase();
      if (lower.includes('kitna') || lower.includes('balance')) {
        return {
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
      }

      return {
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
    },
  };
}

test('Module 11 E2E: zero-key startup, static React bundle, empty demo store, full ledger workflow, and SQLite restart persistence', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukaan-e2e-'));
  const dbPath = path.join(tempDir, 'nested', 'dukaan-saathi.db');

  t.after(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  // 1. Start with NO .env and NO API keys
  const zeroKeyBoot = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(await getFreePort()),
      NODE_ENV: 'production',
      DATABASE_PATH: dbPath,
      CORS_ORIGIN: 'http://127.0.0.1:3001',
      GEMINI_API_KEY: '',
      WISPR_FLOW_API_KEY: '',
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
    },
  });

  const base1 = `http://127.0.0.1:${zeroKeyBoot.port}`;
  try {
    const healthRes = await fetch(`${base1}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { status: 'ok' });

    const htmlRes = await fetch(`${base1}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /Dukaan Saathi/);

    const { body: meLogin, api } = await loginAsDemo(base1, zeroKeyBoot.config);
    assert.equal(meLogin.authenticated, true);
    assert.equal(meLogin.oauth.googleEnabled, false);

    // Demo store starts empty
    const customersInit = await api('/api/customers');
    assert.equal(customersInit.status, 200);
    assert.equal(customersInit.json.customers.length, 0);

    const recentInit = await api('/api/dashboard/recent-transactions');
    assert.equal(recentInit.status, 200);
    assert.equal(recentInit.json.transactions.length, 0);

    // Provider status reports honestly when missing keys
    const voiceStatus = await api('/api/voice/status');
    assert.equal(voiceStatus.status, 200);
    assert.equal(voiceStatus.json.configured, false);

    const speechStatus = await api('/api/speech/status');
    assert.equal(speechStatus.status, 200);
    assert.equal(speechStatus.json.configured, false);
  } finally {
    await new Promise((resolve) => zeroKeyBoot.server.close(resolve));
  }

  // 2. Restart server against same SQLite file with mock Gemini parser and execute full flow
  const parsedBoot = await startServer({
    skipDotenv: true,
    geminiClient: createE2eMockGemini(),
    envOverrides: {
      PORT: String(await getFreePort()),
      NODE_ENV: 'test',
      DATABASE_PATH: dbPath,
      GEMINI_API_KEY: '',
      WISPR_FLOW_API_KEY: '',
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
    },
  });

  const base2 = `http://127.0.0.1:${parsedBoot.port}`;
  let customerId;
  let createdTxnId;
  try {
    const { api } = await loginAsDemo(base2, parsedBoot.config);

    // Add customer & search
    const createCust = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Ramesh Sharma', phone: '9876543210' }),
    });
    assert.equal(createCust.status, 201);
    customerId = createCust.json.customer.id;

    const searchCust = await api('/api/customers?search=Ramesh&page=1&limit=10');
    assert.equal(searchCust.status, 200);
    assert.equal(searchCust.json.customers.length, 1);

    // Parse Hinglish command -> does NOT write to DB
    const parsed = await api('/api/commands/parse', {
      method: 'POST',
      body: JSON.stringify({ text: 'Ramesh ko paanch sau rupaye ka udhaar diya' }),
    });
    assert.equal(parsed.status, 200);
    assert.equal(parsed.json.intent, 'transaction');
    assert.equal(parsed.json.status, 'ready_for_confirmation');
    assert.equal(parsed.json.transaction.amount_paise, 50000);
    assert.equal(parsed.json.transaction.customer_id, customerId);

    const balBeforeConfirm = await api(`/api/queries/customer-balance?customer_id=${customerId}`);
    assert.equal(balBeforeConfirm.json.balance_paise, 0);

    // Confirm transaction with idempotency key
    const idemKey = crypto.randomUUID();
    const confirm1 = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ ...parsed.json.transaction, idempotency_key: idemKey }),
    });
    assert.equal(confirm1.status, 201);
    createdTxnId = confirm1.json.transaction.id;
    assert.equal(confirm1.json.transaction.amountPaise, 50000);
    assert.equal(confirm1.json.customerBalance.balancePaise, 50000);

    // Duplicate idempotent submit returns same record without double counting
    const confirmDup = await api('/api/transactions', {
      method: 'POST',
      body: JSON.stringify({ ...parsed.json.transaction, idempotency_key: idemKey }),
    });
    assert.equal(confirmDup.status, 200);
    assert.equal(confirmDup.json.transaction.id, createdTxnId);

    // Read-only balance query via parser + query API
    const parsedQuery = await api('/api/commands/parse', {
      method: 'POST',
      body: JSON.stringify({ text: 'Ramesh ka balance kitna hai?' }),
    });
    assert.equal(parsedQuery.status, 200);
    assert.equal(parsedQuery.json.intent, 'query');
    assert.equal(parsedQuery.json.query.type, 'customer_balance');

    const balAfter = await api(`/api/queries/customer-balance?customer_id=${customerId}`);
    assert.equal(balAfter.status, 200);
    assert.equal(balAfter.json.balance_paise, 50000);

    // Daily IST summary reflects ₹500 credit
    const summaryBeforeReverse = await api('/api/dashboard/summary');
    assert.equal(summaryBeforeReverse.status, 200);
    assert.equal(summaryBeforeReverse.json.timezone, 'Asia/Kolkata');
    assert.equal(summaryBeforeReverse.json.credit_paise, 50000);
    assert.equal(summaryBeforeReverse.json.transaction_count, 1);

    // Reverse entry and confirm net balance and summary return to 0
    const reversed = await api(`/api/transactions/${createdTxnId}/reverse`, {
      method: 'POST',
      body: JSON.stringify({
        description: 'Wrong amount',
        idempotency_key: crypto.randomUUID(),
      }),
    });
    assert.equal(reversed.status, 201);
    assert.equal(reversed.json.transaction.reversesId, createdTxnId);

    const balAfterReverse = await api(`/api/queries/customer-balance?customer_id=${customerId}`);
    assert.equal(balAfterReverse.status, 200);
    assert.equal(balAfterReverse.json.balance_paise, 0);

    const summaryAfterReverse = await api('/api/dashboard/summary');
    assert.equal(summaryAfterReverse.status, 200);
    assert.equal(summaryAfterReverse.json.credit_paise, 0);
    assert.equal(summaryAfterReverse.json.transaction_count, 1);
  } finally {
    await new Promise((resolve) => parsedBoot.server.close(resolve));
  }

  // 3. Restart server a third time against same SQLite file to verify persistence across restarts
  const restartedBoot = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(await getFreePort()),
      NODE_ENV: 'test',
      DATABASE_PATH: dbPath,
      GEMINI_API_KEY: '',
      WISPR_FLOW_API_KEY: '',
    },
  });

  const base3 = `http://127.0.0.1:${restartedBoot.port}`;
  try {
    const { api } = await loginAsDemo(base3, restartedBoot.config);
    const persistedCustomer = await api(`/api/customers/${customerId}`);
    assert.equal(persistedCustomer.status, 200);
    assert.equal(persistedCustomer.json.customer.name, 'Ramesh Sharma');
    assert.equal(persistedCustomer.json.customer.balancePaise, 0);

    const persistedTxns = await api(`/api/customers/${customerId}/transactions`);
    assert.equal(persistedTxns.status, 200);
    assert.equal(persistedTxns.json.transactions.length, 2); // original + reversal counter-entry
  } finally {
    await new Promise((resolve) => restartedBoot.server.close(resolve));
  }
});
