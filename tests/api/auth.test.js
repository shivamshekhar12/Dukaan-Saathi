import assert from 'node:assert/strict';
import net from 'node:net';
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
      map.set(pair.slice(0, eqIdx).trim(), {
        value: pair.slice(eqIdx + 1).trim(),
        raw: line,
      });
    }
  }
  return map;
}

function cookieHeaderFromMap(cookieMap) {
  return Array.from(cookieMap.entries())
    .map(([k, v]) => `${k}=${v.value}`)
    .join('; ');
}

test('Module 02: demo login, secure cookie flags, /api/auth/me, CSRF logout, and invalid/malformed input handling', async () => {
  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      NODE_ENV: 'production',
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
      AUTH_RATE_LIMIT_MAX: '20',
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
    },
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;
  const demo = getDemoCredentials(ctx.config);

  try {
    // Unauthenticated /api/auth/me reports oauth.googleEnabled: false
    const meBefore = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(meBefore.status, 200);
    const meBeforeJson = await meBefore.json();
    assert.equal(meBeforeJson.authenticated, false);
    assert.equal(meBeforeJson.oauth.googleEnabled, false);

    // Google OAuth returns 503 when not configured
    const googleDisabled = await fetch(`${baseUrl}/api/auth/google`, { redirect: 'manual' });
    assert.equal(googleDisabled.status, 503);

    // Missing fields & malformed inputs fail with 400
    const missingPassword = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: demo.email }),
    });
    assert.equal(missingPassword.status, 400);

    const malformedEmail = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', password: demo.password }),
    });
    assert.equal(malformedEmail.status, 400);

    const malformedJson = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    });
    assert.equal(malformedJson.status, 400);

    // Invalid credentials fail with 401
    const badCreds = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: demo.email, password: 'wrong-password' }),
    });
    assert.equal(badCreds.status, 401);

    // Valid demo login succeeds with HttpOnly, SameSite, Secure cookies and no secrets leaked
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: demo.email, password: demo.password }),
    });
    assert.equal(loginRes.status, 200);

    const cookies = parseSetCookies(loginRes);
    const sessionCookie = cookies.get('dukaan_session');
    const csrfCookie = cookies.get('dukaan_csrf');
    assert.ok(sessionCookie);
    assert.ok(csrfCookie);
    assert.match(sessionCookie.raw, /HttpOnly/i);
    assert.match(sessionCookie.raw, /SameSite=Lax/i);
    assert.match(sessionCookie.raw, /Secure/i);

    const loginJson = await loginRes.json();
    assert.equal(loginJson.authenticated, true);
    assert.equal(loginJson.user.email, demo.email);
    assert.equal(loginJson.user.password_hash, undefined);
    assert.equal(loginJson.user.passwordHash, undefined);
    assert.equal(loginJson.sessionId, undefined);
    assert.equal(loginJson.store.name, demo.storeName);

    // /api/auth/me returns authenticated user & store
    const meAuthed = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookieHeaderFromMap(cookies) },
    });
    assert.equal(meAuthed.status, 200);
    const meAuthedJson = await meAuthed.json();
    assert.equal(meAuthedJson.authenticated, true);
    assert.equal(meAuthedJson.user.email, demo.email);
    assert.equal(meAuthedJson.store.role, 'owner');

    // Logout without CSRF token is rejected with 403
    const logoutNoCsrf = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookieHeaderFromMap(cookies) },
    });
    assert.equal(logoutNoCsrf.status, 403);

    // Logout with CSRF token succeeds and invalidates session in DB
    const logoutOk = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Cookie: cookieHeaderFromMap(cookies),
        'X-CSRF-Token': csrfCookie.value,
      },
    });
    assert.equal(logoutOk.status, 200);

    const meAfterLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: `dukaan_session=${sessionCookie.value}` },
    });
    assert.equal((await meAfterLogout.json()).authenticated, false);
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});

test('Module 02: expired sessions are rejected and deleted', async () => {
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
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: demo.email, password: demo.password }),
    });
    const cookies = parseSetCookies(loginRes);
    const sessionToken = cookies.get('dukaan_session').value;

    // Force session expiration in DB
    ctx.db
      .prepare('UPDATE sessions SET expires_at = ? WHERE id = ?')
      .run('2020-01-01T00:00:00.000Z', sessionToken);

    const protectedRes = await fetch(`${baseUrl}/api/settings`, {
      headers: { Cookie: `dukaan_session=${sessionToken}` },
    });
    assert.equal(protectedRes.status, 401);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: `dukaan_session=${sessionToken}` },
    });
    assert.equal((await meRes.json()).authenticated, false);
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS c FROM sessions').get().c, 0);
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});

