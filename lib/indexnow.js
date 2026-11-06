'use strict';
// After each start, tell search engines (through IndexNow) which pages changed since the last time.
// It compares a fingerprint of each page file with the one saved in the database, so unchanged pages are never resent.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const config = require('./config');

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === 'index.html') out.push(p);
  }
  return out;
}

// site/foo/index.html is /foo/ and site/index.html is /. The tool pages in public/ are /request and /statement.
function pages(siteDir, publicDir, base) {
  const list = [];
  for (const f of walk(siteDir)) {
    const rel = path.relative(siteDir, path.dirname(f)).split(path.sep).join('/');
    list.push({ url: `${base}/${rel ? rel + '/' : ''}`, file: f });
  }
  for (const f of walk(publicDir)) {
    const rel = path.relative(publicDir, path.dirname(f)).split(path.sep).join('/');
    // A tool page marked noindex is not announced to search engines. Removing the tag is how a page goes live.
    if (rel && !/<meta name="robots" content="[^"]*noindex/i.test(fs.readFileSync(f, 'utf8').slice(0, 4000))) list.push({ url: `${base}/${rel}`, file: f });
  }
  return list;
}

// Fingerprints every page. A page whose content changed since the last start gets a new changed_at date, which the sitemap serves as its lastmod.
// Then, when IndexNow is on, pages whose current content has not been sent yet go to the search engines.
async function run(db, siteDir, publicDir, opts = {}) {
  const base = opts.base || config.publicBaseUrl;
  if (!base) return { skipped: true };
  const rows = new Map((await db.query('SELECT url, sha, sent_sha FROM indexnow_pages')).rows.map((r) => [r.url, r]));
  const current = [];
  for (const p of pages(siteDir, publicDir, base)) {
    const sha = crypto.createHash('sha256').update(fs.readFileSync(p.file)).digest('hex');
    const row = rows.get(p.url);
    if (!row) await db.query('INSERT INTO indexnow_pages (url, sha) VALUES ($1,$2)', [p.url, sha]);
    else if (row.sha !== sha) await db.query('UPDATE indexnow_pages SET sha = $2, changed_at = now() WHERE url = $1', [p.url, sha]);
    current.push({ url: p.url, sha, sentSha: row ? row.sent_sha : null });
  }
  if (!(opts.enabled !== undefined ? opts.enabled : config.indexnowEnabled)) return { sent: 0, tracked: current.length };
  const todo = current.filter((c) => c.sentSha !== c.sha);
  const host = new URL(base).host;
  let sent = 0;
  for (let i = 0; i < todo.length; i += 500) {
    const batch = todo.slice(i, i + 500);
    const res = await fetch(config.indexnowUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host, key: config.indexnowKey, keyLocation: `${base}/${config.indexnowKey}.txt`, urlList: batch.map((b) => b.url) }),
    });
    if (res.status !== 200 && res.status !== 202) throw new Error(`IndexNow returned ${res.status}`);
    for (const b of batch) await db.query('UPDATE indexnow_pages SET sent_sha = $2, sent_at = now() WHERE url = $1', [b.url, b.sha]);
    sent += batch.length;
  }
  return { sent, tracked: current.length };
}

// The sitemap file lists every page with a date. For pages that changed after tracking began, serve the real change date.
async function sitemapXml(db, file) {
  let xml = fs.readFileSync(file, 'utf8');
  const dates = new Map();
  for (const r of (await db.query('SELECT url, changed_at FROM indexnow_pages WHERE changed_at IS NOT NULL')).rows) {
    try { dates.set(new URL(r.url).pathname, new Date(r.changed_at).toISOString().slice(0, 10)); } catch { /* skip */ }
  }
  xml = xml.replace(/<url><loc>([^<]*)<\/loc><lastmod>[^<]*<\/lastmod>/g, (m, loc) => {
    let p; try { p = new URL(loc).pathname; } catch { return m; }
    return dates.has(p) ? `<url><loc>${loc}</loc><lastmod>${dates.get(p)}</lastmod>` : m;
  });
  return xml;
}
module.exports = { run, pages, sitemapXml };
