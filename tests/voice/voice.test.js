import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getDemoCredentials } from '../../server/src/config/demoCredentials.js';
import { startServer } from '../../server/src/server.js';
import { createGeminiSttProvider } from '../../server/src/voice/providers/geminiStt.js';
import { createVoiceProvider } from '../../server/src/voice/providers/index.js';
import {
  createWhisperFlowProvider,
  WISPR_FLOW_REST_URL,
} from '../../server/src/voice/providers/whisperFlow.js';
import { validateWavBuffer } from '../../server/src/voice/voice.service.js';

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

function createValidPcmWav({ durationSec = 0.5, sampleRate = 16000 } = {}) {
  const numSamples = Math.round(durationSec * sampleRate);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  return buf;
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

test('Module 07: Wispr Flow provider adapter formats official REST request and handles errors', async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(
      JSON.stringify({
        id: 'wf-123',
        text: 'Ramesh ko paanch sau ka udhaar diya',
        detected_language: 'hi',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const provider = createWhisperFlowProvider(
    { wisprFlowApiKey: 'test-wf-key' },
    { fetchImpl: mockFetch }
  );
  assert.equal(provider.isConfigured(), true);
  assert.equal(provider.name, 'Wispr Flow');

  const wav = createValidPcmWav({ durationSec: 0.5 });
  const result = await provider.transcribe({
    audioBuffer: wav,
    languages: ['hi', 'en'],
    dictionaryContext: ['Ramesh Sharma'],
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, WISPR_FLOW_REST_URL);
  assert.equal(calls[0].init.headers.Authorization, 'Bearer test-wf-key');
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.audio, wav.toString('base64'));
  assert.deepEqual(body.language, ['hi', 'en']);
  assert.deepEqual(body.context.dictionary_context, ['Ramesh Sharma']);
  assert.deepEqual(result, {
    transcript: 'Ramesh ko paanch sau ka udhaar diya',
    language: 'hi',
  });

  // Upstream provider error maps cleanly
  const failingProvider = createWhisperFlowProvider(
    { wisprFlowApiKey: 'test-wf-key' },
    {
      fetchImpl: async () => new Response('upstream error', { status: 502 }),
    }
  );
  await assert.rejects(
    () => failingProvider.transcribe({ audioBuffer: wav }),
    (err) => err?.code === 'voice_provider_error'
  );
});

test('Gemini HTTP STT provider sends audio/wav AudioContent and selector picks Gemini when only GEMINI_API_KEY is set', async () => {
  const sdkCalls = [];
  const mockClient = {
    interactions: {
      async create(payload) {
        sdkCalls.push(payload);
        return {
          output_text: JSON.stringify({
            transcript: 'Ramesh ko dedh sau rupaye ka udhaar diya',
            language: 'hi',
          }),
        };
      },
    },
  };

  const provider = createGeminiSttProvider(
    { geminiApiKey: 'test-gem-key', geminiSttModel: 'gemini-3.5-flash-lite' },
    { client: mockClient }
  );
  assert.equal(provider.isConfigured(), true);
  assert.equal(provider.name, 'Gemini Speech-to-Text');

  const wav = createValidPcmWav({ durationSec: 0.5 });
  const result = await provider.transcribe({
    audioBuffer: wav,
    languages: ['hi', 'en'],
    dictionaryContext: ['Ramesh Sharma'],
  });

  assert.equal(sdkCalls.length, 1);
  assert.equal(sdkCalls[0].model, 'gemini-3.5-flash-lite');
  assert.equal(sdkCalls[0].input[1].type, 'audio');
  assert.equal(sdkCalls[0].input[1].mime_type, 'audio/wav');
  assert.equal(sdkCalls[0].input[1].data, wav.toString('base64'));
  assert.match(sdkCalls[0].system_instruction, /Ramesh Sharma/);
  assert.deepEqual(result, {
    transcript: 'Ramesh ko dedh sau rupaye ka udhaar diya',
    language: 'hi',
  });

  // Selector behavior
  const autoGemini = createVoiceProvider({
    sttProvider: 'auto',
    geminiApiKey: 'test-gem-key',
    geminiSttModel: 'gemini-3.5-flash-lite',
    wisprFlowApiKey: '',
  });
  assert.equal(autoGemini.isConfigured(), true);
  assert.equal(autoGemini.name, 'Gemini Speech-to-Text');

  const autoNone = createVoiceProvider({
    sttProvider: 'auto',
    geminiApiKey: '',
    wisprFlowApiKey: '',
  });
  assert.equal(autoNone.isConfigured(), false);
});

test('Module 07: validateWavBuffer rejects corrupt, too-short, and too-long audio', () => {
  assert.throws(() => validateWavBuffer(Buffer.from('not a wav file')));
  assert.throws(() => validateWavBuffer(createValidPcmWav({ durationSec: 0.02 })));
  assert.throws(() =>
    validateWavBuffer(createValidPcmWav({ durationSec: 3 }), { maxDurationSec: 2 })
  );
  const info = validateWavBuffer(createValidPcmWav({ durationSec: 0.5 }), {
    maxDurationSec: 120,
  });
  assert.equal(info.sampleRate, 16000);
  assert.equal(info.channels, 1);
});

test('Module 07: missing API key returns clear not_configured state while typed command fallback still works', async () => {
  const port = await getFreePort();
  const ctx = await startServer({
    skipDotenv: true,
    envOverrides: {
      PORT: String(port),
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
      WISPR_FLOW_API_KEY: '',
      GEMINI_API_KEY: '',
    },
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;
  const demo = getDemoCredentials(ctx.config);

  try {
    const { csrf, cookieHeader } = await loginSession(baseUrl, demo.email, demo.password);

    const statusRes = await fetch(`${baseUrl}/api/voice/status`, {
      headers: { Cookie: cookieHeader },
    });
    assert.equal(statusRes.status, 200);
    const statusJson = await statusRes.json();
    assert.equal(statusJson.configured, false);
    assert.equal(statusJson.message, 'Speech recognition is not configured.');

    const form = new FormData();
    form.append('audio', new Blob([createValidPcmWav()], { type: 'audio/wav' }), 'test.wav');

    const transcribeRes = await fetch(`${baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'X-CSRF-Token': csrf },
      body: form,
    });
    assert.equal(transcribeRes.status, 503);
    assert.deepEqual(await transcribeRes.json(), {
      status: 'not_configured',
      message: 'Speech recognition is not configured.',
    });
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});

test('Module 07: multipart transcription, validation, oversized/invalid uploads, rate limiting, temp cleanup, and zero DB writes', async () => {
  let shouldFailProvider = false;
  let capturedDict = null;

  const mockVoiceProvider = {
    name: 'Wispr Flow',
    isConfigured: () => true,
    async transcribe({ dictionaryContext }) {
      capturedDict = dictionaryContext;
      if (shouldFailProvider) {
        const { AppError } = await import('../../server/src/middleware/errorHandler.js');
        throw new AppError(503, 'voice_provider_error', 'Provider unreachable');
      }
      return {
        transcript: 'Ramesh ko 500 rupaye ka udhaar diya',
        language: 'hi',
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
      VOICE_MAX_BYTES: '40000', // ~40KB limit for testing oversized rejections
      VOICE_MAX_DURATION_SEC: '2',
      VOICE_RATE_LIMIT_MAX: '6',
    },
    voiceProvider: mockVoiceProvider,
  });

  const baseUrl = `http://127.0.0.1:${ctx.port}`;
  const demo = getDemoCredentials(ctx.config);
  const tempDir = path.join(os.tmpdir(), 'dukaan-saathi-voice');

  try {
    // Unauthenticated rejected
    const unauth = await fetch(`${baseUrl}/api/voice/transcribe`, { method: 'POST' });
    assert.equal(unauth.status, 401);

    const { csrf, cookieHeader } = await loginSession(baseUrl, demo.email, demo.password);

    // Seed a store customer so dictionary_context is populated from req.storeId
    await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify({ name: 'Ramesh Sharma' }),
    });

    // Missing CSRF rejected
    const noCsrf = await fetch(`${baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: { Cookie: cookieHeader },
    });
    assert.equal(noCsrf.status, 403);

    // 1. Valid multipart WAV upload -> 200 success + store dictionary context + 0 DB writes
    const validForm = new FormData();
    validForm.append('audio', new Blob([createValidPcmWav()], { type: 'audio/wav' }), 'rec.wav');
    const okRes = await fetch(`${baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'X-CSRF-Token': csrf },
      body: validForm,
    });
    assert.equal(okRes.status, 200);
    assert.deepEqual(await okRes.json(), {
      status: 'success',
      transcript: 'Ramesh ko 500 rupaye ka udhaar diya',
      language: 'hi',
    });
    assert.deepEqual(capturedDict, ['Ramesh Sharma']);
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS c FROM transactions').get().c, 0);

    // 2. Invalid MIME type (text/plain) -> 400
    const badMimeForm = new FormData();
    badMimeForm.append('audio', new Blob(['hello'], { type: 'text/plain' }), 'bad.txt');
    const badMime = await fetch(`${baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'X-CSRF-Token': csrf },
      body: badMimeForm,
    });
    assert.equal(badMime.status, 400);

    // 3. Spoofed audio/wav with non-WAV bytes -> 400
    const spoofWavForm = new FormData();
    spoofWavForm.append('audio', new Blob(['not real wav bytes'.repeat(5)], { type: 'audio/wav' }), 'fake.wav');
    const spoofWav = await fetch(`${baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'X-CSRF-Token': csrf },
      body: spoofWavForm,
    });
    assert.equal(spoofWav.status, 400);

    // 4. Oversized file (> 40KB) -> 413
    const hugeForm = new FormData();
    hugeForm.append(
      'audio',
      new Blob([createValidPcmWav({ durationSec: 1.5 })], { type: 'audio/wav' }),
      'huge.wav'
    );
    const hugeRes = await fetch(`${baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'X-CSRF-Token': csrf },
      body: hugeForm,
    });
    assert.equal(hugeRes.status, 413);

    // 5. Provider failure -> 503
    shouldFailProvider = true;
    const failForm = new FormData();
    failForm.append('audio', new Blob([createValidPcmWav()], { type: 'audio/wav' }), 'rec.wav');
    const failRes = await fetch(`${baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'X-CSRF-Token': csrf },
      body: failForm,
    });
    assert.equal(failRes.status, 503);

    // 6. Rate limiting triggers on 7th request (VOICE_RATE_LIMIT_MAX=6)
    const extra1 = new FormData();
    extra1.append('audio', new Blob([createValidPcmWav()], { type: 'audio/wav' }), 'rec.wav');
    await fetch(`${baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'X-CSRF-Token': csrf },
      body: extra1,
    });
    const rateLimited = await fetch(`${baseUrl}/api/voice/transcribe`, {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'X-CSRF-Token': csrf },
      body: extra1,
    });
    assert.equal(rateLimited.status, 429);

    // Confirm temp audio files were cleaned up
    const remainingFiles = fs.existsSync(tempDir) ? fs.readdirSync(tempDir) : [];
    assert.equal(remainingFiles.length, 0);
  } finally {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
});
