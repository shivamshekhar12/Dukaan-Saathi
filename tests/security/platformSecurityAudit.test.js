import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { getDemoCredentials } from '../../server/src/config/demoCredentials.js';
import { createTransaction, reverseTransaction } from '../../server/src/ledger/ledgerService.js';
import { sanitizeOriginalFilename } from '../../server/src/billing/purchaseReceiptService.js';
import { startServer } from '../../server/src/server.js';
import { sanitizePhoneForTel } from '../../client/src/utils/phoneUtils.js';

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

function createCookieSession(baseUrl) {
  const cookies = new Map();
  const apply = (res) => {
    for (const [k, v] of parseSetCookies(res)) cookies.set(k, v);
  };
  const cookieHeader = () =>
    Array.from(cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');

  return {
    getCookie: (name) => cookies.get(name),
    getCookieHeader: cookieHeader,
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
      apply(res);
      const data = await res.json().catch(() => null);
      return { res, data };
    },
  };
}

test('Cybersecurity Audit: Google OAuth rejects subject mismatch (403) and unverified email (403)', async () => {
  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      NODE_ENV: 'test',
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
      AUTH_RATE_LIMIT_MAX: '50',
      GOOGLE_CLIENT_ID: 'test-client-id',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
      GOOGLE_CALLBACK_URL: `http://127.0.0.1:${port}/api/auth/google/callback`,
    },
    googleOAuthClient: {
      async exchangeCode(_config, code) {
        if (code === 'victim') {
          return {
            sub: 'google-sub-victim-1',
            email: 'victim@example.com',
            name: 'Victim Merchant',
            email_verified: true,
          };
        }
        if (code === 'attacker') {
          return {
            sub: 'google-sub-attacker-999',
            email: 'victim@example.com',
            name: 'Attacker',
            email_verified: true,
          };
        }
        return {
          sub: 'google-sub-unverified-3',
          email: 'unverified@example.com',
          name: 'Unverified User',
          email_verified: false,
        };
      },
    },
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;

  async function runOAuthCallback(code) {
    const initRes = await fetch(`${baseUrl}/api/auth/google`, { redirect: 'manual' });
    assert.equal(initRes.status, 302);
    const state = new URL(initRes.headers.get('location')).searchParams.get('state');
    const stateCookie = parseSetCookies(initRes).get('dukaan_oauth_state');
    return fetch(`${baseUrl}/api/auth/google/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`, {
      headers: { Cookie: `dukaan_oauth_state=${stateCookie}` },
      redirect: 'manual',
    });
  }

  try {
    const okRes = await runOAuthCallback('victim');
    assert.equal(okRes.status, 302);
    assert.equal(okRes.headers.get('location'), '/');

    const mismatchRes = await runOAuthCallback('attacker');
    assert.equal(mismatchRes.status, 403);
    const mismatchJson = await mismatchRes.json();
    assert.equal(mismatchJson.error, 'oauth_subject_mismatch');

    const unverifiedRes = await runOAuthCallback('unverified');
    assert.equal(unverifiedRes.status, 403);
    const unverifiedJson = await unverifiedRes.json();
    assert.equal(unverifiedJson.error, 'oauth_email_unverified');
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});

test('Cybersecurity Audit: Session rotation on re-login & per-email login rate limiting', async () => {
  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      NODE_ENV: 'test',
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
      AUTH_RATE_LIMIT_MAX: '6',
    },
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;
  const demo = getDemoCredentials(ctx.config);

  try {
    // 1. Login session 1
    const login1 = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: demo.email, password: demo.password }),
    });
    assert.equal(login1.status, 200);
    const session1 = parseSetCookies(login1).get('dukaan_session');
    assert.ok(session1);

    // 2. Re-login sending old session cookie must revoke session 1
    const login2 = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `dukaan_session=${session1}`,
      },
      body: JSON.stringify({ email: demo.email, password: demo.password }),
    });
    assert.equal(login2.status, 200);
    const session2 = parseSetCookies(login2).get('dukaan_session');
    assert.ok(session2);
    assert.notEqual(session2, session1);

    const checkRevoked1 = await fetch(`${baseUrl}/api/customers`, {
      headers: { Cookie: `dukaan_session=${session1}` },
    });
    assert.equal(checkRevoked1.status, 401);

    // 3. Guest login sending session2 must revoke session 2
    const guestRes = await fetch(`${baseUrl}/api/auth/guest`, {
      method: 'POST',
      headers: { Cookie: `dukaan_session=${session2}` },
    });
    assert.equal(guestRes.status, 200);
    const session3 = parseSetCookies(guestRes).get('dukaan_session');
    assert.ok(session3);

    const checkRevoked2 = await fetch(`${baseUrl}/api/customers`, {
      headers: { Cookie: `dukaan_session=${session2}` },
    });
    assert.equal(checkRevoked2.status, 401);

    const checkGuestValid = await fetch(`${baseUrl}/api/customers`, {
      headers: { Cookie: `dukaan_session=${session3}` },
    });
    assert.equal(checkGuestValid.status, 200);

    // 4. Login rate limiting triggers 429 rate_limited
    let hitRateLimit = false;
    for (let i = 0; i < 8; i += 1) {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'victim-target@example.com', password: `wrong-${i}` }),
      });
      if (res.status === 429) {
        const body = await res.json();
        assert.equal(body.error, 'rate_limited');
        hitRateLimit = true;
        break;
      }
      assert.equal(res.status, 401);
    }
    assert.equal(hitRateLimit, true, 'Expected login limiter to enforce 429 rate_limited');
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});

