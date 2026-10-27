'use strict';
const crypto = require('crypto');
const config = require('./config');

const CODE_TTL_MS = 10 * 60 * 1000;
const COOLDOWN_MS = 30 * 1000;
const MAX_CODES_PER_HOUR = 3;
const MAX_ATTEMPTS = 5;

const normalize = (email) => String(email || '').trim().toLowerCase();
const hashCode = (email, code) =>
  crypto.createHmac('sha256', config.sessionSecret || 'test-secret').update(`${normalize(email)}:${code}`).digest('hex');

function safeEqual(a, b) {
  const x = Buffer.from(a, 'hex'); const y = Buffer.from(b, 'hex');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Returns { ok:true, code } or { ok:false, reason:'rate'|'cooldown' }.
// The limits are checked inside the single insert, so two requests arriving together cannot both get through.
async function issueCode(db, emailRaw) {
  const email = normalize(emailRaw);
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const ins = await db.query(
    `INSERT INTO otp_codes (email, code_hash, expires_at)
     SELECT $1, $2, $3
      WHERE (SELECT count(*) FROM otp_codes WHERE email = $1 AND created_at > now() - interval '1 hour') < ${MAX_CODES_PER_HOUR}
        AND NOT EXISTS (SELECT 1 FROM otp_codes WHERE email = $1 AND created_at > now() - interval '${COOLDOWN_MS / 1000} seconds')
     RETURNING id`,
    [email, hashCode(email, code), new Date(Date.now() + CODE_TTL_MS).toISOString()]
  );
  if (!ins.rows.length) {
    const recent = await db.query(`SELECT count(*)::int AS n FROM otp_codes WHERE email = $1 AND created_at > now() - interval '1 hour'`, [email]);
    return { ok: false, reason: recent.rows[0].n >= MAX_CODES_PER_HOUR ? 'rate' : 'cooldown' };
  }
  await db.query(`UPDATE otp_codes SET used = TRUE WHERE email = $1 AND used = FALSE AND id <> $2`, [email, ins.rows[0].id]);
  return { ok: true, code };
}

// Checks a code and consumes it. Returns { ok:true, id } or { ok:false, reason:'code'|'expired'|'locked' }.
// Call release(db, id) if a later step fails, so the person can retry with the same code.
// Every guess is counted before it is compared, so guesses made at the same moment cannot beat the limit.
async function consumeCode(db, emailRaw, code) {
  const email = normalize(emailRaw);
  const res = await db.query(
    `SELECT id, code_hash, expires_at FROM otp_codes
      WHERE email = $1 AND used = FALSE ORDER BY created_at DESC LIMIT 1`,
    [email]
  );
  const row = res.rows[0];
  if (!row || new Date(row.expires_at).getTime() < Date.now()) return { ok: false, reason: 'expired' };
  const tried = await db.query(`UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1 AND used = FALSE AND attempts < $2 RETURNING attempts`, [row.id, MAX_ATTEMPTS]);
  if (!tried.rows.length) return { ok: false, reason: 'locked' };

  if (!safeEqual(row.code_hash, hashCode(email, String(code)))) {
    if (tried.rows[0].attempts >= MAX_ATTEMPTS) {
      await db.query(`UPDATE otp_codes SET used = TRUE WHERE id = $1`, [row.id]);
      return { ok: false, reason: 'locked' };
    }
    return { ok: false, reason: 'code' };
  }
  // Atomic consume, so two simultaneous requests cannot both use the same code.
  const took = await db.query(`UPDATE otp_codes SET used = TRUE WHERE id = $1 AND used = FALSE RETURNING id`, [row.id]);
  if (!took.rows.length) return { ok: false, reason: 'expired' };
  return { ok: true, id: row.id };
}

// Gives a consumed code back after a failed step, but only if the person has not asked for a newer code since.
async function release(db, id) {
  await db.query(
    `UPDATE otp_codes SET used = FALSE
      WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM otp_codes o2 WHERE o2.email = otp_codes.email AND o2.created_at > otp_codes.created_at)`,
    [id]
  );
}

module.exports = { issueCode, consumeCode, release, normalize, CODE_TTL_MS, MAX_ATTEMPTS };
