'use strict';
// A small log of what people do: signing in, opening a tool, asking for a code, downloading a PDF, sending.
// It holds an event name, a time, the account, and one short word of detail (like "request"). Never answers, amounts or contents.
async function track(db, type, { userId = null, detail = null } = {}) {
  try {
    await db.query(`INSERT INTO events (type, user_id, detail) VALUES ($1,$2,$3)`, [String(type).slice(0, 40), userId, detail == null ? null : String(detail).slice(0, 80)]);
  } catch (e) { console.error('event not recorded:', e.message); }
}

// What the last email and Slack attempts did, for the System page. Held in memory; resets on restart.
const health = { mail: { ok: null, fail: null, error: '' }, slack: { ok: null, fail: null, error: '' } };
function note(kind, error) {
  const h = health[kind]; if (!h) return;
  if (error) { h.fail = new Date(); h.error = String(error).slice(0, 120); } else { h.ok = new Date(); }
}
module.exports = { track, health, note };
