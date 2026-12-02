import { getSessionWithUser } from '../auth/authService.js';

export const SESSION_COOKIE_NAME = 'dukaan_session';

/**
 * Validates the HTTP-only session cookie against the sessions table.
 * Attaches req.user and req.sessionId, or returns 401.
 */
export function createRequireAuth(db) {
  return async function requireAuth(req, res, next) {
    try {
      const sessionId = req.cookies?.[SESSION_COOKIE_NAME];
      const session = await getSessionWithUser(db, sessionId);

      if (!session) {
        return res.status(401).json({
          error: 'unauthorized',
          message: 'Authentication required',
        });
      }

      req.sessionId = session.sessionId;
      req.user = session.user;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
