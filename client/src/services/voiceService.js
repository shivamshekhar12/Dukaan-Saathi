import { authRequest, readCookie } from './authService.js';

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

/**
 * Starts browser-native real-time speech recognition for instant word-by-word
 * visual typing while the user holds the mic button.
 * Returns { stop(): void, abort(): void } or null if unsupported.
 */
export function startLiveSpeechPreview({ lang = 'hi-IN', onUpdate } = {}) {
  if (!isLiveSpeechPreviewSupported()) return null;

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const recognition = new SpeechRec();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = lang;

  let finalText = '';
  let stopped = false;

  recognition.onresult = (event) => {
    if (stopped) return;
    let interimText = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const piece = event.results[i][0]?.transcript || '';
      if (event.results[i].isFinal) {
        finalText = `${finalText} ${piece}`.trim();
      } else {
        interimText = `${interimText} ${piece}`.trim();
      }
    }
    if (onUpdate) {
      onUpdate({
        finalText,
        interimText,
        combined: `${finalText} ${interimText}`.trim(),
      });
    }
  };

  recognition.onerror = () => {
    // Live preview is best-effort; server WAV transcription remains authoritative.
  };

  try {
    recognition.start();
  } catch {
    return null;
  }

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      try {
        recognition.stop();
      } catch {
        // Ignore stop race
      }
    },
    abort() {
      if (stopped) return;
      stopped = true;
      try {
        recognition.abort();
      } catch {
        // Ignore abort race
      }
    },
  };
}

export async function getVoiceStatus() {
  return authRequest('/api/voice/status');
}

export async function transcribeAudioBlob(blob) {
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
  let finished = false;

  processor.onaudioprocess = (event) => {
    if (finished) return;
    const channelData = event.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(channelData));

    if (onLevel) {
      let sumSquares = 0;
      for (let i = 0; i < channelData.length; i += 1) {
        sumSquares += channelData[i] * channelData[i];
      }
      const rms = Math.sqrt(sumSquares / channelData.length);
      onLevel(Math.min(1, rms * 6));
    }
  };

  source.connect(processor);
  processor.connect(audioCtx.destination);

  async function cleanup() {
    if (finished) return;
    finished = true;
    processor.disconnect();
    source.disconnect();
    stream.getTracks().forEach((track) => track.stop());
    await audioCtx.close().catch(() => {});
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
