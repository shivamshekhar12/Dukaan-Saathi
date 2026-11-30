import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';
import { validateGeminiRawOutput } from '../../server/src/ai/gemini.client.js';
import { getDemoCredentials } from '../../server/src/config/demoCredentials.js';
import { AppError } from '../../server/src/middleware/errorHandler.js';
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

function rawPayload(overrides = {}) {
  return {
    intent: 'transaction',
    transaction_type: 'credit',
    query_type: null,
    customer_name: null,
    amount_paise: null,
    description: null,
    occurred_at: null,
    date_reference: null,
    clarification_field: null,
    clarification_question: null,
    ...overrides,
  };
}

function createTableDrivenMockGemini() {
  return {
    isConfigured: () => true,
    async parse({ text }) {
      if (text === '__MALFORMED_JSON__') {
        return validateGeminiRawOutput('{not valid json');
      }
      if (text === '__UNEXPECTED_FIELD__') {
        return validateGeminiRawOutput(
          JSON.stringify({ ...rawPayload({ intent: 'unclear' }), sql: 'DROP TABLE users;' })
        );
      }
      if (text === '__INVALID_TYPE__') {
        return validateGeminiRawOutput(
          JSON.stringify(rawPayload({ transaction_type: 'udhaar', amount_paise: 1000 }))
        );
      }
      if (text === '__PROVIDER_FAIL__') {
        throw new AppError(503, 'ai_provider_error', 'Gemini temporarily unavailable');
      }

      if (text.includes('udhaar diya') || text.includes('credit diya') || text.includes('उधार')) {
        const custMatch = /^(Ramesh(?:\s+Sharma)?|UnknownPerson)/i.exec(text);
        return rawPayload({
          intent: 'transaction',
          transaction_type: 'credit',
          customer_name: custMatch ? custMatch[1] : 'Ramesh',
          amount_paise: text.includes('kuch') ? null : 50000,
          description: 'udhaar',
        });
      }

      if (text.includes('wapas kiye')) {
        return rawPayload({
          intent: 'transaction',
          transaction_type: 'repayment',
          customer_name: 'Ramesh',
          amount_paise: 20000,
          description: 'repayment',
        });
      }

      if (text.includes('balance kitna hai')) {
        return rawPayload({
          intent: 'query',
          transaction_type: null,
          query_type: 'customer_balance',
          customer_name: 'Ramesh',
        });
      }

      if (text.includes('aaj ka hisaab')) {
        return rawPayload({
          intent: 'query',
          transaction_type: null,
          query_type: 'daily_summary',
        });
      }

      if (text.includes('bikri') || text.includes('sale')) {
        return rawPayload({
          intent: 'transaction',
          transaction_type: 'sale',
          amount_paise: 15000,
          description: 'cash sale',
        });
      }

      if (text.includes('bijli bill') || text.includes('expense')) {
        return rawPayload({
          intent: 'transaction',
          transaction_type: 'expense',
          amount_paise: 100000,
          description: 'electricity bill',
        });
      }

      if (text.includes('maal kharida') || text.includes('purchase')) {
        return rawPayload({
          intent: 'transaction',
          transaction_type: 'purchase',
          amount_paise: 10000000,
          description: 'stock purchase',
        });
      }

      return rawPayload({
        intent: 'unclear',
        transaction_type: null,
        clarification_field: 'intent',
        clarification_question: 'Please clarify the transaction type and amount.',
      });
    },
  };
}

