import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { onRequest } from 'firebase-functions/v2/https';

import { createApp } from './server_src/app.js';
import { ensureDemoAccount } from './server_src/config/demoCredentials.js';
import { loadConfig } from './server_src/config/env.js';
import { createFirestoreDb } from './server_src/database/firestoreDb.js';

let appPromise = null;

async function getExpressApp() {
  if (!appPromise) {
    appPromise = (async () => {
      if (getApps().length === 0) {
        initializeApp();
      }
      const firestore = getFirestore();
      const db = createFirestoreDb(firestore);
      const config = loadConfig(
        {
          NODE_ENV: process.env.NODE_ENV || 'production',
          APP_BASE_URL: process.env.APP_BASE_URL || 'https://dukaan-saathi-2026.web.app',
          CORS_ORIGIN:
            process.env.CORS_ORIGIN ||
            'https://dukaan-saathi-2026.web.app,https://dukaan-saathi-2026.firebaseapp.com',
        },
        { skipDotenv: true }
      );

      await ensureDemoAccount(db, config);

      const app = createApp({ db, config });
      app.set('trust proxy', 1);
      return app;
    })();
  }
  return appPromise;
}

export const api = onRequest(
  {
    region: 'asia-south1',
    memory: '512MiB',
    timeoutSeconds: 60,
  },
  async (req, res) => {
    const app = await getExpressApp();
    return app(req, res);
  }
);
