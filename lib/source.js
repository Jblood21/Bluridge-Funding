'use strict';
// Where a visitor came from (a campaign tag or the site that sent them), saved with a form they send.
// The browser keeps it in local storage, not a cookie. It holds no name, email or address.
const clean = (v, n = 80) => String(v == null ? '' : v).replace(/[^\w .:/%@+\-]/g, '').trim().slice(0, n);

function parse(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const s = { s: clean(o.s), m: clean(o.m), c: clean(o.c), r: clean(o.r), l: clean(o.l, 100) };
  return s.s || s.m || s.c || s.r || s.l ? s : null;
}

// A short plain label: "google / cpc / spring", "Referred by bing.com", or "Direct". Adds the landing page when known.
function label(src) {
  if (!src) return 'Unknown';
  const base = src.s || src.m || src.c ? [src.s, src.m, src.c].filter(Boolean).join(' / ') : src.r ? `Referred by ${src.r}` : 'Direct';
  return src.l ? `${base} (landed on ${src.l})` : base;
}
module.exports = { parse, label };
