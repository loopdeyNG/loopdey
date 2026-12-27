'use strict';

/* Loopdey backend — Node only, no dependencies.
   Serves the site from ./files and a JSON API from /api. */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'files');
const DATA_DIR = path.join(ROOT, 'data');
const SECRET = process.env.LOOPDEY_SECRET || 'loopdey-dev-secret-change-me';
const SESSION_DAYS = 14;
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const store = require('./store.js');
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const MAX_PHOTO_BODY = 8 * 1024 * 1024;

/* ---------------- settings (Paystack) ---------------- */

function readConfig() {
  let file = {};
  try {
    file = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch (e) {
    file = {};
  }
  return {
    paystackSecretKey: process.env.PAYSTACK_SECRET_KEY || file.paystackSecretKey || '',
    publicUrl: process.env.PUBLIC_URL || file.publicUrl || '',
    transferBank: process.env.TRANSFER_BANK || file.transferBank || '',
    transferAccountNumber: process.env.TRANSFER_ACCOUNT_NUMBER || file.transferAccountNumber || '',
    transferAccountName: process.env.TRANSFER_ACCOUNT_NAME || file.transferAccountName || ''
  };
}

function paystackKey() {
  return String(readConfig().paystackSecretKey || '').trim();
}

function paystackMode() {
  const key = paystackKey();
  if (!key) return 'off';
  return key.indexOf('sk_live_') === 0 ? 'live' : 'test';
}

/* The Loopdey bank account that takes direct transfers.
   The admin page can save the details; the settings and the file work too. */
function transferAccount(state) {
  const c = readConfig();
  const saved = (state && state.settings && state.settings.transfer) || {};
  const bank = String(saved.bank || c.transferBank || '').trim();
  const number = String(saved.accountNumber || c.transferAccountNumber || '').replace(/\s+/g, '');
  const name = String(saved.accountName || c.transferAccountName || '').trim();
  return { bank, number, name, ready: !!(bank && number && name) };
}

/* The address the payer comes back to. Uses the public URL when set,
   otherwise the host and protocol of the current request. */
function publicBase(req) {
  const fixed = String(readConfig().publicUrl || '').replace(/\/+$/, '');
  if (fixed) return fixed;
  const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  return proto + '://' + (req.headers.host || 'localhost:' + PORT);
}

async function paystackRequest(pathname, opts) {
  opts = opts || {};
  const res = await fetch('https://api.paystack.co' + pathname, {
    method: opts.method || 'GET',
    headers: {
      Authorization: 'Bearer ' + paystackKey(),
      ...(opts.body ? { 'Content-Type': 'application/json' } : {})
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  let data = {};
  try {
    data = await res.json();
  } catch (e) {
    data = {};
  }
  return { ok: res.ok, status: res.status, data };
}

/* ---------------- data ---------------- */

const CATEGORIES = [
  { id: 'shoes', label: 'Shoes', emoji: '👟' },
  { id: 'books', label: 'Books', emoji: '📚' },
  { id: 'clothes', label: 'Clothes', emoji: '👕' },
  { id: 'bags', label: 'Bags', emoji: '🎒' },
  { id: 'toys', label: 'Toys', emoji: '🧸' },
  { id: 'gadgets', label: 'Gadgets', emoji: '🎧' },
  { id: 'household', label: 'Household', emoji: '🏠' }
];

const REWARDS = [
  { id: 'airtime', emoji: '📱', title: 'MTN Airtime ₦500', detail: 'MTN, Airtel, Glo or 9mobile', cost: 300 },
  { id: 'data', emoji: '📶', title: '2GB Data Bundle', detail: 'Any network · 7 days', cost: 600 },
  { id: 'food', emoji: '🍗', title: 'Chicken Republic Meal', detail: 'One meal voucher', cost: 700 },
  { id: 'movie', emoji: '🎬', title: 'Filmhouse Ticket', detail: 'One cinema ticket', cost: 800 },
  { id: 'bolt', emoji: '🚕', title: 'Bolt Voucher ₦2,000', detail: 'Ride credit', cost: 900 },
  { id: 'tote', emoji: '🛍️', title: 'Loopdey Tote Bag', detail: 'Limited green drop', cost: 1200 }
];

const LEVELS = [
  { name: 'LOOP ROOKIE', min: 0 },
  { name: 'LOOP STARTER', min: 300 },
  { name: 'LOOP HERO', min: 800 },
  { name: 'LOOP LEGEND', min: 1500 }
];

const SEED_ITEMS = [
  { title: 'White Nike Air Force 1', category: 'shoes', emoji: '👟', condition: 'Good', size: 'EU 42', city: 'Yaba', donorName: 'Chidera O.', fee: 2000, tone: 1 },
  { title: 'Campus sneakers, barely worn', category: 'shoes', emoji: '👟', condition: 'Like new', size: 'EU 39', city: 'Lekki', donorName: 'Tunde A.', fee: 2500, tone: 2 },
  { title: 'African Writers series bundle', category: 'books', emoji: '📚', condition: 'Good', size: '6 books', city: 'Surulere', donorName: 'Amaka N.', fee: 1800, tone: 3 },
  { title: 'JAMB revision set', category: 'books', emoji: '📖', condition: 'Fair', size: '9 books', city: 'Ikeja', donorName: 'Ifeanyi E.', fee: 2000, tone: 1 },
  { title: 'Oversized green hoodie', category: 'clothes', emoji: '👕', condition: 'Like new', size: 'M', city: 'Gbagada', donorName: 'Zainab B.', fee: 1500, tone: 2 },
  { title: 'Denim jacket, unisex', category: 'clothes', emoji: '🧥', condition: 'Good', size: 'L', city: 'Ajah', donorName: 'Segun K.', fee: 1600, tone: 3 },
  { title: 'Canvas tote + laptop sleeve', category: 'bags', emoji: '🎒', condition: 'Good', size: '15 inch', city: 'Mushin', donorName: 'Ngozi U.', fee: 1700, tone: 1 },
  { title: 'Mini backpack for school', category: 'bags', emoji: '👜', condition: 'Like new', size: 'One size', city: 'Agege', donorName: 'Emeka C.', fee: 1500, tone: 2 },
  { title: 'Wooden block set', category: 'toys', emoji: '🧸', condition: 'Good', size: '40 pieces', city: 'Festac', donorName: 'Mercy T.', fee: 1900, tone: 3 },
  { title: 'Remote control car', category: 'toys', emoji: '🚗', condition: 'Fair', size: 'Works', city: 'Ikorodu', donorName: 'Samuel O.', fee: 2000, tone: 1 },
  { title: 'Wireless earbuds, case included', category: 'gadgets', emoji: '🎧', condition: 'Good', size: 'Bluetooth 5.0', city: 'Ikeja GRA', donorName: 'Grace M.', fee: 2300, tone: 2 },
  { title: 'Old Nokia still charging', category: 'gadgets', emoji: '📱', condition: 'Fair', size: 'Charger incl.', city: 'Ketu', donorName: 'Brian O.', fee: 1900, tone: 3 },
  { title: 'Ceramic mugs, set of 4', category: 'household', emoji: '☕', condition: 'Like new', size: '4 mugs', city: 'Ojota', donorName: 'Njeri G.', fee: 1600, tone: 1 },
  { title: 'Study desk lamp', category: 'household', emoji: '💡', condition: 'Good', size: 'USB powered', city: 'Oshodi', donorName: 'Ian K.', fee: 1800, tone: 2 }
];

/* ---------------- helpers ---------------- */

const uid = (p) => p + crypto.randomBytes(4).toString('hex');
const now = () => new Date().toISOString();

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}
function makeSalt() {
  return crypto.randomBytes(16).toString('hex');
}

function signToken(userId) {
  const body = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + SESSION_DAYS * 864e5 })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return body + '.' + sig;
}
function readToken(token) {
  if (!token || token.indexOf('.') === -1) return null;
  const [body, sig] = token.split('.');
  const want = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  if (sig !== want) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!data.exp || data.exp < Date.now()) return null;
    return data.uid;
  } catch (e) {
    return null;
  }
}

