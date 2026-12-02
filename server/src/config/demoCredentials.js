import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { withTransaction } from '../database/db.js';
import * as fsRepos from '../database/firestoreRepos.js';

export function getDemoCredentials(config) {
  return {
    email: config.demoEmail,
    password: config.demoPassword,
    name: config.demoUserName,
    storeName: config.demoStoreName,
  };
}

/**
 * Idempotently provisions the demo user, an empty demo store, owner membership,
 * and default store settings. Never seeds customers or transaction data.
 */
export function ensureDemoAccount(db, config) {
  if (db?.isFirestore) return fsRepos.ensureDemoAccount(db.firestore, config);
  const demo = getDemoCredentials(config);

  const existingUser = db
    .prepare('SELECT id FROM users WHERE email = ?')
    .get(demo.email);

  if (existingUser) {
    const existingMembership = db
      .prepare('SELECT store_id FROM store_members WHERE user_id = ? LIMIT 1')
      .get(existingUser.id);
    if (existingMembership) {
      return { userId: existingUser.id, storeId: existingMembership.store_id };
    }
  }

  const now = new Date().toISOString();
  const userId = existingUser ? existingUser.id : crypto.randomUUID();
  const storeId = crypto.randomUUID();
  const memberId = crypto.randomUUID();
  const settingsId = crypto.randomUUID();
  const passwordHash = existingUser ? null : bcrypt.hashSync(demo.password, config.bcryptRounds);

  withTransaction(db, () => {
    if (!existingUser) {
      db.prepare(
        `INSERT INTO users (id, name, email, password_hash, google_subject, created_at)
         VALUES (?, ?, ?, ?, NULL, ?)`
      ).run(userId, demo.name, demo.email, passwordHash, now);
    }

    db.prepare('INSERT INTO stores (id, name, created_at) VALUES (?, ?, ?)').run(
      storeId,
      demo.storeName,
      now
    );

    db.prepare(
      'INSERT INTO store_members (id, store_id, user_id, role) VALUES (?, ?, ?, ?)'
    ).run(memberId, storeId, userId, 'owner');

    db.prepare(
      'INSERT INTO settings (id, store_id, language, voice_enabled) VALUES (?, ?, ?, ?)'
    ).run(settingsId, storeId, 'en', 0);
  });

  return { userId, storeId };
}
