import { authRequest, readCookie } from './authService.js';
import { IS_FIREBASE_MODE } from './firebaseClient.js';
import { devanagariToHinglish } from './languageCatalog.js';

let activeLiveSession = null;

export function isMobileBrowser() {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}

export function isSecureContextForVoice() {
  if (typeof window === 'undefined') return true;
  if (window.isSecureContext === true) return true;
  const host = window.location?.hostname || '';
  return host === 'localhost' || host === '127.0.0.1';
}

export function isBrowserVoiceSupported() {
  return Boolean(
    typeof window !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      (window.AudioContext || window.webkitAudioContext)
  );
}

export function isLiveSpeechPreviewSupported() {
  return Boolean(
    typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition)
  );
}

function mapSpeechError(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission denied. Please allow mic access in your browser settings.';
    case 'audio-capture':
      return 'Microphone is unavailable or in use by another app.';
    case 'no-speech':
      return 'No speech detected. Tap the mic and speak clearly.';
    case 'network':
      return 'Voice recognition needs an internet connection on this browser.';
    default:
      return code ? `Voice recognition error (${code}).` : 'Voice recognition failed.';
  }
}

/**
 * Starts browser-native real-time speech recognition compatible with both
 * desktop browsers and mobile browsers (Android Chrome & iOS Safari).
 * Rebuilds transcripts from event.results[0..N-1] to prevent Android Chrome
 * word duplication, and waits for final results before resolving stop().
 */
export function startLiveSpeechPreview({
  lang = 'hi-IN',
  onUpdate,
  onEnd,
  onError,
  SpeechRecognitionCtor,
  mobile,
} = {}) {
  const SpeechRec =
    SpeechRecognitionCtor ||
    (typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition));
  if (!SpeechRec) return null;

  if (activeLiveSession) {
    try {
      activeLiveSession.abort();
    } catch {
      // Ignore cleanup race from previous session
    }
    activeLiveSession = null;
  }

  const isMobile = mobile !== undefined ? Boolean(mobile) : isMobileBrowser();
  const recognition = new SpeechRec();
  recognition.continuous = !isMobile;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  recognition.lang = lang;

  let aborted = false;
  let ended = false;
  let stopRequested = false;
  let lastCombined = '';
  let resolveStop = null;
  let stopTimer = null;

  function detachLifecycleListeners() {
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pagehide', onPageHide);
    }
  }

  function finish() {
    if (ended) return;
    ended = true;
    detachLifecycleListeners();
    if (activeLiveSession === controller) {
      activeLiveSession = null;
    }
    if (stopTimer) {
      clearTimeout(stopTimer);
      stopTimer = null;
    }
    if (resolveStop) {
      const done = resolveStop;
      resolveStop = null;
      done(lastCombined);
    } else if (!aborted) {
      onEnd?.(lastCombined);
    }
  }

  const shouldTransliterateHi = String(lang || '').toLowerCase().startsWith('hi');
  const formatOutput = (s) => (shouldTransliterateHi ? devanagariToHinglish(s) : s);

  recognition.onresult = (event) => {
    if (aborted) return;
    const finalParts = [];
    const interimParts = [];
    for (let i = 0; i < event.results.length; i += 1) {
      const piece = (event.results[i][0]?.transcript || '').trim();
      if (!piece) continue;
      if (event.results[i].isFinal) {
        finalParts.push(piece);
      } else {
        interimParts.push(piece);
      }
    }
    const finalText = formatOutput(finalParts.join(' ').trim());
    const interimText = formatOutput(interimParts.join(' ').trim());
    const combined = `${finalText} ${interimText}`.trim();
    lastCombined = combined;
    onUpdate?.({ finalText, interimText, combined });
  };

  recognition.onerror = (event) => {
    if (aborted) return;
    const code = event?.error || 'unknown';
    if (code === 'aborted' && stopRequested) {
      return;
    }
    onError?.({ code, message: mapSpeechError(code) });
  };

  recognition.onend = () => {
    finish();
  };

  const controller = {
    stop() {
      if (ended) return Promise.resolve(lastCombined);
      stopRequested = true;
      return new Promise((resolve) => {
        resolveStop = resolve;
        stopTimer = setTimeout(finish, 700);
        try {
          recognition.stop();
        } catch {
          finish();
        }
      });
    },
    abort() {
      if (aborted) return;
      aborted = true;
      stopRequested = true;
      try {
        recognition.abort();
      } catch {
        // Ignore abort race
      }
      finish();
    },
  };

  function onVisibilityChange() {
    if (typeof document !== 'undefined' && document.hidden && !ended && !aborted) {
      stopRequested = true;
      try {
        recognition.stop();
      } catch {
        controller.abort();
      }
    }
  }

  function onPageHide() {
    if (!ended && !aborted) {
      controller.abort();
    }
  }

  activeLiveSession = controller;
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', onPageHide);
  }

  try {
    recognition.start();
  } catch (err) {
    detachLifecycleListeners();
    if (activeLiveSession === controller) activeLiveSession = null;
    onError?.({
      code: 'start_failed',
      message: err?.message || 'Could not start speech recognition.',
    });
    return null;
  }

  return controller;
}

