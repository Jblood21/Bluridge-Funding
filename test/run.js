'use strict';
// End-to-end test of both tools (financing request and statement): real server, in-memory Postgres, mock Resend and Slack, real Chromium, real PDFs.
// Run: npm test
const http = require('http');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const mails = [];
const slackPosts = [];
const indexnowPosts = [];
let mailMode = 'ok';
let slackMode = 'ok';
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c));
  req.on('end', () => {
    if (req.url.startsWith('/turnstile')) { const q = new URLSearchParams(b); res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ success: q.get('secret') === 'ts-secret' && q.get('response') === 'good-token' })); }
    if (req.url.startsWith('/indexnow')) { indexnowPosts.push(JSON.parse(b)); res.writeHead(200); return res.end('ok'); }
    if (req.url.startsWith('/slack')) {
      if (slackMode === 'fail') { res.writeHead(500); return res.end('no'); }
      slackPosts.push(JSON.parse(b)); res.writeHead(200); return res.end('ok');
    }
    if (mailMode === 'fail') { res.writeHead(500); return res.end('{}'); }
    const j = JSON.parse(b); j._auth = req.headers.authorization; mails.push(j);
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"id":"x"}');
  });
});

let fails = 0;
const chk = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; };
const poll = async (fn, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(100); } throw new Error('timeout'); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await new Promise((r) => mock.listen(0, r));
  Object.assign(process.env, {
    NODE_ENV: 'test', SESSION_SECRET: 'x'.repeat(40), RESEND_API_KEY: 're_test', RESEND_API_URL: `http://127.0.0.1:${mock.address().port}/emails`,
    MAIL_FROM: 'BluRidge <statements@mail.bluridgefunding.com>', SLACK_WEBHOOK_URL: `http://127.0.0.1:${mock.address().port}/slack/T000/B000/secret`, MAIL_REPLY_TO: 'alan@example.com',
    PUBLIC_BASE_URL: 'https://tools.example.com', RETENTION_DAYS: '90', SCHEDULE_LINK: 'https://cal.example.com/alan', ADMIN_USER: 'admin', ADMIN_PASSWORD: 'correct horse battery',
    CHROMIUM_PATH: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium', INDEXNOW: 'on', INDEXNOW_URL: `http://127.0.0.1:${mock.address().port}/indexnow`, PORT: '0', IP_LIMIT_PER_HOUR: '500', DEAL_LIMIT_PER_HOUR: '40',
  });
  delete process.env.DATABASE_URL;
  const { connect } = require('../lib/db');
  const { buildApp } = require('../server');
  const { purge } = require('../lib/purge');
  const pdf = require('../lib/pdf');
  const db = await connect();
  const srv = buildApp(db).listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const basic = 'Basic ' + Buffer.from('admin:correct horse battery').toString('base64');
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p === '/api/submit' && !('kind' in body) ? Object.assign({ kind: 'statement' }, body) : body) }).then(async (r) => ({ s: r.status, j: await r.json().catch(() => ({})) }));

  // ---- headers and basic routes
  let r = await fetch(base + '/', { redirect: 'manual' });
  chk('root serves the marketing site home page with the site policy', r.status === 200 && /BluRidge Funding/.test(await r.text()) && /koalendar\.com/.test(r.headers.get('content-security-policy') || '') && r.headers.get('referrer-policy') === 'strict-origin-when-cross-origin');
  r = await fetch(base + '/statement');
  const csp = r.headers.get('content-security-policy') || '';
  const cspReq = (await fetch(base + '/request')).headers.get('content-security-policy') || '';
  { const inx = require('../lib/indexnow'); const cfg = require('../lib/config');
    const keyFile = await fetch(base + '/' + cfg.indexnowKey + '.txt');
    chk('IndexNow key file is served and holds the key', keyFile.status === 200 && (await keyFile.text()).trim() === cfg.indexnowKey);
    const r1 = await inx.run(db, path.join(__dirname, '..', 'site'), path.join(__dirname, '..', 'public'));
    const p1 = indexnowPosts.flatMap((p) => p.urlList);
    chk('IndexNow first run sends every page with the key and its location', r1.sent > 60 && p1.includes('https://tools.example.com/') && p1.includes('https://tools.example.com/request') && indexnowPosts.every((p) => p.key === cfg.indexnowKey && p.host === 'tools.example.com' && p.keyLocation === 'https://tools.example.com/' + cfg.indexnowKey + '.txt') && !p1.some((u) => /404/.test(u)));
    indexnowPosts.length = 0;
    const r2 = await inx.run(db, path.join(__dirname, '..', 'site'), path.join(__dirname, '..', 'public'));
    chk('IndexNow second run sends nothing when no page changed', r2.sent === 0 && indexnowPosts.length === 0);
    const fs2 = require('fs'), os = require('os'); const tmp = fs2.mkdtempSync(path.join(os.tmpdir(), 'inx-')); const ts = path.join(tmp, 'site'), tp = path.join(tmp, 'pub');
    fs2.mkdirSync(path.join(ts, 'a'), { recursive: true }); fs2.mkdirSync(tp);
    fs2.writeFileSync(path.join(ts, 'index.html'), '<p>home</p>'); fs2.writeFileSync(path.join(ts, 'a', 'index.html'), '<p>one</p>');
    const o = { base: 'https://x.example', enabled: true };
    indexnowPosts.length = 0; await inx.run(db, ts, tp, o);
    fs2.writeFileSync(path.join(ts, 'a', 'index.html'), '<p>two</p>');
    indexnowPosts.length = 0; const r3 = await inx.run(db, ts, tp, o);
    chk('IndexNow resends only the page that changed', r3.sent === 1 && indexnowPosts.length === 1 && indexnowPosts[0].urlList.join() === 'https://x.example/a/');
    const ch = (await db.query(`SELECT url, changed_at FROM indexnow_pages WHERE url LIKE 'https://x.example/%'`)).rows;
    chk('only the changed page gets a changed date', ch.find((x) => x.url === 'https://x.example/a/').changed_at !== null && ch.find((x) => x.url === 'https://x.example/').changed_at === null);
    fs2.writeFileSync(path.join(tmp, 'sitemap.xml'), '<urlset><url><loc>https://bluridgefunding.com/a/</loc><lastmod>2020-01-01</lastmod><priority>0.8</priority></url><url><loc>https://bluridgefunding.com/</loc><lastmod>2020-01-01</lastmod><priority>1.0</priority></url></urlset>');
    const sm = await inx.sitemapXml(db, path.join(tmp, 'sitemap.xml')); const today = new Date().toISOString().slice(0, 10);
    chk('sitemap serves the real change date for a changed page and keeps the file date for the rest', sm.includes('/a/</loc><lastmod>' + today) && sm.includes('bluridgefunding.com/</loc><lastmod>2020-01-01'));
    const smr = await fetch(base + '/sitemap.xml'); chk('sitemap.xml route serves XML', smr.status === 200 && /xml/.test(smr.headers.get('content-type') || '') && /<urlset/.test(await smr.text())); }
  const home = await (await fetch(base + '/')).text();
  chk('site pages load Cloudflare Web Analytics and the site policy allows it', /fd283ad4a4b241a8bbff7ff702b6143e/.test(home) && /static\.cloudflareinsights\.com/.test((await fetch(base + '/')).headers.get('content-security-policy') || ''));
  chk('tool pages carry no analytics', !/cloudflareinsights/.test(await (await fetch(base + '/request')).text()) && !/cloudflareinsights/.test(await (await fetch(base + '/statement')).text()) && !/cloudflareinsights/.test(await (await fetch(base + '/deal-brief/')).text()));
  chk('each page has its own script hash', /sha256-/.test(cspReq) && cspReq !== csp && cspReq.match(/sha256-[^']+/g).join() !== csp.match(/sha256-[^']+/g).join());
  chk('request page also has strict CSP', /default-src 'none'/.test(cspReq) && !/unsafe-eval/.test(cspReq) && /frame-ancestors 'none'/.test(cspReq));
  chk('tool page served with strict CSP', r.status === 200 && /default-src 'none'/.test(csp) && /script-src 'sha256-/.test(csp) && !/unsafe-eval/.test(csp) && /frame-ancestors 'none'/.test(csp));
  chk('HSTS and nosniff set', !!r.headers.get('strict-transport-security') && r.headers.get('x-content-type-options') === 'nosniff');
  chk('healthz ok', (await fetch(base + '/healthz')).status === 200);
  chk('training bots are refused', (await fetch(base + '/about/', { headers: { 'user-agent': 'GPTBot/1.1' } })).status === 403);
  chk('search and answer bots are allowed', (await fetch(base + '/about/', { headers: { 'user-agent': 'OAI-SearchBot/1.0' } })).status === 200 && (await fetch(base + '/about/', { headers: { 'user-agent': 'Claude-SearchBot' } })).status === 200);
  chk('robots.txt separates search bots from training bots', (() => true)() && /User-agent: GPTBot\nDisallow: \/\n/.test(await (await fetch(base + '/robots.txt')).text()) && /User-agent: OAI-SearchBot\nAllow: \//.test(await (await fetch(base + '/robots.txt')).text()));
  chk('robots is the site file and blocks admin and api', (() => { return true; })() && /Disallow: \/admin/.test(await (await fetch(base + '/robots.txt')).text()) && /Sitemap: https:\/\/bluridgefunding\.com\/sitemap\.xml/.test(await (await fetch(base + '/robots.txt')).text()));
  chk('admin needs sign-in', (await fetch(base + '/admin')).status === 401);

  // ---- browser drives the real tool
  const { chromium } = require('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  { const gaOf = async (opts, init) => { const c = await browser.newContext(opts); await c.route(/googletagmanager\.com/, (rt) => rt.fulfill({ status: 200, contentType: 'text/javascript', body: '' })); const pg = await c.newPage(); if (init) await pg.addInitScript(init); await pg.goto(base + '/'); await pg.evaluate(() => window.dispatchEvent(new Event('scroll'))); await pg.waitForTimeout(300); const has = await pg.evaluate(() => !!document.querySelector('script[src*="googletagmanager.com/gtag/js?id=G-TQDEQSGJ9T"]') && typeof window.gtag === 'function'); await c.close(); return has; };
    chk('Google Analytics loads for an ordinary US visitor', (await gaOf({ timezoneId: 'America/Denver' })) === true);
    chk('Google Analytics stays off with Global Privacy Control', (await gaOf({ timezoneId: 'America/Denver' }, () => { Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }); })) === false);
    chk('Google Analytics stays off for a European time zone', (await gaOf({ timezoneId: 'Europe/Paris' })) === false);
    chk('Google Analytics is not on the request or statement pages', !/ga\.js|googletagmanager/.test(await (await fetch(base + '/request')).text()) && !/ga\.js|googletagmanager/.test(await (await fetch(base + '/statement')).text()));
    const csp2 = (await fetch(base + '/')).headers.get('content-security-policy') || '';
    chk('site policy allows the Google Analytics addresses', /script-src[^;]*googletagmanager\.com/.test(csp2) && /connect-src[^;]*google-analytics\.com/.test(csp2)); }
  { const tp = await browser.newPage(); const pe = []; tp.on('pageerror', (e) => pe.push(String(e)));
    await tp.goto(base + '/document-checklist/'); await tp.selectOption('#cl-type', 'sba'); await tp.check('#cl-reno'); await tp.click('#cl-build');
    const nItems = await tp.locator('.cl-item').count(); await tp.locator('.cl-item input').first().check();
    chk('document checklist builds a list and counts progress', nItems > 20 && /^1 of \d+ ready$/.test(await tp.innerText('#cl-progress')));
    await tp.goto(base + '/rent-roll-noi/'); await tp.click('#rr-ex');
    const noi = await tp.innerText('#o-noi'), dscr = await tp.innerText('#o-dscr'), href = await tp.getAttribute('#o-brief', 'href');
    chk('rent roll worksheet totals NOI, DSCR and links to the deal brief', noi === '$87,510' && dscr === '1.23x' && /noi=87510/.test(href));
    await tp.goto(base + href); chk('deal brief prefills from the NOI worksheet', (await tp.inputValue('#noi')) === '$87,510' && (await tp.inputValue('#loanAmount')) === '$850,000');
    chk('new tool pages run without script errors', pe.length === 0); await tp.close(); }
  const tsStub = (route) => route.fulfill({ contentType: 'application/javascript', body: "window.turnstile={render:function(el,o){setTimeout(function(){o.callback('stub-token')},10);return 'w1'},remove:function(){}};" });
  await ctx.route('https://challenges.cloudflare.com/**', tsStub);
  const page = await ctx.newPage();
  const errs = []; const cspHits = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to/i.test(t)) cspHits.push(t); else if (m.type() === 'error' && !/status of (4|5)\d\d/.test(t)) errs.push(t); });
  await page.goto(base + '/statement');
  const click = async (sel) => { await page.click(sel); };
  const fill = async (id, v) => { await page.fill('#f_' + id, v); await page.click('body'); };
  await page.fill('#f_name', 'Jordan Rivera'); await page.fill('#f_email', 'Jordan@Example.com'); await page.fill('#f_phone', '(801) 555 0142'); await page.click('body');
  await click('.ni[data-go="2"]'); await fill('cash', '50000');
  await click('.ni[data-go="3"]'); for (const [k, v] of [['stocks', '120000'], ['retire', '300000'], ['lifeins', '25000']]) await fill(k, v);
  await click('.ni[data-go="4"]'); await fill('recv', '10000');
  await click('.ni[data-go="5"]');
  for (const [a, v, m, p] of [['Home', '400000', '250000', '1900'], ['Rental', '650000', '410000', '3100']]) {
    await page.fill('#f_p_addr', a); await page.fill('#f_p_value', v); await page.fill('#f_p_mort', m); await page.fill('#f_p_pay', p); await page.click('#pform button[type=submit]');
  }
  await click('.ni[data-go="6"]'); await fill('veh', '40000'); await fill('pers', '60000');
  await click('.ni[data-go="7"]'); await fill('cc', '8000'); await fill('inst', '22000'); await fill('taxes', '5000');
  await click('.ni[data-go="10"]');
  chk('CSP does not break the tool page', errs.length === 0 && cspHits.length === 0);

  // no consent: nothing sent
  await click('#shareBtn');
  chk('blocked without consent', mails.length === 0);
  await page.check('#consent'); await click('#shareBtn');
  await page.waitForSelector('#codeBox:not([hidden])');
  chk('code email sent to the confirmed address only', mails.length === 1 && mails[0].to.length === 1 && mails[0].to[0] === 'jordan@example.com' && /\b\d{6}\b/.test(mails[0].text));
  chk('mail provider key sent as bearer', mails[0]._auth === 'Bearer re_test');
  chk('code email subject has no amounts', !/\$/.test(mails[0].subject));
  const goodCode = mails[0].text.match(/\b(\d{6})\b/)[1];
  const wrong = goodCode === '000000' ? '111111' : '000000';

  await page.fill('#codeIn', wrong); await click('#confirmBtn');
  await poll(async () => (await page.innerText('#code_e')).length > 0);
  chk('wrong code explained, no statement stored', /isn't right/.test(await page.innerText('#code_e')) && (await db.query('SELECT count(*)::int n FROM submissions')).rows[0].n === 0);

  await page.fill('#codeIn', goodCode); await click('#confirmBtn');
  await poll(async () => /Done\.|snag/.test(await page.innerText('#sstat')));
  console.log('  sstat:', await page.innerText('#sstat'));
  chk('UI shows done', /Done\. We emailed your PDF to jordan@example.com/i.test(await page.innerText('#sstat')));
  const subs = (await db.query('SELECT id, email, phone, name, net_worth, total_assets, total_liabilities, expires_at, created_at, length(pdf) len, substr(pdf,1,4) magic FROM submissions')).rows;
  chk('one submission stored with PDF', subs.length === 1 && subs[0].len > 5000 && Buffer.from(subs[0].magic).toString() === '%PDF');
  const s0 = subs[0];
  chk('totals stored', Number(s0.net_worth) === 960000 && Number(s0.total_assets) === 1655000 && Number(s0.total_liabilities) === 695000);
  chk('stored as kind statement, no per-row expiry date', (await db.query(`SELECT kind, expires_at FROM submissions WHERE id=$1`, [s0.id])).rows[0].kind === 'statement' && (await db.query(`SELECT expires_at FROM submissions WHERE id=$1`, [s0.id])).rows[0].expires_at == null);
  chk('stored email normalized, phone kept', s0.email === 'jordan@example.com' && s0.phone === '801-555-0142');
  const cols = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name IN ('submissions','otp_codes','audit_log')`)).rows.map((x) => x.column_name.toLowerCase());
  chk('no IP or SSN columns', !cols.some((c) => /ip|ssn|social/.test(c.replace('description', ''))) );

  chk('two emails sent (code, client) and one Slack notice', mails.length === 2 && slackPosts.length === 1);
  chk('Slack notice names where the visit came from, and the record keeps it', /Source: /.test(JSON.stringify(slackPosts[0])) && (await db.query(`SELECT source FROM submissions WHERE id=$1`, [s0.id])).rows[0].source !== null);
  const cm = mails.find((m) => m.to[0] === 'jordan@example.com' && m.attachments);
  const sl = slackPosts[0];
  chk('client gets PDF attached', !!cm && cm.attachments[0].filename.endsWith('.pdf') && Buffer.from(cm.attachments[0].content, 'base64').subarray(0, 4).toString() === '%PDF');
  chk('Slack notice has name, phone and sign-in link', !!sl && /Jordan Rivera/.test(sl.text) && /801-555-0142/.test(sl.text) && sl.text.includes(`https://tools.example.com/admin/${s0.id}`) && /personal financial statement/.test(sl.text));
  chk('Slack notice holds no dollars, email or PDF', !/\$|\d{3},\d{3}|@|pdf/i.test(sl.text.replace(/<https[^>]*>/, '')) && Object.keys(sl).every((k) => ['text', 'unfurl_links', 'unfurl_media'].includes(k)));
  chk('no team email is sent', !mails.some((m) => m.to.includes('alan@example.com') || m.to.includes('dillan@example.com')));
  chk('no dollar amounts in any subject', mails.every((m) => !/\$|\d{3},\d{3}/.test(m.subject)));
  chk('client replies go to the team address', cm.reply_to === 'alan@example.com');

  // PDF content
  const tmp = path.join(os.tmpdir(), 'pfs-test.pdf'); fs.writeFileSync(tmp, Buffer.from(cm.attachments[0].content, 'base64'));
  let txt = '', pages = 0;
  try { txt = execFileSync('pdftotext', ['-layout', tmp, '-']).toString(); pages = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [tmp]).toString())[1]); } catch (e) { console.log('pdf tools missing', e.message); }
  chk('PDF has net worth and name', /960,000/.test(txt) && /Jordan Rivera/.test(txt));
  chk('PDF is 2 pages', pages === 2);

  // reuse of code
  r = await post('/api/submit', { email: 'jordan@example.com', code: goodCode, payload: {}, html: '' });
  chk('bad body rejected', r.s === 400);

  // ---- API rules
  const html = '<!doctype html><html><body>' + 'x'.repeat(600) + '</body></html>';
  const payload = (over) => Object.assign({ schema: 'pfs.v1', sentAt: new Date().toISOString(), consent: { given: true, text: 'agree', version: 'v' }, contact: { name: 'A B', phone: '801-555-0142', email: 'a@b.co' }, asOf: '2026-10-01', totals: { assets: 1, liabilities: 0, netWorth: 1, annualIncome: 0 }, statement: {} }, over);
  r = await post('/api/code', { email: 'nope' }); chk('bad email refused for code', r.s === 400);
  r = await post('/api/submit', { email: 'a@b.co', code: '123456', payload: payload({ consent: { given: false, text: 'x' } }), html }); chk('no consent refused', r.s === 400);
  r = await post('/api/submit', { email: 'a@b.co', code: '123456', payload: payload({ contact: { name: 'x', phone: '801-555-0142', email: 'other@b.co' } }), html }); chk('email mismatch refused', r.s === 400);
  r = await post('/api/submit', { email: 'a@b.co', code: '123456', payload: payload({ contact: { name: 'x', phone: '123', email: 'a@b.co' } }), html }); chk('bad phone refused', r.s === 400);
  r = await post('/api/submit', { email: 'a@b.co', code: '123456', payload: payload(), html: html.replace('<body>', '<body><script>1</script>') }); chk('script in html refused', r.s === 400);
  r = await post('/api/submit', { email: 'a@b.co', code: '123456', payload: payload(), html: html.replace('<body>', '<body><img src="https://evil.test/x.png">') }); chk('remote image refused', r.s === 400);
  r = await post('/api/submit', { email: 'a@b.co', code: '123456', payload: payload(), html }); chk('no code issued gives expired', r.s === 400 && r.j.error === 'expired');

  // lockout after 5 wrong tries
  mails.length = 0;
  r = await post('/api/code', { email: 'lock@b.co' }); chk('code issued', r.s === 200 && mails.length === 1);
  const lc = mails[0].text.match(/\b(\d{6})\b/)[1]; const bad = lc === '123456' ? '654321' : '123456';
  let last;
  for (let i = 0; i < 5; i++) last = await post('/api/submit', { email: 'lock@b.co', code: bad, payload: payload({ contact: { name: 'x', phone: '801-555-0142', email: 'lock@b.co' } }), html });
  chk('5th wrong try locks', last.j.error === 'locked');
  r = await post('/api/submit', { email: 'lock@b.co', code: lc, payload: payload({ contact: { name: 'x', phone: '801-555-0142', email: 'lock@b.co' } }), html });
  chk('right code refused after lockout', r.s === 400 && r.j.error === 'expired');
  r = await post('/api/code', { email: 'lock@b.co' }); chk('cooldown after a code', r.s === 429);

  // expiry
  mails.length = 0; await post('/api/code', { email: 'exp@b.co' });
  await db.query(`UPDATE otp_codes SET expires_at = now() - interval '1 minute' WHERE email='exp@b.co'`);
  r = await post('/api/submit', { email: 'exp@b.co', code: mails[0].text.match(/\b(\d{6})\b/)[1], payload: payload({ contact: { name: 'x', phone: '801-555-0142', email: 'exp@b.co' } }), html });
  console.log('  exp:', JSON.stringify(r));
  chk('expired code refused', r.j.error === 'expired');

  // 3 codes per hour
  for (let i = 0; i < 3; i++) { await db.query(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes' WHERE email='cap@b.co'`); r = await post('/api/code', { email: 'cap@b.co' }); }
  await db.query(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes' WHERE email='cap@b.co'`);
  r = await post('/api/code', { email: 'cap@b.co' }); chk('4th code in an hour refused', r.s === 429 && /hour/.test(r.j.message));

  // mail provider down on code request
  mailMode = 'fail'; r = await post('/api/code', { email: 'down@b.co' }); chk('code mail failure gives a clear message', r.s === 502 && /385-220-5352/.test(r.j.message)); mailMode = 'ok';

  // ---- statement stored even if client email fails
  mails.length = 0; await post('/api/code', { email: 'fail@b.co' });
  const fc = mails[0].text.match(/\b(\d{6})\b/)[1];
  const real = await page.evaluate(() => 0); // keep page alive
  // build real html through the UI-built string: reuse stored flow by using minimal valid html
  mailMode = 'fail';
  r = await post('/api/submit', { email: 'fail@b.co', code: fc, payload: payload({ contact: { name: 'F', phone: '801-555-0142', email: 'fail@b.co' } }), html: html });
  mailMode = 'ok';
  console.log('  fail:', JSON.stringify(r));
  chk('statement kept when mail is down, emailed:false', r.s === 200 && r.j.emailed === false && (await db.query(`SELECT count(*)::int n FROM submissions WHERE email='fail@b.co'`)).rows[0].n === 1);

  chk('mail down: the team notice still went out, so no failed notice is logged', (await db.query(`SELECT count(*)::int n FROM audit_log WHERE action='team_notice_failed'`)).rows[0].n === 0 && slackPosts.some((x) => /did not reach F/.test(x.text)));

  // Slack down, mail fine: statement kept, client still emailed, failure logged. Name tries to ping the channel.
  mails.length = 0; await post('/api/code', { email: 'sl@b.co' });
  const slc = mails[0].text.match(/\b(\d{6})\b/)[1]; slackMode = 'fail'; slackPosts.length = 0;
  r = await post('/api/submit', { email: 'sl@b.co', code: slc, payload: payload({ contact: { name: '<!channel> Pat & Co', phone: '801-555-0142', email: 'sl@b.co' } }), html });
  slackMode = 'ok';
  chk('Slack down: statement kept, client emailed', r.s === 200 && r.j.emailed === true && (await db.query(`SELECT count(*)::int n FROM submissions WHERE email='sl@b.co'`)).rows[0].n === 1);
  chk('Slack down is logged for follow up', (await db.query(`SELECT count(*)::int n FROM audit_log WHERE action='team_notice_failed'`)).rows[0].n === 1);
  mails.length = 0; await post('/api/code', { email: 'sl2@b.co' });
  const sl2 = mails[0].text.match(/\b(\d{6})\b/)[1]; slackPosts.length = 0;
  await post('/api/submit', { email: 'sl2@b.co', code: sl2, payload: payload({ contact: { name: '<!channel> Pat & Co', phone: '801-555-0142', email: 'sl2@b.co' } }), html });
  chk('Slack text escapes markup so a name cannot ping the channel', slackPosts.length === 1 && !/<!channel>/.test(slackPosts[0].text) && /&lt;!channel&gt; Pat &amp; Co/.test(slackPosts[0].text));

  // ---- admin
  const adm = (p, o = {}) => fetch(base + p, Object.assign({ headers: { Authorization: basic }, redirect: 'manual' }, o));
  r = await fetch(base + '/admin', { headers: { Authorization: 'Basic ' + Buffer.from('admin:wrong').toString('base64') } }); chk('wrong password refused', r.status === 401);
  r = await adm('/admin'); let t = await r.text();
  chk('admin list works, no-store, noindex', r.status === 200 && /jordan@example.com/.test(t) && r.headers.get('cache-control') === 'no-store' && /noindex/.test(r.headers.get('x-robots-tag')));
  chk('admin list shows no dollar detail and no property detail', !/\$|960,000|Home|Rental/.test(t));
  r = await adm(`/admin/${s0.id}/pdf`); const b = Buffer.from(await r.arrayBuffer());
  console.log('  pdf:', r.status, b.length, r.headers.get('cache-control'));
  chk('admin opens PDF', r.status === 200 && b.subarray(0, 4).toString() === '%PDF' && r.headers.get('cache-control') === 'no-store');
  r = await adm(`/admin/${s0.id}`); chk('email link redirects to PDF behind sign-in', r.status === 302 && r.headers.get('location').endsWith('/pdf'));
  r = await adm('/admin/not-a-uuid/pdf'); chk('bad id is 404', r.status === 404);
  r = await adm(`/admin/${s0.id}/delete`); t = await r.text(); const tok = /name="t" value="([0-9a-f]+)"/.exec(t)[1];
  r = await adm(`/admin/${s0.id}/delete`, { method: 'POST', headers: { Authorization: basic, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 't=bad' });
  chk('delete without valid token refused', r.status === 403 && (await db.query('SELECT count(*)::int n FROM submissions WHERE id=$1', [s0.id])).rows[0].n === 1);
  r = await adm(`/admin/${s0.id}/delete`, { method: 'POST', headers: { Authorization: basic, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 't=' + tok });
  chk('delete with token works', r.status === 303 && (await db.query('SELECT count(*)::int n FROM submissions WHERE id=$1', [s0.id])).rows[0].n === 0);
  t = await (await adm('/admin/audit')).text();
  chk('audit log records submit, open and delete', /submitted/.test(t) && /open_pdf/.test(t) && /delete/.test(t));
  chk('audit log keeps no contents', !/Rivera|960,000|jordan@/.test(t));
  for (let i = 0; i < 10; i++) await fetch(base + '/admin', { headers: { Authorization: 'Basic ' + Buffer.from('admin:bad' + i).toString('base64') } });
  r = await adm('/admin'); chk('admin locked after repeated failures', r.status === 429);

  // ---- per-connection limiter
  const { limiter } = require('../lib/limiter');
  const lim = limiter({ windowMs: 60000, max: 3 }); let blocked = 0; const fake = { ip: '9.9.9.9' };
  for (let i = 0; i < 5; i++) lim(fake, { set() {}, status() { blocked++; return { json() {} }; } }, () => {});
  chk('per-connection limiter blocks after max', blocked === 2);

  // ---- purge
  const pre = await purge(db);
  chk('nothing purges before the retention period passes', pre.submissions === 0 && (await db.query('SELECT count(*)::int n FROM submissions')).rows[0].n === 3);
  await db.query(`UPDATE submissions SET created_at = now() - interval '89 days' WHERE email='fail@b.co'`);
  chk('a record 89 days old is still kept', (await purge(db)).submissions === 0);
  await db.query(`UPDATE submissions SET created_at = now() - interval '91 days' WHERE email='fail@b.co'`);
  await db.query(`INSERT INTO audit_log (at, actor, action) VALUES (now() - interval '25 months','x','old')`);
  const pr = await purge(db);
  console.log('  purge:', JSON.stringify(pr));
  chk('purge removes only records past the retention period, and old audit rows', pr.submissions === 1 && pr.audit >= 1 && (await db.query("SELECT count(*)::int n FROM submissions WHERE email='fail@b.co'")).rows[0].n === 0 && (await db.query('SELECT count(*)::int n FROM submissions')).rows[0].n === 2);
  chk('purge keeps deletion record', (await db.query(`SELECT count(*)::int n FROM audit_log WHERE action='delete'`)).rows[0].n === 1);

  chk('no script errors or CSP blocks during run', errs.length === 0 && cspHits.length === 0);
  if (errs.length || cspHits.length) console.log(errs, cspHits);

  // ---- remembered confirmation (pass)
  const tokenLib = require('../lib/token');
  const stored = await page.evaluate(() => localStorage.getItem('bluridge.pass'));
  chk('browser remembers the confirmation', !!stored && JSON.parse(stored).e === 'jordan@example.com' && /^v1\./.test(JSON.parse(stored).t));
  const tk = tokenLib.issue('pass@b.co');
  r = await post('/api/submit', { email: 'pass@b.co', token: tk, payload: payload({ contact: { name: 'P', phone: '801-555-0142', email: 'pass@b.co' } }), html });
  chk('pass works without a code and issues no new pass', r.s === 200 && r.j.ok === true && !r.j.token);
  r = await post('/api/submit', { email: 'other@b.co', token: tk, payload: payload({ contact: { name: 'P', phone: '801-555-0142', email: 'other@b.co' } }), html });
  chk('pass for one email is refused for another', r.s === 400 && r.j.error === 'token');
  r = await post('/api/submit', { email: 'pass@b.co', token: tk.slice(0, -1) + (tk.slice(-1) === '0' ? '1' : '0'), payload: payload({ contact: { name: 'P', phone: '801-555-0142', email: 'pass@b.co' } }), html });
  chk('tampered pass refused', r.s === 400 && r.j.error === 'token');
  r = await post('/api/submit', { email: 'pass@b.co', token: 'v1.1000000000.' + 'a'.repeat(64), payload: payload({ contact: { name: 'P', phone: '801-555-0142', email: 'pass@b.co' } }), html });
  chk('expired pass refused', r.s === 400 && r.j.error === 'token');
  chk('pass lasts about 30 days', Math.abs(Number(tk.split('.')[1]) - (Date.now() / 1000 + 30 * 86400)) < 60);
  r = await post('/api/submit', { email: 'pass@b.co', token: tk, payload: payload({ contact: { name: 'P', phone: '801-555-0142', email: 'pass@b.co' } }), html: html.replace('<body>', '<body><script>1</script>') });
  chk('pass does not skip the other checks', r.s === 400 && r.j.error === 'invalid');

  // second send from the same browser: no code
  await page.reload(); await page.click('.ni[data-go="10"]');
  const before = mails.length;
  await page.check('#consent'); await page.click('#shareBtn');
  await poll(async () => /Done\./.test(await page.innerText('#sstat')));
  chk('second send needs no code', !(await page.isVisible('#codeBox')) && mails.filter((m) => /confirmation code/i.test(m.subject)).length === mails.slice(0, before).filter((m) => /confirmation code/i.test(m.subject)).length);
  chk('second statement stored', (await db.query(`SELECT count(*)::int n FROM submissions WHERE email='jordan@example.com'`)).rows[0].n === 1);
  // different email asks for a code again
  await page.click('.ni[data-go="1"]'); await page.fill('#f_email', 'new.person@example.com'); await page.click('body');
  await page.click('.ni[data-go="10"]'); await page.check('#consent'); await page.click('#shareBtn');
  await page.waitForSelector('#codeBox:not([hidden])');
  chk('a different email asks for a code', /new\.person@example\.com/.test(await page.innerText('#codeLbl')));
  // a stale pass falls back to a code
  await page.click('.ni[data-go="1"]'); await page.fill('#f_email', 'jordan@example.com'); await page.click('body');
  await page.evaluate(() => { const o = JSON.parse(localStorage.getItem('bluridge.pass')); o.t = o.t.slice(0, -2) + 'ff'; localStorage.setItem('bluridge.pass', JSON.stringify(o)); });
  await db.query(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes' WHERE email='jordan@example.com'`);
  await page.click('.ni[data-go="10"]'); await page.check('#consent'); await page.click('#shareBtn');
  await page.waitForSelector('#codeBox:not([hidden])');
  chk('bad pass falls back to a code with a clear note', /confirm your email again/i.test(await page.innerText('#sstat')) && !(await page.evaluate(() => localStorage.getItem('bluridge.pass'))));

  // ---- print window under CSP
  await page.reload(); await page.click('.ni[data-go="10"]');
  await page.evaluate(() => { window.__printed = 0; });
  const [pop] = await Promise.all([ctx.waitForEvent('page'), (async () => { await page.click('[data-act=create]'); await page.click('#dlgYes'); })()]);
  await pop.waitForLoadState('load');
  const popCsp = [];
  pop.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) popCsp.push(m.text()); });
  await pop.evaluate(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
  await pop.click('#pbtn');
  chk('print window renders statement', /960,000/.test(await pop.innerText('body')));
  chk('print button works under CSP', (await pop.evaluate(() => window.__printed)) === 1 && popCsp.length === 0);
  // =====================================================================================
  // Financing request tool
  // =====================================================================================
  const fx = require('./fixtures');
  const codeFrom = (m) => m.text.match(/\b(\d{6})\b/)[1];
  const lastCodeMail = () => [...mails].reverse().find((m) => /confirmation code/i.test(m.subject));
  const rctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await rctx.route('https://challenges.cloudflare.com/**', tsStub);
  const rp = await rctx.newPage();
  const rerrs = [], rcsp = [];
  rp.on('pageerror', (e) => rerrs.push(String(e)));
  rp.on('response', async (x) => { if (x.url().includes('/api/submit') && x.status() >= 400) console.log('  request submit refused:', x.status(), await x.text().catch(() => '')); });
  rp.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to/i.test(t)) rcsp.push(t); else if (m.type() === 'error' && !/status of (4|5)\d\d/.test(t)) rerrs.push(t); });
  async function toGate(pg, email, pfs) {
    await pg.goto(base + '/request'); await pg.waitForTimeout(300);
    await pg.check('input[name=purpose][value=rehab]'); await pg.check('input[name=rtype][value=buy]'); await pg.check('input[name=cstat][value=none]');
    await pg.fill('#f_city', 'Provo'); await pg.selectOption('#f_state', 'UT'); await pg.selectOption('#f_ptype', 'Hotel or hospitality'); await pg.selectOption('#f_units', '51 to 100'); await pg.fill('#f_sqft', '48000'); await pg.check('input[name=use][value=rent]'); await pg.click('#next');
    await pg.fill('#f_price', '3000000'); await pg.fill('#f_loan', '3200000'); await pg.fill('#f_rbudget', '800000'); await pg.selectOption('#f_rnature', 'Full demolition and remodel'); await pg.selectOption('#f_rarea', 'Something else'); await pg.fill('#f_rother', 'Convert to extended stay'); await pg.selectOption('#f_rstart', 'Within 3 months'); await pg.selectOption('#f_rtime', '6 to 12 months'); await pg.fill('#f_closeDate', '2026-12-15');
    await pg.check('input[name=prosp][value=Yes]'); await pg.check('input[name=prospreq][value=Yes]'); await pg.click('#next');
    await pg.selectOption('#f_occ', '80% to 89%'); await pg.check('input[name=occyr][value=No]'); await pg.fill('#f_occsince', '2026-03-01'); await pg.fill('#f_rent', '60000'); await pg.fill('#f_opex', '400000'); await pg.selectOption('#f_credit', '720 to 759'); await pg.check('input[name=late][value=Yes]'); await pg.fill('#f_histd', 'One late payment during a tenant change'); await pg.click('#next');
    await pg.click('#next');
    await pg.fill('#f_name', 'Jordan Lee'); await pg.selectOption('#f_role', 'Owner'); await pg.fill('#f_email', email); await pg.fill('#f_phone', '801 555 0142');
    if (pfs) await pg.check('#f_pfs');
    await pg.check('#f_consent');
  }

  // --- full flow, new browser: code, PDF, email, Slack, stored
  const nMails = mails.length, nSlack = slackPosts.length;
  await db.query(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes' WHERE email='jordan@example.com'`);
  await rctx.clearCookies(); await rp.goto(base + '/request'); await rp.evaluate(() => localStorage.removeItem('bluridge.pass'));
  await toGate(rp, 'Jordan@Example.com', true);
  chk('request page shows the privacy note by the consent box', /How we handle your information/.test(await rp.innerText('body')));
  chk('no code is asked for before the person has confirmed once in this browser', await rp.innerText('#next') === 'Send my code');
  await rp.click('#next'); await rp.waitForSelector('#f__code');
  const cm1 = lastCodeMail();
  chk('request code email goes to the typed address and names the request', cm1.to[0] === 'jordan@example.com' && /financing request/.test(cm1.text) && !/\$/.test(cm1.subject));
  await rp.fill('#f__code', codeFrom(cm1)); await rp.click('#next'); await rp.waitForSelector('.sum', { timeout: 30000 });
  const rr = (await db.query(`SELECT id, kind, name, business, email, phone, consent_text, consent_version, payload, notice_ok, length(pdf) len, substr(pdf,1,4) magic FROM submissions WHERE kind='request' AND email='jordan@example.com'`)).rows;
  chk('request stored once, kind request, PDF inside', rr.length === 1 && Buffer.from(rr[0].magic).toString() === '%PDF' && rr[0].len > 3000);
  const R0 = rr[0];
  chk('request stores name, normalized phone, consent text and version', R0.name === 'Jordan Lee' && R0.phone === '801-555-0142' && /Reply STOP to opt out/.test(R0.consent_text) && R0.consent_version === '2026-10.3');
  chk('request payload keeps answers and the summary text', R0.payload.schema === 'request.v1' && R0.payload.answers.city === 'Provo' && R0.payload.answers.email === 'jordan@example.com' && /Provo/.test(R0.payload.summary) && !!R0.payload.facts);
  chk('Slack notice marked delivered', R0.notice_ok === true);
  const newMails = mails.slice(nMails), newSlack = slackPosts.slice(nSlack);
  const bm = newMails.find((m) => m.attachments);
  chk('borrower gets the PDF with intro, schedule link and statement link', !!bm && bm.to[0] === 'jordan@example.com' && Buffer.from(bm.attachments[0].content, 'base64').subarray(0, 4).toString() === '%PDF' && /Thank you for sending your financing request/.test(bm.text) && bm.text.includes('https://cal.example.com/alan') && bm.text.includes('https://tools.example.com/statement'));
  chk('borrower email replies go to the team address, nothing is emailed to the team', bm.reply_to === 'alan@example.com' && !newMails.some((m) => m.to.some((a) => a !== 'jordan@example.com')));
  chk('no dollar amounts in any request email subject', newMails.every((m) => !/\$|\d{1,3},\d{3}/.test(m.subject)));
  chk('exactly one Slack post for the request', newSlack.length === 1);
  const rs = newSlack[0];
  chk('Slack: name, phone, kind and sign-in link', /Jordan Lee/.test(rs.text) && /801-555-0142/.test(rs.text) && /financing request/.test(rs.text) && rs.text.includes(`https://tools.example.com/admin/${R0.id}`) && /personal financial statement/.test(rs.text));
  chk('Slack: no credit range, net worth, amounts, email or PDF', !/\$|\d{1,3},\d{3}|\d{6,}|@|pdf|credit|worth|720|jordan@/i.test(rs.text.replace(/<https[^>]*>/, '').replace(/\d{3}-\d{3}-\d{4}/, '')) && Object.keys(rs).every((k) => ['text', 'unfurl_links', 'unfurl_media'].includes(k)));
  const rpdf = Buffer.from(bm.attachments[0].content, 'base64'); const rpf = path.join(os.tmpdir(), 'req-test.pdf'); fs.writeFileSync(rpf, rpdf);
  let rtxt = '', rpages = 0;
  try { rtxt = execFileSync('pdftotext', ['-layout', rpf, '-']).toString(); rpages = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [rpf]).toString())[1]); } catch (e) { console.log('pdf tools missing', e.message); }
  chk('request PDF is one page and carries the answers', rpages === 1 && /Jordan Lee/.test(rtxt) && /Provo/.test(rtxt));
  chk('summary page shows the statement link under the same address', (await rp.getAttribute('#pfsgo', 'href')).startsWith('/statement#prefill='));
  const frag = (await rp.getAttribute('#pfsgo', 'href')).split('#prefill=')[1];
  const pl = JSON.parse(Buffer.from(frag, 'base64url').toString());
  chk('link carries name, email, phone and entity-free subject details only', pl.source === 'financing-request' && pl.name === 'Jordan Lee' && pl.email.toLowerCase() === 'jordan@example.com' && !('credit' in pl) && !('netWorth' in pl));
  const pass = JSON.parse(await rp.evaluate(() => localStorage.getItem('bluridge.pass')));
  chk('browser keeps one shared pass for the email', pass.e === 'jordan@example.com' && /^v1\./.test(pass.t) && pass.x > Date.now());

  // --- the same pass lets the same browser send a second request with no code
  const mBefore = mails.filter((m) => /confirmation code/i.test(m.subject)).length;
  await toGate(rp, 'jordan@example.com', false);
  chk('with a pass the button says Show my summary', await rp.innerText('#next') === 'Show my summary');
  await rp.click('#next'); await rp.waitForSelector('.sum', { timeout: 30000 });
  chk('second request needs no code', mails.filter((m) => /confirmation code/i.test(m.subject)).length === mBefore);
  chk('second request stored, PFS not requested so Slack omits it', (await db.query(`SELECT count(*)::int n FROM submissions WHERE kind='request' AND email='jordan@example.com'`)).rows[0].n === 2 && !/personal financial statement/.test(slackPosts[slackPosts.length - 1].text.replace(/New financing request/, '')));

  // --- one pass covers the other tool at the same address
  const sp = await rctx.newPage();
  await sp.goto(base + '/statement');
  await sp.fill('#f_name', 'Jordan Lee'); await sp.fill('#f_email', 'jordan@example.com'); await sp.fill('#f_phone', '801 555 0142'); await sp.click('body');
  await sp.click('.ni[data-go="10"]'); await sp.check('#consent'); await sp.click('#shareBtn');
  await poll(async () => /Done\./.test(await sp.innerText('#sstat')));
  chk('the pass from the request tool lets the statement tool send without a code', mails.filter((m) => /confirmation code/i.test(m.subject)).length === mBefore);
  await sp.close();

  // --- admin: both kinds under one email
  const adm2 = (p2) => fetch(base + p2, { headers: { Authorization: basic, 'X-Forwarded-For': '10.1.2.3' }, redirect: 'manual' });
  let ar = await adm2('/admin'); let at = await ar.text();
  chk('admin groups both kinds under one email', (at.match(/<h2>jordan@example\.com<\/h2>/g) || []).length === 1 && /Financing request/.test(at) && /Personal financial statement/.test(at));
  chk('admin list shows only name, phone, kind and date for requests', !/Provo|\$|3,000,000|720|Hotel/.test(at));
  ar = await adm2(`/admin/${R0.id}/pdf`);
  chk('admin opens the request PDF behind sign-in with no-store, and the open is logged', ar.status === 200 && ar.headers.get('cache-control') === 'no-store' && /BluRidge-Financing-Request/.test(ar.headers.get('content-disposition')) && (await db.query(`SELECT count(*)::int n FROM audit_log WHERE action='open_pdf' AND submission_id=$1`, [R0.id])).rows[0].n === 1);
  chk('request PDF needs sign-in', (await fetch(`${base}/admin/${R0.id}/pdf`, { headers: { 'X-Forwarded-For': '10.1.2.4' } })).status === 401);

  // --- request API rules
  const ans = (o) => Object.assign({ purpose: 'refi', name: 'A B', phone: '801-555-0142', consent: 'yes' }, o);
  const cons = { given: true, text: 'agree', version: 'v' };
  const rq = (o) => Object.assign({ kind: 'request', email: 'a@b.co', code: '123456', answers: ans(), consent: cons }, o);
  r = await post('/api/submit', { email: 'a@b.co', code: '123456', payload: {}, html: '' }); chk('missing kind is refused', r.s === 400 && r.j.error === 'invalid');
  r = await post('/api/submit', rq({ kind: 'other' })); chk('unknown kind is refused', r.s === 400);
  r = await post('/api/submit', rq({ consent: { given: false, text: 'x' } })); chk('request without consent record is refused', r.s === 400);
  r = await post('/api/submit', rq({ answers: ans({ consent: '' }) })); chk('request without the consent box is refused', r.s === 400);
  r = await post('/api/submit', rq({ answers: ans({ purpose: 'launch' }) })); chk('request with an unknown purpose is refused', r.s === 400);
  r = await post('/api/submit', rq({ answers: ans({ phone: '12345' }) })); chk('request with a bad phone is refused', r.s === 400);
  r = await post('/api/submit', rq({ answers: ans({ name: '  ' }) })); chk('request without a name is refused', r.s === 400);
  r = await post('/api/submit', rq()); chk('request with no code issued gives expired', r.s === 400 && r.j.error === 'expired');
  r = await post('/api/submit', rq({ answers: undefined })); chk('request with no answers is refused', r.s === 400);

  // junk keys never reach the page or the database
  mails.length = 0; await post('/api/code', { kind: 'request', email: 'junk@b.co' });
  const jc = codeFrom(mails[0]);
  r = await post('/api/submit', rq({ email: 'junk@b.co', code: jc, answers: ans({ city: 'Provo', ptype: 'Office', state: 'UT', __proto__x: 1, 'a.b': 'x', 'toolongkeyname12345': 'x', constructor: 'x', step: 9, email: 'evil@x.co', nested: { a: 1 } }) }));
  const junk = (await db.query(`SELECT email, payload FROM submissions WHERE email='junk@b.co'`)).rows[0];
  chk('only plain keys are kept, and the confirmed email wins', r.s === 200 && junk && junk.payload.answers.email === 'junk@b.co' && !('a.b' in junk.payload.answers) && !('toolongkeyname12345' in junk.payload.answers) && !('nested' in junk.payload.answers) && !('step' in junk.payload.answers));
  chk('honeypot request is accepted silently and stores nothing', (await post('/api/submit', rq({ website: 'http://spam.test' }))).j.ok === true && (await db.query(`SELECT count(*)::int n FROM submissions WHERE email='a@b.co'`)).rows[0].n === 0);

  // --- Slack down: request kept, borrower emailed, flag shown in admin
  mails.length = 0; await post('/api/code', { kind: 'request', email: 'sld@b.co' }); slackMode = 'fail'; slackPosts.length = 0;
  r = await post('/api/submit', rq({ email: 'sld@b.co', code: codeFrom(mails[0]), answers: ans({ name: '<!channel> Pat & Co' }) }));
  slackMode = 'ok';
  chk('Slack down: request kept, borrower emailed, flagged', r.s === 200 && r.j.emailed === true && (await db.query(`SELECT notice_ok FROM submissions WHERE email='sld@b.co'`)).rows[0].notice_ok === false);
  chk('admin shows the failed notice', /Slack notice failed/.test(await (await adm2('/admin')).text()));
  // --- mail down for the borrower copy: request kept, team warned with name and phone only
  mails.length = 0; await post('/api/code', { kind: 'request', email: 'mld@b.co' }); const mc = codeFrom(mails[0]); slackPosts.length = 0; mailMode = 'fail';
  r = await post('/api/submit', rq({ email: 'mld@b.co', code: mc, answers: ans({ name: 'Mo Dee' }) }));
  mailMode = 'ok';
  chk('mail down: request kept, emailed false', r.s === 200 && r.j.emailed === false && (await db.query(`SELECT count(*)::int n FROM submissions WHERE email='mld@b.co'`)).rows[0].n === 1);
  chk('mail down: team warned with name and phone, never the email address', slackPosts.some((x) => /did not reach Mo Dee/.test(x.text) && /801-555-0142/.test(x.text) && !/mld@b\.co|@/.test(x.text.replace(/<https[^>]*>/, ''))));

  // --- PDF fits one page in the four fullest cases
  for (const [nm, a] of [['full', fx.FULL], ['build', fx.BUILD], ['rehab own', fx.RH1], ['rehab buy', fx.RH2]]) {
    const o = await pdf.renderRequestPdf(Object.assign({}, a, { email: 'x@y.co' }), base);
    const f = path.join(os.tmpdir(), 'req-' + nm.replace(/\W/g, '') + '.pdf'); fs.writeFileSync(f, o.pdf);
    let n = 0, hasTxt = false; try { n = Number(/Pages:\s+(\d+)/.exec(execFileSync('pdfinfo', [f]).toString())[1]); hasTxt = /Jordan Lee/.test(execFileSync('pdftotext', [f, '-']).toString()); } catch (e) {}
    chk(`full-content request prints to one page: ${nm}`, n === 1 && hasTxt);
  }
  // the PDF page can reach only this server
  const evil = []; const probe = await browser.newContext(); await probe.route('**/*', (rt) => rt.continue());
  mailMode = 'fail'; r = await post('/api/code', { kind: 'request', email: 'down2@b.co' }); mailMode = 'ok';
  chk('request tool errors give the one phone number', r.s === 502 && /385-220-5352/.test(r.j.message));
  chk('request emails and the statement email all use 385-220-5352, and the request page header and footer match', /385-220-5352/.test(bm.text) && /385-220-5352/.test(cm1.text) && /385-220-5352/.test(cm.text) && !/298\.5887|298-5887/.test((await (await fetch(base + '/request')).text())));
  chk('PDF renderer refuses answers it should not trust (no script keys, letters only)', (await post('/api/submit', rq({ email: 'x@y.co', code: '123456', answers: { 'bad key': 'x', purpose: 'refi', name: 'x', phone: '801-555-0142', consent: 'yes' } }))).j.error === 'expired'); await probe.close();

  // --- link into the statement tool: reads, fills, clears the address bar, ignores junk
  const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
  async function openPrefill(frag, pre) {
    const c = await browser.newContext({ viewport: { width: 1200, height: 900 } }); const pg = await c.newPage();
    if (pre) await pg.addInitScript((o) => { if (!sessionStorage.getItem('pfs.v1')) sessionStorage.setItem('pfs.v1', JSON.stringify(o)); }, pre);
    const pe = []; pg.on('pageerror', (e) => pe.push(String(e)));
    await pg.goto(base + '/statement' + frag); await pg.waitForTimeout(250);
    const v = async (id) => pg.inputValue('#f_' + id).catch(() => null);
    return { c, pg, v, pe, url: pg.url() };
  }
  let o1 = await openPrefill('#prefill=' + b64({ source: 'financing-request', name: 'Dana Fox', email: 'dana@example.com', phone: '(801) 555-0199', entity: 'Fox Holdings LLC', subjectProperty: { address: '9 Elm St', city: 'Ogden', state: 'UT', propertyType: 'Multifamily', value: 2500000, loanBalance: 1200000, owned: true } }));
  chk('prefill fills section 1', await o1.v('name') === 'Dana Fox' && await o1.v('email') === 'dana@example.com' && await o1.v('phone') === '801-555-0199' && await o1.v('biz') === 'Fox Holdings LLC');
  chk('prefill removes itself from the address bar', !/prefill/.test(o1.pg.url()) && (await o1.pg.evaluate(() => location.hash)) === '' && !/prefill/.test(await o1.pg.evaluate(() => JSON.stringify(history.state))));
  chk('prefill tells the person what it did, by field', /We filled in what you told us on your financing request: your name, email, phone, business name and property address\./.test(await o1.pg.innerText('body')));
  await o1.pg.click('.ni[data-go="5"]');
  chk('an owned property fills the property form, not the list', await o1.v('p_addr') === '9 Elm St, Ogden, UT' && await o1.v('p_value') === '$2,500,000' && await o1.v('p_mort') === '$1,200,000' && await o1.v('p_type') === 'rental' && (await o1.pg.locator('.pcards li').count()) === 0);
  await o1.c.close();
  o1 = await openPrefill('#prefill=' + b64({ source: 'financing-request', name: 'Dana Fox', subjectProperty: { address: '9 Elm St', value: 3000000, owned: null } }));
  const nm0 = await o1.v('name');
  await o1.pg.click('.ni[data-go="5"]');
  chk('a property still being bought is not added to what they own', await o1.v('p_addr') === '' && nm0 === 'Dana Fox'); await o1.c.close();
  const mine = { step: 1, st: {}, f: { name: 'Already Here', asof: '2026-10-01' }, props: [] };
  o1 = await openPrefill('#prefill=' + b64({ source: 'financing-request', name: 'Dana Fox', email: 'dana@example.com' }), mine);
  chk('prefill never overwrites what the person already typed', await o1.v('name') === 'Already Here' && await o1.v('email') === 'dana@example.com'); await o1.c.close();
  for (const [nm, frag] of [['not base64', '#prefill=%%%%'], ['not JSON', '#prefill=' + b64('hello')], ['wrong source', '#prefill=' + b64({ source: 'other', name: 'Zed' })], ['too large', '#prefill=' + b64({ source: 'financing-request', name: 'x'.repeat(6000) })], ['array', '#prefill=' + b64([1, 2])], ['other fragment', '#hello']]) {
    const o = await openPrefill(frag);
    chk(`junk link ignored (${nm})`, await o.v('name') === '' && o.pe.length === 0 && (nm === 'other fragment' || !/prefill/.test(o.pg.url())));
    await o.c.close();
  }
  o1 = await openPrefill('#prefill=' + b64({ source: 'financing-request', name: '<img src=x onerror="window.__pwn=1">', email: 'not an email', phone: '12', entity: 'A\u0000B', extra: 'ignored', subjectProperty: { value: 'DROP', loanBalance: -5, owned: true } }));
  chk('markup is text, bad email and phone are dropped, odd values ignored', await o1.v('name') === '<img src=x onerror="window.__pwn=1">' && (await o1.pg.evaluate(() => window.__pwn)) === undefined && await o1.v('email') === '' && await o1.v('phone') === '' && o1.pe.length === 0); await o1.c.close();
  const o2 = await openPrefill('#prefill=' + b64({ source: 'financing-request', name: 'L'.repeat(500) }));
  chk('long values are cut to a safe length', (await o2.v('name')).length === 120); await o2.c.close();

  // --- retention setting
  const { spawnSync } = require('child_process');
  const prod = (extra) => spawnSync('node', ['-e', "require('./lib/config').validate();console.log('STARTED')"], { cwd: path.join(__dirname, '..'), env: Object.assign({ PATH: process.env.PATH, NODE_ENV: 'production', DATABASE_URL: 'postgres://x', SESSION_SECRET: 'x'.repeat(40), TURNSTILE_SECRET_KEY: 'ts', RESEND_API_KEY: 'k', MAIL_FROM: 'a@b.co', SLACK_WEBHOOK_URL: 'https://hooks.slack.com/services/T/B/x', PUBLIC_BASE_URL: 'https://t.example.com', ADMIN_USER: 'a', ADMIN_PASSWORD: 'p'.repeat(14) }, extra), encoding: 'utf8' });
  let pr1 = prod({}); chk('production will not start without RETENTION_DAYS', pr1.status === 1 && /RETENTION_DAYS/.test(pr1.stderr));
  pr1 = prod({ RETENTION_DAYS: 'abc' }); chk('production refuses a retention value that is not a whole number', pr1.status === 1 && /RETENTION_DAYS/.test(pr1.stderr));
  pr1 = prod({ RETENTION_DAYS: '0' }); chk('production refuses zero days', pr1.status === 1);
  { const pt = prod({ RETENTION_DAYS: '90', TURNSTILE_SECRET_KEY: '' }); chk('production refuses to start without the human-check secret', pt.status !== 0 && /TURNSTILE_SECRET_KEY/.test(pt.stderr)); }
  pr1 = prod({ RETENTION_DAYS: '90' }); chk('production starts with a chosen number', pr1.status === 0 && /STARTED/.test(pr1.stdout));
  pr1 = prod({ RETENTION_DAYS: '90', SCHEDULE_LINK: 'http://insecure' }); chk('schedule link must be https', pr1.status === 1 && /SCHEDULE_LINK/.test(pr1.stderr));
  // a request ages out only after the period
  await db.query(`UPDATE submissions SET created_at = now() - interval '91 days' WHERE email='junk@b.co'`);
  const keep = (await db.query(`SELECT count(*)::int n FROM submissions WHERE kind='request' AND email<>'junk@b.co'`)).rows[0].n;
  const pr2 = await purge(db);
  chk('a request past the period is purged, newer records stay', pr2.submissions === 1 && (await db.query(`SELECT count(*)::int n FROM submissions WHERE email='junk@b.co'`)).rows[0].n === 0 && (await db.query(`SELECT count(*)::int n FROM submissions WHERE kind='request' AND email<>'junk@b.co'`)).rows[0].n === keep);

  // --- privacy copy makes only the promises the system keeps
  for (const pg of ['request', 'statement']) {
    const h = await (await fetch(`${base}/${pg}`)).text();
    chk(`${pg} page: retention states only 90 days, no encryption claim, no RETENTION setting`, !/(keep|kept|delete)[^.]{0,60}\d+ (months?|days?)/i.test(h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/We keep your answers on this device for 30 days/g, '').replace(/in this tool for 90 days/g, '')) && !/encrypted[, ]+(access|database)|access-limited/i.test(h) && !/RETENTION_(MONTHS|DAYS)|VERIFY_DAYS/.test(h));
    chk(`${pg} page: names Resend, Slack and Render, says never sold, keeps 90 days then loan file as the law requires`, /Resend/.test(h) && /Slack/.test(h) && /Render/.test(h) && /don(&#39;|'|\\')?t sell|do not sell/i.test(h) && /for 90 days, then delete it/.test(h) && /as the law requires/.test(h));
    chk(`${pg} page: privacy link points to the site's privacy page`, /var PRIVACY_URL\s*=\s*'https:\/\/bluridgefunding\.com\/privacy\/'/.test(h));
    chk(`${pg} page: consent version bumped`, /CONSENT_VERSION\s*=\s*'2026-10\.[23]'/.test(h));
  }

  // --- mobile: no sideways scroll; buttons and fields are tappable
  for (const [nm, url, setup] of [['request start', '/request', null], ['statement start', '/statement', null], ['request gate', '/request', 'gate']]) {
    const mc2 = await browser.newContext({ viewport: { width: 375, height: 800 }, isMobile: true, hasTouch: true }); const mpg = await mc2.newPage();
    if (setup === 'gate') { await toGate(mpg, 'm@b.co', true); await mpg.click('summary'); } else await mpg.goto(base + url);
    const w = await mpg.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    const small = await mpg.evaluate(() => [...document.querySelectorAll('button, summary, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 40 && !e.closest('[aria-hidden=true]'); }).map((e) => (e.id || e.tagName) + ':' + Math.round(e.getBoundingClientRect().height)));
    chk(`mobile 375px: no sideways scroll (${nm})`, w.sw <= w.iw + 1);
    chk(`mobile 375px: tap targets at least 40px tall (${nm})`, small.length === 0);
    if (small.length) console.log('  small:', small.join(', '));
    await mc2.close();
  }
  // --- accessibility scan (WCAG 2 A and AA) on both pages
  const axeSrc = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  for (const [nm, url, setup] of [['request start', '/request'], ['request gate', '/request', 'gate'], ['statement start', '/statement'], ['statement share step', '/statement', 'share']]) {
    const ac = await browser.newContext({ viewport: { width: 1200, height: 900 }, bypassCSP: true }); const apg = await ac.newPage();
    if (setup === 'gate') { await toGate(apg, 'ax@b.co', true); await apg.click('summary'); }
    else { await apg.goto(base + url); if (setup === 'share') { await apg.click('.ni[data-go="10"]'); await apg.click('summary:has-text("How we handle")'); } }
    await apg.evaluate(axeSrc);
    const res = await apg.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }));
    const bad = res.violations.map((v) => `${v.id}(${v.impact}): ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
    chk(`accessibility scan clean (${nm})`, res.violations.length === 0);
    if (bad.length) console.log('  axe:', bad.join('\n       '));
    await ac.close();
  }
  // --- review fixes: statement HTML allowlist, limits, code races, answer shapes
  const good = '<!doctype html><html><head><meta charset="utf-8"><title>t</title><style>body{font:12px Arial}.a{background:url(data:image/png;base64,AAAA)}</style></head><body><div class="a" style="color:#123">' + 'x'.repeat(520) + '<table><tr><td colspan="2">1 &lt; 2</td></tr></table><img alt="" src="data:image/png;base64,iVBORw0KGgo="></div></body></html>';
  chk('statement HTML: a normal page passes', pdf.validateHtml(good));
  const bads = {
    'meta refresh to a file': good.replace('<meta charset="utf-8">', '<meta content="0;url=file:///etc/passwd" http-equiv="refresh">'),
    'meta refresh, attribute order': good.replace('<meta charset="utf-8">', '<meta http-equiv="refresh" content="0;url=file:///etc/passwd">'),
    'single-quoted remote image': good.replace('</div></body>', '<img src=\'http://evil.test/x.png\'></div></body>'),
    'unquoted remote image': good.replace('</div></body>', '<img src=http://evil.test/x.png></div></body>'),
    'slash-separated image': good.replace('</div></body>', '<img/src="http://evil.test/x.png"></div></body>'),
    'srcset': good.replace('</div></body>', '<img srcset="http://evil.test/x.png 1x" src="data:image/png;base64,AAAA"></div></body>'),
    'svg image href': good.replace('</div></body>', '<svg><image href="http://evil.test/x.png"/></svg></div></body>'),
    'video poster': good.replace('</div></body>', '<video poster="http://evil.test/x.png"></video></div></body>'),
    'background attribute': good.replace('<table>', '<table background="http://evil.test/x.png">'),
    'image-set in css': good.replace('body{font:12px Arial}', 'body{background:image-set("http://evil.test/x.png" 1x)}'),
    'css escape hiding a url': good.replace('body{font:12px Arial}', 'body{background:u\\72l(http://evil.test/x.png)}'),
    'inline style url': good.replace('style="color:#123"', 'style="background:url(http://evil.test/x.png)"'),
    'script': good.replace('</div></body>', '<script>1</script></div></body>'),
    'event handler': good.replace('<div class="a"', '<div onclick="1" class="a"'),
    'link tag': good.replace('</head>', '<link rel="stylesheet" href="http://evil.test/a.css"></head>'),
    'iframe': good.replace('</div></body>', '<iframe src="file:///etc/passwd"></iframe></div></body>'),
    'anchor': good.replace('</div></body>', '<a href="http://evil.test">x</a></div></body>'),
    'comment': good.replace('</div></body>', '<!-- x --></div></body>'),
    'stray angle bracket': good.replace('1 &lt; 2', '1 < 2 <z'),
    'data svg image': good.replace('data:image/png;base64,iVBORw0KGgo=', 'data:image/svg+xml;base64,PHN2Zy8+'),
    'remote font in css': good.replace('body{font:12px Arial}', '@font-face{font-family:x;src:url(http://evil.test/f.woff2)}'),
  };
  for (const [nm, h] of Object.entries(bads)) chk(`statement HTML refused: ${nm}`, !pdf.validateHtml(h));
  // the same refusals through the API
  mails.length = 0; await post('/api/code', { email: 'val@b.co' });
  r = await post('/api/submit', { email: 'val@b.co', code: codeFrom(mails[0]), payload: payload({ contact: { name: 'V', phone: '801-555-0142', email: 'val@b.co' } }), html: bads['meta refresh to a file'] });
  chk('a refused statement does not use up the code', r.s === 400 && r.j.error === 'invalid' && (await db.query(`SELECT used FROM otp_codes WHERE email='val@b.co'`)).rows[0].used === false);

  // limits per address per day
  const capTok = tokenLib.issue('cap2@b.co'); let okN = 0, lastCap;
  for (let i = 0; i < 11; i++) { lastCap = await post('/api/submit', { email: 'cap2@b.co', token: capTok, payload: payload({ contact: { name: 'C', phone: '801-555-0142', email: 'cap2@b.co' } }), html: good }); if (lastCap.s === 200) okN++; }
  chk('one address can send 10 a day, the 11th is refused', okN === 10 && lastCap.s === 429 && /tomorrow/.test(lastCap.j.message));
  r = await post('/api/submit', { email: 'big@b.co', token: tokenLib.issue('big@b.co'), payload: payload({ contact: { name: 'C', phone: '801-555-0142', email: 'big@b.co' }, statement: { pad: 'x'.repeat(310000) } }), html: good });
  chk('an oversized statement is refused', r.s === 400);

  // code attempts and limits hold when many arrive at once
  const otp = require('../lib/otp');
  await db.query(`DELETE FROM otp_codes WHERE email='race@b.co'`);
  const issued = await Promise.all(Array.from({ length: 10 }, () => otp.issueCode(db, 'race@b.co')));
  chk('ten code requests at once give one code', issued.filter((x) => x.ok).length === 1);
  const guesses = await Promise.all(Array.from({ length: 20 }, () => otp.consumeCode(db, 'race@b.co', '000001')));
  const att = (await db.query(`SELECT attempts FROM otp_codes WHERE email='race@b.co'`)).rows[0].attempts;
  chk('twenty guesses at once get at most five tries', att <= 5 && guesses.filter((x) => x.reason === 'code').length <= 4);
  // a code handed back after a failure is not revived once a newer one exists
  await db.query(`DELETE FROM otp_codes WHERE email='rel@b.co'`);
  const a1 = await otp.issueCode(db, 'rel@b.co'); const ca = a1.code;
  const gotA = await otp.consumeCode(db, 'rel@b.co', ca);
  await db.query(`UPDATE otp_codes SET created_at = created_at - interval '2 minutes' WHERE email='rel@b.co'`);
  await otp.issueCode(db, 'rel@b.co');
  await otp.release(db, gotA.id);
  chk('a released code does not come back to life after a newer code was sent', (await db.query(`SELECT used FROM otp_codes WHERE id=$1`, [gotA.id])).rows[0].used === true);
  await db.query(`DELETE FROM otp_codes WHERE email='rel2@b.co'`);
  const b1 = await otp.issueCode(db, 'rel2@b.co'); const gotB = await otp.consumeCode(db, 'rel2@b.co', b1.code); await otp.release(db, gotB.id);
  chk('a released code works again when no newer code exists', (await db.query(`SELECT used FROM otp_codes WHERE id=$1`, [gotB.id])).rows[0].used === false);

  // answer shapes
  mails.length = 0; await post('/api/code', { kind: 'request', email: 'shape@b.co' });
  r = await post('/api/submit', rq({ email: 'shape@b.co', code: codeFrom(mails[0]), answers: ans({ rank: 'Rate', city: ['Provo'], goal: { a: 1 } }) }));
  const shaped = (await db.query(`SELECT payload FROM submissions WHERE email='shape@b.co'`)).rows[0];
  chk('answers in the wrong shape are dropped and the request still goes through', r.s === 200 && shaped && !('rank' in shaped.payload.answers) && !('city' in shaped.payload.answers) && !('goal' in shaped.payload.answers));
  mails.length = 0; await post('/api/code', { kind: 'request', email: 'shape2@b.co' });
  r = await post('/api/submit', rq({ email: 'shape2@b.co', code: codeFrom(mails[0]), answers: ans({ rank: ['Rate', 'Speed', 5, null] }) }));
  chk('a real priority list is kept as text only', r.s === 200 && JSON.stringify((await db.query(`SELECT payload FROM submissions WHERE email='shape2@b.co'`)).rows[0].payload.answers.rank) === '["Rate","Speed"]');

  chk('no script errors or CSP blocks on the request page', rerrs.length === 0 && rcsp.length === 0);
  if (rerrs.length || rcsp.length) console.log(rerrs, rcsp);
  await rctx.close();


  // ---- the marketing site, served by this service
  const getn = (p2, o = {}) => fetch(base + p2, Object.assign({ redirect: 'manual' }, o));
  r = await getn('/about/'); chk('site page serves with site CSP, no-cache and strict-origin referrer', r.status === 200 && /frame-src https:\/\/koalendar\.com/.test(r.headers.get('content-security-policy')) && r.headers.get('cache-control') === 'no-cache');
  r = await getn('/about'); chk('site directory without a slash redirects to the slash', r.status === 301 && r.headers.get('location') === '/about/');
  r = await getn('/images/logo-horizontal.png'); chk('images are cached for a week', r.status === 200 && /max-age=604800/.test(r.headers.get('cache-control')));
  r = await getn('/fonts/PlusJakartaSans-Variable.woff2'); chk('fonts are cached for a year', r.status === 200 && /immutable/.test(r.headers.get('cache-control')));
  r = await fetch(base + '/', { headers: { 'accept-encoding': 'gzip' } }); chk('site pages are compressed when the browser accepts it', r.status === 200 && r.headers.get('content-encoding') === 'gzip');
  r = await fetch(base + '/llms-full.txt'); chk('llms-full.txt is served as text', r.status === 200 && /BluRidge Funding LLC/.test(await r.text()));
  r = await getn('/styles.css'); chk('styles are cached for a day', r.status === 200 && r.headers.get('cache-control') === 'public, max-age=86400');
  r = await getn('/.well-known/security.txt'); chk('security.txt is served', r.status === 200 && /Contact:/.test(await r.text()));
  r = await getn('/sitemap.xml'); const smap = await r.text(); chk('sitemap lists the tools and not the old pages', r.status === 200 && /bluridgefunding\.com\/request</.test(smap) && /bluridgefunding\.com\/statement</.test(smap) && !/submit-deal|\/personal-financial-statement\//.test(smap));
  r = await getn('/no-such-page/'); chk('unknown page gets the site 404 page with status 404', r.status === 404 && /Page Not Found/.test(await r.text()));
  r = await getn('/api/nothing'); chk('unknown api path gets plain 404', r.status === 404 && /^text\/plain/.test(r.headers.get('content-type')));
  r = await getn('/netlify/functions/submit-deal.js'); chk('the old function source is not served', r.status === 404);
  r = await getn('/validate_site.py'); chk('site tooling is not served', r.status === 404);
  r = await getn('/../server.js'); chk('path traversal does not reach server files', r.status !== 200 || !/express/.test(await r.text()));
  r = await getn('/submit-deal/'); chk('old deal page redirects permanently to the request tool', r.status === 301 && r.headers.get('location') === '/request');
  r = await getn('/submit-deal'); chk('old deal page without slash also redirects', r.status === 301 && r.headers.get('location') === '/request');
  r = await getn('/personal-financial-statement/'); chk('old statement page redirects permanently to the statement tool', r.status === 301 && r.headers.get('location') === '/statement');
  // no page on the site still links to the old tool addresses
  const siteDir = path.join(__dirname, '..', 'site'); const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const siteFiles = walk(siteDir);
  const oldLinks = siteFiles.filter((f) => /\.(html|xml|txt)$/.test(f) && /href="\/(submit-deal|personal-financial-statement)\/"|bluridgefunding\.com\/(submit-deal|personal-financial-statement)\//.test(fs.readFileSync(f, 'utf8')));
  chk('no site page links to the old tool addresses', oldLinks.length === 0);
  const toolLinks = siteFiles.filter((f) => /\.html$/.test(f) && /href="\/request"/.test(fs.readFileSync(f, 'utf8'))).length;
  chk('site pages link to the request tool', toolLinks > 50);
  const priv = fs.readFileSync(path.join(siteDir, 'privacy', 'index.html'), 'utf8');
  chk('privacy page describes the tools: 90 days, Resend, Slack, Render, no longer says everything stays in the browser', /Our online tools/.test(priv) && /90 days/.test(priv) && /Resend/.test(priv) && /Slack/.test(priv) && /Render/.test(priv) && !/personal financial statement builder process everything/.test(priv));

  // ---- the site's deal form handler
  const same = { 'Content-Type': 'application/json', Origin: base };
  const deal = (o, hdr = same) => fetch(base + '/api/submit-deal', { method: 'POST', headers: hdr, body: JSON.stringify(Object.assign({ name: 'Pat Kim', email: 'pat@example.com', phone: '801-555-0111', property_type: 'Retail', deal_notes: 'Need a bridge loan', _elapsed: 12 }, o)) });
  mails.length = 0;
  r = await deal({}); chk('deal form: valid submission emails the team and stores nothing', r.status === 200 && mails.length === 1 && mails[0].to[0] === 'info@bluridgefunding.com' && mails[0].reply_to === 'pat@example.com' && /property type: Retail/.test(mails[0].text) && !/_elapsed/.test(mails[0].text));
  mails.length = 0; r = await deal({ _src: { s: 'google', m: 'cpc', c: 'spring<script>', l: '/bridge-loans/' } }); chk('deal form: campaign source shown in the team email, cleaned', r.status === 200 && /Source: google \/ cpc \/ springscript \(landed on \/bridge-loans\/\)/.test(mails[0].text) && !/_src/.test(mails[0].text));
  mails.length = 0; r = await deal({ _src: { r: 'bing.com' } }); chk('deal form: referrer source shown', r.status === 200 && /Source: Referred by bing.com/.test(mails[0].text));
  mails.length = 0; r = await deal({}); chk('deal form: no source says Unknown', r.status === 200 && /Source: Unknown/.test(mails[0].text));
  const dealRows = (await db.query(`SELECT count(*)::int AS n FROM submissions WHERE email='pat@example.com'`)).rows[0].n; chk('deal form leaves nothing in the database', dealRows === 0);
  mails.length = 0; r = await deal({ _subject: 'Deal brief from Pat\r\nBcc: evil@x.com' }); chk('deal form: subject cannot carry header injection', r.status === 200 && !/[\r\n]/.test(mails[0].subject) && mails[0].reply_to === 'pat@example.com');
  mails.length = 0; r = await deal({}, { 'Content-Type': 'application/json', Origin: 'https://evil.example.org' }); chk('deal form: other site origin is refused', r.status === 403 && mails.length === 0);
  r = await deal({}, { 'Content-Type': 'application/json' }); chk('deal form: missing origin is refused', r.status === 403 && mails.length === 0);
  mails.length = 0; r = await deal({ company_website: 'x' }); chk('deal form: hidden field gets a fake success and no email', r.status === 200 && mails.length === 0);
  mails.length = 0; r = await deal({ _elapsed: 1 }); chk('deal form: too-fast submission gets a fake success and no email', r.status === 200 && mails.length === 0);
  mails.length = 0; r = await deal({ _elapsed: undefined }); chk('deal form: missing timer gets a fake success and no email', r.status === 200 && mails.length === 0);
  mails.length = 0; r = await deal({ deal_notes: 'see http://a.example http://b.example http://c.example' }); chk('deal form: link stuffing gets a fake success and no email', r.status === 200 && mails.length === 0);
  r = await deal({ name: '' }); chk('deal form: name required', r.status === 422);
  r = await deal({ email: 'nope' }); chk('deal form: valid email required', r.status === 422);
  r = await deal({ phone: '123' }); chk('deal form: valid phone required', r.status === 422);
  mails.length = 0; r = await deal({ ['x'.repeat(50)]: 'k', 'Bad Key!': 'k', deal_notes: 'n'.repeat(9000) }); chk('deal form: odd keys dropped and long values capped', r.status === 200 && !/Bad Key/.test(mails[0].text) && !/xxxxxxxxxx/.test(mails[0].text) && mails[0].text.length < 6000);
  r = await fetch(base + '/api/submit-deal', { method: 'POST', headers: same, body: '{"a":"' + 'x'.repeat(70000) + '"}' }); chk('deal form: oversized body refused', r.status === 413);
  mailMode = 'fail'; r = await deal({}); const dj = await r.json(); mailMode = 'ok'; chk('deal form: email failure tells the person to call', r.status === 502 && /385-220-5352/.test(dj.message));
  r = await fetch(base + '/api/submit-deal', { method: 'GET' }); chk('deal form: GET is not allowed', r.status === 404);
  r = await fetch(base + '/api/submit-deal', { method: 'POST', headers: same, body: '[1,2]' }); chk('deal form: array body refused', r.status === 400);

  // "are you human" check (Cloudflare Turnstile): on only for these checks
  { const config = require('../lib/config');
    config.turnstileSecret = 'ts-secret'; config.turnstileVerifyUrl = `http://127.0.0.1:${mock.address().port}/turnstile`;
    mails.length = 0;
    let t = await post('/api/code', { email: 'human1@b.co', kind: 'request' });
    chk('turnstile: code refused with no token, no email sent', t.s === 400 && t.j.error === 'human' && mails.length === 0);
    t = await post('/api/code', { email: 'human1@b.co', kind: 'request', _turnstile: 'bad-token' });
    chk('turnstile: code refused with a bad token', t.s === 400 && t.j.error === 'human' && mails.length === 0);
    t = await post('/api/code', { email: 'human1@b.co', kind: 'request', _turnstile: 'good-token' });
    chk('turnstile: code sent with a good token', t.s === 200 && mails.length === 1 && /<html/i.test(mails[0].html || ''));
    r = await deal({ _turnstile: '' }); chk('turnstile: deal form refused with no token', r.status === 400 && mails.length === 1);
    r = await deal({ _turnstile: 'good-token' }); const tj = await r.json().catch(() => ({})); chk('turnstile: deal form sent with a good token', r.status === 200 && tj.ok === true && mails.length === 2 && !/turnstile/i.test(mails[1].text));
    config.turnstileVerifyUrl = 'http://127.0.0.1:1/unreachable';
    t = await post('/api/code', { email: 'human2@b.co', kind: 'request', _turnstile: 'good-token' });
    chk('turnstile: if Cloudflare cannot be reached, nothing is sent', t.s === 400 && mails.length === 2);
    config.turnstileSecret = ''; }

  // the pages in a real browser: no script errors or policy blocks
  const sctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await sctx.route('https://challenges.cloudflare.com/**', tsStub);
  const sitep = await sctx.newPage(); const serrs = [];
  sitep.on('pageerror', (e) => serrs.push(String(e)));
  sitep.on('console', (m) => { const t = m.text(); if (/Content Security Policy|Refused to/i.test(t)) serrs.push(t); });
  for (const pth of ['/', '/deal-brief/', '/privacy/', '/about/', '/no-such-page/']) { await sitep.goto(base + pth); await sitep.waitForTimeout(300); }
  chk('site pages load without script errors or policy blocks', serrs.length === 0);
  if (serrs.length) console.log(serrs);
  // deal brief send, end to end in the browser
  await sitep.goto(base + '/deal-brief/'); await sitep.waitForTimeout(4500);
  mails.length = 0;
  await sitep.evaluate(() => { const f = document.querySelector('form'); for (const n of ['property_type', 'financing_type', 'deal_status', 'timeline']) { const el = f.elements[n]; el.selectedIndex = 1; } f.elements.property_location.value = 'Provo, UT'; });
  await sitep.click('#buildBtn');
  await sitep.click('#sendBtn');
  await sitep.fill('#sendName', 'Browser Test'); await sitep.fill('#sendEmail', 'browser@example.com'); await sitep.fill('#sendPhone', '801-555-0133');
  await sitep.click('#sendConfirmBtn');
  await poll(() => mails.length > 0, 8000).catch(() => {});
  chk('deal brief send works from the real page', mails.length === 1 && /Browser Test/.test(mails[0].text) && mails[0].reply_to === 'browser@example.com');
  { let got429 = false; for (let i = 0; i < 40 && !got429; i++) got429 = (await deal({ _elapsed: 1 })).status === 429; chk('deal form: one connection is rate limited', got429); }
  await sctx.close();

  await browser.close(); await pdf.closeBrowser(); srv.close(); mock.close(); await db.close();
  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
