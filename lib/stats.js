'use strict';
// Numbers for the admin dashboard. Everything is computed from what is already stored. Admin-only.
const num = (v) => { const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : null; };
const day = (d) => new Date(d).toISOString().slice(0, 10);

function tally(list, pick) {
  const m = new Map();
  for (const x of list) { const k = pick(x); if (k == null || k === '') continue; m.set(k, (m.get(k) || 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

async function dashboard(db, days) {
  const D = String(days);
  const since = `now() - ($1 || ' days')::interval`;
  const q = (sql, p) => db.query(sql, p || [D]).then((r) => r.rows);

  const [subs, byDay, loginsDay, signupsDay, evs, users, reqRows, stmts, top, attn, allTime] = await Promise.all([
    q(`SELECT kind, count(*)::int n FROM submissions WHERE created_at > ${since} GROUP BY kind`),
    q(`SELECT date_trunc('day', created_at) d, kind, count(*)::int n FROM submissions WHERE created_at > ${since} GROUP BY 1, 2`),
    q(`SELECT date_trunc('day', at) d, count(*)::int n FROM events WHERE type = 'login' AND at > ${since} GROUP BY 1`),
    q(`SELECT date_trunc('day', at) d, count(*)::int n FROM events WHERE type = 'signup' AND at > ${since} GROUP BY 1`),
    q(`SELECT type, detail, count(*)::int n, count(DISTINCT user_id)::int u FROM events WHERE at > ${since} GROUP BY type, detail`),
    q(`SELECT status, count(*)::int n FROM users GROUP BY status`, []),
    q(`SELECT payload->'answers' a, payload->'facts' f FROM submissions WHERE kind = 'request' AND created_at > ${since} LIMIT 5000`),
    q(`SELECT net_worth, total_assets, total_liabilities, annual_income FROM submissions WHERE kind = 'statement' AND created_at > ${since} LIMIT 5000`),
    q(`SELECT u.id, u.name, u.email, count(*)::int n, max(s.created_at) last FROM submissions s JOIN users u ON u.id = s.user_id WHERE s.created_at > ${since} GROUP BY u.id, u.name, u.email ORDER BY n DESC LIMIT 10`),
    q(`SELECT (SELECT count(*)::int FROM submissions WHERE notice_ok = FALSE) failed_notices,
              (SELECT count(*)::int FROM audit_log WHERE action = 'client_email_failed' AND at > now() - interval '30 days') failed_emails,
              (SELECT count(*)::int FROM users WHERE status = 'pending') pending`, []),
    q(`SELECT (SELECT count(*)::int FROM submissions) submissions, (SELECT count(*)::int FROM users) users, (SELECT count(*)::int FROM events) events`, []),
  ]);

  // daily series with zeros filled in, oldest first
  const days_ = [];
  for (let i = Number(days) - 1; i >= 0; i--) days_.push(day(Date.now() - i * 86400000));
  const grid = (rows) => { const m = new Map(rows.map((r) => [day(r.d), r.n])); return days_.map((d) => m.get(d) || 0); };
  const sumBy = (rows, kind) => { const m = new Map(); rows.filter((r) => r.kind === kind).forEach((r) => m.set(day(r.d), (m.get(day(r.d)) || 0) + r.n)); return days_.map((d) => m.get(d) || 0); };
  const series = { days: days_, requests: sumBy(byDay, 'request'), statements: sumBy(byDay, 'statement'), logins: grid(loginsDay), signups: grid(signupsDay) };

  const ev = (type, detail) => evs.filter((e) => e.type === type && (detail === undefined || e.detail === detail)).reduce((a, e) => a + e.n, 0);
  const uniq = (type) => evs.filter((e) => e.type === type).reduce((a, e) => Math.max(a, e.u), 0);
  const count = (kind) => (subs.find((s) => s.kind === kind) || { n: 0 }).n;

  // requests: what people are asking for
  const A = reqRows.map((r) => r.a || {}), F = reqRows.map((r) => r.f || {});
  const loans = F.map((f) => num(f.loanRequested)).filter((n) => n != null && n > 0);
  const ltvs = F.map((f) => num(f.ltv)).filter((n) => n != null && n > 0 && n < 1000);
  const PUR = { buy: 'Purchase', build: 'Construction', rehab: 'Rehab', refi: 'Refinance', cash: 'Cash-out refinance' };
  const requests = {
    count: reqRows.length,
    volume: loans.reduce((a, b) => a + b, 0),
    avgLoan: loans.length ? loans.reduce((a, b) => a + b, 0) / loans.length : null,
    largest: loans.length ? Math.max(...loans) : null,
    avgLtv: ltvs.length ? ltvs.reduce((a, b) => a + b, 0) / ltvs.length : null,
    purpose: tally(A, (a) => PUR[a.purpose] || a.purpose),
    ptype: tally(A, (a) => a.ptype),
    state: tally(A, (a) => a.state).slice(0, 10),
    use: tally(A, (a) => ({ own: 'Owner-occupied', rent: 'Rented to others', both: 'Both' }[a.use])),
    credit: tally(A, (a) => a.credit),
    hardDeadline: F.filter((f) => /hard/i.test(String(f.closing || ''))).length,
    wantsPfs: A.filter((a) => a.pfs === 'yes' || a.pfs === true).length,
  };
  const nws = stmts.map((s) => num(s.net_worth)).filter((n) => n != null);
  const statements = {
    count: stmts.length,
    avgNetWorth: nws.length ? nws.reduce((a, b) => a + b, 0) / nws.length : null,
    totalAssets: stmts.map((s) => num(s.total_assets) || 0).reduce((a, b) => a + b, 0),
    bands: tally(nws, (n) => (n < 250000 ? 'Under $250K' : n < 1000000 ? '$250K to $1M' : n < 5000000 ? '$1M to $5M' : '$5M and up')),
  };

  const funnel = ['request', 'statement'].map((k) => ({ kind: k, opened: ev('open_' + k), codes: ev('code_sent', k), pdfs: ev('pdf_download', k), sent: ev('submitted', k) }));
  return {
    days: Number(days), series, requests, statements, funnel, top,
    kpi: {
      requests: count('request'), statements: count('statement'),
      logins: ev('login'), activeUsers: uniq('login'), failedLogins: ev('login_failed'), signups: ev('signup'),
      opens: { home: ev('open_home'), request: ev('open_request'), statement: ev('open_statement') },
      pdfs: ev('pdf_download'), codes: ev('code_sent'),
    },
    users: Object.fromEntries(['pending', 'active', 'disabled'].map((s) => [s, (users.find((u) => u.status === s) || { n: 0 }).n])),
    attention: { failedNotices: attn[0].failed_notices, failedEmails: attn[0].failed_emails, pending: attn[0].pending },
    allTime: allTime[0],
  };
}
module.exports = { dashboard, num, tally };
