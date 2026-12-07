import { pathToFileURL } from 'node:url';
import { createApp } from './app.js';
import { ensureDemoAccount } from './config/demoCredentials.js';
import { ensureDatabaseDirectory, loadConfig } from './config/env.js';
import { openDatabase } from './database/db.js';
import { runMigrations } from './database/migrator.js';

/**
 * Starts the Express server, initializes SQLite migrations, and ensures the
 * empty demo store/user exist without seeding any fake business data.
 */
export async function startServer({
  envOverrides = {},
  skipDotenv = false,
  googleOAuthClient,
  geminiClient,
  purchaseOcrClient,
  voiceProvider,
  ttsClient,
} = {}) {
  const config = loadConfig(envOverrides, { skipDotenv });
  ensureDatabaseDirectory(config.databasePath);

  const db = openDatabase(config.databasePath);
  try {
    runMigrations(db, config.migrationsDir);
    ensureDemoAccount(db, config);

    const app = createApp({
      db,
      config,
      googleOAuthClient,
      geminiClient,
      purchaseOcrClient,
      voiceProvider,
      ttsClient,
    });

    const server = await new Promise((resolve, reject) => {
      const srv = app.listen(config.port);
      srv.once('listening', () => resolve(srv));
      srv.once('error', (err) => reject(err));
    });

    server.once('close', () => {
      try {
        db.close();
      } catch {
        // Ignore if already closed
      }
    });

    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : config.port;

    return { server, app, db, config, port: actualPort };
  } catch (err) {
    try {
      db.close();
    } catch {
      // Ignore cleanup error
    }
    throw err;
  }
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  startServer()
    .then(({ server, port }) => {
      console.log(`Dukaan Saathi server listening on http://localhost:${port}`);

      const shutdown = () => {
        server.close(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('Failed to start Dukaan Saathi server:', err?.message || err);
      process.exit(1);
    });
}
