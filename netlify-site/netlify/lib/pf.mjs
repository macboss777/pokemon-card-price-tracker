// Shared helpers for all functions: storage, secrets, price update.
import { getStore } from '@netlify/blobs';
import crypto from 'node:crypto';

export const store = {
  data: () => getStore({ name: 'pf-data', consistency: 'strong' }),     // per-user portfolio / trades
  users: () => getStore({ name: 'pf-users', consistency: 'strong' }),   // username -> password hash
  config: () => getStore({ name: 'pf-config', consistency: 'strong' }), // session secret, rate limits
  prices: () => getStore({ name: 'pf-prices', consistency: 'strong' }), // shared daily prices
};

export async function secret() {
  const c = store.config();
  let s = await c.get('secret');
  if (!s) { s = crypto.randomBytes(32).toString('hex'); await c.set('secret', s); }
  return s;
}

// ---------------- daily price update (TCGdex card prices + tcgcsv sealed prices) ----------------
const EUR = 1.08, B = 'https://api.tcgdex.net/v2';
const UA = { 'User-Agent': 'Pokefolio/1.0 (personal collection tracker)' };
const ORDER = ['holofoil', 'normal', 'reverse-holofoil', '1st-edition-holofoil', '1st-edition', 'unlimited-holofoil', 'unlimited'];
const num = x => (typeof x === 'number' && x > 0 ? x : null), r2 = x => Math.round(x * 100) / 100;
const TYPES = [/booster box case|case/i, /pokemon center elite trainer|elite trainer box/i, /booster box|display/i, /booster bundle|bundle/i, /booster pack|\bpack\b|sleeved/i, /build.{0,5}battle/i, /\btin\b/i, /blister/i, /deck|starter|league battle|battle academy/i, /collection|box|binder|poster|figure|set/i];

async function j(u, headers) {
  for (let i = 0; i < 4; i++) {
    try { const r = await fetch(u, { headers }); if (r.ok) return await r.json(); if (r.status === 404) return null; if (r.status === 401 || r.status === 403) return null; } catch {}
    await new Promise(r => setTimeout(r, 400 * (i + 1)));
  }
  return null;
}
async function pool(n, items, fn) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { for (;;) { const k = i++; if (k >= items.length) return; await fn(items[k], k); } })); }

function row(d) {
  const tp = (d.pricing && d.pricing.tcgplayer) || {}, cm = (d.pricing && d.pricing.cardmarket) || {}, v = d.variants || {};
  const key = [...ORDER, ...Object.keys(tp)].find(k => tp[k] && typeof tp[k] === 'object' && num(tp[k].marketPrice));
  let price = null, low = null, src = 0; const holoOnly = !!v.holo && !v.normal;
  if (key) { price = tp[key].marketPrice; low = num(tp[key].lowPrice); src = 1; }
  const suf = holoOnly && num(cm['trend-holo']) ? '-holo' : '', T = num(cm['trend' + suf]);
  if (price == null && T) { price = T * EUR; low = (num(cm['low' + suf]) || 0) * EUR || null; src = 2; }
  if (price == null) return null;
  const pc = ['avg1', 'avg7', 'avg30'].map(k => { const a = num(cm[k + suf]); return T && a ? Math.round((T - a) / a * 1000) / 10 : null; });
  return [r2(price), low ? r2(low) : null, pc[0], pc[1], pc[2], src];
}