export async function getVoiceStatus() {
  if (IS_FIREBASE_MODE) {
    return {
      configured: isLiveSpeechPreviewSupported(),
      provider: 'browser_speech',
    };
  }
  return authRequest('/api/voice/status');
}

export async function transcribeAudioBlob(blob) {
  if (IS_FIREBASE_MODE) {
    return { transcript: '' };
  }
  const formData = new FormData();
  formData.append('audio', blob, 'recording.wav');

  const csrfToken = readCookie('dukaan_csrf');
  const headers = csrfToken ? { 'X-CSRF-Token': csrfToken } : {};

  const res = await fetch('/api/voice/transcribe', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: formData,
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.message || `Transcription failed (${res.status})`);
    err.status = res.status;
    err.code = data?.status || data?.error || 'voice_error';
    throw err;
  }

  return data;
}

/**
 * Starts hold-to-talk microphone capture using Web Audio API.
 * Resolves to { stop(): Promise<Blob>, cancel(): Promise<void> }.
 */
export async function startHoldToTalkRecording({ onLevel } = {}) {
  if (!isBrowserVoiceSupported()) {
    const err = new Error('Microphone recording is not supported in this browser.');
    err.code = 'unsupported_browser';
    throw err;
  }

  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
      },
    });
  } catch (err) {
    if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
      const denied = new Error(
        'Microphone permission was denied. Please allow mic access or use typed input below.'
      );
      denied.code = 'permission_denied';
      throw denied;
    }
    throw new Error(err?.message || 'Unable to access microphone.');
  }

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const audioCtx = new AudioCtx();
  const source = audioCtx.createMediaStreamSource(stream);
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  const chunks = [];
  let totalSamples = 0;
  const maxSamples = (audioCtx.sampleRate || 48000) * 120;
  let lastLevelAt = 0;
  let lastLevelVal = -1;
  let finished = false;

  processor.onaudioprocess = (event) => {
    if (finished || totalSamples >= maxSamples) return;
    const channelData = event.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(channelData));
    totalSamples += channelData.length;

    if (onLevel) {
      const now = Date.now();
      if (now - lastLevelAt < 100) return;
      let sumSquares = 0;
      for (let i = 0; i < channelData.length; i += 1) {
        sumSquares += channelData[i] * channelData[i];
      }
      const rms = Math.sqrt(sumSquares / channelData.length);
      const nextLevel = Math.min(1, rms * 6);
      if (Math.abs(nextLevel - lastLevelVal) >= 0.05 || nextLevel === 0) {
        lastLevelAt = now;
        lastLevelVal = nextLevel;
        onLevel(nextLevel);
      }
    }
  };

  source.connect(processor);
  processor.connect(audioCtx.destination);

  async function cleanup() {
    if (finished) return;
    finished = true;
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', handleBackgroundInterrupt);
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pagehide', handleBackgroundInterrupt);
    }
    processor.disconnect();
    source.disconnect();
    stream.getTracks().forEach((track) => track.stop());
    await audioCtx.close().catch(() => {});
  }

  function handleBackgroundInterrupt() {
    if (typeof document !== 'undefined' && document.hidden) {
      cleanup().catch(() => {});
    }
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', handleBackgroundInterrupt);
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', handleBackgroundInterrupt);
  }

  return {
    async stop() {
      const sourceRate = audioCtx.sampleRate;
      await cleanup();
      const merged = mergeFloat32(chunks);
      const resampled = resampleTo16kHz(merged, sourceRate);
      const wavBuffer = encodePcm16Wav(resampled, 16000);
      return new Blob([wavBuffer], { type: 'audio/wav' });
    },
    async cancel() {
      chunks.length = 0;
      await cleanup();
    },
  };
}

function mergeFloat32(chunks) {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

function resampleTo16kHz(samples, sourceRate) {
  const targetRate = 16000;
  if (sourceRate === targetRate) return samples;
  const ratio = sourceRate / targetRate;
  const length = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const pos = i * ratio;
    const low = Math.floor(pos);
    const high = Math.min(low + 1, samples.length - 1);
    const frac = pos - low;
    out[i] = samples[low] * (1 - frac) + samples[high] * frac;
  }
  return out;
}

function encodePcm16Wav(samples, sampleRate) {
  const dataLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}

function writeAscii(view, offset, str) {
  for (let i = 0; i < str.length; i += 1) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}
