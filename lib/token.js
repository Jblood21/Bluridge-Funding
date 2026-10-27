'use strict';
const crypto = require('crypto');
const config = require('./config');
const { normalize } = require('./otp');

// A signed "this email was confirmed" pass. It is tied to one email address and expires.
// It lets the same browser send again without another code. It carries no statement data.
const sign = (email, exp) => crypto.createHmac('sha256', config.sessionSecret || 'test-secret').update(`pass:${normalize(email)}:${exp}`).digest('hex');

function issue(email) {
  const exp = Math.floor(Date.now() / 1000) + config.verifyDays * 86400;
  return `v1.${exp}.${sign(email, exp)}`;
}

function verify(email, token) {
  const m = /^v1\.(\d{9,11})\.([0-9a-f]{64})$/.exec(String(token || ''));
  if (!m) return false;
  const exp = Number(m[1]);
  if (exp * 1000 < Date.now()) return false;
  const a = Buffer.from(m[2], 'hex'), b = Buffer.from(sign(email, exp), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
module.exports = { issue, verify };
