import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { createGeminiClient } from './ai/gemini.client.js';
import { createGeminiTtsClient } from './ai/gemini.tts.js';
import { createRequireAuth } from './middleware/auth.js';
import { AppError, errorHandler } from './middleware/errorHandler.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { createStoreContext } from './middleware/storeContext.js';
import { createAuthRoutes } from './routes/auth.routes.js';
import { createCommandsRoutes } from './routes/commands.routes.js';
import { createCustomersRoutes } from './routes/customers.routes.js';
import { createDashboardRoutes } from './routes/dashboard.routes.js';
import { createExportRoutes } from './routes/export.routes.js';
import { createHealthRoutes } from './routes/health.routes.js';
import { createQueriesRoutes } from './routes/queries.routes.js';
import { createSettingsRoutes } from './routes/settings.routes.js';
import { createSpeechRoutes } from './routes/speech.routes.js';
import { createTransactionsRoutes } from './routes/transactions.routes.js';
import { createVoiceRoutes } from './routes/voice.routes.js';
import { createVoiceProvider } from './voice/providers/index.js';

export function createApp({
  db = null,
  config,
  googleOAuthClient,
  geminiClient,
  voiceProvider,
  ttsClient,
} = {}) {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          'img-src': ["'self'", 'data:'],
          'media-src': ["'self'", 'blob:'],
        },
      },
    })
  );

  const allowedOrigins = new Set(config.corsOrigins || []);
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
          return callback(null, true);
        }
        return callback(
          new AppError(403, 'cors_not_allowed', `Origin not allowed by CORS: ${origin}`)
        );
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.set('Pragma', 'no-cache');
    next();
  });

  app.use('/api/health', createHealthRoutes());

  if (db) {
    app.use('/api/auth', createAuthRoutes({ db, config, googleOAuthClient }));

    const requireAuth = createRequireAuth(db);
    const requireStoreContext = createStoreContext(db);
    const storeWriteRateLimiter = createRateLimiter({
      windowMs: 15 * 60 * 1000,
      max: 300,
      keyGenerator: (req) => `${req.storeId}:${req.user?.id || req.ip}`,
    });
    const exportRateLimiter = createRateLimiter({
      windowMs: 15 * 60 * 1000,
      max: 30,
      keyGenerator: (req) => `${req.storeId}:${req.user?.id || req.ip}`,
    });

    app.use('/api/settings', requireAuth, requireStoreContext, createSettingsRoutes({ db }));
    app.use(
      '/api/customers',
      requireAuth,
      requireStoreContext,
      storeWriteRateLimiter,
      createCustomersRoutes({ db })
    );
    app.use(
      '/api/transactions',
      requireAuth,
      requireStoreContext,
      storeWriteRateLimiter,
      createTransactionsRoutes({ db })
    );

    const resolvedGeminiClient = geminiClient || createGeminiClient(config);
    app.use(
      '/api/commands',
      requireAuth,
      requireStoreContext,
      createCommandsRoutes({ db, geminiClient: resolvedGeminiClient })
    );
    app.use(
      '/api/export',
      requireAuth,
      requireStoreContext,
      exportRateLimiter,
      createExportRoutes({ db })
    );

    const resolvedVoiceProvider = voiceProvider || createVoiceProvider(config);
    app.use(
      '/api/voice',
      requireAuth,
      requireStoreContext,
      createVoiceRoutes({ db, config, voiceProvider: resolvedVoiceProvider })
    );

    const resolvedTtsClient = ttsClient || createGeminiTtsClient(config);
    app.use(
      '/api/speech',
      requireAuth,
      requireStoreContext,
      createSpeechRoutes({ db, config, ttsClient: resolvedTtsClient })
    );
    app.use('/api/dashboard', requireAuth, requireStoreContext, createDashboardRoutes({ db }));
    app.use('/api/queries', requireAuth, requireStoreContext, createQueriesRoutes({ db }));
  }

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'not_found', message: 'API route not found' });
  });

  if (config.clientDistDir && fs.existsSync(path.join(config.clientDistDir, 'index.html'))) {
    app.use(express.static(config.clientDistDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(config.clientDistDir, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