export async function updatePrices(log = console.log) {
  const sets = {}; let priced = 0;
  for (const lang of ['en', 'ja', 'zh-tw', 'id', 'th', 'ko', 'zh-cn']) {
    const list = (await j(`${B}/${lang}/sets`)) || [];
    await pool(6, list, async s => {
      const d = await j(`${B}/${lang}/sets/${encodeURIComponent(s.id)}`); if (!d || !d.cards) return; const m = {};
      await pool(12, d.cards, async c => { const x = await j(`${B}/${lang}/cards/${encodeURIComponent(c.id)}`); if (!x) return; const r = row(x); if (r) { m[c.localId] = r; priced++; } });
      if (Object.keys(m).length) sets[lang + '|' + s.id] = m;
    });
    log('cards', lang, priced);
  }
  const P = store.prices();
  // a partial TCGdex outage must not wipe prices: expect about as many as last time
  // (if the old prices are over 3 days old, accept the lower count so updates cannot stall for good)
  const prev = await P.get('meta', { type: 'json' });
  const recent = prev && Date.now() - prev.updated < 3 * 864e5;
  const min = Math.max(20000, recent ? Math.floor(prev.cards * 0.95) : 0);
  if (priced < min) throw new Error('too few prices (' + priced + ', need ' + min + ') — keeping the old ones');
  const keys = Object.keys(sets).sort(); let cur = {}, size = 0, n = 0;
  const docs = [];
  const flush = () => { if (Object.keys(cur).length) { docs.push({ s: cur }); n++; cur = {}; size = 0; } };
  for (const k of keys) { const t = JSON.stringify(sets[k]).length + k.length + 6; if (size + t > 200000) flush(); cur[k] = sets[k]; size += t; }
  flush();
  // sealed products (tcgcsv.com); if the site refuses, keep the previous sealed prices
  const sealed = {}; let sealedOk = true;
  for (const cat of [3, 85]) {
    const g = await j(`https://tcgcsv.com/tcgplayer/${cat}/groups`, UA);
    if (!g) { sealedOk = false; continue; }
    await pool(8, g.results, async gr => {
      const [p, pr] = await Promise.all([j(`https://tcgcsv.com/tcgplayer/${cat}/${gr.groupId}/products`, UA), j(`https://tcgcsv.com/tcgplayer/${cat}/${gr.groupId}/prices`, UA)]);
      if (!p) return; const by = {}; ((pr && pr.results) || []).forEach(x => { (by[x.productId] || (by[x.productId] = [])).push(x); });
      for (const s of p.results || []) {
        if ((s.extendedData || []).some(e => e.name === 'Number') || /code card/i.test(s.name) || !TYPES.some(re => re.test(s.name))) continue;
        const pp = (by[s.productId] || []).find(x => x.subTypeName === 'Normal') || (by[s.productId] || [])[0]; if (!pp) continue;
        const a = [pp.marketPrice, pp.lowPrice, pp.midPrice, pp.highPrice].map(v => (v == null ? null : r2(v)));
        if (a.some(v => v != null)) sealed[s.productId] = a;
      }
    });
  }
  if (Object.keys(sealed).length < 1000) sealedOk = false;
  // write (new documents first, then remove stale ones)
  for (let i = 0; i < docs.length; i++) await P.setJSON('p' + i, docs[i]);
  const old = (await P.list({ prefix: 'p' })).blobs.map(b => b.key).filter(k => /^p\d+$/.test(k) && +k.slice(1) >= docs.length);
  for (const k of old) await P.delete(k);
  if (sealedOk) await P.setJSON('sealed', { s: sealed });
  const asOf = new Date().toLocaleDateString('sv', { timeZone: 'Europe/Warsaw' });
  await P.setJSON('meta', { asOf, cards: priced, sealed: sealedOk ? Object.keys(sealed).length : null, sealedUpdated: sealedOk, updated: Date.now() });
  log('done', priced, 'sealed', Object.keys(sealed).length, sealedOk);
  return { priced, sealed: Object.keys(sealed).length, sealedOk, asOf };
}

export function siteUrl() {
  try { return Netlify.env.get('URL') || Netlify.env.get('DEPLOY_URL') || ''; } catch { return process.env.URL || process.env.DEPLOY_URL || ''; }
}
export async function triggerUpdate() {
  const url = siteUrl(); if (!url) throw new Error('site URL unknown');
  const r = await fetch(url + '/.netlify/functions/update-prices-background', { method: 'POST', headers: { 'x-pf-secret': await secret() } });
  return r.status;
}

