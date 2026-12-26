'use strict';

/* Loopdey storage.
   Two modes:
   - file:     a local server with a normal disk (data/db.json + data/uploads/).
   - postgres: Vercel and other serverless hosts. One row holds the whole state,
               photos live in a table. Set DATABASE_URL to use this mode. */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

const DATABASE_URL = String(process.env.DATABASE_URL || process.env.POSTGRES_URL || '').trim();
const mode = DATABASE_URL ? 'postgres' : 'file';

let pool = null;
let schemaReady = null;

function db() {
  if (!pool) {
    const { Pool } = require('pg');
    pool = new Pool({
      connectionString: DATABASE_URL,
      ssl: /sslmode=disable/.test(DATABASE_URL) ? false : { rejectUnauthorized: false },
      max: 3
    });
  }
  return pool;
}

function ensureSchema() {
  if (!schemaReady) {
    schemaReady = db()
      .query(
        'create table if not exists loopdey_state (' +
          ' id text primary key,' +
          ' doc jsonb not null,' +
          ' updated_at timestamptz not null default now())'
      )
      .then(() =>
        db().query(
          'create table if not exists loopdey_photos (' +
            ' name text primary key,' +
            ' mime text not null,' +
            ' bytes bytea not null,' +
            ' created_at timestamptz not null default now())'
        )
      )
      .catch((err) => {
        schemaReady = null;
        throw err;
      });
  }
  return schemaReady;
}

/* Read the whole state. Calls makeSeed() and saves it when the store is empty. */
async function loadState(makeSeed) {
  if (mode === 'file') {
    try {
      return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    } catch (e) {
      const fresh = makeSeed();
      await saveState(fresh);
      return fresh;
    }
  }

  await ensureSchema();
  const found = await db().query('select doc from loopdey_state where id = $1', ['main']);
  if (found.rows.length) return found.rows[0].doc;

  const fresh = makeSeed();
  await db().query(
    'insert into loopdey_state (id, doc) values ($1, $2) on conflict (id) do nothing',
    ['main', JSON.stringify(fresh)]
  );
  const again = await db().query('select doc from loopdey_state where id = $1', ['main']);
  return again.rows.length ? again.rows[0].doc : fresh;
}

async function saveState(state) {
  if (mode === 'file') {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, DB_FILE);
    return;
  }
  await ensureSchema();
  await db().query(
    'insert into loopdey_state (id, doc, updated_at) values ($1, $2, now())' +
      ' on conflict (id) do update set doc = excluded.doc, updated_at = now()',
    ['main', JSON.stringify(state)]
  );
}

/* Photos. Name looks like "i1a2b3c4-photo.jpg". */
async function putPhoto(name, mime, buffer) {
  if (mode === 'file') {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buffer);
    return;
  }
  await ensureSchema();
  await db().query(
    'insert into loopdey_photos (name, mime, bytes) values ($1, $2, $3)' +
      ' on conflict (name) do update set mime = excluded.mime, bytes = excluded.bytes',
    [name, mime, buffer]
  );
}

async function getPhoto(name) {
  if (mode === 'file') {
    try {
      return { bytes: fs.readFileSync(path.join(UPLOAD_DIR, name)) };
    } catch (e) {
      return null;
    }
  }
  await ensureSchema();
  const found = await db().query('select mime, bytes from loopdey_photos where name = $1', [name]);
  if (!found.rows.length) return null;
  return { mime: found.rows[0].mime, bytes: found.rows[0].bytes };
}

module.exports = { mode, loadState, saveState, putPhoto, getPhoto };
