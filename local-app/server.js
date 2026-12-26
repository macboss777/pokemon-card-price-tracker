'use strict';
// Pokéfolio server — zero dependencies (Node 18+).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---- tiny .env loader -------------------------------------------------
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
} catch {}

const PORT = +process.env.PORT || 3000;
const MOCK = process.env.MOCK === '1';
const EUR_USD = parseFloat(process.env.EUR_USD || '1.08');
const EBAY_ID = process.env.EBAY_CLIENT_ID, EBAY_SECRET = process.env.EBAY_CLIENT_SECRET;
const EBAY_MKT = process.env.EBAY_MARKETPLACE || 'EBAY_US';
const EBAY_ON = MOCK || !!(EBAY_ID && EBAY_SECRET);
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'portfolio.json');
const REFRESH_MS = 6 * 3600e3;
const TCGDEX = 'https://api.tcgdex.net/v2';

// ---- helpers ----------------------------------------------------------
const cache = new Map();
async function getJSON(u, opts = {}, ttl = 600e3) {
  const k = opts.method ? null : u;
  if (k && cache.has(k) && cache.get(k).exp > Date.now()) return cache.get(k).v;
  const r = await fetch(u, { ...opts, signal: AbortSignal.timeout(20000) });
  if (!r.ok) { const e = new Error(`${r.status} from ${new URL(u).host}`); e.status = r.status; e.body = await r.text().catch(() => ''); throw e; }
  const v = await r.json();
  if (k) cache.set(k, { v, exp: Date.now() + ttl });
  return v;
}
const usd = (v, cur) => v == null ? null : (cur === 'EUR' ? v * EUR_USD : v);
const round2 = n => Math.round(n * 100) / 100;
const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// ---- mock data (npm run demo) ----------------------------------------
const MOCK_NAMES = ['Charizard','Pikachu','Mewtwo','Umbreon','Lugia','Gengar','Mew','Rayquaza','Eevee','Blastoise','Venusaur','Gyarados','Snorlax','Dragonite','Lucario'];
const MOCK_SETS = { en: [['base1','Base Set'],['sv3pt5','151'],['swsh7','Evolving Skies']], ja: [['SV2a','Pokémon Card 151'],['S12a','VSTAR Universe'],['SV4a','Shiny Treasure ex']] };
const h32 = s => parseInt(crypto.createHash('md5').update(s).digest('hex').slice(0, 8), 16);
function mockImage(name) {
  const hue = h32(name) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="245" height="342"><rect width="245" height="342" rx="14" fill="hsl(${hue},45%,28%)"/><rect x="12" y="12" width="221" height="318" rx="8" fill="hsl(${hue},50%,38%)"/><text x="122" y="180" font-size="26" font-family="sans-serif" fill="#fff" text-anchor="middle">${name}</text></svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}
function mockCards(lang) {
  const out = [];
  MOCK_SETS[lang === 'ja' ? 'ja' : 'en'].forEach(([sid]) => MOCK_NAMES.forEach((n, i) => out.push({ id: `${sid}-${i + 1}`, localId: String(i + 1), name: lang === 'ja' ? n + ' (JP)' : n, image: null, _img: mockImage(n) })));
  return out;
}
function mockDetail(lang, id) {
  const c = mockCards(lang).find(x => x.id === id); if (!c) throw Object.assign(new Error('not found'), { status: 404 });
  const base = 2 + (h32(id) % 40000) / 100;
  const drift = 1 + ((Date.now() / 3600e3) % 97) / 400 + (h32(id + 'x') % 20 - 8) / 400;
  const sid = id.split('-')[0];
  return { id, localId: c.localId, name: c.name, rarity: base > 150 ? 'Secret Rare' : 'Rare Holo', image: null, _img: c._img, set: { id: sid, name: [...MOCK_SETS.en, ...MOCK_SETS.ja].find(s => s[0] === sid)[1], cardCount: { official: 165, total: 200 } },
    variants: { holo: true, normal: false }, illustrator: 'Demo', category: 'Pokemon',
    pricing: lang === 'ja' ? { cardmarket: null, tcgplayer: null } : {
      tcgplayer: { updated: new Date().toISOString(), unit: 'USD', holofoil: { marketPrice: round2(base * drift), lowPrice: round2(base * .8), midPrice: base, highPrice: base * 1.6 } },
      cardmarket: { updated: new Date().toISOString(), unit: 'EUR', trend: round2(base * drift * .9), low: round2(base * .7), avg1: round2(base * drift * .92), avg7: round2(base * .95), avg30: round2(base * .85) } } };
}
function mockEbay(q) {
  const base = 2 + (h32(q.replace(/ Japanese$/, '')) % 40000) / 100 * (/Japanese/.test(q) ? 1.2 : 1);
  const items = Array.from({ length: 9 }, (_, i) => ({ title: `${q} Pokémon Card NM (${i + 1})`, price: round2(base * (0.85 + i * 0.04) * (1 + ((Date.now() / 3600e3) % 53) / 300)), currency: 'USD', url: 'https://www.ebay.com/', image: null, condition: 'Near Mint or Better' }));
  return items;
}