/* ---------------- database ---------------- */

let db;

function seedState() {
  const salt = makeSalt();
  const admin = {
    id: uid('u'),
    name: 'Loopdey Admin',
    email: 'admin@loopdey.ng',
    phone: '08030000000',
    area: 'Lagos',
    avatar: '🛡️',
    role: 'admin',
    salt,
    password: hashPassword('Loopdey123', salt),
    points: 0,
    earned: 0,
    createdAt: now()
  };
  const salt2 = makeSalt();
  const demo = {
    id: uid('u'),
    name: 'Demo User',
    email: 'demo@loopdey.ng',
    phone: '08031234567',
    area: 'Yaba',
    avatar: '🦊',
    role: 'user',
    salt: salt2,
    password: hashPassword('demo1234', salt2),
    points: 150,
    earned: 150,
    createdAt: now()
  };
  return {
    users: [admin, demo],
    items: SEED_ITEMS.map((it, i) => ({
      id: 'i' + String(i + 1).padStart(3, '0'),
      ...it,
      donorId: null,
      status: 'available',
      createdAt: now()
    })),
    orders: [],
    redemptions: [],
    settings: {}
  };
}

/* Read the saved state into memory for this request. */
async function loadDb() {
  db = await store.loadState(seedState);
}

/* Write the state back. Works on a normal disk and on Vercel (database). */
async function save() {
  await store.saveState(db);
}

