'use strict';
const { chromium } = require('playwright-core');
const { CHROME, lastCode } = require('./harness');
async function open(base, viewport = { width: 1100, height: 900 }) {
  const b = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport }); const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  pg.on('console', (m) => { if (m.type() === 'error' && !/ERR_TUNNEL|404|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await pg.goto(base + '/apply'); await pg.waitForSelector('#stH');
  return { b, pg, errs };
}
const heading = (pg) => pg.textContent('#stH');
const fill = async (pg, id, v) => pg.fill('#f_' + id, String(v));
const pick = async (pg, name, val) => pg.check(`input[name="${name}"][value="${val}"]`);
const sel = async (pg, id, label) => pg.selectOption('#f_' + id, { label });
const next = async (pg) => { await pg.click('#next'); await pg.waitForTimeout(120); };
async function send(pg, sink, c) {
  await fill(pg, 'name', c.name); await sel(pg, 'role', 'Owner'); await fill(pg, 'email', c.email); await fill(pg, 'phone', c.phone);
  await pg.check('#f_consent');
  await pg.click('#next'); await pg.waitForSelector('#f__code', { timeout: 15000 });
  const code = lastCode(sink); await pg.fill('#f__code', code);
  await pg.click('#next'); try { await pg.waitForSelector('section.keep', { timeout: 40000 }); } catch (e) { console.log('GATE MSG:', await pg.textContent('#grid').then((x) => x.replace(/\s+/g, ' ').slice(-300))); throw e; }
}
module.exports = { open, heading, fill, pick, sel, next, send };
