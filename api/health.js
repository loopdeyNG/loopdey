'use strict';

/* Small report on Vercel, to find the cause of a server error.
   No secret values are shown, only the names of the settings. */

const fs = require('fs');
const path = require('path');

module.exports = async function (req, res) {
  const out = { node: process.version };
  const dbUrl = String(process.env.DATABASE_URL || process.env.POSTGRES_URL || '').trim();

  out.databaseSetting = dbUrl ? 'set' : 'missing';
  out.secretSetting = process.env.LOOPDEY_SECRET ? 'set' : 'missing';
  out.settingsSeen = Object.keys(process.env)
    .filter((k) => /^(DATABASE|POSTGRES|PG|NEON|LOOPDEY|PUBLIC_URL|PAYSTACK|TRANSFER)/.test(k))
    .sort();
  out.transferSetting =
    (process.env.TRANSFER_BANK ? 'bank set' : 'bank missing') +
    ', ' +
    (process.env.TRANSFER_ACCOUNT_NUMBER ? 'number set' : 'number missing') +
    ', ' +
    (process.env.TRANSFER_ACCOUNT_NAME ? 'name set' : 'name missing');

  try {
    const { handler } = require('../server.js');
    out.server = typeof handler === 'function' ? 'loaded' : 'no handler found';
  } catch (e) {
    out.server = 'load failed: ' + e.message;
    out.serverStack = e.stack;
  }

  try {
    require('pg');
    out.pg = 'installed';
  } catch (e) {
    out.pg = 'missing: ' + e.message;
  }

  try {
    out.files = fs.readdirSync(path.join(__dirname, '..', 'files')).join(', ');
  } catch (e) {
    out.files = 'read failed: ' + e.message;
  }

  if (dbUrl) {
    try {
      const { Pool } = require('pg');
      const pool = new Pool({
        connectionString: dbUrl,
        ssl: /sslmode=disable/.test(dbUrl) ? false : { rejectUnauthorized: false },
        max: 1,
        connectionTimeoutMillis: 8000
      });
      await pool.query('select 1 as ok');
      await pool.end();
      out.database = 'connected';
    } catch (e) {
      out.database = 'failed: ' + e.message;
    }
  } else {
    out.database = 'not used';
  }

  res.statusCode = 200;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(out, null, 2));
};
