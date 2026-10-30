'use strict';
// Shared pieces for the admin pages: the page frame, safe text, forms with tokens, charts, CSV.
const crypto = require('crypto');
const config = require('./config');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const when = (d) => (d ? new Date(d).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '');
const money = (n) => (n == null ? 'n/a' : n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${Math.round(n / 1e3).toLocaleString('en-US')}K` : `$${Math.round(n)}`);
const int = (n) => (n == null ? 'n/a' : Number(n).toLocaleString('en-US'));
const token = (scope) => crypto.createHmac('sha256', config.sessionSecret || 'test-secret').update(`admin:${scope}`).digest('hex');
const tokenOk = (scope, t) => { const w = token(scope), g = String(t || ''); return g.length === w.length && crypto.timingSafeEqual(Buffer.from(g), Buffer.from(w)); };

const NAV = [['/admin', 'Dashboard'], ['/admin/records', 'Records'], ['/admin/users', 'Users'], ['/admin/activity', 'Activity'], ['/admin/audit', 'Access log'], ['/admin/system', 'System']];

const page = (title, body, active) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)} | BluRidge Funding</title>
<style>
body{margin:0;font:16px/1.5 system-ui,Segoe UI,Arial,sans-serif;color:#1f2a3a;background:#f7f5f0}
header{background:#0C1D3A;color:#fff;padding:12px 20px;display:flex;gap:6px 18px;align-items:center;flex-wrap:wrap}
header a{color:#c9d2db;text-decoration:none;font-weight:600;padding:6px 2px;border-bottom:2px solid transparent}
header a.on,header a:hover{color:#fff;border-bottom-color:#C9A962}header .sp{flex:1}
main{max-width:1180px;margin:0 auto;padding:24px 16px 60px}
h1{font-size:24px;margin:0 0 16px;color:#0C1D3A}h2{font-size:17px;margin:28px 0 8px;color:#0C1D3A}h3{font-size:15px;margin:0 0 6px;color:#0A66C2}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #d9dee5}
th,td{text-align:left;padding:9px 12px;border-bottom:1px solid #e6e9ee;vertical-align:top;font-size:15px}
th{background:#eef1f5;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#44546a}
td.n,th.n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
a{color:#0A66C2}.muted{color:#5b6b80;font-size:14px}.flag{color:#B3261E;font-weight:600}.good{color:#1d6b3a;font-weight:600}
.btn{display:inline-block;min-height:40px;line-height:38px;padding:0 16px;border-radius:8px;border:1px solid #0C1D3A;background:#0C1D3A;color:#fff;font:600 15px system-ui;cursor:pointer;text-decoration:none}
.btn.danger{background:#B3261E;border-color:#B3261E}.btn.quiet{background:#fff;color:#0C1D3A}.btn.sm{min-height:34px;line-height:32px;padding:0 12px;font-size:14px}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:0 0 8px}
.card{background:#fff;border:1px solid #d9dee5;border-radius:10px;padding:14px 16px}.card b{display:block;font-size:26px;color:#0C1D3A;font-variant-numeric:tabular-nums;line-height:1.2}
.card span{font-size:13px;color:#5b6b80}.card.warn{border-color:#B3261E}.card.warn b{color:#B3261E}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px}
.box{background:#fff;border:1px solid #d9dee5;border-radius:10px;padding:14px 16px}
.bar{display:flex;align-items:center;gap:8px;margin:4px 0;font-size:14px}.bar i{display:block;height:14px;background:#0A66C2;border-radius:3px;min-width:2px}.bar span.l{flex:0 0 160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.bar span.v{color:#5b6b80}
form.inline{display:inline}.filters{display:flex;flex-wrap:wrap;gap:8px;align-items:end;margin:0 0 14px}.filters label{font-size:12px;color:#44546a;display:block}
input,select{font:inherit;padding:8px 10px;border:1px solid #b9c2cd;border-radius:8px;background:#fff}
.pill{display:inline-block;padding:1px 8px;border-radius:99px;font-size:12px;font-weight:700;background:#eef1f5;color:#44546a}.pill.ok{background:#e3f3e8;color:#1d6b3a}.pill.bad{background:#fdecea;color:#8a1c14}.pill.wait{background:#fff4d6;color:#7a5600}
</style></head><body><header><strong style="color:#fff">BluRidge Funding</strong>${NAV.map(([h, l]) => `<a href="${h}"${h === active ? ' class="on"' : ''}>${l}</a>`).join('')}<span class="sp"></span><a href="/">View site</a></header><main>${body}</main></body></html>`;

// Horizontal bars for a list of [label, count].
function bars(rows, { empty = 'Nothing yet.' } = {}) {
  if (!rows.length) return `<p class="muted">${empty}</p>`;
  const max = Math.max(...rows.map((r) => r[1]), 1);
  return rows.map(([l, v]) => `<div class="bar"><span class="l" title="${esc(l)}">${esc(l)}</span><i style="width:${Math.max(2, Math.round(v / max * 55))}%"></i><span class="v">${int(v)}</span></div>`).join('');
}

// A column chart as inline SVG. series: [{ name, color, values }] stacked, labels: ['2026-10-01', ...]
function columns(labels, series, { height = 140 } = {}) {
  const W = 640, pad = 24, n = labels.length, bw = (W - pad) / n;
  const totals = labels.map((_, i) => series.reduce((a, s) => a + s.values[i], 0));
  const max = Math.max(...totals, 1);
  let g = '';
  labels.forEach((d, i) => {
    let y = height;
    series.forEach((s) => {
      const h = Math.round(s.values[i] / max * (height - 8));
      if (h > 0) { y -= h; g += `<rect x="${(pad + i * bw + 1).toFixed(1)}" y="${y}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${h}" fill="${s.color}"><title>${esc(d)}: ${s.values[i]} ${esc(s.name)}</title></rect>`; }
    });
  });
  const lab = [0, Math.floor(n / 2), n - 1].map((i) => `<text x="${(pad + i * bw).toFixed(1)}" y="${height + 14}" font-size="10" fill="#5b6b80">${esc(labels[i].slice(5))}</text>`).join('');
  const legend = series.map((s) => `<span style="margin-right:12px;font-size:13px"><i style="display:inline-block;width:10px;height:10px;background:${s.color};border-radius:2px"></i> ${esc(s.name)}</span>`).join('');
  return `<svg viewBox="0 0 ${W} ${height + 20}" width="100%" role="img" aria-label="${esc(series.map((s) => s.name).join(', '))} by day"><text x="0" y="10" font-size="10" fill="#5b6b80">${max}</text>${g}${lab}</svg><div>${legend}</div>`;
}

// CSV with spreadsheet-formula protection.
const csvCell = (v) => { let s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (rows) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

const postBtn = (action, scope, label, cls, hidden) => `<form class="inline" method="post" action="${esc(action)}"><input type="hidden" name="t" value="${token(scope)}">${Object.entries(hidden || {}).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('')}<button class="btn sm ${cls || ''}" type="submit">${esc(label)}</button></form>`;

module.exports = { esc, when, money, int, token, tokenOk, page, bars, columns, csv, postBtn };
