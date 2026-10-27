'use strict';
// Small in-memory rate limiter. One service instance means one shared counter.
// It is a backstop; the per-email limits in otp.js are the main control.
function limiter({ windowMs, max, message }) {
  const hits = new Map();
  const timer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [k, arr] of hits) {
      const kept = arr.filter((t) => t > cutoff);
      if (kept.length) hits.set(k, kept); else hits.delete(k);
    }
  }, Math.min(windowMs, 60_000));
  timer.unref();
  const fn = (req, res, next) => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => t > now - windowMs);
    if (arr.length >= max) {
      res.set('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: 'rate', message: message || 'Too many requests. Please try again later.' });
    }
    arr.push(now);
    hits.set(key, arr);
    next();
  };
  // For callers that count only failures (admin sign-in).
  fn.count = (req) => {
    const key = req.ip || 'unknown'; const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => t > now - windowMs); arr.push(now); hits.set(key, arr);
  };
  fn.blocked = (req) => {
    const key = req.ip || 'unknown'; const now = Date.now();
    return (hits.get(key) || []).filter((t) => t > now - windowMs).length >= max;
  };
  return fn;
}
module.exports = { limiter };
