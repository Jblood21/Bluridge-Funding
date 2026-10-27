'use strict';
const config = require('./config');

// Deletes records only after the retention period has passed, counted from the day they arrived.
// With no RETENTION_DAYS set (development and tests only) no record is ever deleted.
// Also clears old one-time codes, and old access-log rows (kept at least as long as the records).
// Logs counts only, never content.
async function purge(db) {
  const n = (r) => (typeof r.affectedRows === 'number' ? r.affectedRows : r.rowCount);
  let subs = 0;
  if (config.retentionDays > 0) {
    subs = n(await db.query(`DELETE FROM submissions WHERE created_at < now() - ($1 || ' days')::interval`, [String(config.retentionDays)]));
  }
  const codes = n(await db.query(`DELETE FROM otp_codes WHERE created_at < now() - interval '1 day'`));
  const auditDays = Math.max(config.auditRetentionDays, config.retentionDays);
  const audit = n(await db.query(`DELETE FROM audit_log WHERE at < now() - ($1 || ' days')::interval`, [String(auditDays)]));
  return { submissions: subs, codes, audit };
}
module.exports = { purge };
