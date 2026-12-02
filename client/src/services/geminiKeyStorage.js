const GEMINI_KEY_STORAGE_KEY = 'ds_gemini_api_key';

export function getSessionGeminiKey() {
  if (typeof sessionStorage === 'undefined') return '';
  return (sessionStorage.getItem(GEMINI_KEY_STORAGE_KEY) || '').trim();
}

export function setSessionGeminiKey(key) {
  if (typeof sessionStorage === 'undefined') return;
  const trimmed = String(key || '').trim();
  if (trimmed) {
    sessionStorage.setItem(GEMINI_KEY_STORAGE_KEY, trimmed);
  } else {
    sessionStorage.removeItem(GEMINI_KEY_STORAGE_KEY);
  }
}

export function isBrowserGeminiConfigured() {
  return Boolean(getSessionGeminiKey());
}