/* ---------------- session ---------------- */

function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > -1) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function currentUser(req) {
  const token = cookies(req).loopdey_session;
  const id = readToken(token);
  if (!id) return null;
  const user = db.users.find((u) => u.id === id);
  return user || null;
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    area: user.area,
    avatar: user.avatar,
    role: user.role,
    points: user.points,
    earned: user.earned,
    createdAt: user.createdAt
  };
}

function levelOf(points) {
  let idx = 0;
  for (let i = 0; i < LEVELS.length; i++) if (points >= LEVELS[i].min) idx = i;
  const cur = LEVELS[idx];
  const next = LEVELS[idx + 1];
  return {
    name: cur.name,
    next: next ? next.name : 'MAX LEVEL',
    toGo: next ? next.min - points : 0,
    pct: next ? Math.min(100, Math.round(((points - cur.min) / (next.min - cur.min)) * 100)) : 100
  };
}

function mePayload(user) {
  const myItems = db.items.filter((it) => it.donorId === user.id);
  const myOrders = db.orders.filter((o) => o.userId === user.id);
  const myRedemptions = db.redemptions.filter((r) => r.userId === user.id);
  return {
    user: publicUser(user),
    level: levelOf(user.earned),
    donations: myItems.map((it) => ({
      id: it.id,
      title: it.title,
      emoji: it.emoji,
      condition: it.condition,
      city: it.city,
      status: it.status
    })),
    orders: myOrders.map((o) => ({
      code: o.code,
      title: o.title,
      emoji: o.emoji,
      fee: o.fee,
      address: o.address,
      date: o.date,
      status: o.status || 'paid',
      reference: o.reference || null
    })),
    redemptions: myRedemptions.map((r) => ({ title: r.title, cost: r.cost, date: r.date }))
  };
}

/* ---------------- http plumbing ---------------- */

function sendJson(res, status, body, headers) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(headers || {})
  });
  res.end(data);
}

function readBody(req, maxBytes) {
  const cap = maxBytes || 200 * 1024;
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > cap) {
        const err = new Error('That picture is too big. Pick a smaller one.');
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error('Bad JSON'));
      }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
};

