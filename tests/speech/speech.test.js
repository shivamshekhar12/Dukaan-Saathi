import assert from 'node:assert/strict';
import net from 'node:net';
import test from 'node:test';
import {
  buildTransactionReadbackText,
  requiresAdditionalConfirmation,
} from '../../client/src/services/speechService.js';
import { createGeminiTtsClient } from '../../server/src/ai/gemini.tts.js';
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

async function loginSession(baseUrl, email, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200);
  const cookies = parseSetCookies(res);
  const csrf = cookies.get('dukaan_csrf');
  const cookieHeader = `dukaan_session=${cookies.get('dukaan_session')}; dukaan_csrf=${csrf}`;
  return { csrf, cookieHeader };
}

test('Module 08: large-amount confirmation threshold and readback text formatting helpers', () => {
  assert.equal(requiresAdditionalConfirmation(50000, 1_000_000), false);
  assert.equal(requiresAdditionalConfirmation(999_999, 1_000_000), false);
  assert.equal(requiresAdditionalConfirmation(1_000_000, 1_000_000), true);
  assert.equal(requiresAdditionalConfirmation(2_500_000, 1_000_000), true);

  const readback = buildTransactionReadbackText({
    draft: {
      type: 'credit',
      customer_id: 'c1',
      amount_paise: 1500000,
      description: 'Monthly stock',
    },
    customerName: 'Ramesh Sharma',
  });
  assert.match(readback, /₹15,000/);
  assert.match(readback, /Fifteen Thousand Rupees/);
  assert.match(readback, /Ramesh Sharma/);
});

test('Module 08: createGeminiTtsClient handles timeout and provider failures cleanly', async () => {
  const slowSdk = {
    interactions: {
      create: () => new Promise((resolve) => setTimeout(resolve, 300)),
    },
  };
  const timeoutClient = createGeminiTtsClient(
    { geminiApiKey: 'key', geminiTtsModel: 'gemini-3.8-flash-lite-tts', ttsTimeoutMs: 50 },
    { sdkClient: slowSdk }
  );
  await assert.rejects(
    () => timeoutClient.synthesize({ text: 'Hello', language: 'en' }),
    (err) => err?.code === 'tts_timeout' && err?.status === 504
  );

  const errorSdk = {
    interactions: {
      create: async () => {
        const err = new Error('Upstream error');
        err.status = 503;
        throw err;
      },
    },
  };
  const errClient = createGeminiTtsClient(
    { geminiApiKey: 'key', geminiTtsModel: 'gemini-3.8-flash-lite-tts', ttsTimeoutMs: 500 },
    { sdkClient: errorSdk }
  );
  await assert.rejects(
    () => errClient.synthesize({ text: 'Hello', language: 'en' }),
    (err) => err?.code === 'tts_provider_error' && err?.status === 503
  );
});

test('Module 08: missing API key returns 503 not_configured without blocking typed transactions', async () => {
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
    const { csrf, cookieHeader } = await loginSession(baseUrl, demo.email, demo.password);

    // Enable voice output first
    const settingsRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({ voiceEnabled: true, language: 'hi' }),
    });
    assert.equal(settingsRes.status, 200);

    const statusRes = await fetch(`${baseUrl}/api/speech/status`, {
      headers: { Cookie: cookieHeader },
    });
    const statusJson = await statusRes.json();
    assert.equal(statusJson.configured, false);
    assert.equal(statusJson.voiceEnabled, true);
    assert.equal(statusJson.language, 'hi');

    const ttsRes = await fetch(`${baseUrl}/api/speech/synthesize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({ text: 'Ramesh owes ₹500.', language: 'en' }),
    });
    assert.equal(ttsRes.status, 503);
    assert.equal((await ttsRes.json()).error, 'not_configured');

    // Typed confirmation remains completely usable without TTS
    const cust = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({ name: 'Ramesh' }),
    }).then((r) => r.json());

    const txnRes = await fetch(`${baseUrl}/api/transactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({
        type: 'credit',
        customer_id: cust.customer.id,
        amount_paise: 50000,
        idempotency_key: 'm8-no-tts-txn',
      }),
    });
    assert.equal(txnRes.status, 201);
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});

test('Module 08: mute enforcement, synthesis for en/hi, validation, rate limit, and zero ledger writes', async () => {
  const sampleWav = Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ', 'ascii');
  const mockTtsClient = {
    isConfigured: () => true,
    async synthesize({ text, language }) {
      return {
        audioBuffer: Buffer.concat([sampleWav, Buffer.from(`${language}:${text}`)]),
        mimeType: 'audio/wav',
      };
    },
  };

  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
      TTS_MAX_TEXT_LENGTH: '100',
      TTS_RATE_LIMIT_MAX: '7',
    },
    ttsClient: mockTtsClient,
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;
  const demo = getDemoCredentials(ctx.config);

  try {
    // Unauthenticated rejected
    assert.equal((await fetch(`${baseUrl}/api/speech/status`)).status, 401);

    const { csrf, cookieHeader } = await loginSession(baseUrl, demo.email, demo.password);

    // Missing CSRF rejected
    const noCsrf = await fetch(`${baseUrl}/api/speech/synthesize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
      body: JSON.stringify({ text: 'Hello', language: 'en' }),
    });
    assert.equal(noCsrf.status, 403);

    // Muted by default -> 403 voice_output_disabled
    const mutedRes = await fetch(`${baseUrl}/api/speech/synthesize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({ text: 'Ramesh owes ₹500.', language: 'en' }),
    });
    assert.equal(mutedRes.status, 403);
    assert.equal((await mutedRes.json()).error, 'voice_output_disabled');

    // Unmute voice
    await fetch(`${baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({ voiceEnabled: true, language: 'hi' }),
    });

    // Validation failures (empty text, >100 chars, invalid language)
    for (const badBody of [
      { text: '   ', language: 'en' },
      { text: 'a'.repeat(101), language: 'en' },
      { text: 'Hello', language: 'fr' },
    ]) {
      const bad = await fetch(`${baseUrl}/api/speech/synthesize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookieHeader,
          'X-CSRF-Token': csrf,
        },
        body: JSON.stringify(badBody),
      });
      assert.equal(bad.status, 400);
    }

    // Valid English & Hindi TTS synthesis
    const enRes = await fetch(`${baseUrl}/api/speech/synthesize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({ text: 'Ramesh owes ₹500.', language: 'en' }),
    });
    assert.equal(enRes.status, 200);
    assert.equal(enRes.headers.get('content-type'), 'audio/wav');
    assert.equal(enRes.headers.get('cache-control'), 'no-store');
    const enBuf = Buffer.from(await enRes.arrayBuffer());
    assert.equal(enBuf.toString('ascii', 0, 4), 'RIFF');

    const hiRes = await fetch(`${baseUrl}/api/speech/synthesize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({ text: 'रमेश पर 500 रुपये उधार हैं।', language: 'hi' }),
    });
    assert.equal(hiRes.status, 200);

    // Rate limit hits on 8th request (max = 7)
    const throttled = await fetch(`${baseUrl}/api/speech/synthesize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({ text: 'Extra', language: 'en' }),
    });
    assert.equal(throttled.status, 429);

    // Zero ledger rows created by speech requests
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS c FROM transactions').get().c, 0);
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});
