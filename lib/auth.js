'use strict';
// Accounts for the people who use the home page, the financing request and the statement builder.
// Sign-up is open; a team member approves each account in /admin/users before it works.
// The session is a signed cookie with no expiry date, so it ends when the browser closes.
const crypto = require('crypto');
const express = require('express');
const config = require('./config');
const { limiter } = require('./limiter');
const slack = require('./slack');
const { track } = require('./events');

const COOKIE = 'br_session';
const MAX_SESSION_MS = 14 * 24 * 3600 * 1000;           // a browser left open for two weeks asks again
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MIN_PW = 10;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const normEmail = (v) => String(v || '').trim().toLowerCase();
const secret = () => config.sessionSecret || 'test-secret';

// ---- passwords: scrypt with a random salt ----
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(pw), salt, 64);
  return `s1$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function checkPassword(pw, stored) {
  const m = /^s1\$([0-9a-f]{32})\$([0-9a-f]{128})$/.exec(String(stored || ''));
  if (!m) return false;
  const want = Buffer.from(m[2], 'hex');
  const got = crypto.scryptSync(String(pw), Buffer.from(m[1], 'hex'), 64);
  return crypto.timingSafeEqual(want, got);
}
const DUMMY = hashPassword('not-a-real-password');       // compared against when the email is unknown, so timing gives nothing away

// ---- session cookie ----
const mac = (body) => crypto.createHmac('sha256', secret()).update(`session:${body}`).digest('hex');
function makeToken(user) {
  const body = `${user.id}.${user.token_ver}.${Date.now()}`;
  return `v1.${body}.${mac(body)}`;
}
function readToken(raw) {
  const m = /^v1\.(\d+)\.(\d+)\.(\d{10,14})\.([0-9a-f]{64})$/.exec(String(raw || ''));
  if (!m) return null;
  const body = `${m[1]}.${m[2]}.${m[3]}`;
  const a = Buffer.from(m[4], 'hex'), b = Buffer.from(mac(body), 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Date.now() - Number(m[3]) > MAX_SESSION_MS) return null;
  return { id: m[1], ver: Number(m[2]) };
}
function cookieOf(req, name) {
  const h = req.get('cookie') || '';
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}
const cookieFlags = () => `Path=/; HttpOnly; SameSite=Lax${config.isProd ? '; Secure' : ''}`;
const setSession = (res, user) => res.append('Set-Cookie', `${COOKIE}=${makeToken(user)}; ${cookieFlags()}`);
const clearSession = (res) => res.append('Set-Cookie', `${COOKIE}=; ${cookieFlags()}; Max-Age=0`);

// Only same-site paths are allowed as a return address.
const safeNext = (v) => { const s = String(v || ''); return /^\/(?!\/)[^\s\\]*$/.test(s) && !/^\/(login|signup|logout)/.test(s) ? s : '/'; };

function originOk(req) {
  const origin = req.get('origin') || '';
  if (!origin) return true;                              // old browsers and tools; the session cookie is SameSite=Lax anyway
  let host; try { host = new URL(origin).host; } catch { return false; }
  const allowed = new Set([req.get('host')]);
  if (config.publicBaseUrl) { try { const h = new URL(config.publicBaseUrl).host; allowed.add(h); allowed.add(h.startsWith('www.') ? h.slice(4) : 'www.' + h); } catch { /* ignore */ } }
  return allowed.has(host);
}

// ---- pages ----
const STYLE = `body{margin:0;font:16px/1.5 system-ui,Segoe UI,Arial,sans-serif;color:#1f2a3a;background:#f7f5f0}
.wrap{max-width:420px;margin:0 auto;padding:32px 16px}
.logo{display:block;height:36px;width:auto;margin:0 auto 24px}
.card{background:#fff;border:1px solid #d9dee5;border-radius:12px;padding:28px}
h1{font-size:22px;margin:0 0 6px;color:#0C1D3A}p.sub{margin:0 0 18px;color:#5b6b80;font-size:15px}
label{display:block;font-weight:600;font-size:14px;margin:14px 0 4px}
input{width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid #b9c2cd;border-radius:8px;font:inherit}
input:focus{outline:3px solid #0A66C2;outline-offset:1px}
button{margin-top:20px;width:100%;min-height:46px;border:0;border-radius:8px;background:#0C1D3A;color:#fff;font:600 16px system-ui;cursor:pointer}
.err{background:#fdecea;color:#8a1c14;border-radius:8px;padding:10px 12px;margin:0 0 14px;font-size:15px}
.ok{background:#e8f4ec;color:#1d5b34;border-radius:8px;padding:10px 12px;margin:0 0 14px;font-size:15px}
.alt{text-align:center;margin:18px 0 0;font-size:15px}a{color:#0A66C2}.hint{font-size:13px;color:#5b6b80;margin:4px 0 0}`;
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)} | BluRidge Funding</title><link rel="icon" href="/images/favicon.svg"><style>${STYLE}</style></head>
<body><main class="wrap"><a href="https://bluridgefunding.com/"><img class="logo" src="/images/logo-horizontal.png" alt="BluRidge Funding" width="708" height="136"></a>${body}</main></body></html>`;
const note = (kind, msg) => (msg ? `<p class="${kind}" role="${kind === 'err' ? 'alert' : 'status'}">${esc(msg)}</p>` : '');
const field = (id, label, type, extra) => `<label for="${id}">${esc(label)}</label><input id="${id}" name="${id}" type="${type}" ${extra || ''}>`;

function loginPage({ msg, kind, email, next }) {
  return page('Sign in', `<div class="card"><h1>Sign in</h1><p class="sub">Sign in to open the BluRidge Funding tools.</p>${note(kind || 'err', msg)}
    <form method="post" action="/login"><input type="hidden" name="next" value="${esc(next || '/')}">
    ${field('email', 'Email', 'email', `autocomplete="username" required value="${esc(email || '')}"`)}${field('password', 'Password', 'password', 'autocomplete="current-password" required')}
    <button type="submit">Sign in</button></form><p class="alt">New here? <a href="/signup">Request an account</a></p>
    <p class="hint" style="text-align:center">Forgot your password? Call ${esc(config.brandPhone)} and we will reset it.</p></div>`);
}
function signupPage({ msg, kind, name, email, done }) {
  if (done) return page('Request received', `<div class="card"><h1>Request received</h1><p class="sub">Thanks. A member of our team will review it and approve your account. Then you can sign in. Questions? Call ${esc(config.brandPhone)}.</p><p class="alt"><a href="/login">Back to sign in</a></p></div>`);
  return page('Request an account', `<div class="card"><h1>Request an account</h1><p class="sub">Create your login. Our team approves each account before it works.</p>${note(kind || 'err', msg)}
    <form method="post" action="/signup">${field('name', 'Your name', 'text', `autocomplete="name" required maxlength="120" value="${esc(name || '')}"`)}
    ${field('email', 'Email', 'email', `autocomplete="username" required maxlength="120" value="${esc(email || '')}"`)}
    ${field('password', 'Password', 'password', `autocomplete="new-password" required minlength="${MIN_PW}" maxlength="128"`)}<p class="hint">At least ${MIN_PW} characters.</p>
    <button type="submit">Request account</button></form><p class="alt">Already approved? <a href="/login">Sign in</a></p></div>`);
}
function accountPage({ msg, kind, forced }) {
  return page('Change password', `<div class="card"><h1>Change your password</h1><p class="sub">${forced ? 'Choose a new password before you continue.' : 'Enter your current password, then a new one.'}</p>${note(kind || 'err', msg)}
    <form method="post" action="/account">${field('current', 'Current password', 'password', 'autocomplete="current-password" required')}
    ${field('password', 'New password', 'password', `autocomplete="new-password" required minlength="${MIN_PW}" maxlength="128"`)}
    <button type="submit">Save password</button></form><p class="alt"><a href="/">Back to the home page</a> &middot; <a href="/logout">Sign out</a></p></div>`);
}

// ---- the middleware the server uses ----
function authKit(db) {
  // Reads the cookie and loads the account. A disabled, pending or reset account fails here at once.
  const attach = async (req, res, next) => {
    try {
      const t = readToken(cookieOf(req, COOKIE));
      if (t) {
        const r = await db.query(`SELECT id, email, name, status, must_change, token_ver FROM users WHERE id = $1`, [t.id]);
        const u = r.rows[0];
        if (u && u.status === 'active' && u.token_ver === t.ver) req.user = u;
      }
    } catch (e) { console.error('session lookup failed:', e.message); }
    next();
  };

  // Internal: our own PDF renderer loads /request from this server and has no cookie.
  const internal = (req) => req.get('x-br-internal') === config.internalSecret && /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || '');

  const gate = (req, res, next) => {
    if (!config.requireLogin || internal(req)) return next();
    if (!req.user) {
      if (req.method === 'GET' || req.method === 'HEAD') return res.redirect(302, `/login?next=${encodeURIComponent(safeNext(req.originalUrl))}`);
      return res.status(401).json({ error: 'auth', message: `Your sign-in has ended. Open ${config.brandSite} and sign in again, or call ${config.brandPhone}.` });
    }
    if (req.user.must_change) {
      if (req.method === 'GET' || req.method === 'HEAD') return res.redirect(302, '/account');
      return res.status(403).json({ error: 'auth', message: 'Choose a new password first.' });
    }
    next();
  };

  const router = express.Router();
  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'same-origin',   // not no-referrer: that makes browsers send Origin: null on form posts
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" });
    next();
  });
  const form = express.urlencoded({ extended: false, limit: '8kb' });
  const signupLimit = limiter({ windowMs: 60 * 60 * 1000, max: Math.max(20, config.ipLimitPerHour), message: 'Too many requests.' });
  const ipFails = limiter({ windowMs: 15 * 60 * 1000, max: 60 });
  const emailFails = new Map();                          // email -> recent failure times
  const recent = (email) => (emailFails.get(email) || []).filter((t) => t > Date.now() - 15 * 60 * 1000);
  const locked = (email) => recent(email).length >= 10;
  const fail = (email) => { const a = recent(email); a.push(Date.now()); emailFails.set(email, a); };
  const sweep = setInterval(() => { for (const k of emailFails.keys()) if (!recent(k).length) emailFails.delete(k); }, 10 * 60 * 1000); sweep.unref();

  router.get('/login', (req, res) => {
    if (req.user) return res.redirect(303, safeNext(req.query.next));
    res.type('html').send(loginPage({ next: safeNext(req.query.next), msg: req.query.reset ? 'Password changed. Sign in with your new password.' : '', kind: 'ok' }));
  });
  router.post('/login', form, async (req, res, next) => {
    try {
      const email = normEmail(req.body.email), nxt = safeNext(req.body.next);
      const show = (msg, code) => res.status(code || 200).type('html').send(loginPage({ msg, email, next: nxt }));
      if (!originOk(req)) return show('That request could not be verified. Try again.', 403);
      if (ipFails.blocked(req) || locked(email)) return show('Too many tries. Wait 15 minutes and try again, or call ' + config.brandPhone + '.', 429);
      const r = EMAIL_RE.test(email) && email.length <= 120 ? await db.query(`SELECT * FROM users WHERE email = $1`, [email]) : { rows: [] };
      const u = r.rows[0];
      const good = checkPassword(req.body.password, u ? u.pw_hash : DUMMY) && !!u;
      if (!good) { fail(email); ipFails.count(req); track(db, 'login_failed', { userId: u ? u.id : null }); return show('The email or password is not right.', 401); }
      if (u.status === 'pending') return show('Your account is waiting for approval. We will let you in soon. Questions? Call ' + config.brandPhone + '.', 403);
      if (u.status !== 'active') return show('This account is turned off. Call ' + config.brandPhone + ' to ask about it.', 403);
      emailFails.delete(email);
      await db.query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [u.id]);
      track(db, 'login', { userId: u.id });
      setSession(res, u);
      res.redirect(303, u.must_change ? '/account' : nxt);
    } catch (e) { next(e); }
  });
  router.get('/logout', (req, res) => { clearSession(res); res.redirect(303, '/login'); });

  router.get('/signup', (req, res) => res.type('html').send(signupPage({})));
  router.post('/signup', signupLimit, form, async (req, res, next) => {
    try {
      const name = String(req.body.name || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120);
      const email = normEmail(req.body.email), pw = String(req.body.password || '');
      const show = (msg) => res.status(400).type('html').send(signupPage({ msg, name, email }));
      if (!originOk(req)) return res.status(403).type('html').send(signupPage({ msg: 'That request could not be verified. Try again.', name, email }));
      if (!name) return show('Add your name.');
      if (!EMAIL_RE.test(email) || email.length > 120) return show('Enter a valid email address.');
      if (pw.length < MIN_PW) return show(`Use a password of at least ${MIN_PW} characters.`);
      if (pw.length > 128) return show('That password is too long. Use 128 characters or fewer.');
      const ins = await db.query(`INSERT INTO users (email, name, pw_hash, status) VALUES ($1,$2,$3,'pending') ON CONFLICT (email) DO NOTHING RETURNING id`, [email, name, hashPassword(pw)]);
      // Same answer whether or not the email already had an account, so the page does not reveal who has one.
      if (ins.rows.length) track(db, 'signup', { userId: ins.rows[0].id });
      if (ins.rows.length) slack.notifySignup({ name }).catch((e) => console.error('signup notice failed:', e.message));
      res.type('html').send(signupPage({ done: true }));
    } catch (e) { next(e); }
  });

  router.get('/account', (req, res) => {
    if (!req.user) return res.redirect(302, '/login?next=%2Faccount');
    res.type('html').send(accountPage({ forced: req.user.must_change }));
  });
  router.post('/account', form, async (req, res, next) => {
    try {
      if (!req.user) return res.redirect(303, '/login?next=%2Faccount');
      const show = (msg, code) => res.status(code || 400).type('html').send(accountPage({ msg, forced: req.user.must_change }));
      if (!originOk(req)) return show('That request could not be verified. Try again.', 403);
      if (ipFails.blocked(req)) return show('Too many tries. Wait 15 minutes and try again.', 429);
      const cur = await db.query(`SELECT pw_hash FROM users WHERE id = $1`, [req.user.id]);
      if (!checkPassword(req.body.current, cur.rows[0] && cur.rows[0].pw_hash)) { ipFails.count(req); return show('Your current password is not right.', 401); }
      const pw = String(req.body.password || '');
      if (pw.length < MIN_PW || pw.length > 128) return show(`Use a password of ${MIN_PW} to 128 characters.`);
      const up = await db.query(`UPDATE users SET pw_hash = $2, must_change = FALSE, token_ver = token_ver + 1 WHERE id = $1 RETURNING id, token_ver`, [req.user.id, hashPassword(pw)]);
      track(db, 'password_changed', { userId: req.user.id });
      setSession(res, { id: up.rows[0].id, token_ver: up.rows[0].token_ver });   // other browsers are signed out; this one stays in
      res.redirect(303, '/');
    } catch (e) { next(e); }
  });

  return { attach, gate, router };
}

module.exports = { authKit, hashPassword, checkPassword, normEmail, EMAIL_RE, MIN_PW };
