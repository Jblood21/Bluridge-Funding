'use strict';
// Runs the packet walkthroughs one after another. Each exits non-zero on failure.
const { spawnSync } = require('child_process');
const jobs = [['test/e2e1.js'], ['test/e2e2.js', 'biz'], ['test/e2e2.js', 'both'], ['test/e2e2.js', 'build']];
let bad = 0;
for (const j of jobs) {
  const r = spawnSync('node', j, { encoding: 'utf8', timeout: 180000 });
  const out = (r.stdout || '') + (r.stderr || '');
  const failed = r.status !== 0 || /^FAIL/m.test(out) || /errs \[[^\]]/.test(out);
  console.log((failed ? 'FAIL ' : 'ok   ') + j.join(' '));
  if (failed) { bad++; console.log(out.split('\n').slice(-12).join('\n')); }
}
process.exit(bad ? 1 : 0);
