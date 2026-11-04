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
    if (rel) list.push({ url: `${base}/${rel}`, file: f });
  }
  return list;
}

async function run(db, siteDir, publicDir) {
  if (!config.indexnowEnabled || !config.publicBaseUrl) return { skipped: true };
  const base = config.publicBaseUrl;
  const host = new URL(base).host;
  const seen = new Map((await db.query('SELECT url, sha FROM indexnow_pages')).rows.map((r) => [r.url, r.sha]));
  const changed = [];
  for (const p of pages(siteDir, publicDir, base)) {
    const sha = crypto.createHash('sha256').update(fs.readFileSync(p.file)).digest('hex');
    if (seen.get(p.url) !== sha) changed.push({ url: p.url, sha });
  }
  let sent = 0;
  for (let i = 0; i < changed.length; i += 500) {
    const batch = changed.slice(i, i + 500);
    const res = await fetch(config.indexnowUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host, key: config.indexnowKey, keyLocation: `${base}/${config.indexnowKey}.txt`, urlList: batch.map((b) => b.url) }),
    });
    if (res.status !== 200 && res.status !== 202) throw new Error(`IndexNow returned ${res.status}`);
    for (const b of batch) await db.query('INSERT INTO indexnow_pages (url, sha, sent_at) VALUES ($1,$2,now()) ON CONFLICT (url) DO UPDATE SET sha = $2, sent_at = now()', [b.url, b.sha]);
    sent += batch.length;
  }
  return { sent };
}
module.exports = { run, pages };
