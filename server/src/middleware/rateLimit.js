/**
 * Creates a lightweight fixed-window in-memory rate limiter middleware
 * with bounded map cleanup to prevent unbounded memory growth.
 */
export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 10,
  maxEntries = 5000,
  keyGenerator = (req) => req.ip || 'unknown',
} = {}) {
  const hits = new Map();
  let lastSweepAt = 0;

  return function rateLimiter(req, res, next) {
    const now = Date.now();
    if (hits.size > 1000 && now - lastSweepAt >= 30_000) {
      lastSweepAt = now;
      for (const [k, v] of hits) {
        if (v.resetAt <= now) {
          hits.delete(k);
        }
      }
    }

    const key = keyGenerator(req);
    const entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      if (!entry && hits.size >= maxEntries) {
        const oldestKey = hits.keys().next().value;
        if (oldestKey !== undefined) hits.delete(oldestKey);
      }
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (entry.count >= max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.set('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: 'rate_limited',
        message: 'Too many requests, please try again later.',
        retryAfterSeconds,
      });
    }

    entry.count += 1;
    return next();
  };
}