test('Cybersecurity Audit: Profile validation/RBAC, ledger timestamp validation, purchase receipt hardening & headers', async () => {
  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      NODE_ENV: 'production',
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
      AUTH_RATE_LIMIT_MAX: '50',
    },
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;
  const demo = getDemoCredentials(ctx.config);
  const client = createCookieSession(baseUrl);

  try {
    // 1. Express Security Headers & CSP check
    const meUnauth = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(meUnauth.status, 200);
    assert.equal(
      meUnauth.headers.get('permissions-policy'),
      'camera=(self), geolocation=(), microphone=(self)'
    );
    assert.equal(meUnauth.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(['DENY', 'SAMEORIGIN'].includes(meUnauth.headers.get('x-frame-options')));
    const csp = meUnauth.headers.get('content-security-policy') || '';
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /https:\/\/fonts\.googleapis\.com/);

    // 2. Authenticate as store owner
    const loginRes = await client.request('/api/auth/login', {
      method: 'POST',
      body: { email: demo.email, password: demo.password },
    });
    assert.equal(loginRes.res.status, 200);

    // 3. PATCH /api/auth/profile phone validation, clearing, and shopName-only update
    for (const badPhone of ['<script>alert(1)</script>', 'abc', '123']) {
      const badPhoneRes = await client.request('/api/auth/profile', {
        method: 'PATCH',
        body: { phone: badPhone },
      });
      assert.equal(badPhoneRes.res.status, 400);
      assert.equal(badPhoneRes.data.error, 'invalid_phone');
    }

    const validPhoneRes = await client.request('/api/auth/profile', {
      method: 'PATCH',
      body: { phone: '+91 9876543210' },
    });
    assert.equal(validPhoneRes.res.status, 200);

    const clearEmptyRes = await client.request('/api/auth/profile', {
      method: 'PATCH',
      body: { phone: '' },
    });
    assert.equal(clearEmptyRes.res.status, 200);
    assert.equal(clearEmptyRes.data.user.phone, null);

    const setAgainRes = await client.request('/api/auth/profile', {
      method: 'PATCH',
      body: { phone: '9876543210' },
    });
    assert.equal(setAgainRes.res.status, 200);

    const clearNullRes = await client.request('/api/auth/profile', {
      method: 'PATCH',
      body: { phone: null },
    });
    assert.equal(clearNullRes.res.status, 200);
    assert.equal(clearNullRes.data.user.phone, null);

    const shopOnlyRes = await client.request('/api/auth/profile', {
      method: 'PATCH',
      body: { shopName: 'Shree Kirana Updated' },
    });
    assert.equal(shopOnlyRes.res.status, 200);
    assert.equal(shopOnlyRes.data.store.name, 'Shree Kirana Updated');

    // 4. Ledger invalid occurredAt returns 400 invalid_timestamp instead of 500
    const custRes = await client.request('/api/customers', {
      method: 'POST',
      body: { name: 'Audit Customer' },
    });
    assert.equal(custRes.res.status, 201);
    const customerId = custRes.data.customer.id;

    const badTxnDate = await client.request('/api/transactions', {
      method: 'POST',
      body: {
        type: 'credit',
        customerId,
        amountPaise: 5000,
        occurredAt: 'not-a-valid-date',
      },
    });
    assert.equal(badTxnDate.res.status, 400);
    assert.ok(['validation_error', 'invalid_timestamp'].includes(badTxnDate.data.error));

    assert.throws(
      () =>
        createTransaction(ctx.db, loginRes.data.store.id, {
          type: 'credit',
          customerId,
          amountPaise: 5000,
          occurredAt: 'not-a-valid-date',
        }),
      (err) => err?.status === 400 && err?.code === 'invalid_timestamp'
    );

    const validTxn = await client.request('/api/transactions', {
      method: 'POST',
      body: {
        type: 'credit',
        customerId,
        amountPaise: 5000,
      },
    });
    assert.equal(validTxn.res.status, 201);

    const badRevDate = await client.request(`/api/transactions/${validTxn.data.transaction.id}/reverse`, {
      method: 'POST',
      body: { occurredAt: 'invalid-date-999' },
    });
    assert.equal(badRevDate.res.status, 400);
    assert.ok(['validation_error', 'invalid_timestamp'].includes(badRevDate.data.error));

    assert.throws(
      () =>
        reverseTransaction(ctx.db, loginRes.data.store.id, validTxn.data.transaction.id, {
          occurredAt: 'invalid-date-999',
        }),
      (err) => err?.status === 400 && err?.code === 'invalid_timestamp'
    );

    // 5. Purchase receipts GSTIN & query validation
    const badGstinRes = await client.request('/api/purchase-receipts/suppliers', {
      method: 'POST',
      body: { name: 'Fake GST Wholesaler', gstin: 'INVALID_GSTIN_123' },
    });
    assert.equal(badGstinRes.res.status, 400);
    assert.equal(badGstinRes.data.error, 'invalid_gstin');

    const badStartDateRes = await client.request('/api/purchase-receipts?startDate=not-a-date');
    assert.equal(badStartDateRes.res.status, 400);
    assert.equal(badStartDateRes.data.error, 'validation_error');

    const badPaymentStatusRes = await client.request('/api/purchase-receipts?paymentStatus=hacked');
    assert.equal(badPaymentStatusRes.res.status, 400);
    assert.equal(badPaymentStatusRes.data.error, 'validation_error');

    // 6. Non-owner store rename guard (403 forbidden_store_rename)
    const guestClient = createCookieSession(baseUrl);
    const gRes = await guestClient.request('/api/auth/guest', { method: 'POST' });
    assert.equal(gRes.res.status, 200);
    ctx.db
      .prepare('UPDATE store_members SET role = ? WHERE user_id = ?')
      .run('staff', gRes.data.user.id);

    const nonOwnerRename = await guestClient.request('/api/auth/profile', {
      method: 'PATCH',
      body: { shopName: 'Unauthorized Store Rename' },
    });
    assert.equal(nonOwnerRename.res.status, 403);
    assert.equal(nonOwnerRename.data.error, 'forbidden_store_rename');
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});

