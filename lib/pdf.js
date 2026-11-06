'use strict';
const config = require('./config');

let browserPromise = null;
let active = 0;
const waiting = [];
const MAX_ACTIVE = 2;
const DOC_URL = 'https://statement.render.invalid/doc';

async function getBrowser() {
  if (!browserPromise) {
    const { chromium } = require('playwright-core');
    browserPromise = chromium.launch({
      executablePath: config.chromiumPath,
      // The container has no user namespace sandbox. The page we render has JavaScript off and no network access.
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    }).then((b) => { b.on('disconnected', () => { browserPromise = null; }); return b; })
      .catch((e) => { browserPromise = null; throw e; });
  }
  return browserPromise;
}

async function slot() {
  if (active >= MAX_ACTIVE) await new Promise((r) => waiting.push(r));
  active++;
}
function free() { active--; const n = waiting.shift(); if (n) n(); }

// The statement page is built by the person's browser, so treat it as untrusted. We accept only the small set of
// tags and attributes the statement uses, and nothing else. Anything outside that list is refused.
const TAGS = new Set(['html', 'head', 'meta', 'title', 'style', 'body', 'div', 'span', 'p', 'b', 'strong', 'i', 'em', 'br', 'hr', 'h1', 'h2', 'h3',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'ul', 'ol', 'li', 'img', 'button']);
const ATTRS = new Set(['class', 'id', 'colspan', 'rowspan', 'alt', 'lang', 'width', 'height', 'style', 'src', 'charset', 'type']);
const TAG_RE = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^\s"'<>\/=`]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;
const ATTR_RE = /([^\s"'<>\/=`]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const DATA_IMG = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+\/=]+$/i;

function validateHtml(html) {
  if (typeof html !== 'string' || html.length < 500 || html.length > 600_000) return false;
  if (!/^<!doctype html>/i.test(html)) return false;
  if (/<!--|<\?|<!\[|\\u0000|\u0000/.test(html)) return false;
  // CSS: no outside addresses, no imports, no escapes that could hide either.
  const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
  for (const css of styles) {
    if (/</.test(css) || /@import/i.test(css) || /\\/.test(css) || /expression\s*\(/i.test(css)) return false;
    const urls = css.match(/url\(([^)]*)\)/gi) || [];
    if (urls.some((u) => !/^url\(\s*["']?data:(?:font|image)\//i.test(u))) return false;
    if (/image-set\s*\(/i.test(css)) return false;
  }
  const body = html.replace(/^<!doctype html>/i, '').replace(/<style[^>]*>[\s\S]*?<\/style>/gi, (m) => m.match(/^<style[^>]*>/i)[0] + '</style>');
  let seen = 0;
  const rest = body.replace(TAG_RE, (all, close, name, attrs) => {
    seen++;
    const tag = name.toLowerCase();
    if (!TAGS.has(tag)) { seen = Infinity; return ''; }
    if (close) return '';
    let m; ATTR_RE.lastIndex = 0;
    while ((m = ATTR_RE.exec(attrs))) {
      const an = m[1].toLowerCase();
      const av = m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] != null ? m[4] : '';
      if (!ATTRS.has(an)) { seen = Infinity; break; }
      if (an === 'src' && !(tag === 'img' && DATA_IMG.test(av))) { seen = Infinity; break; }
      if (an === 'style' && (/url\(|@import|expression|\\/i.test(av))) { seen = Infinity; break; }
      if (tag === 'meta' && !(an === 'charset' && /^utf-?8$/i.test(av))) { seen = Infinity; break; }
      if (an === 'type' && tag !== 'button') { seen = Infinity; break; }
    }
    if (tag === 'meta' && !/charset/i.test(attrs)) seen = Infinity;
    return '';
  });
  // Every "<" must have been part of an allowed tag. Text is expected to carry &lt; instead.
  return seen !== Infinity && !/</.test(rest);
}

async function renderPdf(html) {
  await slot();
  let context;
  try {
    const browser = await getBrowser();
    context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: 'block' });
    await context.route('**/*', (route) => route.abort());
    // The statement is served to the browser from a made-up address, with a policy that allows only inline styles and data: images and fonts.
    await context.route(DOC_URL, (route) => route.fulfill({
      status: 200, contentType: 'text/html; charset=utf-8', body: html,
      headers: { 'Content-Security-Policy': "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'" },
    }));
    const page = await context.newPage();
    await page.goto(DOC_URL, { waitUntil: 'load', timeout: 15_000 });
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, timeout: 20_000 });
    if (pdf.subarray(0, 4).toString() !== '%PDF') throw new Error('not a pdf');
    return pdf;
  } finally {
    if (context) await context.close().catch(() => {});
    free();
  }
}

// The financing request and loan packet pages make their own PDFs. We load our own page from this server, hand it the
// checked answers, let it build the summary, and print it. JavaScript is on, but the page can reach only this server.
async function renderPagePdf(route, answers, base) {
  const origin = new URL(base).origin;
  await slot();
  let context;
  try {
    const browser = await getBrowser();
    context = await browser.newContext({ viewport: { width: 1100, height: 900 }, serviceWorkers: 'block' });
    await context.route('**/*', (route) => (route.request().url().startsWith(origin + '/') || route.request().url().startsWith('data:') ? route.continue() : route.abort()));
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    await page.goto(`${origin}${route}`, { waitUntil: 'load', timeout: 15_000 });
    const out = await page.evaluate((a) => window.__bluridgeRender(a), answers);
    if (!out || typeof out.summary !== 'string') throw new Error('summary missing');
    await page.evaluate(() => document.body.classList.add('printing'));
    const pdf = await page.pdf({ format: 'Letter', preferCSSPageSize: true, printBackground: true, timeout: 20_000 });
    if (pdf.subarray(0, 4).toString() !== '%PDF') throw new Error('not a pdf');
    return { pdf, summary: out.summary, facts: out.facts };
  } finally {
    if (context) await context.close().catch(() => {});
    free();
  }
}
const renderRequestPdf = (answers, base) => renderPagePdf('/request', answers, base);
const renderPacketPdf = (answers, base) => renderPagePdf('/apply', answers, base);

async function closeBrowser() {
  if (browserPromise) { const b = await browserPromise.catch(() => null); if (b) await b.close().catch(() => {}); }
}

module.exports = { renderPdf, renderRequestPdf, renderPacketPdf, validateHtml, closeBrowser };
