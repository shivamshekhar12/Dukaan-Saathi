export function readCookie(name) {
  const prefix = `${name}=`;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return '';
}

export async function authRequest(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (method !== 'GET' && method !== 'HEAD') {
    const csrfToken = readCookie('dukaan_csrf');
    if (csrfToken) {
      headers['X-CSRF-Token'] = csrfToken;
    }
  }

  const res = await fetch(path, {
    credentials: 'include',
    ...options,
    method,
    headers,
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(data?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data?.error || 'request_failed';
    throw err;
  }
  return data;
}

export const authService = {
  getMe: () => authRequest('/api/auth/me'),
  login: (email, password) =>
    authRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  loginAsGuest: () =>
    authRequest('/api/auth/guest', {
      method: 'POST',
    }),
  logout: () =>
    authRequest('/api/auth/logout', {
      method: 'POST',
    }),
  getGoogleAuthUrl: () => '/api/auth/google',
};
