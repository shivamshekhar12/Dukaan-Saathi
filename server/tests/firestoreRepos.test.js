import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';

import { createApp } from '../src/app.js';
import { ensureDemoAccount } from '../src/config/demoCredentials.js';
import { loadConfig } from '../src/config/env.js';
import { createFirestoreDb } from '../src/database/firestoreDb.js';

function createMockFirestore() {
  const store = new Map();

  function colMap(name) {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name);
  }

  function makeSnap(id, data) {
    return {
      id,
      exists: data !== undefined,
      data: () => (data !== undefined ? structuredClone(data) : undefined),
    };
  }

  function makeDocRef(colName, id) {
    return {
      id,
      async get() {
        return makeSnap(id, colMap(colName).get(id));
      },
      async set(data) {
        colMap(colName).set(id, structuredClone(data));
      },
      async update(patch) {
        const cur = colMap(colName).get(id);
        if (!cur) throw new Error(`Document ${colName}/${id} not found`);
        colMap(colName).set(id, { ...cur, ...structuredClone(patch) });
      },
      async delete() {
        colMap(colName).delete(id);
      },
    };
  }

  function makeQuery(colName, filters = [], limitN = null) {
    return {
      where(field, op, value) {
        return makeQuery(colName, [...filters, { field, op, value }], limitN);
      },
      limit(n) {
        return makeQuery(colName, filters, n);
      },
      async get() {
        const docs = [];
        for (const [id, data] of colMap(colName).entries()) {
          const match = filters.every(({ field, op, value }) => {
            if (op === '==') return (data[field] ?? null) === value;
            return false;
          });
          if (match) {
            docs.push({
              id,
              ref: makeDocRef(colName, id),
              data: () => structuredClone(data),
            });
          }
        }
        const sliced = limitN !== null ? docs.slice(0, limitN) : docs;
        return {
          empty: sliced.length === 0,
          size: sliced.length,
          docs: sliced,
        };
      },
    };
  }

  return {
    collection(name) {
      return {
        doc: (id) => makeDocRef(name, id),
        where: (field, op, value) => makeQuery(name, [{ field, op, value }]),
      };
    },
    batch() {
      const ops = [];
      return {
        set(ref, data) {
          ops.push(() => ref.set(data));
        },
        async commit() {
          for (const fn of ops) await fn();
        },
      };
    },
    async runTransaction(fn) {
      const t = {
        async get(target) {
          return target.get();
        },
        set(ref, data) {
          colMapFromRef(ref, data);
        },
      };
      const pending = [];
      function colMapFromRef(ref, data) {
        pending.push(() => ref.set(data));
      }
      const res = await fn(t);
      for (const p of pending) await p();
      return res;
    },
  };
}

function extractCookies(setCookieHeaders = []) {
  const jar = {};
  for (const h of setCookieHeaders) {
    const [pair] = h.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) {
      jar[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
    }
  }
  return jar;
}

test('Firestore backend supports full auth, khata, ledger, reversal, summary, settings & CSV flow', async () => {
  const mockFs = createMockFirestore();
  const db = createFirestoreDb(mockFs);
  const config = loadConfig({ NODE_ENV: 'test', BCRYPT_ROUNDS: '10' }, { skipDotenv: true });

  await ensureDemoAccount(db, config);
  const app = createApp({ db, config });

  // 1. Demo login
  const loginRes = await request(app)
    .post('/api/auth/login')
    .send({ email: config.demoEmail, password: config.demoPassword });
  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.body.authenticated, true);

  const cookies = extractCookies(loginRes.headers['set-cookie']);
  const cookieHeader = `dukaan_session=${cookies.dukaan_session}; dukaan_csrf=${cookies.dukaan_csrf}`;
  const csrf = cookies.dukaan_csrf;

  // 2. Create customer + duplicate check
  const custRes = await request(app)
    .post('/api/customers')
    .set('Cookie', cookieHeader)
    .set('x-csrf-token', csrf)
    .send({ name: 'Ramesh Verma', phone: '9876543210' });
  assert.equal(custRes.status, 201);
  const customerId = custRes.body.customer.id;

  const dupRes = await request(app)
    .post('/api/customers')
    .set('Cookie', cookieHeader)
    .set('x-csrf-token', csrf)
    .send({ name: 'ramesh verma' });
  assert.equal(dupRes.status, 409);

  // 3. Credit + UPI Sale + Repayment + Idempotency
  const creditRes = await request(app)
    .post('/api/transactions')
    .set('Cookie', cookieHeader)
    .set('x-csrf-token', csrf)
    .send({
      type: 'credit',
      customerId,
      amountPaise: 50000,
      description: 'Kirana items',
      idempotencyKey: 'fs-key-1',
    });
  assert.equal(creditRes.status, 201);
  assert.equal(creditRes.body.customerBalance.balancePaise, 50000);

  const replayRes = await request(app)
    .post('/api/transactions')
    .set('Cookie', cookieHeader)
    .set('x-csrf-token', csrf)
    .send({
      type: 'credit',
      customerId,
      amountPaise: 50000,
      description: 'Kirana items',
      idempotencyKey: 'fs-key-1',
    });
  assert.equal(replayRes.status, 200);
  assert.equal(replayRes.body.idempotentReplay, true);

  const upiRes = await request(app)
    .post('/api/transactions')
    .set('Cookie', cookieHeader)
    .set('x-csrf-token', csrf)
    .send({
      type: 'sale',
      paymentMethod: 'upi',
      amountPaise: 25000,
      description: 'Milk & Bread',
    });
  assert.equal(upiRes.status, 201);
  assert.equal(upiRes.body.transaction.paymentMethod, 'upi');

  // 4. Reverse credit transaction -> balance returns to 0
  const revRes = await request(app)
    .post(`/api/transactions/${creditRes.body.transaction.id}/reverse`)
    .set('Cookie', cookieHeader)
    .set('x-csrf-token', csrf)
    .send({ description: 'Mistake' });
  assert.equal(revRes.status, 201);

  const balRes = await request(app)
    .get(`/api/queries/customer-balance?customer_id=${customerId}`)
    .set('Cookie', cookieHeader);
  assert.equal(balRes.status, 200);
  assert.equal(balRes.body.balance_paise, 0);

  // 5. Extended summary & CSV & Settings
  const sumRes = await request(app)
    .get('/api/dashboard/summary-extended')
    .set('Cookie', cookieHeader);
  assert.equal(sumRes.status, 200);
  assert.equal(sumRes.body.upi_sales_paise, 25000);
  assert.equal(sumRes.body.total_outstanding_udhaar_paise, 0);

  const csvRes = await request(app)
    .get('/api/export/transactions')
    .set('Cookie', cookieHeader);
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.text, /Milk & Bread/);

  const patchSettings = await request(app)
    .patch('/api/settings')
    .set('Cookie', cookieHeader)
    .set('x-csrf-token', csrf)
    .send({ language: 'hinglish', voiceEnabled: true });
  assert.equal(patchSettings.status, 200);
  assert.equal(patchSettings.body.settings.language, 'hinglish');
  assert.equal(patchSettings.body.settings.voiceEnabled, true);
});
