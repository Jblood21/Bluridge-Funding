const assert = require('assert');
const { boot } = require('./harness'); const U = require('./ui');
async function walk(pg, vals) {
  for (let i = 0; i < 30; i++) {
    const h = (await U.heading(pg)).trim();
    if (/where should we send/i.test(h)) return;
    for (const k of Object.keys(vals)) {
      const v = vals[k];
      if (v && v.r) { if (await pg.$(`input[name="${k}"][value="${v.r}"]`)) { await pg.check(`input[name="${k}"][value="${v.r}"]`); await pg.waitForTimeout(100); } continue; }
      if (v && v.s) { if (await pg.$('#f_' + k)) { await pg.selectOption('#f_' + k, { label: v.s }); await pg.waitForTimeout(100); } continue; }
      if (await pg.$('#f_' + k)) await pg.fill('#f_' + k, String(v));
    }
    await pg.click('#next'); await pg.waitForTimeout(150);
    const h2 = (await U.heading(pg)).trim();
    if (h2 === h) { const er = await pg.$$eval('.err,.fe,[role=alert]', (n) => n.map((x) => x.textContent.trim()).filter(Boolean)); throw new Error('stuck on "' + h + '": ' + er.join(' | ')); }
  }
  throw new Error('no review');
}
const scenarios = {
  biz: { vals: { purpose: { r: 'refi' }, ptype: { s: 'Office' }, use: { r: 'own' }, addr: '5 Oak', city: 'Lehi', state: { s: 'UT' }, value: 1800000, bal: 900000, loan: 1200000, closeDate: '2027-01-30',
    biz: 'Dental practice', brev: 1500000, bprev: 1500000, bcogs: 300000, bpay: 400000, brent: 5000, bother: 200000, bowner: 250000, bint: 40000, bdep: 30000, badd: 20000,
    credit: { s: '720 to 759' }, cash: 100000, isal: 250000 }, expect: { bizNoi: null } },
  both: { vals: { purpose: { r: 'cash' }, ptype: { s: 'Retail' }, use: { r: 'both' }, addr: '9 Elm', city: 'Provo', state: { s: 'UT' }, value: 3000000, bal: 1500000, newloan: 2000000, closeDate: '2027-02-15',
    rent: 12000, tax: 15000, ins: 6000, util: 4000, rep: 5000, brev: 800000, bcogs: 200000, bpay: 250000, credit: { s: '760 or higher' }, cash: 80000, isal: 200000 } },
  build: { vals: { purpose: { r: 'build' }, ptype: { s: 'Self-storage' }, units: { s: '21 to 50' }, use: { r: 'rent' }, addr: '1 Ridge', city: 'Orem', state: { s: 'UT' }, loan: 3000000, closeDate: '2027-03-01',
    land: 500000, cbudget: 3500000, cstart: { s: 'Within 3 months' }, ctime: { s: '12 to 18 months' }, rent: 40000, tax: 20000, ins: 9000, credit: { s: '680 to 719' }, cash: 400000, isal: 300000 } },
};
(async () => {
  const which = process.argv[2] || 'biz'; const sc = scenarios[which];
  const t = await boot(); const { b, pg, errs } = await U.open(t.base);
  try {
    await walk(pg, sc.vals);
    await U.send(pg, t.sink, { name: 'Test Person', email: 't@example.com', phone: '801-555-0100' });
    const row = (await t.db.query('select kind,net_worth,payload from submissions')).rows[0];
    console.log(which, row.kind, row.net_worth, JSON.stringify(row.payload.facts));
    require('fs').writeFileSync('/tmp/pk-' + which + '.pdf', Buffer.from(t.sink.mails.find((m) => m.attachments).attachments[0].content, 'base64'));
    console.log('slack:', JSON.stringify(t.sink.slacks));
  } catch (e) { console.log('FAIL', e.message); await pg.screenshot({ path: '/tmp/fail-' + which + '.png', fullPage: true }); }
  console.log('errs', errs); await b.close(); await t.close(); process.exit(0);
})();
