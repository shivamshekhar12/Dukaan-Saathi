import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Opens a SQLite database using Node's built-in node:sqlite DatabaseSync
 * and applies required safety PRAGMAs.
 */
export function openDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

const txDepthMap = new WeakMap();

/**
 * Runs a callback inside an explicit SQLite transaction, using SAVEPOINTs
 * transparently if nested inside an active withTransaction call.
 */
export function withTransaction(db, fn) {
  const depth = txDepthMap.get(db) || 0;
  if (depth > 0) {
    const spName = `ds_sp_${depth}`;
    db.exec(`SAVEPOINT ${spName};`);
    txDepthMap.set(db, depth + 1);
    try {
      const result = fn();
      db.exec(`RELEASE SAVEPOINT ${spName};`);
      return result;
    } catch (err) {
      try {
        db.exec(`ROLLBACK TO SAVEPOINT ${spName}; RELEASE SAVEPOINT ${spName};`);
      } catch {
        // Ignore rollback error if transaction was already aborted
      }
      throw err;
    } finally {
      txDepthMap.set(db, depth);
    }
  }

  db.exec('BEGIN IMMEDIATE;');
  txDepthMap.set(db, 1);
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback error if transaction was already closed
    }
    throw err;
  } finally {
    txDepthMap.set(db, 0);
  }
}
