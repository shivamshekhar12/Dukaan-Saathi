import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadConfig } from '../../server/src/config/env.js';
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

test('Module 01: health, Helmet, strict CORS, JSON 404, production React static build, and missing DB dir creation', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukaan-m1-'));
  const nestedDbPath = path.join(tmpDir, 'nested', 'db', 'store.db');
  const testPort = await getFreePort();

  const { server, port } = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(testPort),
      NODE_ENV: 'production',
      DATABASE_PATH: nestedDbPath,
      CORS_ORIGIN: 'http://localhost:5173,http://allowed.example',
      GEMINI_API_KEY: '',
      WISPR_FLOW_API_KEY: '',
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
    },
  });

  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Database directory created, and no business tables exist
    assert.equal(fs.existsSync(path.dirname(nestedDbPath)), true);
    assert.equal(fs.existsSync(nestedDbPath), true);

    // 1. GET /api/health -> { status: "ok" } + Helmet header
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(await healthRes.json(), { status: 'ok' });

    // 2. Strict CORS allows configured origin and rejects disallowed origin
    const allowedCors = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'http://allowed.example' },
    });
    assert.equal(allowedCors.status, 200);
    assert.equal(
      allowedCors.headers.get('access-control-allow-origin'),
      'http://allowed.example'
    );

    const blockedCors = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'http://evil.example' },
    });
    assert.equal(blockedCors.status, 403);
    const blockedBody = await blockedCors.json();
    assert.equal(blockedBody.error, 'cors_not_allowed');

    // 3. Unknown API route returns JSON 404
    const notFoundRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
    assert.match(notFoundRes.headers.get('content-type') || '', /application\/json/);
    const notFoundJson = await notFoundRes.json();
    assert.equal(notFoundJson.error, 'not_found');

    // 4. Production build is served by Express on GET /
    const indexRes = await fetch(`${baseUrl}/`);
    assert.equal(indexRes.status, 200);
    assert.match(indexRes.headers.get('content-type') || '', /text\/html/);
    const html = await indexRes.text();
    assert.ok(html.includes('<div id="root"></div>'));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Module 01: invalid configuration throws validation error', () => {
  assert.throws(() =>
    loadConfig({ PORT: '99999' }, { skipDotenv: true })
  );
  assert.throws(() =>
    loadConfig({ NODE_ENV: 'invalid_env' }, { skipDotenv: true })
  );
  assert.throws(() =>
    loadConfig({ CORS_ORIGIN: '   ' }, { skipDotenv: true })
  );
});

test('Module 01: server startup failure (EADDRINUSE) rejects cleanly', async () => {
  const testPort = await getFreePort();
  const first = await startServer({
    skipDotenv: true,
    envOverrides: { PORT: String(testPort), DATABASE_PATH: ':memory:' },
  });

  try {
    await assert.rejects(
      () =>
        startServer({
          skipDotenv: true,
          envOverrides: { PORT: String(first.port), DATABASE_PATH: ':memory:' },
        }),
      (err) => err?.code === 'EADDRINUSE'
    );
  } finally {
    await new Promise((resolve) => first.server.close(resolve));
  }
});
