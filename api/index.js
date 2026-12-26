'use strict';

/* Vercel entry point. Every address comes here.

   /api/health prints a short report about the settings, the files and the
   database, to find the cause of a server error. No secret values are shown.

   Other addresses go to the normal site handler in ../server.js. If that
   handler fails, the reply shows the real error text, not a generic page. */

const fs = require('fs');
const path = require('path');

function sendJson(res, code, data) {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(data, null, 2));
}

function sendText(res, code, text) {
  res.statusCode = code;
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(text);
}

async function report() {
  const dbUrl = String(process.env.DATABASE_URL || process.env.POSTGRES_URL || '').trim();
  const out = { node: process.version };
  out.databaseSetting = dbUrl ? 'set' : 'missing';
  out.secretSetting = process.env.LOOPDEY_SECRET ? 'set' : 'missing';
  out.settingsSeen = Object.keys(process.env)
    .filter((k) => /^(DATABASE|POSTGRES|PG|NEON|LOOPDEY|PUBLIC_URL|PAYSTACK)/.test(k))
    .sort();
  try {
    const mod = require('../server.js');
    out.server = typeof mod.handler === 'function' ? 'loaded' : 'no handler found';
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
  return out;
}

module.exports = async function (req, res) {
  const route = String(req.url || '').split('?')[0];

  if (route === '/api/health') {
    try {
      return sendJson(res, 200, await report());
    } catch (e) {
      return sendText(res, 500, 'health failed: ' + e.message + '\n' + e.stack);
    }
  }

  let handler;
  try {
    handler = require('../server.js').handler;
  } catch (e) {
    return sendText(res, 500, 'REQUEST ERROR on ' + route + ': ' + e.message + '\n\n' + e.stack);
  }

  try {
    return await handler(req, res);
  } catch (e) {
    return sendText(res, 500, 'REQUEST ERROR on ' + route + ': ' + e.message + '\n\n' + e.stack);
  }
};