/* Save a photo sent as a data URL. Returns the public path or null. */
async function saveItemPhoto(itemId, dataUrl) {
  const m = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > MAX_PHOTO_BYTES) return null;
  const ext = m[1] === 'jpeg' || m[1] === 'jpg' ? 'jpg' : m[1];
  const name = itemId + '-photo.' + ext;
  await store.putPhoto(name, MIME['.' + ext] || 'image/jpeg', buf);
  return '/uploads/' + name;
}

async function serveUpload(req, res, pathname) {
  const name = path.basename(decodeURIComponent(pathname));
  let photo = null;
  try {
    photo = await store.getPhoto(name);
  } catch (e) {
    photo = null;
  }
  if (!photo || !photo.bytes || !photo.bytes.length) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }
  res.writeHead(200, {
    'Content-Type': photo.mime || MIME[path.extname(name).toLowerCase()] || 'image/jpeg',
    'Cache-Control': 'public, max-age=31536000, immutable'
  });
  res.end(photo.bytes);
}

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  if (rel === 'admin' || rel === 'admin/') rel = 'admin.html';
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end('<h1>404</h1><p>Page not found.</p>');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(data);
  });
}

/* ---------------- api ---------------- */

async function handleApi(req, res, pathname) {
  const method = req.method;
  const takesPhoto = method === 'POST' && pathname.replace(/\/+$/, '') === '/api/items';
  let body = {};
  if (method === 'POST' || method === 'PATCH') {
    try {
      body = await readBody(req, takesPhoto ? MAX_PHOTO_BODY : undefined);
    } catch (e) {
      return sendJson(res, e.status || 400, { error: e.message || 'Bad request.' });
    }
  }
  const user = currentUser(req);
  const parts = pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);

  /* ---- auth ---- */

  if (parts[0] === 'auth') {
    const action = parts[1];

    if (action === 'signup' && method === 'POST') {
      const name = String(body.name || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (name.length < 2) return sendJson(res, 400, { error: 'Add your name.' });
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return sendJson(res, 400, { error: 'Add a valid email.' });
      if (password.length < 6) return sendJson(res, 400, { error: 'Password needs 6 characters or more.' });
      if (db.users.some((u) => u.email === email)) return sendJson(res, 409, { error: 'That email already has an account.' });

      const salt = makeSalt();
      const newUser = {
        id: uid('u'),
        name,
        email,
        phone: String(body.phone || '').trim(),
        area: String(body.area || 'Lagos').trim() || 'Lagos',
        avatar: String(body.avatar || '🙂'),
        role: 'user',
        salt,
        password: hashPassword(password, salt),
        points: 150,
        earned: 150,
        createdAt: now()
      };
      db.users.push(newUser);
      await save();
      return sendJson(res, 200, mePayload(newUser), {
        'Set-Cookie': `loopdey_session=${signToken(newUser.id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`
      });
    }

    if (action === 'login' && method === 'POST') {
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      const found = db.users.find((u) => u.email === email);
      if (!found || hashPassword(password, found.salt) !== found.password) {
        return sendJson(res, 401, { error: 'Email or password is wrong.' });
      }
      return sendJson(res, 200, mePayload(found), {
        'Set-Cookie': `loopdey_session=${signToken(found.id)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`
      });
    }

    if (action === 'logout' && method === 'POST') {
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'loopdey_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
    }

    if (action === 'me') {
      if (!user) return sendJson(res, 200, { user: null });
      return sendJson(res, 200, mePayload(user));
    }

    return sendJson(res, 404, { error: 'Unknown auth route.' });
  }

  /* ---- items ---- */

  if (parts[0] === 'items') {
    if (method === 'GET' && parts.length === 1) {
      const list = db.items
        .filter((it) => it.status !== 'claimed')
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
        .map((it) => ({
          id: it.id,
          title: it.title,
          category: it.category,
          emoji: it.emoji,
          condition: it.condition,
          size: it.size,
          city: it.city,
          donor: it.donorId && user && it.donorId === user.id ? 'you' : it.donorName,
          fee: it.fee,
          tone: it.tone,
          photo: it.photo || null,
          status: it.status,
          mine: !!user && it.donorId === user.id
        }));
      return sendJson(res, 200, { items: list, categories: CATEGORIES });
    }

    if (method === 'POST' && parts.length === 1) {
      if (!user) return sendJson(res, 401, { error: 'Log in first.' });
      const title = String(body.title || '').trim();
      const city = String(body.city || '').trim();
      if (!title) return sendJson(res, 400, { error: 'Add the item name.' });
      if (!city) return sendJson(res, 400, { error: 'Add a pickup area.' });
      const condition = String(body.condition || 'Good');
      const bonus = condition === 'Like new' || condition === 'New' ? 20 : 0;
      const itemId = uid('i');
      const photo = body.photo ? await saveItemPhoto(itemId, body.photo) : null;
      if (body.photo && !photo) return sendJson(res, 400, { error: 'We could not read that picture. Try a JPG or PNG file.' });
      const item = {
        id: itemId,
        title,
        category: CATEGORIES.some((c) => c.id === body.category) ? body.category : 'household',
        emoji: String(body.emoji || '📦'),
        condition,
        size: String(body.size || 'One size'),
        city,
        donorName: user.name,
        donorId: user.id,
        fee: 1500 + Math.floor(Math.random() * 5) * 100,
        tone: 1 + Math.floor(Math.random() * 3),
        photo,
        status: 'available',
        createdAt: now()
      };
      db.items.unshift(item);
      user.points += 100 + bonus;
      user.earned += 100 + bonus;
      await save();
      return sendJson(res, 200, { item, earned: 100 + bonus, me: mePayload(user) });
    }

    /* Start a real Paystack payment for the delivery fee. */
    if (method === 'POST' && parts[2] === 'checkout') {
      if (!user) return sendJson(res, 401, { error: 'Log in first.' });
      const item = db.items.find((i) => i.id === parts[1]);
      if (!item) return sendJson(res, 404, { error: 'Item not found.' });
      if (item.status === 'claimed') return sendJson(res, 409, { error: 'Someone already claimed this.' });
      const address = String(body.address || '').trim();
      if (!address) return sendJson(res, 400, { error: 'Add a drop-off point.' });
      if (!paystackKey()) {
        return sendJson(res, 503, { error: 'Payments are not switched on yet. The Paystack test key is missing.' });
      }

      const reference = 'LPD-' + crypto.randomBytes(4).toString('hex').toUpperCase();
      const base = publicBase(req);
      const init = await paystackRequest('/transaction/initialize', {
        method: 'POST',
        body: {
          email: user.email,
          amount: Math.round(item.fee * 100),
          currency: 'NGN',
          reference,
          callback_url: base + '/?payment=return&reference=' + encodeURIComponent(reference),
          metadata: {
            itemId: item.id,
            itemTitle: item.title,
            userId: user.id,
            dropOff: address
          }
        }
      });

      if (!init.ok || !init.data || !init.data.status || !init.data.data) {
        return sendJson(res, 502, {
          error: 'Paystack could not start the payment. ' + ((init.data && init.data.message) || 'Check the key.')
        });
      }

      const order = {
        id: uid('o'),
        code: reference,
        reference,
        userId: user.id,
        itemId: item.id,
        title: item.title,
        emoji: item.emoji,
        fee: item.fee,
        address,
        note: String(body.note || ''),
        status: 'pending',
        mode: paystackMode(),
        date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
        createdAt: now()
      };
      db.orders.unshift(order);
      await save();

      return sendJson(res, 200, {
        authorization_url: init.data.data.authorization_url,
        access_code: init.data.data.access_code,
        reference,
        order: { code: order.code, fee: order.fee, status: order.status }
      });
    }

    /* Pay the delivery fee by direct bank transfer to the Loopdey account. */
    if (method === 'POST' && parts[2] === 'transfer') {
      if (!user) return sendJson(res, 401, { error: 'Log in first.' });
      const item = db.items.find((i) => i.id === parts[1]);
      if (!item) return sendJson(res, 404, { error: 'Item not found.' });
      if (item.status === 'claimed') return sendJson(res, 409, { error: 'Someone already claimed this.' });
      const address = String(body.address || '').trim();
      if (!address) return sendJson(res, 400, { error: 'Add a drop-off point.' });
      const acc = transferAccount(db);
      if (!acc.ready) {
        return sendJson(res, 503, { error: 'Bank transfer is not switched on yet. The Loopdey account details are missing.' });
      }

      const reference = 'LPD-' + crypto.randomBytes(4).toString('hex').toUpperCase();
      const order = {
        id: uid('o'),
        code: reference,
        reference,
        userId: user.id,
        itemId: item.id,
        title: item.title,
        emoji: item.emoji,
        fee: item.fee,
        address,
        note: String(body.note || ''),
        status: 'awaiting_transfer',
        mode: 'transfer',
        channel: 'bank transfer',
        date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
        createdAt: now()
      };
      db.orders.unshift(order);
      await save();

      return sendJson(res, 200, {
        reference,
        order: { code: order.code, fee: order.fee, status: order.status },
        bank: { bank: acc.bank, number: acc.number, name: acc.name }
      });
    }

    return sendJson(res, 404, { error: 'Unknown items route.' });
  }

  /* ---- rewards ---- */

  if (parts[0] === 'rewards') {
    if (method === 'GET') {
      const balance = user ? user.points : 0;
      return sendJson(res, 200, {
        rewards: REWARDS.map((r) => ({ ...r, can: balance >= r.cost }))
      });
    }

    if (method === 'POST' && parts[2] === 'redeem') {
      if (!user) return sendJson(res, 401, { error: 'Log in first.' });
      const reward = REWARDS.find((r) => r.id === parts[1]);
      if (!reward) return sendJson(res, 404, { error: 'Reward not found.' });
      if (user.points < reward.cost) return sendJson(res, 400, { error: 'Not enough points yet.' });
      user.points -= reward.cost;
      const rec = {
        id: uid('r'),
        userId: user.id,
        rewardId: reward.id,
        title: reward.title,
        cost: reward.cost,
        date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
        createdAt: now()
      };
      db.redemptions.unshift(rec);
      await save();
      return sendJson(res, 200, { redemption: rec, me: mePayload(user) });
    }

    return sendJson(res, 404, { error: 'Unknown rewards route.' });
  }

  /* ---- payments ---- */

  /* Ask Paystack if the money arrived, then finish the claim. */
  async function finishPayment(reference, buyer) {
    reference = String(reference || '').trim();
    if (!reference) return sendJson(res, 400, { error: 'No payment reference.' });
    const order = db.orders.find((o) => o.reference === reference || o.code === reference);
    if (!order) return sendJson(res, 404, { error: 'We do not know that payment.' });
    if (!buyer || (order.userId !== buyer.id && buyer.role !== 'admin')) {
      return sendJson(res, 403, { error: 'That payment is not yours.' });
    }
    if (order.status === 'paid') {
      return sendJson(res, 200, { order, alreadyPaid: true, me: buyer.role === 'admin' ? null : mePayload(buyer) });
    }
    if (!paystackKey()) return sendJson(res, 503, { error: 'Payments are not switched on yet.' });

    const check = await paystackRequest('/transaction/verify/' + encodeURIComponent(reference));
    const tx = check.data && check.data.data;
    if (!check.ok || !check.data || !check.data.status || !tx) {
      return sendJson(res, 502, {
        error: 'Could not check the payment. ' + ((check.data && check.data.message) || 'Try again.')
      });
    }
    if (tx.status !== 'success') {
      return sendJson(res, 402, { error: 'Payment not complete. Status: ' + tx.status + '.' });
    }
    if (Number(tx.amount) < Math.round(order.fee * 100) || String(tx.currency || 'NGN') !== 'NGN') {
      return sendJson(res, 402, { error: 'The amount paid does not match the delivery fee.' });
    }

    const item = db.items.find((i) => i.id === order.itemId);
    if (item && item.status === 'available') {
      item.status = 'claimed';
      item.claimedBy = order.userId;
      item.claimedAt = now();
    }
    order.status = 'paid';
    order.paidAt = now();
    order.channel = tx.channel || null;

    const payer = db.users.find((u) => u.id === order.userId);
    if (payer) {
      payer.points += 20;
      payer.earned += 20;
    }
    await save();
    return sendJson(res, 200, {
      order,
      earned: 20,
      me: payer ? mePayload(payer) : null
    });
  }

  if (parts[0] === 'payments') {
    if (method === 'POST' && parts[1] === 'verify') {
      if (!user) return sendJson(res, 401, { error: 'Log in first.' });
      return finishPayment(body.reference, user);
    }
    if (method === 'GET' && parts[1] === 'verify' && parts[2]) {
      if (!user) return sendJson(res, 401, { error: 'Log in first.' });
      return finishPayment(decodeURIComponent(parts[2]), user);
    }
    if (method === 'GET' && parts[1] === 'status') {
      return sendJson(res, 200, { mode: paystackMode(), ready: !!paystackKey() });
    }
    return sendJson(res, 404, { error: 'Unknown payments route.' });
  }

  /* ---- leaderboard ---- */

  if (parts[0] === 'leaderboard' && method === 'GET') {
    const list = db.users
      .slice()
      .sort((a, b) => b.earned - a.earned)
      .slice(0, 5)
      .map((u) => ({ name: u.name, lp: u.earned }));
    return sendJson(res, 200, { leaders: list });
  }

  /* ---- admin ---- */

  if (parts[0] === 'admin') {
    if (!user || user.role !== 'admin') return sendJson(res, 403, { error: 'Admins only.' });
    const what = parts[1];

    if (what === 'overview' && method === 'GET') {
      return sendJson(res, 200, {
        users: db.users.length,
        items: db.items.length,
        available: db.items.filter((i) => i.status === 'available').length,
        claimed: db.items.filter((i) => i.status === 'claimed').length,
        orders: db.orders.filter((o) => o.status === 'paid').length,
        pending: db.orders.filter((o) => o.status !== 'paid').length,
        revenue: db.orders.filter((o) => o.status === 'paid').reduce((s, o) => s + o.fee, 0),
        redemptions: db.redemptions.length,
        pointsOut: db.redemptions.reduce((s, r) => s + r.cost, 0)
      });
    }

    /* The bank account that takes direct transfers. */
    if (what === 'settings' && method === 'GET') {
      const acc = transferAccount(db);
      return sendJson(res, 200, {
        bank: acc.bank,
        accountNumber: acc.number,
        accountName: acc.name,
        ready: acc.ready
      });
    }

    if (what === 'settings' && method === 'POST') {
      const bank = String(body.bank || '').trim();
      const accountNumber = String(body.accountNumber || '').replace(/\s+/g, '');
      const accountName = String(body.accountName || '').trim();
      if (!bank || !accountNumber || !accountName) {
        return sendJson(res, 400, { error: 'Type the bank name, the account number and the account name.' });
      }
      db.settings = db.settings || {};
      db.settings.transfer = { bank, accountNumber, accountName };
      await save();
      return sendJson(res, 200, { ok: true, ready: true });
    }

    if (what === 'users' && method === 'GET') {
      const rows = db.users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        area: u.area,
        role: u.role,
        points: u.points,
        earned: u.earned,
        donations: db.items.filter((i) => i.donorId === u.id).length,
        claims: db.orders.filter((o) => o.userId === u.id).length
      }));
      return sendJson(res, 200, { users: rows });
    }

    if (what === 'items' && method === 'GET') {
      return sendJson(res, 200, {
        items: db.items.map((i) => ({
          id: i.id,
          title: i.title,
          category: i.category,
          donor: i.donorName,
          city: i.city,
          fee: i.fee,
          status: i.status
        }))
      });
    }

    if (what === 'orders' && method === 'GET') {
      const rows = db.orders.map((o) => {
        const buyer = db.users.find((u) => u.id === o.userId);
        return {
          code: o.code,
          title: o.title,
          fee: o.fee,
          address: o.address,
          date: o.date,
          buyer: buyer ? buyer.name : '—',
          status: o.status || 'paid',
          channel: o.channel || null,
          reference: o.reference || null
        };
      });
      return sendJson(res, 200, { orders: rows });
    }

    /* Staff mark a direct transfer as received. The claim then completes. */
    if (what === 'orders' && method === 'POST' && parts[3] === 'confirm') {
      const code = decodeURIComponent(parts[2] || '');
      const order = db.orders.find((o) => o.code === code || o.reference === code);
      if (!order) return sendJson(res, 404, { error: 'Order not found.' });
      if (order.status === 'paid') return sendJson(res, 200, { ok: true, already: true });

      const item = db.items.find((i) => i.id === order.itemId);
      if (item && item.status === 'available') {
        item.status = 'claimed';
        item.claimedBy = order.userId;
        item.claimedAt = now();
      }
      order.status = 'paid';
      order.paidAt = now();
      order.channel = order.channel || 'bank transfer';
      order.confirmedBy = user.id;

      const payer = db.users.find((u) => u.id === order.userId);
      if (payer) {
        payer.points += 20;
        payer.earned += 20;
      }
      await save();
      return sendJson(res, 200, { ok: true, order: { code: order.code, status: order.status } });
    }

    if (what === 'items' && method === 'POST' && parts[3] === 'status') {
      const item = db.items.find((i) => i.id === parts[2]);
      if (!item) return sendJson(res, 404, { error: 'Item not found.' });
      item.status = body.status === 'claimed' ? 'claimed' : 'available';
      await save();
      return sendJson(res, 200, { ok: true });
    }

    if (what === 'users' && method === 'POST' && parts[3] === 'points') {
      const target = db.users.find((u) => u.id === parts[2]);
      if (!target) return sendJson(res, 404, { error: 'User not found.' });
      const amount = Number(body.amount) || 0;
      target.points = Math.max(0, target.points + amount);
      if (amount > 0) target.earned += amount;
      await save();
      return sendJson(res, 200, { ok: true, points: target.points });
    }

    return sendJson(res, 404, { error: 'Unknown admin route.' });
  }

  return sendJson(res, 404, { error: 'Unknown endpoint.' });
}

/* ---------------- server ---------------- */

const handler = async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  try {
    await loadDb();
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url.pathname);
      return;
    }
    if (url.pathname.startsWith('/uploads/')) {
      await serveUpload(req, res, url.pathname);
      return;
    }
    serveStatic(req, res, url.pathname);
  } catch (err) {
    sendJson(res, 500, { error: err.message || 'Server error.' });
  }
};

const server = http.createServer(handler);

if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log('Loopdey running on http://0.0.0.0:' + PORT);
    console.log('Admin login: admin@loopdey.ng / Loopdey123');
    console.log('Demo login:  demo@loopdey.ng / demo1234');
    console.log('Storage: ' + store.mode);
    const mode = paystackMode();
    console.log('Paystack: ' + (mode === 'off' ? 'OFF — add your test secret key in data/config.json' : mode.toUpperCase() + ' mode'));
  });
}

module.exports = { handler, server };
