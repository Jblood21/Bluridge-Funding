'use strict';
// Manual cleanup: node scripts/purge.js. The service already does this every hour.
const { connect } = require('../lib/db');
const { purge } = require('../lib/purge');
connect().then(async (db) => { console.log(JSON.stringify(await purge(db))); await db.close(); }).catch((e) => { console.error(e.message); process.exit(1); });
