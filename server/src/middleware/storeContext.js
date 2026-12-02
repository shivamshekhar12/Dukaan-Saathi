import { getUserStoreMembership } from '../auth/authService.js';

/**
 * Derives store context strictly from authenticated user's store_members record.
 * Never reads store_id from request body, query params, or headers.
 */
export function createStoreContext(db) {
  return async function requireStoreContext(req, res, next) {
    try {
      if (!req.user?.id) {
        return res.status(401).json({
          error: 'unauthorized',
          message: 'Authentication required',
        });
      }

      const membership = await getUserStoreMembership(db, req.user.id);
      if (!membership) {
        return res.status(403).json({
          error: 'no_store_membership',
          message: 'Authenticated user does not belong to any store',
        });
      }

      req.store = membership;
      req.storeId = membership.id;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
