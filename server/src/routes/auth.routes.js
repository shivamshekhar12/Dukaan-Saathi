import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  authenticateGoogleUser,
  buildGoogleAuthUrl,
  getSessionWithUser,
  getUserStoreMembership,
  loginAsGuest,
  loginWithPassword,
  logoutSession,
} from '../auth/authService.js';
import { isGoogleOAuthConfigured } from '../config/env.js';
import { SESSION_COOKIE_NAME } from '../middleware/auth.js';
import {
  CSRF_COOKIE_NAME,
  generateCsrfToken,
  requireCsrf,
  setCsrfCookie,
} from '../middleware/csrf.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { validateBody, validateQuery } from '../middleware/validate.js';

const OAUTH_STATE_COOKIE = 'dukaan_oauth_state';

const LoginBodySchema = z.object({
  email: z.string().trim().email('Valid email is required').max(254),
  password: z.string().min(1, 'Password is required').max(256),
});

const GoogleCallbackQuerySchema = z.object({
  code: z.string().min(1).max(2048),
  state: z.string().min(1).max(256),
});

const UpdateProfileSchema = z.object({
  name: z.string().trim().min(1, 'Full name is required').max(120),
  shopName: z.string().trim().min(1, 'Shop name is required').max(120),
  phone: z.string().trim().max(30).optional().nullable(),
});

export function createAuthRoutes({ db, config, googleOAuthClient } = {}) {
  const router = Router();
  const isProd = config.nodeEnv === 'production';

  const authRateLimiter = createRateLimiter({
    windowMs: config.authRateLimitWindowMs,
    max: config.authRateLimitMax,
  });

  function setSessionCookie(res, sessionId) {
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      maxAge: config.sessionTtlHours * 60 * 60 * 1000,
      path: '/',
    });
  }

  function clearSessionCookies(res) {
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      path: '/',
    });
    res.clearCookie(CSRF_COOKIE_NAME, {
      sameSite: 'lax',
      secure: isProd,
      path: '/',
    });
  }

  router.post('/login', authRateLimiter, validateBody(LoginBodySchema), async (req, res, next) => {
    try {
      const { email, password } = req.validatedBody;
      const result = await loginWithPassword(db, config, email, password);

      setSessionCookie(res, result.sessionId);
      setCsrfCookie(res, generateCsrfToken(), config);

      return res.json({
        authenticated: true,
        user: result.user,
        store: result.store,
        oauth: {
          googleEnabled: isGoogleOAuthConfigured(config),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/guest', authRateLimiter, async (_req, res, next) => {
    try {
      const result = await loginAsGuest(db, config);

      setSessionCookie(res, result.sessionId);
      setCsrfCookie(res, generateCsrfToken(), config);

      return res.json({
        authenticated: true,
        user: result.user,
        store: result.store,
        oauth: {
          googleEnabled: isGoogleOAuthConfigured(config),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/logout', requireCsrf, async (req, res, next) => {
    try {
      const sessionId = req.cookies?.[SESSION_COOKIE_NAME];
      await logoutSession(db, sessionId);
      clearSessionCookies(res);
      return res.json({ ok: true });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', async (req, res, next) => {
    try {
      const googleEnabled = isGoogleOAuthConfigured(config);
      const sessionId = req.cookies?.[SESSION_COOKIE_NAME];
      const session = await getSessionWithUser(db, sessionId);

      if (!session) {
        if (sessionId) {
          clearSessionCookies(res);
        }
        return res.json({
          authenticated: false,
          user: null,
          store: null,
          oauth: { googleEnabled },
        });
      }

      const store = await getUserStoreMembership(db, session.user.id);
      if (!store) {
        await logoutSession(db, session.sessionId);
        clearSessionCookies(res);
        return res.status(403).json({
          error: 'no_store_membership',
          message: 'User does not belong to any store',
        });
      }

      if (!req.cookies?.[CSRF_COOKIE_NAME]) {
        setCsrfCookie(res, generateCsrfToken(), config);
      }

      return res.json({
        authenticated: true,
        user: session.user,
        store,
        oauth: { googleEnabled },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.patch(
    '/profile',
    authRateLimiter,
    requireCsrf,
    validateBody(UpdateProfileSchema),
    async (req, res, next) => {
      try {
        const sessionId = req.cookies?.[SESSION_COOKIE_NAME];
        const session = await getSessionWithUser(db, sessionId);
        if (!session) {
          return res.status(401).json({
            error: 'unauthorized',
            message: 'Authentication required',
          });
        }
        const store = await getUserStoreMembership(db, session.user.id);
        if (!store) {
          return res.status(403).json({
            error: 'no_store_membership',
            message: 'User does not belong to any store',
          });
        }

        const { name, shopName } = req.validatedBody;
        if (!db?.isFirestore) {
          db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, session.user.id);
          db.prepare('UPDATE stores SET name = ? WHERE id = ?').run(shopName, store.id);
        }

        return res.json({
          user: { ...session.user, name },
          store: { ...store, name: shopName },
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  router.get('/google', authRateLimiter, (_req, res) => {
    if (!isGoogleOAuthConfigured(config)) {
      return res.status(503).json({
        error: 'not_configured',
        message: 'Google OAuth is not configured',
      });
    }

    const state = crypto.randomBytes(24).toString('hex');
    res.cookie(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      maxAge: 10 * 60 * 1000,
      path: '/',
    });

    return res.redirect(buildGoogleAuthUrl(config, state));
  });

  router.get(
    '/google/callback',
    authRateLimiter,
    validateQuery(GoogleCallbackQuerySchema),
    async (req, res, next) => {
      try {
        if (!isGoogleOAuthConfigured(config)) {
          return res.status(503).json({
            error: 'not_configured',
            message: 'Google OAuth is not configured',
          });
        }

        const { code, state } = req.validatedQuery;
        const savedState = req.cookies?.[OAUTH_STATE_COOKIE];

        res.clearCookie(OAUTH_STATE_COOKIE, {
          httpOnly: true,
          sameSite: 'lax',
          secure: isProd,
          path: '/',
        });

        if (
          typeof savedState !== 'string' ||
          savedState.length !== state.length ||
          !crypto.timingSafeEqual(Buffer.from(savedState), Buffer.from(state))
        ) {
          return res.status(400).json({
            error: 'invalid_oauth_state',
            message: 'Invalid or expired OAuth state',
          });
        }

        const result = await authenticateGoogleUser(db, config, code, {
          exchangeGoogleCode: googleOAuthClient?.exchangeCode,
        });

        setSessionCookie(res, result.sessionId);
        setCsrfCookie(res, generateCsrfToken(), config);

        return res.redirect('/');
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
