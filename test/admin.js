'use strict';
// Admin area: dashboard numbers, records search and CSV, users, activity, system checks.
// Run: node test/admin.js  (also part of npm test)
const http = require('http');

let fails = 0;
const chk = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; };
const mails = []; const slackPosts = [];
let mailMode = 'ok';
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c));
  req.on('end', () => {
    if (req.url.startsWith('/slack')) { slackPosts.push(JSON.parse(b)); res.writeHead(200); return res.end('ok'); }
    if (mailMode === 'fail') { res.writeHead(500); return res.end('{}'); }
    mails.push(JSON.parse(b)); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"id":"x"}');
  });
});

(async () => {
  await new Promise((r) => mock.listen(0, r));
  Object.assign(process.env, {
    NODE_ENV: 'test', SESSION_SECRET: 'z'.repeat(40), RESEND_API_KEY: 're_test', RESEND_API_URL: `http://127.0.0.1:${mock.address().port}/emails`,
    MAIL_FROM: 'BluRidge <statements@mail.bluridgefunding.com>', SLACK_WEBHOOK_URL: `http://127.0.0.1:${mock.address().port}/slack/T000/B000/secret`,
    PUBLIC_BASE_URL: 'https://tools.example.com', RETENTION_DAYS: '90', ADMIN_USER: 'admin', ADMIN_PASSWORD: 'correct horse battery', REQUIRE_LOGIN: 'false',
    CHROMIUM_PATH: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', PORT: '0', IP_LIMIT_PER_HOUR: '500', SLACK_TEST_ALLOW_ANY_URL: 'true',
  });
  delete process.env.DATABASE_URL;
  const { connect } = require('../lib/db');
  const { buildApp } = require('../server');
  const pdf = require('../lib/pdf');
  const fx = require('./fixtures');
  const db = await connect();
  const srv = buildApp(db).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const basic = 'Basic ' + Buffer.from('admin:correct horse battery').toString('base64');
  const A = (p, o = {}) => fetch(base + p, Object.assign({ redirect: 'manual' }, o, { headers: { Authorization: basic, ...(o.headers || {}) } }));
  const form = (o) => new URLSearchParams(o).toString();
  const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const json = (p, b) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });

  // every admin page needs the admin sign-in
  for (const p of ['/admin', '/admin/records', '/admin/records.csv', '/admin/users', '/admin/activity', '/admin/audit', '/admin/system']) chk(`${p} needs sign-in`, (await fetch(base + p)).status === 401);

  // seed: some activity, one request, a user, a statement row
  await fetch(base + '/request'); await fetch(base + '/statement'); await fetch(base + '/');
  mails.length = 0;
  await json('/api/code', { kind: 'request', email: 'pat@example.com' });
  const code = /code is (\d{6})/.exec(mails[0].text)[1];
  let r = await json('/api/submit', { kind: 'request', email: 'pat@example.com', code, answers: Object.assign({}, fx.FULL, { name: '=HYPERLINK("x")' }), consent: { given: true, text: 'x', version: 'v' } });
  chk('seed request stored', r.status === 200);
  await db.query(`INSERT INTO submissions (kind, name, email, phone, consent_text, consent_version, payload, pdf, net_worth, total_assets) VALUES ('statement','Sam Stone','sam@example.com','801-555-0111','c','v','{}', $1, 2500000, 3000000)`, [Buffer.from('%PDF-1.4')]);
  await db.query(`INSERT INTO users (email, name, pw_hash, status) VALUES ('pend@example.com','Pending Pete','x','pending')`);

  // ---- dashboard ----
  r = await A('/admin'); let t = await r.text();
  chk('dashboard loads with no-store', r.status === 200 && /Dashboard/.test(t) && r.headers.get('cache-control') === 'no-store');
  chk('dashboard counts requests and statements', /<b>1<\/b><span>Financing requests/.test(t) && /<b>1<\/b><span>Statements/.test(t));
  chk('dashboard shows loan volume from the request', /Loan volume requested/.test(t) && !/<b>\$0<\/b><span>Loan volume/.test(t));
  chk('dashboard shows the tool funnel', /From opening a tool to sending/.test(t) && /Financing request<\/td><td class="n">1<\/td><td class="n">1<\/td>/.test(t));
  chk('dashboard breaks the request down', /Request type/.test(t) && /Refinance|Purchase|Cash-out|Construction|Rehab/.test(t) && /Provo|UT/.test(t));
  chk('dashboard flags the waiting account', /1 account waiting for approval/.test(t));
  chk('dashboard has charts', /<svg viewBox/.test(t));
  chk('dashboard shows the home page opens', /Home page opened 1 times/.test(t));
  for (const d of ['7', '90', 'junk']) chk(`dashboard range ${d} loads`, (await A('/admin?days=' + d)).status === 200);
  chk('dashboard escapes names', !/<script>/i.test(t));

  // ---- events recorded ----
  const ev = (await db.query(`SELECT type, detail FROM events`)).rows.map((e) => e.type + ':' + (e.detail || ''));
  chk('events recorded for opens, code and send', ['open_request:', 'open_statement:', 'open_home:', 'code_sent:request', 'submitted:request'].every((x) => ev.includes(x)));
  chk('events hold no answers or amounts', !ev.some((x) => /\d{3},\d{3}|Provo|Jordan/.test(x)));
  r = await A('/admin/activity'); t = await r.text();
  chk('activity page lists events', r.status === 200 && /open_request/.test(t) && /code_sent/.test(t));
  chk('activity filters by event', !/<td>open_request<\/td>/.test(await (await A('/admin/activity?type=code_sent')).text()) && /<td>code_sent<\/td>/.test(await (await A('/admin/activity?type=code_sent')).text()));

  // ---- records ----
  t = await (await A('/admin/records')).text();
  chk('records lists both', /Financing request/.test(t) && /Sam Stone/.test(t) && /2 records/.test(t));
  chk('records search by name', /1 record,/.test(await (await A('/admin/records?q=stone')).text()));
  chk('records search is not a wildcard', /0 records/.test(await (await A('/admin/records?q=%25')).text()));
  chk('records filter by kind', /1 record,/.test(await (await A('/admin/records?kind=statement')).text()));
  chk('records filter by date', /0 records/.test(await (await A('/admin/records?from=2999-01-01')).text()) && /2 records/.test(await (await A('/admin/records?from=2000-01-01&to=2999-01-01')).text()));
  chk('records bad filters are ignored', (await A("/admin/records?kind=x'--&from=zzz&user=1;drop&page=-5")).status === 200);
  r = await A('/admin/records.csv'); t = await r.text();
  chk('csv downloads', r.status === 200 && /text\/csv/.test(r.headers.get('content-type')) && /attachment/.test(r.headers.get('content-disposition')) && /^Received \(UTC\),Kind,Name/.test(t));
  chk('csv protects against spreadsheet formulas', /"'=HYPERLINK/.test(t) && !/,=HYPERLINK/.test(t));
  chk('csv has no amounts', !/\d{3},\d{3},\d{3}|3000000|2500000/.test(t));
  chk('csv export is logged', /export_csv/.test(await (await A('/admin/audit')).text()));

  // ---- users ----
  t = await (await A('/admin/users')).text();
  chk('users page lists accounts with filters', /Pending Pete/.test(t) && /Add an account yourself/.test(t));
  chk('users filter by status', !/Pending Pete/.test(await (await A('/admin/users?status=active')).text()) && /Pending Pete/.test(await (await A('/admin/users?status=pending')).text()));
  chk('users search', /Pending Pete/.test(await (await A('/admin/users?q=pete')).text()) && !/Pending Pete/.test(await (await A('/admin/users?q=nomatch')).text()));
  const tok = (html, name) => new RegExp(`name="t" value="([0-9a-f]+)"`).exec(html)[1];
  const newTok = /action="\/admin\/users\/new"[^>]*><input type="hidden" name="t" value="([0-9a-f]+)"/.exec(t)[1];
  r = await A('/admin/users/new', { method: 'POST', headers: FORM, body: form({ t: 'bad', name: 'X', email: 'x@example.com' }) }); chk('create user needs the token', r.status === 403);
  r = await A('/admin/users/new', { method: 'POST', headers: FORM, body: form({ t: newTok, name: 'Dana New', email: 'Dana@Example.com' }) }); t = await r.text();
  chk('admin creates an active account with a temporary password', r.status === 200 && /monospace[^>]*>[A-Za-z0-9]{14}</.test(t));
  const dana = (await db.query(`SELECT id, status, must_change FROM users WHERE email='dana@example.com'`)).rows[0];
  chk('new account is active and must change its password', dana.status === 'active' && dana.must_change === true);
  r = await A('/admin/users/new', { method: 'POST', headers: FORM, body: form({ t: newTok, name: 'Dana Again', email: 'dana@example.com' }) }); chk('duplicate email refused', r.status === 409);
  r = await A('/admin/users/new', { method: 'POST', headers: FORM, body: form({ t: newTok, name: '', email: 'nope' }) }); chk('bad details refused', r.status === 400);
  r = await A('/admin/users/' + dana.id); t = await r.text();
  chk('user detail page', r.status === 200 && /Dana New/.test(t) && /Records they sent/.test(t) && /Sign out everywhere/.test(t));
  const so = new RegExp(`action="/admin/users/${dana.id}/signout"[^>]*><input type="hidden" name="t" value="([0-9a-f]+)"`).exec(t)[1];
  const v0 = (await db.query(`SELECT token_ver v FROM users WHERE id=${dana.id}`)).rows[0].v;
  r = await A(`/admin/users/${dana.id}/signout`, { method: 'POST', headers: FORM, body: form({ t: so }) });
  chk('sign out everywhere bumps the session version', r.status === 303 && (await db.query(`SELECT token_ver v FROM users WHERE id=${dana.id}`)).rows[0].v === v0 + 1);
  chk('unknown user detail is 404', (await A('/admin/users/99999')).status === 404 && (await A('/admin/users/abc')).status === 404);

  // ---- system ----
  r = await A('/admin/system'); t = await r.text();
  chk('system page loads', r.status === 200 && /Setup/.test(t) && /Key set/.test(t) && /Slack notices/.test(t) && /MB of PDFs/.test(t));
  chk('system page never shows the secrets', !/re_test|secret|correct horse/.test(t));
  const sysPage = t;
  const sysTok = (name) => new RegExp(`action="/admin/system/${name}"[^>]*><input type="hidden" name="t" value="([0-9a-f]+)"`).exec(sysPage)[1];
  r = await A('/admin/system/test-email', { method: 'POST', headers: FORM, body: form({ t: 'bad' }) }); chk('system actions need the token', r.status === 403);
  mails.length = 0;
  r = await A('/admin/system/test-email', { method: 'POST', headers: FORM, body: form({ t: sysTok('test-email') }) });
  chk('test email goes out', r.status === 303 && /ok=1/.test(r.headers.get('location')) && mails.length === 1 && mails[0].to[0] === 'info@bluridgefunding.com');
  slackPosts.length = 0;
  r = await A('/admin/system/test-slack', { method: 'POST', headers: FORM, body: form({ t: sysTok('test-slack') }) });
  chk('test Slack notice goes out', r.status === 303 && /ok=1/.test(r.headers.get('location')) && slackPosts.length === 1);
  mailMode = 'fail';
  r = await A('/admin/system/test-email', { method: 'POST', headers: FORM, body: form({ t: sysTok('test-email') }) });
  chk('a failing email is reported, not hidden', r.status === 303 && /ok=0/.test(r.headers.get('location')));
  t = await (await A(r.headers.get('location'))).text();
  chk('system shows the failure and the reason', /Failed:/.test(t) && /mail provider returned 500/.test(t) && /last failed/.test(t));
  t = await (await A('/admin')).text();
  chk('dashboard calls out failing email', /Email is failing/.test(t));
  mailMode = 'ok';
  r = await A('/admin/system/purge', { method: 'POST', headers: FORM, body: form({ t: sysTok('purge') }) }); chk('purge runs by hand', r.status === 303 && /ok=1/.test(r.headers.get('location')));
  chk('system actions are logged', /system_test-email/.test(await (await A('/admin/audit')).text()));

  // ---- the old record actions still work from the new list ----
  const id = (await db.query(`SELECT id FROM submissions WHERE kind='statement'`)).rows[0].id;
  chk('record PDF still opens', (await A(`/admin/${id}/pdf`)).status === 200);
  t = await (await A(`/admin/${id}/delete`)).text();
  r = await A(`/admin/${id}/delete`, { method: 'POST', headers: FORM, body: form({ t: /name="t" value="([0-9a-f]+)"/.exec(t)[1] }) });
  chk('delete sends you back to the records list', r.status === 303 && r.headers.get('location') === '/admin/records');

  await pdf.closeBrowser(); srv.close(); mock.close(); await db.close();
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