// ---- TCGdex (EN, JA, + 13 more languages) -------------------------------
const LANGS = ['en', 'ja', 'fr', 'de', 'es', 'it', 'pt', 'nl', 'pl', 'ru', 'ko', 'zh-tw', 'zh-cn', 'id', 'th'];
const okLang = l => LANGS.includes(l) ? l : 'en';

async function searchCards(q, lang, page, per) {
  if (MOCK) { const all = mockCards(lang).filter(c => c.name.toLowerCase().includes(q.toLowerCase())); return all.slice((page - 1) * per, page * per); }
  const pg = `sort:field=name&sort:order=ASC&pagination:page=${page}&pagination:itemsPerPage=${per}`;
  const native = await getJSON(`${TCGDEX}/${lang}/cards?name=${encodeURIComponent(q)}&${pg}`);
  // Non-English card names are written in that language (ピカチュウ), so an English query finds nothing.
  // Fallback: resolve the English name to a National Pokédex number and list that Pokémon's cards in the language.
  if (native.length || lang === 'en' || !/^[\x00-\x7F]+$/.test(q)) return native;
  try {
    const en = await getJSON(`${TCGDEX}/en/cards?name=${encodeURIComponent(q)}&pagination:page=1&pagination:itemsPerPage=5`);
    for (const c of en) {
      const d = await cardDetail('en', c.id);
      if (d.dexId && d.dexId[0]) return getJSON(`${TCGDEX}/${lang}/cards?dexId=eq:${d.dexId[0]}&${pg}`);
    }
  } catch {}
  return native;
}
async function listSets(lang) {
  if (MOCK) return MOCK_SETS[lang === 'ja' ? 'ja' : 'en'].map(([id, name]) => ({ id, name, cardCount: { total: MOCK_NAMES.length } }));
  return getJSON(`${TCGDEX}/${lang}/sets?sort:field=releaseDate&sort:order=DESC`, {}, 3600e3).catch(() => getJSON(`${TCGDEX}/${lang}/sets`, {}, 3600e3));
}
async function setCards(lang, id) {
  if (MOCK) return { id, name: id, cards: mockCards(lang).filter(c => c.id.startsWith(id + '-')) };
  return getJSON(`${TCGDEX}/${lang}/sets/${encodeURIComponent(id)}`, {}, 3600e3);
}
async function cardDetail(lang, id) {
  if (MOCK) return mockDetail(lang, id);
  return getJSON(`${TCGDEX}/${lang}/cards/${encodeURIComponent(id)}`, {}, 1800e3);
}