// ---------------- eBay (Browse API): typical price of ungraded copies ----------------
const envv = k => { try { return Netlify.env.get(k) || ''; } catch { return process.env[k] || ''; } };
export const ebayConfigured = () => !!(envv('EBAY_CLIENT_ID') && envv('EBAY_CLIENT_SECRET'));
const JUNK = /\b(lot|bundle|proxy|custom|replica|reprint|fake|orica|digital|code card|bulk|choose your|you pick|read desc|damaged)\b/i;
const GRADED = /\b(psa|bgs|cgc|sgc|ace|beckett|graded|pcg|bccg|tag|slab)\b/i;
let ebayTok = null; const ebayCache = new Map();
async function ebayToken() {
  if (ebayTok && ebayTok.exp > Date.now() + 60e3) return ebayTok.v;
  const r = await fetch('https://api.ebay.com/identity/v1/oauth2/token', { method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + Buffer.from(envv('EBAY_CLIENT_ID') + ':' + envv('EBAY_CLIENT_SECRET')).toString('base64') },
    body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope') });
  if (!r.ok) throw new Error('eBay login failed (' + r.status + ')');
  const j2 = await r.json(); ebayTok = { v: j2.access_token, exp: Date.now() + j2.expires_in * 1000 }; return ebayTok.v;
}
const median = a => { const x = [...a].sort((p, q) => p - q), m = x.length >> 1; return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2; };
const JUNK_SEALED = /\b(empty|box only|no cards|no packs|opened|code card|sleeve only|digital|display only|case only)\b/i;
const fnum = x => { const n = parseFloat(x); return isFinite(n) ? n : null; };
export async function ebayStats(q, kind = 'card') {
  if (!ebayConfigured()) return { configured: false };
  const key = kind + '|' + q.toLowerCase(), hit = ebayCache.get(key); if (hit && hit.exp > Date.now()) return hit.v;
  const u = new URL('https://api.ebay.com/buy/browse/v1/item_summary/search');
  u.searchParams.set('q', q); u.searchParams.set('limit', '100'); u.searchParams.set('filter', 'buyingOptions:{FIXED_PRICE}');
  if (kind !== 'sealed') u.searchParams.set('category_ids', '183454');
  const r = await fetch(u, { headers: { Authorization: 'Bearer ' + (await ebayToken()), 'X-EBAY-C-MARKETPLACE-ID': envv('EBAY_MARKETPLACE') || 'EBAY_US' } });
  if (!r.ok) throw new Error('eBay search failed (' + r.status + ')');
  const d = await r.json();
  let items = (d.itemSummaries || []).map(i => {
    const sc = i.shippingOptions && i.shippingOptions[0] && i.shippingOptions[0].shippingCost;
    return { title: i.title, price: fnum(i.price && i.price.value), currency: i.price && i.price.currency, url: i.itemWebUrl,
      image: (i.image && i.image.imageUrl) || (i.thumbnailImages && i.thumbnailImages[0] && i.thumbnailImages[0].imageUrl) || null,
      condition: i.condition || '', country: (i.itemLocation && i.itemLocation.country) || '', ship: sc ? fnum(sc.value) : null,
      buyNow: (i.buyingOptions || []).includes('FIXED_PRICE'), top: !!i.topRatedBuyingExperience,
      pct: fnum(i.seller && i.seller.feedbackPercentage), score: fnum(i.seller && i.seller.feedbackScore), seller: (i.seller && i.seller.username) || '' };
  }).filter(i => i.price != null && i.title && (kind === 'sealed' ? !JUNK_SEALED.test(i.title) : (!JUNK.test(i.title) && !GRADED.test(i.title))));   // normal (ungraded) copies only
  let v;
  if (!items.length) v = { configured: true, count: 0, items: [], offers: [] };
  else {
    const cur = Object.entries(items.reduce((a, i) => (a[i.currency] = (a[i.currency] || 0) + 1, a), {})).sort((a, b) => b[1] - a[1])[0][0];
    items = items.filter(i => i.currency === cur).sort((a, b) => a.price - b.price);
    let ps = items.map(i => i.price);
    if (ps.length >= 6) { const q1 = ps[Math.floor(ps.length * .25)], q3 = ps[Math.floor(ps.length * .75)], iqr = q3 - q1, kept = items.filter(i => i.price >= q1 - 1.5 * iqr && i.price <= q3 + 1.5 * iqr); if (kept.length >= 3) { items = kept; ps = items.map(i => i.price); } }
    const med = median(ps);
    const typical = [...items].sort((a, b) => Math.abs(a.price - med) - Math.abs(b.price - med)).slice(0, 8).sort((a, b) => a.price - b.price);
    // best offers from trusted sellers: top-rated, or >= 98 % positive feedback with >= 100 ratings; not suspiciously cheap
    const trusted = i => (i.top && (i.pct == null || i.pct >= 97)) || (i.pct != null && i.pct >= 98 && (i.score || 0) >= 100);
    const total = i => i.price + (i.ship || 0);
    const offers = items.filter(i => trusted(i) && i.price >= med * 0.6 && safeHttps(i.url)).sort((a, b) => total(a) - total(b)).slice(0, 12).map(i => ({ ...i, image: safeHttps(i.image) ? i.image : null }));
    v = { configured: true, count: items.length, currency: cur, median: r2(med), low: r2(ps[0]), high: r2(ps[ps.length - 1]), items: typical, offers };
  }
  ebayCache.set(key, { v, exp: Date.now() + 15 * 60e3 }); return v;
}
const safeHttps = u => typeof u === 'string' && /^https:\/\//.test(u);
