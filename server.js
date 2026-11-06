'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const compression = require('compression');
const config = require('./lib/config');
const { connect } = require('./lib/db');
const { limiter } = require('./lib/limiter');
const otp = require('./lib/otp');
const mail = require('./lib/mail');
const turnstile = require('./lib/turnstile');
const slack = require('./lib/slack');
const source = require('./lib/source');
const indexnow = require('./lib/indexnow');
const token = require('./lib/token');
const pdf = require('./lib/pdf');
const { purge } = require('./lib/purge');
const { adminRouter } = require('./lib/admin');
const { handleDeal } = require('./lib/deal');

// Three tools share this service. Each page has its own inline script, so each gets its own script hash.
const PAGES = { '/request': path.join(__dirname, 'public', 'request', 'index.html'), '/statement': path.join(__dirname, 'public', 'statement', 'index.html'), '/apply': path.join(__dirname, 'public', 'apply', 'index.html') };
const SITE_DIR = path.join(__dirname, 'site');
// The marketing site's page policy (it was the site's _headers file). Koalendar books calls.
const SITE_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' https://koalendar.com https://challenges.cloudflare.com https://static.cloudflareinsights.com https://www.googletagmanager.com; style-src 'self' 'unsafe-inline' https://koalendar.com https://*.koalendar.com https://fonts.googleapis.com; img-src 'self' data: https://koalendar.com https://*.koalendar.com https://*.google-analytics.com https://*.googletagmanager.com; font-src 'self' data: https://koalendar.com https://*.koalendar.com https://fonts.gstatic.com; connect-src 'self' https://koalendar.com https://*.koalendar.com https://cloudflareinsights.com https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com; frame-src https://koalendar.com https://*.koalendar.com https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests";
const KINDS = ['statement', 'request', 'packet'];
const PURPOSES = ['buy', 'build', 'rehab', 'refi', 'cash'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const phoneDigits = (v) => { const d = String(v || '').replace(/\D/g, ''); return d.length === 11 && d[0] === '1' ? d.slice(1) : d; };
const dashed = (d) => `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
const int = (v) => (Number.isFinite(v) ? Math.round(v) : null);
const trunc = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const callUs = `call us at ${config.brandPhone}`;

// ---- Document checks. Each returns { error } or what the server needs to store. ----
const CONSENT_FIELDS = (c) => ({ consentText: trunc(c.text, 500), consentVersion: trunc(c.version, 40) });

function checkStatement(b, email) {
  const p = b.payload;
  if (!p || p.schema !== 'pfs.v1' || !p.contact || !p.consent || p.consent.given !== true || typeof p.consent.text !== 'string' ||
      !p.totals || !Number.isFinite(p.totals.netWorth) || !p.statement) return { error: 'Something was missing from your statement. Refresh the page and try again.' };
  if (otp.normalize(p.contact.email) !== email) return { error: 'The email on your statement doesn\'t match the email you confirmed.' };
  if (phoneDigits(p.contact.phone).length !== 10) return { error: 'Enter your 10-digit cell phone number, like 801-555-0142' };
  if (!pdf.validateHtml(b.html)) return { error: 'Your statement could not be turned into a PDF. Refresh the page and try again.' };
  if (JSON.stringify(p.statement).length > 300_000 || JSON.stringify(p.contact).length > 5_000) return { error: 'Your statement was too large to send. Refresh the page and try again.' };
  const c = p.contact, t = p.totals;
  return {
    row: {
      name: trunc(c.name, 200), business: trunc(c.business, 200), phone: trunc(c.phone, 30), address: trunc(c.address, 300), asOf: trunc(p.asOf, 20),
      assets: int(t.assets), liabilities: int(t.liabilities), netWorth: int(t.netWorth), income: int(t.annualIncome), ...CONSENT_FIELDS(p.consent),
    },
    payload: { schema: p.schema, sentAt: p.sentAt, contact: c, asOf: p.asOf, totals: t, statement: p.statement },
  };
}

// Keep only plain keys and bounded values. Key names are letters only, so a field can never carry code or a path.
// A few answers are lists (the page loops over them), so those must arrive as lists and every other answer as text or a yes/no.
const LIST_KEYS = new Set(['rank']);
function cleanAnswers(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let n = 0;
  for (const k of Object.keys(raw)) {
    if (!/^[a-zA-Z]{2,14}$/.test(k) || k === 'step' || ++n > 150) continue;
    const v = raw[k];
    if (LIST_KEYS.has(k)) { if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === 'string').slice(0, 10).map((x) => x.slice(0, 60)); continue; }
    if (typeof v === 'string') out[k] = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').slice(0, 2000);
    else if (typeof v === 'boolean') out[k] = v;
  }
  return out;
}

function checkRequest(b, email) {
  const c = b.consent;
  if (!c || c.given !== true || typeof c.text !== 'string' || !c.text) return { error: 'Something was missing from your request. Refresh the page and try again.' };
  const a = cleanAnswers(b.answers);
  if (!PURPOSES.includes(a.purpose)) return { error: 'Something was missing from your request. Refresh the page and try again.' };
  if (!a.name || !String(a.name).trim()) return { error: 'Add your name.' };
  if (a.consent !== 'yes' && a.consent !== true) return { error: 'Check the box to open your summary.' };   // the page stores a checked box as 'yes'
  if (phoneDigits(a.phone).length !== 10) return { error: 'Enter your 10-digit phone number, like 801-555-0142' };
  if (JSON.stringify(a).length > 100_000) return { error: 'Something was too large to send. Refresh the page and try again.' };
  a.email = email;                                    // always the address the person confirmed
  return {
    answers: a,
    wantsStatement: a.pfs === 'yes' || a.pfs === true,
    row: {
      name: trunc(a.name, 200), business: trunc(a.entity, 200), phone: dashed(phoneDigits(a.phone)), address: null, asOf: null,
      assets: null, liabilities: null, netWorth: null, income: null, ...CONSENT_FIELDS(c),
    },
    payload: { schema: 'request.v1', sentAt: new Date().toISOString(), answers: a },
  };
}

// ---- The loan packet: deal, income statement and personal financial statement in one record ----
const PROP_KEYS = ['pn', 'pt', 'pv', 'pm', 'pp', 'pr'];
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
function cleanPacket(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let n = 0;
  for (const k of Object.keys(raw)) {
    if (!/^[a-zA-Z]{2,14}$/.test(k) || k === 'step' || ++n > 300) continue;
    const v = raw[k];
    if (k === 'rank') { if (Array.isArray(v)) out.rank = v.filter((x) => typeof x === 'string').slice(0, 10).map((x) => x.slice(0, 60)); continue; }
    if (k === 'props') {
      if (Array.isArray(v)) out.props = v.slice(0, 25).map((p) => { const o = {}; if (p && typeof p === 'object' && !Array.isArray(p)) for (const q of PROP_KEYS) if (typeof p[q] === 'string') o[q] = p[q].replace(CTRL, ' ').slice(0, 200); return o; });
      continue;
    }
    if (typeof v === 'string') out[k] = v.replace(CTRL, ' ').slice(0, 2000);
    else if (typeof v === 'boolean') out[k] = v;
  }
  return out;
}

function checkPacket(b, email) {
  const c = b.consent;
  if (!c || c.given !== true || typeof c.text !== 'string' || !c.text) return { error: 'Something was missing from your packet. Refresh the page and try again.' };
  const a = cleanPacket(b.answers);
  if (!PURPOSES.includes(a.purpose)) return { error: 'Something was missing from your packet. Refresh the page and try again.' };
  if (!a.name || !String(a.name).trim()) return { error: 'Add your name.' };
  if (a.consent !== 'yes' && a.consent !== true) return { error: 'Check the box to send your packet.' };
  if (phoneDigits(a.phone).length !== 10) return { error: 'Enter your 10-digit phone number, like 801-555-0142' };
  if (JSON.stringify(a).length > 150_000) return { error: 'Something was too large to send. Refresh the page and try again.' };
  a.email = email;                                    // always the address the person confirmed
  return {
    answers: a,
    row: {
      name: trunc(a.name, 200), business: trunc(a.entity, 200), phone: dashed(phoneDigits(a.phone)),
      address: trunc([a.addr, a.city, a.state].filter(Boolean).join(', '), 300) || null, asOf: null,
      assets: null, liabilities: null, netWorth: null, income: null, ...CONSENT_FIELDS(c),   // the money columns are filled from the finished packet
    },
    payload: { schema: 'packet.v1', sentAt: new Date().toISOString(), answers: a },
  };
}

function buildApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxyHops);

  // Each tool page has one inline script. Allow exactly that script by its hash, and nothing else.
  const pages = {};
  for (const [route, file] of Object.entries(PAGES)) {
    const html = fs.readFileSync(file);
    const inline = [...html.toString('utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    const hashes = inline.map((x) => `'sha256-${crypto.createHash('sha256').update(x, 'utf8').digest('base64')}'`).join(' ');
    const csp = [
      "default-src 'none'", `script-src ${hashes} https://challenges.cloudflare.com`, "frame-src https://challenges.cloudflare.com", "style-src 'unsafe-inline'", "img-src 'self' data:", "font-src 'self' data:",
      "connect-src 'self'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'", "object-src 'none'",
    ].join('; ');
    pages[route] = { html, csp };
  }

  app.use(compression());

  // Bot control. Search and answer-engine crawlers are welcome. Model-training crawlers and
  // bulk scrapers are refused, and page loads are rate limited per visitor.
  const GOOD_BOTS = /(googlebot|bingbot|applebot(?!-extended)|duckduckbot|oai-searchbot|chatgpt-user|perplexitybot|perplexity-user|claude-searchbot|claude-user|yandexbot|baiduspider|slurp|facebookexternalhit|linkedinbot|twitterbot|slackbot|uptimerobot|render)/i;
  const BAD_BOTS = /(gptbot|claudebot|anthropic-ai|claude-web|google-extended|applebot-extended|ccbot|bytespider|meta-externalagent|cohere-ai|diffbot|imagesiftbot|omgilibot|timpibot|ai2bot|amazonbot|petalbot|dataforseobot|scrapy|httrack|python-requests|python-httpx|aiohttp|node-fetch|axios\/|libwww-perl|go-http-client\/1\.1 \(scraper\)|webcopier|teleport|offline explorer|semrushbot|ahrefsbot|mj12bot|dotbot)/i;
  const pageHits = new Map();
  const PAGE_LIMIT = Number(process.env.PAGE_RATE_PER_MIN) || 90;
  setInterval(() => { const cut = Date.now() - 60000; for (const [k, v] of pageHits) { if (v[v.length - 1] < cut) pageHits.delete(k); } }, 60000).unref();
  app.use((req, res, next) => {
    if (req.path === '/healthz' || req.path === '/robots.txt') return next();
    const ua = req.get('user-agent') || '';
    if (GOOD_BOTS.test(ua)) return next();
    if (BAD_BOTS.test(ua)) { res.set('Cache-Control', 'no-store'); return res.status(403).type('text/plain').send('Automated scraping and model training are not permitted. See /terms/.'); }
    const isPage = req.method === 'GET' && !/\.[a-z0-9]{2,5}$/i.test(req.path) && !req.path.startsWith('/api');
    if (isPage && req.ip && !/^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.ip)) {
      const now = Date.now(); const arr = (pageHits.get(req.ip) || []).filter(t => t > now - 60000); arr.push(now); pageHits.set(req.ip, arr);
      if (arr.length > PAGE_LIMIT) { res.set({ 'Retry-After': '60', 'Cache-Control': 'no-store' }); return res.status(429).type('text/plain').send('Too many requests. Please slow down.'); }
    }
    next();
  });
  app.use((req, res, next) => {
    res.set({
      'Strict-Transport-Security': 'max-age=31536000',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      'Cross-Origin-Opener-Policy': 'same-origin',
    });
    const t0 = Date.now();
    res.on('finish', () => { if (req.path !== '/healthz') console.log(`${req.method} ${req.path} ${res.statusCode} ${Date.now() - t0}ms`); });
    next();
  });

  app.get('/healthz', async (req, res) => {
    try { await db.query('SELECT 1'); res.type('text').send('ok'); } catch { res.status(503).type('text').send('database unavailable'); }
  });
  for (const [route, pg] of Object.entries(pages)) {
    const send = (req, res) => res.set({ 'Content-Security-Policy': pg.csp, 'Cache-Control': 'no-cache' }).type('html').send(pg.html);
    app.get(route, send);
    app.get(`${route}/index.html`, send);
  }
  // The site's old tool pages now live in the tools. Permanent redirects keep old links and search results working.
  app.get(/^\/submit-deal(\/(index\.html)?)?$/, (req, res) => res.redirect(301, '/request'));
  app.get(/^\/personal-financial-statement(\/(index\.html)?)?$/, (req, res) => res.redirect(301, '/statement'));

  app.use('/admin', adminRouter(db));

  // The site's deal form (Deal Brief send).
  const dealLimit = limiter({ windowMs: 60 * 60 * 1000, max: config.dealLimitPerHour, message: 'Too many requests from this connection. Try again in a little while.' });
  app.post('/api/submit-deal', dealLimit, express.json({ limit: '64kb' }), handleDeal);

  // ---- Step 1: email a one-time code ----
  const codeLimit = limiter({ windowMs: 60 * 60 * 1000, max: config.ipLimitPerHour, message: 'Too many requests from this connection. Try again in a little while.' });
  app.post('/api/code', codeLimit, express.json({ limit: '4kb' }), async (req, res) => {
    const body = req.body || {};
    if (body.website) return res.json({ ok: true });                       // honeypot field: a person never fills it in
    if (!(await turnstile.verify(body._turnstile, req.ip))) return res.status(400).json(turnstile.FAIL);   // is a person sending this?
    const email = otp.normalize(body.email);
    const kind = KINDS.includes(body.kind) ? body.kind : 'statement';
    if (!EMAIL_RE.test(email) || email.length > 120) return res.status(400).json({ error: 'invalid', message: 'Enter the email where your copy should go, like jordan@example.com' });
    try {
      const r = await otp.issueCode(db, email);
      if (!r.ok) {
        const message = r.reason === 'cooldown'
          ? 'Please wait 30 seconds before asking for another code.'
          : `You've asked for several codes. Try again in an hour, or ${callUs}.`;
        return res.status(429).json({ error: 'rate', message });
      }
      const m = mail.codeEmail(r.code, kind);
      await mail.send({ to: email, subject: m.subject, text: m.text, html: m.html });
      res.json({ ok: true });
    } catch (e) {
      console.error('code email failed:', e.message);
      res.status(502).json({ error: 'mail', message: `We couldn't send the code. Check the email address and try again, or ${callUs}.` });
    }
  });

  // ---- Step 2: confirm the code, make the PDF, store it, send the emails ----
  const submitLimit = limiter({ windowMs: 60 * 60 * 1000, max: config.ipLimitPerHour, message: 'Too many requests from this connection. Try again in a little while.' });
  app.post('/api/submit', submitLimit, express.json({ limit: '1mb' }), async (req, res) => {
    const b = req.body || {};
    if (b.website) return res.json({ ok: true, emailed: true });          // honeypot
    const kind = b.kind;
    const email = otp.normalize(b.email);
    const bad = (message) => res.status(400).json({ error: 'invalid', message });
    if (!KINDS.includes(kind)) return bad('Something was missing. Refresh the page and try again.');
    if (!EMAIL_RE.test(email)) return bad('Enter the email where your copy should go, like jordan@example.com');
    const hasToken = typeof b.token === 'string' && b.token.length > 0;
    if (!hasToken && !/^\d{6}$/.test(String(b.code || ''))) return res.status(400).json({ error: 'code', message: 'Enter the 6-digit code from your email, like 123456' });

    // Check the document first, so a bad one never uses up a code.
    const doc = kind === 'request' ? checkRequest(b, email) : kind === 'packet' ? checkPacket(b, email) : checkStatement(b, email);
    if (doc.error) return bad(doc.error);

    // A confirmed address can send only so many in a day. This keeps one address from filling the database.
    const today = await db.query(`SELECT count(*)::int AS n FROM submissions WHERE email = $1 AND created_at > now() - interval '1 day'`, [email]);
    if (today.rows[0].n >= config.emailLimitPerDay) return res.status(429).json({ error: 'rate', message: `You've sent several already today. Try again tomorrow, or ${callUs}.` });

    // Either a fresh one-time code, or a pass issued earlier to this same email.
    let verdict;
    if (hasToken) {
      if (!token.verify(email, b.token)) return res.status(400).json({ error: 'token', message: 'Please confirm your email again.' });
      verdict = { ok: true, id: null };
    } else {
      verdict = await otp.consumeCode(db, email, b.code);
      if (!verdict.ok) {
        const msgs = {
          code: 'That code isn\'t right. Check your email and try again.',
          expired: 'That code has expired. Choose "Send a new code" to get a fresh one.',
          locked: 'Too many wrong tries. Choose "Send a new code" to get a fresh one.',
        };
        return res.status(400).json({ error: verdict.reason, message: msgs[verdict.reason] });
      }
    }
    const releaseCode = () => (verdict.id ? otp.release(db, verdict.id) : Promise.resolve());

    let made;
    try {
      const base = `http://127.0.0.1:${req.socket.localPort}`;
      made = kind === 'request' ? await pdf.renderRequestPdf(doc.answers, base)
        : kind === 'packet' ? await pdf.renderPacketPdf(doc.answers, base)
        : { pdf: await pdf.renderPdf(b.html) };
    } catch (e) {
      console.error('pdf failed:', e.message);
      await releaseCode();
      return res.status(500).json({ error: 'pdf', message: `We couldn't create your PDF. Try again in a minute, or ${callUs}.` });
    }
    const pdfBuf = made.pdf;
    if (kind === 'request' || kind === 'packet') { doc.payload.summary = String(made.summary || '').slice(0, 20000); doc.payload.facts = made.facts || {}; }
    if (kind === 'packet') {                                  // the packet page worked these out from the checked answers
      const f = made.facts || {}, big = (x) => (x === '' || x == null ? null : int(Number(x)));
      Object.assign(doc.row, { asOf: trunc(f.asOf, 20) || null, assets: big(f.totalAssets), liabilities: big(f.totalLiabilities), netWorth: big(f.netWorth), income: big(f.annualIncome) });
    }

    const src = source.parse(b.src);
    let id;
    try {
      const d = doc.row;
      const ins = await db.query(
        `INSERT INTO submissions (kind, name, business, email, phone, address, as_of, total_assets, total_liabilities, net_worth, annual_income, consent_text, consent_version, payload, pdf, source)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
        [kind, d.name, d.business, email, d.phone, d.address, d.asOf, d.assets, d.liabilities, d.netWorth, d.income, d.consentText, d.consentVersion, JSON.stringify(doc.payload), pdfBuf, src ? JSON.stringify(src) : null]
      );
      id = ins.rows[0].id;
      await db.query(`INSERT INTO audit_log (actor, action, submission_id, detail) VALUES ('visitor','submitted',$1,$2)`, [id, kind]);
    } catch (e) {
      console.error('store failed:', e.message);
      await releaseCode();
      return res.status(500).json({ error: 'store', message: `We couldn't save it. Try again in a minute, or ${callUs}.` });
    }

    // Notices. The record is already saved, so a mail or Slack problem never loses it.
    const contact = { name: doc.row.name, phone: doc.row.phone };
    let emailed = true;
    try {
      const FILES = { request: 'BluRidge-Financing-Request.pdf', packet: 'BluRidge-Loan-Packet.pdf', statement: 'BluRidge-Personal-Financial-Statement.pdf' };
      const attachment = [{ filename: FILES[kind], content: pdfBuf.toString('base64') }];
      const cm = kind === 'request' ? mail.requestEmail({ name: contact.name, wantsStatement: doc.wantsStatement })
        : kind === 'packet' ? mail.packetEmail({ name: contact.name }) : mail.clientEmail(contact);
      await mail.send({ to: email, subject: cm.subject, text: cm.text, html: cm.html, replyTo: config.replyTo || undefined, attachments: attachment });
    } catch (e) { emailed = false; console.error('client email failed:', e.message); }
    try {
      await slack.notifyTeam({ id, kind, contact, wantsStatement: doc.wantsStatement, source: src });
      await db.query(`UPDATE submissions SET notice_ok = TRUE WHERE id = $1`, [id]);
    } catch (e) {
      console.error('team notice failed:', e.message);
      await db.query(`UPDATE submissions SET notice_ok = FALSE WHERE id = $1`, [id]).catch(() => {});
      await db.query(`INSERT INTO audit_log (actor, action, submission_id, detail) VALUES ('system','team_notice_failed',$1,$2)`, [id, e.message.slice(0, 200)]).catch(() => {});
    }
    if (!emailed) {
      await slack.warnEmailFailed({ id, kind, contact }).catch((e) => console.error('email warning failed:', e.message));
      await db.query(`INSERT INTO audit_log (actor, action, submission_id) VALUES ('system','client_email_failed',$1)`, [id]).catch(() => {});
    }
    res.json(hasToken ? { ok: true, emailed } : { ok: true, emailed, token: token.issue(email) });
  });

  // ---- The marketing site: the same files and rules it had before, now served from here ----
  app.get('/sitemap.xml', async (req, res, next) => {
    try { res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(await indexnow.sitemapXml(db, path.join(SITE_DIR, 'sitemap.xml'))); } catch (e) { next(e); }
  });
  const html404 = fs.readFileSync(path.join(SITE_DIR, '404.html'));
  app.use(express.static(SITE_DIR, {
    dotfiles: 'allow', index: 'index.html', redirect: true, etag: true, maxAge: 0,
    setHeaders(res, file) {
      const rel = path.relative(SITE_DIR, file).split(path.sep).join('/');
      if (/\.html$/.test(rel)) {
        res.set({ 'Content-Security-Policy': SITE_CSP, 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Cache-Control': 'no-cache' });
      } else if (/^fonts\//.test(rel)) res.set('Cache-Control', 'public, max-age=31536000, immutable');
      else if (/^images\//.test(rel)) res.set('Cache-Control', 'public, max-age=604800');   // a week: images keep their file names when replaced
      else if (rel === 'styles.css') res.set('Cache-Control', 'public, max-age=86400');
    },
  }));
  app.use((req, res) => {
    if (req.method === 'GET' && !/^\/(api|admin)(\/|$)/.test(req.path)) {
      return res.status(404).set({ 'Content-Security-Policy': SITE_CSP, 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Cache-Control': 'no-cache' }).type('html').send(html404);
    }
    res.status(404).type('text').send('Not found');
  });
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'invalid', message: 'That was too large to send. Refresh the page and try again.' });
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid', message: 'That request could not be read.' });
    console.error('error:', err && err.message);
    res.status(500).type('text').send('Something went wrong.');
  });
  return app;
}

async function main() {
  config.validate();
  const db = await connect();
  const app = buildApp(db);
  const server = app.listen(config.port, () => {
    console.log(`BluRidge tools listening on ${config.port}`);
    indexnow.run(db, SITE_DIR, path.join(__dirname, 'public')).then((r) => { if (r && r.sent) console.log(`IndexNow: told search engines about ${r.sent} changed pages`); }).catch((e) => console.error('IndexNow failed:', e.message));
  });
  // Delete expired statements now and every hour after.
  const sweep = () => purge(db).then((r) => { if (r.submissions || r.codes || r.audit) console.log('purge', JSON.stringify(r)); }).catch((e) => console.error('purge failed:', e.message));
  sweep();
  const timer = setInterval(sweep, 60 * 60 * 1000); timer.unref();
  const stop = async () => { server.close(); await pdf.closeBrowser(); await db.close().catch(() => {}); process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
  return { app, db, server };
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { buildApp, main };