function marketPrices(card) {
  const out = {}, pr = card.pricing || {};
  const tp = pr.tcgplayer;
  if (tp) {
    const order = ['holofoil', 'normal', 'reverse-holofoil', '1st-edition-holofoil', '1st-edition', 'unlimited-holofoil', 'unlimited'];
    const keys = [...order, ...Object.keys(tp)].filter(k => tp[k] && typeof tp[k] === 'object' && tp[k].marketPrice != null);
    if (keys[0]) { const v = tp[keys[0]]; out.tcgplayer = { price: v.marketPrice, low: v.lowPrice, mid: v.midPrice, high: v.highPrice, variant: keys[0], currency: tp.unit || 'USD', updated: tp.updated }; }
  }
  const cm = pr.cardmarket;
  if (cm && cm.trend != null) {
    const holoOnly = card.variants && card.variants.holo && !card.variants.normal;
    const trend = holoOnly && cm['trend-holo'] != null ? cm['trend-holo'] : cm.trend;
    out.cardmarket = { price: trend, low: cm.low, avg1: cm.avg1, avg7: cm.avg7, avg30: cm.avg30, currency: cm.unit || 'EUR', updated: cm.updated };
  }
  return out;
}
const imgOf = c => c._img || (c.image ? c.image + '/high.webp' : null);
const normCard = (c, lang) => ({
  lang, id: c.id, localId: c.localId, name: c.name, rarity: c.rarity || null, illustrator: c.illustrator || null,
  set: c.set ? { id: c.set.id, name: c.set.name, official: c.set.cardCount?.official ?? null } : null,
  imageBase: c.image || null, image: imgOf(c), prices: marketPrices(c) });

// ---- extra price sources -------------------------------------------------------
const PC_TOKEN = process.env.PRICECHARTING_TOKEN, PTCG_KEY = process.env.POKEMONTCG_API_KEY;
async function extraSources(card, lang, condition) {
  const out = {};
  if (MOCK) return out;
  if (lang === 'en') { // Pokémon TCG API (free; key optional, only raises rate limits)
    try {
      const o = PTCG_KEY ? { headers: { 'X-Api-Key': PTCG_KEY } } : {};
      let c;
      try { c = (await getJSON('https://api.pokemontcg.io/v2/cards/' + encodeURIComponent(card.id), o)).data; }
      catch { const q = `name:"${card.name}" number:${card.localId}` + (card.set?.official ? ` set.printedTotal:${card.set.official}` : ''); c = (await getJSON('https://api.pokemontcg.io/v2/cards?pageSize=1&q=' + encodeURIComponent(q), o)).data?.[0]; }
      const pr = c?.tcgplayer?.prices || {};
      const k = ['holofoil', 'reverseHolofoil', 'normal', '1stEditionHolofoil', '1stEditionNormal', 'unlimitedHolofoil', 'unlimited'].find(k => pr[k]?.market != null) || Object.keys(pr).find(k => pr[k]?.market != null);
      if (k) out.pokemontcg = { price: pr[k].market, low: pr[k].low, variant: k, currency: 'USD', updated: c.tcgplayer.updatedAt };
    } catch {}
  }
  if (PC_TOKEN) { // PriceCharting (paid token): raw + graded prices
    try {
      const q = `pokemon ${lang === 'ja' ? 'japanese ' : ''}${lang === 'ja' ? '' : (card.set?.name || '') + ' '}${card.name} ${card.localId}`;
      const r = await getJSON(`https://www.pricecharting.com/api/product?t=${encodeURIComponent(PC_TOKEN)}&q=${encodeURIComponent(q)}`);
      if (r.status === 'success') {
        const c = v => v ? v / 100 : null;
        out.pricecharting = { product: `${r['product-name']} (${r['console-name']})`, raw: c(r['loose-price']), psa9: c(r['graded-price']), psa10: c(r['manual-only-price']), bgs10: c(r['bgs-10-price']), currency: 'USD' };
      }
    } catch {}
  }
  return out;
}

