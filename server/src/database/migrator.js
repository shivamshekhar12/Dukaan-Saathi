import fs from 'node:fs';
import path from 'node:path';
import { withTransaction } from './db.js';

function parseMigrationVersion(filename) {
  const match = /^(\d+)_.*\.sql$/.exec(filename);
  if (!match) {
    throw new Error(
      `Invalid migration filename "${filename}". Expected NNN_description.sql`
    );
  }
  return Number.parseInt(match[1], 10);
}

/**
 * Applies versioned SQL migrations in numeric order inside individual transactions.
 */
export function runMigrations(db, migrationsDir) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      filename TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL
    );
  `);

  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory does not exist: ${migrationsDir}`);
  }

  const migrations = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .map((filename) => ({
      filename,
      version: parseMigrationVersion(filename),
    }))
    .sort((a, b) => a.version - b.version);

  const checkStmt = db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?');
  const insertStmt = db.prepare(
    'INSERT INTO schema_migrations (version, filename, applied_at) VALUES (?, ?, ?)'
  );

  const applied = [];

  for (const migration of migrations) {
    const exists = checkStmt.get(migration.version);
    if (exists) {
      continue;
    }

    const sql = fs.readFileSync(path.join(migrationsDir, migration.filename), 'utf8');
    withTransaction(db, () => {
      db.exec(sql);
      insertStmt.run(migration.version, migration.filename, new Date().toISOString());
    });
    applied.push({ version: migration.version, filename: migration.filename });
  }

  return applied;
}

/**
 * Returns the highest applied schema version, or 0 if no migrations have been applied.
 */
export function getSchemaVersion(db) {
  const row = db
    .prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations')
    .get();
  return Number(row?.version || 0);
}