test('Module 02: login rate limiting activates after exceeding configured threshold', async () => {
  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
      AUTH_RATE_LIMIT_MAX: '3',
      AUTH_RATE_LIMIT_WINDOW_MS: '60000',
    },
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;

  try {
    for (let i = 0; i < 3; i += 1) {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'demo@dukaansaathi.in', password: 'wrong' }),
      });
      assert.equal(res.status, 401);
    }

    const throttled = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'demo@dukaansaathi.in', password: 'wrong' }),
    });
    assert.equal(throttled.status, 429);
    assert.ok(throttled.headers.get('retry-after'));
    const body = await throttled.json();
    assert.equal(body.error, 'rate_limited');
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});

test('Module 02: Google OAuth flow works when configured', async () => {
  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
      GOOGLE_CLIENT_ID: 'test-client-id',
      GOOGLE_CLIENT_SECRET: 'test-client-secret',
      GOOGLE_REDIRECT_URI: `http://127.0.0.1:${port}/api/auth/google/callback`,
    },
    googleOAuthClient: {
      async exchangeCode(_config, code) {
        assert.equal(code, 'mock-auth-code');
        return {
          sub: 'google-sub-12345',
          email: 'asha.kirana@example.com',
          name: 'Asha Devi',
        };
      },
    },
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;

  try {
    const meUnauth = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal((await meUnauth.json()).oauth.googleEnabled, true);

    const initRes = await fetch(`${baseUrl}/api/auth/google`, { redirect: 'manual' });
    assert.equal(initRes.status, 302);
    const location = initRes.headers.get('location');
    assert.ok(location.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'));

    const stateParam = new URL(location).searchParams.get('state');
    const initCookies = parseSetCookies(initRes);
    const stateCookie = initCookies.get('dukaan_oauth_state');
    assert.equal(stateCookie.value, stateParam);

    // Mismatched state is rejected
    const badCallback = await fetch(
      `${baseUrl}/api/auth/google/callback?code=mock-auth-code&state=wrong-state`,
      {
        headers: { Cookie: `dukaan_oauth_state=${stateCookie.value}` },
        redirect: 'manual',
      }
    );
    assert.equal(badCallback.status, 400);

    // Valid callback creates user + empty store + session cookie
    const okCallback = await fetch(
      `${baseUrl}/api/auth/google/callback?code=mock-auth-code&state=${stateParam}`,
      {
        headers: { Cookie: `dukaan_oauth_state=${stateCookie.value}` },
        redirect: 'manual',
      }
    );
    assert.equal(okCallback.status, 302);
    assert.equal(okCallback.headers.get('location'), '/');

    const authCookies = parseSetCookies(okCallback);
    assert.ok(authCookies.get('dukaan_session'));
    assert.ok(authCookies.get('dukaan_csrf'));

    const meAuthed = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: cookieHeaderFromMap(authCookies) },
    });
    const meJson = await meAuthed.json();
    assert.equal(meJson.authenticated, true);
    assert.equal(meJson.user.email, 'asha.kirana@example.com');
    assert.equal(meJson.store.name, "Asha Devi's Kirana Store");
    assert.equal(meJson.store.role, 'owner');
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});

test('Guest login creates an isolated empty store and session without requiring an email', async () => {
  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      NODE_ENV: 'production',
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
      AUTH_RATE_LIMIT_MAX: '20',
    },
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;

  try {
    const guest1 = await fetch(`${baseUrl}/api/auth/guest`, { method: 'POST' });
    assert.equal(guest1.status, 200);
    const guest1Cookies = parseSetCookies(guest1);
    assert.match(guest1Cookies.get('dukaan_session').raw, /HttpOnly/i);
    assert.ok(guest1Cookies.get('dukaan_csrf'));

    const g1Json = await guest1.json();
    assert.equal(g1Json.authenticated, true);
    assert.equal(g1Json.store.name, 'Guest Kirana Store');
    assert.equal(g1Json.store.role, 'owner');

    const g1CookieHeader = cookieHeaderFromMap(guest1Cookies);
    const g1Csrf = guest1Cookies.get('dukaan_csrf').value;

    // Guest store starts empty and accepts customer creation
    const initialCusts = await fetch(`${baseUrl}/api/customers`, {
      headers: { Cookie: g1CookieHeader },
    }).then((r) => r.json());
    assert.equal(initialCusts.customers.length, 0);

    const createdCust = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: g1CookieHeader,
        'X-CSRF-Token': g1Csrf,
      },
      body: JSON.stringify({ name: 'Guest Test Customer' }),
    });
    assert.equal(createdCust.status, 201);

    // Second guest session receives a separate empty store (zero cross-guest leakage)
    const guest2 = await fetch(`${baseUrl}/api/auth/guest`, { method: 'POST' });
    assert.equal(guest2.status, 200);
    const guest2Cookies = parseSetCookies(guest2);
    const g2Json = await guest2.json();
    assert.notEqual(g2Json.store.id, g1Json.store.id);

    const g2Custs = await fetch(`${baseUrl}/api/customers`, {
      headers: { Cookie: cookieHeaderFromMap(guest2Cookies) },
    }).then((r) => r.json());
    assert.equal(g2Custs.customers.length, 0);
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});
