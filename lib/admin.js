'use strict';
const crypto = require('crypto');
const express = require('express');
const config = require('./config');
const { limiter } = require('./limiter');
const { hashPassword } = require('./auth');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const LABEL = { statement: 'Personal financial statement', request: 'Financing request' };
const FILE = { statement: 'BluRidge-Personal-Financial-Statement.pdf', request: 'BluRidge-Financing-Request.pdf' };
const when = (d) => new Date(d).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
const csrf = (id) => crypto.createHmac('sha256', config.sessionSecret || 'test-secret').update(`delete:${id}`).digest('hex');
const ucsrf = (id, action) => crypto.createHmac('sha256', config.sessionSecret || 'test-secret').update(`user:${id}:${action}`).digest('hex');
const tempPassword = () => { const A = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const b = crypto.randomBytes(14); return Array.from(b, (x) => A[x % A.length]).join(''); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)} | BluRidge Funding</title>
<style>
body{margin:0;font:16px/1.5 system-ui,Segoe UI,Arial,sans-serif;color:#1f2a3a;background:#f7f5f0}
header{background:#0C1D3A;color:#fff;padding:14px 20px;display:flex;gap:20px;align-items:center;flex-wrap:wrap}
header a{color:#fff;text-decoration:none;font-weight:600}header .sp{flex:1}
main{max-width:1100px;margin:0 auto;padding:24px 16px}
h1{font-size:24px;margin:0 0 16px;color:#0C1D3A}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #d9dee5}
th,td{text-align:left;padding:10px 12px;border-bottom:1px solid #e6e9ee;vertical-align:top;font-size:15px}
th{background:#eef1f5;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:#44546a}
td.n{text-align:right;white-space:nowrap}
a{color:#0A66C2}
.btn{display:inline-block;min-height:44px;line-height:44px;padding:0 18px;border-radius:8px;border:1px solid #0C1D3A;background:#0C1D3A;color:#fff;font:600 15px system-ui;cursor:pointer;text-decoration:none}
.btn.danger{background:#B3261E;border-color:#B3261E}.btn.quiet{background:#fff;color:#0C1D3A}
h2{font-size:15px;margin:28px 0 6px;color:#0A66C2}.flag{color:#B3261E;font-weight:600;font-size:13px}
.muted{color:#5b6b80;font-size:14px}
</style></head><body><header><strong>BluRidge Funding</strong><a href="/admin">Requests and statements</a><a href="/admin/users">Users</a><a href="/admin/audit">Access log</a><span class="sp"></span><span class="muted" style="color:#c9d2db">Signed in</span></header><main>${body}</main></body></html>`;

function adminRouter(db) {
  const router = express.Router();
  const failures = limiter({ windowMs: 15 * 60 * 1000, max: 10 });

  router.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    });
    next();
  });

  // Basic sign-in. For a second step, put the /admin path behind Cloudflare Access (see DEPLOY.md).
  router.use((req, res, next) => {
    if (failures.blocked(req)) return res.status(429).type('text').send('Too many failed sign-ins. Try again in 15 minutes.');
    const h = req.get('authorization') || '';
    const m = /^Basic (.+)$/i.exec(h);
    let ok = false;
    if (m && config.adminUser && config.adminPassword) {
      const raw = Buffer.from(m[1], 'base64').toString('utf8');
      const i = raw.indexOf(':');
      const u = raw.slice(0, i), p = raw.slice(i + 1);
      ok = crypto.timingSafeEqual(sha(u), sha(config.adminUser)) & crypto.timingSafeEqual(sha(p), sha(config.adminPassword));
    }
    if (!ok) {
      if (m) failures.count(req);
      res.set('WWW-Authenticate', 'Basic realm="BluRidge Funding", charset="UTF-8"');
      return res.status(401).type('text').send('Sign in required.');
    }
    req.actor = config.adminUser;
    next();
  });

  const audit = (req, action, id, detail) =>
    db.query(`INSERT INTO audit_log (actor, action, submission_id, detail) VALUES ($1,$2,$3,$4)`, [req.actor, action, id || null, detail || null]);

  router.get('/', async (req, res, next) => {
    try {
      const r = await db.query(`SELECT s.id, s.kind, s.created_at, s.name, s.email, s.phone, s.notice_ok, u.email AS account FROM submissions s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.created_at DESC LIMIT 1000`);
      await audit(req, 'list');
      const byEmail = new Map();
      r.rows.forEach((s) => { if (!byEmail.has(s.email)) byEmail.set(s.email, []); byEmail.get(s.email).push(s); });
      let body = '';
      byEmail.forEach((list, email) => {
        body += `<h2>${esc(email)}</h2><table><thead><tr><th>Received</th><th>Kind</th><th>Name</th><th>Phone</th><th>Account</th><th></th></tr></thead><tbody>` +
          list.map((s) => `<tr><td>${esc(when(s.created_at))}</td><td>${esc(LABEL[s.kind] || s.kind)}${s.notice_ok === false ? ' <span class="flag">Slack notice failed</span>' : ''}</td><td>${esc(s.name)}</td><td>${esc(s.phone)}</td><td>${esc(s.account || '')}</td>
          <td><a href="/admin/${esc(s.id)}/pdf" target="_blank" rel="noopener">Open PDF</a> &middot; <a href="/admin/${esc(s.id)}/delete">Delete</a></td></tr>`).join('') + '</tbody></table>';
      });
      res.type('html').send(page('Requests and statements', `<h1>Requests and statements</h1>
        <p class="muted">Newest first, grouped by email. Every open is logged.${r.rows.length >= 1000 ? ' Showing the newest 1,000.' : ''}</p>${body || '<p>Nothing yet.</p>'}`));
    } catch (e) { next(e); }
  });

  router.get('/audit', async (req, res, next) => {
    try {
      const r = await db.query(`SELECT at, actor, action, submission_id, detail FROM audit_log ORDER BY at DESC LIMIT 300`);
      const rows = r.rows.map((a) => `<tr><td>${esc(when(a.at))}</td><td>${esc(a.actor)}</td><td>${esc(a.action)}</td><td>${esc(a.submission_id || '')}</td><td>${esc(a.detail || '')}</td></tr>`).join('');
      res.type('html').send(page('Access log', `<h1>Access log</h1><p class="muted">Most recent 300 events. It holds no contents of any request or statement.</p>
        <table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Detail</th></tr></thead><tbody>${rows || '<tr><td colspan="5">Nothing yet.</td></tr>'}</tbody></table>`));
    } catch (e) { next(e); }
  });

  // ---- Accounts: approve, turn off, reset a password, delete ----
  const ULABEL = { pending: 'Waiting for approval', active: 'Active', disabled: 'Turned off' };
  const ACTIONS = { approve: 'Approve', disable: 'Turn off', enable: 'Turn on', reset: 'Reset password', remove: 'Delete' };
  const buttons = (u) => {
    const acts = u.status === 'pending' ? ['approve', 'remove'] : u.status === 'active' ? ['reset', 'disable'] : ['enable', 'remove'];
    return acts.map((a) => `<form method="post" action="/admin/users/${u.id}/${a}" style="display:inline"><input type="hidden" name="t" value="${ucsrf(u.id, a)}"><button class="btn ${a === 'remove' || a === 'disable' ? 'quiet' : ''}" type="submit" style="min-height:36px;line-height:34px;padding:0 12px;margin-right:6px">${ACTIONS[a]}</button></form>`).join('');
  };
  router.get('/users', async (req, res, next) => {
    try {
      const r = await db.query(`SELECT id, email, name, status, created_at, last_login_at FROM users ORDER BY (status = 'pending') DESC, created_at DESC LIMIT 2000`);
      await audit(req, 'list_users');
      const rows = r.rows.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${esc(ULABEL[u.status])}</td><td>${esc(when(u.created_at))}</td><td>${u.last_login_at ? esc(when(u.last_login_at)) : ''}</td><td>${buttons(u)}</td></tr>`).join('');
      res.type('html').send(page('Users', `<h1>Users</h1><p class="muted">People sign up at /signup. An account works only after you approve it. Reset gives a temporary password they must change when they sign in.</p>
        <table><thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Requested</th><th>Last sign-in</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="6">No accounts yet.</td></tr>'}</tbody></table>`));
    } catch (e) { next(e); }
  });
  router.post('/users/:id/:action', express.urlencoded({ extended: false }), async (req, res, next) => {
    try {
      const { id, action } = req.params;
      if (!/^\d{1,12}$/.test(id) || !ACTIONS[action]) return res.status(404).type('text').send('Not found');
      const t = String(req.body.t || ''), want = ucsrf(id, action);
      if (t.length !== want.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(want))) return res.status(403).type('text').send('That request could not be verified. Go back and try again.');
      const found = await db.query(`SELECT email, name FROM users WHERE id = $1`, [id]);
      if (!found.rows.length) return res.status(404).type('text').send('Not found');
      const who = found.rows[0].email;
      if (action === 'approve' || action === 'enable') await db.query(`UPDATE users SET status = 'active' WHERE id = $1`, [id]);
      else if (action === 'disable') await db.query(`UPDATE users SET status = 'disabled', token_ver = token_ver + 1 WHERE id = $1`, [id]);
      else if (action === 'remove') await db.query(`DELETE FROM users WHERE id = $1`, [id]);
      else {
        const tmp = tempPassword();
        await db.query(`UPDATE users SET pw_hash = $2, must_change = TRUE, token_ver = token_ver + 1 WHERE id = $1`, [id, hashPassword(tmp)]);
        await audit(req, 'user_reset', null, who);
        return res.type('html').send(page('Temporary password', `<h1>Temporary password for ${esc(found.rows[0].name)}</h1>
          <p>Give this to ${esc(who)}. It is shown once and they must choose a new password when they sign in.</p>
          <p style="font:700 22px ui-monospace,Menlo,Consolas,monospace;background:#fff;border:1px solid #d9dee5;padding:14px;display:inline-block">${esc(tmp)}</p>
          <p><a class="btn quiet" href="/admin/users">Back to users</a></p>`));
      }
      await audit(req, `user_${action}`, null, who);
      res.redirect(303, '/admin/users');
    } catch (e) { next(e); }
  });

  router.get('/:id/pdf', async (req, res, next) => {
    try {
      if (!UUID.test(req.params.id)) return res.status(404).type('text').send('Not found');
      const r = await db.query(`SELECT pdf, kind FROM submissions WHERE id = $1`, [req.params.id]);
      if (!r.rows.length) return res.status(404).type('text').send('Not found. It may have been deleted.');
      await audit(req, 'open_pdf', req.params.id);
      res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${FILE[r.rows[0].kind] || 'record.pdf'}"` }).send(Buffer.from(r.rows[0].pdf));
    } catch (e) { next(e); }
  });

  // The record page is the link in the team email. It redirects to the PDF after the sign-in and logs the open.
  router.get('/:id', (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).type('text').send('Not found');
    res.redirect(302, `/admin/${req.params.id}/pdf`);
  });

  router.get('/:id/delete', async (req, res, next) => {
    try {
      if (!UUID.test(req.params.id)) return res.status(404).type('text').send('Not found');
      const r = await db.query(`SELECT name, email, kind FROM submissions WHERE id = $1`, [req.params.id]);
      if (!r.rows.length) return res.status(404).type('text').send('Not found');
      res.type('html').send(page('Delete record', `<h1>Delete this ${esc((LABEL[r.rows[0].kind] || 'record').toLowerCase())}?</h1>
        <p>${esc(r.rows[0].name)} (${esc(r.rows[0].email)}). This removes the PDF and the data and can't be undone. Check that your record-keeping rules allow it first.</p>
        <form method="post" action="/admin/${esc(req.params.id)}/delete"><input type="hidden" name="t" value="${csrf(req.params.id)}">
        <button class="btn danger" type="submit">Delete it</button> <a class="btn quiet" href="/admin">Keep it</a></form>`));
    } catch (e) { next(e); }
  });

  router.post('/:id/delete', express.urlencoded({ extended: false }), async (req, res, next) => {
    try {
      if (!UUID.test(req.params.id)) return res.status(404).type('text').send('Not found');
      const t = String(req.body.t || '');
      if (t.length !== csrf(req.params.id).length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(csrf(req.params.id)))) {
        return res.status(403).type('text').send('That request could not be verified. Go back and try again.');
      }
      const r = await db.query(`DELETE FROM submissions WHERE id = $1`, [req.params.id]);
      await audit(req, 'delete', req.params.id);
      res.redirect(303, '/admin');
    } catch (e) { next(e); }
  });

  return router;
}

module.exports = { adminRouter };
