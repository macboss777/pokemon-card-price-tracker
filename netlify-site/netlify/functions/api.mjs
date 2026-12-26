// Pokéfolio API: accounts (username + password), sessions, private per-user storage, shared prices.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { store, secret, triggerUpdate, ebayStats } from '../lib/pf.mjs';

const scrypt = promisify(crypto.scrypt);
const COOKIE = 'pf', DAYS = 30, MAX_DOC = 256 * 1024;
const J = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const out = (status, body, extra = {}) => new Response(JSON.stringify(body), { status, headers: { ...J, ...extra } });
const fail = (status, error, code) => out(status, { error, code: code || 'error' });

const b64u = b => Buffer.from(b).toString('base64url');
async function sign(user, exp) { return crypto.createHmac('sha256', await secret()).update(user + '.' + exp).digest('base64url'); }
async function makeCookie(user) {
  const exp = Date.now() + DAYS * 864e5;
  return `${COOKIE}=${b64u(user)}.${exp}.${await sign(user, exp)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DAYS * 86400}`;
}
const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
async function sessionUser(req) {
  const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([^;]+)'));
  if (!m) return null;
  const [u, exp, sig] = m[1].split('.');
  if (!u || !exp || !sig || +exp < Date.now()) return null;
  let user; try { user = Buffer.from(u, 'base64url').toString(); } catch { return null; }
  const good = await sign(user, exp);
  const a = Buffer.from(sig), b = Buffer.from(good);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return user;
}
const ip = req => req.headers.get('x-nf-client-connection-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';

// ---- simple rate limiting (stored in the config store)
async function limited(key, max, windowMs) {
  const c = store.config(); const r = await c.get('rl/' + key, { type: 'json' });
  return !!(r && Date.now() - r.t < windowMs && r.n >= max);
}
async function hit(key, windowMs) {
  const c = store.config(); const r = await c.get('rl/' + key, { type: 'json' });
  const n = r && Date.now() - r.t < windowMs ? r.n + 1 : 1;
  await c.setJSON('rl/' + key, { n, t: r && Date.now() - r.t < windowMs ? r.t : Date.now() });
}

async function hashPw(pw, salt) { return (await scrypt(pw, Buffer.from(salt, 'hex'), 64, { N: 16384, r: 8, p: 1 })).toString('hex'); }
const validUser = u => typeof u === 'string' && /^[a-z0-9_.-]{3,24}$/.test(u);
const validPw = p => typeof p === 'string' && p.length >= 8 && p.length <= 128;

// ---- path helpers for the document store
const okPath = p => typeof p === 'string' && p.length > 0 && p.length < 300 && /^[A-Za-z0-9_\-./:@+~]+$/.test(p) && !p.split('/').some(s => s === '' || s === '.' || s === '..');
function userKey(user, path) {
  const base = 'data/users/' + user;
  if (path === base) return 'u/' + user + '/';
  if (!path.startsWith(base + '/')) return null;
  return 'u/' + user + '/' + path.slice(base.length + 1);
}

async function listDocs(S, prefix) {
  const keys = []; let cursor;
  const res = await S.list({ prefix });
  for (const b of res.blobs) { const rest = b.key.slice(prefix.length); if (rest && !rest.includes('/')) keys.push(b.key); }
  const docs = []; let i = 0;
  await Promise.all(Array.from({ length: 8 }, async () => { for (;;) { const k = keys[i++]; if (!k) return; const d = await S.get(k, { type: 'json' }); if (d) docs.push({ id: k.slice(prefix.length), data: d }); } }));
  return docs;
}

export default async (req) => {
  const url = new URL(req.url), route = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
  const method = req.method;
  if (method !== 'GET' && (req.headers.get('x-pf') !== '1')) return fail(403, 'bad request', 'csrf');
  let body = {};
  if (method !== 'GET' && method !== 'HEAD') { const t = await req.text(); if (t.length > MAX_DOC + 2048) return fail(413, 'too large', 'too_large'); try { body = t ? JSON.parse(t) : {}; } catch { return fail(400, 'invalid JSON'); } }

  // ---------- accounts ----------
  if (route === 'register' && method === 'POST') {
    const user = String(body.username || '').trim().toLowerCase(), pw = body.password;
    if (!validUser(user)) return fail(400, 'Username: 3–24 characters, letters, numbers, dot, dash or underscore.', 'bad_username');
    if (!validPw(pw)) return fail(400, 'Password must be 8–128 characters.', 'bad_password');
    const k = 'reg/' + ip(req);
    if (await limited(k, 10, 3600e3)) return fail(429, 'Too many new accounts from this connection — try again later.', 'rate');
    const U = store.users();
    if (await U.get(user)) return fail(409, 'That username is taken.', 'taken');
    const salt = crypto.randomBytes(16).toString('hex');
    const C = store.config(); let admin = false;
    if (!(await C.get('admin'))) { await C.set('admin', user); admin = true; }
    await U.setJSON(user, { salt, hash: await hashPw(pw, salt), created: Date.now(), admin });
    await hit(k, 3600e3);
    return out(200, { username: user, admin }, { 'set-cookie': await makeCookie(user) });
  }
  if (route === 'login' && method === 'POST') {
    const user = String(body.username || '').trim().toLowerCase(), pw = String(body.password || '');
    const k = 'login/' + ip(req) + '/' + user;
    if (await limited(k, 8, 15 * 60e3)) return fail(429, 'Too many attempts — wait 15 minutes.', 'rate');
    const rec = validUser(user) ? await store.users().get(user, { type: 'json' }) : null;
    const good = rec && crypto.timingSafeEqual(Buffer.from(await hashPw(pw, rec.salt), 'hex'), Buffer.from(rec.hash, 'hex'));
    if (!good) { await hit(k, 15 * 60e3); return fail(401, 'Wrong username or password.', 'bad_login'); }
    await store.config().delete('rl/' + k);
    return out(200, { username: user, admin: !!rec.admin }, { 'set-cookie': await makeCookie(user) });
  }
  if (route === 'logout' && method === 'POST') return out(200, { ok: true }, { 'set-cookie': clearCookie });
  if (route === 'prices' && method === 'GET') { // shared, readable by anyone
    const P = store.prices(); const res = await P.list(); const docs = {};
    await Promise.all(res.blobs.map(async b => { docs[b.key] = await P.get(b.key, { type: 'json' }); }));
    return out(200, { docs }, { 'cache-control': 'public, max-age=300' });
  }

  const user = await sessionUser(req);
  if (!user) return fail(401, 'Not signed in', 'unauthenticated');
  // ---------- eBay: typical price of ungraded copies (needs EBAY_CLIENT_ID / EBAY_CLIENT_SECRET) ----------
  if (route === 'ebay' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 120);
    if (q.length < 3) return fail(400, 'query too short', 'invalid_argument');
    const rk = 'ebay/' + user;
    if (await limited(rk, 200, 3600e3)) return fail(429, 'Too many eBay checks — try again later.', 'rate');
    await hit(rk, 3600e3);
    try { return out(200, await ebayStats(q, url.searchParams.get('kind') === 'sealed' ? 'sealed' : 'card'), { 'cache-control': 'private, max-age=300' }); }
    catch (e) { return out(200, { configured: true, error: e.message, count: 0, items: [] }); }
  }
  // ---------- popularity: how many times each card was opened / added (shared by everyone) ----------
  if (route === 'popular' && method === 'GET') {
    const d = await store.config().get('popular', { type: 'json' });
    return out(200, { counts: d || {} }, { 'cache-control': 'private, max-age=120' });
  }
  if (route === 'popular' && method === 'POST') {
    const key = String(body.key || '');
    if (!/^[A-Za-z0-9_\-.:@+~]{3,80}$/.test(key)) return fail(400, 'bad key', 'invalid_argument');
    const rk = 'pop/' + user;
    if (await limited(rk, 300, 3600e3)) return out(200, { ok: true, skipped: true });
    await hit(rk, 3600e3);
    const C = store.config(); const d = (await C.get('popular', { type: 'json' })) || {};
    d[key] = (d[key] || 0) + 1;
    const ks = Object.keys(d);
    if (ks.length > 6000) { ks.sort((x, y) => d[x] - d[y]).slice(0, 1000).forEach(k => delete d[k]); }
    await C.setJSON('popular', d);
    return out(200, { ok: true });
  }
  if (route === 'me' && method === 'GET') { const rec = await store.users().get(user, { type: 'json' }); return out(200, { username: user, admin: !!(rec && rec.admin) }); }
  if (route === 'me' && method === 'DELETE') { // delete account + all data
    const rec = await store.users().get(user, { type: 'json' });
    const good = rec && crypto.timingSafeEqual(Buffer.from(await hashPw(String(body.password || ''), rec.salt), 'hex'), Buffer.from(rec.hash, 'hex'));
    if (!good) return fail(403, 'Wrong password.', 'bad_login');
    const S = store.data(); const res = await S.list({ prefix: 'u/' + user + '/' });
    for (const b of res.blobs) await S.delete(b.key);
    await store.users().delete(user);
    return out(200, { ok: true }, { 'set-cookie': clearCookie });
  }
  if (route === 'admin/update' && method === 'POST') {
    const rec = await store.users().get(user, { type: 'json' });
    if (!rec || !rec.admin) return fail(403, 'Admins only', 'forbidden');
    return out(200, { started: true, status: await triggerUpdate() });
  }

  // ---------- documents: GET ?kind=doc|coll&path=...   PUT/PATCH/DELETE {path,data} ----------
  if (route === 'db') {
    const path = method === 'GET' ? url.searchParams.get('path') : body.path;
    const kind = url.searchParams.get('kind') || 'doc';
    if (!okPath(path)) return fail(400, 'bad path', 'invalid_argument');
    if (path === 'prices' || path.startsWith('prices/')) return fail(403, 'read-only', 'forbidden');
    const key = userKey(user, path);
    if (!key) return fail(403, 'not your data', 'forbidden');
    const S = store.data();
    if (method === 'GET' && kind === 'coll') return out(200, { docs: await listDocs(S, key.endsWith('/') ? key : key + '/') });
    if (method === 'GET') { const d = await S.get(key, { type: 'json' }); return out(200, { exists: d != null, data: d }); }
    if (key.endsWith('/')) return fail(400, 'not a document', 'invalid_argument');
    if (method === 'PUT') {
      if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) return fail(400, 'data must be an object', 'invalid_argument');
      if (JSON.stringify(body.data).length > MAX_DOC) return fail(413, 'document too large', 'too_large');
      await S.setJSON(key, body.data); return out(200, { ok: true });
    }
    if (method === 'PATCH') {
      const cur = await S.get(key, { type: 'json' }); if (cur == null) return fail(404, 'document does not exist', 'invalid_argument');
      const next = { ...cur, ...(body.data || {}) }; if (JSON.stringify(next).length > MAX_DOC) return fail(413, 'document too large', 'too_large');
      await S.setJSON(key, next); return out(200, { ok: true });
    }
    if (method === 'DELETE') { await S.delete(key); return out(200, { ok: true }); }
  }
  return fail(404, 'not found', 'not_found');
};
export const config = { path: '/api/*' };
