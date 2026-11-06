'use strict';
// Test harness: boots the real server with an in-memory database, and stand-ins for Resend and Slack that record what they receive.
const http = require('http');
const path = require('path');
const CHROME = process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';

async function boot(extraEnv = {}) {
  const sink = { mails: [], slacks: [], failSlack: false, failMail: false };
  const fake = http.createServer((req, res) => {
    let body = ''; req.on('data', (d) => (body += d)); req.on('end', () => {
      if (req.url.startsWith('/slack')) { if (sink.failSlack) { res.statusCode = 500; return res.end('no'); } sink.slacks.push(JSON.parse(body).text); return res.end('ok'); }
      if (sink.failMail) { res.statusCode = 500; return res.end('{}'); }
      sink.mails.push(JSON.parse(body)); res.setHeader('content-type', 'application/json'); res.end('{"id":"x"}');
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const fp = fake.address().port;
  Object.assign(process.env, {
    NODE_ENV: 'development', PORT: '0', CHROMIUM_PATH: CHROME, SESSION_SECRET: 'x'.repeat(40),
    RESEND_API_KEY: 'test', RESEND_API_URL: `http://127.0.0.1:${fp}/emails`, MAIL_FROM: 'BluRidge <t@example.com>',
    SLACK_WEBHOOK_URL: `http://127.0.0.1:${fp}/slack`, PUBLIC_BASE_URL: 'http://localhost', ADMIN_USER: 'admin', ADMIN_PASSWORD: 'correct-horse-battery',
    SCHEDULE_LINK: 'https://bluridgefunding.com/schedule/', ...extraEnv,
  });
  for (const k of Object.keys(require.cache)) if (k.startsWith(path.join(__dirname, '..'))&&!k.includes('node_modules')) delete require.cache[k];
  const { buildApp } = require('../server.js');
  const { connect } = require('../lib/db');
  const pdf = require('../lib/pdf');
  const db = await connect();
  const app = buildApp(db);
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const close = async () => { server.close(); fake.close(); await pdf.closeBrowser(); await db.close().catch(() => {}); };
  return { base, db, sink, close, pdf };
}
const j = async (base, p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
const lastCode = (sink) => { for (let i = sink.mails.length - 1; i >= 0; i--) { const m = /Your confirmation code is (\d{6})/.exec(sink.mails[i].text || ''); if (m) return m[1]; } return null; };
module.exports = { boot, j, lastCode, CHROME };
