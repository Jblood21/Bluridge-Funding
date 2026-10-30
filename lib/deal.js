'use strict';
// The marketing site's deal form (Deal Brief send). It emails the team and stores nothing.
// Same defences the old site function had: origin check, hidden-field trap, 4-second time trap, field caps,
// link-stuffing limit. Bots that trip a quiet check get a fake success.
const config = require('./config');
const mail = require('./mail');

const KEY_RE = /^[a-z0-9_]{1,40}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').slice(0, n);
const line = (v, n) => clean(v, n).replace(/[\r\n]+/g, ' ').trim();

function originOk(req) {
  const origin = req.get('origin') || '';
  if (!origin) return false;
  let host;
  try { host = new URL(origin).host; } catch { return false; }
  const allowed = new Set([req.get('host')]);
  if (config.publicBaseUrl) {
    try { const h = new URL(config.publicBaseUrl).host; allowed.add(h); allowed.add(h.startsWith('www.') ? h.slice(4) : 'www.' + h); } catch { /* ignore */ }
  }
  return allowed.has(host);
}

async function handleDeal(req, res) {
  if (!originOk(req)) return res.status(403).json({ error: 'origin', message: 'That request could not be accepted.' });
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return res.status(400).json({ error: 'invalid', message: 'That request could not be read.' });
  const fake = (why) => { console.log(`deal form: quietly dropped (${why})`); return res.json({ ok: true }); };   // bots learn nothing; no personal data is logged

  const keys = Object.keys(b);
  if (keys.length > 80) return fake('too many fields');
  if (b.company_website) return fake('hidden field');                             // hidden field filled in
  const elapsed = Number(b._elapsed);
  if (!Number.isFinite(elapsed) || elapsed < 4) return fake('too fast');     // sent faster than a person can

  const data = {};
  let links = 0;
  for (const k of keys) {
    if (k.charAt(0) === '_' || k === 'company_website' || !KEY_RE.test(k)) continue;
    const v = b[k];
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') continue;
    data[k] = clean(v, 5000);
    links += (data[k].match(/https?:\/\/|www\./gi) || []).length;
  }
  if (links > 2) return fake('links');

  const name = line(data.name, 200), email = line(data.email, 200), phone = line(data.phone, 40);
  if (!name) return res.status(422).json({ error: 'invalid', message: 'Add your name.' });
  if (!EMAIL_RE.test(email)) return res.status(422).json({ error: 'invalid', message: 'Enter a valid email address.' });
  const digits = phone.replace(/\D/g, '');
  if (!(digits.length === 10 || (digits.length === 11 && digits[0] === '1'))) return res.status(422).json({ error: 'invalid', message: 'Enter a 10-digit phone number.' });

  const subject = line(b._subject, 120) || `New deal submission: ${name}`;
  const label = (k) => k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const body = Object.entries(data).filter(([k]) => !['name', 'email', 'phone'].includes(k)).map(([k, v]) => `${label(k)}: ${v || '(blank)'}`).join('\n');
  try {
    await mail.send({
      to: config.notifyEmail,
      subject,
      text: `Here's the details of the financing I'm seeking. Please review and contact me with loan options.\n\nCONTACT\nName: ${name}\nEmail: ${email}\nPhone: ${phone}\n\nDEAL DETAILS\n${body}\n\n${'-'.repeat(40)}\nSent from the BluRidge Funding website.\n`,
      replyTo: email,
    });
  } catch (e) {
    console.error('deal email failed:', e.message);
    return res.status(502).json({ error: 'send', message: `Could not send. Please call ${config.brandPhone}.` });
  }
  res.json({ ok: true });
}

module.exports = { handleDeal };