// ---- eBay Browse API ----------------------------------------------------
let tok = null;
async function ebayToken() {
  if (tok && tok.exp > Date.now() + 60e3) return tok.v;
  const r = await getJSON('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + Buffer.from(`${EBAY_ID}:${EBAY_SECRET}`).toString('base64') },
    body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope') });
  tok = { v: r.access_token, exp: Date.now() + r.expires_in * 1000 };
  return tok.v;
}
const JUNK = /\b(lot|bundle|proxy|custom|replica|reprint|fake|orica|digital|code card|booster|sealed|pack|box|bulk|choose your|you pick|read desc)\b/i;
const GRADED = /\b(psa|bgs|cgc|sgc|ace|beckett|graded|pcg)\b/i;
async function ebayStats(q, graded) {
  if (!EBAY_ON) return { configured: false };
  let items;
  if (MOCK) items = mockEbay(q);
  else {
    const u = new URL('https://api.ebay.com/buy/browse/v1/item_summary/search');
    u.searchParams.set('q', q); u.searchParams.set('category_ids', '183454'); u.searchParams.set('limit', '100');
    u.searchParams.set('filter', 'buyingOptions:{FIXED_PRICE}');
    const key = u.toString();
    const t = await ebayToken();
    const r = await getJSON(key, { headers: { Authorization: 'Bearer ' + t, 'X-EBAY-C-MARKETPLACE-ID': EBAY_MKT } }, 900e3);
    items = (r.itemSummaries || []).map(i => ({ title: i.title, price: parseFloat(i.price?.value), currency: i.price?.currency, url: i.itemWebUrl, image: i.image?.imageUrl || null, condition: i.condition || '' }));
  }
  items = items.filter(i => isFinite(i.price) && !JUNK.test(i.title) && (graded ? GRADED.test(i.title) : !GRADED.test(i.title)));
  if (!items.length) return { configured: true, count: 0, items: [], query: q };
  const cur = Object.entries(items.reduce((a, i) => (a[i.currency] = (a[i.currency] || 0) + 1, a), {})).sort((a, b) => b[1] - a[1])[0][0];
  items = items.filter(i => i.currency === cur).sort((a, b) => a.price - b.price);
  let ps = items.map(i => i.price);
  if (ps.length >= 6) { // trim outliers (IQR)
    const q1 = ps[Math.floor(ps.length * .25)], q3 = ps[Math.floor(ps.length * .75)], iqr = q3 - q1;
    const kept = items.filter(i => i.price >= q1 - 1.5 * iqr && i.price <= q3 + 1.5 * iqr);
    if (kept.length >= 3) { items = kept; ps = items.map(i => i.price); }
  }
  const low = ps[0], lowest3 = median(ps.slice(0, Math.min(3, ps.length)));
  return { configured: true, query: q, count: items.length, currency: cur, median: round2(median(ps)), low: round2(low), high: round2(ps[ps.length - 1]), floor: round2(lowest3),
    items: items.slice(0, 12) };
}
function ebayQuery(card, lang) {
  const num = card.localId && card.set?.official ? `${card.localId}/${card.set.official}` : card.localId || '';
  const jp = lang === 'ja' ? ' Japanese' : lang === 'ko' ? ' Korean' : lang.startsWith('zh') ? ' Chinese' : '';
  return `${card.name} ${num}${jp}`.trim();
}
const ebayLinks = q => ({
  active: 'https://www.ebay.com/sch/i.html?_nkw=' + encodeURIComponent(q) + '&_sacat=183454',
  sold: 'https://www.ebay.com/sch/i.html?_nkw=' + encodeURIComponent(q) + '&_sacat=183454&LH_Sold=1&LH_Complete=1' });

// ---- card image cache: download once, then always serve from local files -------
const IMG_DIR = path.join(path.dirname(DATA_FILE), 'images');
const IMG_MIME = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
async function imageFile(u) {
  const url = new URL(u);
  if (url.hostname !== 'assets.tcgdex.net' || url.protocol !== 'https:') throw Object.assign(new Error('host not allowed'), { status: 400 });
  const ext = path.extname(url.pathname).toLowerCase();
  if (!IMG_MIME[ext]) throw Object.assign(new Error('bad type'), { status: 400 });
  const f = path.join(IMG_DIR, crypto.createHash('sha1').update(u).digest('hex') + ext);
  if (fs.existsSync(f)) return f;
  const r = await fetch(u, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw Object.assign(new Error('image ' + r.status), { status: 404 });
  fs.mkdirSync(IMG_DIR, { recursive: true });
  fs.writeFileSync(f + '.tmp', Buffer.from(await r.arrayBuffer())); fs.renameSync(f + '.tmp', f);
  return f;
}
let imgJob = null;
async function cacheSetImages(lang, id) {
  const s = await setCards(lang, id), urls = (s.cards || []).filter(c => c.image).flatMap(c => [c.image + '/low.webp', c.image + '/high.webp']);
  imgJob = { total: urls.length, done: 0, failed: 0, name: s.name };
  const q = [...urls];
  await Promise.all(Array.from({ length: 6 }, async () => { for (let u; (u = q.shift());) { try { await imageFile(u); imgJob.done++; } catch { imgJob.failed++; } } }));
  return imgJob;
}
function imgCount() { try { return fs.readdirSync(IMG_DIR).length; } catch { return 0; } }

// ---- pricing & portfolio -------------------------------------------------
async function priceFor(lang, cardId, graded, condition = '') {
  const raw = await cardDetail(lang, cardId);
  const card = normCard(raw, lang), p = card.prices, parts = {};
  let price = null, source = null, currency = 'USD';
  if (EBAY_ON) {
    try { const e = await ebayStats(ebayQuery(card, lang), graded); if (e.count >= 2 && e.median) { parts.ebay = { median: e.median, count: e.count, currency: e.currency }; price = usd(e.median, e.currency); source = 'ebay'; } } catch (e) { parts.ebayError = e.message; }
  }
  const x = await extraSources(card, lang, condition);
  if (x.pokemontcg) parts.pokemontcg = x.pokemontcg.price;
  if (x.pricecharting) parts.pricecharting = x.pricecharting;
  if (price == null && graded && x.pricecharting) { const pc = x.pricecharting, g = /10/.test(condition) ? (/bgs/i.test(condition) ? pc.bgs10 : pc.psa10) : pc.psa9; if (g) { price = g; source = 'pricecharting'; } }
  if (p.tcgplayer) parts.tcgplayer = p.tcgplayer.price;
  if (p.cardmarket) parts.cardmarket = p.cardmarket.price;
  if (price == null && p.tcgplayer) { price = usd(p.tcgplayer.price, p.tcgplayer.currency); source = 'tcgplayer'; }
  if (price == null && x.pokemontcg) { price = x.pokemontcg.price; source = 'pokemontcg'; }
  if (price == null && p.cardmarket) { price = usd(p.cardmarket.price, p.cardmarket.currency); source = 'cardmarket'; }
  if (price == null && x.pricecharting?.raw) { price = x.pricecharting.raw; source = 'pricecharting'; }
  return { price: price == null ? null : round2(price), source, currency, parts, card, cm: p.cardmarket };
}

let db = { holdings: [], prices: {}, totals: [], updated: null };
try { db = { ...db, ...JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')) }; } catch {}
function save() { fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true }); const t = DATA_FILE + '.tmp'; fs.writeFileSync(t, JSON.stringify(db)); fs.renameSync(t, DATA_FILE); }
const keyOf = h => `${h.lang}:${h.cardId}:${h.graded ? 'g' : 'r'}`;

function record(key, r, seedFromCardmarket) {
  const now = Date.now();
  const e = db.prices[key] || (db.prices[key] = { history: [] });
  if (seedFromCardmarket && !e.history.length && r.cm && r.source !== 'ebay') {
    const c = r.cm, cur = c.currency;
    [[30, c.avg30], [7, c.avg7], [1, c.avg1]].forEach(([d, v]) => v != null && v > 0 && e.history.push([now - d * 864e5, round2(usd(v, cur)), 1]));
  }
  if (r.price != null) { e.price = r.price; e.source = r.source; e.parts = r.parts; e.updated = now; e.history.push([now, r.price]); if (e.history.length > 800) e.history.splice(1, e.history.length - 800); }
}
function totals() {
  let value = 0, cost = 0, unpriced = 0;
  for (const h of db.holdings) { const p = db.prices[keyOf(h)]; cost += h.qty * (h.buyPrice || 0); if (p && p.price != null) value += h.qty * p.price; else unpriced++; }
  return { value: round2(value), cost: round2(cost), unpriced };
}
function snapshotTotals() { const t = totals(); db.totals.push([Date.now(), t.value, t.cost]); if (db.totals.length > 3000) db.totals.splice(1, db.totals.length - 3000); }

let refreshing = null;
async function refreshAll() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const seen = new Map();
    for (const h of db.holdings) seen.set(keyOf(h), h);
    for (const [k, h] of seen) {
      try { record(k, await priceFor(h.lang, h.cardId, h.graded, h.condition)); } catch (e) { console.error('refresh failed', k, e.message); }
      if (!MOCK) await new Promise(r => setTimeout(r, 150));
    }
    db.updated = Date.now(); snapshotTotals(); save();
  })().finally(() => { refreshing = null; });
  return refreshing;
}