test('Cybersecurity Audit: Filename sanitization, firebase.json CSP allowlist, and client security controls', () => {
  // 1. Filename sanitization strips path traversal, control chars, quotes
  const sanitized = sanitizeOriginalFilename('../../etc/passwd"\r\n\x00evil.png');
  assert.equal(sanitized.includes('..'), false);
  assert.equal(sanitized.includes('/'), false);
  assert.equal(sanitized.includes('"'), false);
  assert.equal(/[\r\n\x00]/.test(sanitized), false);

  // 2. firebase.json security headers & Google Fonts allowlist
  const firebaseJsonPath = path.resolve(process.cwd(), 'firebase.json');
  const firebaseConfig = JSON.parse(fs.readFileSync(firebaseJsonPath, 'utf8'));
  const headerEntries = firebaseConfig.hosting?.headers?.flatMap((h) => h.headers || []) || [];
  const headerMap = new Map(headerEntries.map((h) => [h.key, h.value]));

  assert.equal(headerMap.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(headerMap.get('X-Frame-Options'), 'DENY');
  assert.match(headerMap.get('Strict-Transport-Security') || '', /max-age=31536000/);
  const fbCsp = headerMap.get('Content-Security-Policy') || '';
  assert.match(fbCsp, /object-src 'none'/);
  assert.match(fbCsp, /frame-ancestors 'none'/);
  assert.match(fbCsp, /https:\/\/fonts\.googleapis\.com/);
  assert.match(fbCsp, /https:\/\/fonts\.gstatic\.com/);

  // 3. Client phone sanitization strips internal '+' & dangerous protocols
  assert.equal(sanitizePhoneForTel('+91+9876543210'), '+919876543210');
  assert.equal(sanitizePhoneForTel('javascript:alert(1)'), null);

  // 4. Client Firestore store logo SVG XSS protection & demo fallback hardening
  const firebaseStoreSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'client/src/services/firebaseStore.js'),
    'utf8'
  );
  assert.match(
    firebaseStoreSrc,
    /\^data:image\\\/\(\?:jpeg\|jpg\|png\|webp\);base64,/
  );
  assert.match(firebaseStoreSrc, /auth\/email-already-in-use/);

  // 5. Client App logout clears browser session Gemini key
  const appSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'client/src/App.jsx'),
    'utf8'
  );
  assert.match(appSrc, /setSessionGeminiKey\(['"]{2}\)/);
});
