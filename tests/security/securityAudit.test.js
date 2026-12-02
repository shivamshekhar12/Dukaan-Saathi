import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { getDemoCredentials } from '../../server/src/config/demoCredentials.js';
import { startServer } from '../../server/src/server.js';
import {
  clearMemoryCacheForTesting,
  enqueueSyncOp,
  getPendingSyncOps,
  getSyncSnapshot,
  removeSyncOp,
  resetSessionSyncState,
  setActiveLocalUid,
} from '../../client/src/services/localFirstStore.js';

const ROOT = process.cwd();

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
      map.set(pair.slice(0, eqIdx).trim(), {
        value: pair.slice(eqIdx + 1).trim(),
        raw: line,
      });
    }
  }
  return map;
}

function createCookieSession(baseUrl) {
  const cookies = new Map();
  const applyCookies = (res) => {
    for (const [k, v] of parseSetCookies(res)) {
      cookies.set(k, v.value);
    }
  };
  const cookieHeader = () =>
    Array.from(cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');

  return {
    async request(urlPath, options = {}) {
      const method = (options.method || 'GET').toUpperCase();
      const headers = {
        'Content-Type': 'application/json',
        ...(cookieHeader() ? { Cookie: cookieHeader() } : {}),
        ...(options.includeCsrf !== false && method !== 'GET' && cookies.get('dukaan_csrf')
          ? { 'X-CSRF-Token': cookies.get('dukaan_csrf') }
          : {}),
        ...(options.headers || {}),
      };
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
      applyCookies(res);
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
      return { res, data };
    },
  };
}

test('Cybersecurity Audit: Atomic transaction edit, rollback safety, tenant isolation, profile hardening & cache-control', async () => {
  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      NODE_ENV: 'test',
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
      AUTH_RATE_LIMIT_MAX: '50',
    },
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;
  const demo = getDemoCredentials(ctx.config);
  const storeA = createCookieSession(baseUrl);
  const storeB = createCookieSession(baseUrl);

  try {
    // 1. Login Store A (Demo) & Store B (Isolated Guest)
    const loginA = await storeA.request('/api/auth/login', {
      method: 'POST',
      includeCsrf: false,
      body: { email: demo.email, password: demo.password },
    });
    assert.equal(loginA.res.status, 200);
    assert.match(loginA.res.headers.get('cache-control') || '', /no-store/);

    const loginB = await storeB.request('/api/auth/guest', {
      method: 'POST',
      includeCsrf: false,
    });
    assert.equal(loginB.res.status, 200);

    // 2. Verify /api/auth/me sets Cache-Control: no-store
    const meA = await storeA.request('/api/auth/me');
    assert.equal(meA.res.status, 200);
    assert.match(meA.res.headers.get('cache-control') || '', /no-store/);
    const origUserId = meA.data.user.id;
    const origEmail = meA.data.user.email;

    // 3. Create customers in Store A & Store B
    const custARes = await storeA.request('/api/customers', {
      method: 'POST',
      body: { name: 'Ramesh Verma', phone: '9876543210' },
    });
    assert.equal(custARes.res.status, 201);
    const custAId = custARes.data.customer.id;

    const archRes = await storeA.request('/api/customers', {
      method: 'POST',
      body: { name: 'Archived User' },
    });
    const archId = archRes.data.customer.id;
    await storeA.request(`/api/customers/${archId}/archive`, { method: 'POST' });

    const custBRes = await storeB.request('/api/customers', {
      method: 'POST',
      body: { name: 'Attacker Customer' },
    });
    const custBId = custBRes.data.customer.id;

    // 4. Record credit ₹500 for Ramesh in Store A
    const txRes = await storeA.request('/api/transactions', {
      method: 'POST',
      body: {
        type: 'credit',
        customer_id: custAId,
        amount_paise: 50000,
        description: 'Rice 10kg',
        occurred_at: '2026-12-01T10:00:00.000Z',
      },
    });
    assert.equal(txRes.res.status, 201);
    const txId = txRes.data.transaction.id;

    // 5. Missing CSRF on edit -> 403
    const noCsrf = await storeA.request(`/api/transactions/${txId}/edit`, {
      method: 'POST',
      includeCsrf: false,
      body: { type: 'credit', customer_id: custAId, amount_paise: 30000 },
    });
    assert.equal(noCsrf.res.status, 403);

    // 6. Atomic rollback test: editing onto an archived customer MUST fail (400) WITHOUT reversing original!
    const archEdit = await storeA.request(`/api/transactions/${txId}/edit`, {
      method: 'POST',
      body: { type: 'credit', customer_id: archId, amount_paise: 30000 },
    });
    assert.equal(archEdit.res.status, 400);

    // Verify Ramesh balance is STILL ₹500 (50000 paise) and original tx is NOT reversed!
    const balAfterFail = await storeA.request(`/api/customers/${custAId}/balance`);
    assert.equal(balAfterFail.data.balancePaise, 50000);
    const origCheck = await storeA.request(`/api/transactions/${txId}`);
    assert.equal(origCheck.data.transaction.isReversed, false);

    // 7. Cross-tenant IDOR attack: Store B cannot edit Store A's transaction -> 404
    const crossEdit = await storeB.request(`/api/transactions/${txId}/edit`, {
      method: 'POST',
      body: { type: 'credit', customer_id: custBId, amount_paise: 100 },
    });
    assert.equal(crossEdit.res.status, 404);

    // 8. Cross-tenant customer injection: Store A cannot attach Store B's customer -> 404 (still atomic!)
    const crossCustEdit = await storeA.request(`/api/transactions/${txId}/edit`, {
      method: 'POST',
      body: { type: 'credit', customer_id: custBId, amount_paise: 100 },
    });
    assert.equal(crossCustEdit.res.status, 404);
    assert.equal((await storeA.request(`/api/customers/${custAId}/balance`)).data.balancePaise, 50000);

    // 9. Valid atomic edit: ₹500 -> ₹350, preserves occurredAt & updates balance once
    const goodEdit = await storeA.request(`/api/transactions/${txId}/edit`, {
      method: 'POST',
      body: {
        type: 'credit',
        customer_id: custAId,
        amount_paise: 35000,
        description: 'Rice 7kg adjusted',
        occurred_at: '2026-12-01T10:00:00.000Z',
        idempotency_key: 'edit-k1',
      },
    });
    assert.equal(goodEdit.res.status, 201);
    assert.equal(goodEdit.data.customerBalance.balancePaise, 35000);

    // Double edit of already-reversed original must be rejected with 409
    const doubleEdit = await storeA.request(`/api/transactions/${txId}/edit`, {
      method: 'POST',
      body: {
        type: 'credit',
        customer_id: custAId,
        amount_paise: 10000,
        idempotency_key: 'edit-k2',
      },
    });
    assert.equal(doubleEdit.res.status, 409);

    // 10. Profile edit hardening: blocks missing CSRF, rejects extra protected field overrides
    const profNoCsrf = await storeA.request('/api/auth/profile', {
      method: 'PATCH',
      includeCsrf: false,
      body: { name: 'Hacker', shopName: 'Hack Shop' },
    });
    assert.equal(profNoCsrf.res.status, 403);

    const profUpdate = await storeA.request('/api/auth/profile', {
      method: 'PATCH',
      body: {
        id: 'spoofed-id',
        email: 'evil@attacker.com',
        role: 'superadmin',
        name: 'Updated Owner',
        shopName: 'Verma Kirana Mart',
      },
    });
    assert.equal(profUpdate.res.status, 200);
    assert.equal(profUpdate.data.user.name, 'Updated Owner');
    assert.equal(profUpdate.data.store.name, 'Verma Kirana Mart');
    assert.equal(profUpdate.data.user.id, origUserId);
    assert.equal(profUpdate.data.user.email, origEmail);

    // 11. CSV Formula Injection defense check on edited/special description
    const evilCust = await storeA.request('/api/customers', {
      method: 'POST',
      body: { name: "=CMD|'/C calc'!A0" },
    });
    assert.equal(evilCust.res.status, 201);
    await storeA.request('/api/transactions', {
      method: 'POST',
      body: {
        type: 'credit',
        customer_id: evilCust.data.customer.id,
        amount_paise: 1000,
        description: '=1+1',
      },
    });
    const csvRes = await storeA.request('/api/export/transactions');
    assert.equal(csvRes.res.status, 200);
    assert.match(String(csvRes.data), /'=1\+1/);
  } finally {
    ctx.server.closeAllConnections?.();
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});

test('Cybersecurity Audit: localFirstStore account isolation, Firebase security headers & tel URI sanitization', async () => {
  clearMemoryCacheForTesting();

  setActiveLocalUid('uid-alice');
  await enqueueSyncOp({
    id: 'op-alice-1',
    uid: 'uid-alice',
    storeId: 'store-a',
    opType: 'set',
    docCollection: 'customers',
    docId: 'c1',
    payload: { id: 'c1', name: 'Alice Customer' },
  });
  assert.equal((await getSyncSnapshot()).pendingCount, 1);

  // Switching to Bob MUST NOT expose Alice's pending queue count
  setActiveLocalUid('uid-bob');
  assert.equal((await getSyncSnapshot()).pendingCount, 0);
  assert.equal((await getPendingSyncOps()).length, 0);

  // Removing rejected op cleanly drops Alice's queue item without leaving ghost pending ops
  setActiveLocalUid('uid-alice');
  await removeSyncOp('op-alice-1', 'uid-alice');
  assert.equal((await getSyncSnapshot('uid-alice')).pendingCount, 0);

  resetSessionSyncState();
  assert.equal((await getSyncSnapshot()).uid, null);

  // Firebase Hosting HTTP security headers check
  const firebaseJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'firebase.json'), 'utf8'));
  const headersBlock = firebaseJson.hosting?.headers?.[0]?.headers || [];
  const headerNames = new Map(headersBlock.map((h) => [h.key, h.value]));
  assert.equal(headerNames.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(headerNames.get('X-Frame-Options'), 'DENY');
  assert.match(headerNames.get('Strict-Transport-Security') || '', /max-age=31536000/);
  assert.match(headerNames.get('Content-Security-Policy') || '', /object-src 'none'/);
  assert.match(headerNames.get('Content-Security-Policy') || '', /frame-ancestors 'none'/);

  // tel: URI sanitization verified in UI components
  for (const rel of [
    'client/src/features/customers/CustomerList.jsx',
    'client/src/pages/CustomerProfilePage.jsx',
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(src, /sanitizePhoneForTel/);
  }
});
