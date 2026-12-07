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
import { normalizeIndianPhone, requestPhoneOtp, verifyPhoneOtp } from '../auth/otpService.js';
import { isGoogleOAuthConfigured } from '../config/env.js';
import * as fsRepos from '../database/firestoreRepos.js';
import { AppError } from '../middleware/errorHandler.js';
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

const UpdateProfileSchema = z
  .object({
    name: z.string().trim().min(1, 'Full name is required').max(120).optional(),
    shopName: z.string().trim().min(1, 'Shop name is required').max(120).optional(),
    phone: z.string().trim().max(30).optional().nullable(),
  })
  .refine(
    (v) => v.name !== undefined || v.shopName !== undefined || v.phone !== undefined,
    { message: 'At least one profile field must be provided' }
  );

const OtpRequestSchema = z.object({
  phone: z.string().trim().min(10, 'Enter 10-digit Indian mobile number').max(20),
});

const OtpVerifySchema = z.object({
  phone: z.string().trim().min(10, 'Enter 10-digit Indian mobile number').max(20),
  otp: z.string().trim().regex(/^\d{6}$/, 'Enter 6-digit OTP'),
  name: z.string().trim().max(120).optional(),
  shopName: z.string().trim().max(120).optional(),
});

export function createAuthRoutes({ db, config, googleOAuthClient } = {}) {
  const router = Router();
  const isProd = config.nodeEnv === 'production';

  const authRateLimiter = createRateLimiter({
    windowMs: config.authRateLimitWindowMs,
    max: config.authRateLimitMax,
  });

  const emailLoginRateLimiter = createRateLimiter({
    windowMs: config.authRateLimitWindowMs,
    max: config.authRateLimitMax,
    keyGenerator: (req) => `email:${String(req.body?.email || req.ip || 'unknown').trim().toLowerCase()}`,
  });

  const logoutRateLimiter = createRateLimiter({
    windowMs: config.authRateLimitWindowMs,
    max: Math.max(30, config.authRateLimitMax * 3),
  });

  async function revokeExistingSession(req) {
    const oldSessionId = req.cookies?.[SESSION_COOKIE_NAME];
    if (oldSessionId) {
      await logoutSession(db, oldSessionId);
    }
  }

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

  router.post(
    '/login',
    authRateLimiter,
    emailLoginRateLimiter,
    validateBody(LoginBodySchema),
    async (req, res, next) => {
      try {
        const { email, password } = req.validatedBody;
        const result = await loginWithPassword(db, config, email, password);
        await revokeExistingSession(req);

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
    }
  );

  router.post('/guest', authRateLimiter, async (req, res, next) => {
    try {
      await revokeExistingSession(req);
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

  router.post('/logout', logoutRateLimiter, requireCsrf, async (req, res, next) => {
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

        const { name, shopName, phone } = req.validatedBody;
        if (shopName !== undefined && store.role !== 'owner') {
          return res.status(403).json({
            error: 'forbidden_store_rename',
            message: 'Only the store owner can rename the shop.',
          });
        }

        let nextPhone = session.user.phone ?? null;
        let phoneProvided = false;
        if (phone !== undefined) {
          phoneProvided = true;
          const trimmedPhone = phone === null ? '' : String(phone).trim();
          if (!trimmedPhone) {
            nextPhone = null;
          } else {
            const digits = trimmedPhone.replace(/[^\d]/g, '');
            if (
              digits.length === 10 ||
              (digits.length === 12 && digits.startsWith('91')) ||
              (digits.length === 11 && digits.startsWith('0'))
            ) {
              nextPhone = normalizeIndianPhone(trimmedPhone);
            } else if (/^\+[1-9]\d{7,14}$/.test(trimmedPhone)) {
              nextPhone = trimmedPhone;
            } else {
              throw new AppError(
                400,
                'invalid_phone',
                'Enter a valid 10-digit Indian mobile number (+91) or E.164 phone number'
              );
            }
          }
        }

        const nextName = name !== undefined ? name : session.user.name;
        const nextShopName = shopName !== undefined ? shopName : store.name;

        if (db?.isFirestore) {
          await fsRepos.updateUserProfile(db.firestore, session.user.id, store.id, {
            name: name !== undefined ? nextName : undefined,
            shopName: shopName !== undefined ? nextShopName : undefined,
            phone: phoneProvided ? nextPhone : undefined,
          });
        } else {
          if (phoneProvided && nextPhone) {
            const collision = db
              .prepare('SELECT id FROM users WHERE phone = ? AND id != ?')
              .get(nextPhone, session.user.id);
            if (collision) {
              return res.status(409).json({
                error: 'phone_already_in_use',
                message: 'This phone number is already linked to another account.',
              });
            }
          }
          if (name !== undefined && phoneProvided) {
            db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(
              nextName,
              nextPhone,
              session.user.id
            );
          } else if (name !== undefined) {
            db.prepare('UPDATE users SET name = ? WHERE id = ?').run(nextName, session.user.id);
          } else if (phoneProvided) {
            db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(nextPhone, session.user.id);
          }
          if (shopName !== undefined) {
            db.prepare('UPDATE stores SET name = ? WHERE id = ?').run(nextShopName, store.id);
          }
        }

        return res.json({
          user: { ...session.user, name: nextName, phone: nextPhone },
          store: { ...store, name: nextShopName },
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

        await revokeExistingSession(req);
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

  router.post(
    '/otp/request',
    authRateLimiter,
    validateBody(OtpRequestSchema),
    async (req, res, next) => {
      try {
        const result = await requestPhoneOtp(db, config, req.validatedBody);
        return res.json(result);
      } catch (err) {
        return next(err);
      }
    }
  );

  router.post(
    '/otp/verify',
    authRateLimiter,
    validateBody(OtpVerifySchema),
    async (req, res, next) => {
      try {
        await revokeExistingSession(req);
        const result = await verifyPhoneOtp(db, config, req.validatedBody);
        setSessionCookie(res, result.sessionId);
        setCsrfCookie(res, generateCsrfToken(), config);

        return res.json({
          authenticated: true,
          isNewUser: result.isNewUser,
          user: result.user,
          store: result.store,
          oauth: {
            googleEnabled: isGoogleOAuthConfigured(config),
          },
        });
      } catch (err) {
        return next(err);
      }
    }
  );

  return router;
}