const view = () => ({ holdings: db.holdings.map(h => ({ ...h, price: db.prices[keyOf(h)] || null })), totals: db.totals, now: totals(), updated: db.updated, refreshing: !!refreshing });

// ---- HTTP ------------------------------------------------------------------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
const readBody = req => new Promise((ok, no) => { let s = ''; req.on('data', d => { s += d; if (s.length > 1e6) req.destroy(); }); req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { no(e); } }); });

async function api(req, res, u) {
  const q = u.searchParams, p = u.pathname, m = req.method;
  if (p === '/api/config') return send(res, 200, { ebay: EBAY_ON, mock: MOCK, marketplace: EBAY_MKT, langs: LANGS, eurUsd: EUR_USD });
  if (p === '/api/search') {
    const text = (q.get('q') || '').trim(), lang = q.get('lang') || 'en', page = +q.get('page') || 1, per = 40;
    if (!text) return send(res, 200, { results: [], more: false });
    const langs = lang === 'all' ? ['en', 'ja'] : [okLang(lang)];
    const rs = await Promise.allSettled(langs.map(async l => (await searchCards(text, l, page, per)).map(c => ({ lang: l, id: c.id, localId: c.localId, name: c.name, image: c._img || (c.image ? c.image + '/low.webp' : null), setId: c.id.replace(/-[^-]+$/, '') }))));
    const results = rs.flatMap(r => r.status === 'fulfilled' ? r.value : []);
    if (!results.length && rs.every(r => r.status === 'rejected')) throw rs[0].reason;
    return send(res, 200, { results, more: rs.some(r => r.status === 'fulfilled' && r.value.length >= per) });
  }
  if (p === '/api/sets') return send(res, 200, (await listSets(okLang(q.get('lang')))).map(s => ({ id: s.id, name: s.name, total: s.cardCount?.total ?? s.cardCount?.official ?? null })));
  if (p === '/api/set') {
    const lang = okLang(q.get('lang')), s = await setCards(lang, q.get('id'));
    return send(res, 200, { name: s.name, results: (s.cards || []).map(c => ({ lang, id: c.id, localId: c.localId, name: c.name, image: c._img || (c.image ? c.image + '/low.webp' : null), setId: s.id })) });
  }
  if (p === '/api/card') {
    const lang = okLang(q.get('lang')), card = normCard(await cardDetail(lang, q.get('id')), lang);
    const eq = ebayQuery(card, lang);
    return send(res, 200, { card, extra: await extraSources(card, lang), pcEnabled: !!PC_TOKEN, ebayQuery: eq, links: ebayLinks(eq), ebayEnabled: EBAY_ON });
  }
  if (p === '/api/ebay') {
    const graded = q.get('graded') === '1';
    const text = q.get('q') || '';
    try { return send(res, 200, { ...(await ebayStats(graded ? text + ' PSA' : text, graded)), links: ebayLinks(text) }); } catch (e) { return send(res, 200, { configured: true, error: e.message, links: ebayLinks(text) }); }
  }
  if (p === '/api/cache-set' && m === 'POST') { if (MOCK) return send(res, 200, { total: 0, done: 0, failed: 0 }); return send(res, 200, await cacheSetImages(okLang(q.get('lang')), q.get('id'))); }
  if (p === '/api/cache-status') return send(res, 200, { files: imgCount(), job: imgJob });
  if (p === '/api/portfolio' && m === 'GET') return send(res, 200, view());
  if (p === '/api/portfolio' && m === 'POST') {
    const b = await readBody(req);
    const lang = okLang(b.lang), graded = !!b.graded;
    const r = await priceFor(lang, String(b.cardId), graded, String(b.condition || '')), c = r.card;
    const h = { uid: crypto.randomUUID(), lang, cardId: c.id, name: c.name, localId: c.localId, setName: c.set?.name || null, rarity: c.rarity, image: c.imageBase ? c.imageBase + '/low.webp' : c.image,
      qty: Math.max(1, parseInt(b.qty) || 1), buyPrice: Math.max(0, parseFloat(b.buyPrice) || r.price || 0), condition: String(b.condition || 'NM').slice(0, 30), graded, addedAt: Date.now() };
    db.holdings.push(h); record(keyOf(h), r, true); snapshotTotals(); save();
    return send(res, 200, view());
  }
  const mm = p.match(/^\/api\/portfolio\/([\w-]+)$/);
  if (mm && m === 'DELETE') { db.holdings = db.holdings.filter(h => h.uid !== mm[1]); snapshotTotals(); save(); return send(res, 200, view()); }
  if (mm && m === 'PATCH') {
    const b = await readBody(req), h = db.holdings.find(x => x.uid === mm[1]); if (!h) return send(res, 404, { error: 'not found' });
    if (b.qty != null) h.qty = Math.max(1, parseInt(b.qty) || 1);
    if (b.buyPrice != null) h.buyPrice = Math.max(0, parseFloat(b.buyPrice) || 0);
    snapshotTotals(); save(); return send(res, 200, view());
  }
  if (p === '/api/refresh' && m === 'POST') { await refreshAll(); return send(res, 200, view()); }
  send(res, 404, { error: 'not found' });
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname.startsWith('/api/')) return await api(req, res, u);
    if (u.pathname === '/img') {
      const f = await imageFile(u.searchParams.get('u') || '');
      res.writeHead(200, { 'Content-Type': IMG_MIME[path.extname(f)], 'Cache-Control': 'public, max-age=31536000, immutable' });
      return res.end(fs.readFileSync(f));
    }
    let f = path.normalize(path.join(__dirname, 'public', u.pathname === '/' ? 'index.html' : u.pathname));
    if (!f.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
    const data = fs.readFileSync(f);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(data);
  } catch (e) {
    if (e.code === 'ENOENT') { res.writeHead(404); return res.end('Not found'); }
    console.error(req.url, e.message);
    send(res, e.status === 404 || e.status === 400 ? e.status : 502, { error: e.message });
  }
}).listen(PORT, () => {
  console.log(`Pokéfolio running → http://localhost:${PORT}  ${MOCK ? '[DEMO DATA]' : ''}`);
  console.log(EBAY_ON ? `eBay: enabled (${EBAY_MKT})` : 'eBay: not configured (set EBAY_CLIENT_ID / EBAY_CLIENT_SECRET in .env) — using TCGplayer/Cardmarket prices + eBay links');
  const stale = !db.updated || Date.now() - db.updated > REFRESH_MS;
  if (db.holdings.length && stale) refreshAll().catch(() => {});
  setInterval(() => db.holdings.length && refreshAll().catch(() => {}), REFRESH_MS);
});
