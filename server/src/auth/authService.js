import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { withTransaction } from '../database/db.js';
import * as fsRepos from '../database/firestoreRepos.js';
import { AppError } from '../middleware/errorHandler.js';

export function hashPassword(password, rounds = 12) {
  return bcrypt.hashSync(password, rounds);
}

export function verifyPassword(password, passwordHash) {
  if (!passwordHash || typeof password !== 'string') {
    return false;
  }
  return bcrypt.compareSync(password, passwordHash);
}

export function createSession(db, userId, ttlHours = 168) {
  if (db?.isFirestore) return fsRepos.createSession(db.firestore, userId, ttlHours);
  const sessionId = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000).toISOString();

  db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(
    sessionId,
    userId,
    expiresAt
  );

  return { sessionId, expiresAt };
}

export function getSessionWithUser(db, sessionId) {
  if (db?.isFirestore) return fsRepos.getSessionWithUser(db.firestore, sessionId);
  if (!sessionId || typeof sessionId !== 'string') {
    return null;
  }

  const row = db
    .prepare(
      `SELECT
        s.id AS session_id,
        s.expires_at AS expires_at,
        u.id AS user_id,
        u.name AS user_name,
        u.email AS user_email,
        u.created_at AS user_created_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.id = ?`
    )
    .get(sessionId);

  if (!row) {
    return null;
  }

  if (row.expires_at <= new Date().toISOString()) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    return null;
  }

  return {
    sessionId: row.session_id,
    expiresAt: row.expires_at,
    user: {
      id: row.user_id,
      name: row.user_name,
      email: row.user_email,
      createdAt: row.user_created_at,
    },
  };
}

export function getUserStoreMembership(db, userId) {
  if (db?.isFirestore) return fsRepos.getUserStoreMembership(db.firestore, userId);
  const row = db
    .prepare(
      `SELECT
        st.id AS store_id,
        st.name AS store_name,
        st.created_at AS store_created_at,
        sm.role AS role
      FROM store_members sm
      JOIN stores st ON st.id = sm.store_id
      WHERE sm.user_id = ?
      ORDER BY st.created_at ASC
      LIMIT 1`
    )
    .get(userId);

  if (!row) {
    return null;
  }

  return {
    id: row.store_id,
    name: row.store_name,
    role: row.role,
    createdAt: row.store_created_at,
  };
}

export function loginWithPassword(db, config, email, password) {
  if (db?.isFirestore) return fsRepos.loginWithPassword(db.firestore, config, email, password);
  const normalizedEmail = email.trim().toLowerCase();
  const user = db
    .prepare('SELECT id, name, email, password_hash, created_at FROM users WHERE email = ?')
    .get(normalizedEmail);

  if (!user || !verifyPassword(password, user.password_hash)) {
    throw new AppError(401, 'invalid_credentials', 'Invalid email or password');
  }

  const store = getUserStoreMembership(db, user.id);
  if (!store) {
    throw new AppError(
      403,
      'no_store_membership',
      'User does not belong to an active store'
    );
  }

  const session = createSession(db, user.id, config.sessionTtlHours);
  return {
    sessionId: session.sessionId,
    expiresAt: session.expiresAt,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.created_at,
    },
    store,
  };
}

export function logoutSession(db, sessionId) {
  if (db?.isFirestore) return fsRepos.logoutSession(db.firestore, sessionId);
  if (!sessionId) return;
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
}

export function buildGoogleAuthUrl(config, state) {
  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: config.googleRedirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'online',
    prompt: 'select_account',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function defaultExchangeGoogleCode(config, code) {
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: config.googleRedirectUri,
      grant_type: 'authorization_code',
    }),
  });

  if (!tokenResponse.ok) {
    throw new AppError(401, 'oauth_failed', 'Failed to exchange Google authorization code');
  }

  const tokenData = await tokenResponse.json();
  const userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });

  if (!userInfoRes.ok) {
    throw new AppError(401, 'oauth_failed', 'Failed to fetch Google user profile');
  }

  const profile = await userInfoRes.json();
  if (!profile?.sub || !profile?.email) {
    throw new AppError(400, 'oauth_invalid_profile', 'Google account did not return sub and email');
  }

  return {
    sub: profile.sub,
    email: profile.email,
    name: profile.name || profile.email.split('@')[0],
  };
}

function provisionEmptyStoreUser(db, { name, email, googleSubject = null, storeName }) {
  const now = new Date().toISOString();
  const userId = crypto.randomUUID();
  const storeId = crypto.randomUUID();
  const memberId = crypto.randomUUID();
  const settingsId = crypto.randomUUID();

  withTransaction(db, () => {
    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, google_subject, created_at)
       VALUES (?, ?, ?, NULL, ?, ?)`
    ).run(userId, name, email, googleSubject, now);

    db.prepare('INSERT INTO stores (id, name, created_at) VALUES (?, ?, ?)').run(
      storeId,
      storeName,
      now
    );

    db.prepare(
      'INSERT INTO store_members (id, store_id, user_id, role) VALUES (?, ?, ?, ?)'
    ).run(memberId, storeId, userId, 'owner');

    db.prepare(
      'INSERT INTO settings (id, store_id, language, voice_enabled) VALUES (?, ?, ?, ?)'
    ).run(settingsId, storeId, 'en', 0);
  });

  return { id: userId, name, email, created_at: now };
}

export function loginAsGuest(db, config) {
  if (db?.isFirestore) return fsRepos.loginAsGuest(db.firestore, config);
  const suffix = crypto.randomBytes(4).toString('hex');
  const user = provisionEmptyStoreUser(db, {
    name: 'Guest Shopkeeper',
    email: `guest-${suffix}@guest.dukaansaathi.local`,
    storeName: 'Guest Kirana Store',
  });

  const store = getUserStoreMembership(db, user.id);
  const session = createSession(db, user.id, config.sessionTtlHours);

  return {
    sessionId: session.sessionId,
    expiresAt: session.expiresAt,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.created_at,
    },
    store,
  };
}

export async function authenticateGoogleUser(
  db,
  config,
  code,
  { exchangeGoogleCode = defaultExchangeGoogleCode } = {}
) {
  if (db?.isFirestore) {
    return fsRepos.authenticateGoogleUser(db.firestore, config, code, exchangeGoogleCode);
  }
  const profile = await exchangeGoogleCode(config, code);
  if (!profile?.sub || !profile?.email) {
    throw new AppError(400, 'oauth_invalid_profile', 'Google profile missing required fields');
  }

  const email = profile.email.trim().toLowerCase();
  const displayName = (profile.name || email.split('@')[0]).trim();

  let user = db
    .prepare('SELECT id, name, email, created_at FROM users WHERE google_subject = ? OR email = ?')
    .get(profile.sub, email);

  if (!user) {
    user = provisionEmptyStoreUser(db, {
      name: displayName,
      email,
      googleSubject: profile.sub,
      storeName: `${displayName}'s Kirana Store`,
    });
  } else {
    db.prepare(
      'UPDATE users SET google_subject = COALESCE(google_subject, ?) WHERE id = ?'
    ).run(profile.sub, user.id);
  }

  const store = getUserStoreMembership(db, user.id);
  if (!store) {
    throw new AppError(
      403,
      'no_store_membership',
      'User does not belong to an active store'
    );
  }

  const session = createSession(db, user.id, config.sessionTtlHours);
  return {
    sessionId: session.sessionId,
    expiresAt: session.expiresAt,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      createdAt: user.created_at,
    },
    store,
  };
}
