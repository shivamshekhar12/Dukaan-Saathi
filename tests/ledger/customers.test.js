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

test('Module 03: customer creation, search, update, archive, pagination, and cross-store isolation', async () => {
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
    // Seed a second store + user for cross-store checks
    const now = new Date().toISOString();
    const store2Id = crypto.randomUUID();
    const user2Id = crypto.randomUUID();
    ctx.db
      .prepare('INSERT INTO stores (id, name, created_at) VALUES (?, ?, ?)')
      .run(store2Id, 'Second Store', now);
    ctx.db
      .prepare(
        'INSERT INTO users (id, name, email, password_hash, google_subject, created_at) VALUES (?, ?, ?, ?, NULL, ?)'
      )
      .run(user2Id, 'Owner 2', 'owner2@example.com', hashPassword('pass2222', 10), now);
    ctx.db
      .prepare('INSERT INTO store_members (id, store_id, user_id, role) VALUES (?, ?, ?, ?)')
      .run(crypto.randomUUID(), store2Id, user2Id, 'owner');

    const store1Api = await loginClient(baseUrl, demo.email, demo.password);
    const store2Api = await loginClient(baseUrl, 'owner2@example.com', 'pass2222');

    // Create customer (ignoring spoofed store_id)
    const created = await store1Api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({
        name: '  Ramesh   Verma ',
        phone: '9876543210',
        store_id: store2Id,
        storeId: store2Id,
      }),
    });
    assert.equal(created.status, 201);
    const ramesh = created.json.customer;
    assert.equal(ramesh.name, 'Ramesh   Verma');
    assert.equal(ramesh.normalizedName, 'ramesh verma');
    assert.equal(ramesh.balancePaise, 0);
    assert.notEqual(ramesh.storeId, store2Id);

    // Duplicate active customer name rejected (normalized)
    const dup = await store1Api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'ramesh verma' }),
    });
    assert.equal(dup.status, 409);

    // Create second customer for search & pagination
    const created2 = await store1Api('/api/customers', {
      method: 'POST',
      body: JSON.stringify({ name: 'Sita Devi', phone: '9111122222' }),
    });
    assert.equal(created2.status, 201);

    // Active search finds Ramesh
    const searchRes = await store1Api('/api/customers?search=ramesh');
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.json.customers.length, 1);
    assert.equal(searchRes.json.customers[0].id, ramesh.id);
    assert.equal(searchRes.json.pagination.total, 1);

    // Update customer name & phone
    const updated = await store1Api(`/api/customers/${ramesh.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Ramesh Kumar', phone: '9999988888' }),
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.customer.name, 'Ramesh Kumar');
    assert.equal(updated.json.customer.normalizedName, 'ramesh kumar');
    assert.equal(updated.json.customer.phone, '9999988888');

    // Archive customer -> excluded from normal active search
    const archived = await store1Api(`/api/customers/${ramesh.id}/archive`, {
      method: 'POST',
    });
    assert.equal(archived.status, 200);
    assert.ok(archived.json.customer.archivedAt);

    const activeSearchAfterArchive = await store1Api('/api/customers?search=ramesh');
    assert.equal(activeSearchAfterArchive.json.customers.length, 0);

    const activeList = await store1Api('/api/customers');
    assert.equal(activeList.json.customers.length, 1);
    assert.equal(activeList.json.customers[0].name, 'Sita Devi');

    const withArchived = await store1Api('/api/customers?includeArchived=true');
    assert.equal(withArchived.json.customers.length, 2);

    // Cross-store customer access is rejected with 404
    const crossGet = await store2Api(`/api/customers/${ramesh.id}`);
    assert.equal(crossGet.status, 404);
    const crossBal = await store2Api(`/api/customers/${ramesh.id}/balance`);
    assert.equal(crossBal.status, 404);
    const crossTxns = await store2Api(`/api/customers/${ramesh.id}/transactions`);
    assert.equal(crossTxns.status, 404);
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});
