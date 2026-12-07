import { IS_FIREBASE_MODE } from './firebaseClient.js';
import { firebaseAuthApi } from './firebaseStore.js';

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
  isFirebaseMode: IS_FIREBASE_MODE,
  getMe: () => (IS_FIREBASE_MODE ? firebaseAuthApi.getMe() : authRequest('/api/auth/me')),
  login: (email, password) =>
    IS_FIREBASE_MODE
      ? firebaseAuthApi.login(email, password)
      : authRequest('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        }),
  loginAsGuest: () =>
    IS_FIREBASE_MODE
      ? firebaseAuthApi.loginAsGuest()
      : authRequest('/api/auth/guest', {
          method: 'POST',
        }),
  loginWithGoogle: () =>
    IS_FIREBASE_MODE ? firebaseAuthApi.loginWithGoogle() : Promise.resolve(null),
  requestPhoneOtp: ({ phone }) =>
    IS_FIREBASE_MODE
      ? Promise.reject(
          new Error('Phone OTP requires the Express/SQLite server backend or configured Firebase Phone Auth.')
        )
      : authRequest('/api/auth/otp/request', {
          method: 'POST',
          body: JSON.stringify({ phone }),
        }),
  verifyPhoneOtp: ({ phone, otp, name, shopName }) =>
    IS_FIREBASE_MODE
      ? Promise.reject(
          new Error('Phone OTP verification requires the Express/SQLite server backend.')
        )
      : authRequest('/api/auth/otp/verify', {
          method: 'POST',
          body: JSON.stringify({ phone, otp, name, shopName }),
        }),
  logout: () =>
    IS_FIREBASE_MODE
      ? firebaseAuthApi.logout()
      : authRequest('/api/auth/logout', {
          method: 'POST',
        }),
  updateProfile: (payload) =>
    IS_FIREBASE_MODE
      ? firebaseAuthApi.updateProfile(payload)
      : authRequest('/api/auth/profile', {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
  listBusinesses: () =>
    IS_FIREBASE_MODE ? firebaseAuthApi.listBusinesses() : Promise.resolve({ businesses: [], activeStoreId: null }),
  createBusiness: (payload) =>
    IS_FIREBASE_MODE
      ? firebaseAuthApi.createBusiness(payload)
      : Promise.reject(new Error('Multi-business switching requires Firebase cloud mode')),
  switchBusiness: (storeId) =>
    IS_FIREBASE_MODE
      ? firebaseAuthApi.switchBusiness(storeId)
      : Promise.reject(new Error('Multi-business switching requires Firebase cloud mode')),
  updateBusiness: (storeId, payload) =>
    IS_FIREBASE_MODE
      ? firebaseAuthApi.updateBusiness(storeId, payload)
      : authRequest('/api/auth/profile', {
          method: 'PATCH',
          body: JSON.stringify({ shopName: payload?.name }),
        }),
  getGoogleAuthUrl: () => '/api/auth/google',
};
