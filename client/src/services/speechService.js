import { authRequest, readCookie } from './authService.js';
import { amountPaiseToWords, formatPaiseToRupees } from './commandService.js';
import { IS_FIREBASE_MODE } from './firebaseClient.js';
import { firebaseLedgerApi } from './firebaseStore.js';
import { getPreferredSpeechLocale } from './languageCatalog.js';

export function requiresAdditionalConfirmation(amountPaise, thresholdPaise = 1_000_000) {
  return Number.isSafeInteger(amountPaise) && amountPaise >= thresholdPaise;
}

export function buildTransactionReadbackText({ draft, customerName }) {
  if (!draft) return '';
  const rupees = formatPaiseToRupees(draft.amount_paise);
  const words = amountPaiseToWords(draft.amount_paise);
  const who = customerName ? `for ${customerName}` : 'at store level';
  const desc = draft.description ? `, ${draft.description}` : '';
  return `Confirm ${draft.type} ${who}: ${rupees}, ${words}${desc}.`;
}

export async function getSpeechStatus() {
  if (IS_FIREBASE_MODE) return firebaseLedgerApi.getSpeechStatus();
  return authRequest('/api/speech/status');
}

export async function updateSpeechSettings({ voiceEnabled, language }) {
  if (IS_FIREBASE_MODE) return firebaseLedgerApi.updateSpeechSettings({ voiceEnabled, language });
  return authRequest('/api/settings', {
    method: 'PATCH',
    body: JSON.stringify({ voiceEnabled, language }),
  });
}

export async function synthesizeSpeechBlob({ text, language = 'en' }) {
  if (IS_FIREBASE_MODE) {
    return {
      browserSpeech: true,
      text,
      locale: getPreferredSpeechLocale(language),
    };
  }
  const csrfToken = readCookie('dukaan_csrf');
  const headers = {
    'Content-Type': 'application/json',
    ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
  };

  const res = await fetch('/api/speech/synthesize', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify({ text, language }),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => null);
    const err = new Error(data?.message || `Speech synthesis failed (${res.status})`);
    err.status = res.status;
    err.code = data?.error || data?.status || 'tts_error';
    throw err;
  }

  return res.blob();
}

/**
 * Plays an audio Blob using a temporary ObjectURL and always revokes the URL
 * on completion, error, or explicit stop() to prevent browser resource leaks.
 */
export function playAudioBlob(blob, { onEnded, onError } = {}) {
  if (!blob) {
    if (onEnded) onEnded();
    return { stop: () => {} };
  }
  if (blob.browserSpeech) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      if (onEnded) onEnded();
      return { stop: () => {} };
    }
    const synth = window.speechSynthesis;
    synth.cancel();
    const utter = new SpeechSynthesisUtterance(blob.text);
    utter.lang = blob.locale || 'hi-IN';
    let stopped = false;
    utter.onend = () => {
      if (!stopped && onEnded) onEnded();
    };
    utter.onerror = () => {
      if (!stopped) {
        if (onError) onError(new Error('Speech synthesis playback failed'));
        else if (onEnded) onEnded();
      }
    };
    synth.speak(utter);
    return {
      stop() {
        stopped = true;
        synth.cancel();
      },
    };
  }
  const objectUrl = URL.createObjectURL(blob);
  const audio = new Audio(objectUrl);
  let cleanedUp = false;

  function cleanup() {
    if (cleanedUp) return;
    cleanedUp = true;
    audio.pause();
    audio.removeAttribute('src');
    URL.revokeObjectURL(objectUrl);
  }

  audio.addEventListener('ended', () => {
    cleanup();
    if (onEnded) onEnded();
  });

  audio.addEventListener('error', () => {
    cleanup();
    if (onError) onError(new Error('Audio playback failed'));
  });

  audio.play().catch((err) => {
    cleanup();
    if (onError) onError(err);
  });

  return {
    stop() {
      cleanup();
    },
  };
}
