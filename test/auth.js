'use strict';
// Accounts: sign up, approval, sign in, who can open what, password reset, and the PDF renderer getting past the gate.
// Run: node test/auth.js  (also part of npm test)
const http = require('http');

let fails = 0;
const chk = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; };
const mails = [];
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c));
  req.on('end', () => { if (req.url.startsWith('/slack')) { res.writeHead(200); return res.end('ok'); } mails.push(JSON.parse(b)); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"id":"x"}'); });
});

(async () => {
  await new Promise((r) => mock.listen(0, r));
  Object.assign(process.env, {
    NODE_ENV: 'test', SESSION_SECRET: 'y'.repeat(40), RESEND_API_KEY: 're_test', RESEND_API_URL: `http://127.0.0.1:${mock.address().port}/emails`,
    MAIL_FROM: 'BluRidge <statements@mail.bluridgefunding.com>', SLACK_WEBHOOK_URL: `http://127.0.0.1:${mock.address().port}/slack/T000/B000/secret`,
    PUBLIC_BASE_URL: 'https://tools.example.com', RETENTION_DAYS: '90', ADMIN_USER: 'admin', ADMIN_PASSWORD: 'correct horse battery',
    CHROMIUM_PATH: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', PORT: '0', IP_LIMIT_PER_HOUR: '500', SLACK_TEST_ALLOW_ANY_URL: 'true',
  });
  delete process.env.DATABASE_URL; delete process.env.REQUIRE_LOGIN;
  const { connect } = require('../lib/db');
  const { buildApp } = require('../server');
  const pdf = require('../lib/pdf');
  const db = await connect();
  const srv = buildApp(db).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const basic = 'Basic ' + Buffer.from('admin:correct horse battery').toString('base64');
  const form = (o) => new URLSearchParams(o).toString();
  const f = (p, o = {}) => fetch(base + p, Object.assign({ redirect: 'manual' }, o));
  const postForm = (p, o, cookie) => f(p, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie ? { Cookie: cookie } : {}) }, body: form(o) });
  const sessionOf = (r) => { const c = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).find((x) => x.startsWith('br_session=')); return c || ''; };
  const asCookie = (setCookie) => setCookie.split(';')[0];
  const login = (email, password, next) => postForm('/login', { email, password, next: next || '/' });

  // ---- logged out ----
  for (const p of ['/', '/request', '/statement', '/deal-brief/']) {
    let r = await f(p); if (r.status === 301) r = await f(r.headers.get('location'));
    chk(`logged out: ${p} goes to the sign-in page`, r.status === 302 && /^\/login\?next=/.test(r.headers.get('location')));
  }
  let r = await f('/api/code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'a@b.co' }) });
  chk('logged out: tool API says sign in', r.status === 401 && (await r.json()).error === 'auth');
  for (const p of ['/api/submit', '/api/request-pdf', '/api/statement-pdf', '/api/submit-deal']) {
    r = await f(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    chk(`logged out: ${p} refused`, r.status === 401);
  }
  chk('the rest of the site stays public', (await f('/about/')).status === 200 && (await f('/insights/')).status === 200 && (await f('/healthz')).status === 200);
  r = await f('/login'); const lt = await r.text();
  chk('sign-in page loads with strict headers', r.status === 200 && /Sign in/.test(lt) && /default-src 'none'/.test(r.headers.get('content-security-policy')) && r.headers.get('cache-control') === 'no-store');
  chk('home page content is not in the sign-in redirect', !/Meet the principals/.test(lt));

  r = await f('/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'https://evil.example.com' }, body: form({ email: 'a@b.co', password: 'x' }) });
  chk('sign-in from another site is refused', r.status === 403);
  chk('auth pages let the browser send its origin', (await f('/login')).headers.get('referrer-policy') === 'same-origin');
  r = await f('/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base }, body: form({ email: 'a@b.co', password: 'x' }) });
  chk('sign-in from this site is accepted for checking', r.status === 401);

  // ---- sign up, then wait for approval ----
  r = await postForm('/signup', { name: 'Pat Lee', email: 'Pat@Example.com', password: 'short' });
  chk('short password refused at sign-up', r.status === 400 && /at least 10/.test(await r.text()));
  r = await postForm('/signup', { name: 'Pat Lee', email: 'pat@example.com', password: 'a long password 1' });
  chk('sign-up accepted', r.status === 200 && /Request received/.test(await r.text()));
  r = await postForm('/signup', { name: 'Pat Again', email: 'PAT@example.com', password: 'another long one 2' });
  chk('second sign-up with the same email looks the same and changes nothing', r.status === 200 && /Request received/.test(await r.text()) && (await db.query(`SELECT count(*)::int n FROM users`)).rows[0].n === 1);
  chk('password is stored hashed', /^s1\$[0-9a-f]{32}\$[0-9a-f]{128}$/.test((await db.query(`SELECT pw_hash FROM users`)).rows[0].pw_hash));
  r = await login('pat@example.com', 'a long password 1');
  chk('pending account cannot sign in and is told why', r.status === 403 && /waiting for approval/.test(await r.text()) && !sessionOf(r));
  r = await login('pat@example.com', 'wrong password'); chk('wrong password refused', r.status === 401 && !sessionOf(r));
  r = await login('nobody@example.com', 'whatever whatever'); chk('unknown email gets the same refusal', r.status === 401 && /not right/.test(await r.text()));
  r = await f('/admin/users'); chk('user list needs the admin sign-in', r.status === 401);
  r = await f('/admin/users', { headers: { Authorization: basic } }); let ut = await r.text();
  chk('admin sees the waiting account', r.status === 200 && /Pat Lee/.test(ut) && /Waiting for approval/.test(ut) && /pat@example\.com/.test(ut));
  const tokenFor = (html, action) => { const m = new RegExp(`action="/admin/users/(\\d+)/${action}"[^>]*><input type="hidden" name="t" value="([0-9a-f]+)"`).exec(html); return m ? { id: m[1], t: m[2] } : null; };
  const adminPost = (id, action, t) => f(`/admin/users/${id}/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: basic }, body: form({ t }) });
  const ap = tokenFor(ut, 'approve');
  r = await adminPost(ap.id, 'approve', 'f'.repeat(64)); chk('approve needs a valid token', r.status === 403);
  r = await adminPost(ap.id, 'approve', ap.t); chk('admin approves', r.status === 303);

  // ---- signed in ----
  const wrongNext = await login('pat@example.com', 'a long password 1', '//evil.example.com/x');
  chk('open redirect is refused', wrongNext.status === 303 && wrongNext.headers.get('location') === '/');
  r = await login('pat@example.com', 'a long password 1', '/request');
  const sc = sessionOf(r); const ck = asCookie(sc);
  chk('sign-in works and returns to the page asked for', r.status === 303 && r.headers.get('location') === '/request' && !!sc);
  chk('session cookie ends with the browser and is locked down', /HttpOnly/i.test(sc) && /SameSite=Lax/i.test(sc) && !/Max-Age|Expires/i.test(sc));
  for (const p of ['/', '/request', '/statement']) chk(`signed in: ${p} opens`, (await f(p, { headers: { Cookie: ck } })).status === 200);
  chk('home page is the real home page', /Meet the principals/.test(await (await f('/', { headers: { Cookie: ck } })).text()));
  chk('signed in: the public pages still work', (await f('/about/', { headers: { Cookie: ck } })).status === 200);
  r = await f('/login', { headers: { Cookie: ck } }); chk('signed-in visitor skips the sign-in page', r.status === 303);
  r = await f('/', { headers: { Cookie: 'br_session=v1.1.0.1700000000000.' + '0'.repeat(64) } }); chk('forged cookie is refused', r.status === 302);
  r = await f('/', { headers: { Cookie: ck.replace(/.$/, (c) => (c === '0' ? '1' : '0')) } }); chk('tampered cookie is refused', r.status === 302);

  // ---- the tools work for a signed-in user, and the record is tied to the account ----
  r = await f('/api/request-pdf', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: ck }, body: JSON.stringify({ answers: require('./fixtures').FULL }) });
  const buf = Buffer.from(await r.arrayBuffer());
  chk('request PDF works through the gate (our renderer gets in)', r.status === 200 && buf.subarray(0, 4).toString() === '%PDF');
  r = await f('/request', { headers: { 'x-br-internal': 'guess' } }); chk('a guessed internal header does not open the gate', r.status === 302);
  mails.length = 0;
  r = await f('/api/code', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: ck }, body: JSON.stringify({ kind: 'request', email: 'pat@example.com' }) });
  chk('signed in: code is emailed', r.status === 200 && mails.length === 1);
  const code = /code is (\d{6})/.exec(mails[0].text)[1];
  const fx = require('./fixtures');
  r = await f('/api/submit', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: ck }, body: JSON.stringify({ kind: 'request', email: 'pat@example.com', code, answers: fx.FULL, consent: { given: true, text: 'x', version: 'v' } }) });
  chk('signed in: request is stored', r.status === 200);
  const row = (await db.query(`SELECT user_id FROM submissions`)).rows[0];
  chk('the stored record points at the account', row && String(row.user_id) === ap.id);
  r = await f('/admin', { headers: { Authorization: basic } });
  chk('admin list shows which account sent it', /pat@example\.com/.test(await r.text()));

  // ---- turn off, reset, change ----
  r = await f('/admin/users', { headers: { Authorization: basic } }); ut = await r.text();
  const ds = tokenFor(ut, 'disable'); r = await adminPost(ds.id, 'disable', ds.t); chk('admin turns the account off', r.status === 303);
  r = await f('/request', { headers: { Cookie: ck } }); chk('turning it off ends the open session at once', r.status === 302);
  r = await login('pat@example.com', 'a long password 1'); chk('turned-off account cannot sign in', r.status === 403 && /turned off/.test(await r.text()));
  r = await f('/admin/users', { headers: { Authorization: basic } }); ut = await r.text();
  const en = tokenFor(ut, 'enable'); await adminPost(en.id, 'enable', en.t);
  r = await login('pat@example.com', 'a long password 1'); const ck2 = asCookie(sessionOf(r)); chk('turned back on, sign-in works', r.status === 303);
  r = await f('/admin/users', { headers: { Authorization: basic } }); ut = await r.text();
  const rs = tokenFor(ut, 'reset'); r = await adminPost(rs.id, 'reset', rs.t); const rt = await r.text();
  const temp = /monospace[^>]*>([A-Za-z0-9]{14})</.exec(rt);
  chk('reset shows a temporary password once', r.status === 200 && !!temp);
  r = await f('/request', { headers: { Cookie: ck2 } }); chk('reset signs out the old session', r.status === 302 && /login/.test(r.headers.get('location')));
  r = await login('pat@example.com', 'a long password 1'); chk('old password stops working', r.status === 401);
  r = await login('pat@example.com', temp[1]); const ck3 = asCookie(sessionOf(r));
  chk('temporary password signs in and goes to change-password', r.status === 303 && r.headers.get('location') === '/account');
  r = await f('/request', { headers: { Cookie: ck3 } }); chk('tools stay closed until the password is changed', r.status === 302 && r.headers.get('location') === '/account');
  r = await f('/api/code', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: ck3 }, body: JSON.stringify({ email: 'a@b.co' }) }); chk('tool API stays closed too', r.status === 403);
  r = await postForm('/account', { current: 'wrong', password: 'brand new password' }, ck3); chk('change needs the current password', r.status === 401);
  r = await postForm('/account', { current: temp[1], password: 'tiny' }, ck3); chk('new password must be long enough', r.status === 400);
  r = await postForm('/account', { current: temp[1], password: 'brand new password' }, ck3); const ck4 = asCookie(sessionOf(r));
  chk('password changed', r.status === 303 && !!ck4);
  chk('then the tools open', (await f('/request', { headers: { Cookie: ck4 } })).status === 200);
  chk('and the old session is gone', (await f('/request', { headers: { Cookie: ck3 } })).status === 302);
  r = await f('/logout', { headers: { Cookie: ck4 } }); chk('sign out clears the cookie', r.status === 303 && /br_session=;/.test(r.headers.getSetCookie().join(';')) && /Max-Age=0/.test(r.headers.getSetCookie().join(';')));

  // ---- lockout ----
  let last;
  for (let i = 0; i < 11; i++) last = await login('pat@example.com', 'guess ' + i + ' guess');
  chk('ten wrong tries lock the email for a while', last.status === 429);
  r = await login('pat@example.com', 'brand new password'); chk('even the right password waits out the lock', r.status === 429);

  // ---- remove ----
  r = await f('/admin/users', { headers: { Authorization: basic } }); ut = await r.text();
  chk('removing is offered for a turned-off or waiting account only', !tokenFor(ut, 'remove'));

  await pdf.closeBrowser(); srv.close(); mock.close(); await db.close();
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