test('Module 04: table-driven command parsing across Hindi, Hinglish, English, queries, clarifications, and zero DB writes', async () => {
  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
    },
    geminiClient: createTableDrivenMockGemini(),
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;
  const demo = getDemoCredentials(ctx.config);

  try {
    const api = await loginClient(baseUrl, demo.email, demo.password);

    // Seed one Ramesh Sharma first so single-customer match works
    const c1 = await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Ramesh Sharma' }),
    });
    const rameshId = c1.json.customer.id;

    const TABLE_CASES = [
      {
        name: 'Hinglish credit',
        text: 'Ramesh ko 500 rupaye ka udhaar diya',
        expected: {
          intent: 'transaction',
          status: 'ready_for_confirmation',
          type: 'credit',
          customer_id: rameshId,
          amount_paise: 50000,
        },
      },
      {
        name: 'Hinglish repayment',
        text: 'Ramesh ne 200 rupaye wapas kiye',
        expected: {
          intent: 'transaction',
          status: 'ready_for_confirmation',
          type: 'repayment',
          customer_id: rameshId,
          amount_paise: 20000,
        },
      },
      {
        name: 'Hinglish customer balance query',
        text: 'Ramesh ka balance kitna hai?',
        expected: {
          intent: 'query',
          status: 'ready',
          queryType: 'customer_balance',
          customer_id: rameshId,
        },
      },
      {
        name: 'English + Hinglish five hundred credit',
        text: 'Ramesh ko five hundred ka credit diya',
        expected: {
          intent: 'transaction',
          status: 'ready_for_confirmation',
          type: 'credit',
          customer_id: rameshId,
          amount_paise: 50000,
        },
      },
      {
        name: 'Hindi number paanch sau',
        text: 'Ramesh ko paanch sau ka udhaar diya',
        expected: {
          intent: 'transaction',
          status: 'ready_for_confirmation',
          type: 'credit',
          customer_id: rameshId,
          amount_paise: 50000,
        },
      },
      {
        name: 'Hindi number dedh sau (sale)',
        text: 'dedh sau ki bikri hui',
        expected: {
          intent: 'transaction',
          status: 'ready_for_confirmation',
          type: 'sale',
          customer_id: null,
          amount_paise: 15000,
        },
      },
      {
        name: 'Hindi number dhai sau (credit)',
        text: 'Ramesh ko dhai sau ka udhaar diya',
        expected: {
          intent: 'transaction',
          status: 'ready_for_confirmation',
          type: 'credit',
          customer_id: rameshId,
          amount_paise: 25000,
        },
      },
      {
        name: 'Hindi number sava sau (credit)',
        text: 'Ramesh ko sava sau ka udhaar diya',
        expected: {
          intent: 'transaction',
          status: 'ready_for_confirmation',
          type: 'credit',
          customer_id: rameshId,
          amount_paise: 12500,
        },
      },
      {
        name: 'Hindi number hazaar (expense)',
        text: 'bijli bill hazaar diya',
        expected: {
          intent: 'transaction',
          status: 'ready_for_confirmation',
          type: 'expense',
          customer_id: null,
          amount_paise: 100000,
        },
      },
      {
        name: 'Hindi number lakh (purchase)',
        text: 'ek lakh ka maal kharida',
        expected: {
          intent: 'transaction',
          status: 'ready_for_confirmation',
          type: 'purchase',
          customer_id: null,
          amount_paise: 10000000,
        },
      },
      {
        name: 'Daily summary query',
        text: 'aaj ka hisaab dikhao',
        expected: {
          intent: 'query',
          status: 'ready',
          queryType: 'daily_summary',
        },
      },
      {
        name: 'Unknown customer asks clarification',
        text: 'UnknownPerson ko 500 ka udhaar diya',
        expected: {
          intent: 'transaction',
          status: 'needs_clarification',
          field: 'customer_id',
        },
      },
      {
        name: 'Ambiguous amount asks clarification',
        text: 'Ramesh ko kuch rupaye ka udhaar diya',
        expected: {
          intent: 'transaction',
          status: 'needs_clarification',
          field: 'amount_paise',
        },
      },
      {
        name: 'Ambiguous kal date asks clarification',
        text: 'kal Ramesh ko 500 ka udhaar diya',
        expected: {
          intent: 'transaction',
          status: 'needs_clarification',
          field: 'occurred_at',
        },
      },
      {
        name: 'Ambiguous parso date asks clarification',
        text: 'parso Ramesh ko 500 ka udhaar diya',
        expected: {
          intent: 'transaction',
          status: 'needs_clarification',
          field: 'occurred_at',
        },
      },
      {
        name: 'Unclear input never creates transaction',
        text: 'hello dukaan saathi',
        expected: {
          intent: 'transaction',
          status: 'needs_clarification',
          field: 'intent',
        },
      },
    ];

    for (const tc of TABLE_CASES) {
      const res = await api('/api/commands/parse', {
        method: 'POST',
        body: JSON.stringify({ text: tc.text }),
      });
      assert.equal(res.status, 200, `${tc.name} status`);
      assert.equal(res.json.intent, tc.expected.intent, `${tc.name} intent`);
      assert.equal(res.json.status, tc.expected.status, `${tc.name} status field`);

      if (tc.expected.status === 'ready_for_confirmation') {
        assert.equal(res.json.transaction.type, tc.expected.type, `${tc.name} type`);
        assert.equal(res.json.transaction.customer_id, tc.expected.customer_id, `${tc.name} customer_id`);
        assert.equal(res.json.transaction.amount_paise, tc.expected.amount_paise, `${tc.name} amount_paise`);
      } else if (tc.expected.status === 'ready') {
        assert.equal(res.json.query.type, tc.expected.queryType, `${tc.name} queryType`);
        if (tc.expected.customer_id) {
          assert.equal(res.json.query.customer_id, tc.expected.customer_id);
        }
      } else if (tc.expected.status === 'needs_clarification') {
        assert.equal(res.json.transaction, null);
        assert.equal(res.json.clarification.field, tc.expected.field, `${tc.name} field`);
      }
    }

    // Add second Ramesh -> ambiguous customer name asks clarification with candidates
    await api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Ramesh Gupta' }),
    });

    const ambigCustomer = await api('/api/commands/parse', {
      method: 'POST',
      body: JSON.stringify({ text: 'Ramesh ko 500 rupaye ka udhaar diya' }),
    });
    assert.equal(ambigCustomer.status, 200);
    assert.equal(ambigCustomer.json.status, 'needs_clarification');
    assert.equal(ambigCustomer.json.clarification.field, 'customer_id');
    assert.equal(ambigCustomer.json.clarification.candidates.length, 2);

    // Malformed Gemini JSON, unexpected fields, invalid types, and provider failure
    for (const marker of ['__MALFORMED_JSON__', '__UNEXPECTED_FIELD__', '__INVALID_TYPE__']) {
      const badAi = await api('/api/commands/parse', {
        method: 'POST',
        body: JSON.stringify({ text: marker }),
      });
      assert.equal(badAi.status, 502, `Expected 502 for ${marker}`);
    }

    const providerFail = await api('/api/commands/parse', {
      method: 'POST',
      body: JSON.stringify({ text: '__PROVIDER_FAIL__' }),
    });
    assert.equal(providerFail.status, 503);

    // Confirm ZERO ledger rows were written by any parse request
    const txnCount = ctx.db.prepare('SELECT COUNT(*) AS c FROM transactions').get().c;
    assert.equal(txnCount, 0);
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});

test('Module 04: missing GEMINI_API_KEY returns 503 not_configured', async () => {
  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
      GEMINI_API_KEY: '',
    },
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;
  const demo = getDemoCredentials(ctx.config);

  try {
    const api = await loginClient(baseUrl, demo.email, demo.password);
    const res = await api('/api/commands/parse', {
      method: 'POST',
      body: JSON.stringify({ text: 'Ramesh ko 500 ka udhaar diya' }),
    });
    assert.equal(res.status, 503);
    assert.equal(res.json.error, 'not_configured');
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});
