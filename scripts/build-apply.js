'use strict';
// Builds public/apply/index.html (the loan packet page) from the pieces in src/apply/.
// It borrows the request page's font, logo, header, footer and consent wording, so the tools stay visually identical.
// Run: node scripts/build-apply.js
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(root, 'src', 'apply', f), 'utf8');
const req = fs.readFileSync(path.join(root, 'public', 'request', 'index.html'), 'utf8');

const logo = /<header class="hdr">[\s\S]*?<img src="(data:image\/png;base64,[^"]+)"/.exec(req);
const consent = /var CONSENT_TEXT='([^']*)'/.exec(req);
if (!logo || !consent) throw new Error('The request page changed shape: logo or consent text not found');
const CONSENT = consent[1].replace(
  'By checking this box, you agree that BluRidge Funding may contact',
  'By checking this box, you agree to send this loan packet to BluRidge Funding, and you agree that BluRidge Funding may contact'
);
if (CONSENT === consent[1]) throw new Error('The request consent wording changed. Update the packet consent in scripts/build-apply.js');
if (/['\\]/.test(CONSENT)) throw new Error('Consent text cannot hold quotes or backslashes');

const styleStart = req.indexOf('<style>');
const styleEnd = req.indexOf('</style>');
const mainScript = req.lastIndexOf('<script>\n(function(){');
if (styleStart < 0 || styleEnd < 0 || mainScript < 0) throw new Error('The request page changed shape');

let head = req.slice(0, styleStart)
  .replace(/Financing Request \| BluRidge Funding/g, 'Loan Packet | BluRidge Funding')
  .replace(/Answer a few questions and get a one-page summary that starts you toward the right financing\./g, 'Answer plain-language questions about your deal, its income, and your finances, and get one loan packet a lender can review.')
  .replace(/https:\/\/bluridgefunding\.com\/request/g, 'https://bluridgefunding.com/apply')
  .replace(/BluRidge Financing Request/g, 'BluRidge Loan Packet Builder')
  .replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<meta name="robots" content="noindex">');   // stays out of search until Alan links it
if (!/noindex/.test(head)) throw new Error('could not add the noindex tag');

const css = req.slice(styleStart, styleEnd) + src('apply.css') + '</style>';
const middle = req.slice(styleEnd + '</style>'.length, mainScript);   // turnstile script, header, main, footer, toast

const js = [src('head.js'), src('_lists.js'), src('_F.js'), src('fields.js'), src('main.js')].join('\n')
  .replace('@@LOGO@@', logo[1])
  .replace('@@CONSENT@@', CONSENT);

const out = head + css + middle + '<script>\n' + js + '\n</script>\n</body>\n</html>\n';
if (/<\/script/i.test(js)) throw new Error('script text contains a closing script tag');
fs.mkdirSync(path.join(root, 'public', 'apply'), { recursive: true });
fs.writeFileSync(path.join(root, 'public', 'apply', 'index.html'), out);
console.log('wrote public/apply/index.html', out.length, 'bytes');
