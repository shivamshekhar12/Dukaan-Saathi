import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import net from 'node:net';
import test from 'node:test';
import { createSession, hashPassword } from '../../server/src/auth/authService.js';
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

test('Module 02: unauthenticated requests and users without store membership are rejected', async () => {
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

  try {
    // Unauthenticated request to protected route fails with 401
    const unauth = await fetch(`${baseUrl}/api/settings`);
    assert.equal(unauth.status, 401);

    // User with no store_members row is rejected on login and on protected routes
    const orphanId = crypto.randomUUID();
    ctx.db
      .prepare(
        'INSERT INTO users (id, name, email, password_hash, google_subject, created_at) VALUES (?, ?, ?, ?, NULL, ?)'
      )
      .run(
        orphanId,
        'Orphan User',
        'orphan@example.com',
        hashPassword('secret123', 10),
        new Date().toISOString()
      );

    const orphanLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'orphan@example.com', password: 'secret123' }),
    });
    assert.equal(orphanLogin.status, 403);

    const orphanSession = createSession(ctx.db, orphanId, 1);
    const orphanProtected = await fetch(`${baseUrl}/api/settings`, {
      headers: { Cookie: `dukaan_session=${orphanSession.sessionId}` },
    });
    assert.equal(orphanProtected.status, 403);
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});

test('Module 02: store isolation prevents cross-store access and ignores client-supplied store_id', async () => {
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

  try {
    // Create Store A + User A and Store B + User B
    const now = new Date().toISOString();
    const userAId = crypto.randomUUID();
    const storeAId = crypto.randomUUID();
    const userBId = crypto.randomUUID();
    const storeBId = crypto.randomUUID();

    ctx.db
      .prepare(
        'INSERT INTO users (id, name, email, password_hash, google_subject, created_at) VALUES (?, ?, ?, ?, NULL, ?)'
      )
      .run(userAId, 'Owner A', 'a@example.com', hashPassword('passA1234', 10), now);
    ctx.db
      .prepare('INSERT INTO stores (id, name, created_at) VALUES (?, ?, ?)')
      .run(storeAId, 'Store A', now);
    ctx.db
      .prepare('INSERT INTO store_members (id, store_id, user_id, role) VALUES (?, ?, ?, ?)')
      .run(crypto.randomUUID(), storeAId, userAId, 'owner');
    ctx.db
      .prepare('INSERT INTO settings (id, store_id, language, voice_enabled) VALUES (?, ?, ?, ?)')
      .run(crypto.randomUUID(), storeAId, 'en', 0);

    ctx.db
      .prepare(
        'INSERT INTO users (id, name, email, password_hash, google_subject, created_at) VALUES (?, ?, ?, ?, NULL, ?)'
      )
      .run(userBId, 'Owner B', 'b@example.com', hashPassword('passB1234', 10), now);
    ctx.db
      .prepare('INSERT INTO stores (id, name, created_at) VALUES (?, ?, ?)')
      .run(storeBId, 'Store B', now);
    ctx.db
      .prepare('INSERT INTO store_members (id, store_id, user_id, role) VALUES (?, ?, ?, ?)')
      .run(crypto.randomUUID(), storeBId, userBId, 'owner');
    ctx.db
      .prepare('INSERT INTO settings (id, store_id, language, voice_enabled) VALUES (?, ?, ?, ?)')
      .run(crypto.randomUUID(), storeBId, 'hi', 1);

    // Login as User A
    const loginA = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'a@example.com', password: 'passA1234' }),
    });
    assert.equal(loginA.status, 200);
    const cookiesA = parseSetCookies(loginA);
    const cookieHeaderA = `dukaan_session=${cookiesA.get('dukaan_session')}; dukaan_csrf=${cookiesA.get('dukaan_csrf')}`;

    // Attempt to spoof Store B via query string and header on GET
    const getSpoof = await fetch(`${baseUrl}/api/settings?store_id=${storeBId}`, {
      headers: {
        Cookie: cookieHeaderA,
        'X-Store-Id': storeBId,
      },
    });
    assert.equal(getSpoof.status, 200);
    const getJson = await getSpoof.json();
    assert.equal(getJson.settings.storeId, storeAId);
    assert.equal(getJson.settings.language, 'en');

    // Attempt to spoof Store B via body/query/header on PATCH
    const patchSpoof = await fetch(`${baseUrl}/api/settings?store_id=${storeBId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeaderA,
        'X-CSRF-Token': cookiesA.get('dukaan_csrf'),
        'X-Store-Id': storeBId,
      },
      body: JSON.stringify({
        store_id: storeBId,
        storeId: storeBId,
        language: 'hinglish',
      }),
    });
    assert.equal(patchSpoof.status, 200);
    const patchJson = await patchSpoof.json();
    assert.equal(patchJson.settings.storeId, storeAId);
    assert.equal(patchJson.settings.language, 'hinglish');

    // Verify Store B's settings were NOT touched
    const storeBSettings = ctx.db
      .prepare('SELECT language, voice_enabled FROM settings WHERE store_id = ?')
      .get(storeBId);
    assert.equal(storeBSettings.language, 'hi');
    assert.equal(storeBSettings.voice_enabled, 1);
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});
