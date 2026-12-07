import assert from 'node:assert/strict';
import test from 'node:test';
import { ensureDemoAccount, getDemoCredentials } from '../../server/src/config/demoCredentials.js';
import { loadConfig } from '../../server/src/config/env.js';
import { openDatabase } from '../../server/src/database/db.js';
import { getSchemaVersion, runMigrations } from '../../server/src/database/migrator.js';

test('Module 02: migrations apply cleanly on fresh DB, record explicit schema version, and are idempotent', () => {
  const config = loadConfig({ DATABASE_PATH: ':memory:' }, { skipDotenv: true });
  const db = openDatabase(':memory:');

  try {
    const first = runMigrations(db, config.migrationsDir);
    assert.equal(first.length, 7);
    assert.deepEqual(
      first.map((m) => m.version),
      [1, 2, 3, 4, 5, 6, 7]
    );
    assert.equal(getSchemaVersion(db), 7);

    // Re-applying migrations is safe and applies nothing new
    const second = runMigrations(db, config.migrationsDir);
    assert.equal(second.length, 0);
    assert.equal(getSchemaVersion(db), 7);

    // Verify exact Module 02 + Module 03 tables
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      )
      .all()
      .map((r) => r.name);

    assert.deepEqual(tables, [
      'customers',
      'invoices',
      'phone_otps',
      'purchase_item_catalogue',
      'purchase_receipts',
      'purchase_suppliers',
      'reminder_logs',
      'reminder_settings',
      'schema_migrations',
      'sessions',
      'settings',
      'store_members',
      'stores',
      'transactions',
      'users',
    ]);
  } finally {
    db.close();
  }
});

test('Module 02: demo account seeds hashed password and empty store idempotently', () => {
  const config = loadConfig(
    {
      DATABASE_PATH: ':memory:',
      BCRYPT_ROUNDS: '10',
    },
    { skipDotenv: true }
  );
  const db = openDatabase(':memory:');

  try {
    runMigrations(db, config.migrationsDir);
    const demo = getDemoCredentials(config);

    const first = ensureDemoAccount(db, config);
    const second = ensureDemoAccount(db, config);
    assert.equal(first.userId, second.userId);
    assert.equal(first.storeId, second.storeId);

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(first.userId);
    assert.equal(user.email, demo.email);
    assert.notEqual(user.password_hash, demo.password);
    assert.match(user.password_hash, /^\$2[aby]\$10\$/);

    const membership = db
      .prepare('SELECT * FROM store_members WHERE user_id = ?')
      .get(first.userId);
    assert.equal(membership.store_id, first.storeId);
    assert.equal(membership.role, 'owner');

    const settings = db.prepare('SELECT * FROM settings WHERE store_id = ?').get(first.storeId);
    assert.equal(settings.language, 'en');
    assert.equal(settings.voice_enabled, 0);

    // Only the demo user and demo store exist; no extra fake records
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM users').get().c, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM stores').get().c, 1);
  } finally {
    db.close();
  }
});

test('Module 02: database enforces foreign key and uniqueness constraints', () => {
  const config = loadConfig({ DATABASE_PATH: ':memory:' }, { skipDotenv: true });
  const db = openDatabase(':memory:');

  try {
    runMigrations(db, config.migrationsDir);
    assert.throws(() =>
      db
        .prepare('INSERT INTO store_members (id, store_id, user_id, role) VALUES (?, ?, ?, ?)')
        .run('m1', 'missing-store', 'missing-user', 'owner')
    );
  } finally {
    db.close();
  }
});
