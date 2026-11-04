'use strict';
// Cloudflare Turnstile check. The page sends a one-use token; this asks Cloudflare whether it is real.
// With no secret set (local runs and tests), the check is off. In production the secret is required (see config.js).
const config = require('./config');

async function verify(token, ip) {
  if (!config.turnstileSecret) return true;
  const t = typeof token === 'string' ? token.trim() : '';
  if (!t || t.length > 2048) return false;
  try {
    const params = new URLSearchParams({ secret: config.turnstileSecret, response: t });
    if (ip) params.set('remoteip', ip);
    const res = await fetch(config.turnstileVerifyUrl, { method: 'POST', body: params, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return false;
    const j = await res.json();
    return j && j.success === true;
  } catch {
    return false;                                  // if Cloudflare cannot be reached, nothing is sent
  }
}

const FAIL = { error: 'human', message: "We couldn't confirm you're a person. Refresh the page and try again, or call 385-220-5352." };

module.exports = { verify, FAIL };
