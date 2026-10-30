'use strict';
const crypto = require('crypto');
const express = require('express');
const config = require('./config');
const { limiter } = require('./limiter');
const { hashPassword, normEmail, EMAIL_RE } = require('./auth');
const ui = require('./admin_ui');
const { dashboard } = require('./stats');
const { health } = require('./events');
const mail = require('./mail');
const slack = require('./slack');
const { purge, lastPurge } = require('./purge');

const { esc, when, money, int, page, bars, columns, csv, postBtn } = ui;
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const LABEL = { statement: 'Personal financial statement', request: 'Financing request' };
const FILE = { statement: 'BluRidge-Personal-Financial-Statement.pdf', request: 'BluRidge-Financing-Request.pdf' };
const csrf = (id) => crypto.createHmac('sha256', config.sessionSecret || 'test-secret').update(`delete:${id}`).digest('hex');
const ucsrf = (id, action) => crypto.createHmac('sha256', config.sessionSecret || 'test-secret').update(`user:${id}:${action}`).digest('hex');
const tempPassword = () => { const A = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return Array.from(crypto.randomBytes(14), (x) => A[x % A.length]).join(''); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PER_PAGE = 100;
const like = (s) => `%${String(s).replace(/[\\%_]/g, '\\$&')}%`;

function adminRouter(db) {
  const router = express.Router();
  const failures = limiter({ windowMs: 15 * 60 * 1000, max: 10 });
  const form = express.urlencoded({ extended: false });

  router.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    });
    next();
  });

  // Basic sign-in. For a second step, put the /admin path behind Cloudflare Access (see DEPLOY.md).
  router.use((req, res, next) => {
    if (failures.blocked(req)) return res.status(429).type('text').send('Too many failed sign-ins. Try again in 15 minutes.');
    const m = /^Basic (.+)$/i.exec(req.get('authorization') || '');
    let ok = false;
    if (m && config.adminUser && config.adminPassword) {
      const raw = Buffer.from(m[1], 'base64').toString('utf8');
      const i = raw.indexOf(':');
      ok = crypto.timingSafeEqual(sha(raw.slice(0, i)), sha(config.adminUser)) & crypto.timingSafeEqual(sha(raw.slice(i + 1)), sha(config.adminPassword));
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
  const bad403 = (res) => res.status(403).type('text').send('That request could not be verified. Go back and try again.');

  // ================= Dashboard =================
  router.get('/', async (req, res, next) => {
    try {
      const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
      const d = await dashboard(db, days);
      await audit(req, 'view_dashboard');
      const k = d.kpi, r = d.requests, s = d.statements, a = d.attention;
      const card = (v, l, extra) => `<div class="card${extra ? ' ' + extra : ''}"><b>${v}</b><span>${l}</span></div>`;
      const needs = [];
      if (a.pending) needs.push(`<a href="/admin/users?status=pending">${a.pending} account${a.pending === 1 ? '' : 's'} waiting for approval</a>`);
      if (a.failedNotices) needs.push(`<a href="/admin/records?notice=failed">${a.failedNotices} record${a.failedNotices === 1 ? '' : 's'} where the Slack notice failed</a>`);
      if (a.failedEmails) needs.push(`${a.failedEmails} borrower PDF email${a.failedEmails === 1 ? '' : 's'} failed in the last 30 days (<a href="/admin/audit">access log</a>)`);
      if (health.mail.fail && (!health.mail.ok || health.mail.fail > health.mail.ok)) needs.push(`Email is failing: ${esc(health.mail.error)} (<a href="/admin/system">System</a>)`);
      if (health.slack.fail && (!health.slack.ok || health.slack.fail > health.slack.ok)) needs.push(`Slack is failing: ${esc(health.slack.error)} (<a href="/admin/system">System</a>)`);
      const range = [7, 30, 90].map((n) => (n === days ? `<strong>${n} days</strong>` : `<a href="/admin?days=${n}">${n} days</a>`)).join(' &middot; ');
      const funnel = d.funnel.map((f) => `<tr><td>${LABEL[f.kind]}</td><td class="n">${int(f.opened)}</td><td class="n">${int(f.codes)}</td><td class="n">${int(f.pdfs)}</td><td class="n">${int(f.sent)}</td></tr>`).join('');
      res.type('html').send(page('Dashboard', `<h1>Dashboard</h1>
        <p class="muted">Last ${range}. Counts come from what people did on the site; no answers or amounts are in the activity log.</p>
        ${needs.length ? `<div class="box" style="border-color:#B3261E;margin-bottom:14px"><h3 style="color:#B3261E">Needs attention</h3><ul style="margin:0;padding-left:20px">${needs.map((n) => `<li>${n}</li>`).join('')}</ul></div>` : ''}
        <div class="cards">${card(int(k.requests), 'Financing requests')}${card(int(k.statements), 'Statements')}${card(money(r.volume), 'Loan volume requested')}${card(money(r.avgLoan), 'Average loan request')}${card(r.avgLtv == null ? 'n/a' : r.avgLtv.toFixed(1) + '%', 'Average LTV')}${card(money(s.avgNetWorth), 'Average net worth (statements)')}</div>
        <div class="cards">${card(int(k.signups), 'New account requests')}${card(int(d.users.pending), 'Waiting for approval', d.users.pending ? 'warn' : '')}${card(int(d.users.active), 'Active accounts')}${card(int(k.activeUsers), 'People who signed in')}${card(int(k.logins), 'Sign-ins')}${card(int(k.failedLogins), 'Failed sign-ins', k.failedLogins > 20 ? 'warn' : '')}</div>
        <div class="grid2"><div class="box"><h3>Sent to us, by day</h3>${columns(d.series.days, [{ name: 'Requests', color: '#0A66C2', values: d.series.requests }, { name: 'Statements', color: '#C9A962', values: d.series.statements }])}</div>
        <div class="box"><h3>Sign-ins and new accounts, by day</h3>${columns(d.series.days, [{ name: 'Sign-ins', color: '#0C1D3A', values: d.series.logins }, { name: 'Account requests', color: '#6B8CAE', values: d.series.signups }])}</div></div>
        <h2>From opening a tool to sending</h2>
        <table><thead><tr><th>Tool</th><th class="n">Opened</th><th class="n">Codes sent</th><th class="n">PDFs downloaded</th><th class="n">Sent to us</th></tr></thead><tbody>${funnel}</tbody></table>
        <p class="muted">Home page opened ${int(k.opens.home)} times. A person who already confirmed their email skips the code, so sent can exceed codes.</p>
        <h2>What people are asking for</h2>
        <div class="grid2"><div class="box"><h3>Request type</h3>${bars(r.purpose)}</div><div class="box"><h3>Property type</h3>${bars(r.ptype)}</div>
        <div class="box"><h3>State (top 10)</h3>${bars(r.state)}</div><div class="box"><h3>Use</h3>${bars(r.use)}</div>
        <div class="box"><h3>Borrower credit (their estimate)</h3>${bars(r.credit)}</div><div class="box"><h3>Statements by net worth</h3>${bars(s.bands)}</div></div>
        <p class="muted">${int(r.wantsPfs)} request${r.wantsPfs === 1 ? '' : 's'} asked to continue to a statement. ${int(r.hardDeadline)} had a hard deadline. Largest request: ${money(r.largest)}.</p>
        <h2>Most active accounts</h2>
        <table><thead><tr><th>Name</th><th>Email</th><th class="n">Sent</th><th>Last sent</th></tr></thead><tbody>${d.top.map((u) => `<tr><td><a href="/admin/users/${u.id}">${esc(u.name)}</a></td><td>${esc(u.email)}</td><td class="n">${u.n}</td><td>${esc(when(u.last))}</td></tr>`).join('') || '<tr><td colspan="4">Nothing yet.</td></tr>'}</tbody></table>
        <p class="muted" style="margin-top:18px">All time: ${int(d.allTime.submissions)} records, ${int(d.allTime.users)} account${d.allTime.users === 1 ? "" : "s"}, ${int(d.allTime.events)} logged events.</p>`, '/admin'));
    } catch (e) { next(e); }
  });

  // ================= Records =================
  function recordsFilter(q) {
    const w = [], p = [];
    if (q.kind === 'request' || q.kind === 'statement') { p.push(q.kind); w.push(`s.kind = $${p.length}`); }
    if (q.q && String(q.q).trim()) { p.push(like(String(q.q).trim().slice(0, 80))); w.push(`(s.name ILIKE $${p.length} OR s.email ILIKE $${p.length} OR s.phone ILIKE $${p.length} OR s.business ILIKE $${p.length})`); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.from || '')) { p.push(q.from); w.push(`s.created_at >= $${p.length}::date`); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.to || '')) { p.push(q.to); w.push(`s.created_at < ($${p.length}::date + 1)`); }
    if (/^\d{1,12}$/.test(q.user || '')) { p.push(q.user); w.push(`s.user_id = $${p.length}`); }
    if (q.notice === 'failed') w.push('s.notice_ok = FALSE');
    return { where: w.length ? 'WHERE ' + w.join(' AND ') : '', p };
  }
  const qs = (q, over) => { const o = Object.assign({}, q, over); return Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&'); };

  router.get('/records', async (req, res, next) => {
    try {
      const q = { q: req.query.q || '', kind: req.query.kind || '', from: req.query.from || '', to: req.query.to || '', user: req.query.user || '', notice: req.query.notice || '' };
      const pg = Math.max(0, parseInt(req.query.page, 10) || 0);
      const { where, p } = recordsFilter(q);
      const total = (await db.query(`SELECT count(*)::int n FROM submissions s ${where}`, p)).rows[0].n;
      const r = await db.query(`SELECT s.id, s.kind, s.created_at, s.name, s.email, s.phone, s.notice_ok, u.email AS account FROM submissions s LEFT JOIN users u ON u.id = s.user_id ${where} ORDER BY s.created_at DESC LIMIT ${PER_PAGE} OFFSET ${pg * PER_PAGE}`, p);
      await audit(req, 'list');
      const rows = r.rows.map((s) => `<tr><td>${esc(when(s.created_at))}</td><td>${esc(LABEL[s.kind] || s.kind)}${s.notice_ok === false ? ' <span class="flag">Slack notice failed</span>' : ''}</td><td>${esc(s.name)}</td><td>${esc(s.email)}</td><td>${esc(s.phone)}</td><td>${esc(s.account || '')}</td>
        <td><a href="/admin/${esc(s.id)}/pdf" target="_blank" rel="noopener">Open PDF</a> &middot; <a href="/admin/${esc(s.id)}/delete">Delete</a></td></tr>`).join('');
      const sel = (v, a) => (v === a ? ' selected' : '');
      res.type('html').send(page('Records', `<h1>Requests and statements</h1>
        <form class="filters" method="get" action="/admin/records"><div><label for="q">Search</label><input id="q" name="q" value="${esc(q.q)}" placeholder="name, email, phone"></div>
        <div><label for="kind">Kind</label><select id="kind" name="kind"><option value="">All</option><option value="request"${sel(q.kind, 'request')}>Financing request</option><option value="statement"${sel(q.kind, 'statement')}>Statement</option></select></div>
        <div><label for="from">From</label><input id="from" name="from" type="date" value="${esc(q.from)}"></div><div><label for="to">To</label><input id="to" name="to" type="date" value="${esc(q.to)}"></div>
        ${q.user ? `<input type="hidden" name="user" value="${esc(q.user)}">` : ''}${q.notice ? `<input type="hidden" name="notice" value="${esc(q.notice)}">` : ''}
        <button class="btn sm" type="submit">Filter</button> <a class="btn sm quiet" href="/admin/records">Clear</a> <a class="btn sm quiet" href="/admin/records.csv?${qs(q)}">Download CSV</a></form>
        <p class="muted">${int(total)} record${total === 1 ? '' : 's'}, newest first. Every open is logged. The CSV has names, contact details and dates only, no amounts.</p>
        <table><thead><tr><th>Received</th><th>Kind</th><th>Name</th><th>Email</th><th>Phone</th><th>Account</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="7">Nothing matches.</td></tr>'}</tbody></table>
        <p>${pg > 0 ? `<a href="/admin/records?${qs(q, { page: pg - 1 })}">&larr; Newer</a> ` : ''}${(pg + 1) * PER_PAGE < total ? `<a href="/admin/records?${qs(q, { page: pg + 1 })}">Older &rarr;</a>` : ''}</p>`, '/admin/records'));
    } catch (e) { next(e); }
  });

  router.get('/records.csv', async (req, res, next) => {
    try {
      const q = { q: req.query.q || '', kind: req.query.kind || '', from: req.query.from || '', to: req.query.to || '', user: req.query.user || '', notice: req.query.notice || '' };
      const { where, p } = recordsFilter(q);
      const r = await db.query(`SELECT s.created_at, s.kind, s.name, s.business, s.email, s.phone, u.email AS account FROM submissions s LEFT JOIN users u ON u.id = s.user_id ${where} ORDER BY s.created_at DESC LIMIT 20000`, p);
      await audit(req, 'export_csv', null, `${r.rows.length} rows`);
      res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="bluridge-records.csv"' })
        .send(csv([['Received (UTC)', 'Kind', 'Name', 'Business', 'Email', 'Phone', 'Account']].concat(r.rows.map((s) => [new Date(s.created_at).toISOString(), LABEL[s.kind] || s.kind, s.name, s.business, s.email, s.phone, s.account]))));
    } catch (e) { next(e); }
  });

  // ================= Users =================
  const ULABEL = { pending: ['Waiting', 'wait'], active: ['Active', 'ok'], disabled: ['Turned off', 'bad'] };
  const ACTIONS = { approve: 'Approve', disable: 'Turn off', enable: 'Turn on', reset: 'Reset password', remove: 'Delete', signout: 'Sign out everywhere' };
  const buttons = (u) => {
    const acts = u.status === 'pending' ? ['approve', 'remove'] : u.status === 'active' ? ['reset', 'signout', 'disable'] : ['enable', 'remove'];
    return acts.map((a) => `<form method="post" action="/admin/users/${u.id}/${a}" style="display:inline"><input type="hidden" name="t" value="${ucsrf(u.id, a)}"><button class="btn sm ${a === 'remove' || a === 'disable' ? 'quiet' : ''}" type="submit" style="margin-right:4px">${ACTIONS[a]}</button></form>`).join('');
  };
  const tempPage = (title, who, tmp) => page('Temporary password', `<h1>${esc(title)}</h1>
    <p>Give this to ${esc(who)}. It is shown once and they must choose a new password when they sign in.</p>
    <p style="font:700 22px ui-monospace,Menlo,Consolas,monospace;background:#fff;border:1px solid #d9dee5;padding:14px;display:inline-block">${esc(tmp)}</p>
    <p><a class="btn quiet" href="/admin/users">Back to users</a></p>`, '/admin/users');

  router.get('/users', async (req, res, next) => {
    try {
      const status = ['pending', 'active', 'disabled'].includes(req.query.status) ? req.query.status : '';
      const search = String(req.query.q || '').trim().slice(0, 80);
      const p = [], w = [];
      if (status) { p.push(status); w.push(`u.status = $${p.length}`); }
      if (search) { p.push(like(search)); w.push(`(u.name ILIKE $${p.length} OR u.email ILIKE $${p.length})`); }
      const r = await db.query(`SELECT u.id, u.email, u.name, u.status, u.created_at, u.last_login_at, (SELECT count(*)::int FROM submissions s WHERE s.user_id = u.id) sent
        FROM users u ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY (u.status = 'pending') DESC, u.created_at DESC LIMIT 2000`, p);
      await audit(req, 'list_users');
      const rows = r.rows.map((u) => `<tr><td><a href="/admin/users/${u.id}">${esc(u.name)}</a></td><td>${esc(u.email)}</td><td><span class="pill ${ULABEL[u.status][1]}">${ULABEL[u.status][0]}</span></td><td class="n">${u.sent}</td><td>${esc(when(u.created_at))}</td><td>${esc(when(u.last_login_at))}</td><td>${buttons(u)}</td></tr>`).join('');
      const tab = (v, l) => (v === status ? `<strong>${l}</strong>` : `<a href="/admin/users${v ? '?status=' + v : ''}">${l}</a>`);
      res.type('html').send(page('Users', `<h1>Users</h1>
        <p class="muted">People request accounts at /signup. An account works only after you approve it. Reset gives a temporary password they must change when they sign in. ${tab('', 'All')} &middot; ${tab('pending', 'Waiting')} &middot; ${tab('active', 'Active')} &middot; ${tab('disabled', 'Turned off')}</p>
        <form class="filters" method="get" action="/admin/users"><div><label for="q">Search</label><input id="q" name="q" value="${esc(search)}" placeholder="name or email"></div>${status ? `<input type="hidden" name="status" value="${esc(status)}">` : ''}<button class="btn sm" type="submit">Search</button></form>
        <table><thead><tr><th>Name</th><th>Email</th><th>Status</th><th class="n">Sent</th><th>Requested</th><th>Last sign-in</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="7">No accounts match.</td></tr>'}</tbody></table>
        <h2>Add an account yourself</h2>
        <form method="post" action="/admin/users/new" class="filters"><input type="hidden" name="t" value="${ucsrf('new', 'create')}">
        <div><label for="nn">Name</label><input id="nn" name="name" required maxlength="120"></div><div><label for="ne">Email</label><input id="ne" name="email" type="email" required maxlength="120"></div>
        <button class="btn sm" type="submit">Create account</button></form><p class="muted">It starts active with a temporary password you give them.</p>`, '/admin/users'));
    } catch (e) { next(e); }
  });

  router.post('/users/new', form, async (req, res, next) => {
    try {
      if (String(req.body.t || '') !== ucsrf('new', 'create')) return bad403(res);
      const name = String(req.body.name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120), email = normEmail(req.body.email);
      if (!name || !EMAIL_RE.test(email) || email.length > 120) return res.status(400).type('text').send('Add a name and a valid email.');
      const tmp = tempPassword();
      const ins = await db.query(`INSERT INTO users (email, name, pw_hash, status, must_change) VALUES ($1,$2,$3,'active',TRUE) ON CONFLICT (email) DO NOTHING RETURNING id`, [email, name, hashPassword(tmp)]);
      if (!ins.rows.length) return res.status(409).type('text').send('An account with that email already exists.');
      await audit(req, 'user_create', null, email);
      res.type('html').send(tempPage(`Account created for ${name}`, email, tmp));
    } catch (e) { next(e); }
  });

  router.get('/users/:id', async (req, res, next) => {
    try {
      if (!/^\d{1,12}$/.test(req.params.id)) return res.status(404).type('text').send('Not found');
      const u = (await db.query(`SELECT id, email, name, status, must_change, created_at, last_login_at FROM users WHERE id = $1`, [req.params.id])).rows[0];
      if (!u) return res.status(404).type('text').send('Not found');
      const [subs, evs, counts] = await Promise.all([
        db.query(`SELECT id, kind, created_at, name FROM submissions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`, [u.id]),
        db.query(`SELECT at, type, detail FROM events WHERE user_id = $1 ORDER BY at DESC LIMIT 50`, [u.id]),
        db.query(`SELECT type, count(*)::int n FROM events WHERE user_id = $1 GROUP BY type`, [u.id]),
      ]);
      await audit(req, 'view_user', null, u.email);
      const c = (t) => (counts.rows.find((x) => x.type === t) || { n: 0 }).n;
      res.type('html').send(page('User', `<h1>${esc(u.name)}</h1>
        <p>${esc(u.email)} &middot; <span class="pill ${ULABEL[u.status][1]}">${ULABEL[u.status][0]}</span>${u.must_change ? ' <span class="pill wait">Must change password</span>' : ''}</p>
        <div class="cards"><div class="card"><b>${int(c('login'))}</b><span>Sign-ins</span></div><div class="card"><b>${int(subs.rows.length)}</b><span>Records sent</span></div><div class="card"><b>${int(c('pdf_download'))}</b><span>PDFs downloaded</span></div><div class="card"><b>${int(c('open_request') + c('open_statement'))}</b><span>Tool opens</span></div></div>
        <p class="muted">Requested ${esc(when(u.created_at))}. Last sign-in ${esc(when(u.last_login_at)) || 'never'}.</p><p>${buttons(u)}</p>
        <h2>Records they sent</h2><table><thead><tr><th>Received</th><th>Kind</th><th>Name</th><th></th></tr></thead><tbody>${subs.rows.map((s) => `<tr><td>${esc(when(s.created_at))}</td><td>${esc(LABEL[s.kind] || s.kind)}</td><td>${esc(s.name)}</td><td><a href="/admin/${esc(s.id)}/pdf" target="_blank" rel="noopener">Open PDF</a></td></tr>`).join('') || '<tr><td colspan="4">None yet.</td></tr>'}</tbody></table>
        <h2>Recent activity</h2><table><thead><tr><th>When</th><th>What</th><th>Detail</th></tr></thead><tbody>${evs.rows.map((e) => `<tr><td>${esc(when(e.at))}</td><td>${esc(e.type)}</td><td>${esc(e.detail || '')}</td></tr>`).join('') || '<tr><td colspan="3">Nothing yet.</td></tr>'}</tbody></table>
        <p><a href="/admin/users">&larr; All users</a></p>`, '/admin/users'));
    } catch (e) { next(e); }
  });

  router.post('/users/:id/:action', form, async (req, res, next) => {
    try {
      const { id, action } = req.params;
      if (!/^\d{1,12}$/.test(id) || !ACTIONS[action]) return res.status(404).type('text').send('Not found');
      const t = String(req.body.t || ''), want = ucsrf(id, action);
      if (t.length !== want.length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(want))) return bad403(res);
      const found = await db.query(`SELECT email, name FROM users WHERE id = $1`, [id]);
      if (!found.rows.length) return res.status(404).type('text').send('Not found');
      const who = found.rows[0].email;
      if (action === 'approve' || action === 'enable') await db.query(`UPDATE users SET status = 'active' WHERE id = $1`, [id]);
      else if (action === 'disable') await db.query(`UPDATE users SET status = 'disabled', token_ver = token_ver + 1 WHERE id = $1`, [id]);
      else if (action === 'signout') await db.query(`UPDATE users SET token_ver = token_ver + 1 WHERE id = $1`, [id]);
      else if (action === 'remove') await db.query(`DELETE FROM users WHERE id = $1`, [id]);
      else {
        const tmp = tempPassword();
        await db.query(`UPDATE users SET pw_hash = $2, must_change = TRUE, token_ver = token_ver + 1 WHERE id = $1`, [id, hashPassword(tmp)]);
        await audit(req, 'user_reset', null, who);
        return res.type('html').send(tempPage(`Temporary password for ${found.rows[0].name}`, who, tmp));
      }
      await audit(req, `user_${action}`, null, who);
      res.redirect(303, action === 'remove' ? '/admin/users' : (req.get('referer') && /\/admin\/users\/\d+$/.test(new URL(req.get('referer'), 'http://x').pathname) ? `/admin/users/${id}` : '/admin/users'));
    } catch (e) { next(e); }
  });

  // ================= Activity =================
  const ETYPES = ['login', 'login_failed', 'signup', 'password_changed', 'open_home', 'open_request', 'open_statement', 'code_sent', 'pdf_download', 'submitted'];
  router.get('/activity', async (req, res, next) => {
    try {
      const type = ETYPES.includes(req.query.type) ? req.query.type : '';
      const user = /^\d{1,12}$/.test(req.query.user || '') ? req.query.user : '';
      const pg = Math.max(0, parseInt(req.query.page, 10) || 0);
      const p = [], w = [];
      if (type) { p.push(type); w.push(`e.type = $${p.length}`); }
      if (user) { p.push(user); w.push(`e.user_id = $${p.length}`); }
      const where = w.length ? 'WHERE ' + w.join(' AND ') : '';
      const total = (await db.query(`SELECT count(*)::int n FROM events e ${where}`, p)).rows[0].n;
      const r = await db.query(`SELECT e.at, e.type, e.detail, u.id uid, u.name, u.email FROM events e LEFT JOIN users u ON u.id = e.user_id ${where} ORDER BY e.at DESC LIMIT ${PER_PAGE} OFFSET ${pg * PER_PAGE}`, p);
      const q = { type, user };
      res.type('html').send(page('Activity', `<h1>Activity</h1><p class="muted">What people did on the site. It holds no answers, amounts or documents. ${int(total)} events.</p>
        <form class="filters" method="get" action="/admin/activity"><div><label for="type">Event</label><select id="type" name="type"><option value="">All</option>${ETYPES.map((t) => `<option${t === type ? ' selected' : ''}>${t}</option>`).join('')}</select></div>${user ? `<input type="hidden" name="user" value="${esc(user)}">` : ''}<button class="btn sm" type="submit">Filter</button> <a class="btn sm quiet" href="/admin/activity">Clear</a></form>
        <table><thead><tr><th>When</th><th>Event</th><th>Detail</th><th>Account</th></tr></thead><tbody>${r.rows.map((e) => `<tr><td>${esc(when(e.at))}</td><td>${esc(e.type)}</td><td>${esc(e.detail || '')}</td><td>${e.uid ? `<a href="/admin/users/${e.uid}">${esc(e.name)}</a> (${esc(e.email)})` : ''}</td></tr>`).join('') || '<tr><td colspan="4">Nothing yet.</td></tr>'}</tbody></table>
        <p>${pg > 0 ? `<a href="/admin/activity?${qs(q, { page: pg - 1 })}">&larr; Newer</a> ` : ''}${(pg + 1) * PER_PAGE < total ? `<a href="/admin/activity?${qs(q, { page: pg + 1 })}">Older &rarr;</a>` : ''}</p>`, '/admin/activity'));
    } catch (e) { next(e); }
  });

  // ================= Access log =================
  router.get('/audit', async (req, res, next) => {
    try {
      const r = await db.query(`SELECT at, actor, action, submission_id, detail FROM audit_log ORDER BY at DESC LIMIT 300`);
      const rows = r.rows.map((a) => `<tr><td>${esc(when(a.at))}</td><td>${esc(a.actor)}</td><td>${esc(a.action)}</td><td>${esc(a.submission_id || '')}</td><td>${esc(a.detail || '')}</td></tr>`).join('');
      res.type('html').send(page('Access log', `<h1>Access log</h1><p class="muted">Most recent 300 events: who opened, exported or deleted what in this admin area. It holds no contents of any request or statement.</p>
        <table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Detail</th></tr></thead><tbody>${rows || '<tr><td colspan="5">Nothing yet.</td></tr>'}</tbody></table>`, '/admin/audit'));
    } catch (e) { next(e); }
  });

  // ================= System =================
  const state = (ok, yes, no) => `<span class="pill ${ok ? 'ok' : 'bad'}">${ok ? yes : no}</span>`;
  const last = (h) => (h.ok || h.fail ? `${h.ok ? `last worked ${esc(when(h.ok))}` : 'never worked since start'}${h.fail ? `; last failed ${esc(when(h.fail))} (${esc(h.error)})` : ''}` : 'not tried since the last restart');
  router.get('/system', async (req, res, next) => {
    try {
      const [tables, size] = await Promise.all([
        db.query(`SELECT (SELECT count(*)::int FROM submissions) submissions, (SELECT count(*)::int FROM users) users, (SELECT count(*)::int FROM events) events, (SELECT count(*)::int FROM audit_log) audit, (SELECT count(*)::int FROM otp_codes) codes`),
        db.query(`SELECT coalesce(sum(length(pdf)),0)::bigint bytes, min(created_at) oldest FROM submissions`),
      ]);
      const t = tables.rows[0], mb = (Number(size.rows[0].bytes) / 1048576).toFixed(1);
      const keyOk = !!config.resendApiKey && !/placeholder/i.test(config.resendApiKey);
      const slackOk = /^https:\/\/hooks\.slack\.com\/services\//.test(config.slackWebhookUrl) && !/placeholder/i.test(config.slackWebhookUrl);
      const m = process.memoryUsage();
      const sent = req.query.sent ? { ok: req.query.ok === '1', what: String(req.query.sent).slice(0, 20), msg: String(req.query.msg || '').slice(0, 160) } : null;
      const row = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
      res.type('html').send(page('System', `<h1>System</h1>
        ${sent ? `<div class="box" style="margin-bottom:14px;border-color:${sent.ok ? '#1d6b3a' : '#B3261E'}"><strong>${sent.ok ? 'Worked' : 'Failed'}:</strong> ${esc(sent.what)}${sent.msg ? ` (${esc(sent.msg)})` : ''}</div>` : ''}
        <h2>Setup</h2><table><tbody>
        ${row('Email (Resend)', `${state(keyOk, 'Key set', 'Key missing or a placeholder')} sender ${esc(config.mailFrom || 'not set')}; ${last(health.mail)}`)}
        ${row('Slack notices', `${state(slackOk, 'Webhook set', 'Webhook missing or a placeholder')}; ${last(health.slack)}`)}
        ${row('Site address', esc(config.publicBaseUrl || 'not set'))}
        ${row('Deal and test emails go to', esc(config.notifyEmail))}
        ${row('Replies go to', esc(config.replyTo))}
        ${row('Scheduling link', esc(config.scheduleLink || 'none'))}
        ${row('Login required', state(config.requireLogin, 'Yes', 'Off'))}
        ${row('Records kept for', `${config.retentionDays || 'forever (no limit set)'} days; access and activity logs ${Math.max(config.auditRetentionDays, config.retentionDays)} days`)}
        ${row('Last automatic delete', lastPurge.at ? `${esc(when(lastPurge.at))}: ${esc(JSON.stringify(lastPurge.result))}` : 'not yet since the last restart')}
        ${row('Remembered email confirmation', `${config.verifyDays} days`)}
        </tbody></table>
        <h2>Test it</h2><p class="muted">Use these after you change a setting in Render.</p>
        <p>${postBtn('/admin/system/test-email', 'sys:test-email', 'Send a test email to ' + config.notifyEmail)} ${postBtn('/admin/system/test-slack', 'sys:test-slack', 'Send a test Slack notice')} ${postBtn('/admin/system/purge', 'sys:purge', 'Run the automatic delete now', 'quiet')}</p>
        <h2>Data</h2><table><tbody>
        ${row('Records', `${int(t.submissions)} (${mb} MB of PDFs)${size.rows[0].oldest ? ', oldest ' + esc(when(size.rows[0].oldest)) : ''}`)}${row('Accounts', int(t.users))}${row('Activity events', int(t.events))}${row('Access log rows', int(t.audit))}${row('One-time codes held', int(t.codes))}
        </tbody></table>
        <h2>Server</h2><table><tbody>${row('Running for', `${Math.floor(process.uptime() / 3600)} h ${Math.floor(process.uptime() / 60) % 60} min`)}${row('Memory', `${Math.round(m.rss / 1048576)} MB`)}${row('Node', esc(process.version))}${row('Environment', config.isProd ? 'production' : 'test or development')}${row('Proxies in front', config.trustProxyHops)}</tbody></table>`, '/admin/system'));
    } catch (e) { next(e); }
  });
  const back = (res, ok, what, msg) => res.redirect(303, `/admin/system?sent=${encodeURIComponent(what)}&ok=${ok ? 1 : 0}${msg ? '&msg=' + encodeURIComponent(msg) : ''}`);
  router.post('/system/:act', form, async (req, res, next) => {
    try {
      const act = req.params.act;
      if (!['test-email', 'test-slack', 'purge'].includes(act)) return res.status(404).type('text').send('Not found');
      if (!ui.tokenOk('sys:' + act, req.body.t)) return bad403(res);
      await audit(req, 'system_' + act);
      if (act === 'purge') { const r = await purge(db); return back(res, true, 'Automatic delete', JSON.stringify(r)); }
      try {
        if (act === 'test-email') await mail.send({ to: config.notifyEmail, subject: 'BluRidge test email', text: 'This is a test email from the BluRidge admin System page. If you can read it, email is working.' });
        else await slack.post('Test notice from the BluRidge admin System page. If you can read this, Slack notices are working.');
        back(res, true, act === 'test-email' ? 'Test email sent' : 'Test Slack notice sent');
      } catch (e) { back(res, false, act === 'test-email' ? 'Test email' : 'Test Slack notice', e.message); }
    } catch (e) { next(e); }
  });

  // ================= One record =================
  router.get('/:id/pdf', async (req, res, next) => {
    try {
      if (!UUID.test(req.params.id)) return res.status(404).type('text').send('Not found');
      const r = await db.query(`SELECT pdf, kind FROM submissions WHERE id = $1`, [req.params.id]);
      if (!r.rows.length) return res.status(404).type('text').send('Not found. It may have been deleted.');
      await audit(req, 'open_pdf', req.params.id);
      res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${FILE[r.rows[0].kind] || 'record.pdf'}"` }).send(Buffer.from(r.rows[0].pdf));
    } catch (e) { next(e); }
  });

  // The record page is the link in the team notice. It redirects to the PDF after the sign-in and logs the open.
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
        <button class="btn danger" type="submit">Delete it</button> <a class="btn quiet" href="/admin/records">Keep it</a></form>`, '/admin/records'));
    } catch (e) { next(e); }
  });

  router.post('/:id/delete', form, async (req, res, next) => {
    try {
      if (!UUID.test(req.params.id)) return res.status(404).type('text').send('Not found');
      const t = String(req.body.t || '');
      if (t.length !== csrf(req.params.id).length || !crypto.timingSafeEqual(Buffer.from(t), Buffer.from(csrf(req.params.id)))) return bad403(res);
      await db.query(`DELETE FROM submissions WHERE id = $1`, [req.params.id]);
      await audit(req, 'delete', req.params.id);
      res.redirect(303, '/admin/records');
    } catch (e) { next(e); }
  });

  return router;
}

module.exports = { adminRouter };
